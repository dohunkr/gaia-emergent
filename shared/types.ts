import { z } from 'zod';

export type EraId = 0 | 1 | 2 | 3 | 4 | 5;

export type AgentActionType =
  | 'GATHER'
  | 'EXPLORE'
  | 'CREATE'
  | 'SOCIALIZE'
  | 'BUILD'
  | 'EXPAND_CITY'
  | 'RESEARCH'
  | 'TEACH'
  | 'REST'
  | 'CELEBRATE';

export type EmotionType =
  | 'curious'
  | 'joy'
  | 'awe'
  | 'calm'
  | 'determined'
  | 'affection'
  | 'anxious'
  | 'proud'
  | 'tired';

export type CreationKind = 'poem' | 'song' | 'invention' | 'board' | 'wedding' | 'model' | 'law';

export type ModelStatus = 'ACTIVE' | 'COOLDOWN' | 'EXHAUSTED' | 'UNSUPPORTED' | 'ERROR';

export type BuildingStatus = 'PLANNED' | 'CONSTRUCTING' | 'COMPLETE' | 'DESTROYED';

export type BuildingType =
  | 'campfire'
  | 'hut'
  | 'farm'
  | 'granary'
  | 'wall'
  | 'temple'
  | 'house'
  | 'factory'
  | 'skyscraper'
  | 'datacenter';

export type SettlementTier =
  | '모닥불 캠프'
  | '작은 마을'
  | '성곽 도시'
  | '산업 도시'
  | '메가시티';

export type DisasterType = 'lightning' | 'meteor' | 'earthquake' | 'tornado' | 'flood';

export type WeatherType = 'clear' | 'cloudy' | 'rain' | 'storm' | 'snow';

export type ShaitanAbilityType = 'whisper' | 'dark_flame' | 'revelation' | 'blink';

export interface BuildingState {
  id: string;
  settlementId: string;
  type: BuildingType;
  name: string;
  reason: string;
  lat: number;
  lon: number;
  localX: number;
  localZ: number;
  era: EraId;
  progress: number; // 0..100
  status: BuildingStatus;
  builders: string[];
  createdAtTick: number;
  completedAtTick?: number;
  hp: number; // 0..100
}

export interface BuildingTimelineEntry {
  id: string;
  tick: number;
  year: number;
  buildingId: string;
  buildingType: BuildingType;
  buildingName: string;
  settlementName: string;
  action: 'PLANNED' | 'PROGRESS' | 'COMPLETE' | 'DESTROYED' | 'REVEALED';
  builders: string[];
  reason: string;
  progress: number;
}

export interface DisasterEvent {
  id: string;
  type: DisasterType;
  x: number;
  z: number;
  radius: number;
  createdAt: number;
  durationMs: number;
  destroyedCount: number;
  summary: string;
}

export interface ShaitanState {
  active: boolean;
  x: number;
  z: number;
  facing: number;
  lastAbility?: ShaitanAbilityType;
  lastAbilityAt?: number;
  whisperCount: number;
  chaosScore: number;
  blessCount: number;
}

export interface MiniBrainSpec {
  id: string;
  name: string;
  parentIds: [string, string] | string[];
  generation: number;
  conceptParams: string; // e.g. "180K", "600K", "1.2M"
  vocabSize: number;
  transitionCount: number;
  corpusSentences: number;
  maturity: number; // 0..100
  lossEstimate: number; // conceptual decreasing training loss
  modelTier: string;
  lastUtterance: string;
  createdAtTick: number;
  createdAtYear: number;
  learnedWordsSample: string[];
  utteranceLog: Array<{ tick: number; year: number; text: string; prompt: string }>;
}

export interface AgentMemoryItem {
  tick: number;
  year: number;
  summary: string;
  emotion: EmotionType;
}

export interface AgentState {
  id: string;
  name: string;
  isChildModel: boolean;
  generation: number;
  parentIds: string[];
  partnerId: string | null;
  childrenIds: string[];
  tribeId: string;
  continent: string;
  lat: number;
  lon: number;
  localX: number;
  localZ: number;
  traits: string[];
  emotion: EmotionType;
  energy: number; // 0..100
  maturity: number; // 0..100 (100 = adult)
  action: AgentActionType;
  alive?: boolean;
  swimming?: boolean;
  causeOfDeath?: string;
  deathTick?: number;
  speech: string;
  thought: string;
  speechUpdatedTick: number;
  modelTier: string;
  inventory: {
    food: number;
    material: number;
    knowledge: number;
  };
  memories: AgentMemoryItem[];
  miniBrainId?: string;
}

export interface SettlementState {
  id: string;
  name: string;
  tier: SettlementTier;
  tribeId: string;
  continent: string;
  lat: number;
  lon: number;
  localX: number;
  localZ: number;
  era: EraId;
  population: number;
  prosperity: number; // 0..100
  foundedTick: number;
  foundedYear: number;
  hasPort: boolean;
  buildingCount: number;
}

export interface TradeRoute {
  id: string;
  fromSettlementId: string;
  toSettlementId: string;
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  kind: 'land' | 'sea' | 'data';
  era: EraId;
}

export interface CreationRecord {
  id: string;
  kind: CreationKind;
  title: string;
  content: string;
  authorId: string;
  authorName: string;
  participants: string[];
  tick: number;
  year: number;
  era: EraId;
  observerInvite?: string;
  childModelName?: string;
  childConceptParams?: string;
  source: 'gemini' | 'minibrain' | 'local';
}

export interface AffinityEdge {
  a: string;
  b: string;
  score: number; // 0..100
  status: 'stranger' | 'friend' | 'partner' | 'married';
}

export interface TechProgressState {
  id: string;
  progress: number; // 0..100
  unlocked: boolean;
  unlockedAtTick?: number;
  unlockedAtYear?: number;
}

export interface ChronicleEntry {
  id: string;
  era: EraId;
  eraName: string;
  headline: string;
  narrative: string;
  highlights: string[];
  civilizationMood: string;
  tick: number;
  year: number;
  createdAt: string;
  source: 'gemini' | 'local';
}

export interface WorldEventLog {
  id: string;
  tick: number;
  year: number;
  type:
    | 'TICK'
    | 'ACTION'
    | 'BUILD'
    | 'CREATION'
    | 'WEDDING'
    | 'BIRTH_MINI_MODEL'
    | 'TECH_UNLOCK'
    | 'ERA_UP'
    | 'SETTLEMENT_FOUNDED'
    | 'DISASTER'
    | 'SHAITAN'
    | 'USER_CHAT'
    | 'WAR'
    | 'DEATH'
    | 'WEATHER'
    | 'MODEL_ROTATE'
    | 'CHRONICLE';
  message: string;
  actorIds?: string[];
  source?: 'gemini' | 'local' | 'system' | 'god';
}

export interface ModelRuntimeStatus {
  model: string;
  status: ModelStatus;
  cooldownUntil: number; // epoch ms
  dailyExhaustedUntil: number; // epoch ms
  consecutive429s: number;
  totalCalls: number;
  totalSuccesses: number;
  totalFailures: number;
  lastError: string | null;
  lastUsedAt: number | null;
}

export interface RotationLogEntry {
  at: number;
  fromModel: string;
  toModel: string;
  reason: string;
  statusCode?: number;
}

export interface RotatorSnapshot {
  activeModel: string;
  fallbackActive: boolean;
  statusLabel: string;
  hasApiKey: boolean;
  models: ModelRuntimeStatus[];
  recentRotations: RotationLogEntry[];
}

export interface SystemMetrics {
  sqliteWritesCount: number;
  sqliteBatchedSaves: number;
  sqliteSkippedWrites: number;
  totalTicks: number;
  lastTickAt: number | null;
  nextAlarmAt: number | null;
  tickIntervalMs: number;
  connectedObservers: number;
  lastWatchdogCheckAt: number | null;
}

export interface WorldSnapshot {
  version: number;
  tick: number;
  year: number;
  era: EraId;
  eraProgress: number;
  totalTechScore: number;
  globalSceneSummary: string;
  agents: AgentState[];
  settlements: SettlementState[];
  buildings: BuildingState[];
  buildingLogs: BuildingTimelineEntry[];
  disasters: DisasterEvent[];
  weather?: WeatherType;
  deathsCount?: number;
  shaitan: ShaitanState;
  tradeRoutes: TradeRoute[];
  relations: AffinityEdge[];
  techs: Record<string, TechProgressState>;
  creations: CreationRecord[];
  chronicles: ChronicleEntry[];
  miniBrains: MiniBrainSpec[];
  events: WorldEventLog[];
  rotator: RotatorSnapshot;
  metrics: SystemMetrics;
  updatedAt: number;
}

export interface WorldDeltaMessage {
  type: 'snapshot' | 'delta' | 'event' | 'model_status' | 'chronicle' | 'creation' | 'pong';
  payload: unknown;
}

// =========================================================================
// Zod Schemas for Gemini Structured Output & Validation
// =========================================================================

export const AgentActionSchema = z.object({
  agent_id: z.string(),
  action: z
    .enum([
      'GATHER',
      'EXPLORE',
      'CREATE',
      'SOCIALIZE',
      'BUILD',
      'EXPAND_CITY',
      'RESEARCH',
      'TEACH',
      'REST',
      'CELEBRATE',
    ])
    .catch('GATHER'),
  target_agent_id: z.string().nullable().optional(),
  move_delta: z
    .object({
      dLat: z.number().min(-2).max(2).catch(0),
      dLon: z.number().min(-2).max(2).catch(0),
    })
    .optional(),
  build_intent: z
    .object({
      building_type: z
        .enum(['campfire', 'hut', 'farm', 'granary', 'wall', 'temple', 'house', 'factory', 'skyscraper', 'datacenter'])
        .catch('hut'),
      building_name: z.string().max(60).catch(''),
      reason: z.string().max(180).catch(''),
      settlement_name: z.string().max(60).optional(),
    })
    .optional(),
  speech: z.string().max(260).catch(''),
  thought: z.string().max(260).catch(''),
  emotion: z
    .enum(['curious', 'joy', 'awe', 'calm', 'determined', 'affection', 'anxious', 'proud', 'tired'])
    .catch('curious'),
  affinity_delta: z.number().min(-20).max(35).catch(0),
  resource_delta: z
    .object({
      food: z.number().min(-20).max(30).catch(0),
      material: z.number().min(-20).max(30).catch(0),
      knowledge: z.number().min(-10).max(35).catch(0),
    })
    .optional(),
});

export const BoardPostSchema = z.object({
  author_id: z.string(),
  kind: z.enum(['poem', 'song', 'invention', 'board', 'wedding', 'model', 'law']).catch('board'),
  title: z.string().max(120).catch('기록'),
  content: z.string().max(1000).catch(''),
});

export const SpecialEventSchema = z.object({
  type: z
    .enum(['NONE', 'WEDDING', 'BIRTH_MINI_MODEL', 'TECH_UNLOCK', 'SETTLEMENT_FOUNDED'])
    .catch('NONE'),
  title: z.string().max(160).catch(''),
  description: z.string().max(600).catch(''),
  participants: z.array(z.string()).catch([]),
  child_model_name: z.string().max(80).catch(''),
  child_concept_params: z.string().max(40).catch('600K'),
  observer_invite_message: z.string().max(500).catch(''),
});

export const TickDecisionBatchSchema = z.object({
  scene_summary: z.string().max(500).catch('에이전트들이 대지 위에서 오늘의 삶을 이어갑니다.'),
  agent_actions: z.array(AgentActionSchema).catch([]),
  board_posts: z.array(BoardPostSchema).catch([]),
  special_event: SpecialEventSchema.optional(),
  tech_progress: z
    .object({
      tech_id: z.string().catch('fire_control'),
      points_added: z.number().min(0).max(40).catch(6),
    })
    .optional(),
});

export type TickDecisionBatch = z.infer<typeof TickDecisionBatchSchema>;

export const ChronicleSummarySchema = z.object({
  era: z.number().int().min(0).max(5).catch(0),
  era_name: z.string().max(80).catch('구석기 시대'),
  headline: z.string().max(160).catch('인류 문명의 새로운 장'),
  narrative: z.string().max(3000).catch(''),
  highlights: z.array(z.string().max(240)).max(6).catch([]),
  civilization_mood: z.string().max(120).catch('호기심과 희망이 공존하는 시기'),
});

export type ChronicleSummary = z.infer<typeof ChronicleSummarySchema>;
