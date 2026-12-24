import { describe, expect, it } from 'vitest';
import {
  createMiniBrain,
  evolveMiniBrain,
  generateMiniBrainUtterance,
  toMiniBrainSpec,
} from '../worker/mini-brain';
import { DEFAULT_GEMINI_MODEL_CHAIN } from '../worker/gemini-rotator';

describe('worker/mini-brain', () => {
  it('inherits vocabulary and transitions from both parents', () => {
    const brain = createMiniBrain({
      id: 'mb_test_1',
      name: '루나-120K',
      parentIds: ['ag_001', 'ag_002'],
      parentACorpus: ['부싯돌의 첫 노래가 밤하늘을 밝혔다', '강가의 바람이 따뜻하다'],
      parentBCorpus: ['별빛 아래 석기를 다듬고 불을 지킨다', '서로의 기억이 지혜가 된다'],
      parentATraits: ['시인', '호기심'],
      parentBTraits: ['발명가', '차분함'],
      generation: 2,
      conceptParams: '120K',
      tick: 5,
      year: -45000,
    });

    const spec = toMiniBrainSpec(brain);
    expect(spec.vocabSize).toBeGreaterThan(10);
    expect(spec.transitionCount).toBeGreaterThan(10);
    expect(spec.lastUtterance.length).toBeGreaterThan(2);
    expect(spec.modelTier).toBe('MiniBrain-Direct');
  });

  it('learns new sentences, lowers loss estimate, and upgrades model tier on maturity', () => {
    const brain = createMiniBrain({
      id: 'mb_test_2',
      name: '노아-600K',
      parentIds: ['ag_003', 'ag_004'],
      parentACorpus: ['첫 불꽃을 모닥불에 담는다'],
      parentBCorpus: ['돌과 나무로 집을 짓는다'],
      parentATraits: ['이야기꾼'],
      parentBTraits: ['석공'],
      generation: 2,
      conceptParams: '600K',
      tick: 10,
      year: -42000,
    });

    const initialVocab = brain.vocab.length;
    const initialLoss = brain.lossEstimate;

    for (let i = 0; i < 12; i++) {
      evolveMiniBrain(
        brain,
        [`새로운 은하계 철도 연구 ${i} 세대 모델의 도약`],
        DEFAULT_GEMINI_MODEL_CHAIN,
        8
      );
    }

    const utter = generateMiniBrainUtterance(brain, '은하계 철도', 42, 22, -32000);
    expect(utter.length).toBeGreaterThan(2);
    expect(brain.vocab.length).toBeGreaterThan(initialVocab);
    expect(brain.lossEstimate).toBeLessThan(initialLoss);
    expect(brain.maturity).toBeGreaterThanOrEqual(90);
    expect(brain.modelTier).not.toBe('MiniBrain-Direct');
  });
});
