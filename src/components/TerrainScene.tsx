import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  TERRAIN_HALF,
  TERRAIN_SIZE,
  WATER_LEVEL,
  getTerrainHeight,
  isWaterAtLocal,
} from '@shared/terrain';
import { TRIBE_INFO } from '@shared/geo';
import type {
  AgentState,
  BuildingState,
  DisasterEvent,
  DisasterType,
  EraId,
  SettlementState,
  ShaitanState,
  TradeRoute,
} from '@shared/types';

interface TerrainSceneProps {
  era: EraId;
  agents: AgentState[];
  settlements: SettlementState[];
  buildings: BuildingState[];
  tradeRoutes: TradeRoute[];
  disasters: DisasterEvent[];
  shaitan: ShaitanState;
  shaitanMode: boolean;
  armedDisaster: DisasterType | null;
  onCastDisaster: (type: DisasterType, x: number, z: number) => void;
  onShaitanMove: (x: number, z: number, facing: number) => void;
  onSelectAgent: (id: string) => void;
  selectedAgentId: string | null;
  showLabels: boolean;
  dayNightSpeed: number;
  lockTargetId: string | null;
}

function buildRealisticTerrainGeometry(): THREE.BufferGeometry {
  const segs = 128;
  const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const color = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainHeight(x, z);
    pos.setY(i, y);
  }
  geo.computeVertexNormals();
  const normals = geo.attributes.normal as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = pos.getY(i);
    const ny = normals.getY(i); // 1 = flat, 0 = vertical cliff
    const n = Math.sin(x * 0.7 + z * 0.4) * 0.04 + Math.cos(x * 1.1 - z * 0.9) * 0.03;

    if (y < WATER_LEVEL - 0.1) {
      color.set('#3d3528').offsetHSL(0, 0, n * 0.3); // dark wet riverbed
    } else if (y < WATER_LEVEL + 0.25) {
      color.set('#c4ab7d').offsetHSL(0, 0, n * 0.4); // sandy riverbank
    } else if (ny < 0.78 && y > 1.2) {
      color.set('#69665e').offsetHSL(0, 0, n * 0.5); // rocky cliff face
    } else if (y > 6.8) {
      color.set('#e8eef5'); // snow-capped alpine peaks
    } else if (y > 4.2) {
      color.set('#7a776d').lerp(new THREE.Color('#d8e1eb'), (y - 4.2) / 3.0);
    } else if (y > 1.8) {
      color.set('#3e6b36').offsetHSL(0.01, n, n * 0.4); // forest highland grass
    } else {
      color.set('#56853f').offsetHSL(0.02 * Math.sin(z * 0.2), 0.04, n * 0.5); // lush fertile meadow
    }

    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function NatureProps({ settlements }: { settlements: SettlementState[] }) {
  const { treePositions, rockPositions } = useMemo(() => {
    const trees: Array<{ x: number; y: number; z: number; s: number; pine: boolean }> = [];
    const rocks: Array<{ x: number; y: number; z: number; s: number; ry: number }> = [];

    for (let i = 0; i < 420; i++) {
      const rx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
      const rz = ((Math.sin(i * 78.233 + 1.3) * 24634.6345) % 1 + 1) % 1;
      const x = (rx - 0.5) * (TERRAIN_SIZE - 8);
      const z = (rz - 0.5) * (TERRAIN_SIZE - 8);
      if (isWaterAtLocal(x, z)) continue;
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.32 || y > 5.2) continue;

      // Clear space right inside settlement plazas
      const tooClose = settlements.some((s) => Math.hypot(s.localX - x, s.localZ - z) < 3.6);
      if (tooClose) continue;

      trees.push({
        x,
        y,
        z,
        s: 0.72 + (i % 5) * 0.14,
        pine: y > 1.8 || i % 3 === 0,
      });
    }

    for (let i = 0; i < 110; i++) {
      const rx = ((Math.sin(i * 33.17 + 4.1) * 18932.11) % 1 + 1) % 1;
      const rz = ((Math.sin(i * 61.91 + 2.7) * 32917.47) % 1 + 1) % 1;
      const x = (rx - 0.5) * (TERRAIN_SIZE - 6);
      const z = (rz - 0.5) * (TERRAIN_SIZE - 6);
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL - 0.1 || y > 6.5) continue;
      rocks.push({ x, y, z, s: 0.3 + (i % 4) * 0.16, ry: i * 1.1 });
    }

    return { treePositions: trees, rockPositions: rocks };
  }, [settlements]);

  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const crownRef = useRef<THREE.InstancedMesh>(null);
  const rockRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    if (trunkRef.current && crownRef.current) {
      treePositions.forEach((t, i) => {
        dummy.position.set(t.x, t.y + 0.35 * t.s, t.z);
        dummy.scale.set(t.s, t.s, t.s);
        dummy.rotation.set(0, i * 0.7, 0);
        dummy.updateMatrix();
        trunkRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(t.x, t.y + (t.pine ? 1.15 : 0.92) * t.s, t.z);
        dummy.scale.set(t.s * (t.pine ? 0.9 : 1.12), t.s * (t.pine ? 1.25 : 0.88), t.s * (t.pine ? 0.9 : 1.12));
        dummy.updateMatrix();
        crownRef.current!.setMatrixAt(i, dummy.matrix);
      });
      trunkRef.current.instanceMatrix.needsUpdate = true;
      crownRef.current.instanceMatrix.needsUpdate = true;
    }

    if (rockRef.current) {
      rockPositions.forEach((r, i) => {
        dummy.position.set(r.x, r.y + r.s * 0.25, r.z);
        dummy.scale.set(r.s * 1.2, r.s * 0.7, r.s);
        dummy.rotation.set(i * 0.3, r.ry, 0);
        dummy.updateMatrix();
        rockRef.current!.setMatrixAt(i, dummy.matrix);
      });
      rockRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [treePositions, rockPositions]);

  return (
    <group>
      <instancedMesh ref={trunkRef} args={[undefined, undefined, treePositions.length]} castShadow>
        <cylinderGeometry args={[0.07, 0.12, 0.75, 6]} />
        <meshStandardMaterial color="#5b3e28" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={crownRef} args={[undefined, undefined, treePositions.length]} castShadow receiveShadow>
        <coneGeometry args={[0.52, 1.35, 7]} />
        <meshStandardMaterial color="#2a5a2b" roughness={0.88} />
      </instancedMesh>
      <instancedMesh ref={rockRef} args={[undefined, undefined, rockPositions.length]} castShadow receiveShadow>
        <dodecahedronGeometry args={[0.5, 0]} />
        <meshStandardMaterial color="#78716c" roughness={0.94} />
      </instancedMesh>
    </group>
  );
}

function TerrainBuilding({ b, showLabel }: { b: BuildingState; showLabel: boolean }) {
  const y = getTerrainHeight(b.localX, b.localZ);
  const progressRatio = Math.max(0.18, Math.min(1, b.progress / 100));
  const isBuilding = b.status === 'PLANNED' || b.status === 'CONSTRUCTING';
  const isDestroyed = b.status === 'DESTROYED';
  const bodyRef = useRef<THREE.Group>(null);
  const flameRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (bodyRef.current) {
      const targetScaleY = isDestroyed ? 0.25 : b.status === 'COMPLETE' ? 1 : progressRatio;
      bodyRef.current.scale.y = THREE.MathUtils.lerp(bodyRef.current.scale.y, targetScaleY, 0.08);
    }
    if (flameRef.current) {
      flameRef.current.scale.y = 0.85 + Math.sin(t * 10 + b.localX) * 0.25;
    }
  });

  if (isDestroyed) {
    return (
      <group position={[b.localX, y, b.localZ]}>
        <mesh position={[0, 0.14, 0]} castShadow receiveShadow>
          <dodecahedronGeometry args={[0.55, 0]} />
          <meshStandardMaterial color="#292524" roughness={0.98} />
        </mesh>
        <mesh position={[0.3, 0.08, -0.2]} rotation={[0.4, 0.2, 0.5]}>
          <boxGeometry args={[0.5, 0.12, 0.2]} />
          <meshStandardMaterial color="#44403c" roughness={0.95} />
        </mesh>
      </group>
    );
  }

  return (
    <group position={[b.localX, y, b.localZ]}>
      {/* Ground foundation pad */}
      <mesh position={[0, 0.04, 0]} receiveShadow>
        <cylinderGeometry args={[0.92, 1.02, 0.08, 12]} />
        <meshStandardMaterial color={isBuilding ? '#8b7355' : '#78716c'} roughness={0.95} />
      </mesh>

      {/* Scaffolding & progress beacon while PLANNED / CONSTRUCTING */}
      {isBuilding && (
        <group>
          <mesh position={[0, 0.72, 0]}>
            <boxGeometry args={[1.38, 1.38, 1.38]} />
            <meshBasicMaterial color="#f59e0b" wireframe transparent opacity={0.62} />
          </mesh>
          <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[1.05, 1.24, 24]} />
            <meshBasicMaterial color="#fbbf24" side={THREE.DoubleSide} transparent opacity={0.8} />
          </mesh>
          {showLabel && (
            <Html position={[0, 1.85, 0]} center distanceFactor={22} zIndexRange={[8, 0]}>
              <div
                style={{
                  padding: '2px 6px',
                  borderRadius: 6,
                  background: 'rgba(15,23,42,0.85)',
                  border: '1px solid rgba(251,191,36,0.6)',
                  fontSize: 9.5,
                  color: '#fde68a',
                  whiteSpace: 'nowrap',
                }}
              >
                🏗 {b.name} {b.progress}%
              </div>
            </Html>
          )}
        </group>
      )}

      {/* Animated rising building body */}
      <group ref={bodyRef} scale={[1, progressRatio, 1]}>
        {b.type === 'campfire' && (
          <>
            <mesh position={[0, 0.14, 0]}>
              <torusGeometry args={[0.38, 0.09, 6, 10]} />
              <meshStandardMaterial color="#57534e" roughness={0.95} />
            </mesh>
            <mesh ref={flameRef} position={[0, 0.42, 0]}>
              <coneGeometry args={[0.24, 0.68, 7]} />
              <meshStandardMaterial color="#fb923c" emissive="#f97316" emissiveIntensity={2.8} />
            </mesh>
            <pointLight color="#fb923c" intensity={2.8} distance={7} position={[0, 0.9, 0]} />
          </>
        )}

        {b.type === 'hut' && (
          <>
            <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.58, 0.66, 0.85, 10]} />
              <meshStandardMaterial color="#b48a5a" roughness={0.9} />
            </mesh>
            <mesh position={[0, 1.12, 0]} castShadow>
              <coneGeometry args={[0.84, 0.78, 10]} />
              <meshStandardMaterial color="#854d0e" roughness={0.92} />
            </mesh>
            {b.status === 'COMPLETE' && (
              <mesh position={[0, 0.35, 0.62]}>
                <boxGeometry args={[0.22, 0.34, 0.06]} />
                <meshStandardMaterial color="#fde68a" emissive="#f59e0b" emissiveIntensity={1.6} />
              </mesh>
            )}
          </>
        )}

        {b.type === 'farm' && (
          <mesh position={[0, 0.12, 0]} receiveShadow>
            <boxGeometry args={[1.6, 0.16, 1.3]} />
            <meshStandardMaterial color="#65a30d" roughness={0.95} />
          </mesh>
        )}

        {(b.type === 'granary' || b.type === 'house') && (
          <>
            <mesh position={[0, 0.65, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.15, 1.25, 0.95]} />
              <meshStandardMaterial color={b.type === 'granary' ? '#d6c19e' : '#e2e8f0'} roughness={0.8} />
            </mesh>
            <mesh position={[0, 1.52, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
              <coneGeometry args={[0.98, 0.72, 4]} />
              <meshStandardMaterial color={b.type === 'granary' ? '#a16207' : '#334155'} roughness={0.75} />
            </mesh>
            {b.status === 'COMPLETE' && (
              <mesh position={[0, 0.62, 0.49]}>
                <boxGeometry args={[0.28, 0.28, 0.04]} />
                <meshBasicMaterial color="#fde047" />
              </mesh>
            )}
          </>
        )}

        {b.type === 'wall' && (
          <mesh position={[0, 0.85, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.7, 1.65, 0.52]} />
            <meshStandardMaterial color="#78716c" roughness={0.88} />
          </mesh>
        )}

        {b.type === 'temple' && (
          <>
            <mesh position={[0, 0.65, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.45, 1.25, 1.45]} />
              <meshStandardMaterial color="#cbd5e1" roughness={0.7} />
            </mesh>
            <mesh position={[0, 1.85, 0]} castShadow>
              <coneGeometry args={[1.15, 1.35, 4]} />
              <meshStandardMaterial color="#eab308" emissive="#ca8a04" emissiveIntensity={0.35} roughness={0.45} />
            </mesh>
          </>
        )}

        {b.type === 'factory' && (
          <>
            <mesh position={[0, 0.9, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.6, 1.75, 1.2]} />
              <meshStandardMaterial color="#475569" roughness={0.72} metalness={0.3} />
            </mesh>
            <mesh position={[0.45, 2.25, -0.25]} castShadow>
              <cylinderGeometry args={[0.16, 0.24, 1.5, 8]} />
              <meshStandardMaterial color="#334155" roughness={0.75} />
            </mesh>
            {b.status === 'COMPLETE' && (
              <mesh position={[0, 0.6, 0.62]}>
                <boxGeometry args={[0.9, 0.22, 0.04]} />
                <meshBasicMaterial color="#fbbf24" />
              </mesh>
            )}
          </>
        )}

        {b.type === 'skyscraper' && (
          <>
            <mesh position={[0, 2.8, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.05, 5.5, 1.05]} />
              <meshStandardMaterial
                color="#0f172a"
                emissive={b.status === 'COMPLETE' ? '#0ea5e9' : '#1e293b'}
                emissiveIntensity={b.status === 'COMPLETE' ? 0.95 : 0.1}
                roughness={0.22}
                metalness={0.75}
              />
            </mesh>
            {b.status === 'COMPLETE' && (
              <mesh position={[0, 5.65, 0]}>
                <sphereGeometry args={[0.14, 10, 10]} />
                <meshBasicMaterial color="#22d3ee" />
              </mesh>
            )}
          </>
        )}

        {b.type === 'datacenter' && (
          <>
            <mesh position={[0, 0.45, 0]} castShadow>
              <cylinderGeometry args={[0.95, 1.05, 0.9, 16]} />
              <meshStandardMaterial color="#1e293b" metalness={0.7} roughness={0.3} />
            </mesh>
            <mesh position={[0, 0.92, 0]}>
              <sphereGeometry args={[0.88, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshStandardMaterial
                color="#06b6d4"
                emissive="#0891b2"
                emissiveIntensity={b.status === 'COMPLETE' ? 1.5 : 0.3}
                transparent
                opacity={0.75}
              />
            </mesh>
          </>
        )}
      </group>
    </group>
  );
}

function TerrainRoads({ routes }: { routes: TradeRoute[] }) {
  return (
    <group>
      {routes.map((r) => {
        const pts: THREE.Vector3[] = [];
        const steps = 24;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const x = THREE.MathUtils.lerp(r.fromX, r.toX, t);
          const z = THREE.MathUtils.lerp(r.fromZ, r.toZ, t);
          const y = Math.max(WATER_LEVEL + 0.16, getTerrainHeight(x, z) + 0.08);
          pts.push(new THREE.Vector3(x, y, z));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.TubeGeometry(curve, 28, r.kind === 'data' ? 0.09 : 0.14, 6, false);
        const color = r.kind === 'data' ? '#22d3ee' : r.kind === 'sea' ? '#94a3b8' : '#b89f78';
        return (
          <mesh key={r.id} geometry={geo} receiveShadow>
            <meshStandardMaterial
              color={color}
              emissive={r.kind === 'data' ? '#06b6d4' : '#000000'}
              emissiveIntensity={r.kind === 'data' ? 1.3 : 0}
              roughness={0.92}
            />
          </mesh>
        );
      })}
    </group>
  );
}

function TerrainAgent({
  agent,
  selected,
  showLabel,
  onSelect,
}: {
  agent: AgentState;
  selected: boolean;
  showLabel: boolean;
  onSelect: () => void;
}) {
  const y = getTerrainHeight(agent.localX, agent.localZ);
  const color = agent.isChildModel ? '#22d3ee' : TRIBE_INFO[agent.tribeId]?.color ?? '#f97316';
  const ref = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    if (ref.current) {
      ref.current.position.y = y + Math.abs(Math.sin(clock.getElapsedTime() * 3 + agent.localX)) * 0.05;
    }
  });

  return (
    <group
      ref={ref}
      position={[agent.localX, y, agent.localZ]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {selected && (
        <mesh position={[0, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.38, 0.56, 20]} />
          <meshBasicMaterial color="#38bdf8" side={THREE.DoubleSide} />
        </mesh>
      )}
      <mesh position={[0, 0.36, 0]} castShadow>
        <capsuleGeometry args={[0.16, 0.34, 4, 8]} />
        <meshStandardMaterial
          color={color}
          emissive={agent.isChildModel || selected ? color : '#000000'}
          emissiveIntensity={agent.isChildModel ? 0.7 : 0.35}
          roughness={0.55}
        />
      </mesh>
      <mesh position={[0, 0.78, 0]} castShadow>
        <sphereGeometry args={[0.16, 10, 10]} />
        <meshStandardMaterial color={agent.isChildModel ? '#e0f2fe' : '#fde68a'} />
      </mesh>
      {(showLabel && (selected || agent.isChildModel || agent.id.endsWith('1'))) && (
        <Html position={[0, 1.35, 0]} center distanceFactor={20} zIndexRange={[10, 0]}>
          <div
            className={`speech-pill ${selected ? 'selected' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelect();
            }}
          >
            <span style={{ color, fontWeight: 700, marginRight: 4 }}>
              {agent.isChildModel ? '🧬' : '●'} {agent.name}
            </span>
            <span>{agent.speech.slice(0, 18)}{agent.speech.length > 18 ? '…' : ''}</span>
          </div>
        </Html>
      )}
    </group>
  );
}

function ShaitanAvatar({
  shaitan,
  active,
  onMove,
}: {
  shaitan: ShaitanState;
  active: boolean;
  onMove: (x: number, z: number, facing: number) => void;
}) {
  const { camera } = useThree();
  const posRef = useRef(new THREE.Vector3(shaitan.x, getTerrainHeight(shaitan.x, shaitan.z), shaitan.z));
  const facingRef = useRef(shaitan.facing);
  const groupRef = useRef<THREE.Group>(null);
  const keys = useRef<Set<string>>(new Set());
  const syncCooldown = useRef(0);

  useEffect(() => {
    posRef.current.set(shaitan.x, getTerrainHeight(shaitan.x, shaitan.z), shaitan.z);
    facingRef.current = shaitan.facing;
  }, [shaitan.x, shaitan.z, shaitan.facing]);

  useEffect(() => {
    if (!active) return;
    const onDown = (e: KeyboardEvent) => keys.current.add(e.key.toLowerCase());
    const onUp = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      keys.current.clear();
    };
  }, [active]);

  useFrame((_, rawDelta) => {
    if (!active || !groupRef.current) return;
    const dt = Math.min(rawDelta, 0.05);
    let dx = 0;
    let dz = 0;
    if (keys.current.has('w') || keys.current.has('arrowup')) dz -= 1;
    if (keys.current.has('s') || keys.current.has('arrowdown')) dz += 1;
    if (keys.current.has('a') || keys.current.has('arrowleft')) dx -= 1;
    if (keys.current.has('d') || keys.current.has('arrowright')) dx += 1;

    if (dx !== 0 || dz !== 0) {
      const len = Math.hypot(dx, dz);
      dx /= len;
      dz /= len;
      const speed = 7.8;
      const maxC = TERRAIN_HALF - 3.5;
      posRef.current.x = Math.max(-maxC, Math.min(maxC, posRef.current.x + dx * speed * dt));
      posRef.current.z = Math.max(-maxC, Math.min(maxC, posRef.current.z + dz * speed * dt));
      facingRef.current = Math.atan2(dx, dz);

      syncCooldown.current += dt;
      if (syncCooldown.current >= 0.35) {
        syncCooldown.current = 0;
        onMove(posRef.current.x, posRef.current.z, facingRef.current);
      }
    }

    const groundY = Math.max(WATER_LEVEL + 0.05, getTerrainHeight(posRef.current.x, posRef.current.z));
    posRef.current.y = groundY;
    groupRef.current.position.copy(posRef.current);
    groupRef.current.rotation.y = facingRef.current;

    // Smooth third-person chase camera behind Shaitan
    const camOffset = new THREE.Vector3(0, 5.2, 8.5);
    const targetCam = posRef.current.clone().add(camOffset);
    camera.position.lerp(targetCam, 0.08);
    camera.lookAt(posRef.current.x, posRef.current.y + 1.0, posRef.current.z);
  });

  if (!active) return null;

  return (
    <group ref={groupRef} position={[shaitan.x, getTerrainHeight(shaitan.x, shaitan.z), shaitan.z]}>
      {/* Dark mystical aura ring */}
      <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.48, 0.72, 24]} />
        <meshBasicMaterial color="#e11d48" side={THREE.DoubleSide} transparent opacity={0.85} />
      </mesh>
      {/* Flowing dark coat */}
      <mesh position={[0, 0.55, 0]} castShadow>
        <coneGeometry args={[0.32, 1.15, 10]} />
        <meshStandardMaterial color="#0b0914" emissive="#4c0519" emissiveIntensity={0.6} roughness={0.4} />
      </mesh>
      {/* Disguised human head */}
      <mesh position={[0, 1.25, 0]} castShadow>
        <sphereGeometry args={[0.2, 12, 12]} />
        <meshStandardMaterial color="#f5d0c5" roughness={0.5} />
      </mesh>
      {/* Dark crown/glow */}
      <pointLight color="#fb7185" intensity={3.2} distance={6.5} position={[0, 1.4, 0]} />
      <Html position={[0, 1.95, 0]} center distanceFactor={18}>
        <div
          style={{
            padding: '2px 8px',
            borderRadius: 999,
            background: 'rgba(24, 6, 16, 0.9)',
            border: '1px solid #fb7185',
            color: '#ffe4e6',
            fontSize: 10.5,
            fontWeight: 700,
            whiteSpace: 'nowrap',
            boxShadow: '0 0 14px rgba(244,63,94,0.55)',
          }}
        >
          🕳 샤이탄 (위장 강림)
        </div>
      </Html>
    </group>
  );
}

function DisasterVfx({ disaster }: { disaster: DisasterEvent }) {
  const age = Math.max(0, Date.now() - disaster.createdAt);
  const t = Math.min(1, age / disaster.durationMs);
  const y = getTerrainHeight(disaster.x, disaster.z);
  const ref = useRef<THREE.Group>(null);

  useFrame((_, rawDelta) => {
    if (ref.current && disaster.type === 'tornado') {
      ref.current.rotation.y += rawDelta * 8;
    }
  });

  if (age > disaster.durationMs + 500) return null;

  return (
    <group ref={ref} position={[disaster.x, y, disaster.z]}>
      {disaster.type === 'lightning' && (
        <>
          <mesh position={[0, 7, 0]}>
            <cylinderGeometry args={[0.12, 0.28, 14, 6]} />
            <meshBasicMaterial color="#e0f2fe" transparent opacity={Math.max(0, 1 - t)} />
          </mesh>
          <pointLight color="#bae6fd" intensity={(1 - t) * 18} distance={14} position={[0, 2, 0]} />
        </>
      )}

      {disaster.type === 'meteor' && (
        <>
          <mesh position={[0, (1 - Math.min(1, t * 2)) * 12 + 0.5, 0]}>
            <sphereGeometry args={[1.15, 16, 16]} />
            <meshStandardMaterial color="#fb923c" emissive="#ef4444" emissiveIntensity={3.5} />
          </mesh>
          <mesh position={[0, 0.12, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[t * disaster.radius * 0.7, t * disaster.radius, 32]} />
            <meshBasicMaterial color="#f97316" side={THREE.DoubleSide} transparent opacity={Math.max(0, 1 - t)} />
          </mesh>
        </>
      )}

      {disaster.type === 'earthquake' && (
        <mesh position={[0, 0.15, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[t * disaster.radius * 0.55, t * disaster.radius, 36]} />
          <meshBasicMaterial color="#a8a29e" side={THREE.DoubleSide} transparent opacity={Math.max(0, 0.9 - t)} />
        </mesh>
      )}

      {disaster.type === 'tornado' && (
        <mesh position={[0, 3.8, 0]}>
          <coneGeometry args={[2.1, 7.6, 16, 1, true]} />
          <meshBasicMaterial color="#cbd5e1" wireframe transparent opacity={Math.max(0, 0.65 - t * 0.4)} />
        </mesh>
      )}

      {disaster.type === 'flood' && (
        <mesh position={[0, 0.6, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[Math.max(0.5, t * disaster.radius), 32]} />
          <meshStandardMaterial
            color="#0284c7"
            transparent
            opacity={Math.max(0, 0.58 - t * 0.4)}
            roughness={0.15}
          />
        </mesh>
      )}
    </group>
  );
}

export function TerrainScene({
  agents,
  settlements,
  buildings,
  tradeRoutes,
  disasters,
  shaitan,
  shaitanMode,
  armedDisaster,
  onCastDisaster,
  onShaitanMove,
  onSelectAgent,
  selectedAgentId,
  showLabels,
  dayNightSpeed,
  lockTargetId,
}: TerrainSceneProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const waterRef = useRef<THREE.Mesh>(null);
  const sunAngleRef = useRef(0.55);

  const terrainGeo = useMemo(() => buildRealisticTerrainGeometry(), []);

  useEffect(() => {
    return () => terrainGeo.dispose();
  }, [terrainGeo]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (sunRef.current && dayNightSpeed > 0) {
      sunAngleRef.current += dt * 0.06 * dayNightSpeed;
      const elevation = Math.max(8, Math.sin(sunAngleRef.current) * 26 + 18);
      sunRef.current.position.set(
        Math.cos(sunAngleRef.current) * 34,
        elevation,
        Math.sin(sunAngleRef.current) * 22
      );
    }
    if (waterRef.current) {
      waterRef.current.position.y = WATER_LEVEL + Math.sin(clock.getElapsedTime() * 1.4) * 0.03;
    }
  });

  const handleTerrainClick = (e: ThreeEvent<MouseEvent>) => {
    if (!armedDisaster || shaitanMode) return;
    e.stopPropagation();
    onCastDisaster(armedDisaster, e.point.x, e.point.z);
  };

  const lockTarget = lockTargetId ? agents.find((a) => a.id === lockTargetId) : null;

  return (
    <>
      <color attach="background" args={['#1d3557']} />
      <fog attach="fog" args={['#2b4a6f', 36, 92]} />

      <ambientLight intensity={0.48} color="#dbeafe" />
      <hemisphereLight args={['#bae6fd', '#3b522a', 0.55]} />
      <directionalLight
        ref={sunRef}
        position={[24, 28, 18]}
        intensity={2.45}
        color="#fff3d6"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-30}
        shadow-camera-right={30}
        shadow-camera-top={30}
        shadow-camera-bottom={-30}
        shadow-bias={-0.0005}
      />

      {/* Realistic sculpted valley terrain */}
      <mesh
        geometry={terrainGeo}
        receiveShadow
        castShadow
        onClick={handleTerrainClick}
      >
        <meshStandardMaterial vertexColors roughness={0.91} metalness={0.04} />
      </mesh>

      {/* Reflective animated river water plane */}
      <mesh
        ref={waterRef}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, WATER_LEVEL, 0]}
        receiveShadow
        onClick={handleTerrainClick}
      >
        <planeGeometry args={[TERRAIN_SIZE, TERRAIN_SIZE]} />
        <meshStandardMaterial
          color="#136a94"
          roughness={0.18}
          metalness={0.35}
          transparent
          opacity={0.86}
        />
      </mesh>

      {/* Procedural instanced forests & boulders */}
      <NatureProps settlements={settlements} />

      {/* Ground-hugging roads between settlements */}
      <TerrainRoads routes={tradeRoutes} />

      {/* Individual buildings with PLANNED -> CONSTRUCTING -> COMPLETE animations */}
      {buildings.map((b) => (
        <TerrainBuilding key={b.id} b={b} showLabel={showLabels} />
      ))}

      {/* AI-named settlement signposts with tier upgrades */}
      {showLabels &&
        settlements.map((s) => {
          const sy = getTerrainHeight(s.localX, s.localZ) + 2.6;
          return (
            <Html key={s.id} position={[s.localX, sy, s.localZ]} center distanceFactor={28} zIndexRange={[12, 0]}>
              <div
                style={{
                  padding: '3px 9px',
                  borderRadius: 999,
                  background: 'rgba(8, 12, 24, 0.84)',
                  border: '1px solid rgba(56, 189, 248, 0.45)',
                  backdropFilter: 'blur(8px)',
                  whiteSpace: 'nowrap',
                  textAlign: 'center',
                  boxShadow: '0 6px 18px rgba(0,0,0,0.45)',
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: '#f8fafc' }}>{s.name}</div>
                <div style={{ fontSize: 9, color: '#7dd3fc' }}>
                  {s.tier} · 건물 {s.buildingCount} · 인구 {s.population}
                </div>
              </div>
            </Html>
          );
        })}

      {/* Autonomous AI agents walking on the realistic terrain */}
      {agents.map((a) => (
        <TerrainAgent
          key={a.id}
          agent={a}
          selected={a.id === selectedAgentId}
          showLabel={showLabels}
          onSelect={() => onSelectAgent(a.id)}
        />
      ))}

      {/* Disguised Shaitan avatar (WASD + Abilities) */}
      <ShaitanAvatar shaitan={shaitan} active={shaitanMode} onMove={onShaitanMove} />

      {/* Active WorldBox natural disaster VFX */}
      {disasters.map((d) => (
        <DisasterVfx key={d.id} disaster={d} />
      ))}

      {!shaitanMode && (
        <OrbitControls
          ref={controlsRef}
          target={
            lockTarget
              ? [lockTarget.localX, getTerrainHeight(lockTarget.localX, lockTarget.localZ), lockTarget.localZ]
              : [0, 0.5, 1]
          }
          enableDamping
          dampingFactor={0.07}
          maxPolarAngle={Math.PI / 2 - 0.12}
          minDistance={6}
          maxDistance={52}
        />
      )}
    </>
  );
}
