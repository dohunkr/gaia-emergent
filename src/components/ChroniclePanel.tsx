import { BookOpen, Sparkles } from 'lucide-react';
import type { ChronicleEntry, EraId } from '@shared/types';
import { formatYear, getEraDef } from '@shared/eras';

interface ChroniclePanelProps {
  chronicles: ChronicleEntry[];
  currentEra: EraId;
}

export function ChroniclePanel({ chronicles, currentEra }: ChroniclePanelProps) {
  const ordered = [...chronicles].reverse();
  const eraDef = getEraDef(currentEra);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="card" style={{ borderColor: 'rgba(56, 189, 248, 0.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <span className="badge badge-info">
            <BookOpen size={10} /> 현재 시대 안내
          </span>
          <span style={{ fontSize: 11, color: '#94a3b8' }}>{eraDef.yearRangeLabel}</span>
        </div>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: eraDef.accentColor }}>
          {eraDef.shortLabel} ({eraDef.nameKo})
        </div>
        <div style={{ fontSize: 11.5, color: '#cbd5e1', marginTop: 4, lineHeight: 1.5 }}>
          기록 매체: {eraDef.boardMedium}
          <br />
          시각 요소: {eraDef.visualDescription}
        </div>
      </div>

      {ordered.map((entry, idx) => (
        <article
          key={entry.id}
          className="card"
          style={idx === 0 ? { background: 'rgba(14, 24, 46, 0.72)' } : undefined}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 6 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span className="badge badge-info">{entry.eraName}</span>
              <span
                className={`badge ${entry.source === 'gemini' ? 'badge-active' : 'badge-cooldown'}`}
              >
                {entry.source === 'gemini' ? 'Gemini 작성' : '로컬 요약'}
              </span>
            </div>
            <span className="font-mono" style={{ fontSize: 10.5, color: '#64748b' }}>
              {formatYear(entry.year)} · #{entry.tick}
            </span>
          </div>

          <h3 className="card-title" style={{ fontSize: 13.5, lineHeight: 1.4 }}>
            {entry.headline}
          </h3>

          <p style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.62, whiteSpace: 'pre-line', marginTop: 6 }}>
            {entry.narrative}
          </p>

          {entry.highlights.length > 0 && (
            <ul style={{ marginTop: 8, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {entry.highlights.map((h, i) => (
                <li key={i} style={{ fontSize: 11.5, color: '#94a3b8' }}>
                  {h}
                </li>
              ))}
            </ul>
          )}

          <div
            style={{
              marginTop: 8,
              paddingTop: 7,
              borderTop: '1px solid rgba(148,163,184,0.12)',
              fontSize: 11,
              color: '#7dd3fc',
              display: 'flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <Sparkles size={11} /> 분위기: {entry.civilizationMood}
          </div>
        </article>
      ))}
    </div>
  );
}
