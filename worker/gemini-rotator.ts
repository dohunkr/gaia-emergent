import { GoogleGenAI } from '@google/genai';
import type { z } from 'zod';
import type {
  ModelRuntimeStatus,
  RotationLogEntry,
  RotatorSnapshot,
} from '../shared/types';

export const DEFAULT_GEMINI_MODEL_CHAIN = [
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemma-4-31b-it',
  'gemma-4-26b-a4b-it',
];

export type GenerateJsonFn = (model: string, prompt: string, isGemma: boolean) => Promise<string>;

export interface PersistedRotatorState {
  models: ModelRuntimeStatus[];
  recentRotations: RotationLogEntry[];
  lastSuccessfulModel: string | null;
}

export interface RotatorCallResult<T> {
  ok: boolean;
  data: T | null;
  modelUsed: string | null;
  fallbackRequired: boolean;
  hops: number;
  error?: string;
}

const BACKOFF_LADDER_MS = [60_000, 180_000, 600_000];
const UNSUPPORTED_SKIP_MS = 24 * 60 * 60 * 1000;
const UNAVAILABLE_COOLDOWN_MS = 60_000;
const MAX_HOPS_PER_CALL = 3;

export function parseModelChain(envChain?: string): string[] {
  if (!envChain || !envChain.trim()) return [...DEFAULT_GEMINI_MODEL_CHAIN];
  const parsed = envChain
    .split(',')
    .map((m) => m.trim())
    .filter((m) => m.length > 0);
  return parsed.length > 0 ? parsed : [...DEFAULT_GEMINI_MODEL_CHAIN];
}

/**
 * Computes epoch ms for the next midnight in America/Los_Angeles (Pacific Time),
 * respecting DST via Intl.DateTimeFormat.
 */
export function getNextPacificMidnightMs(nowMs = Date.now()): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(nowMs)).map((p) => [p.type, p.value])
  );
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  const second = Number(parts.second);

  const elapsedTodayMs = (hour * 3600 + minute * 60 + second) * 1000;
  const remainingMs = 24 * 3600 * 1000 - elapsedTodayMs;
  // Add a small 60s buffer past midnight so quota reset is settled
  return nowMs + Math.max(60_000, remainingMs) + 60_000;
}

/**
 * Strip markdown code fences and recover the outermost JSON object from text.
 */
export function extractJsonString(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
}

function classifyApiError(err: unknown): {
  statusCode?: number;
  kind: '429_RPM' | '429_DAILY' | '404' | '503' | 'OTHER';
  message: string;
} {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message: unknown }).message)
        : String(err);

  const rawStatus =
    typeof err === 'object' && err !== null
      ? ((err as { status?: number; code?: number; statusCode?: number }).status ??
        (err as { code?: number }).code ??
        (err as { statusCode?: number }).statusCode)
      : undefined;

  const lower = msg.toLowerCase();
  const isDaily =
    lower.includes('perday') ||
    lower.includes('per day') ||
    lower.includes('rpd') ||
    lower.includes('daily') ||
    lower.includes('quota exceeded for metric: generativelanguage.googleapis.com/generate_requests_per_day');

  if (rawStatus === 404 || lower.includes('not found') || lower.includes('is not supported')) {
    return { statusCode: 404, kind: '404', message: msg.slice(0, 240) };
  }
  if (rawStatus === 429 || lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      statusCode: 429,
      kind: isDaily ? '429_DAILY' : '429_RPM',
      message: msg.slice(0, 240),
    };
  }
  if (rawStatus === 503 || lower.includes('unavailable') || lower.includes('overloaded')) {
    return { statusCode: 503, kind: '503', message: msg.slice(0, 240) };
  }
  return {
    statusCode: typeof rawStatus === 'number' ? rawStatus : undefined,
    kind: 'OTHER',
    message: msg.slice(0, 240),
  };
}

export class GeminiRotator {
  private chain: string[];
  private statuses: Map<string, ModelRuntimeStatus> = new Map();
  private recentRotations: RotationLogEntry[] = [];
  private apiKey: string | undefined;
  private customCaller?: GenerateJsonFn;
  private lastSuccessfulModel: string | null = null;
  private recoverySuccessStreak = 0;

  constructor(options: {
    apiKey?: string;
    modelChain?: string[];
    persisted?: PersistedRotatorState | null;
    customCaller?: GenerateJsonFn;
  }) {
    this.apiKey = options.apiKey?.trim() || undefined;
    this.chain =
      options.modelChain && options.modelChain.length > 0
        ? [...options.modelChain]
        : [...DEFAULT_GEMINI_MODEL_CHAIN];
    this.customCaller = options.customCaller;

    const existing = new Map<string, ModelRuntimeStatus>();
    if (options.persisted?.models) {
      for (const m of options.persisted.models) {
        existing.set(m.model, m);
      }
    }

    for (const model of this.chain) {
      this.statuses.set(
        model,
        existing.get(model) ?? {
          model,
          status: 'ACTIVE',
          cooldownUntil: 0,
          dailyExhaustedUntil: 0,
          consecutive429s: 0,
          totalCalls: 0,
          totalSuccesses: 0,
          totalFailures: 0,
          lastError: null,
          lastUsedAt: null,
        }
      );
    }

    this.recentRotations = options.persisted?.recentRotations?.slice(-20) ?? [];
    this.lastSuccessfulModel = options.persisted?.lastSuccessfulModel ?? null;
  }

  public hasApiKey(): boolean {
    return Boolean(this.apiKey || this.customCaller);
  }

  private refreshStatuses(nowMs: number): void {
    for (const status of this.statuses.values()) {
      if (status.dailyExhaustedUntil > 0 && nowMs >= status.dailyExhaustedUntil) {
        status.dailyExhaustedUntil = 0;
        status.consecutive429s = 0;
        if (status.cooldownUntil <= nowMs) {
          status.status = 'ACTIVE';
        }
      }
      if (status.cooldownUntil > 0 && nowMs >= status.cooldownUntil) {
        status.cooldownUntil = 0;
        if (status.dailyExhaustedUntil <= nowMs && status.status !== 'UNSUPPORTED') {
          status.status = 'ACTIVE';
        }
      }
      if (status.status === 'UNSUPPORTED' && status.cooldownUntil === 0) {
        status.status = 'ACTIVE';
      }
    }
  }

  private getAvailableModels(nowMs: number): string[] {
    this.refreshStatuses(nowMs);
    const available: string[] = [];
    for (const model of this.chain) {
      const st = this.statuses.get(model);
      if (!st) continue;
      if (st.dailyExhaustedUntil > nowMs) continue;
      if (st.cooldownUntil > nowMs) continue;
      if (st.status === 'UNSUPPORTED') continue;
      available.push(model);
    }

    // Hysteresis: if we had a working lower-priority model recently and a higher model just came off cooldown,
    // keep order so higher model gets tried naturally once stable (every 2 successes or if lastSuccessfulModel is unavailable).
    if (
      this.lastSuccessfulModel &&
      available.length > 1 &&
      available[0] !== this.lastSuccessfulModel &&
      available.includes(this.lastSuccessfulModel) &&
      this.recoverySuccessStreak < 1
    ) {
      const idx = available.indexOf(this.lastSuccessfulModel);
      if (idx > 0) {
        // Put lastSuccessfulModel first for one cycle to prevent flapping
        available.splice(idx, 1);
        available.unshift(this.lastSuccessfulModel);
      }
    }

    return available;
  }

  private recordRotation(
    nowMs: number,
    fromModel: string,
    toModel: string,
    reason: string,
    statusCode?: number
  ): void {
    this.recentRotations = [
      ...this.recentRotations.slice(-19),
      { at: nowMs, fromModel, toModel, reason, statusCode },
    ];
  }

  private async defaultCall(model: string, prompt: string, isGemma: boolean): Promise<string> {
    if (!this.apiKey) {
      throw new Error('GEMINI_API_KEY not configured');
    }
    const ai = new GoogleGenAI({ apiKey: this.apiKey });
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: isGemma
        ? {
            temperature: 0.85,
            maxOutputTokens: 1400,
          }
        : {
            responseMimeType: 'application/json',
            temperature: 0.85,
            maxOutputTokens: 1600,
          },
    });
    return response.text ?? '';
  }

  public async generateValidatedJson<T>(
    prompt: string,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    nowMs = Date.now(),
    preferredMinTierModel?: string
  ): Promise<RotatorCallResult<T>> {
    if (!this.hasApiKey()) {
      return {
        ok: false,
        data: null,
        modelUsed: null,
        fallbackRequired: true,
        hops: 0,
        error: 'NO_API_KEY',
      };
    }

    const available = this.getAvailableModels(nowMs);
    if (available.length === 0) {
      return {
        ok: false,
        data: null,
        modelUsed: null,
        fallbackRequired: true,
        hops: 0,
        error: 'ALL_FREE_MODELS_COOLDOWN',
      };
    }

    // Optional tier routing for younger child models (prefer lower-tier if available)
    if (preferredMinTierModel && available.includes(preferredMinTierModel)) {
      const idx = available.indexOf(preferredMinTierModel);
      if (idx > 0) {
        available.splice(idx, 1);
        available.unshift(preferredMinTierModel);
      }
    }

    const caller = this.customCaller ?? ((m, p, g) => this.defaultCall(m, p, g));
    let hops = 0;
    let lastError = 'UNKNOWN';

    for (let i = 0; i < available.length && hops < MAX_HOPS_PER_CALL; i++) {
      const model = available[i];
      const st = this.statuses.get(model)!;
      const isGemma = model.toLowerCase().includes('gemma');
      hops += 1;
      st.totalCalls += 1;
      st.lastUsedAt = nowMs;

      try {
        const finalPrompt = isGemma
          ? `${prompt}\n\n중요: 마크다운 코드펜스(\`\`\`) 없이 오직 유효한 단일 JSON 객체만 출력하라.`
          : prompt;
        const rawText = await caller(model, finalPrompt, isGemma);
        const jsonStr = extractJsonString(rawText);
        const parsedRaw = JSON.parse(jsonStr);
        const validated = schema.safeParse(parsedRaw);

        if (!validated.success) {
          st.totalFailures += 1;
          st.lastError = `SCHEMA_ERROR: ${validated.error.issues[0]?.message ?? 'invalid json'}`;
          lastError = st.lastError;
          // Try next available model on malformed JSON
          const nextModel = available[i + 1] ?? 'LOCAL_FALLBACK';
          this.recordRotation(nowMs, model, nextModel, 'JSON_SCHEMA_MISMATCH');
          continue;
        }

        // Success!
        st.totalSuccesses += 1;
        st.status = 'ACTIVE';
        st.consecutive429s = 0;
        st.cooldownUntil = 0;
        st.lastError = null;
        if (this.lastSuccessfulModel === model) {
          this.recoverySuccessStreak += 1;
        } else {
          this.lastSuccessfulModel = model;
          this.recoverySuccessStreak = 0;
        }

        return {
          ok: true,
          data: validated.data,
          modelUsed: model,
          fallbackRequired: false,
          hops,
        };
      } catch (err) {
        st.totalFailures += 1;
        const info = classifyApiError(err);
        st.lastError = info.message;
        lastError = info.message;
        const nextModel = available[i + 1] ?? 'LOCAL_FALLBACK';

        if (info.kind === '429_DAILY') {
          st.status = 'EXHAUSTED';
          st.dailyExhaustedUntil = getNextPacificMidnightMs(nowMs);
          st.consecutive429s += 1;
          this.recordRotation(nowMs, model, nextModel, 'RPD_DAILY_EXHAUSTED', 429);
        } else if (info.kind === '429_RPM') {
          const backoffIdx = Math.min(BACKOFF_LADDER_MS.length - 1, st.consecutive429s);
          st.status = 'COOLDOWN';
          st.cooldownUntil = nowMs + BACKOFF_LADDER_MS[backoffIdx];
          st.consecutive429s += 1;
          this.recordRotation(
            nowMs,
            model,
            nextModel,
            `429_COOLDOWN_${BACKOFF_LADDER_MS[backoffIdx] / 1000}S`,
            429
          );
        } else if (info.kind === '404') {
          st.status = 'UNSUPPORTED';
          st.cooldownUntil = nowMs + UNSUPPORTED_SKIP_MS;
          this.recordRotation(nowMs, model, nextModel, '404_MODEL_UNSUPPORTED', 404);
        } else if (info.kind === '503') {
          st.status = 'COOLDOWN';
          st.cooldownUntil = nowMs + UNAVAILABLE_COOLDOWN_MS;
          this.recordRotation(nowMs, model, nextModel, '503_UNAVAILABLE', 503);
        } else {
          st.status = 'ERROR';
          st.cooldownUntil = nowMs + 45_000;
          this.recordRotation(nowMs, model, nextModel, 'API_ERROR', info.statusCode);
        }
      }
    }

    return {
      ok: false,
      data: null,
      modelUsed: null,
      fallbackRequired: true,
      hops,
      error: lastError,
    };
  }

  public getSnapshot(nowMs = Date.now()): RotatorSnapshot {
    this.refreshStatuses(nowMs);
    const models = this.chain.map((m) => ({ ...this.statuses.get(m)! }));
    const available = this.getAvailableModels(nowMs);
    const fallbackActive = !this.hasApiKey() || available.length === 0;
    const activeModel = fallbackActive ? 'LOCAL_FALLBACK' : available[0];

    let statusLabel: string;
    if (!this.hasApiKey()) {
      statusLabel = 'ALL_FREE_MODELS_COOLDOWN (로컬 비상 브레인 가동 중 · API 키 미설정)';
    } else if (available.length === 0) {
      statusLabel = 'ALL_FREE_MODELS_COOLDOWN (로컬 비상 브레인 가동 중)';
    } else {
      statusLabel = `ACTIVE · ${activeModel}`;
    }

    return {
      activeModel,
      fallbackActive,
      statusLabel,
      hasApiKey: this.hasApiKey(),
      models,
      recentRotations: [...this.recentRotations].slice(-12),
    };
  }

  public serialize(): PersistedRotatorState {
    return {
      models: this.chain.map((m) => ({ ...this.statuses.get(m)! })),
      recentRotations: this.recentRotations.slice(-20),
      lastSuccessfulModel: this.lastSuccessfulModel,
    };
  }
}
