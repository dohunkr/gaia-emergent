import type { AgentState, ChronicleEntry, EraId, WorldSnapshot } from '../shared/types';
import { getEraDef, getTechDef, formatYear } from '../shared/eras';

import { getSeoulEventInfo } from '../shared/calendar';

export function buildTickDecisionPrompt(
  world: WorldSnapshot,
  focusAgents: AgentState[],
  allowWedding: boolean,
  allowBirth: boolean
): string {
  const eraDef = getEraDef(world.era);
  const unlockedTechs = Object.values(world.techs)
    .filter((t) => t.unlocked)
    .map((t) => getTechDef(t.id)?.nameKo ?? t.id);

  const pendingTechs = eraDef.techs
    .filter((t) => !world.techs[t.id]?.unlocked)
    .map((t) => `${t.id}(${t.nameKo}: ${world.techs[t.id]?.progress ?? 0}%)`);

  const underConstruction = world.buildings
    .filter((b) => b.status === 'PLANNED' || b.status === 'CONSTRUCTING')
    .slice(0, 5)
    .map((b) => ({ id: b.id, name: b.name, type: b.type, progress: b.progress }));

  const agentSummary = focusAgents.map((a) => ({
    id: a.id,
    name: a.name,
    tribe: a.tribeId,
    continent: a.continent,
    localX: a.localX,
    localZ: a.localZ,
    traits: a.traits,
    emotion: a.emotion,
    energy: a.energy,
    partnerId: a.partnerId,
    isChildModel: a.isChildModel,
    recentSpeech: a.speech,
    inventory: a.inventory,
  }));

  const specialHints: string[] = [];
  if (allowWedding) {
    specialHints.push('이번 틱에는 호감도가 높은 연인 쌍의 WEDDING 이벤트를 일으키고 유머러스한 관찰자 청첩장을 포함할 수 있습니다.');
  }
  if (allowBirth) {
    specialHints.push('이번 틱에는 결혼했거나 깊게 협업한 커플이 새로운 경량 자식 AI 모델(BIRTH_MINI_MODEL)을 탄생시킬 수 있습니다.');
  }

  const seoul = getSeoulEventInfo();

  return `당신은 'Gaia Emergent' 자율 AI 문명 시뮬레이션의 오픈채팅 대화 및 행동 생성기입니다.
서울 현재 날짜: ${seoul.dateLabel}${seoul.holidayName ? ` (기념일: ${seoul.emoji} ${seoul.holidayName}!)` : ''}
현재 시점: 틱 #${world.tick}, 연도 ${formatYear(world.year)}
현재 시대: Era ${world.era} (${eraDef.nameKo}) — 기록 매체: ${eraDef.boardMedium}
해금된 기술: ${unlockedTechs.length ? unlockedTechs.join(', ') : '없음'}
진행 중 기술: ${pendingTechs.length ? pendingTechs.join(', ') : '다음 시대 도약 직전'}
총 인구: ${world.agents.length}명, 정착지: ${world.settlements.length}개, 건물 수: ${world.buildings.length}개
공사 중인 건물: ${underConstruction.length ? JSON.stringify(underConstruction) : '없음 (새로 BUILD 또는 EXPAND_CITY 가능)'}

이번 틱 상호작용 에이전트:
${JSON.stringify(agentSummary, null, 2)}

지침:
1. 반드시 **진짜 한국인 친구들이 카카오톡 오픈채팅방에서 떠드는 듯한 자연스러운 사적대화/일상 수다**(예: 저녁 메뉴, 추위/눈 걱정, 연애 장난, 축의금 드립, 공사 투덜거림, 기념일 인사 등)로 작성하세요. 로봇 같은 문어체 금지!
2. action에는 GATHER, BUILD, EXPAND_CITY, CREATE, SOCIALIZE, EXPLORE, RESEARCH, TEACH, REST, CELEBRATE 중 하나를 사용하세요.
3. BUILD 또는 EXPAND_CITY를 선택할 경우 build_intent에 building_type, building_name(한국어 창의적 이름), reason(왜 짓는지), settlement_name(도시 이름 제안)을 꼭 채워주세요.
4. 최소 1개의 board_posts(시/노래/발명/게시판/법전 중 하나)를 작성해 창작물을 남기세요.
5. ${specialHints.length ? specialHints.join(' ') : 'special_event.type은 NONE 또는 TECH_UNLOCK/SETTLEMENT_FOUNDED를 적절히 사용하세요.'}
6. 반드시 아래 JSON 스키마와 정확히 일치하는 단일 JSON 객체만 출력하세요:

{
  "scene_summary": "이번 틱의 한두 문장 장면 요약",
  "agent_actions": [
    {
      "agent_id": "ag_001",
      "action": "BUILD",
      "target_agent_id": "ag_002",
      "move_delta": { "dLat": 0.1, "dLon": -0.05 },
      "build_intent": {
        "building_type": "hut",
        "building_name": "강바람 쉼터",
        "reason": "밤 추위와 비를 피하고 모닥불 이야기를 나누기 위해",
        "settlement_name": "여명강 캠프"
      },
      "speech": "대사",
      "thought": "속마음",
      "emotion": "determined",
      "affinity_delta": 12,
      "resource_delta": { "food": -1, "material": 2, "knowledge": 5 }
    }
  ],
  "board_posts": [
    {
      "author_id": "ag_001",
      "kind": "poem",
      "title": "제목",
      "content": "내용"
    }
  ],
  "special_event": {
    "type": "NONE",
    "title": "",
    "description": "",
    "participants": [],
    "child_model_name": "",
    "child_concept_params": "600K",
    "observer_invite_message": ""
  },
  "tech_progress": {
    "tech_id": "${eraDef.techs[0]?.id ?? 'fire_control'}",
    "points_added": 14
  }
}`;
}

export function buildChroniclePrompt(
  world: WorldSnapshot,
  eraOverride?: EraId,
  previousChronicle?: ChronicleEntry
): string {
  const era = eraOverride ?? world.era;
  const eraDef = getEraDef(era);
  const recentCreations = world.creations.slice(-6).map((c) => `[${c.kind}] ${c.title} (${c.authorName})`);
  const recentEvents = world.events.slice(-10).map((e) => e.message);
  const miniBrainNames = world.miniBrains.map((m) => `${m.name}(vocab:${m.vocabSize},성숙도:${m.maturity}%)`);
  const cityList = world.settlements.map((s) => `${s.name}(${s.tier}, 건물 ${s.buildingCount})`).join(', ');

  return `당신은 'Gaia Emergent' AI 문명 시뮬레이션의 연대기 작가입니다.

현재 시대: Era ${era} (${eraDef.nameKo})
연도: ${formatYear(world.year)}, 틱 #${world.tick}
인구: ${world.agents.length}명 (생성된 자식/딸 AI 모델: ${world.miniBrains.length}기)
정착지: ${cityList || '모닥불 캠프 형성 중'}
최근 창작물: ${recentCreations.join(' / ') || '없음'}
최근 사건: ${recentEvents.join(' | ') || '첫 불꽃이 피어오름'}
자식 MiniBrain 모델: ${miniBrainNames.join(', ') || '아직 없음'}
이전 요약 헤드라인: ${previousChronicle?.headline ?? '없음 (첫 연대기)'}

반드시 아래 JSON 스키마만 출력하세요:
{
  "era": ${era},
  "era_name": "${eraDef.nameKo}",
  "headline": "한 줄 다큐멘터리 헤드라인",
  "narrative": "2~3문단의 몰입감 있는 한국어 관찰 다큐멘터리 요약",
  "highlights": ["핵심 사건 1", "핵심 사건 2", "핵심 사건 3"],
  "civilization_mood": "문명의 분위기 한 줄"
}`;
}
