import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, RefreshCw, ShieldAlert } from 'lucide-react';
import type { RotatorSnapshot, SystemMetrics } from '@shared/types';

interface ApiStatusPanelProps {
  rotator: RotatorSnapshot;
  metrics: SystemMetrics;
}

function formatRemaining(targetMs: number, nowMs: number): string {
  const diff = Math.max(0, targetMs - nowMs);
  if (diff <= 0) return '';
  const totalSec = Math.ceil(diff / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function ApiStatusPanel({ rotator, metrics }: ApiStatusPanelProps) {
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      {/* Overall Rotator Status Banner */}
      <div
        className="card"
        style={{
          borderColor: rotator.fallbackActive
            ? 'rgba(245, 158, 11, 0.5)'
            : 'rgba(16, 185, 129, 0.45)',
          background: rotator.fallbackActive
            ? 'rgba(120, 53, 15, 0.25)'
            : 'rgba(6, 78, 59, 0.25)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 700 }}>
          {rotator.fallbackActive ? (
            <AlertTriangle size={15} color="#fbbf24" />
          ) : (
            <CheckCircle2 size={15} color="#34d399" />
          )}
          <span>{rotator.statusLabel}</span>
        </div>
        <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 4 }}>
          API 키 설정 여부: <strong>{rotator.hasApiKey ? '설정됨 (서버 Secret 보안 유지)' : '미설정 (로컬 비상 브레인 자동 가동)'}</strong>
        </div>
      </div>

      {/* Model Chain List */}
      <div className="card">
        <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 8 }}>
          <RefreshCw size={13} color="#38bdf8" /> 무료 티어 모델 순환 체인
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          {rotator.models.map((m) => {
            const isActive = rotator.activeModel === m.model && !rotator.fallbackActive;
            const cooldownRem =
              m.dailyExhaustedUntil > nowMs
                ? `자정 복귀 ${formatRemaining(m.dailyExhaustedUntil, nowMs)}`
                : m.cooldownUntil > nowMs
                  ? `쿨다운 ${formatRemaining(m.cooldownUntil, nowMs)}`
                  : '';

            const badgeClass =
              m.status === 'ACTIVE'
                ? 'badge-active'
                : m.status === 'COOLDOWN'
                  ? 'badge-cooldown'
                  : 'badge-exhausted';

            return (
              <div
                key={m.model}
                className="glass-chip"
                style={{
                  padding: '8px 10px',
                  borderRadius: 9,
                  borderColor: isActive ? 'rgba(56, 189, 248, 0.65)' : undefined,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <span className="font-mono" style={{ fontSize: 11, fontWeight: isActive ? 700 : 500, color: '#f8fafc' }}>
                    {isActive ? '▶ ' : ''}
                    {m.model}
                  </span>
                  <span className={`badge ${badgeClass}`}>{m.status}</span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    marginTop: 4,
                    fontSize: 10,
                    color: '#94a3b8',
                  }}
                >
                  <span className="font-mono">
                    호출 {m.totalCalls} · 성공 {m.totalSuccesses} · 실패 {m.totalFailures}
                  </span>
                  {cooldownRem && <span style={{ color: '#fcd34d' }}>{cooldownRem}</span>}
                </div>
                {m.lastError && (
                  <div style={{ fontSize: 9.5, color: '#fda4af', marginTop: 3, wordBreak: 'break-word' }}>
                    {m.lastError}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Rotation History */}
      {rotator.recentRotations.length > 0 && (
        <div className="card">
          <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
            <ShieldAlert size={13} color="#fbbf24" /> 최근 429 / 폴백 전환 기록
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {[...rotator.recentRotations].reverse().slice(0, 6).map((r, i) => (
              <div key={i} className="font-mono" style={{ fontSize: 10, color: '#cbd5e1' }}>
                {r.fromModel} → {r.toModel} ({r.reason})
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cloudflare DO SQLite Write-Saving Counters */}
      <div className="card">
        <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 8 }}>
          <Database size={13} color="#c084fc" /> Workers SQLite 무료 한도 보호
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
          <div className="glass-chip" style={{ padding: 8, borderRadius: 8 }}>
            <div style={{ fontSize: 10, color: '#94a3b8' }}>총 배치 저장 횟수</div>
            <div className="font-mono" style={{ fontSize: 14, fontWeight: 700, color: '#c084fc' }}>
              {metrics.sqliteBatchedSaves}
            </div>
          </div>
          <div className="glass-chip" style={{ padding: 8, borderRadius: 8 }}>
            <div style={{ fontSize: 10, color: '#94a3b8' }}>누적 SQLite Rows Written</div>
            <div className="font-mono" style={{ fontSize: 14, fontWeight: 700, color: '#38bdf8' }}>
              {metrics.sqliteWritesCount}
            </div>
          </div>
          <div className="glass-chip" style={{ padding: 8, borderRadius: 8 }}>
            <div style={{ fontSize: 10, color: '#94a3b8' }}>불필요 쓰기 생략</div>
            <div className="font-mono" style={{ fontSize: 14, fontWeight: 700, color: '#34d399' }}>
              {metrics.sqliteSkippedWrites}
            </div>
          </div>
          <div className="glass-chip" style={{ padding: 8, borderRadius: 8 }}>
            <div style={{ fontSize: 10, color: '#94a3b8' }}>접속 관찰자 (WS)</div>
            <div className="font-mono" style={{ fontSize: 14, fontWeight: 700, color: '#fbbf24' }}>
              {metrics.connectedObservers}
            </div>
          </div>
        </div>
        <div style={{ fontSize: 10, color: '#64748b', marginTop: 8 }}>
          틱 간격: {(metrics.tickIntervalMs / 1000).toFixed(0)}초 · 다음 알람:{' '}
          {metrics.nextAlarmAt ? `${formatRemaining(metrics.nextAlarmAt, nowMs) || '곧 실행'}` : '대기'}
        </div>
      </div>
    </div>
  );
}
