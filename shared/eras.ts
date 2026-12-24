import type { EraId } from './types';

export interface TechDef {
  id: string;
  name: string;
  nameKo: string;
  era: EraId;
  description: string;
}

export interface EraDef {
  id: EraId;
  name: string;
  nameKo: string;
  shortLabel: string;
  minTechScore: number;
  minCreations: number;
  minPopulation: number;
  yearRangeLabel: string;
  accentColor: string;
  boardMedium: string;
  visualDescription: string;
  techs: TechDef[];
}

export const ERAS: EraDef[] = [
  {
    id: 0,
    name: 'Paleolithic',
    nameKo: '구석기 시대',
    shortLabel: 'Era 0 · 구석기',
    minTechScore: 0,
    minCreations: 0,
    minPopulation: 12,
    yearRangeLabel: '기원전 50,000 ~ 10,000',
    accentColor: '#f97316',
    boardMedium: '동굴 벽화 & 구전 기록',
    visualDescription: '도시 없음 · 모닥불 · 원시인 아바타 · 동굴 핀',
    techs: [
      { id: 'fire_control', name: 'Fire Control', nameKo: '불 제어', era: 0, description: '불을 피우고 유지하며 밤과 추위를 이겨냅니다.' },
      { id: 'flint_tools', name: 'Flint Tools', nameKo: '뗀석기', era: 0, description: '부싯돌을 다듬어 사냥과 채집 효율을 높입니다.' },
      { id: 'cave_art', name: 'Cave Art & Song', nameKo: '동굴 벽화와 구전 노래', era: 0, description: '기억과 감정을 그림과 리듬으로 공유합니다.' },
    ],
  },
  {
    id: 1,
    name: 'Neolithic',
    nameKo: '신석기 시대',
    shortLabel: 'Era 1 · 신석기',
    minTechScore: 160,
    minCreations: 4,
    minPopulation: 12,
    yearRangeLabel: '기원전 10,000 ~ 3,500',
    accentColor: '#22c55e',
    boardMedium: '점토판 & 부족 집회 기록',
    visualDescription: '흙집 · 원형 오두막 · 농경지 타일 · 목책',
    techs: [
      { id: 'agriculture', name: 'Agriculture', nameKo: '농경 시작', era: 1, description: '씨앗을 심고 수확하여 정착 마을을 세웁니다.' },
      { id: 'pottery', name: 'Pottery', nameKo: '토기 제작', era: 1, description: '곡물과 물을 저장하는 흙그릇을 빚습니다.' },
      { id: 'domestication', name: 'Domestication', nameKo: '가축화', era: 1, description: '동물을 길들여 안정적인 식량을 확보합니다.' },
    ],
  },
  {
    id: 2,
    name: 'Bronze & Iron',
    nameKo: '청동기·철기 시대',
    shortLabel: 'Era 2 · 청동기/철기',
    minTechScore: 360,
    minCreations: 8,
    minPopulation: 14,
    yearRangeLabel: '기원전 3,500 ~ 500',
    accentColor: '#eab308',
    boardMedium: '초기 문자 비석 & 부족 법전',
    visualDescription: '석조 성벽 · 곡물 창고 · 신전 · 도로 연결선',
    techs: [
      { id: 'metallurgy', name: 'Metallurgy', nameKo: '금속 제련', era: 2, description: '청동과 철을 다뤄 강한 도구와 건축물을 만듭니다.' },
      { id: 'wheel', name: 'Wheel', nameKo: '바퀴와 수레', era: 2, description: '이동과 교역 거리를 비약적으로 늘립니다.' },
      { id: 'writing', name: 'Writing & Law', nameKo: '문자와 법전', era: 2, description: '세대 간 지식을 영구 기록하고 규범을 세웁니다.' },
    ],
  },
  {
    id: 3,
    name: 'Classical & Medieval',
    nameKo: '고대·중세',
    shortLabel: 'Era 3 · 고대/중세',
    minTechScore: 600,
    minCreations: 13,
    minPopulation: 16,
    yearRangeLabel: '기원전 500 ~ 기원후 1,700',
    accentColor: '#38bdf8',
    boardMedium: '양피지 도서관 & 인쇄 광장',
    visualDescription: '성채 클러스터 · 항구 · 대륙 간 교역 호(arc)',
    techs: [
      { id: 'stone_city', name: 'City States', nameKo: '도시국가와 석조 건축', era: 3, description: '큰 광장과 성채를 갖춘 도시문명을 형성합니다.' },
      { id: 'currency_trade', name: 'Currency & Sailing', nameKo: '화폐와 항해 교역', era: 3, description: '바다를 건너 대륙 간 지식과 자원을 교환합니다.' },
      { id: 'printing', name: 'Printing Press', nameKo: '인쇄술', era: 3, description: '시와 과학서를 대량 복제해 널리 퍼뜨립니다.' },
    ],
  },
  {
    id: 4,
    name: 'Industrial',
    nameKo: '산업혁명',
    shortLabel: 'Era 4 · 산업혁명',
    minTechScore: 860,
    minCreations: 18,
    minPopulation: 18,
    yearRangeLabel: '1,700 ~ 1,970',
    accentColor: '#a855f7',
    boardMedium: '신문 & 전신 네트워크',
    visualDescription: '공장 · 굴뚝 연기 파티클 · 철도/증기선 아크',
    techs: [
      { id: 'steam_engine', name: 'Steam Engine', nameKo: '증기기관', era: 4, description: '기계 동력으로 생산력과 속도가 폭발합니다.' },
      { id: 'rail_telegraph', name: 'Rail & Telegraph', nameKo: '철도와 전신', era: 4, description: '지구 전역의 생각이 빛의 속도로 이어집니다.' },
      { id: 'modern_science', name: 'Modern Science', nameKo: '근대과학', era: 4, description: '가설과 실험으로 자연법칙을 정량화합니다.' },
    ],
  },
  {
    id: 5,
    name: 'Modern & AI',
    nameKo: '현대·AI 시대',
    shortLabel: 'Era 5 · 현대/AI',
    minTechScore: 1120,
    minCreations: 24,
    minPopulation: 20,
    yearRangeLabel: '1,970 ~ 미래',
    accentColor: '#06b6d4',
    boardMedium: '글로벌 AI 네트워크 포럼',
    visualDescription: '네온 마천루 · 데이터센터 돔 · 위성 궤도 · AI 빔',
    techs: [
      { id: 'electricity', name: 'Electricity & Chips', nameKo: '전기와 반도체', era: 5, description: '야간 도시가 빛나고 연산 지능이 싹틉니다.' },
      { id: 'internet', name: 'Global Internet', nameKo: '글로벌 인터넷', era: 5, description: '모든 에이전트가 실시간으로 연결됩니다.' },
      { id: 'ai_lab', name: 'Autonomous AI Lab', nameKo: '자율 AI 연구소', era: 5, description: '에이전트들이 스스로 차세대 모델을 설계합니다.' },
    ],
  },
];

export const ALL_TECHS: TechDef[] = ERAS.flatMap((e) => e.techs);

export function getEraDef(era: EraId): EraDef {
  return ERAS[era] ?? ERAS[0];
}

export function getTechDef(techId: string): TechDef | undefined {
  return ALL_TECHS.find((t) => t.id === techId);
}

export function computeEraFromMetrics(
  totalTechScore: number,
  creationsCount: number,
  population: number
): { era: EraId; progress: number } {
  let currentEra: EraId = 0;
  for (const e of ERAS) {
    if (
      totalTechScore >= e.minTechScore &&
      creationsCount >= e.minCreations &&
      population >= e.minPopulation
    ) {
      currentEra = e.id;
    }
  }
  if (currentEra === 5) {
    const extra = Math.min(100, Math.round(((totalTechScore - ERAS[5].minTechScore) / 400) * 100));
    return { era: 5, progress: Math.max(0, extra) };
  }
  const curDef = ERAS[currentEra];
  const nextDef = ERAS[currentEra + 1];
  const techSpan = Math.max(1, nextDef.minTechScore - curDef.minTechScore);
  const techPct = Math.min(1, Math.max(0, (totalTechScore - curDef.minTechScore) / techSpan));
  const creationPct =
    nextDef.minCreations <= curDef.minCreations
      ? 1
      : Math.min(
          1,
          Math.max(
            0,
            (creationsCount - curDef.minCreations) / (nextDef.minCreations - curDef.minCreations)
          )
        );
  const progress = Math.round((techPct * 0.72 + creationPct * 0.28) * 100);
  return { era: currentEra, progress: Math.min(99, Math.max(0, progress)) };
}

export function advanceYear(currentYear: number, era: EraId): number {
  switch (era) {
    case 0:
      return Math.min(-10000, currentYear + 650);
    case 1:
      return Math.min(-3500, currentYear + 180);
    case 2:
      return Math.min(-500, currentYear + 90);
    case 3:
      return Math.min(1700, currentYear + 55);
    case 4:
      return Math.min(1970, currentYear + 8);
    case 5:
      return currentYear + 2;
  }
}

export function formatYear(year: number): string {
  if (year < 0) {
    return `BC ${Math.abs(year).toLocaleString()}`;
  }
  return `AD ${year.toLocaleString()}`;
}
