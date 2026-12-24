import {
  Activity,
  Cloud,
  Cpu,
  Eye,
  Globe,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Sun,
  Users,
} from 'lucide-react';
import type { WorldSnapshot } from '@shared/types';
import { formatYear, getEraDef } from '@shared/eras';

interface HudTopBarProps {
  world: WorldSnapshot;
  connected: boolean;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
  showClouds: boolean;
  onToggleClouds: () => void;
  showLabels: boolean;
  onToggleLabels: () => void;
  autoRotate: boolean;
  onToggleAutoRotate: () => void;
  dayNightSpeed: number;
  onCycleDayNightSpeed: () => void;
  onOpenApiTab: () => void;
}

export function HudTopBar({
  world,
  connected,
  drawerOpen,
  onToggleDrawer,
  showClouds,
  onToggleClouds,
  showLabels,
  onToggleLabels,
  autoRotate,
  onToggleAutoRotate,
  dayNightSpeed,
  onCycleDayNightSpeed,
  onOpenApiTab,
}: HudTopBarProps) {
  const eraDef = getEraDef(world.era);
  const childCount = world.miniBrains.length;
  const fallback = world.rotator.fallbackActive;

  const weatherEmoji: Record<string, string> = {
    clear: '☀️ 맑음',
    cloudy: '☁️ 흐림',
    rain: '🌧 비',
    storm: '⛈ 폭풍',
    snow: '❄️ 눈',
  };
  const weatherLabel = weatherEmoji[world.weather ?? 'clear'] ?? '☀️ 맑음';

  return (
    <header className="hud-top">
      {/* Brand + Observer-Only indicator */}
      <div className="glass-panel hud-brand">
        <span className="hud-brand-dot" style={{ background: connected ? '#38bdf8' : '#f59e0b' }} />
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.1 }}>
            Gaia Emergent
          </div>
          <div style={{ fontSize: 10, color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 4 }}>
            <Eye size={10} /> 자율 AI 문명 · {connected ? '실시간 연결' : '동기화 중'}
          </div>
        </div>
      </div>

      {/* Center Stats */}
      <div className="glass-panel hud-stats">
        <div style={{ minWidth: 148 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
            <span style={{ fontWeight: 700, color: eraDef.accentColor }}>
              {eraDef.shortLabel}
            </span>
            <span className="font-mono" style={{ fontSize: 10.5, color: '#cbd5e1' }}>
              {world.eraProgress}%
            </span>
          </div>
          <div className="progress-track" style={{ marginTop: 4 }}>
            <div
              className="progress-fill"
              style={{
                width: `${Math.max(3, world.eraProgress)}%`,
                background: `linear-gradient(90deg, ${eraDef.accentColor}, #38bdf8)`,
              }}
            />
          </div>
        </div>

        <div className="hud-stat-divider" />

        <div style={{ fontSize: 11.5 }}>
          <div style={{ color: '#94a3b8', fontSize: 10 }}>가상 연도 / 틱</div>
          <div className="font-mono" style={{ fontWeight: 600, color: '#f8fafc' }}>
            {formatYear(world.year)} <span style={{ color: '#64748b' }}>#{world.tick}</span>
          </div>
        </div>

        <div className="hud-stat-divider" />

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
          <Users size={14} color="#34d399" />
          <div>
            <div style={{ color: '#94a3b8', fontSize: 10 }}>인구 (자식 모델)</div>
            <div className="font-mono" style={{ fontWeight: 600, color: '#f8fafc' }}>
              {world.agents.length}
              <span style={{ color: '#22d3ee', fontSize: 10.5, marginLeft: 4 }}>
                (+{childCount} AI)
              </span>
            </div>
          </div>
        </div>

        <div className="hud-stat-divider" />

        <button
          type="button"
          onClick={onOpenApiTab}
          className={`badge ${fallback ? 'badge-cooldown' : 'badge-active'}`}
          style={{ cursor: 'pointer', padding: '4px 9px', fontSize: 10.5 }}
          title="클릭하여 Gemini 무료 티어 순환 상태 보기"
        >
          <Cpu size={11} />
          <span className="font-mono">
            {fallback ? 'LOCAL_FALLBACK' : world.rotator.activeModel}
          </span>
        </button>
      </div>

      {/* View-only Camera & Overlay Controls */}
      <div className="hud-controls">
        <button
          type="button"
          className={`hud-btn ${autoRotate ? 'active' : ''}`}
          onClick={onToggleAutoRotate}
          title="자동 공전 토글"
        >
          <Globe size={13} /> 공전
        </button>
        <button
          type="button"
          className={`hud-btn ${showClouds ? 'active' : ''}`}
          onClick={onToggleClouds}
          title="구름층 토글"
        >
          <Cloud size={13} />
        </button>
        <button
          type="button"
          className={`hud-btn ${showLabels ? 'active' : ''}`}
          onClick={onToggleLabels}
          title="말풍선/라벨 토글"
        >
          <MessageSquare size={13} />
        </button>
        <button
          type="button"
          className="hud-btn"
          onClick={onCycleDayNightSpeed}
          title="밤낮 회전 속도 조절"
        >
          <Sun size={13} /> {dayNightSpeed}x
        </button>
        <span className="hud-btn" style={{ cursor: 'default', fontSize: 11 }}>
          {weatherLabel}
        </span>
        <a
          href="/api/export"
          className="hud-btn"
          style={{ textDecoration: 'none', fontSize: 11, borderColor: 'rgba(52,211,153,0.45)' }}
          title="영구 SQLite 연구 데이터 JSON 다운로드"
        >
          💾 데이터
        </a>
        <button
          type="button"
          className="hud-btn active"
          onClick={onToggleDrawer}
          title="대시보드 열기/닫기"
        >
          {drawerOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
          <Activity size={13} />
        </button>
      </div>
    </header>
  );
}
