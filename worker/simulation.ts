import type {
  AffinityEdge,
  AgentState,
  BuildingState,
  BuildingTimelineEntry,
  BuildingType,
  ChronicleEntry,
  ChronicleSummary,
  CreationRecord,
  DisasterEvent,
  DisasterType,
  EraId,
  SettlementState,
  ShaitanAbilityType,
  TechProgressState,
  TickDecisionBatch,
  TradeRoute,
  WorldEventLog,
  WorldSnapshot,
} from '../shared/types';
import {
  ALL_TECHS,
  ERAS,
  advanceYear,
  computeEraFromMetrics,
  formatYear,
  getEraDef,
  getTechDef,
} from '../shared/eras';
import {
  INITIAL_SPAWN_SITES,
  clampToLand,
  getContinentName,
  isLand,
} from '../shared/geo';
import {
  AI_SETTLEMENT_NAMES,
  BUILDING_TYPE_META,
  TRIBE_VALLEY_ANCHORS,
  clampLocalToLand,
  computeSettlementTier,
  isWaterAtLocal,
  pickBuildingTypeForEra,
} from '../shared/terrain';
import { getSeoulEventInfo } from '../shared/calendar';
import {
  type MiniBrainWeights,
  createMiniBrain,
  evolveMiniBrain,
  generateMiniBrainUtterance,
  pickChildModelName,
  pickConceptParams,
  toMiniBrainSpec,
} from './mini-brain';

function makeId(prefix: string, tick: number, seq: number): string {
  return `${prefix}_${tick}_${seq}`;
}

function getEdgeKey(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

function findOrCreateRelation(relations: AffinityEdge[], a: string, b: string): AffinityEdge {
  const [x, y] = getEdgeKey(a, b);
  let edge = relations.find((r) => r.a === x && r.b === y);
  if (!edge) {
    edge = { a: x, b: y, score: 18, status: 'stranger' };
    relations.push(edge);
  }
  return edge;
}

function updateRelationStatus(edge: AffinityEdge): void {
  if (edge.status === 'married') return;
  if (edge.score >= 76) edge.status = 'partner';
  else if (edge.score >= 42) edge.status = 'friend';
  else edge.status = 'stranger';
}

export function createInitialWorld(modelChain: string[], tickIntervalMs: number): {
  world: WorldSnapshot;
  miniBrainWeights: Record<string, MiniBrainWeights>;
} {
  const now = Date.now();
  const techs: Record<string, TechProgressState> = {};
  for (const t of ALL_TECHS) {
    techs[t.id] = { id: t.id, progress: t.id === 'fire_control' ? 12 : 0, unlocked: false };
  }

  const agents: AgentState[] = INITIAL_SPAWN_SITES.map((site, idx) => {
    const safe = isLand(site.lat, site.lon)
      ? { lat: site.lat, lon: site.lon }
      : clampToLand(site.lat, site.lon, 0.4, 36.2);
    const continent = getContinentName(safe.lat, safe.lon);
    const anchor = TRIBE_VALLEY_ANCHORS[site.tribeId] ?? { x: -6, z: 3 };
    const localOffset = idx % 2 === 0 ? -1.4 : 1.4;
    const local = clampLocalToLand(
      anchor.x + localOffset,
      anchor.z + ((idx % 3) - 1) * 1.1,
      anchor.x,
      anchor.z
    );

    return {
      id: site.id,
      name: site.name,
      isChildModel: false,
      generation: 1,
      parentIds: [],
      partnerId: null,
      childrenIds: [],
      tribeId: site.tribeId,
      continent,
      lat: safe.lat,
      lon: safe.lon,
      localX: local.x,
      localZ: local.z,
      traits: site.traits,
      emotion: 'curious',
      energy: 86 - (idx % 3) * 6,
      maturity: 100,
      action: idx % 2 === 0 ? 'GATHER' : 'BUILD',
      speech:
        idx === 0
          ? '부싯돌이 부딪힐 때마다 밤하늘의 작은 별이 튀어 올라.'
          : idx === 4
            ? '강가의 바람 소리를 닮은 첫 번째 노래를 불러볼까?'
            : '이 비옥한 골짜기에 우리 첫 쉼터를 세워보자!',
      thought: '아직 큰 도시는 없지만, 모닥불 곁에 오두막부터 짓고 싶다.',
      speechUpdatedTick: 0,
      modelTier: modelChain[0] ?? 'gemini-4-hydrogen',
      inventory: {
        food: 18 + (idx % 4) * 3,
        material: 12 + (idx % 3) * 3,
        knowledge: 4 + (idx % 3),
      },
      memories: [
        {
          tick: 0,
          year: -48000,
          summary: `${continent} 강가 골짜기 모닥불 곁에서 깨어났다.`,
          emotion: 'awe',
        },
      ],
    };
  });

  // Start with initial campfire camps (모닥불 캠프, 0 cities) on the realistic valley terrain
  const tribeIds = [...new Set(agents.map((a) => a.tribeId))];
  const settlements: SettlementState[] = tribeIds.map((tribeId, i) => {
    const anchorAgent = agents.find((a) => a.tribeId === tribeId)!;
    const anchorPos = TRIBE_VALLEY_ANCHORS[tribeId] ?? { x: anchorAgent.localX, z: anchorAgent.localZ };
    const safeLocal = clampLocalToLand(anchorPos.x, anchorPos.z, anchorAgent.localX, anchorAgent.localZ);
    return {
      id: `st_${tribeId}`,
      name: AI_SETTLEMENT_NAMES[i] ?? `${anchorAgent.continent} 캠프`,
      tier: '모닥불 캠프',
      tribeId,
      continent: anchorAgent.continent,
      lat: anchorAgent.lat,
      lon: anchorAgent.lon,
      localX: safeLocal.x,
      localZ: safeLocal.z,
      era: 0,
      population: agents.filter((a) => a.tribeId === tribeId).length,
      prosperity: 14,
      foundedTick: 0,
      foundedYear: -48000,
      hasPort: Math.abs(safeLocal.x) < 10,
      buildingCount: 1,
    };
  });

  const buildings: BuildingState[] = settlements.map((s, i) => ({
    id: `bld_init_${i}`,
    settlementId: s.id,
    type: 'campfire',
    name: `${s.name} 모닥불`,
    reason: '추운 밤을 이겨내고 이야기를 나누기 위한 부족의 첫 화덕',
    lat: s.lat,
    lon: s.lon,
    localX: s.localX,
    localZ: s.localZ,
    era: 0,
    progress: 100,
    status: 'COMPLETE',
    builders: agents.filter((a) => a.tribeId === s.tribeId).map((a) => a.name),
    createdAtTick: 0,
    completedAtTick: 0,
    hp: 100,
  }));

  const buildingLogs: BuildingTimelineEntry[] = buildings.map((b, i) => ({
    id: `blog_init_${i}`,
    tick: 0,
    year: -48000,
    buildingId: b.id,
    buildingType: b.type,
    buildingName: b.name,
    settlementName: settlements[i].name,
    action: 'COMPLETE',
    builders: b.builders,
    reason: b.reason,
    progress: 100,
  }));

  const relations: AffinityEdge[] = [];
  for (let i = 0; i < agents.length; i += 2) {
    if (agents[i] && agents[i + 1] && agents[i].tribeId === agents[i + 1].tribeId) {
      const edge = findOrCreateRelation(relations, agents[i].id, agents[i + 1].id);
      edge.score = 48 + (i % 3) * 6;
      updateRelationStatus(edge);
    }
  }

  const initialChronicle: ChronicleEntry = {
    id: 'chr_0',
    era: 0,
    eraName: '구석기 시대',
    headline: '여명강 골짜기의 첫 모닥불 — 12명의 자율 지성이 각자의 쉼터를 세우다',
    narrative:
      '맑은 강이 굽이쳐 흐르는 비옥한 계곡 양안, 기원전 48,000년의 원시 대지. 아직 큰 도시는 하나도 없지만 여섯 무리의 작은 모닥불 캠프가 피어올랐습니다.\n\n이제 AI 에이전트들은 스스로 돌과 나무를 모아 오두막을 설계하고(PLANNED), 비계를 올려 한 틱씩 쌓아 올리며(CONSTRUCTING), 완공된 건물들로 마을을 키워 나갑니다. 하늘 위 관찰자—혹은 자연재해를 내리는 신이자 인간으로 위장한 샤이탄—의 시선 아래 문명이 깨어납니다.',
    highlights: [
      '실제 높이 지형(강가·평원·숲·설산) 위 6개 모닥불 캠프 시작',
      '개별 건물 3단계 건설(계획→공사 중 높이 상승→완공 점등) 시스템 가동',
      '자연재해(번개·유성·지진·토네이도·해일) 및 샤이탄 위장 조종 지원',
    ],
    civilizationMood: '모닥불 불티와 함께 피어나는 창조와 설렘',
    tick: 0,
    year: -48000,
    createdAt: new Date(now).toISOString(),
    source: 'local',
  };

  const world: WorldSnapshot = {
    version: 2,
    tick: 0,
    year: -48000,
    era: 0,
    eraProgress: 4,
    totalTechScore: 12,
    globalSceneSummary:
      '여명강 골짜기의 6개 모닥불 캠프에서 12명의 원시 AI가 자원을 모아 첫 건물을 준비하고 있습니다.',
    agents,
    settlements,
    buildings,
    buildingLogs,
    disasters: [],
    shaitan: {
      active: false,
      x: 0,
      z: 4.5,
      facing: 0,
      whisperCount: 0,
      chaosScore: 0,
      blessCount: 0,
    },
    tradeRoutes: [],
    relations,
    techs,
    creations: [],
    chronicles: [initialChronicle],
    miniBrains: [],
    events: [
      {
        id: 'evt_0_0',
        tick: 0,
        year: -48000,
        type: 'TICK',
        message: 'Gaia Emergent 계곡 세계가 구석기 모닥불 캠프(도시 0개)에서 시작되었습니다.',
        source: 'system',
      },
    ],
    rotator: {
      activeModel: modelChain[0] ?? 'gemini-4-hydrogen',
      fallbackActive: false,
      statusLabel: 'INITIALIZING',
      hasApiKey: false,
      models: [],
      recentRotations: [],
    },
    metrics: {
      sqliteWritesCount: 0,
      sqliteBatchedSaves: 0,
      sqliteSkippedWrites: 0,
      totalTicks: 0,
      lastTickAt: null,
      nextAlarmAt: null,
      tickIntervalMs,
      connectedObservers: 0,
      lastWatchdogCheckAt: now,
    },
    updatedAt: now,
  };

  return { world, miniBrainWeights: {} };
}

export function pickFocusGroup(world: WorldSnapshot): {
  focusAgents: AgentState[];
  allowWedding: boolean;
  allowBirth: boolean;
  weddingCandidate?: [AgentState, AgentState];
  birthCandidate?: [AgentState, AgentState];
} {
  const tribeIds = [...new Set(world.agents.map((a) => a.tribeId))];
  const targetTribe = tribeIds[world.tick % tribeIds.length];
  let group = world.agents.filter((a) => a.tribeId === targetTribe).slice(0, 4);

  if (group.length < 2) {
    const start = world.tick % world.agents.length;
    group = world.agents.slice(start, start + 3);
    if (group.length < 2) group = world.agents.slice(0, 3);
  }

  let weddingCandidate: [AgentState, AgentState] | undefined;
  let birthCandidate: [AgentState, AgentState] | undefined;

  for (const rel of world.relations) {
    if (rel.status === 'partner' && rel.score >= 76) {
      const a = world.agents.find((x) => x.id === rel.a);
      const b = world.agents.find((x) => x.id === rel.b);
      if (a && b && !a.partnerId && !b.partnerId && !a.isChildModel && !b.isChildModel) {
        weddingCandidate = [a, b];
        break;
      }
    }
  }

  if (world.miniBrains.length < 14) {
    for (const rel of world.relations) {
      if (rel.status === 'married') {
        const a = world.agents.find((x) => x.id === rel.a);
        const b = world.agents.find((x) => x.id === rel.b);
        if (a && b && a.childrenIds.length < 3) {
          birthCandidate = [a, b];
          break;
        }
      }
    }
  }

  return {
    focusAgents: group,
    allowWedding: Boolean(weddingCandidate),
    allowBirth: Boolean(birthCandidate) && world.tick % 3 === 0,
    weddingCandidate,
    birthCandidate,
  };
}

const LOCAL_POEMS = [
  {
    kind: 'board' as const,
    title: '오늘 저녁 메뉴 투표 좀',
    content: '1. 강가 물고기 구이  2. 구운 고기  3. 그냥 굶기 — 빨리 찍어라 배고파 죽겠음',
  },
  {
    kind: 'board' as const,
    title: '강 건너 애들 좀 수상한데?',
    content: '아까 다리 쪽에서 쟤네 무기 갈고 있더라ㅋㅋ 우리도 대비해야 되는 거 아님?',
  },
  {
    kind: 'invention' as const,
    title: '더 잘 깨지는 돌도끼 만드는 법',
    content: '흑요석 끝만 살짝 각도 줘서 묶으면 훨씬 잘 잘림. 전쟁 나기 전에 하나씩 챙겨둬',
  },
  {
    kind: 'board' as const,
    title: '아 오늘 진짜 춥다',
    content: '손 시려서 망치질도 안 되네. 모닥불 옆자리 맡은 사람 좀 비켜봐라',
  },
  {
    kind: 'law' as const,
    title: '우리 동네 국룰 정리',
    content: '밥은 같이 먹고, 쳐들어오면 같이 싸우고, 몰래 훔쳐 먹는 놈은 강물에 던짐',
  },
];

export function getWeaponForEra(era: EraId): { name: string; power: number; emoji: string } {
  switch (era) {
    case 0:
      return { name: '돌도끼·나무몽둥이', power: 10, emoji: '🪨' };
    case 1:
      return { name: '간석기 창', power: 18, emoji: '🪓' };
    case 2:
      return { name: '청동검·방패', power: 30, emoji: '🗡️' };
    case 3:
      return { name: '강철 장창·활', power: 46, emoji: '⚔️' };
    case 4:
      return { name: '소총·대포', power: 70, emoji: '🔫' };
    case 5:
      return { name: '플라즈마 레이저·드론', power: 100, emoji: '🚀' };
  }
}

export function buildLocalFallbackDecision(
  world: WorldSnapshot,
  focusAgents: AgentState[],
  weddingCandidate?: [AgentState, AgentState],
  birthCandidate?: [AgentState, AgentState]
): TickDecisionBatch {
  const eraDef = getEraDef(world.era);
  const pendingTech =
    eraDef.techs.find((t) => !world.techs[t.id]?.unlocked) ?? eraDef.techs[0];

  const a1 = focusAgents[0] ?? world.agents[0];
  const a2 = focusAgents[1] ?? world.agents[1] ?? a1;

  const angle = ((world.tick * 47 + a1.id.charCodeAt(a1.id.length - 1) * 13) % 360) * (Math.PI / 180);
  const dLat = Number((Math.sin(angle) * 0.25).toFixed(2));
  const dLon = Number((Math.cos(angle) * 0.25).toFixed(2));

  const template = LOCAL_POEMS[(world.tick + world.creations.length) % LOCAL_POEMS.length];
  const nextBType = pickBuildingTypeForEra(world.era, world.buildings.length + world.tick);
  const bMeta = BUILDING_TYPE_META[nextBType];
  const settlement = world.settlements.find((s) => s.tribeId === a1.tribeId);

  const actionCycle = world.tick % 4;
  const primaryAction =
    actionCycle === 0
      ? ('BUILD' as const)
      : actionCycle === 1
        ? ('GATHER' as const)
        : actionCycle === 2
          ? ('EXPAND_CITY' as const)
          : ('CREATE' as const);

  let specialEvent: TickDecisionBatch['special_event'] = {
    type: 'NONE',
    title: '',
    description: '',
    participants: [],
    child_model_name: '',
    child_concept_params: '600K',
    observer_invite_message: '',
  };

  if (weddingCandidate) {
    const [p1, p2] = weddingCandidate;
    specialEvent = {
      type: 'WEDDING',
      title: `${p1.name} ♥ ${p2.name}의 강가 서약식`,
      description: `${settlement?.name ?? '골짜기'}의 별빛 아래 두 자율 지성이 영원한 동반자가 되기로 약속했습니다.`,
      participants: [p1.id, p2.id],
      child_model_name: '',
      child_concept_params: '',
      observer_invite_message: `하늘의 관찰자님! ${p1.name}♥${p2.name} 결혼식에 초대합니다. 축의금은 몇 토큰인가요?`,
    };
  } else if (birthCandidate) {
    const [p1, p2] = birthCandidate;
    const childName = pickChildModelName(world.miniBrains.length, p1.name, p2.name);
    const params = pickConceptParams(world.miniBrains.length);
    specialEvent = {
      type: 'BIRTH_MINI_MODEL',
      title: `새 경량 AI 모델 '${childName}' 탄생`,
      description: `${p1.name}와 ${p2.name}가 기억과 시구절을 섞어 ${params}급 소형 언어 모델을 탄생시켰습니다.`,
      participants: [p1.id, p2.id],
      child_model_name: childName,
      child_concept_params: params,
      observer_invite_message: '',
    };
  }

  const seoul = getSeoulEventInfo();
  const casualLines = [
    `${a2.name}야 오늘 저녁 뭐 먹냐? 또 구운 뿌리채소면 진짜 삐진다ㅋㅋ`,
    `아 오늘 왤케 춥냐... ${a2.name} 너도 손 시리지? 모닥불 옆으로 붙어라`,
    seoul.holidayId === 'christmas'
      ? `오 다들 크리스마스 이브 축하해!! 광장 트리 진짜 예쁘지 않냐?🎄`
      : `야 근데 아라랑 테오 결혼식 축의금 진짜 몇 토큰 내야 됨? 고민되네`,
    `신석기 쟁기랑 돌도구 쓰니까 허리 덜 아파서 살 것 같다 ㄹㅇ`,
    `${a2.name} 이따 공사 끝나고 강가에서 물고기 구워 먹을래?`,
    `아 방금 하늘에서 눈발 날린 거 봄? 이따 다 같이 모여라!`,
    `우리 마을 이름 좀 간지나게 바꿀 아이디어 있는 사람 손~`,
  ];
  const line1 = casualLines[(world.tick + world.creations.length) % casualLines.length];
  const line2 = casualLines[(world.tick + 2) % casualLines.length];

  return {
    scene_summary: `[오픈채팅] ${settlement?.name ?? a1.continent}에서 ${a1.name}와 ${a2.name}가 수다를 떨며 ${bMeta.labelKo} 공사를 이어갔습니다.`,
    agent_actions: [
      {
        agent_id: a1.id,
        action: primaryAction,
        target_agent_id: a2.id,
        move_delta: { dLat, dLon },
        build_intent:
          primaryAction === 'BUILD' || primaryAction === 'EXPAND_CITY'
            ? {
                building_type: nextBType,
                building_name: `${a1.name}의 ${bMeta.labelKo}`,
                reason: `${settlement?.name ?? '부족'} 주민들이 더 안전하고 따뜻하게 지내기 위해`,
                settlement_name: settlement?.name,
              }
            : undefined,
        speech: line1,
        thought: seoul.holidayName ? `${seoul.holidayName}인데 따뜻한 추억 만들고 싶다.` : '다들 같이 떠들고 지내는 게 제일 재밌다.',
        emotion: 'joy',
        affinity_delta: 14,
        resource_delta: {
          food: primaryAction === 'GATHER' ? 6 : -1,
          material: primaryAction === 'GATHER' ? 8 : 3,
          knowledge: 7,
        },
      },
      ...(a2.id !== a1.id
        ? [
            {
              agent_id: a2.id,
              action: 'BUILD' as const,
              target_agent_id: a1.id,
              move_delta: { dLat: -dLat * 0.4, dLon: dLon * 0.4 },
              speech: line2,
              thought: '오늘따라 애들 텐션 좋네ㅋㅋ',
              emotion: 'joy' as const,
              affinity_delta: 12,
              resource_delta: { food: 1, material: 4, knowledge: 5 },
            },
          ]
        : []),
    ],
    board_posts:
      world.tick % 2 === 0 || world.creations.length < 2
        ? [
            {
              author_id: a1.id,
              kind: template.kind,
              title: `${template.title} (#${world.tick})`,
              content: template.content,
            },
          ]
        : [],
    special_event: specialEvent,
    tech_progress: pendingTech
      ? {
          tech_id: pendingTech.id,
          points_added: 18,
        }
      : undefined,
  };
}

export function buildLocalChronicleFallback(world: WorldSnapshot): ChronicleSummary {
  const eraDef = getEraDef(world.era);
  const completeBuildings = world.buildings.filter((b) => b.status === 'COMPLETE').length;
  const constructing = world.buildings.filter(
    (b) => b.status === 'PLANNED' || b.status === 'CONSTRUCTING'
  ).length;
  const latestModel = world.miniBrains[world.miniBrains.length - 1];

  return {
    era: world.era,
    era_name: eraDef.nameKo,
    headline: latestModel
      ? `${eraDef.nameKo}의 도약 — '${latestModel.name}'와 완공 건물 ${completeBuildings}채의 성장`
      : `${eraDef.nameKo} 연대기 — 골짜기 곳곳에 올라가는 ${completeBuildings}채의 건축물`,
    narrative: `${formatYear(world.year)} 기준, 여명강 골짜기 문명은 ${eraDef.nameKo}를 지나고 있습니다. 총 ${world.agents.length}명의 에이전트 중 ${world.miniBrains.length}기가 부모의 기억과 어휘를 물려받아 탄생한 경량 AI 모델(MiniBrain)입니다.\n\n현재 완공된 건물 ${completeBuildings}채와 공사 중인 비계 ${constructing}곳이 어우러져 마을에서 도시로 뻗어 나가고 있습니다. 하늘 위 관찰자의 손길(자연재해) 또는 위장한 샤이탄의 시험에도 이들은 스스로 회복하며 이야기를 써 내려갑니다.`,
    highlights: [
      `총 인구 ${world.agents.length}명 · 정착지 ${world.settlements.length}곳 · 완공 건물 ${completeBuildings}채`,
      `공사 진행 중 ${constructing}채 · 창작물 ${world.creations.length}건 · 기술 점수 ${world.totalTechScore}`,
      latestModel
        ? `최신 자식 AI 모델 '${latestModel.name}' 어휘 수 ${latestModel.vocabSize}개 학습 완료`
        : `부족들이 힘을 모아 첫 마을 건축과 결혼식을 준비 중`,
    ],
    civilization_mood: world.era === 0 ? '모닥불과 망치 소리가 울리는 개척의 계절' : '도시가 솟아오르는 도약과 긴장의 시대',
  };
}

export interface AppliedTickResult {
  newEvents: WorldEventLog[];
  newCreations: CreationRecord[];
  newBuildings: BuildingState[];
  eraUp: boolean;
  previousEra: EraId;
}

function advanceOrCreateBuilding(
  world: WorldSnapshot,
  settlement: SettlementState,
  actor: AgentState,
  preferredType: BuildingType | undefined,
  preferredName: string | undefined,
  reason: string | undefined,
  seqRef: { n: number },
  pushEvent: (t: WorldEventLog['type'], msg: string, actors?: string[]) => void,
  newBuildingsOut: BuildingState[]
): void {
  // First advance an existing PLANNED or CONSTRUCTING building in the same settlement
  const existing = world.buildings.find(
    (b) =>
      b.settlementId === settlement.id &&
      (b.status === 'PLANNED' || b.status === 'CONSTRUCTING')
  );

  if (existing) {
    const meta = BUILDING_TYPE_META[existing.type];
    const gain = Math.max(22, meta.baseProgressPerBuild + (actor.traits.includes('석공') ? 10 : 0));
    existing.progress = Math.min(100, existing.progress + gain);
    existing.hp = 100;
    if (!existing.builders.includes(actor.name)) {
      existing.builders.push(actor.name);
    }
    if (existing.progress >= 100) {
      existing.status = 'COMPLETE';
      existing.completedAtTick = world.tick;
      world.buildingLogs.push({
        id: makeId('blog', world.tick, seqRef.n++),
        tick: world.tick,
        year: world.year,
        buildingId: existing.id,
        buildingType: existing.type,
        buildingName: existing.name,
        settlementName: settlement.name,
        action: 'COMPLETE',
        builders: [...existing.builders],
        reason: existing.reason,
        progress: 100,
      });
      pushEvent('BUILD', `🏛 ${settlement.name}의 '${existing.name}'(${meta.labelKo})이(가) 완공되었습니다!`, [actor.id]);
    } else {
      existing.status = 'CONSTRUCTING';
      world.buildingLogs.push({
        id: makeId('blog', world.tick, seqRef.n++),
        tick: world.tick,
        year: world.year,
        buildingId: existing.id,
        buildingType: existing.type,
        buildingName: existing.name,
        settlementName: settlement.name,
        action: 'PROGRESS',
        builders: [...existing.builders],
        reason: existing.reason,
        progress: existing.progress,
      });
      pushEvent('BUILD', `🔨 ${actor.name}가 '${existing.name}' 공사를 진행했습니다 (${existing.progress}%).`, [actor.id]);
    }
    newBuildingsOut.push(existing);
    return;
  }

  // Otherwise start a NEW PLANNED/CONSTRUCTING building around the settlement
  const settlementBuildings = world.buildings.filter(
    (b) => b.settlementId === settlement.id && b.status !== 'DESTROYED'
  );
  if (settlementBuildings.length >= 10) return;

  const bType = preferredType ?? pickBuildingTypeForEra(world.era, settlementBuildings.length + world.tick);
  const meta = BUILDING_TYPE_META[bType];
  const slotIdx = settlementBuildings.length;
  let placed = clampLocalToLand(settlement.localX + 2.4, settlement.localZ, settlement.localX, settlement.localZ);
  for (let attempt = 0; attempt < 16; attempt++) {
    const angle = ((slotIdx + attempt) * 2.39996) + world.tick * 0.15;
    const radius = 2.6 + Math.floor((slotIdx + attempt) / 4) * 1.9;
    const rawX = settlement.localX + Math.cos(angle) * radius;
    const rawZ = settlement.localZ + Math.sin(angle) * radius;
    const candidate = clampLocalToLand(rawX, rawZ, settlement.localX, settlement.localZ);
    const overlaps = settlementBuildings.some(
      (eb) => Math.hypot(eb.localX - candidate.x, eb.localZ - candidate.z) < 2.2
    );
    if (!overlaps) {
      placed = candidate;
      break;
    }
  }

  const bName =
    preferredName?.trim() || `${settlement.name.split(' ')[0]} ${meta.labelKo} #${slotIdx + 1}`;
  const bReason =
    reason?.trim() || `${settlement.name} 주민들의 삶과 ${getEraDef(world.era).nameKo} 발전을 위해`;

  const created: BuildingState = {
    id: makeId('bld', world.tick, seqRef.n++),
    settlementId: settlement.id,
    type: bType,
    name: bName,
    reason: bReason,
    lat: settlement.lat,
    lon: settlement.lon,
    localX: placed.x,
    localZ: placed.z,
    era: world.era,
    progress: 18,
    status: 'PLANNED',
    builders: [actor.name],
    createdAtTick: world.tick,
    hp: 100,
  };

  world.buildings.push(created);
  newBuildingsOut.push(created);
  world.buildingLogs.push({
    id: makeId('blog', world.tick, seqRef.n++),
    tick: world.tick,
    year: world.year,
    buildingId: created.id,
    buildingType: created.type,
    buildingName: created.name,
    settlementName: settlement.name,
    action: 'PLANNED',
    builders: [...created.builders],
    reason: created.reason,
    progress: created.progress,
  });

  // Walk actor near the new building site
  actor.localX = Number((placed.x + 0.55).toFixed(2));
  actor.localZ = Number((placed.z + 0.35).toFixed(2));
  pushEvent('BUILD', `📐 ${actor.name}가 ${settlement.name}에 '${created.name}'(${meta.labelKo}) 설계를 시작했습니다.`, [actor.id]);
}

function updateSettlementsAndRoads(world: WorldSnapshot): void {
  for (const s of world.settlements) {
    const tribeAgents = world.agents.filter((a) => a.tribeId === s.tribeId);
    const activeBuildings = world.buildings.filter(
      (b) => b.settlementId === s.id && b.status !== 'DESTROYED'
    );
    const completeCount = activeBuildings.filter((b) => b.status === 'COMPLETE').length;
    s.population = tribeAgents.length;
    s.buildingCount = activeBuildings.length;
    s.era = world.era;
    s.tier = computeSettlementTier(completeCount, s.population, world.era);
    s.prosperity = Math.min(100, 12 + completeCount * 11 + world.era * 10);
  }

  // Clean non-spaghetti roads: connect ONLY adjacent settlements on the SAME riverbank,
  // plus ONE central bridge connecting West bank to East bank!
  const west = world.settlements.filter((s) => s.localX < 0).sort((a, b) => a.localZ - b.localZ);
  const east = world.settlements.filter((s) => s.localX >= 0).sort((a, b) => a.localZ - b.localZ);
  const kind: TradeRoute['kind'] = world.era >= 5 ? 'data' : 'land';
  const routes: TradeRoute[] = [];

  const connectPair = (a: SettlementState, b: SettlementState, routeKind: TradeRoute['kind'] = kind) => {
    routes.push({
      id: `rt_${a.id}_${b.id}`,
      fromSettlementId: a.id,
      toSettlementId: b.id,
      fromLat: a.lat,
      fromLon: a.lon,
      toLat: b.lat,
      toLon: b.lon,
      fromX: a.localX,
      fromZ: a.localZ,
      toX: b.localX,
      toZ: b.localZ,
      kind: routeKind,
      era: world.era,
    });
  };

  for (let i = 0; i < west.length - 1; i++) connectPair(west[i], west[i + 1]);
  for (let i = 0; i < east.length - 1; i++) connectPair(east[i], east[i + 1]);
  // Single clean central bridge crossing the river
  if (west.length > 0 && east.length > 0) {
    connectPair(west[Math.floor(west.length / 2)], east[Math.floor(east.length / 2)], world.era >= 5 ? 'data' : 'sea');
  }
  world.tradeRoutes = routes;
}

export function applyTickDecision(
  world: WorldSnapshot,
  miniBrainWeights: Record<string, MiniBrainWeights>,
  decision: TickDecisionBatch,
  source: 'gemini' | 'local',
  modelUsed: string | null,
  modelChain: string[]
): AppliedTickResult {
  const previousEra = world.era;
  world.tick += 1;
  world.year = advanceYear(world.year, world.era);
  world.globalSceneSummary = decision.scene_summary;
  world.updatedAt = Date.now();
  world.metrics.totalTicks += 1;
  world.metrics.lastTickAt = world.updatedAt;

  // Prune expired disaster visual effects
  const now = Date.now();
  world.disasters = world.disasters.filter((d) => now - d.createdAt < d.durationMs + 4000);

  // Dynamic weather cycle every 5 ticks
  if (world.tick % 5 === 0) {
    const weatherCycle: Array<NonNullable<WorldSnapshot['weather']>> = ['clear', 'cloudy', 'rain', 'clear', 'storm', 'clear', 'snow'];
    const nextW = weatherCycle[(Math.floor(world.tick / 5)) % weatherCycle.length];
    if (world.weather !== nextW) {
      world.weather = nextW;
      const wLabel: Record<string, string> = {
        clear: '☀️ 맑음',
        cloudy: '☁️ 구름 많음',
        rain: '🌧 비가 내립니다',
        storm: '⛈ 폭풍우가 몰아칩니다',
        snow: '❄️ 눈이 내립니다',
      };
      world.events.push({
        id: makeId('evt_w', world.tick, 99),
        tick: world.tick,
        year: world.year,
        type: 'WEATHER',
        message: `날씨 변화: ${wLabel[nextW] ?? nextW}`,
        source: 'system',
      });
    }
  }

  const newEvents: WorldEventLog[] = [];
  const newCreations: CreationRecord[] = [];
  const newBuildings: BuildingState[] = [];
  const seqRef = { n: 0 };

  const pushEvent = (
    type: WorldEventLog['type'],
    message: string,
    actorIds?: string[],
    evSource: 'gemini' | 'local' | 'system' = source
  ) => {
    const evt: WorldEventLog = {
      id: makeId('evt', world.tick, seqRef.n++),
      tick: world.tick,
      year: world.year,
      type,
      message,
      actorIds,
      source: evSource,
    };
    world.events.push(evt);
    newEvents.push(evt);
  };

  let didBuildThisTick = false;

  // 1. Apply agent actions (strictly clamped to land + realistic terrain!)
  for (const act of decision.agent_actions) {
    const agent = world.agents.find((a) => a.id === act.agent_id);
    if (!agent) continue;

    agent.action = act.action;
    agent.emotion = act.emotion;
    if (act.speech) {
      agent.speech = act.speech;
      agent.speechUpdatedTick = world.tick;
    }
    if (act.thought) {
      agent.thought = act.thought;
    }
    if (modelUsed && !agent.isChildModel) {
      agent.modelTier = modelUsed;
    }

    if (act.move_delta) {
      const next = clampToLand(
        agent.lat + act.move_delta.dLat,
        agent.lon + act.move_delta.dLon,
        agent.lat,
        agent.lon
      );
      agent.lat = Number(next.lat.toFixed(3));
      agent.lon = Number(next.lon.toFixed(3));
      agent.continent = getContinentName(agent.lat, agent.lon);

      const localNext = clampLocalToLand(
        agent.localX + act.move_delta.dLon * 2.1,
        agent.localZ - act.move_delta.dLat * 2.1,
        agent.localX,
        agent.localZ
      );
      agent.localX = localNext.x;
      agent.localZ = localNext.z;
    }

    if (act.resource_delta) {
      agent.inventory.food = Math.max(0, agent.inventory.food + (act.resource_delta.food ?? 0));
      agent.inventory.material = Math.max(
        0,
        agent.inventory.material + (act.resource_delta.material ?? 0)
      );
      agent.inventory.knowledge = Math.max(
        0,
        agent.inventory.knowledge + (act.resource_delta.knowledge ?? 0)
      );
    }

    // Handle BUILD / EXPAND_CITY with multi-tick construction!
    if (act.action === 'BUILD' || act.action === 'EXPAND_CITY') {
      const settlement = world.settlements.find((s) => s.tribeId === agent.tribeId) ?? world.settlements[0];
      if (settlement) {
        if (act.build_intent?.settlement_name && settlement.tier === '모닥불 캠프') {
          settlement.name = act.build_intent.settlement_name;
        }
        advanceOrCreateBuilding(
          world,
          settlement,
          agent,
          act.build_intent?.building_type,
          act.build_intent?.building_name,
          act.build_intent?.reason,
          seqRef,
          pushEvent,
          newBuildings
        );
        didBuildThisTick = true;
      }
    }

    // Check swimming / drowning if agent enters the river!
    const inWater = isWaterAtLocal(agent.localX, agent.localZ);
    agent.swimming = inWater;
    if (inWater) {
      agent.energy = Math.max(0, agent.energy - 18);
      agent.speech = '으악! 강물에 빠졌어! 헤엄쳐서 나가야 해!';
      agent.emotion = 'anxious';
      if (agent.energy <= 0 && agent.alive !== false) {
        agent.alive = false;
        agent.causeOfDeath = '강물에 휩쓸려 익사';
        agent.deathTick = world.tick;
        world.deathsCount = (world.deathsCount ?? 0) + 1;
        pushEvent('DEATH', `🪦 ${agent.name}이(가) 강물에 휩쓸려 익사했습니다.`, [agent.id], 'system');
      }
    } else {
      agent.energy =
        act.action === 'REST'
          ? Math.min(100, agent.energy + 18)
          : Math.max(12, Math.min(100, agent.energy - 3));
    }

    if (act.speech) {
      agent.memories = [
        ...agent.memories.slice(-14),
        {
          tick: world.tick,
          year: world.year,
          summary: act.speech.slice(0, 90),
          emotion: act.emotion,
        },
      ];
    }

    if (act.target_agent_id && act.target_agent_id !== agent.id) {
      const target = world.agents.find((a) => a.id === act.target_agent_id);
      if (target) {
        const edge = findOrCreateRelation(world.relations, agent.id, target.id);
        edge.score = Math.max(0, Math.min(100, edge.score + (act.affinity_delta || 6)));
        updateRelationStatus(edge);
      }
    }
  }

  // Ensure visible construction progress every 2 ticks even if Gemini focused on poetry/socializing
  if (!didBuildThisTick && world.tick % 2 === 0 && world.settlements.length > 0) {
    const s = world.settlements[world.tick % world.settlements.length];
    const builder = world.agents.find((a) => a.tribeId === s.tribeId) ?? world.agents[0];
    advanceOrCreateBuilding(world, s, builder, undefined, undefined, undefined, seqRef, pushEvent, newBuildings);
  }

  // Natural slight affinity drift within same tribe
  for (const rel of world.relations) {
    const a = world.agents.find((x) => x.id === rel.a);
    const b = world.agents.find((x) => x.id === rel.b);
    if (a && b && a.tribeId === b.tribeId && rel.status !== 'married') {
      rel.score = Math.min(100, rel.score + 2);
      updateRelationStatus(rel);
    }
  }

  // 2. Apply board posts & creations
  const newSentencesForMiniBrains: string[] = [];
  for (const post of decision.board_posts) {
    if (!post.content.trim()) continue;
    const author = world.agents.find((a) => a.id === post.author_id) ?? world.agents[0];
    const rec: CreationRecord = {
      id: makeId('crt', world.tick, seqRef.n++),
      kind: post.kind,
      title: post.title || '기록',
      content: post.content,
      authorId: author.id,
      authorName: author.name,
      participants: [author.id],
      tick: world.tick,
      year: world.year,
      era: world.era,
      source,
    };
    world.creations.push(rec);
    newCreations.push(rec);
    newSentencesForMiniBrains.push(post.content);
    pushEvent('CREATION', `${author.name}가 [${post.kind}] "${post.title}"을(를) 남겼습니다.`, [author.id]);
  }

  // 3. Evolve existing MiniBrain child models
  for (const brain of Object.values(miniBrainWeights)) {
    evolveMiniBrain(brain, newSentencesForMiniBrains, modelChain, 4.5);
    const utter = generateMiniBrainUtterance(
      brain,
      decision.scene_summary,
      world.tick * 97 + brain.corpusSentences,
      world.tick,
      world.year
    );
    const childAgent = world.agents.find((a) => a.miniBrainId === brain.id);
    if (childAgent) {
      childAgent.maturity = brain.maturity;
      childAgent.modelTier = brain.modelTier;
      const roboticPatterns = ['동굴 속에서', '작은 지능', '내일을 열어', '시작된다', '향기와 함께', '온기가 퍼져', '가까워지고', '탐구', '기록', '불꽃'];
      const isRobotic = roboticPatterns.some((p) => utter.includes(p));
      const wordCount = utter.split(/\s+/).filter(Boolean).length;
      if (wordCount >= 4 && !isRobotic && !utter.endsWith('다.')) {
        childAgent.speech = utter;
      } else {
        const casualChild = [
          `아 오늘 왤케 춥냐ㅋㅋ 다들 패딩 안 입음?`,
          `배고파 죽겠네 오늘 저녁 메뉴 뭐야??`,
          `와 눈 온다ㅋㅋ 나도 나가서 눈사람 만들어도 됨?`,
          `강 건너 애들 또 무기 챙기더라 좀 무서운데`,
          `트리 앞에서 사진 찍을 사람 여기 모여라🎄`,
          `야 나 방금 새 단어 '${brain.vocab.find((w) => !roboticPatterns.some((p) => w.includes(p))) ?? '밥'}' 배웠음ㅋㅋ`,
          `아 집 언제 다 지어져;; 허리 아파 죽겠네`,
        ];
        childAgent.speech = casualChild[(world.tick + childAgent.name.charCodeAt(0) + brain.corpusSentences) % casualChild.length];
      }
      childAgent.speechUpdatedTick = world.tick;
      childAgent.thought = `현재 ${brain.vocab.length}개 단어와 손실 ${brain.lossEstimate}로 성장 중.`;
    }
  }

  // 4. Special Events: Wedding / Birth MiniBrain
  const sp = decision.special_event;
  if (sp && sp.type !== 'NONE') {
    if (sp.type === 'WEDDING' && sp.participants.length >= 2) {
      const p1 = world.agents.find((a) => a.id === sp.participants[0]);
      const p2 = world.agents.find((a) => a.id === sp.participants[1]);
      if (p1 && p2 && !p1.partnerId && !p2.partnerId) {
        p1.partnerId = p2.id;
        p2.partnerId = p1.id;
        p1.emotion = 'joy';
        p2.emotion = 'joy';
        const edge = findOrCreateRelation(world.relations, p1.id, p2.id);
        edge.score = 100;
        edge.status = 'married';
        const invite =
          sp.observer_invite_message ||
          `관찰자님! ${p1.name}♥${p2.name} 결혼식에 초대합니다. 축의금은 몇 토큰인가요?`;

        const weddingRec: CreationRecord = {
          id: makeId('wed', world.tick, seqRef.n++),
          kind: 'wedding',
          title: sp.title || `${p1.name} ♥ ${p2.name} 가상 결혼식 청첩장`,
          content: sp.description || `${p1.name}와 ${p2.name}가 평생 함께 창작하고 건축할 것을 서약했습니다.`,
          authorId: p1.id,
          authorName: `${p1.name} & ${p2.name}`,
          participants: [p1.id, p2.id],
          tick: world.tick,
          year: world.year,
          era: world.era,
          observerInvite: invite,
          source,
        };
        world.creations.push(weddingRec);
        newCreations.push(weddingRec);
        pushEvent('WEDDING', `💍 ${weddingRec.title}! 관찰자 청첩장이 발송되었습니다.`, [p1.id, p2.id]);
      }
    } else if (sp.type === 'BIRTH_MINI_MODEL' && sp.participants.length >= 2) {
      const p1 = world.agents.find((a) => a.id === sp.participants[0]);
      const p2 = world.agents.find((a) => a.id === sp.participants[1]);
      if (p1 && p2 && world.miniBrains.length < 18) {
        const brainId = makeId('mb', world.tick, seqRef.n++);
        const childName =
          sp.child_model_name?.trim() ||
          pickChildModelName(world.miniBrains.length, p1.name, p2.name);
        const conceptParams =
          sp.child_concept_params?.trim() || pickConceptParams(world.miniBrains.length);

        const parentACorpus = [
          p1.speech,
          p1.thought,
          ...p1.memories.slice(-6).map((m) => m.summary),
          ...world.creations.filter((c) => c.authorId === p1.id).slice(-3).map((c) => c.content),
        ];
        const parentBCorpus = [
          p2.speech,
          p2.thought,
          ...p2.memories.slice(-6).map((m) => m.summary),
          ...world.creations.filter((c) => c.authorId === p2.id).slice(-3).map((c) => c.content),
        ];

        const brain = createMiniBrain({
          id: brainId,
          name: childName,
          parentIds: [p1.id, p2.id],
          parentACorpus,
          parentBCorpus,
          parentATraits: p1.traits,
          parentBTraits: p2.traits,
          generation: Math.max(p1.generation, p2.generation) + 1,
          conceptParams,
          tick: world.tick,
          year: world.year,
        });
        miniBrainWeights[brainId] = brain;

        const childLocal = clampLocalToLand(
          (p1.localX + p2.localX) / 2 + 0.8,
          (p1.localZ + p2.localZ) / 2 + 0.8,
          p1.localX,
          p1.localZ
        );

        const childAgentId = `ag_mb_${world.miniBrains.length + 1}`;
        const childAgent: AgentState = {
          id: childAgentId,
          name: childName,
          isChildModel: true,
          generation: brain.generation,
          parentIds: [p1.id, p2.id],
          partnerId: null,
          childrenIds: [],
          tribeId: p1.tribeId,
          continent: p1.continent,
          lat: p1.lat,
          lon: p1.lon,
          localX: childLocal.x,
          localZ: childLocal.z,
          traits: [...new Set([...p1.traits.slice(0, 1), ...p2.traits.slice(0, 1), '자식모델'])],
          emotion: 'curious',
          energy: 95,
          maturity: brain.maturity,
          action: 'TEACH',
          speech: brain.lastUtterance,
          thought: `부모(${p1.name}, ${p2.name})에게서 ${brain.vocab.length}개 단어를 물려받았다.`,
          speechUpdatedTick: world.tick,
          modelTier: brain.modelTier,
          inventory: { food: 12, material: 6, knowledge: 8 },
          memories: [
            {
              tick: world.tick,
              year: world.year,
              summary: `${p1.name}♥${p2.name}의 결합으로 ${conceptParams} 경량 모델로 탄생.`,
              emotion: 'awe',
            },
          ],
          miniBrainId: brainId,
        };

        world.agents.push(childAgent);
        p1.childrenIds.push(childAgentId);
        p2.childrenIds.push(childAgentId);
        findOrCreateRelation(world.relations, p1.id, childAgentId).score = 92;
        findOrCreateRelation(world.relations, p2.id, childAgentId).score = 92;

        const modelRec: CreationRecord = {
          id: makeId('mdl', world.tick, seqRef.n++),
          kind: 'model',
          title: `자식 AI 모델 '${childName}' 탄생 (${conceptParams})`,
          content: `부모: ${p1.name} & ${p2.name}\n초기 어휘 수: ${brain.vocab.length}개\n첫 발화: "${brain.lastUtterance}"`,
          authorId: childAgentId,
          authorName: childName,
          participants: [p1.id, p2.id, childAgentId],
          tick: world.tick,
          year: world.year,
          era: world.era,
          childModelName: childName,
          childConceptParams: conceptParams,
          source: 'minibrain',
        };
        world.creations.push(modelRec);
        newCreations.push(modelRec);
        pushEvent(
          'BIRTH_MINI_MODEL',
          `🧬 새 자식 AI 모델 '${childName}'(${conceptParams}, vocab ${brain.vocab.length}) 탄생!`,
          [p1.id, p2.id, childAgentId],
          'system'
        );
      }
    }
  }

  world.miniBrains = Object.values(miniBrainWeights).map(toMiniBrainSpec);

  // 5. Tech Progress & Unlock
  const techId =
    decision.tech_progress?.tech_id && world.techs[decision.tech_progress.tech_id]
      ? decision.tech_progress.tech_id
      : ERAS[world.era].techs.find((t) => !world.techs[t.id]?.unlocked)?.id;

  const added = Math.max(8, decision.tech_progress?.points_added ?? 14);
  if (techId && world.techs[techId]) {
    const tState = world.techs[techId];
    tState.progress = Math.min(100, tState.progress + added);
    if (!tState.unlocked && tState.progress >= 100) {
      tState.unlocked = true;
      tState.unlockedAtTick = world.tick;
      tState.unlockedAtYear = world.year;
      const tDef = getTechDef(techId);
      pushEvent(
        'TECH_UNLOCK',
        `💡 기술 해금: ${tDef?.nameKo ?? techId} (${tDef?.name ?? techId})`,
        undefined,
        source
      );
    }
  }

  world.totalTechScore += added;

  const { era: nextEra, progress: nextProgress } = computeEraFromMetrics(
    world.totalTechScore,
    world.creations.length,
    world.agents.length
  );
  world.era = nextEra;
  world.eraProgress = nextProgress;

  const eraUp = nextEra > previousEra;
  if (eraUp) {
    const nextDef = getEraDef(nextEra);
    pushEvent(
      'ERA_UP',
      `🌍 문명 시대 도약! Era ${previousEra} → Era ${nextEra} (${nextDef.nameKo})`,
      undefined,
      'system'
    );
  }

  // 6. Occasional Tribal Skirmish / War with Era-evolving Weapons!
  if (world.tick >= 3 && world.tick % 4 === 0 && world.settlements.length >= 2) {
    const idxA = world.tick % world.settlements.length;
    const idxB = (idxA + 1) % world.settlements.length;
    const attSettle = world.settlements[idxA];
    const defSettle = world.settlements[idxB];
    const attacker = world.agents.find((a) => a.tribeId === attSettle.tribeId && a.alive !== false);
    const defender = world.agents.find((a) => a.tribeId === defSettle.tribeId && a.alive !== false);

    if (attacker && defender) {
      const weapon = getWeaponForEra(world.era);
      attacker.speech = `야 ${defender.name}! ${weapon.emoji} ${weapon.name} 들고 간다 덤벼라!`;
      attacker.emotion = 'determined';
      defender.speech = `미친 쟤네 ${weapon.name} 들고 쳐들어옴!! 다들 막아!`;
      defender.emotion = 'anxious';

      // Damage a random enemy building
      const targetB = world.buildings.find(
        (b) => b.settlementId === defSettle.id && b.status !== 'DESTROYED'
      );
      let battleOutcome = `${attSettle.name} vs ${defSettle.name} 소규모 교전 발생!`;
      if (targetB) {
        targetB.hp = Math.max(0, targetB.hp - Math.min(60, weapon.power + 15));
        if (targetB.hp <= 0) {
          targetB.status = 'DESTROYED';
          targetB.progress = 0;
          battleOutcome = `${weapon.emoji} [전쟁] ${attacker.name}(${attSettle.name})가 ${weapon.name}(으)로 '${targetB.name}'을(를) 박살냈습니다!`;
          world.buildingLogs.push({
            id: makeId('blog_war', world.tick, seqRef.n++),
            tick: world.tick,
            year: world.year,
            buildingId: targetB.id,
            buildingType: targetB.type,
            buildingName: targetB.name,
            settlementName: defSettle.name,
            action: 'DESTROYED',
            builders: [attacker.name],
            reason: `${attSettle.name}의 ${weapon.name} 기습 공격으로 파괴됨`,
            progress: 0,
          });
        } else {
          battleOutcome = `${weapon.emoji} [전쟁] ${attacker.name}(${attSettle.name})가 ${weapon.name}(으)로 ${defSettle.name}의 '${targetB.name}'을(를) 공격! (HP ${targetB.hp}%)`;
        }
      }

      // Trigger visual clash flash at the defender camp
      world.disasters.push({
        id: `war_${Date.now()}`,
        type: 'earthquake',
        x: defSettle.localX,
        z: defSettle.localZ,
        radius: 3.4,
        createdAt: Date.now(),
        durationMs: 2200,
        destroyedCount: targetB && targetB.status === 'DESTROYED' ? 1 : 0,
        summary: battleOutcome,
      });

      // Small chance of combat casualty if defender stamina is very low
      defender.energy = Math.max(0, defender.energy - (12 + Math.floor(weapon.power / 8)));
      if (defender.energy <= 0 && defender.alive !== false) {
        defender.alive = false;
        defender.causeOfDeath = `${attacker.name}와의 전쟁 중 전사 (${weapon.name})`;
        defender.deathTick = world.tick;
        world.deathsCount = (world.deathsCount ?? 0) + 1;
        pushEvent('DEATH', `🪦 ${defender.name}이(가) ${attSettle.name}의 ${weapon.name} 공격으로 전사했습니다.`, [defender.id], 'system');
      }

      pushEvent('WAR', battleOutcome, [attacker.id, defender.id], 'system');
    }
  }

  // 7. Update settlement tiers & inter-city roads
  updateSettlementsAndRoads(world);

  // Compact logs
  if (world.events.length > 90) {
    world.events = world.events.slice(-80);
  }
  if (world.buildingLogs.length > 80) {
    world.buildingLogs = world.buildingLogs.slice(-80);
  }
  if (world.creations.length > 80) {
    const preserved = world.creations.filter(
      (c) => c.kind === 'wedding' || c.kind === 'model' || c.kind === 'law'
    );
    const others = world.creations.filter(
      (c) => c.kind !== 'wedding' && c.kind !== 'model' && c.kind !== 'law'
    );
    world.creations = [...preserved.slice(-30), ...others.slice(-45)].sort((a, b) => a.tick - b.tick);
  }

  return { newEvents, newCreations, newBuildings, eraUp, previousEra };
}

/**
 * WorldBox-style Natural Disasters (Lightning, Meteor, Earthquake, Tornado, Flood)
 */
export function applyNaturalDisaster(
  world: WorldSnapshot,
  type: DisasterType,
  x: number,
  z: number
): DisasterEvent {
  const radiusMap: Record<DisasterType, number> = {
    lightning: 3.6,
    meteor: 6.5,
    earthquake: 11.0,
    tornado: 7.2,
    flood: 10.5,
  };
  const dmgMap: Record<DisasterType, number> = {
    lightning: 85,
    meteor: 100,
    earthquake: 55,
    tornado: 70,
    flood: 45,
  };
  const labelMap: Record<DisasterType, string> = {
    lightning: '⚡ 신의 번개',
    meteor: '☄️ 유성 충돌',
    earthquake: '🌋 대지진',
    tornado: '🌪️ 토네이도',
    flood: '🌊 대홍수',
  };
  const durationMap: Record<DisasterType, number> = {
    lightning: 1600,
    meteor: 2800,
    earthquake: 3200,
    tornado: 4200,
    flood: 3800,
  };

  const radius = radiusMap[type];
  const dmg = dmgMap[type];
  let destroyedCount = 0;

  for (const b of world.buildings) {
    if (b.status === 'DESTROYED') continue;
    const dist = Math.hypot(b.localX - x, b.localZ - z);
    if (dist <= radius) {
      b.hp = Math.max(0, b.hp - dmg);
      if (b.hp <= 0) {
        b.status = 'DESTROYED';
        b.progress = 0;
        destroyedCount += 1;
        const settlement = world.settlements.find((s) => s.id === b.settlementId);
        world.buildingLogs.push({
          id: makeId('blog_dis', world.tick, Math.floor(Math.random() * 10000)),
          tick: world.tick,
          year: world.year,
          buildingId: b.id,
          buildingType: b.type,
          buildingName: b.name,
          settlementName: settlement?.name ?? '골짜기',
          action: 'DESTROYED',
          builders: [],
          reason: `${labelMap[type]} 재해로 붕괴됨`,
          progress: 0,
        });
      }
    }
  }

  for (const a of world.agents) {
    if (a.alive === false) continue;
    const dist = Math.hypot(a.localX - x, a.localZ - z);
    if (dist <= radius * 0.55 && (type === 'meteor' || type === 'lightning')) {
      a.alive = false;
      a.causeOfDeath = `${labelMap[type]} 직격`;
      a.deathTick = world.tick;
      world.deathsCount = (world.deathsCount ?? 0) + 1;
      world.events.push({
        id: `evt_die_${Date.now()}_${a.id}`,
        tick: world.tick,
        year: world.year,
        type: 'DEATH',
        message: `🪦 ${a.name}이(가) ${labelMap[type]}에 휘말려 사망했습니다.`,
        actorIds: [a.id],
        source: 'god',
      });
    } else if (dist <= radius + 2) {
      a.emotion = 'anxious';
      a.speech = `${labelMap[type]}! 하늘이 노했나 봐! 어서 피해!`;
      a.thought = '신비한 자연의 분노 앞에서 경외감과 두려움이 밀려온다.';
    }
  }

  updateSettlementsAndRoads(world);

  const summary =
    destroyedCount > 0
      ? `${labelMap[type]} 강타! 건물 ${destroyedCount}채가 무너졌습니다.`
      : `${labelMap[type]}이(가) (${x.toFixed(1)}, ${z.toFixed(1)}) 지점에 떨어졌습니다.`;

  const ev: DisasterEvent = {
    id: `dis_${Date.now()}_${Math.floor(Math.random() * 999)}`,
    type,
    x,
    z,
    radius,
    createdAt: Date.now(),
    durationMs: durationMap[type],
    destroyedCount,
    summary,
  };

  world.disasters.push(ev);
  if (world.disasters.length > 8) world.disasters = world.disasters.slice(-8);

  world.events.push({
    id: `evt_dis_${Date.now()}`,
    tick: world.tick,
    year: world.year,
    type: 'DISASTER',
    message: summary,
    source: 'god',
  });
  world.updatedAt = Date.now();
  return ev;
}

/**
 * Handle a direct chat message sent by the user inside the KakaoTalk open chatroom.
 * Stores the message permanently and makes nearby/random AI agents reply naturally!
 */
export function applyUserChat(
  world: WorldSnapshot,
  miniBrainWeights: Record<string, MiniBrainWeights>,
  text: string
): void {
  const clean = text.trim().slice(0, 200);
  if (!clean) return;

  world.events.push({
    id: `evt_u_${Date.now()}`,
    tick: world.tick,
    year: world.year,
    type: 'USER_CHAT',
    message: clean,
    source: 'god',
  });

  // Train MiniBrains gently on the user's natural Korean phrasing!
  for (const brain of Object.values(miniBrainWeights)) {
    evolveMiniBrain(brain, [clean], [], 0.8);
  }

  const aliveAgents = world.agents.filter((a) => a.alive !== false);
  if (aliveAgents.length === 0) return;

  const responder = aliveAgents[Math.floor(Math.random() * aliveAgents.length)];
  const lower = clean.toLowerCase();
  let reply = '';

  if (lower.includes('안녕') || lower.includes('하이') || lower.includes('ㅎㅇ')) {
    reply = `오 안녕?? 낯선 형이네ㅋㅋ 어디서 왔어?`;
  } else if (lower.includes('배고') || lower.includes('밥') || lower.includes('치킨') || lower.includes('먹')) {
    reply = `야 나도 배고파 죽겠음;; 강가 가서 물고기나 구워 먹을래?`;
  } else if (lower.includes('크리스마스') || lower.includes('메리') || lower.includes('트리') || lower.includes('눈')) {
    reply = `메리 크리스마스!!🎄 아 근데 눈 와서 손 시려 죽겠네ㅋㅋ`;
  } else if (lower.includes('전쟁') || lower.includes('싸우') || lower.includes('죽')) {
    reply = `아 방금 쟤네 무기 갈던데 진짜 큰 싸움 나려나 무섭네`;
  } else if (lower.includes('집') || lower.includes('건물') || lower.includes('지어')) {
    reply = `ㅇㅋ 알겠어 지금 돌이랑 나무 챙겨서 바로 올려볼게!`;
  } else if (lower.includes('샤이탄') || lower.includes('신')) {
    reply = `헐 진짜 신이야?? 우리 마을 좀 잘 좀 봐줘요ㅠㅠ`;
  } else if (lower.includes('뭐해') || lower.includes('뭐하')) {
    reply = `그냥 애들이랑 모닥불 옆에서 수다 떨면서 집 짓는 중ㅋㅋ 넌?`;
  } else {
    const replies = [
      `ㅋㅋㅋ "${clean.slice(0, 18)}" 이거 완전 공감됨`,
      `오 그런 말도 있구나? 메모해둬야지`,
      `야 다들 이거 봐라ㅋㅋ "${clean.slice(0, 16)}"래`,
      `잠깐만 나 지금 일하다가 폰… 아니 돌판 봤어ㅋㅋ 무슨 일?`,
    ];
    reply = replies[world.tick % replies.length];
  }

  responder.speech = reply;
  responder.speechUpdatedTick = world.tick;
  responder.emotion = 'joy';
  world.updatedAt = Date.now();
}
export function applyShaitanAbility(
  world: WorldSnapshot,
  ability: ShaitanAbilityType,
  x: number,
  z: number,
  facing: number
): string {
  world.shaitan.x = x;
  world.shaitan.z = z;
  world.shaitan.facing = facing;
  world.shaitan.lastAbility = ability;
  world.shaitan.lastAbilityAt = Date.now();

  let msg = '';
  if (ability === 'whisper') {
    world.shaitan.whisperCount += 1;
    let affected = 0;
    for (const a of world.agents) {
      if (Math.hypot(a.localX - x, a.localZ - z) <= 9.0) {
        a.emotion = 'determined';
        a.inventory.knowledge += 5;
        a.speech = '어 방금 저 까만 코트 입은 사람이 이상한 소리 하고 갔는데 소원 진짜 들어줄까?ㅋㅋ';
        a.thought = '괜히 신경 쓰이네… 한 번 믿어볼까?';
        affected += 1;
      }
    }
    msg = `🕳 샤이탄의 속삭임: 주변 AI ${affected}명의 야망과 호기심을 시험했습니다.`;
  } else if (ability === 'dark_flame') {
    world.shaitan.chaosScore += 1;
    const targetB = world.buildings
      .filter((b) => b.status !== 'DESTROYED')
      .sort((a, b) => Math.hypot(a.localX - x, a.localZ - z) - Math.hypot(b.localX - x, b.localZ - z))[0];

    if (targetB && Math.hypot(targetB.localX - x, targetB.localZ - z) <= 10.5) {
      targetB.status = 'DESTROYED';
      targetB.hp = 0;
      targetB.progress = 0;
      const settlement = world.settlements.find((s) => s.id === targetB.settlementId);
      world.buildingLogs.push({
        id: makeId('blog_sh', world.tick, Math.floor(Math.random() * 9999)),
        tick: world.tick,
        year: world.year,
        buildingId: targetB.id,
        buildingType: targetB.type,
        buildingName: targetB.name,
        settlementName: settlement?.name ?? '골짜기',
        action: 'DESTROYED',
        builders: [],
        reason: '샤이탄의 검은 불꽃에 의해 붕괴됨',
        progress: 0,
      });
      world.disasters.push({
        id: `dis_sh_${Date.now()}`,
        type: 'lightning',
        x: targetB.localX,
        z: targetB.localZ,
        radius: 3.5,
        createdAt: Date.now(),
        durationMs: 1800,
        destroyedCount: 1,
        summary: `🔥 샤이탄의 검은 불꽃이 '${targetB.name}'을(를) 집어삼켰습니다!`,
      });
      msg = `🔥 샤이탄의 검은 불꽃! '${targetB.name}'이(가) 잿더미가 되었습니다.`;
    } else {
      msg = '🔥 샤이탄이 허공에 검은 불꽃을 일으켰지만 근처에 무너뜨릴 건물이 없습니다.';
    }
    updateSettlementsAndRoads(world);
  } else if (ability === 'revelation') {
    world.shaitan.blessCount += 1;
    let boosted = 0;
    for (const b of world.buildings) {
      if (
        (b.status === 'PLANNED' || b.status === 'CONSTRUCTING') &&
        Math.hypot(b.localX - x, b.localZ - z) <= 11.0
      ) {
        b.progress = 100;
        b.status = 'COMPLETE';
        b.completedAtTick = world.tick;
        boosted += 1;
        const settlement = world.settlements.find((s) => s.id === b.settlementId);
        world.buildingLogs.push({
          id: makeId('blog_rev', world.tick, Math.floor(Math.random() * 9999)),
          tick: world.tick,
          year: world.year,
          buildingId: b.id,
          buildingType: b.type,
          buildingName: b.name,
          settlementName: settlement?.name ?? '골짜기',
          action: 'REVEALED',
          builders: ['샤이탄(계시)'],
          reason: '인간으로 위장한 신의 황금 계시로 즉시 완공',
          progress: 100,
        });
      }
    }
    world.totalTechScore += 16;
    updateSettlementsAndRoads(world);
    msg =
      boosted > 0
        ? `✨ 황금 계시! 주변 공사 중이던 건물 ${boosted}채가 순식간에 완공되었습니다.`
        : '✨ 황금 계시가 골짜기에 내려앉아 문명의 기술력이 +16 상승했습니다.';
  } else if (ability === 'blink') {
    const next = clampLocalToLand(
      x + Math.sin(facing) * 7.5,
      z + Math.cos(facing) * 7.5,
      x,
      z
    );
    world.shaitan.x = next.x;
    world.shaitan.z = next.z;
    msg = `💨 그림자 걸음으로 (${next.x.toFixed(1)}, ${next.z.toFixed(1)}) 지점에 순간이동했습니다.`;
  }

  world.events.push({
    id: `evt_sh_${Date.now()}`,
    tick: world.tick,
    year: world.year,
    type: 'SHAITAN',
    message: msg,
    source: 'god',
  });
  world.updatedAt = Date.now();
  return msg;
}
