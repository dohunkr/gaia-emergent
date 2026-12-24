import { Flame, Globe, Mountain, Sparkles, Wind, Waves, Zap, Activity } from 'lucide-react';
import type { DisasterType, ShaitanAbilityType } from '@shared/types';

interface GodPowersBarProps {
  viewMode: 'terrain' | 'globe';
  onToggleViewMode: () => void;
  armedDisaster: DisasterType | null;
  onSelectDisaster: (d: DisasterType | null) => void;
  shaitanMode: boolean;
  onToggleShaitanMode: () => void;
  onTriggerShaitanAbility: (ab: ShaitanAbilityType) => void;
}

const DISASTERS: Array<{ id: DisasterType; label: string; icon: React.ReactNode }> = [
  { id: 'lightning', label: '번개', icon: <Zap size={13} /> },
  { id: 'meteor', label: '유성', icon: <Flame size={13} /> },
  { id: 'earthquake', label: '지진', icon: <Activity size={13} /> },
  { id: 'tornado', label: '토네이도', icon: <Wind size={13} /> },
  { id: 'flood', label: '해일', icon: <Waves size={13} /> },
];

export function GodPowersBar({
  viewMode,
  onToggleViewMode,
  armedDisaster,
  onSelectDisaster,
  shaitanMode,
  onToggleShaitanMode,
  onTriggerShaitanAbility,
}: GodPowersBarProps) {
  return (
    <div
      className="glass-panel"
      style={{
        position: 'fixed',
        left: 16,
        bottom: 62,
        zIndex: 19,
        padding: '8px 10px',
        borderRadius: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
        maxWidth: 'calc(100vw - 32px)',
      }}
    >
      {/* Top row: View toggle + Shaitan Incarnation toggle */}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`hud-btn ${viewMode === 'terrain' ? 'active' : ''}`}
          style={{ padding: '5px 9px', fontSize: 11 }}
          onClick={onToggleViewMode}
        >
          {viewMode === 'terrain' ? <Mountain size={13} /> : <Globe size={13} />}
          {viewMode === 'terrain' ? '현실 지형 보기' : '지구본 보기'}
        </button>

        <button
          type="button"
          className={`hud-btn ${shaitanMode ? 'active' : ''}`}
          style={{
            padding: '5px 9px',
            fontSize: 11,
            borderColor: shaitanMode ? '#fb7185' : undefined,
            background: shaitanMode ? 'rgba(159, 18, 57, 0.45)' : undefined,
            color: shaitanMode ? '#ffe4e6' : undefined,
          }}
          onClick={onToggleShaitanMode}
        >
          🕳 {shaitanMode ? '샤이탄 조종 중 (WASD)' : '샤이탄 위장 강림'}
        </button>
      </div>

      {/* Shaitan abilities when incarnated, else WorldBox Natural Disasters */}
      {shaitanMode ? (
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="hud-btn"
            style={{ padding: '5px 8px', fontSize: 11, borderColor: 'rgba(192,132,252,0.5)' }}
            onClick={() => onTriggerShaitanAbility('whisper')}
          >
            [1] 속삭임 시험
          </button>
          <button
            type="button"
            className="hud-btn"
            style={{ padding: '5px 8px', fontSize: 11, borderColor: 'rgba(244,63,94,0.6)' }}
            onClick={() => onTriggerShaitanAbility('dark_flame')}
          >
            [2] 검은 불꽃
          </button>
          <button
            type="button"
            className="hud-btn"
            style={{ padding: '5px 8px', fontSize: 11, borderColor: 'rgba(251,191,36,0.6)' }}
            onClick={() => onTriggerShaitanAbility('revelation')}
          >
            [3] <Sparkles size={11} /> 황금 계시
          </button>
          <button
            type="button"
            className="hud-btn"
            style={{ padding: '5px 8px', fontSize: 11, borderColor: 'rgba(56,189,248,0.5)' }}
            onClick={() => onTriggerShaitanAbility('blink')}
          >
            [4] 그림자 걸음
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 10, color: '#94a3b8', marginRight: 2 }}>자연재해:</span>
          {DISASTERS.map((d) => {
            const armed = armedDisaster === d.id;
            return (
              <button
                key={d.id}
                type="button"
                className={`hud-btn ${armed ? 'active' : ''}`}
                style={{
                  padding: '4px 8px',
                  fontSize: 11,
                  borderColor: armed ? '#fb923c' : undefined,
                  background: armed ? 'rgba(234, 88, 12, 0.35)' : undefined,
                }}
                onClick={() => onSelectDisaster(armed ? null : d.id)}
              >
                {d.icon} {d.label}
              </button>
            );
          })}
          {armedDisaster && (
            <span style={{ fontSize: 10, color: '#fed7aa' }}>지형을 클릭해 발동!</span>
          )}
        </div>
      )}
    </div>
  );
}
