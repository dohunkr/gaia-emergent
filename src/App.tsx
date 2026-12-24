import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { BookOpen, Cpu, Dna, Hammer, Radio, ScrollText, Users } from 'lucide-react';
import type { DisasterType, ShaitanAbilityType } from '@shared/types';
import { useWorldSocket } from './hooks/useWorldSocket';
import { EarthScene } from './components/EarthScene';
import { WorldEntities } from './components/WorldEntities';
import { TerrainScene } from './components/TerrainScene';
import { HudTopBar } from './components/HudTopBar';
import { ChroniclePanel } from './components/ChroniclePanel';
import { BuildingTimelinePanel } from './components/BuildingTimelinePanel';
import { CreationsBoard } from './components/CreationsBoard';
import { AgentInspector } from './components/AgentInspector';
import { MiniModelsLab } from './components/MiniModelsLab';
import { ApiStatusPanel } from './components/ApiStatusPanel';
import { GodPowersBar } from './components/GodPowersBar';
import { LiveChatWindow } from './components/LiveChatWindow';
import { getSeoulEventInfo } from '@shared/calendar';
import { soundEngine } from './utils/soundEngine';

type DashboardTab = 'chronicle' | 'buildings' | 'creations' | 'agents' | 'models' | 'api';

export default function App() {
  const { world, connected, loading, error } = useWorldSocket();

  const [viewMode, setViewMode] = useState<'terrain' | 'globe'>('terrain');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<DashboardTab>('buildings');
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [lockTargetId, setLockTargetId] = useState<string | null>(null);
  const [showClouds, setShowClouds] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [dayNightSpeed, setDayNightSpeed] = useState(1);

  const [armedDisaster, setArmedDisaster] = useState<DisasterType | null>(null);
  const [shaitanMode, setShaitanMode] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const shaitanPosRef = useRef({ x: 0, z: 4.5, facing: 0 });

  useEffect(() => {
    if (world?.shaitan) {
      shaitanPosRef.current = {
        x: world.shaitan.x,
        z: world.shaitan.z,
        facing: world.shaitan.facing,
      };
    }
  }, [world?.shaitan.x, world?.shaitan.z, world?.shaitan.facing]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3600);
  }, []);

  const seoulInfo = useMemo(() => getSeoulEventInfo(), []);
  const [muted, setMuted] = useState(false);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleCastDisaster = useCallback(
    async (type: DisasterType, x: number, z: number) => {
      soundEngine.playDisasterBoom();
      try {
        const res = await fetch('/api/god/disaster', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type, x, z }),
        });
        const data = (await res.json()) as { disaster?: { summary: string } };
        if (data.disaster?.summary) showToast(data.disaster.summary);
      } catch {
        showToast('재해 발동 중 오류가 발생했습니다.');
      }
    },
    [showToast]
  );

  const handleShaitanMove = useCallback((x: number, z: number, facing: number) => {
    shaitanPosRef.current = { x, z, facing };
    void fetch('/api/shaitan/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: true, x, z, facing }),
    });
  }, []);

  const handleToggleShaitanMode = useCallback(() => {
    setShaitanMode((prev) => {
      const next = !prev;
      if (next) {
        setViewMode('terrain');
        setArmedDisaster(null);
        showToast('샤이탄 위장 강림! WASD/방향키로 걷고 1~4 키로 권능을 쓰세요.');
      }
      void fetch('/api/shaitan/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          active: next,
          x: shaitanPosRef.current.x,
          z: shaitanPosRef.current.z,
          facing: shaitanPosRef.current.facing,
        }),
      });
      return next;
    });
  }, [showToast]);

  const handleTriggerShaitanAbility = useCallback(
    async (ability: ShaitanAbilityType) => {
      try {
        const res = await fetch('/api/shaitan/ability', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ability,
            x: shaitanPosRef.current.x,
            z: shaitanPosRef.current.z,
            facing: shaitanPosRef.current.facing,
          }),
        });
        const data = (await res.json()) as { message?: string };
        if (data.message) showToast(data.message);
      } catch {
        showToast('샤이탄 권능 발동 실패');
      }
    },
    [showToast]
  );

  // Hotkeys 1-4 for Shaitan abilities
  useEffect(() => {
    if (!shaitanMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '1') void handleTriggerShaitanAbility('whisper');
      if (e.key === '2') void handleTriggerShaitanAbility('dark_flame');
      if (e.key === '3') void handleTriggerShaitanAbility('revelation');
      if (e.key === '4') void handleTriggerShaitanAbility('blink');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shaitanMode, handleTriggerShaitanAbility]);

  const lockTargetLatLon = useMemo(() => {
    if (!world || !lockTargetId) return null;
    const target = world.agents.find((a) => a.id === lockTargetId);
    return target ? { lat: target.lat, lon: target.lon } : null;
  }, [world, lockTargetId]);

  const handleSelectAgent = (id: string) => {
    setSelectedAgentId(id);
    setActiveTab('agents');
    setDrawerOpen(true);
  };

  const handleToggleLock = (id: string) => {
    setLockTargetId((prev) => (prev === id ? null : id));
  };

  const handleCycleDayNightSpeed = () => {
    setDayNightSpeed((prev) => (prev === 0 ? 1 : prev === 1 ? 3 : prev === 3 ? 6 : 0));
  };

  if (loading && !world) {
    return (
      <div className="app-root" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="glass-panel" style={{ padding: '28px 34px', borderRadius: 18, textAlign: 'center' }}>
          <div style={{ fontSize: 18, fontWeight: 700, color: '#38bdf8', marginBottom: 6 }}>
            Gaia Emergent 초기화 중…
          </div>
          <div style={{ fontSize: 12.5, color: '#94a3b8' }}>
            현실 지형 계곡과 Durable Object 문명 엔진을 불러오고 있습니다.
          </div>
        </div>
      </div>
    );
  }

  if (!world) {
    return (
      <div className="app-root" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="glass-panel" style={{ padding: '24px 30px', borderRadius: 16, textAlign: 'center' }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: '#fb7185', marginBottom: 6 }}>
            세계 엔진 연결 실패
          </div>
          <div style={{ fontSize: 12, color: '#cbd5e1' }}>{error ?? '백엔드 Worker 상태를 확인해 주세요.'}</div>
        </div>
      </div>
    );
  }

  const latestEvent = world.events[world.events.length - 1];

  return (
    <div className="app-root">
      {/* 3D Canvas: Default Realistic Valley Terrain OR Global Earth */}
      <div className="canvas-layer" style={{ cursor: armedDisaster ? 'crosshair' : 'default' }}>
        <Canvas
          shadows
          camera={
            viewMode === 'terrain'
              ? { position: [0, 16.5, 25.5], fov: 44, near: 0.2, far: 180 }
              : { position: [0, 1.8, 6.2], fov: 42, near: 0.1, far: 150 }
          }
          dpr={1}
          gl={{ antialias: false, powerPreference: 'high-performance' }}
        >
          {viewMode === 'terrain' ? (
            <TerrainScene
              era={world.era}
              weather={world.weather ?? 'clear'}
              agents={world.agents}
              settlements={world.settlements}
              buildings={world.buildings ?? []}
              tradeRoutes={world.tradeRoutes}
              disasters={world.disasters ?? []}
              shaitan={world.shaitan ?? { active: false, x: 0, z: 4.5, facing: 0, whisperCount: 0, chaosScore: 0, blessCount: 0 }}
              shaitanMode={shaitanMode}
              armedDisaster={armedDisaster}
              onCastDisaster={handleCastDisaster}
              onShaitanMove={handleShaitanMove}
              onSelectAgent={handleSelectAgent}
              selectedAgentId={selectedAgentId}
              showLabels={showLabels}
              dayNightSpeed={dayNightSpeed}
              lockTargetId={lockTargetId}
            />
          ) : (
            <EarthScene
              era={world.era}
              dayNightSpeed={dayNightSpeed}
              showClouds={showClouds}
              showAtmosphere
              lockTargetLatLon={lockTargetLatLon}
              autoRotate={autoRotate}
            >
              <WorldEntities
                era={world.era}
                agents={world.agents}
                settlements={world.settlements}
                tradeRoutes={world.tradeRoutes}
                selectedAgentId={selectedAgentId}
                onSelectAgent={handleSelectAgent}
                showLabels={showLabels}
                showArcs
              />
            </EarthScene>
          )}
        </Canvas>
      </div>

      {/* Top Glass HUD */}
      <HudTopBar
        world={world}
        connected={connected}
        drawerOpen={drawerOpen}
        onToggleDrawer={() => setDrawerOpen((v) => !v)}
        showClouds={showClouds}
        onToggleClouds={() => setShowClouds((v) => !v)}
        showLabels={showLabels}
        onToggleLabels={() => setShowLabels((v) => !v)}
        autoRotate={autoRotate}
        onToggleAutoRotate={() => setAutoRotate((v) => !v)}
        dayNightSpeed={dayNightSpeed}
        onCycleDayNightSpeed={handleCycleDayNightSpeed}
        onOpenApiTab={() => {
          setActiveTab('api');
          setDrawerOpen(true);
        }}
      />

      {/* Toast Feedback */}
      {toastMsg && (
        <div
          className="glass-panel"
          style={{
            position: 'fixed',
            top: 78,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 30,
            padding: '8px 16px',
            borderRadius: 999,
            fontSize: 12.5,
            fontWeight: 600,
            color: '#fef08a',
            borderColor: 'rgba(251, 191, 36, 0.55)',
          }}
        >
          {toastMsg}
        </div>
      )}

      {/* Always-visible KakaoTalk Open Chatroom */}
      <LiveChatWindow
        agents={world.agents}
        events={world.events}
        onSelectAgent={handleSelectAgent}
        holidayBanner={seoulInfo.greetingBanner}
      />

      {/* Mute/Unmute Sound Button */}
      <button
        type="button"
        className="hud-btn"
        onClick={handleToggleMute}
        title="효과음 켜기/끄기"
        style={{ position: 'fixed', left: 16, top: 76, zIndex: 20, fontSize: 11.5 }}
      >
        {muted ? '🔇 음소거' : '🔊 사운드 ON'} {seoulInfo.emoji ? `· ${seoulInfo.holidayName}` : ''}
      </button>

      {/* WorldBox Natural Disasters + Shaitan Incarnation Toolbar */}
      <GodPowersBar
        viewMode={viewMode}
        onToggleViewMode={() => setViewMode((v) => (v === 'terrain' ? 'globe' : 'terrain'))}
        armedDisaster={armedDisaster}
        onSelectDisaster={setArmedDisaster}
        shaitanMode={shaitanMode}
        onToggleShaitanMode={handleToggleShaitanMode}
        onTriggerShaitanAbility={handleTriggerShaitanAbility}
      />

      {/* Right Collapsible Dashboard Drawer */}
      <aside className={`glass-panel dashboard-drawer ${drawerOpen ? '' : 'collapsed'}`}>
        <nav className="tab-strip custom-scroll">
          <button
            type="button"
            className={`tab-btn ${activeTab === 'buildings' ? 'active' : ''}`}
            onClick={() => setActiveTab('buildings')}
          >
            <Hammer size={13} /> 건축
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'chronicle' ? 'active' : ''}`}
            onClick={() => setActiveTab('chronicle')}
          >
            <BookOpen size={13} /> 연대기
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'creations' ? 'active' : ''}`}
            onClick={() => setActiveTab('creations')}
          >
            <ScrollText size={13} /> 게시판
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'agents' ? 'active' : ''}`}
            onClick={() => setActiveTab('agents')}
          >
            <Users size={13} /> 가계도
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'models' ? 'active' : ''}`}
            onClick={() => setActiveTab('models')}
          >
            <Dna size={13} /> AI 연구소
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'api' ? 'active' : ''}`}
            onClick={() => setActiveTab('api')}
          >
            <Cpu size={13} /> API
          </button>
        </nav>

        <div className="drawer-body custom-scroll">
          {activeTab === 'buildings' && (
            <BuildingTimelinePanel
              settlements={world.settlements}
              buildings={world.buildings ?? []}
              logs={world.buildingLogs ?? []}
            />
          )}
          {activeTab === 'chronicle' && (
            <ChroniclePanel chronicles={world.chronicles} currentEra={world.era} />
          )}
          {activeTab === 'creations' && <CreationsBoard creations={world.creations} />}
          {activeTab === 'agents' && (
            <AgentInspector
              agents={world.agents}
              relations={world.relations}
              miniBrains={world.miniBrains}
              selectedAgentId={selectedAgentId}
              onSelectAgent={(id) => setSelectedAgentId(id)}
              lockTargetId={lockTargetId}
              onToggleLock={handleToggleLock}
            />
          )}
          {activeTab === 'models' && (
            <MiniModelsLab miniBrains={world.miniBrains} agents={world.agents} />
          )}
          {activeTab === 'api' && (
            <ApiStatusPanel rotator={world.rotator} metrics={world.metrics} />
          )}
        </div>
      </aside>

      {/* Bottom Live Ticker */}
      <footer className="glass-panel hud-bottom-ticker">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
          <Radio size={13} color={connected ? '#34d399' : '#fbbf24'} style={{ flexShrink: 0 }} />
          <span
            style={{
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              color: '#e2e8f0',
            }}
          >
            {latestEvent?.message ?? world.globalSceneSummary}
          </span>
        </div>
        <div className="font-mono" style={{ fontSize: 10.5, color: '#94a3b8', flexShrink: 0 }}>
          건물 {(world.buildings ?? []).filter((b) => b.status !== 'DESTROYED').length} · 사망 {world.deathsCount ?? 0} · 도시 {world.settlements.length}
        </div>
      </footer>
    </div>
  );
}
