import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Send, Users } from 'lucide-react';
import type { AgentState, WorldEventLog } from '@shared/types';
import { TRIBE_INFO } from '@shared/geo';
import { soundEngine } from '../utils/soundEngine';

interface LiveChatWindowProps {
  agents: AgentState[];
  events: WorldEventLog[];
  onSelectAgent: (id: string) => void;
  holidayBanner?: string | null;
}

interface ChatBubble {
  id: string;
  speaker: string;
  avatarText: string;
  speakerId?: string;
  color: string;
  text: string;
  side: 'left' | 'right' | 'center';
  tick: number;
  timeLabel: string;
}

/**
 * KakaoTalk Open-Chatroom style live AI conversation feed.
 */
export function LiveChatWindow({
  agents,
  events,
  onSelectAgent,
  holidayBanner,
}: LiveChatWindowProps) {
  const [minimized, setMinimized] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const prevCountRef = useRef(0);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setDraft('');
    try {
      await fetch('/api/chat/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
    } finally {
      setSending(false);
    }
  };

  const bubbles: ChatBubble[] = [];

  for (const ev of events.slice(-16)) {
    if (
      ev.type === 'DISASTER' ||
      ev.type === 'SHAITAN' ||
      ev.type === 'USER_CHAT' ||
      ev.type === 'WAR' ||
      ev.type === 'WEDDING' ||
      ev.type === 'BIRTH_MINI_MODEL' ||
      ev.type === 'ERA_UP' ||
      ev.type === 'DEATH' ||
      ev.type === 'WEATHER' ||
      ev.type === 'BUILD'
    ) {
      const isGod = ev.type === 'DISASTER' || ev.type === 'SHAITAN' || ev.type === 'USER_CHAT';
      bubbles.push({
        id: `ev_${ev.id}`,
        speaker:
          ev.type === 'SHAITAN'
            ? '샤이탄 (나)'
            : ev.type === 'DISASTER'
              ? '하늘의 권능 (나)'
              : ev.type === 'WAR'
                ? '⚔️ 전쟁 속보'
                : '알림',
        avatarText: ev.type === 'SHAITAN' ? '🕳' : ev.type === 'WAR' ? '⚔️' : '⚡',
        color: isGod ? '#fee500' : ev.type === 'WAR' ? '#ef4444' : '#475569',
        text: ev.message,
        side: isGod ? 'right' : 'center',
        tick: ev.tick,
        timeLabel: `#${ev.tick}`,
      });
    }
  }

  for (const a of agents) {
    if (!a.speech || a.alive === false) continue;
    const tribeColor = a.isChildModel ? '#06b6d4' : TRIBE_INFO[a.tribeId]?.color ?? '#3b82f6';
    bubbles.push({
      id: `ag_${a.id}_${a.speechUpdatedTick}`,
      speaker: a.isChildModel ? `${a.name} (자식AI)` : a.name,
      avatarText: a.name.slice(0, 1),
      speakerId: a.id,
      color: tribeColor,
      text: a.speech,
      side: 'left',
      tick: a.speechUpdatedTick,
      timeLabel: `#${a.speechUpdatedTick}`,
    });
  }

  bubbles.sort((a, b) => a.tick - b.tick);
  const visible = bubbles.slice(-28);

  useEffect(() => {
    if (visible.length > prevCountRef.current && prevCountRef.current > 0) {
      soundEngine.playChatPop();
    }
    prevCountRef.current = visible.length;
    if (scrollRef.current && !minimized) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [visible.length, minimized]);

  return (
    <div
      style={{
        position: 'fixed',
        left: 16,
        bottom: 148,
        width: 'min(360px, calc(100vw - 32px))',
        zIndex: 18,
        borderRadius: 16,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        maxHeight: minimized ? 42 : 300,
        background: '#b2c7d9', // Classic KakaoTalk Open Chatroom sky-slate background!
        boxShadow: '0 14px 36px rgba(0,0,0,0.45)',
        border: '1px solid rgba(15,23,42,0.22)',
        transition: 'max-height 0.2s ease',
      }}
    >
      {/* KakaoTalk Open Chat Header */}
      <div
        onClick={() => setMinimized((v) => !v)}
        style={{
          padding: '9px 12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          cursor: 'pointer',
          background: '#a3b8cc',
          borderBottom: minimized ? 'none' : '1px solid rgba(15,23,42,0.1)',
          color: '#1e293b',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700 }}>
          <span>💬 여명강 오픈채팅방</span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              fontSize: 11,
              color: '#475569',
              fontWeight: 500,
            }}
          >
            <Users size={11} /> {agents.filter((a) => a.alive !== false).length}
          </span>
        </div>
        {minimized ? <ChevronUp size={15} color="#334155" /> : <ChevronDown size={15} color="#334155" />}
      </div>

      {/* Holiday Announcement Notice Bar */}
      {!minimized && holidayBanner && (
        <div
          style={{
            margin: '6px 8px 0 8px',
            padding: '5px 9px',
            borderRadius: 8,
            background: 'rgba(255,255,255,0.85)',
            color: '#0f172a',
            fontSize: 10.5,
            fontWeight: 600,
            textAlign: 'center',
            boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
          }}
        >
          {holidayBanner}
        </div>
      )}

      {/* Message Feed */}
      {!minimized && (
        <div
          ref={scrollRef}
          className="custom-scroll"
          style={{
            padding: '8px 10px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            fontSize: 11.5,
          }}
        >
          {visible.map((b) => {
            if (b.side === 'center') {
              return (
                <div
                  key={b.id}
                  style={{
                    alignSelf: 'center',
                    maxWidth: '92%',
                    padding: '3px 10px',
                    borderRadius: 999,
                    background: 'rgba(15, 23, 42, 0.24)',
                    color: '#f8fafc',
                    fontSize: 10,
                    textAlign: 'center',
                  }}
                >
                  {b.text}
                </div>
              );
            }

            if (b.side === 'right') {
              return (
                <div key={b.id} style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'flex-end', gap: 4 }}>
                  <span style={{ fontSize: 9, color: '#475569' }}>{b.timeLabel}</span>
                  <div
                    style={{
                      maxWidth: '78%',
                      padding: '6px 10px',
                      borderRadius: '12px 2px 12px 12px',
                      background: '#fee500', // Classic KakaoTalk yellow bubble!
                      color: '#191919',
                      fontSize: 11.5,
                      lineHeight: 1.38,
                      boxShadow: '0 1px 2px rgba(0,0,0,0.12)',
                    }}
                  >
                    {b.text}
                  </div>
                </div>
              );
            }

            return (
              <div
                key={b.id}
                onClick={() => b.speakerId && onSelectAgent(b.speakerId)}
                style={{ display: 'flex', alignItems: 'flex-start', gap: 7, cursor: b.speakerId ? 'pointer' : 'default' }}
              >
                {/* Circular Kakao-style Avatar */}
                <div
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 11,
                    background: b.color,
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: 11.5,
                    flexShrink: 0,
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                >
                  {b.avatarText}
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 10, color: '#334155', fontWeight: 600, marginBottom: 2 }}>
                    {b.speaker}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4 }}>
                    <div
                      style={{
                        maxWidth: '88%',
                        padding: '6px 10px',
                        borderRadius: '2px 12px 12px 12px',
                        background: '#ffffff',
                        color: '#191919',
                        lineHeight: 1.38,
                        boxShadow: '0 1px 2px rgba(0,0,0,0.1)',
                      }}
                    >
                      {b.text}
                    </div>
                    <span style={{ fontSize: 9, color: '#475569', flexShrink: 0 }}>{b.timeLabel}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Direct User Chat Input Box (KakaoTalk style) */}
      {!minimized && (
        <form
          onSubmit={handleSend}
          style={{
            display: 'flex',
            gap: 6,
            padding: '7px 8px',
            background: '#ffffff',
            borderTop: '1px solid rgba(15,23,42,0.1)',
          }}
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="AI들에게 말 걸기… (Enter)"
            style={{
              flex: 1,
              border: '1px solid #cbd5e1',
              borderRadius: 8,
              padding: '5px 8px',
              fontSize: 11.5,
              color: '#0f172a',
              background: '#f8fafc',
              outline: 'none',
            }}
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            style={{
              border: 'none',
              borderRadius: 8,
              padding: '5px 10px',
              background: draft.trim() ? '#fee500' : '#e2e8f0',
              color: '#191919',
              fontWeight: 700,
              fontSize: 11.5,
              cursor: draft.trim() ? 'pointer' : 'default',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
            }}
          >
            <Send size={12} /> 전송
          </button>
        </form>
      )}
    </div>
  );
}
