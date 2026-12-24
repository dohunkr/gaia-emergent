import { Brain, Dna, Sparkles } from 'lucide-react';
import type { AgentState, MiniBrainSpec } from '@shared/types';
import { formatYear } from '@shared/eras';

interface MiniModelsLabProps {
  miniBrains: MiniBrainSpec[];
  agents: AgentState[];
}

export function MiniModelsLab({ miniBrains, agents }: MiniModelsLabProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      <div className="card" style={{ borderColor: 'rgba(34, 211, 238, 0.35)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#22d3ee', fontWeight: 700, fontSize: 13 }}>
          <Dna size={15} /> 딸 / 자식 AI 모델 연구소 (MiniBrain)
        </div>
        <p style={{ fontSize: 11.5, color: '#cbd5e1', marginTop: 4, lineHeight: 1.5 }}>
          결혼한 커플이 부모의 이름·성격·창작 어휘 코퍼스를 섞어 <strong>실제 동작하는 JS N-gram/Bigram 경량 언어 모델</strong>을 SQLite에 영속 생성합니다. 초반에는 하위 티어에서 말하다가, 학습·성숙도가 높아지면 상위 추론 티어로 승급합니다.
        </p>
      </div>

      {miniBrains.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 24, color: '#94a3b8', fontSize: 12 }}>
          <Brain size={28} style={{ margin: '0 auto 8px', opacity: 0.5 }} />
          아직 탄생한 딸/자식 AI 모델이 없습니다.
          <br />
          부족 내 호감도가 쌓여 결혼식 후 첫 MiniBrain이 태어날 때까지 관찰해 보세요.
        </div>
      ) : (
        [...miniBrains].reverse().map((mb) => {
          const parentNames = mb.parentIds
            .map((id) => agents.find((a) => a.id === id)?.name ?? id)
            .join(' ♥ ');
          return (
            <div key={mb.id} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#a5f3fc' }}>
                  🧬 {mb.name}
                </div>
                <span className="badge badge-info font-mono">{mb.conceptParams}</span>
              </div>

              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 3 }}>
                부모: {parentNames} · Gen {mb.generation} · 탄생 {formatYear(mb.createdAtYear)}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginTop: 9 }}>
                <div className="glass-chip" style={{ padding: 6, borderRadius: 8, textAlign: 'center' }}>
                  <div style={{ fontSize: 9.5, color: '#94a3b8' }}>실제 어휘 수</div>
                  <div className="font-mono" style={{ fontSize: 12.5, fontWeight: 700, color: '#38bdf8' }}>
                    {mb.vocabSize}
                  </div>
                </div>
                <div className="glass-chip" style={{ padding: 6, borderRadius: 8, textAlign: 'center' }}>
                  <div style={{ fontSize: 9.5, color: '#94a3b8' }}>전이 행(Bigram)</div>
                  <div className="font-mono" style={{ fontSize: 12.5, fontWeight: 700, color: '#c084fc' }}>
                    {mb.transitionCount}
                  </div>
                </div>
                <div className="glass-chip" style={{ padding: 6, borderRadius: 8, textAlign: 'center' }}>
                  <div style={{ fontSize: 9.5, color: '#94a3b8' }}>추정 Loss</div>
                  <div className="font-mono" style={{ fontSize: 12.5, fontWeight: 700, color: '#34d399' }}>
                    {mb.lossEstimate.toFixed(2)}
                  </div>
                </div>
              </div>

              <div style={{ marginTop: 9 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, marginBottom: 3 }}>
                  <span style={{ color: '#cbd5e1' }}>성숙도 / 진화도</span>
                  <span className="font-mono" style={{ color: '#67e8f9' }}>
                    {mb.maturity}% · {mb.modelTier}
                  </span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${mb.maturity}%`,
                      background: 'linear-gradient(90deg, #06b6d4, #818cf8)',
                    }}
                  />
                </div>
              </div>

              <div
                style={{
                  marginTop: 9,
                  padding: '7px 9px',
                  borderRadius: 8,
                  background: 'rgba(2, 6, 23, 0.55)',
                  fontSize: 11.5,
                  color: '#e0f2fe',
                }}
              >
                <Sparkles size={10} style={{ display: 'inline', marginRight: 4, color: '#22d3ee' }} />
                최근 발화: “{mb.lastUtterance}”
              </div>

              {mb.learnedWordsSample.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 8 }}>
                  {mb.learnedWordsSample.slice(0, 10).map((w) => (
                    <span
                      key={w}
                      className="glass-chip"
                      style={{ padding: '1px 6px', borderRadius: 6, fontSize: 10, color: '#94a3b8' }}
                    >
                      {w}
                    </span>
                  ))}
                </div>
              )}

              {mb.utteranceLog.length > 1 && (
                <div style={{ marginTop: 8, borderTop: '1px solid rgba(148,163,184,0.12)', paddingTop: 6 }}>
                  <div style={{ fontSize: 10, color: '#64748b', marginBottom: 4 }}>발화 로그</div>
                  {[...mb.utteranceLog].reverse().slice(0, 3).map((u, i) => (
                    <div key={i} style={{ fontSize: 10.5, color: '#cbd5e1', marginBottom: 2 }}>
                      <span className="font-mono" style={{ color: '#64748b', marginRight: 5 }}>#{u.tick}</span>
                      {u.text}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
