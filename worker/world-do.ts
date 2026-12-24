import { DurableObject } from 'cloudflare:workers';
import {
  ChronicleSummarySchema,
  TickDecisionBatchSchema,
  type ChronicleEntry,
  type DisasterType,
  type ShaitanAbilityType,
  type WorldDeltaMessage,
  type WorldSnapshot,
} from '../shared/types';
import { getEraDef } from '../shared/eras';
import { TRIBE_VALLEY_ANCHORS, clampLocalToLand, hasDryLandMargin } from '../shared/terrain';
import {
  GeminiRotator,
  parseModelChain,
  type PersistedRotatorState,
} from './gemini-rotator';
import type { MiniBrainWeights } from './mini-brain';
import { buildChroniclePrompt, buildTickDecisionPrompt } from './prompts';
import {
  applyNaturalDisaster,
  applyShaitanAbility,
  applyTickDecision,
  applyUserChat,
  buildLocalChronicleFallback,
  buildLocalFallbackDecision,
  createInitialWorld,
  pickFocusGroup,
} from './simulation';

export interface Env {
  WORLD_ENGINE: DurableObjectNamespace<WorldEngine>;
  ASSETS: Fetcher;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL_CHAIN?: string;
  TICK_INTERVAL_MS?: string;
}

const DEFAULT_TICK_INTERVAL_MS = 20_000;
const CHRONICLE_EVERY_N_TICKS = 10;

export class WorldEngine extends DurableObject<Env> {
  private world: WorldSnapshot | null = null;
  private miniBrainWeights: Record<string, MiniBrainWeights> = {};
  private rotator: GeminiRotator | null = null;
  private initialized = false;
  private tickRunning = false;
  private lastPersistedTick = -1;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private getTickIntervalMs(): number {
    const raw = Number(this.env.TICK_INTERVAL_MS);
    if (Number.isFinite(raw) && raw >= 5_000) return raw;
    return DEFAULT_TICK_INTERVAL_MS;
  }

  private getModelChain(): string[] {
    return parseModelChain(this.env.GEMINI_MODEL_CHAIN);
  }

  private ensureSchema(): void {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS world_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settlements (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        tier TEXT NOT NULL,
        tribe_id TEXT NOT NULL,
        era INTEGER NOT NULL,
        population INTEGER NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS buildings (
        id TEXT PRIMARY KEY,
        settlement_id TEXT NOT NULL,
        type TEXT NOT NULL,
        lat REAL NOT NULL,
        lon REAL NOT NULL,
        era INTEGER NOT NULL,
        progress INTEGER NOT NULL,
        status TEXT NOT NULL,
        builders_json TEXT NOT NULL,
        created_at_tick INTEGER NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS creations (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        author_id TEXT NOT NULL,
        tick INTEGER NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS mini_brains (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        generation INTEGER NOT NULL,
        weights_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS chronicles (
        id TEXT PRIMARY KEY,
        era INTEGER NOT NULL,
        tick INTEGER NOT NULL,
        payload TEXT NOT NULL
      );
    `);
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized && this.world && this.rotator) return;

    this.ensureSchema();
    const chain = this.getModelChain();
    const tickIntervalMs = this.getTickIntervalMs();

    const rows = this.ctx.storage.sql
      .exec(`SELECT key, value FROM world_state`)
      .toArray() as Array<{ key: string; value: string }>;

    const stateMap = new Map(rows.map((r) => [r.key, r.value]));
    const savedWorld = stateMap.get('snapshot');
    const savedRotator = stateMap.get('rotator');

    let persistedRotator: PersistedRotatorState | null = null;
    if (savedRotator) {
      try {
        persistedRotator = JSON.parse(savedRotator) as PersistedRotatorState;
      } catch {
        persistedRotator = null;
      }
    }

    this.rotator = new GeminiRotator({
      apiKey: this.env.GEMINI_API_KEY,
      modelChain: chain,
      persisted: persistedRotator,
    });

    if (savedWorld) {
      try {
        const parsed = JSON.parse(savedWorld) as WorldSnapshot;
        // Preserve ALL existing research data permanently — backfill new optional fields safely
        if (!Array.isArray(parsed.buildings)) parsed.buildings = [];
        if (!Array.isArray(parsed.buildingLogs)) parsed.buildingLogs = [];
        if (!Array.isArray(parsed.disasters)) parsed.disasters = [];
        if (!parsed.shaitan) {
          parsed.shaitan = { active: false, x: 0, z: 4.5, facing: 0, whisperCount: 0, chaosScore: 0, blessCount: 0 };
        }
        if (!parsed.weather) parsed.weather = 'clear';
        if (typeof parsed.deathsCount !== 'number') parsed.deathsCount = 0;
        for (const a of parsed.agents) {
          if (typeof a.alive !== 'boolean') a.alive = true;
          if (typeof a.swimming !== 'boolean') a.swimming = false;
        }
        // Gently relocate any legacy settlement or building sitting too close to the river bank
        for (const s of parsed.settlements) {
          if (!hasDryLandMargin(s.localX, s.localZ, 2.2)) {
            const ideal = TRIBE_VALLEY_ANCHORS[s.tribeId] ?? { x: s.localX < 0 ? -12 : 12, z: s.localZ };
            const safe = clampLocalToLand(ideal.x, ideal.z, ideal.x, ideal.z);
            s.localX = safe.x;
            s.localZ = safe.z;
          }
        }
        for (const b of parsed.buildings) {
          if (!hasDryLandMargin(b.localX, b.localZ, 1.8)) {
            const s = parsed.settlements.find((st) => st.id === b.settlementId);
            const fx = s ? s.localX : b.localX < 0 ? -12 : 12;
            const fz = s ? s.localZ : b.localZ;
            const safe = clampLocalToLand(fx + 2.5, fz + 1.2, fx, fz);
            b.localX = safe.x;
            b.localZ = safe.z;
          }
        }
        this.world = parsed;
        this.lastPersistedTick = this.world.tick;
      } catch {
        this.world = null;
      }
    }

    const brainRows = this.ctx.storage.sql
      .exec(`SELECT id, weights_json FROM mini_brains`)
      .toArray() as Array<{ id: string; weights_json: string }>;
    this.miniBrainWeights = {};
    for (const row of brainRows) {
      try {
        this.miniBrainWeights[row.id] = JSON.parse(row.weights_json) as MiniBrainWeights;
      } catch {
        // Ignore corrupt row
      }
    }

    if (!this.world) {
      const initial = createInitialWorld(chain, tickIntervalMs);
      this.world = initial.world;
      this.miniBrainWeights = initial.miniBrainWeights;
      this.world.rotator = this.rotator.getSnapshot();
      this.persistBatch(this.world.creations, [], this.world.chronicles, this.world.buildings, true);
    } else {
      this.world.metrics.tickIntervalMs = tickIntervalMs;
      this.world.rotator = this.rotator.getSnapshot();
    }

    const existingAlarm = await this.ctx.storage.getAlarm();
    if (existingAlarm === null || existingAlarm < Date.now() - 60_000) {
      const nextAt = Date.now() + Math.min(4_000, tickIntervalMs);
      await this.ctx.storage.setAlarm(nextAt);
      this.world.metrics.nextAlarmAt = nextAt;
    } else {
      this.world.metrics.nextAlarmAt = existingAlarm;
    }

    this.initialized = true;
  }

  private persistBatch(
    newCreations: WorldSnapshot['creations'],
    dirtyBrainIds: string[],
    newChronicles: ChronicleEntry[],
    dirtyBuildings: WorldSnapshot['buildings'],
    force = false
  ): void {
    if (!this.world || !this.rotator) return;

    if (!force && this.world.tick === this.lastPersistedTick) {
      this.world.metrics.sqliteSkippedWrites += 1;
      return;
    }

    const now = Date.now();
    this.world.rotator = this.rotator.getSnapshot(now);
    let rowsWritten = 0;

    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO world_state (key, value, updated_at) VALUES (?, ?, ?)`,
      'snapshot',
      JSON.stringify(this.world),
      now
    );
    rowsWritten += 1;

    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO world_state (key, value, updated_at) VALUES (?, ?, ?)`,
      'rotator',
      JSON.stringify(this.rotator.serialize()),
      now
    );
    rowsWritten += 1;

    for (const s of this.world.settlements) {
      this.ctx.storage.sql.exec(
        `INSERT OR REPLACE INTO settlements (id, name, tier, tribe_id, era, population, payload) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        s.id,
        s.name,
        s.tier,
        s.tribeId,
        s.era,
        s.population,
        JSON.stringify(s)
      );
      rowsWritten += 1;
    }

    for (const b of dirtyBuildings) {
      this.ctx.storage.sql.exec(
        `INSERT OR REPLACE INTO buildings (id, settlement_id, type, lat, lon, era, progress, status, builders_json, created_at_tick, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        b.id,
        b.settlementId,
        b.type,
        b.lat,
        b.lon,
        b.era,
        b.progress,
        b.status,
        JSON.stringify(b.builders),
        b.createdAtTick,
        JSON.stringify(b)
      );
      rowsWritten += 1;
    }

    for (const c of newCreations) {
      this.ctx.storage.sql.exec(
        `INSERT OR REPLACE INTO creations (id, kind, title, content, author_id, tick, payload) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        c.id,
        c.kind,
        c.title,
        c.content,
        c.authorId,
        c.tick,
        JSON.stringify(c)
      );
      rowsWritten += 1;
    }

    for (const brainId of dirtyBrainIds) {
      const b = this.miniBrainWeights[brainId];
      if (!b) continue;
      this.ctx.storage.sql.exec(
        `INSERT OR REPLACE INTO mini_brains (id, name, generation, weights_json, updated_at) VALUES (?, ?, ?, ?, ?)`,
        b.id,
        b.name,
        b.generation,
        JSON.stringify(b),
        now
      );
      rowsWritten += 1;
    }

    for (const ch of newChronicles) {
      this.ctx.storage.sql.exec(
        `INSERT OR REPLACE INTO chronicles (id, era, tick, payload) VALUES (?, ?, ?, ?)`,
        ch.id,
        ch.era,
        ch.tick,
        JSON.stringify(ch)
      );
      rowsWritten += 1;
    }

    if (this.world.tick > 0 && this.world.tick % 40 === 0) {
      this.ctx.storage.sql.exec(
        `DELETE FROM creations WHERE id NOT IN (SELECT id FROM creations ORDER BY tick DESC LIMIT 150)`
      );
    }

    this.lastPersistedTick = this.world.tick;
    this.world.metrics.sqliteBatchedSaves += 1;
    this.world.metrics.sqliteWritesCount += rowsWritten;
  }

  private broadcast(msg: WorldDeltaMessage): void {
    const sockets = this.ctx.getWebSockets();
    if (this.world) {
      this.world.metrics.connectedObservers = sockets.length;
    }
    const text = JSON.stringify(msg);
    for (const ws of sockets) {
      try {
        ws.send(text);
      } catch {
        // Stale socket
      }
    }
  }

  private async runAutonomousTick(): Promise<void> {
    if (this.tickRunning) return;
    this.tickRunning = true;

    try {
      await this.ensureInitialized();
      if (!this.world || !this.rotator) return;

      const chain = this.getModelChain();
      const { focusAgents, allowWedding, allowBirth, weddingCandidate, birthCandidate } =
        pickFocusGroup(this.world);

      const prompt = buildTickDecisionPrompt(this.world, focusAgents, allowWedding, allowBirth);
      const aiRes = await this.rotator.generateValidatedJson(prompt, TickDecisionBatchSchema);

      let decision = aiRes.ok && aiRes.data ? aiRes.data : null;
      let source: 'gemini' | 'local' = 'gemini';

      if (!decision) {
        decision = buildLocalFallbackDecision(
          this.world,
          focusAgents,
          weddingCandidate,
          birthCandidate
        );
        source = 'local';
      }

      const applied = applyTickDecision(
        this.world,
        this.miniBrainWeights,
        decision,
        source,
        aiRes.modelUsed,
        chain
      );

      const newChronicles: ChronicleEntry[] = [];
      const shouldSummarize =
        applied.eraUp ||
        (this.world.tick > 0 && this.world.tick % CHRONICLE_EVERY_N_TICKS === 0);

      if (shouldSummarize) {
        const prevChr = this.world.chronicles[this.world.chronicles.length - 1];
        const chrPrompt = buildChroniclePrompt(this.world, this.world.era, prevChr);
        const chrRes = await this.rotator.generateValidatedJson(chrPrompt, ChronicleSummarySchema);
        const summary =
          chrRes.ok && chrRes.data ? chrRes.data : buildLocalChronicleFallback(this.world);
        const eraDef = getEraDef(this.world.era);

        const entry: ChronicleEntry = {
          id: `chr_${this.world.tick}`,
          era: this.world.era,
          eraName: summary.era_name || eraDef.nameKo,
          headline: summary.headline,
          narrative: summary.narrative,
          highlights: summary.highlights,
          civilizationMood: summary.civilization_mood,
          tick: this.world.tick,
          year: this.world.year,
          createdAt: new Date().toISOString(),
          source: chrRes.ok ? 'gemini' : 'local',
        };
        this.world.chronicles.push(entry);
        if (this.world.chronicles.length > 24) {
          this.world.chronicles = this.world.chronicles.slice(-24);
        }
        newChronicles.push(entry);
        this.world.events.push({
          id: `evt_chr_${this.world.tick}`,
          tick: this.world.tick,
          year: this.world.year,
          type: 'CHRONICLE',
          message: `📜 연대기 업데이트: ${entry.headline}`,
          source: entry.source,
        });
      }

      const dirtyBrainIds = Object.keys(this.miniBrainWeights);
      this.world.rotator = this.rotator.getSnapshot();
      this.world.metrics.connectedObservers = this.ctx.getWebSockets().length;

      const nextAlarm = Date.now() + this.getTickIntervalMs();
      this.world.metrics.nextAlarmAt = nextAlarm;

      this.persistBatch(applied.newCreations, dirtyBrainIds, newChronicles, applied.newBuildings, true);

      this.broadcast({
        type: 'snapshot',
        payload: this.world,
      });

      await this.ctx.storage.setAlarm(nextAlarm);
    } catch (err) {
      console.error('[WorldEngine] Tick error:', err);
      const retryAt = Date.now() + Math.max(15_000, this.getTickIntervalMs());
      try {
        await this.ctx.storage.setAlarm(retryAt);
      } catch {
        // Ignore
      }
    } finally {
      this.tickRunning = false;
    }
  }

  public async alarm(): Promise<void> {
    await this.runAutonomousTick();
  }

  public async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message === 'string' && message === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', payload: { ts: Date.now() } }));
    }
  }

  public async webSocketClose(ws: WebSocket): Promise<void> {
    try {
      ws.close();
    } catch {
      // Already closed
    }
    if (this.world) {
      this.world.metrics.connectedObservers = this.ctx.getWebSockets().length;
    }
  }

  public async fetch(request: Request): Promise<Response> {
    await this.ensureInitialized();
    if (!this.world || !this.rotator) {
      return Response.json({ error: 'WorldEngine not ready' }, { status: 500 });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/ws' || path === '/api/ws') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      this.world.metrics.connectedObservers = this.ctx.getWebSockets().length;
      this.world.rotator = this.rotator.getSnapshot();
      server.send(JSON.stringify({ type: 'snapshot', payload: this.world }));
      return new Response(null, { status: 101, webSocket: client });
    }

    if (path === '/__internal/watchdog') {
      const now = Date.now();
      this.world.metrics.lastWatchdogCheckAt = now;
      const existing = await this.ctx.storage.getAlarm();
      if (existing === null || existing < now - 30_000) {
        const nextAt = now + 2_000;
        await this.ctx.storage.setAlarm(nextAt);
        this.world.metrics.nextAlarmAt = nextAt;
        return Response.json({ status: 'rescheduled', nextAlarmAt: nextAt });
      }
      return Response.json({ status: 'healthy', nextAlarmAt: existing });
    }

    // Direct User Chat inside the KakaoTalk Open Chatroom
    if (path === '/api/chat/send' && request.method === 'POST') {
      const body = (await request.json()) as { text?: string };
      const text = (body.text ?? '').trim();
      if (!text) {
        return Response.json({ error: 'Empty message' }, { status: 400 });
      }
      applyUserChat(this.world, this.miniBrainWeights, text);
      this.persistBatch([], Object.keys(this.miniBrainWeights), [], [], true);
      this.broadcast({ type: 'snapshot', payload: this.world });
      return Response.json({ ok: true, world: this.world });
    }

    // WorldBox-style Natural Disasters
    if (path === '/api/god/disaster' && request.method === 'POST') {
      const body = (await request.json()) as { type: DisasterType; x: number; z: number };
      const validTypes: DisasterType[] = ['lightning', 'meteor', 'earthquake', 'tornado', 'flood'];
      if (!validTypes.includes(body.type)) {
        return Response.json({ error: 'Invalid disaster type' }, { status: 400 });
      }
      const ev = applyNaturalDisaster(this.world, body.type, Number(body.x) || 0, Number(body.z) || 0);
      this.persistBatch([], [], [], this.world.buildings, true);
      this.broadcast({ type: 'snapshot', payload: this.world });
      return Response.json({ ok: true, disaster: ev, world: this.world });
    }

    // Shaitan Incarnation toggle/move
    if (path === '/api/shaitan/state' && request.method === 'POST') {
      const body = (await request.json()) as { active?: boolean; x?: number; z?: number; facing?: number };
      if (typeof body.active === 'boolean') this.world.shaitan.active = body.active;
      if (typeof body.x === 'number' && Number.isFinite(body.x)) this.world.shaitan.x = body.x;
      if (typeof body.z === 'number' && Number.isFinite(body.z)) this.world.shaitan.z = body.z;
      if (typeof body.facing === 'number' && Number.isFinite(body.facing)) this.world.shaitan.facing = body.facing;
      this.broadcast({ type: 'snapshot', payload: this.world });
      return Response.json({ ok: true, shaitan: this.world.shaitan });
    }

    // Shaitan Abilities (whisper / dark_flame / revelation / blink)
    if (path === '/api/shaitan/ability' && request.method === 'POST') {
      const body = (await request.json()) as {
        ability: ShaitanAbilityType;
        x: number;
        z: number;
        facing?: number;
      };
      const valid: ShaitanAbilityType[] = ['whisper', 'dark_flame', 'revelation', 'blink'];
      if (!valid.includes(body.ability)) {
        return Response.json({ error: 'Invalid Shaitan ability' }, { status: 400 });
      }
      const message = applyShaitanAbility(
        this.world,
        body.ability,
        Number(body.x) || 0,
        Number(body.z) || 0,
        Number(body.facing) || 0
      );
      this.persistBatch([], [], [], this.world.buildings, true);
      this.broadcast({ type: 'snapshot', payload: this.world });
      return Response.json({ ok: true, message, world: this.world });
    }

    // Read APIs
    if (path === '/api/world/snapshot') {
      this.world.rotator = this.rotator.getSnapshot();
      this.world.metrics.connectedObservers = this.ctx.getWebSockets().length;
      return Response.json(this.world);
    }

    // Export complete permanent research dataset as JSON download
    if (path === '/api/export') {
      return new Response(JSON.stringify(this.world, null, 2), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="gaia-research-tick-${this.world.tick}.json"`,
        },
      });
    }

    if (path === '/api/buildings') {
      return Response.json({
        settlements: this.world.settlements,
        buildings: this.world.buildings,
        logs: [...this.world.buildingLogs].reverse(),
      });
    }

    if (path === '/api/chronicle') {
      return Response.json({
        era: this.world.era,
        chronicles: [...this.world.chronicles].reverse(),
      });
    }

    if (path === '/api/creations') {
      const type = url.searchParams.get('type') || 'all';
      const filtered =
        type === 'all'
          ? this.world.creations
          : this.world.creations.filter((c) => c.kind === type);
      return Response.json({
        type,
        creations: [...filtered].reverse(),
      });
    }

    if (path.startsWith('/api/agents/')) {
      const id = decodeURIComponent(path.replace('/api/agents/', ''));
      const agent = this.world.agents.find((a) => a.id === id);
      if (!agent) {
        return Response.json({ error: 'Agent not found' }, { status: 404 });
      }
      const relations = this.world.relations.filter((r) => r.a === id || r.b === id);
      const miniBrain = agent.miniBrainId
        ? this.world.miniBrains.find((m) => m.id === agent.miniBrainId) ?? null
        : null;
      const creations = this.world.creations.filter(
        (c) => c.authorId === id || c.participants.includes(id)
      );
      return Response.json({ agent, relations, miniBrain, creations });
    }

    if (path === '/api/models/status') {
      this.world.rotator = this.rotator.getSnapshot();
      return Response.json({
        rotator: this.world.rotator,
        metrics: this.world.metrics,
      });
    }

    return Response.json({ error: 'Not Found' }, { status: 404 });
  }
}
