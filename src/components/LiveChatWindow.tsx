import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, MessageCircle } from 'lucide-react';
import type { AgentState, WorldEventLog } from '@shared/types';
import { TRIBE_INFO } from '@shared/geo';

interface LiveChatWindowProps {
  agents: AgentState[];
  events: WorldEventLog[];
  onSelectAgent: (id: string) => void;
}

interface ChatEntry {
  id: string;
  speaker: string;
  speakerId?: string;
  color: string;
  badge: string;
  text: string;
  subtext?: string;
  tick: number;
}

const ACTION_BADGE: Record<string, string> = {
  BUILD: '🔨 건축',
  EXPAND_CITY: '🏙 확장',
  GATHER: '🌾 채집',
  CREATE: '🎨 창작',
  SOCIALIZE: '💬 대화',
  EXPLORE: '🧭 탐험',
  RESEARCH: '🔬 연구',
  TEACH: '📚 교육',
  REST: '💤 휴식',
  CELEBRATE: '🎉 축제',
};

export function LiveChatWindow({ agents, events, onSelectAgent }: LiveChatWindowProps) {
  const [minimized, setMinimized] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Merge recent agent speeches + key events into a live conversational feed
  const entries: ChatEntry[] = [];

  for (const ev of events.slice(-14)) {
    if (
      ev.type === 'DISASTER' ||
      ev.type === 'SHAITAN' ||
      ev.type === 'WEDDING' ||
      ev.type === 'BIRTH_MINI_MODEL' ||
      ev.type === 'ERA_UP' ||
      ev.type === 'BUILD' ||
      ev.type === 'DEATH' ||
      ev.type === 'WEATHER'
    ) {
      entries.push({
        id: `ev_${ev.id}`,
        speaker:
          ev.type === 'DISASTER'
            ? '⚡ 신의 권능'
            : ev.type === 'SHAITAN'
              ? '🕳 샤이탄'
              : ev.type === 'DEATH'
                ? '🪦 사망 기록'
                : ev.type === 'WEATHER'
                  ? '🌦 날씨'
                  : ev.type === 'WEDDING'
                    ? '💍 결혼식'
                    : ev.type === 'BIRTH_MINI_MODEL'
                      ? '🧬 탄생'
                      : '📢 월드',
        color:
          ev.type === 'DEATH'
            ? '#f87171'
            : ev.type === 'DISASTER'
              ? '#fb923c'
              : ev.type === 'SHAITAN'
                ? '#fb7185'
                : ev.type === 'WEATHER'
                  ? '#7dd3fc'
                  : ev.type === 'BIRTH_MINI_MODEL'
                    ? '#22d3ee'
                    : '#fcd34d',
        badge: `#${ev.tick}`,
        text: ev.message,
        tick: ev.tick,
      });
    }
  }

  for (const a of agents) {
    if (!a.speech) continue;
    const tribeColor = a.isChildModel ? '#22d3ee' : TRIBE_INFO[a.tribeId]?.color ?? '#38bdf8';
    entries.push({
      id: `ag_${a.id}_${a.speechUpdatedTick}`,
      speaker: a.isChildModel ? `🧬 ${a.name}` : a.name,
      speakerId: a.id,
      color: tribeColor,
      badge: ACTION_BADGE[a.action] ?? a.action,
      text: a.speech,
      subtext: a.thought,
      tick: a.speechUpdatedTick,
    });
  }

  entries.sort((a, b) => a.tick - b.tick);
  const visibleEntries = entries.slice(-26);

  useEffect(() => {
    if (scrollRef.current && !minimized) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [visibleEntries.length, minimized]);

  return (
    <div
      className="glass-panel"
      style={{
        position: 'fixed',
        left: 16,
        bottom: 148,
        width: 'min(365px, calc(100vw - 32px))',
        zIndex: 18,
        borderRadius: 15,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        maxHeight: minimized ? 40 : 250,
        transition: 'max-height 0.2s ease',
      }}
    >
      {/* Header */}
      <div
        onClick={() => setMinimized((v) => !v)}
        style={{
          padding: '8px 12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          cursor: 'pointer',
          borderBottom: minimized ? 'none' : '1px solid rgba(148,163,184,0.16)',
          background: 'rgba(15, 23, 42, 0.55)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#f8fafc' }}>
          <MessageCircle size={13} color="#38bdf8" />
          실시간 AI 채팅 · 행동 로그
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: 999,
              background: '#34d399',
              boxShadow: '0 0 8px #34d399',
            }}
          />
        </div>
        {minimized ? <ChevronUp size={14} color="#94a3b8" /> : <ChevronDown size={14} color="#94a3b8" />}
      </div>

      {/* Chat Messages */}
      {!minimized && (
        <div
          ref={scrollRef}
          className="custom-scroll"
          style={{
            padding: '8px 10px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontSize: 11.5,
          }}
        >
          {visibleEntries.map((item) => (
            <div
              key={item.id}
              onClick={() => item.speakerId && onSelectAgent(item.speakerId)}
              style={{
                padding: '5px 8px',
                borderRadius: 9,
                background: item.speakerId ? 'rgba(15, 23, 42, 0.58)' : 'rgba(30, 41, 59, 0.45)',
                borderLeft: `2.5px solid ${item.color}`,
                cursor: item.speakerId ? 'pointer' : 'default',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span style={{ fontWeight: 700, color: item.color, fontSize: 11 }}>{item.speaker}</span>
                <span style={{ fontSize: 9.5, color: '#94a3b8' }}>{item.badge}</span>
              </div>
              <div style={{ color: '#f1f5f9', lineHeight: 1.38, marginTop: 2 }}>{item.text}</div>
              {item.subtext && (
                <div style={{ color: '#64748b', fontSize: 9.5, marginTop: 1 }}>
                  속마음: {item.subtext}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
