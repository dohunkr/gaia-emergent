import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { latLonToVector3, TRIBE_INFO } from '@shared/geo';
import type { AgentState, EraId, SettlementState, TradeRoute } from '@shared/types';
import { EARTH_RADIUS } from './EarthScene';

interface WorldEntitiesProps {
  era: EraId;
  agents: AgentState[];
  settlements: SettlementState[];
  tradeRoutes: TradeRoute[];
  selectedAgentId: string | null;
  onSelectAgent: (id: string) => void;
  showLabels: boolean;
  showArcs: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);

function surfaceTransform(lat: number, lon: number, altitudeOffset = 0) {
  const [x, y, z] = latLonToVector3(lat, lon, EARTH_RADIUS + altitudeOffset);
  const pos = new THREE.Vector3(x, y, z);
  const normal = pos.clone().normalize();
  const quat = new THREE.Quaternion().setFromUnitVectors(UP, normal);
  return { pos, quat };
}

function CampfireNode({ lat, lon }: { lat: number; lon: number }) {
  const flameRef = useRef<THREE.Mesh>(null);
  const lightRef = useRef<THREE.PointLight>(null);
  const { pos, quat } = useMemo(() => surfaceTransform(lat, lon, 0.008), [lat, lon]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (flameRef.current) {
      const flicker = 0.85 + Math.sin(t * 9 + lat) * 0.2 + Math.cos(t * 14 + lon) * 0.1;
      flameRef.current.scale.set(1, flicker, 1);
    }
    if (lightRef.current) {
      lightRef.current.intensity = 0.55 + Math.sin(t * 11 + lon) * 0.18;
    }
  });

  return (
    <group position={pos} quaternion={quat}>
      {/* Stone ring */}
      <mesh position={[0, 0.004, 0]}>
        <torusGeometry args={[0.022, 0.006, 6, 8]} />
        <meshStandardMaterial color="#64748b" roughness={0.95} />
      </mesh>
      {/* Flame cone */}
      <mesh ref={flameRef} position={[0, 0.025, 0]}>
        <coneGeometry args={[0.015, 0.048, 7]} />
        <meshStandardMaterial
          color="#fb923c"
          emissive="#f97316"
          emissiveIntensity={2.4}
          roughness={0.3}
        />
      </mesh>
      {/* Subtle cave/shelter pin */}
      <mesh position={[0.036, 0.016, 0.012]} rotation={[0, 0.6, 0]}>
        <coneGeometry args={[0.02, 0.032, 6]} />
        <meshStandardMaterial color="#78716c" roughness={0.9} />
      </mesh>
      <pointLight ref={lightRef} color="#fb923c" intensity={0.6} distance={0.45} position={[0, 0.05, 0]} />
    </group>
  );
}

function AgentAvatar({
  agent,
  selected,
  onSelect,
  showLabel,
}: {
  agent: AgentState;
  selected: boolean;
  onSelect: () => void;
  showLabel: boolean;
}) {
  const bodyRef = useRef<THREE.Group>(null);
  const { pos, quat } = useMemo(() => surfaceTransform(agent.lat, agent.lon, 0.006), [agent.lat, agent.lon]);
  const tribeColor = TRIBE_INFO[agent.tribeId]?.color ?? '#38bdf8';
  const avatarColor = agent.isChildModel ? '#22d3ee' : tribeColor;
  const scale = agent.isChildModel ? 0.78 : 1.0;

  useFrame(({ clock }) => {
    if (bodyRef.current) {
      const bob = Math.sin(clock.getElapsedTime() * 3.2 + agent.lon) * 0.003;
      bodyRef.current.position.y = bob;
    }
  });

  return (
    <group position={pos} quaternion={quat}>
      <group
        ref={bodyRef}
        scale={[scale, scale, scale]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        {/* Selection halo */}
        {selected && (
          <mesh position={[0, 0.008, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.028, 0.042, 24]} />
            <meshBasicMaterial color="#38bdf8" side={THREE.DoubleSide} transparent opacity={0.95} />
          </mesh>
        )}
        {/* Body capsule */}
        <mesh position={[0, 0.028, 0]}>
          <capsuleGeometry args={[0.011, 0.024, 4, 8]} />
          <meshStandardMaterial
            color={avatarColor}
            emissive={selected || agent.isChildModel ? avatarColor : '#000000'}
            emissiveIntensity={selected ? 1.4 : agent.isChildModel ? 0.9 : 0.2}
            roughness={0.45}
          />
        </mesh>
        {/* Head */}
        <mesh position={[0, 0.056, 0]}>
          <sphereGeometry args={[0.01, 10, 10]} />
          <meshStandardMaterial
            color={agent.isChildModel ? '#e0f2fe' : '#fde68a'}
            emissive={agent.isChildModel ? '#38bdf8' : '#000000'}
            emissiveIntensity={agent.isChildModel ? 0.8 : 0}
          />
        </mesh>

        {/* Floating compact observer label / speech pill */}
        {(showLabel && selected) || (showLabel && !agent.isChildModel && agent.id.endsWith('1')) || (showLabel && agent.isChildModel) ? (
          <Html position={[0, 0.1, 0]} center distanceFactor={6.5} zIndexRange={[10, 0]}>
            <div
              className={`speech-pill ${selected ? 'selected' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                onSelect();
              }}
              title={agent.speech}
            >
              <span style={{ color: avatarColor, fontWeight: 700, marginRight: 4 }}>
                {agent.isChildModel ? '🧬' : '●'} {agent.name}
              </span>
              <span style={{ color: '#cbd5e1' }}>
                {agent.speech.slice(0, 18)}
                {agent.speech.length > 18 ? '…' : ''}
              </span>
            </div>
          </Html>
        ) : null}
      </group>
    </group>
  );
}

function SettlementNode({ settlement, era }: { settlement: SettlementState; era: EraId }) {
  const { pos, quat } = useMemo(
    () => surfaceTransform(settlement.lat, settlement.lon, 0.004),
    [settlement.lat, settlement.lon]
  );

  // Era 1: Neolithic huts & farmland
  if (era === 1) {
    return (
      <group position={pos} quaternion={quat}>
        <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.062, 16]} />
          <meshStandardMaterial color="#4d7c0f" roughness={0.95} />
        </mesh>
        {[-0.025, 0.022, 0].map((ox, i) => (
          <group key={i} position={[ox, 0.004, i === 2 ? -0.026 : 0.015]}>
            <mesh position={[0, 0.01, 0]}>
              <cylinderGeometry args={[0.012, 0.014, 0.02, 8]} />
              <meshStandardMaterial color="#a16207" roughness={0.9} />
            </mesh>
            <mesh position={[0, 0.026, 0]}>
              <coneGeometry args={[0.016, 0.018, 8]} />
              <meshStandardMaterial color="#d97706" roughness={0.9} />
            </mesh>
          </group>
        ))}
      </group>
    );
  }

  // Era 2: Bronze/Iron stone walls & temple
  if (era === 2) {
    return (
      <group position={pos} quaternion={quat}>
        <mesh position={[0, 0.009, 0]}>
          <boxGeometry args={[0.078, 0.018, 0.078]} />
          <meshStandardMaterial color="#78716c" roughness={0.85} />
        </mesh>
        <mesh position={[0, 0.032, 0]}>
          <coneGeometry args={[0.032, 0.044, 4]} />
          <meshStandardMaterial color="#eab308" emissive="#ca8a04" emissiveIntensity={0.25} roughness={0.55} />
        </mesh>
      </group>
    );
  }

  // Era 3: Classical / Medieval citadel cluster
  if (era === 3) {
    return (
      <group position={pos} quaternion={quat}>
        <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.042, 0.058, 12]} />
          <meshStandardMaterial color="#cbd5e1" side={THREE.DoubleSide} />
        </mesh>
        {[
          [0, 0, 0.06],
          [-0.028, 0.018, 0.038],
          [0.028, -0.018, 0.042],
        ].map(([x, z, h], i) => (
          <group key={i} position={[x, 0, z]}>
            <mesh position={[0, h / 2, 0]}>
              <boxGeometry args={[0.02, h, 0.02]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.65} />
            </mesh>
            <mesh position={[0, h + 0.012, 0]}>
              <coneGeometry args={[0.016, 0.024, 4]} />
              <meshStandardMaterial color="#0284c7" roughness={0.5} />
            </mesh>
          </group>
        ))}
      </group>
    );
  }

  // Era 4: Industrial factories & smokestacks
  if (era === 4) {
    return (
      <group position={pos} quaternion={quat}>
        <mesh position={[0, 0.018, 0]}>
          <boxGeometry args={[0.075, 0.036, 0.055]} />
          <meshStandardMaterial color="#475569" roughness={0.7} metalness={0.3} />
        </mesh>
        <mesh position={[-0.022, 0.055, -0.01]}>
          <cylinderGeometry args={[0.007, 0.01, 0.06, 8]} />
          <meshStandardMaterial color="#334155" roughness={0.7} />
        </mesh>
        <mesh position={[0.022, 0.062, 0.01]}>
          <cylinderGeometry args={[0.007, 0.01, 0.072, 8]} />
          <meshStandardMaterial color="#334155" roughness={0.7} />
        </mesh>
        {/* Warm furnace glow */}
        <mesh position={[0, 0.012, 0.03]}>
          <boxGeometry args={[0.04, 0.01, 0.004]} />
          <meshBasicMaterial color="#fbbf24" />
        </mesh>
      </group>
    );
  }

  // Era 5: Modern / AI neon skyline + data-center dome
  return (
    <group position={pos} quaternion={quat}>
      {[
        [0, 0, 0.14, 0.018],
        [-0.028, 0.016, 0.09, 0.015],
        [0.028, -0.014, 0.11, 0.016],
        [0.016, 0.028, 0.072, 0.014],
        [-0.018, -0.028, 0.065, 0.013],
      ].map(([x, z, h, w], i) => (
        <mesh key={i} position={[x, h / 2, z]}>
          <boxGeometry args={[w, h, w]} />
          <meshStandardMaterial
            color="#0f172a"
            emissive={i % 2 === 0 ? '#22d3ee' : '#818cf8'}
            emissiveIntensity={1.65}
            roughness={0.25}
            metalness={0.7}
          />
        </mesh>
      ))}
      {/* Data-center dome */}
      <mesh position={[0, 0.006, 0]}>
        <sphereGeometry args={[0.032, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial
          color="#06b6d4"
          emissive="#0891b2"
          emissiveIntensity={1.2}
          transparent
          opacity={0.65}
        />
      </mesh>
    </group>
  );
}

function GreatCircleArc({ route }: { route: TradeRoute }) {
  const geometry = useMemo(() => {
    const start = new THREE.Vector3(...latLonToVector3(route.fromLat, route.fromLon, EARTH_RADIUS + 0.02));
    const end = new THREE.Vector3(...latLonToVector3(route.toLat, route.toLon, EARTH_RADIUS + 0.02));
    const dist = start.distanceTo(end);
    const mid = start
      .clone()
      .add(end)
      .multiplyScalar(0.5)
      .normalize()
      .multiplyScalar(EARTH_RADIUS + 0.12 + Math.min(0.65, dist * 0.24));

    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const points = curve.getPoints(36);
    return new THREE.BufferGeometry().setFromPoints(points);
  }, [route.fromLat, route.fromLon, route.toLat, route.toLon]);

  const color =
    route.kind === 'data' ? '#22d3ee' : route.kind === 'sea' ? '#38bdf8' : '#fbbf24';

  return (
    <line>
      <primitive object={geometry} attach="geometry" />
      <lineBasicMaterial color={color} transparent opacity={route.kind === 'data' ? 0.72 : 0.48} />
    </line>
  );
}

function OrbitalSatellites() {
  const ringRef = useRef<THREE.Group>(null);
  useFrame((_, rawDelta) => {
    if (ringRef.current) {
      ringRef.current.rotation.y += Math.min(rawDelta, 0.05) * 0.28;
    }
  });

  return (
    <group ref={ringRef} rotation={[0.35, 0, 0.18]}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[EARTH_RADIUS + 0.62, 0.006, 8, 96]} />
        <meshBasicMaterial color="#22d3ee" transparent opacity={0.35} />
      </mesh>
      {[0, 1.57, 3.14, 4.71].map((angle, i) => (
        <mesh
          key={i}
          position={[
            Math.cos(angle) * (EARTH_RADIUS + 0.62),
            0,
            Math.sin(angle) * (EARTH_RADIUS + 0.62),
          ]}
        >
          <octahedronGeometry args={[0.032, 0]} />
          <meshStandardMaterial color="#e0f2fe" emissive="#22d3ee" emissiveIntensity={2.2} />
        </mesh>
      ))}
    </group>
  );
}

export function WorldEntities({
  era,
  agents,
  settlements,
  tradeRoutes,
  selectedAgentId,
  onSelectAgent,
  showLabels,
  showArcs,
}: WorldEntitiesProps) {
  // Unique tribe campfires for Era 0 (strictly on land)
  const campfires = useMemo(() => {
    if (era > 0) return [];
    const seen = new Set<string>();
    const list: Array<{ key: string; lat: number; lon: number }> = [];
    for (const a of agents) {
      if (seen.has(a.tribeId)) continue;
      seen.add(a.tribeId);
      list.push({ key: a.tribeId, lat: a.lat + 0.18, lon: a.lon + 0.18 });
    }
    return list;
  }, [era, agents]);

  return (
    <group>
      {/* Era 0 Paleolithic Campfires */}
      {campfires.map((cf) => (
        <CampfireNode key={cf.key} lat={cf.lat} lon={cf.lon} />
      ))}

      {/* Era 1+ Settlements / Cities / Skyscrapers */}
      {settlements.map((st) => (
        <SettlementNode key={st.id} settlement={st} era={era} />
      ))}

      {/* Era 2+ Trade routes / AI network arcs */}
      {showArcs &&
        tradeRoutes.map((route) => <GreatCircleArc key={route.id} route={route} />)}

      {/* Era 5 Orbital Satellite Ring */}
      {era >= 5 && <OrbitalSatellites />}

      {/* All autonomous agents & born MiniBrain child models */}
      {agents.map((agent) => (
        <AgentAvatar
          key={agent.id}
          agent={agent}
          selected={agent.id === selectedAgentId}
          onSelect={() => onSelectAgent(agent.id)}
          showLabel={showLabels}
        />
      ))}
    </group>
  );
}
