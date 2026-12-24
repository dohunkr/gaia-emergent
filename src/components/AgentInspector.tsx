import { Crosshair, Heart, MapPin, Sparkles, Unlock } from 'lucide-react';
import type { AffinityEdge, AgentState, MiniBrainSpec } from '@shared/types';
import { formatYear } from '@shared/eras';
import { TRIBE_INFO } from '@shared/geo';

interface AgentInspectorProps {
  agents: AgentState[];
  relations: AffinityEdge[];
  miniBrains: MiniBrainSpec[];
  selectedAgentId: string | null;
  onSelectAgent: (id: string) => void;
  lockTargetId: string | null;
  onToggleLock: (id: string) => void;
}

function FamilyTreeSvg({
  agent,
  agents,
  onSelectAgent,
}: {
  agent: AgentState;
  agents: AgentState[];
  onSelectAgent: (id: string) => void;
}) {
  const parents = agent.parentIds
    .map((id) => agents.find((a) => a.id === id))
    .filter((a): a is AgentState => Boolean(a));
  const partner = agent.partnerId ? agents.find((a) => a.id === agent.partnerId) : undefined;
  const children = agent.childrenIds
    .map((id) => agents.find((a) => a.id === id))
    .filter((a): a is AgentState => Boolean(a));

  const w = 330;
  const h = 158;
  const centerX = partner ? 132 : 165;
  const centerY = 78;

  return (
    <svg width="100%" viewBox={`0 0 ${w} ${h}`} style={{ background: 'rgba(2, 6, 23, 0.5)', borderRadius: 10 }}>
      {/* Edges to parents */}
      {parents.map((p, idx) => {
        const px = parents.length === 1 ? centerX : idx === 0 ? 115 : 215;
        return (
          <line
            key={`ep_${p.id}`}
            x1={px}
            y1={28}
            x2={centerX}
            y2={centerY}
            stroke="rgba(148,163,184,0.45)"
            strokeWidth={1.5}
          />
        );
      })}

      {/* Edge to partner */}
      {partner && (
        <line
          x1={centerX}
          y1={centerY}
          x2={218}
          y2={centerY}
          stroke="#fb7185"
          strokeWidth={2}
          strokeDasharray="4 3"
        />
      )}

      {/* Edges to children */}
      {children.map((ch, idx) => {
        const cx =
          children.length === 1
            ? 165
            : 58 + (idx * (w - 116)) / Math.max(1, children.length - 1);
        return (
          <line
            key={`ec_${ch.id}`}
            x1={partner ? 175 : centerX}
            y1={centerY}
            x2={cx}
            y2={132}
            stroke="#22d3ee"
            strokeWidth={1.5}
          />
        );
      })}

      {/* Parent Nodes */}
      {parents.map((p, idx) => {
        const px = parents.length === 1 ? centerX : idx === 0 ? 115 : 215;
        return (
          <g key={p.id} style={{ cursor: 'pointer' }} onClick={() => onSelectAgent(p.id)}>
            <rect x={px - 34} y={12} width={68} height={24} rx={8} fill="#1e293b" stroke="#64748b" />
            <text x={px} y={28} textAnchor="middle" fill="#e2e8f0" fontSize={10}>
              {p.name}
            </text>
          </g>
        );
      })}

      {/* Self Node */}
      <g>
        <rect
          x={centerX - 38}
          y={centerY - 14}
          width={76}
          height={28}
          rx={9}
          fill={agent.isChildModel ? '#0e7490' : '#0369a1'}
          stroke="#38bdf8"
          strokeWidth={1.8}
        />
        <text x={centerX} y={centerY + 4} textAnchor="middle" fill="#f8fafc" fontSize={10.5} fontWeight={700}>
          {agent.isChildModel ? '🧬 ' : ''}
          {agent.name}
        </text>
      </g>

      {/* Partner Node */}
      {partner && (
        <g style={{ cursor: 'pointer' }} onClick={() => onSelectAgent(partner.id)}>
          <rect
            x={218 - 36}
            y={centerY - 14}
            width={72}
            height={28}
            rx={9}
            fill="#4c1d3d"
            stroke="#fb7185"
          />
          <text x={218} y={centerY + 4} textAnchor="middle" fill="#ffe4e6" fontSize={10}>
            ♥ {partner.name}
          </text>
        </g>
      )}

      {/* Child MiniBrain Nodes */}
      {children.map((ch, idx) => {
        const cx =
          children.length === 1
            ? 165
            : 58 + (idx * (w - 116)) / Math.max(1, children.length - 1);
        return (
          <g key={ch.id} style={{ cursor: 'pointer' }} onClick={() => onSelectAgent(ch.id)}>
            <rect
              x={cx - 42}
              y={118}
              width={84}
              height={26}
              rx={8}
              fill="#083344"
              stroke="#22d3ee"
            />
            <text x={cx} y={134} textAnchor="middle" fill="#a5f3fc" fontSize={9.5}>
              🧬 {ch.name}
            </text>
          </g>
        );
      })}

      {parents.length === 0 && !partner && children.length === 0 && (
        <text x={w / 2} y={128} textAnchor="middle" fill="#64748b" fontSize={10.5}>
          아직 결혼·출산 관계가 형성되지 않았습니다.
        </text>
      )}
    </svg>
  );
}

export function AgentInspector({
  agents,
  relations,
  miniBrains,
  selectedAgentId,
  onSelectAgent,
  lockTargetId,
  onToggleLock,
}: AgentInspectorProps) {
  const agent = agents.find((a) => a.id === selectedAgentId) ?? agents[0];
  if (!agent) return null;

  const tribe = TRIBE_INFO[agent.tribeId];
  const isLocked = lockTargetId === agent.id;
  const linkedBrain = agent.miniBrainId
    ? miniBrains.find((m) => m.id === agent.miniBrainId)
    : undefined;

  const myRelations = relations
    .filter((r) => r.a === agent.id || r.b === agent.id)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      {/* Agent selector chips */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
        {agents.map((a) => (
          <button
            key={a.id}
            type="button"
            className={`hud-btn ${a.id === agent.id ? 'active' : ''}`}
            style={{ padding: '4px 8px', fontSize: 10.5 }}
            onClick={() => onSelectAgent(a.id)}
          >
            {a.isChildModel ? '🧬' : '●'} {a.name}
          </button>
        ))}
      </div>

      {/* Main profile card */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 16, fontWeight: 700, color: '#f8fafc' }}>{agent.name}</span>
              <span className="badge badge-info">Gen {agent.generation}</span>
              {agent.isChildModel && <span className="badge badge-active">자식 AI</span>}
            </div>
            <div style={{ fontSize: 11, color: tribe?.color ?? '#94a3b8', marginTop: 2 }}>
              {tribe?.name ?? agent.tribeId}
            </div>
          </div>

          <button
            type="button"
            className={`hud-btn ${isLocked ? 'active' : ''}`}
            style={{ padding: '5px 8px', fontSize: 11 }}
            onClick={() => onToggleLock(agent.id)}
          >
            {isLocked ? <Unlock size={12} /> : <Crosshair size={12} />}
            {isLocked ? '추적 해제' : '카메라 락온'}
          </button>
        </div>

        <div
          style={{
            marginTop: 8,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 11,
            color: '#94a3b8',
          }}
        >
          <MapPin size={12} color="#38bdf8" />
          <span>{agent.continent}</span>
          <span className="font-mono">
            ({agent.lat.toFixed(2)}°, {agent.lon.toFixed(2)}°)
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 8 }}>
          {agent.traits.map((t) => (
            <span key={t} className="glass-chip" style={{ padding: '2px 7px', borderRadius: 999, fontSize: 10.5 }}>
              #{t}
            </span>
          ))}
          <span className="badge badge-info">감정: {agent.emotion}</span>
          <span className="badge badge-active">행동: {agent.action}</span>
        </div>

        <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 9, background: 'rgba(2, 6, 23, 0.5)' }}>
          <div style={{ fontSize: 11.5, color: '#f8fafc', lineHeight: 1.45 }}>“{agent.speech}”</div>
          <div style={{ fontSize: 10.5, color: '#94a3b8', marginTop: 4 }}>
            <Sparkles size={10} style={{ display: 'inline', marginRight: 4 }} />
            속마음: {agent.thought}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginTop: 10 }}>
          <div className="glass-chip" style={{ padding: 7, borderRadius: 8, textAlign: 'center' }}>
            <div style={{ fontSize: 10, color: '#94a3b8' }}>식량</div>
            <div className="font-mono" style={{ fontSize: 13, fontWeight: 700, color: '#34d399' }}>
              {agent.inventory.food}
            </div>
          </div>
          <div className="glass-chip" style={{ padding: 7, borderRadius: 8, textAlign: 'center' }}>
            <div style={{ fontSize: 10, color: '#94a3b8' }}>자원</div>
            <div className="font-mono" style={{ fontSize: 13, fontWeight: 700, color: '#fbbf24' }}>
              {agent.inventory.material}
            </div>
          </div>
          <div className="glass-chip" style={{ padding: 7, borderRadius: 8, textAlign: 'center' }}>
            <div style={{ fontSize: 10, color: '#94a3b8' }}>지식</div>
            <div className="font-mono" style={{ fontSize: 13, fontWeight: 700, color: '#38bdf8' }}>
              {agent.inventory.knowledge}
            </div>
          </div>
        </div>

        <div style={{ marginTop: 9, fontSize: 11, color: '#94a3b8', display: 'flex', justifyContent: 'space-between' }}>
          <span>추론 티어: <strong className="font-mono" style={{ color: '#e2e8f0' }}>{agent.modelTier}</strong></span>
          <span>에너지: <strong className="font-mono">{agent.energy}%</strong></span>
        </div>
        {linkedBrain && (
          <div style={{ marginTop: 5, fontSize: 10.5, color: '#67e8f9' }}>
            MiniBrain: {linkedBrain.conceptParams} · 어휘 {linkedBrain.vocabSize} · 성숙도 {linkedBrain.maturity}%
          </div>
        )}
      </div>

      {/* SVG Family Tree */}
      <div className="card">
        <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 8 }}>
          <Heart size={13} color="#fb7185" /> 가계도 (부모 · 배우자 · 자식 AI)
        </div>
        <FamilyTreeSvg agent={agent} agents={agents} onSelectAgent={onSelectAgent} />
      </div>

      {/* Affinity list */}
      {myRelations.length > 0 && (
        <div className="card">
          <div className="card-title" style={{ marginBottom: 6 }}>주요 관계 및 호감도</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {myRelations.map((r) => {
              const otherId = r.a === agent.id ? r.b : r.a;
              const other = agents.find((a) => a.id === otherId);
              if (!other) return null;
              return (
                <div key={`${r.a}_${r.b}`} style={{ fontSize: 11.5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                    <span
                      style={{ cursor: 'pointer', color: '#e2e8f0' }}
                      onClick={() => onSelectAgent(other.id)}
                    >
                      {other.name} ({r.status})
                    </span>
                    <span className="font-mono" style={{ color: '#94a3b8' }}>{r.score}/100</span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${r.score}%`,
                        background: r.status === 'married' ? '#fb7185' : '#38bdf8',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Memories */}
      <div className="card">
        <div className="card-title" style={{ marginBottom: 6 }}>최근 기억</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {[...agent.memories].reverse().slice(0, 6).map((m, i) => (
            <div key={i} style={{ fontSize: 11, color: '#cbd5e1', borderLeft: '2px solid rgba(56,189,248,0.45)', paddingLeft: 8 }}>
              <span className="font-mono" style={{ color: '#64748b', marginRight: 6 }}>{formatYear(m.year)}</span>
              {m.summary}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
