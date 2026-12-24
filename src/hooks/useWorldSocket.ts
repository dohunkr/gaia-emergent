import { useEffect, useRef, useState } from 'react';
import type { WorldDeltaMessage, WorldSnapshot } from '@shared/types';

export interface WorldSocketState {
  world: WorldSnapshot | null;
  connected: boolean;
  loading: boolean;
  error: string | null;
}

export function useWorldSocket(): WorldSocketState {
  const [world, setWorld] = useState<WorldSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;

    const fetchInitialSnapshot = async () => {
      try {
        const res = await fetch('/api/world/snapshot');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as WorldSnapshot;
        if (!unmountedRef.current) {
          setWorld(data);
          setLoading(false);
          setError(null);
        }
      } catch (err) {
        if (!unmountedRef.current) {
          setError(err instanceof Error ? err.message : '스냅샷 로드 실패');
          setLoading(false);
        }
      }
    };

    const connectWs = () => {
      if (unmountedRef.current) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;

      try {
        const ws = new WebSocket(url);
        wsRef.current = ws;

        ws.onopen = () => {
          if (unmountedRef.current) return;
          setConnected(true);
          setError(null);
        };

        ws.onmessage = (ev) => {
          if (unmountedRef.current) return;
          try {
            const msg = JSON.parse(ev.data as string) as WorldDeltaMessage;
            if (msg.type === 'snapshot' && msg.payload) {
              setWorld(msg.payload as WorldSnapshot);
              setLoading(false);
            }
          } catch {
            // Ignore non-JSON frame
          }
        };

        ws.onclose = () => {
          if (unmountedRef.current) return;
          setConnected(false);
          reconnectTimer.current = window.setTimeout(connectWs, 3000);
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        setConnected(false);
        reconnectTimer.current = window.setTimeout(connectWs, 4000);
      }
    };

    fetchInitialSnapshot();
    connectWs();

    // Light safety polling in case WebSocket stays closed on restrictive proxies
    const pollInterval = window.setInterval(() => {
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        fetchInitialSnapshot();
      }
    }, 12_000);

    return () => {
      unmountedRef.current = true;
      window.clearInterval(pollInterval);
      if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  return { world, connected, loading, error };
}
