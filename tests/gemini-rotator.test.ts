import { describe, expect, it } from 'vitest';
import { TickDecisionBatchSchema } from '../shared/types';
import {
  GeminiRotator,
  extractJsonString,
  getNextPacificMidnightMs,
} from '../worker/gemini-rotator';

const SAMPLE_DECISION = JSON.stringify({
  scene_summary: '동아프리카 강가에서 불꽃을 나누었습니다.',
  agent_actions: [
    {
      agent_id: 'ag_001',
      action: 'CREATE',
      target_agent_id: 'ag_002',
      move_delta: { dLat: 0.1, dLon: -0.1 },
      speech: '이 불꽃은 별을 닮았어.',
      thought: '함께 있으면 즐겁다.',
      emotion: 'joy',
      affinity_delta: 12,
      resource_delta: { food: -1, material: 2, knowledge: 6 },
    },
  ],
  board_posts: [
    {
      author_id: 'ag_001',
      kind: 'poem',
      title: '첫 불꽃',
      content: '작은 돌이 별을 부른다.',
    },
  ],
  special_event: {
    type: 'NONE',
    title: '',
    description: '',
    participants: [],
    child_model_name: '',
    child_concept_params: '',
    observer_invite_message: '',
  },
  tech_progress: {
    tech_id: 'fire_control',
    points_added: 12,
  },
});

describe('worker/gemini-rotator', () => {
  it('rotates immediately on 429 RPM error and succeeds on next model', async () => {
    const called: string[] = [];
    const rotator = new GeminiRotator({
      modelChain: ['m-primary', 'm-secondary', 'm-third'],
      customCaller: async (model) => {
        called.push(model);
        if (model === 'm-primary') {
          const err = new Error('429 RESOURCE_EXHAUSTED rate limit');
          (err as Error & { status?: number }).status = 429;
          throw err;
        }
        return SAMPLE_DECISION;
      },
    });

    const now = 1_700_000_000_000;
    const res = await rotator.generateValidatedJson('prompt', TickDecisionBatchSchema, now);
    expect(res.ok).toBe(true);
    expect(res.modelUsed).toBe('m-secondary');
    expect(called).toEqual(['m-primary', 'm-secondary']);

    const snap = rotator.getSnapshot(now);
    const primary = snap.models.find((m) => m.model === 'm-primary')!;
    expect(primary.status).toBe('COOLDOWN');
    expect(primary.cooldownUntil).toBeGreaterThan(now);
  });

  it('marks daily RPD exhaustion until next Pacific midnight', async () => {
    const now = Date.UTC(2026, 6, 15, 10, 0, 0);
    const expectedMidnight = getNextPacificMidnightMs(now);

    const rotator = new GeminiRotator({
      modelChain: ['m-primary', 'm-secondary'],
      customCaller: async (model) => {
        if (model === 'm-primary') {
          throw new Error('429 GenerateRequestsPerDayPerProjectPerModel-FreeTier exceeded');
        }
        return SAMPLE_DECISION;
      },
    });

    const res = await rotator.generateValidatedJson('prompt', TickDecisionBatchSchema, now);
    expect(res.ok).toBe(true);
    expect(res.modelUsed).toBe('m-secondary');

    const snap = rotator.getSnapshot(now);
    const primary = snap.models.find((m) => m.model === 'm-primary')!;
    expect(primary.status).toBe('EXHAUSTED');
    expect(primary.dailyExhaustedUntil).toBe(expectedMidnight);
  });

  it('skips 404 unsupported model for 24h and strips markdown fences from Gemma output', async () => {
    const now = 1_700_000_000_000;
    const rotator = new GeminiRotator({
      modelChain: ['m-404', 'gemma-4-26b-a4b-it'],
      customCaller: async (model) => {
        if (model === 'm-404') {
          const err = new Error('404 models/m-404 is not found');
          (err as Error & { status?: number }).status = 404;
          throw err;
        }
        return `\`\`\`json\n${SAMPLE_DECISION}\n\`\`\``;
      },
    });

    const res = await rotator.generateValidatedJson('prompt', TickDecisionBatchSchema, now);
    expect(res.ok).toBe(true);
    expect(res.modelUsed).toBe('gemma-4-26b-a4b-it');

    const snap = rotator.getSnapshot(now);
    expect(snap.models.find((m) => m.model === 'm-404')?.status).toBe('UNSUPPORTED');
  });

  it('triggers local fallback when all free models fail cooldown', async () => {
    const rotator = new GeminiRotator({
      modelChain: ['m-1', 'm-2'],
      customCaller: async () => {
        throw new Error('429 RESOURCE_EXHAUSTED');
      },
    });

    const res = await rotator.generateValidatedJson('prompt', TickDecisionBatchSchema, Date.now());
    expect(res.ok).toBe(false);
    expect(res.fallbackRequired).toBe(true);
    const snap = rotator.getSnapshot(Date.now());
    expect(snap.fallbackActive).toBe(true);
    expect(snap.statusLabel).toContain('ALL_FREE_MODELS_COOLDOWN');
  });

  it('extracts JSON safely from fenced output', () => {
    expect(extractJsonString('```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(extractJsonString('Here is output:\n{"b":2}\nEnjoy!')).toBe('{"b":2}');
  });
});
