import type { MiniBrainSpec } from '../shared/types';

export interface MiniBrainWeights {
  id: string;
  name: string;
  parentIds: string[];
  generation: number;
  conceptParams: string;
  vocab: string[];
  /** bigram transition map: token -> { nextToken: weight } */
  bigrams: Record<string, Record<string, number>>;
  /** associative topic weights from parents & creations */
  tokenWeights: Record<string, number>;
  corpusSentences: number;
  maturity: number;
  lossEstimate: number;
  modelTier: string;
  lastUtterance: string;
  createdAtTick: number;
  createdAtYear: number;
  utteranceLog: Array<{ tick: number; year: number; text: string; prompt: string }>;
}

const START_TOKEN = '<BOS>';
const END_TOKEN = '<EOS>';

const CHILD_NAMES = [
  '루나', '노아', '세라', '미오', '아린', '엘라', '하늘', '토리',
  '리안', '시온', '다온', '유나', '카엘', '솔비', '나래', '이안',
  '벨라', '로아', '테라', '가온', '해솔', '보라', '세이', '린',
];

function tokenize(text: string): string[] {
  return text
    .replace(/["'“”‘’()[\]{},.!?;:/\\|~`@#$%^&*+=<>—–-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && t.length <= 24);
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickSeeded<T>(arr: T[], seed: number): T {
  return arr[seed % arr.length];
}

export function pickChildModelName(existingCount: number, parentAName: string, parentBName: string): string {
  const seed = hashString(`${parentAName}_${parentBName}_${existingCount}`);
  const base = pickSeeded(CHILD_NAMES, seed);
  const conceptParams = pickConceptParams(existingCount);
  return `${base}-${conceptParams}`;
}

export function pickConceptParams(existingCount: number): string {
  const tiers = ['120K', '180K', '320K', '480K', '600K', '850K', '1.2M'];
  return tiers[Math.min(tiers.length - 1, Math.floor(existingCount / 2))];
}

export function tierForMaturity(maturity: number, modelChain: string[]): string {
  if (maturity < 35) return 'MiniBrain-Direct';
  const reversed = [...modelChain].reverse();
  if (maturity < 65) {
    return reversed[0] ?? 'gemma-4-26b-a4b-it';
  }
  if (maturity < 90) {
    return reversed[Math.min(2, reversed.length - 1)] ?? 'gemini-3.1-flash-lite';
  }
  return modelChain[Math.min(1, modelChain.length - 1)] ?? 'gemini-3.8-flash';
}

function addTransition(
  bigrams: Record<string, Record<string, number>>,
  from: string,
  to: string,
  delta: number
): void {
  if (!bigrams[from]) bigrams[from] = {};
  bigrams[from][to] = (bigrams[from][to] ?? 0) + delta;
}

export function trainMiniBrainOnSentences(brain: MiniBrainWeights, sentences: string[], weight = 1.0): void {
  const vocabSet = new Set(brain.vocab);

  for (const sentence of sentences) {
    const tokens = tokenize(sentence);
    if (tokens.length === 0) continue;

    brain.corpusSentences += 1;
    let prev = START_TOKEN;
    for (const tok of tokens) {
      vocabSet.add(tok);
      brain.tokenWeights[tok] = Math.min(25, (brain.tokenWeights[tok] ?? 0) + weight);
      addTransition(brain.bigrams, prev, tok, weight);
      prev = tok;
    }
    addTransition(brain.bigrams, prev, END_TOKEN, weight * 0.7);
  }

  // Cap vocab & bigrams to keep SQLite rows compact and fast
  const sortedVocab = [...vocabSet]
    .sort((a, b) => (brain.tokenWeights[b] ?? 0) - (brain.tokenWeights[a] ?? 0))
    .slice(0, 220);
  brain.vocab = sortedVocab;

  const allowed = new Set(sortedVocab);
  for (const from of Object.keys(brain.bigrams)) {
    if (from !== START_TOKEN && !allowed.has(from)) {
      delete brain.bigrams[from];
      continue;
    }
    const nexts = brain.bigrams[from];
    for (const to of Object.keys(nexts)) {
      if (to !== END_TOKEN && !allowed.has(to)) {
        delete nexts[to];
      }
    }
  }

  // Decrease conceptual loss smoothly as corpus grows
  brain.lossEstimate = Number(
    Math.max(0.42, 3.85 * Math.exp(-brain.corpusSentences / 18) + 0.32).toFixed(3)
  );
}

/**
 * Create a brand-new functioning lightweight JS N-gram/Bigram MiniBrain
 * inheriting vocabulary, personality words, and corpus transitions from both parents.
 */
export function createMiniBrain(params: {
  id: string;
  name: string;
  parentIds: [string, string];
  parentACorpus: string[];
  parentBCorpus: string[];
  parentATraits: string[];
  parentBTraits: string[];
  generation: number;
  conceptParams: string;
  tick: number;
  year: number;
  customPrompt?: string;
}): MiniBrainWeights {
  const brain: MiniBrainWeights = {
    id: params.id,
    name: params.name,
    parentIds: params.parentIds,
    generation: params.generation,
    conceptParams: params.conceptParams,
    vocab: [],
    bigrams: {},
    tokenWeights: {},
    corpusSentences: 0,
    maturity: 8,
    lossEstimate: 3.6,
    modelTier: 'MiniBrain-Direct',
    lastUtterance: '',
    createdAtTick: params.tick,
    createdAtYear: params.year,
    utteranceLog: [],
  };

  const baseSeedSentences = [
    '아 배고픈데 오늘 저녁 뭐 먹지 진짜',
    '추워 죽겠네 다들 모닥불 옆으로 좀 모여라',
    '강 건너 애들 또 우리 자원 노리는 거 아님',
    '무기 챙겨서 나가자 질 수 없지',
    '집 다 지으면 치킨 말고 고기 구워 먹자',
    '눈 와서 예쁘긴 한데 손가락 얼겠다',
    '아까 그 말투 완전 웃겼음ㅋㅋ',
    '빨리 더 센 무기 만들어야 됨',
  ];

  trainMiniBrainOnSentences(brain, baseSeedSentences, 1.0);
  trainMiniBrainOnSentences(brain, params.parentACorpus.slice(-8), 1.2);
  trainMiniBrainOnSentences(brain, params.parentBCorpus.slice(-8), 1.1);

  // Subtle mutation: boost a couple random inherited tokens
  const seed = hashString(`${params.id}_${params.tick}`);
  if (brain.vocab.length >= 2) {
    const t1 = pickSeeded(brain.vocab, seed);
    const t2 = pickSeeded(brain.vocab, seed + 7);
    addTransition(brain.bigrams, t1, t2, 0.9);
  }

  const firstSpeech = generateMiniBrainUtterance(
    brain,
    params.customPrompt ?? '탄생 인사',
    seed,
    params.tick,
    params.year
  );
  brain.lastUtterance = firstSpeech;
  return brain;
}

/**
 * Sample an utterance from the MiniBrain's bigram transition graph.
 * Deterministic when given a seed so tests and Workers stay reproducible.
 */
export function generateMiniBrainUtterance(
  brain: MiniBrainWeights,
  promptContext: string,
  seed: number,
  tick: number,
  year: number,
  maxTokens = 10
): string {
  const rng = (() => {
    let s = seed >>> 0 || 123456789;
    return () => {
      s = (Math.imul(1664525, s) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  })();

  const promptTokens = tokenize(promptContext).filter((t) => brain.bigrams[t]);
  let current =
    promptTokens.length > 0
      ? promptTokens[Math.floor(rng() * promptTokens.length)]
      : START_TOKEN;

  const out: string[] = [];
  if (current !== START_TOKEN) {
    out.push(current);
  }

  const visited = new Set<string>(out);
  for (let step = 0; step < maxTokens; step++) {
    const candidates = brain.bigrams[current];
    if (!candidates) break;
    const entries = Object.entries(candidates).filter(([tok]) => tok !== START_TOKEN);
    if (entries.length === 0) break;

    // Filter out already visited words lightly to avoid trivial loops
    const filtered = entries.filter(([tok]) => tok === END_TOKEN || !visited.has(tok));
    const pool = filtered.length > 0 ? filtered : entries;

    const total = pool.reduce((sum, [, w]) => sum + w, 0);
    let r = rng() * total;
    let chosen = pool[0][0];
    for (const [tok, w] of pool) {
      r -= w;
      if (r <= 0) {
        chosen = tok;
        break;
      }
    }

    if (chosen === END_TOKEN) {
      if (out.length >= 4) break;
      continue;
    }

    out.push(chosen);
    visited.add(chosen);
    current = chosen;
  }

  const rawText = out.length > 0 ? out.join(' ') : brain.vocab.slice(0, 5).join(' ');
  const polished = rawText ? `${rawText}.` : '불꽃... 별... 배우고 있어.';

  brain.lastUtterance = polished;
  brain.utteranceLog = [
    ...brain.utteranceLog.slice(-11),
    { tick, year, text: polished, prompt: promptContext.slice(0, 48) },
  ];

  return polished;
}

export function evolveMiniBrain(
  brain: MiniBrainWeights,
  newSentences: string[],
  modelChain: string[],
  maturityGain = 3.5
): void {
  if (newSentences.length > 0) {
    trainMiniBrainOnSentences(brain, newSentences, 0.85);
  }
  brain.maturity = Math.min(100, Math.round((brain.maturity + maturityGain) * 10) / 10);
  brain.modelTier = tierForMaturity(brain.maturity, modelChain);
}

export function toMiniBrainSpec(brain: MiniBrainWeights): MiniBrainSpec {
  let transitionCount = 0;
  for (const nexts of Object.values(brain.bigrams)) {
    transitionCount += Object.keys(nexts).length;
  }
  const learnedWordsSample = [...brain.vocab]
    .sort((a, b) => (brain.tokenWeights[b] ?? 0) - (brain.tokenWeights[a] ?? 0))
    .slice(0, 14);

  return {
    id: brain.id,
    name: brain.name,
    parentIds: brain.parentIds,
    generation: brain.generation,
    conceptParams: brain.conceptParams,
    vocabSize: brain.vocab.length,
    transitionCount,
    corpusSentences: brain.corpusSentences,
    maturity: brain.maturity,
    lossEstimate: brain.lossEstimate,
    modelTier: brain.modelTier,
    lastUtterance: brain.lastUtterance,
    createdAtTick: brain.createdAtTick,
    createdAtYear: brain.createdAtYear,
    learnedWordsSample,
    utteranceLog: brain.utteranceLog.slice(-8),
  };
}
