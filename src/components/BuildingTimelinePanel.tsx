import { Hammer, Sparkles, Flame } from 'lucide-react';
import type { BuildingState, BuildingTimelineEntry, SettlementState } from '@shared/types';
import { formatYear } from '@shared/eras';
import { BUILDING_TYPE_META } from '@shared/terrain';

interface BuildingTimelinePanelProps {
  settlements: SettlementState[];
  buildings: BuildingState[];
  logs: BuildingTimelineEntry[];
}

export function BuildingTimelinePanel({
  settlements,
  buildings,
  logs,
}: BuildingTimelinePanelProps) {
  const orderedLogs = [...logs].reverse();
  const completeCount = buildings.filter((b) => b.status === 'COMPLETE').length;
  const constructingCount = buildings.filter(
    (b) => b.status === 'PLANNED' || b.status === 'CONSTRUCTING'
  ).length;
  const destroyedCount = buildings.filter((b) => b.status === 'DESTROYED').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      {/* Summary counts */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
        <div className="glass-chip" style={{ padding: 8, borderRadius: 9, textAlign: 'center' }}>
          <div style={{ fontSize: 10, color: '#94a3b8' }}>완공 건물</div>
          <div className="font-mono" style={{ fontSize: 15, fontWeight: 700, color: '#34d399' }}>
            {completeCount}
          </div>
        </div>
        <div className="glass-chip" style={{ padding: 8, borderRadius: 9, textAlign: 'center' }}>
          <div style={{ fontSize: 10, color: '#94a3b8' }}>공사/비계 중</div>
          <div className="font-mono" style={{ fontSize: 15, fontWeight: 700, color: '#fbbf24' }}>
            {constructingCount}
          </div>
        </div>
        <div className="glass-chip" style={{ padding: 8, borderRadius: 9, textAlign: 'center' }}>
          <div style={{ fontSize: 10, color: '#94a3b8' }}>파괴됨</div>
          <div className="font-mono" style={{ fontSize: 15, fontWeight: 700, color: '#fb7185' }}>
            {destroyedCount}
          </div>
        </div>
      </div>

      {/* Settlement tiers */}
      <div className="card">
        <div className="card-title" style={{ marginBottom: 7 }}>도시 / 정착지 성장 현황</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {settlements.map((s) => (
            <div
              key={s.id}
              className="glass-chip"
              style={{
                padding: '6px 9px',
                borderRadius: 8,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: 11.5,
              }}
            >
              <div>
                <strong style={{ color: '#f8fafc' }}>{s.name}</strong>
                <div style={{ fontSize: 10, color: '#94a3b8' }}>
                  건물 {s.buildingCount}채 · 인구 {s.population}명
                </div>
              </div>
              <span className="badge badge-info">{s.tier}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Real-time construction timeline */}
      <div className="card">
        <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 8 }}>
          <Hammer size={13} color="#fbbf24" /> 건축 타임라인 (실시간 로그)
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {orderedLogs.length === 0 ? (
            <div style={{ fontSize: 11.5, color: '#94a3b8' }}>아직 건축 기록이 없습니다.</div>
          ) : (
            orderedLogs.slice(0, 28).map((entry) => {
              const bMeta = BUILDING_TYPE_META[entry.buildingType];
              const badgeCls =
                entry.action === 'COMPLETE' || entry.action === 'REVEALED'
                  ? 'badge-active'
                  : entry.action === 'DESTROYED'
                    ? 'badge-exhausted'
                    : 'badge-cooldown';

              return (
                <div
                  key={entry.id}
                  style={{
                    paddingLeft: 9,
                    borderLeft: `2px solid ${
                      entry.action === 'DESTROYED'
                        ? '#fb7185'
                        : entry.action === 'COMPLETE'
                          ? '#34d399'
                          : '#fbbf24'
                    }`,
                    fontSize: 11.5,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span className={`badge ${badgeCls}`}>
                      {entry.action === 'DESTROYED' && <Flame size={9} />}
                      {entry.action === 'REVEALED' && <Sparkles size={9} />}
                      {entry.action}
                    </span>
                    <span className="font-mono" style={{ fontSize: 9.5, color: '#64748b' }}>
                      {formatYear(entry.year)} · #{entry.tick}
                    </span>
                  </div>
                  <div style={{ color: '#f8fafc', fontWeight: 600, marginTop: 3 }}>
                    [{entry.settlementName}] {entry.buildingName} ({bMeta?.labelKo ?? entry.buildingType})
                  </div>
                  <div style={{ color: '#cbd5e1', fontSize: 10.5, marginTop: 2 }}>{entry.reason}</div>
                  <div style={{ color: '#94a3b8', fontSize: 10, marginTop: 2 }}>
                    참여: {entry.builders.join(', ') || '자연재해'} · 진행도 {entry.progress}%
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
