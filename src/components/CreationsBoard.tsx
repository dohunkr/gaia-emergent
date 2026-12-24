import { useState } from 'react';
import { Feather, Heart, Lightbulb, Music, Scale, ScrollText, Cpu } from 'lucide-react';
import type { CreationKind, CreationRecord } from '@shared/types';
import { formatYear } from '@shared/eras';

interface CreationsBoardProps {
  creations: CreationRecord[];
}

const KIND_META: Record<CreationKind, { label: string; color: string; icon: React.ReactNode }> = {
  poem: { label: '시', color: '#f472b6', icon: <Feather size={11} /> },
  song: { label: '노래', color: '#38bdf8', icon: <Music size={11} /> },
  invention: { label: '발명', color: '#fbbf24', icon: <Lightbulb size={11} /> },
  board: { label: '게시판', color: '#94a3b8', icon: <ScrollText size={11} /> },
  law: { label: '법전', color: '#a78bfa', icon: <Scale size={11} /> },
  wedding: { label: '결혼 청첩장', color: '#fb7185', icon: <Heart size={11} /> },
  model: { label: 'AI 모델', color: '#22d3ee', icon: <Cpu size={11} /> },
};

export function CreationsBoard({ creations }: CreationsBoardProps) {
  const [filter, setFilter] = useState<'all' | CreationKind>('all');

  const items = [...creations]
    .reverse()
    .filter((c) => (filter === 'all' ? true : c.kind === filter));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
        {(['all', 'poem', 'song', 'invention', 'board', 'wedding', 'model', 'law'] as const).map((k) => (
          <button
            key={k}
            type="button"
            className={`hud-btn ${filter === k ? 'active' : ''}`}
            style={{ padding: '4px 8px', fontSize: 10.5 }}
            onClick={() => setFilter(k)}
          >
            {k === 'all' ? `전체 (${creations.length})` : KIND_META[k].label}
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="card" style={{ color: '#94a3b8', fontSize: 12, textAlign: 'center', padding: 24 }}>
          아직 기록된 창작물이 없습니다. 에이전트들이 모닥불 곁에서 이야기를 시작하면 이곳에 쌓입니다.
        </div>
      ) : (
        items.map((item) => {
          const meta = KIND_META[item.kind] ?? KIND_META.board;
          return (
            <div
              key={item.id}
              className="card"
              style={
                item.kind === 'wedding'
                  ? {
                      borderColor: 'rgba(251, 113, 133, 0.5)',
                      background: 'rgba(76, 17, 36, 0.35)',
                    }
                  : item.kind === 'model'
                    ? {
                        borderColor: 'rgba(34, 211, 238, 0.4)',
                        background: 'rgba(8, 47, 73, 0.32)',
                      }
                    : undefined
              }
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                <span
                  className="badge"
                  style={{
                    color: meta.color,
                    border: `1px solid ${meta.color}66`,
                    background: `${meta.color}1a`,
                  }}
                >
                  {meta.icon} {meta.label}
                </span>
                <span className="font-mono" style={{ fontSize: 10, color: '#64748b' }}>
                  {formatYear(item.year)} · #{item.tick}
                </span>
              </div>

              <div className="card-title">{item.title}</div>
              <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.55, whiteSpace: 'pre-line', marginTop: 4 }}>
                {item.content}
              </div>

              {item.observerInvite && (
                <div
                  style={{
                    marginTop: 8,
                    padding: '8px 10px',
                    borderRadius: 9,
                    background: 'rgba(251, 113, 133, 0.14)',
                    border: '1px dashed rgba(251, 113, 133, 0.55)',
                    fontSize: 11.5,
                    color: '#ffe4e6',
                    lineHeight: 1.45,
                  }}
                >
                  💌 <strong>관찰자 초대장:</strong> {item.observerInvite}
                </div>
              )}

              <div
                style={{
                  marginTop: 8,
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 10.5,
                  color: '#94a3b8',
                }}
              >
                <span>작성: {item.authorName}</span>
                <span className="font-mono">{item.source}</span>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
