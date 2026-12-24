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
  WeatherType,
} from '@shared/types';

interface TerrainSceneProps {
  era: EraId;
  weather: WeatherType;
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

function createSkyTexture(weather: WeatherType): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  if (weather === 'storm') {
    grad.addColorStop(0.0, '#1e293b');
    grad.addColorStop(0.55, '#334155');
    grad.addColorStop(1.0, '#475569');
  } else if (weather === 'rain' || weather === 'cloudy') {
    grad.addColorStop(0.0, '#334e6f');
    grad.addColorStop(0.55, '#6483a3');
    grad.addColorStop(1.0, '#9fb6cb');
  } else if (weather === 'snow') {
    grad.addColorStop(0.0, '#6282a8');
    grad.addColorStop(0.55, '#b6cde0');
    grad.addColorStop(1.0, '#e6eff7');
  } else {
    grad.addColorStop(0.0, '#1e4b8a');
    grad.addColorStop(0.35, '#5a9be0');
    grad.addColorStop(0.65, '#a8d4f2');
    grad.addColorStop(1.0, '#dbe9f4');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 8, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWindowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 64, 128);
  for (let y = 6; y < 122; y += 10) {
    for (let x = 6; x < 58; x += 12) {
      const lit = (x * 7 + y * 13) % 5 !== 0;
      ctx.fillStyle = lit ? ((x + y) % 2 === 0 ? '#7dd3fc' : '#fde68a') : '#1e293b';
      ctx.fillRect(x, y, 7, 6);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildRealisticTerrainGeometry(): THREE.BufferGeometry {
  // 72x72 gives lush detail at 3x higher FPS than 128x128
  const segs = 72;
  const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const color = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, getTerrainHeight(x, z));
  }
  geo.computeVertexNormals();
  const normals = geo.attributes.normal as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = pos.getY(i);
    const ny = normals.getY(i);
    const n = Math.sin(x * 0.65 + z * 0.35) * 0.04 + Math.cos(x * 1.15 - z * 0.85) * 0.025;

    if (y < WATER_LEVEL - 0.12) {
      color.set('#354038').offsetHSL(0, 0, n * 0.25);
    } else if (y < WATER_LEVEL + 0.28) {
      color.set('#d2bc8e').offsetHSL(0, 0, n * 0.35);
    } else if (ny < 0.76 && y > 1.1) {
      color.set('#7a766d').offsetHSL(0, 0, n * 0.5);
    } else if (y > 6.5) {
      color.set('#f1f5f9');
    } else if (y > 4.0) {
      color.set('#847f75').lerp(new THREE.Color('#e2e8f0'), (y - 4.0) / 2.6);
    } else if (y > 1.75) {
      color.set('#44753a').offsetHSL(0.012, n, n * 0.38);
    } else {
      color.set('#649844').offsetHSL(0.025 * Math.sin(z * 0.18), 0.05, n * 0.45);
    }

    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Lightweight GPU Points weather particles (Rain / Storm / Snow) */
function WeatherParticles({ weather }: { weather: WeatherType }) {
  const ref = useRef<THREE.Points>(null);
  const active = weather === 'rain' || weather === 'storm' || weather === 'snow';
  const count = weather === 'storm' ? 900 : weather === 'rain' ? 600 : 480;

  const positions = useMemo(() => {
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 56;
      arr[i * 3 + 1] = Math.random() * 20;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 56;
    }
    return arr;
  }, [count]);

  useFrame((_, rawDelta) => {
    if (!active || !ref.current) return;
    const dt = Math.min(rawDelta, 0.05);
    const attr = ref.current.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const fallSpeed = weather === 'snow' ? 2.6 : weather === 'storm' ? 22 : 16;
    const driftX = weather === 'storm' ? -4.5 : weather === 'snow' ? 0.9 : 0;

    for (let i = 0; i < count; i++) {
      arr[i * 3 + 1] -= fallSpeed * dt;
      arr[i * 3] += driftX * dt;
      if (arr[i * 3 + 1] < 0) {
        arr[i * 3 + 1] = 20;
        arr[i * 3] = (Math.random() - 0.5) * 56;
      }
    }
    attr.needsUpdate = true;
  });

  if (!active) return null;
  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        color={weather === 'snow' ? '#f8fafc' : '#93c5fd'}
        size={weather === 'snow' ? 0.24 : 0.14}
        transparent
        opacity={weather === 'snow' ? 0.85 : 0.58}
        depthWrite={false}
      />
    </points>
  );
}

function NatureProps({ settlements }: { settlements: SettlementState[] }) {
  const { pines, oaks, rocks } = useMemo(() => {
    const pinesList: Array<{ x: number; y: number; z: number; s: number }> = [];
    const oaksList: Array<{ x: number; y: number; z: number; s: number }> = [];
    const rocksList: Array<{ x: number; y: number; z: number; s: number; ry: number }> = [];

    for (let i = 0; i < 210; i++) {
      const rx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
      const rz = ((Math.sin(i * 78.233 + 1.3) * 24634.6345) % 1 + 1) % 1;
      const x = (rx - 0.5) * (TERRAIN_SIZE - 9);
      const z = (rz - 0.5) * (TERRAIN_SIZE - 9);
      if (isWaterAtLocal(x, z)) continue;
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.34 || y > 5.0) continue;
      if (settlements.some((s) => Math.hypot(s.localX - x, s.localZ - z) < 4.0)) continue;

      const s = 0.78 + (i % 5) * 0.14;
      if (y > 1.8 || i % 2 === 0) pinesList.push({ x, y, z, s });
      else oaksList.push({ x, y, z, s });
    }

    for (let i = 0; i < 58; i++) {
      const rx = ((Math.sin(i * 33.17 + 4.1) * 18932.11) % 1 + 1) % 1;
      const rz = ((Math.sin(i * 61.91 + 2.7) * 32917.47) % 1 + 1) % 1;
      const x = (rx - 0.5) * (TERRAIN_SIZE - 8);
      const z = (rz - 0.5) * (TERRAIN_SIZE - 8);
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL - 0.08 || y > 6.5) continue;
      rocksList.push({ x, y, z, s: 0.28 + (i % 4) * 0.15, ry: i * 1.1 });
    }

    return { pines: pinesList, oaks: oaksList, rocks: rocksList };
  }, [settlements]);

  const pTrunk = useRef<THREE.InstancedMesh>(null);
  const pLow = useRef<THREE.InstancedMesh>(null);
  const pTop = useRef<THREE.InstancedMesh>(null);
  const oTrunk = useRef<THREE.InstancedMesh>(null);
  const oCrown = useRef<THREE.InstancedMesh>(null);
  const rockRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const d = new THREE.Object3D();
    pines.forEach((t, i) => {
      d.position.set(t.x, t.y + 0.36 * t.s, t.z);
      d.scale.set(t.s, t.s, t.s);
      d.rotation.set(0, i, 0);
      d.updateMatrix();
      pTrunk.current?.setMatrixAt(i, d.matrix);

      d.position.set(t.x, t.y + 0.92 * t.s, t.z);
      d.updateMatrix();
      pLow.current?.setMatrixAt(i, d.matrix);

      d.position.set(t.x, t.y + 1.48 * t.s, t.z);
      d.scale.set(t.s * 0.72, t.s * 0.85, t.s * 0.72);
      d.updateMatrix();
      pTop.current?.setMatrixAt(i, d.matrix);
    });
    if (pTrunk.current) pTrunk.current.instanceMatrix.needsUpdate = true;
    if (pLow.current) pLow.current.instanceMatrix.needsUpdate = true;
    if (pTop.current) pTop.current.instanceMatrix.needsUpdate = true;

    oaks.forEach((t, i) => {
      d.position.set(t.x, t.y + 0.42 * t.s, t.z);
      d.scale.set(t.s, t.s, t.s);
      d.rotation.set(0, i * 0.6, 0);
      d.updateMatrix();
      oTrunk.current?.setMatrixAt(i, d.matrix);

      d.position.set(t.x, t.y + 1.05 * t.s, t.z);
      d.scale.set(t.s * 1.1, t.s * 0.85, t.s * 1.05);
      d.updateMatrix();
      oCrown.current?.setMatrixAt(i, d.matrix);
    });
    if (oTrunk.current) oTrunk.current.instanceMatrix.needsUpdate = true;
    if (oCrown.current) oCrown.current.instanceMatrix.needsUpdate = true;

    rocks.forEach((r, i) => {
      d.position.set(r.x, r.y + r.s * 0.22, r.z);
      d.scale.set(r.s * 1.25, r.s * 0.65, r.s);
      d.rotation.set(i * 0.2, r.ry, 0);
      d.updateMatrix();
      rockRef.current?.setMatrixAt(i, d.matrix);
    });
    if (rockRef.current) rockRef.current.instanceMatrix.needsUpdate = true;
  }, [pines, oaks, rocks]);

  return (
    <group>
      <instancedMesh ref={pTrunk} args={[undefined, undefined, Math.max(1, pines.length)]}>
        <cylinderGeometry args={[0.07, 0.13, 0.8, 5]} />
        <meshStandardMaterial color="#5c3a21" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={pLow} args={[undefined, undefined, Math.max(1, pines.length)]} castShadow>
        <coneGeometry args={[0.58, 1.05, 6]} />
        <meshStandardMaterial color="#23532d" roughness={0.86} />
      </instancedMesh>
      <instancedMesh ref={pTop} args={[undefined, undefined, Math.max(1, pines.length)]}>
        <coneGeometry args={[0.48, 0.95, 6]} />
        <meshStandardMaterial color="#2f6b38" roughness={0.84} />
      </instancedMesh>
      <instancedMesh ref={oTrunk} args={[undefined, undefined, Math.max(1, oaks.length)]}>
        <cylinderGeometry args={[0.08, 0.14, 0.9, 5]} />
        <meshStandardMaterial color="#6b4423" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={oCrown} args={[undefined, undefined, Math.max(1, oaks.length)]} castShadow>
        <dodecahedronGeometry args={[0.58, 0]} />
        <meshStandardMaterial color="#4c8c33" roughness={0.85} />
      </instancedMesh>
      <instancedMesh ref={rockRef} args={[undefined, undefined, Math.max(1, rocks.length)]}>
        <dodecahedronGeometry args={[0.5, 0]} />
        <meshStandardMaterial color="#807a72" roughness={0.92} />
      </instancedMesh>
    </group>
  );
}

/** Clean dirt paths along each bank + ONE neat wooden bridge over the river */
function TerrainRoads({ routes }: { routes: TradeRoute[] }) {
  return (
    <group>
      {routes.map((r) => {
        const steps = 18;
        const segments: Array<{ pos: [number, number, number]; rotY: number; len: number; isBridge: boolean }> = [];
        for (let i = 0; i < steps; i++) {
          const t0 = i / steps;
          const t1 = (i + 1) / steps;
          const x0 = THREE.MathUtils.lerp(r.fromX, r.toX, t0);
          const z0 = THREE.MathUtils.lerp(r.fromZ, r.toZ, t0);
          const x1 = THREE.MathUtils.lerp(r.fromX, r.toX, t1);
          const z1 = THREE.MathUtils.lerp(r.fromZ, r.toZ, t1);
          const mx = (x0 + x1) / 2;
          const mz = (z0 + z1) / 2;
          const isBridge = isWaterAtLocal(mx, mz);
          const my = isBridge ? WATER_LEVEL + 0.28 : getTerrainHeight(mx, mz) + 0.04;
          const len = Math.hypot(x1 - x0, z1 - z0) + 0.06;
          const rotY = Math.atan2(x1 - x0, z1 - z0);
          segments.push({ pos: [mx, my, mz], rotY, len, isBridge });
        }

        return (
          <group key={r.id}>
            {segments.map((seg, i) => (
              <group key={i} position={seg.pos} rotation={[0, seg.rotY, 0]}>
                <mesh receiveShadow>
                  <boxGeometry args={[seg.isBridge ? 0.92 : 0.42, seg.isBridge ? 0.1 : 0.03, seg.len]} />
                  <meshStandardMaterial
                    color={r.kind === 'data' ? '#06b6d4' : seg.isBridge ? '#8b5a2b' : '#b89f78'}
                    emissive={r.kind === 'data' ? '#0891b2' : '#000000'}
                    emissiveIntensity={r.kind === 'data' ? 0.8 : 0}
                    roughness={0.9}
                  />
                </mesh>
                {seg.isBridge && (
                  <>
                    <mesh position={[-0.44, 0.22, 0]}>
                      <boxGeometry args={[0.06, 0.28, seg.len]} />
                      <meshStandardMaterial color="#5c3a21" />
                    </mesh>
                    <mesh position={[0.44, 0.22, 0]}>
                      <boxGeometry args={[0.06, 0.28, seg.len]} />
                      <meshStandardMaterial color="#5c3a21" />
                    </mesh>
                  </>
                )}
              </group>
            ))}
          </group>
        );
      })}
    </group>
  );
}

function TerrainBuilding({
  b,
  windowTex,
}: {
  b: BuildingState;
  windowTex: THREE.CanvasTexture;
}) {
  // Always ground the building firmly on the terrain surface (never floating over a riverbank slope!)
  const y = Math.max(WATER_LEVEL + 0.12, getTerrainHeight(b.localX, b.localZ));
  const progressRatio = Math.max(0.22, Math.min(1, b.progress / 100));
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
      flameRef.current.scale.y = 0.85 + Math.sin(t * 11 + b.localZ) * 0.25;
    }
  });

  if (isDestroyed) {
    return (
      <group position={[b.localX, y, b.localZ]}>
        <mesh position={[0, 0.14, 0]}>
          <dodecahedronGeometry args={[0.52, 0]} />
          <meshStandardMaterial color="#292524" roughness={0.98} />
        </mesh>
      </group>
    );
  }

  return (
    <group position={[b.localX, y, b.localZ]}>
      {/* Deep stone foundation skirt that extends downward into slopes so it NEVER floats */}
      <mesh position={[0, -0.36, 0]} receiveShadow>
        <cylinderGeometry args={[0.98, 1.12, 0.86, 12]} />
        <meshStandardMaterial color={isBuilding ? '#8a7252' : '#706b63'} roughness={0.95} />
      </mesh>

      {isBuilding && (
        <mesh position={[0, 0.72, 0]}>
          <boxGeometry args={[1.4, 1.4, 1.4]} />
          <meshBasicMaterial color="#fbbf24" wireframe transparent opacity={0.55} />
        </mesh>
      )}

      <group ref={bodyRef} scale={[1, progressRatio, 1]}>
        {b.type === 'campfire' && (
          <>
            <mesh position={[0, 0.14, 0]}>
              <torusGeometry args={[0.38, 0.09, 5, 8]} />
              <meshStandardMaterial color="#57534e" roughness={0.95} />
            </mesh>
            <mesh ref={flameRef} position={[0, 0.44, 0]}>
              <coneGeometry args={[0.25, 0.7, 6]} />
              <meshStandardMaterial color="#fb923c" emissive="#f97316" emissiveIntensity={3.0} />
            </mesh>
          </>
        )}

        {b.type === 'hut' && (
          <>
            <mesh position={[0, 0.48, 0]} castShadow>
              <cylinderGeometry args={[0.6, 0.68, 0.9, 10]} />
              <meshStandardMaterial color="#d2b48c" roughness={0.92} />
            </mesh>
            <mesh position={[0, 1.12, 0]} castShadow>
              <coneGeometry args={[0.92, 0.86, 10]} />
              <meshStandardMaterial color="#9a6b2e" roughness={0.95} />
            </mesh>
            <mesh position={[0, 0.34, 0.63]}>
              <boxGeometry args={[0.24, 0.4, 0.06]} />
              <meshStandardMaterial
                color={b.status === 'COMPLETE' ? '#fde68a' : '#4a3520'}
                emissive={b.status === 'COMPLETE' ? '#f59e0b' : '#000000'}
                emissiveIntensity={b.status === 'COMPLETE' ? 1.5 : 0}
              />
            </mesh>
          </>
        )}

        {b.type === 'farm' && (
          <mesh position={[0, 0.12, 0]} receiveShadow>
            <boxGeometry args={[1.65, 0.18, 1.35]} />
            <meshStandardMaterial color="#65a30d" roughness={0.92} />
          </mesh>
        )}

        {(b.type === 'granary' || b.type === 'house') && (
          <>
            <mesh position={[0, 0.66, 0]} castShadow>
              <boxGeometry args={[1.22, 1.25, 1.02]} />
              <meshStandardMaterial color={b.type === 'granary' ? '#e5d3b3' : '#f1f5f9'} roughness={0.78} />
            </mesh>
            <mesh position={[0, 1.52, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
              <coneGeometry args={[1.05, 0.76, 4]} />
              <meshStandardMaterial color={b.type === 'granary' ? '#b45309' : '#1e3a5f'} roughness={0.7} />
            </mesh>
            <mesh position={[0, 0.68, 0.53]}>
              <boxGeometry args={[0.3, 0.24, 0.04]} />
              <meshBasicMaterial color={b.status === 'COMPLETE' ? '#fde047' : '#334155'} />
            </mesh>
          </>
        )}

        {b.type === 'wall' && (
          <mesh position={[0, 0.85, 0]} castShadow>
            <boxGeometry args={[1.8, 1.6, 0.52]} />
            <meshStandardMaterial color="#94a3b8" roughness={0.86} />
          </mesh>
        )}

        {b.type === 'temple' && (
          <>
            <mesh position={[0, 0.7, 0]} castShadow>
              <boxGeometry args={[1.4, 1.3, 1.4]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.7} />
            </mesh>
            <mesh position={[0, 1.9, 0]} castShadow>
              <coneGeometry args={[1.2, 1.3, 4]} />
              <meshStandardMaterial color="#eab308" emissive="#ca8a04" emissiveIntensity={0.4} roughness={0.35} />
            </mesh>
          </>
        )}

        {b.type === 'factory' && (
          <>
            <mesh position={[0, 0.9, 0]} castShadow>
              <boxGeometry args={[1.65, 1.75, 1.2]} />
              <meshStandardMaterial color="#64748b" roughness={0.72} />
            </mesh>
            <mesh position={[0.45, 2.3, -0.22]}>
              <cylinderGeometry args={[0.16, 0.24, 1.6, 7]} />
              <meshStandardMaterial color="#334155" />
            </mesh>
          </>
        )}

        {b.type === 'skyscraper' && (
          <mesh position={[0, 2.9, 0]} castShadow>
            <boxGeometry args={[1.12, 5.6, 1.12]} />
            <meshStandardMaterial
              map={windowTex}
              emissiveMap={windowTex}
              emissive="#38bdf8"
              emissiveIntensity={b.status === 'COMPLETE' ? 0.9 : 0.15}
              roughness={0.22}
              metalness={0.78}
            />
          </mesh>
        )}

        {b.type === 'datacenter' && (
          <mesh position={[0, 0.85, 0]}>
            <sphereGeometry args={[0.92, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial
              color="#06b6d4"
              emissive="#0891b2"
              emissiveIntensity={b.status === 'COMPLETE' ? 1.5 : 0.3}
              transparent
              opacity={0.78}
            />
          </mesh>
        )}
      </group>
    </group>
  );
}

/** Articulated walking / swimming AI villager + gravestone if dead */
function TerrainAgent({
  agent,
  selected,
  onSelect,
}: {
  agent: AgentState;
  selected: boolean;
  onSelect: () => void;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Mesh>(null);
  const rightLegRef = useRef<THREE.Mesh>(null);
  const rightArmRef = useRef<THREE.Mesh>(null);

  const seed = useMemo(() => {
    let h = 0;
    for (let i = 0; i < agent.id.length; i++) h = (h * 31 + agent.id.charCodeAt(i)) % 997;
    return h;
  }, [agent.id]);

  const currentPos = useRef(new THREE.Vector3(agent.localX, getTerrainHeight(agent.localX, agent.localZ), agent.localZ));
  const color = agent.isChildModel ? '#22d3ee' : TRIBE_INFO[agent.tribeId]?.color ?? '#f97316';

  useFrame(({ clock }, rawDelta) => {
    if (!rootRef.current || agent.alive === false) return;
    const t = clock.getElapsedTime();
    const dt = Math.min(rawDelta, 0.05);

    const wanderRadius = agent.action === 'EXPLORE' ? 2.4 : agent.action === 'BUILD' ? 1.15 : 1.55;
    const speed = agent.action === 'EXPLORE' ? 0.6 : 0.42;
    const targetX = agent.localX + Math.cos(t * speed + seed) * wanderRadius;
    const targetZ = agent.localZ + Math.sin(t * speed * 0.8 + seed * 1.3) * wanderRadius;

    const prevX = currentPos.current.x;
    const prevZ = currentPos.current.z;
    currentPos.current.x = THREE.MathUtils.lerp(currentPos.current.x, targetX, dt * 1.6);
    currentPos.current.z = THREE.MathUtils.lerp(currentPos.current.z, targetZ, dt * 1.6);

    const inWater = isWaterAtLocal(currentPos.current.x, currentPos.current.z) || agent.swimming;
    const walkCycle = Math.sin(t * 7.5 + seed);

    if (inWater) {
      // Swimming posture right on the river surface!
      currentPos.current.y = WATER_LEVEL - 0.1 + Math.sin(t * 5 + seed) * 0.05;
      rootRef.current.rotation.x = Math.PI / 2.2;
    } else {
      const groundY = getTerrainHeight(currentPos.current.x, currentPos.current.z);
      currentPos.current.y = groundY + Math.abs(walkCycle) * 0.04;
      rootRef.current.rotation.x = 0;
    }

    rootRef.current.position.copy(currentPos.current);

    const dx = currentPos.current.x - prevX;
    const dz = currentPos.current.z - prevZ;
    if (Math.hypot(dx, dz) > 0.001) {
      rootRef.current.rotation.y = Math.atan2(dx, dz);
    }

    if (leftLegRef.current) leftLegRef.current.rotation.x = walkCycle * 0.55;
    if (rightLegRef.current) rightLegRef.current.rotation.x = -walkCycle * 0.55;
    if (rightArmRef.current) {
      rightArmRef.current.rotation.x = inWater
        ? Math.sin(t * 10) * 0.9
        : agent.action === 'BUILD'
          ? Math.sin(t * 14) * 0.8 - 0.5
          : walkCycle * 0.45;
    }
  });

  // Render Stone Tombstone (묘비) if deceased
  if (agent.alive === false) {
    const gy = Math.max(WATER_LEVEL + 0.02, getTerrainHeight(agent.localX, agent.localZ));
    return (
      <group
        position={[agent.localX, gy, agent.localZ]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <mesh position={[0, 0.32, 0]} castShadow>
          <boxGeometry args={[0.42, 0.64, 0.16]} />
          <meshStandardMaterial color="#64748b" roughness={0.95} />
        </mesh>
        <mesh position={[0, 0.68, 0]}>
          <boxGeometry args={[0.56, 0.12, 0.18]} />
          <meshStandardMaterial color="#475569" roughness={0.95} />
        </mesh>
      </group>
    );
  }

  return (
    <group
      ref={rootRef}
      position={[agent.localX, getTerrainHeight(agent.localX, agent.localZ), agent.localZ]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {selected && (
        <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.42, 0.62, 20]} />
          <meshBasicMaterial color="#38bdf8" side={THREE.DoubleSide} />
        </mesh>
      )}
      <mesh ref={leftLegRef} position={[-0.08, 0.16, 0]}>
        <boxGeometry args={[0.1, 0.3, 0.1]} />
        <meshStandardMaterial color="#334155" />
      </mesh>
      <mesh ref={rightLegRef} position={[0.08, 0.16, 0]}>
        <boxGeometry args={[0.1, 0.3, 0.1]} />
        <meshStandardMaterial color="#334155" />
      </mesh>
      <mesh position={[0, 0.48, 0]} castShadow>
        <boxGeometry args={[0.3, 0.38, 0.18]} />
        <meshStandardMaterial
          color={color}
          emissive={agent.isChildModel || selected ? color : '#000000'}
          emissiveIntensity={agent.isChildModel ? 0.55 : 0.25}
          roughness={0.55}
        />
      </mesh>
      <mesh ref={rightArmRef} position={[0.22, 0.48, 0]}>
        <boxGeometry args={[0.09, 0.3, 0.09]} />
        <meshStandardMaterial color="#fde68a" />
      </mesh>
      <mesh position={[0, 0.82, 0]}>
        <sphereGeometry args={[0.17, 10, 10]} />
        <meshStandardMaterial color={agent.isChildModel ? '#e0f2fe' : '#fde68a'} />
      </mesh>
      {/* Only mount DOM Html label for the SELECTED agent to eliminate lag */}
      {selected && (
        <Html position={[0, 1.45, 0]} center distanceFactor={20} zIndexRange={[10, 0]}>
          <div className="speech-pill selected" style={{ maxWidth: 180 }}>
            <strong style={{ color, marginRight: 4 }}>{agent.name}</strong>
            <span>{agent.speech.slice(0, 22)}{agent.speech.length > 22 ? '…' : ''}</span>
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
      const speed = 8.4;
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

    const targetCam = posRef.current.clone().add(new THREE.Vector3(0, 5.2, 8.5));
    camera.position.lerp(targetCam, 0.08);
    camera.lookAt(posRef.current.x, posRef.current.y + 1.0, posRef.current.z);
  });

  if (!active) return null;

  return (
    <group ref={groupRef} position={[shaitan.x, getTerrainHeight(shaitan.x, shaitan.z), shaitan.z]}>
      <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.48, 0.72, 20]} />
        <meshBasicMaterial color="#e11d48" side={THREE.DoubleSide} transparent opacity={0.88} />
      </mesh>
      <mesh position={[0, 0.56, 0]} castShadow>
        <coneGeometry args={[0.34, 1.18, 10]} />
        <meshStandardMaterial color="#0b0914" emissive="#4c0519" emissiveIntensity={0.65} roughness={0.35} />
      </mesh>
      <mesh position={[0, 1.28, 0]}>
        <sphereGeometry args={[0.21, 10, 10]} />
        <meshStandardMaterial color="#f5d0c5" roughness={0.48} />
      </mesh>
      <Html position={[0, 1.98, 0]} center distanceFactor={18}>
        <div
          style={{
            padding: '2px 8px',
            borderRadius: 999,
            background: 'rgba(24, 6, 16, 0.92)',
            border: '1px solid #fb7185',
            color: '#ffe4e6',
            fontSize: 10.5,
            fontWeight: 700,
            whiteSpace: 'nowrap',
          }}
        >
          🕳 샤이탄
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
        <mesh position={[0, 7, 0]}>
          <cylinderGeometry args={[0.12, 0.28, 14, 6]} />
          <meshBasicMaterial color="#e0f2fe" transparent opacity={Math.max(0, 1 - t)} />
        </mesh>
      )}
      {disaster.type === 'meteor' && (
        <>
          <mesh position={[0, (1 - Math.min(1, t * 2)) * 12 + 0.5, 0]}>
            <sphereGeometry args={[1.15, 12, 12]} />
            <meshStandardMaterial color="#fb923c" emissive="#ef4444" emissiveIntensity={3.2} />
          </mesh>
          <mesh position={[0, 0.12, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[t * disaster.radius * 0.7, t * disaster.radius, 24]} />
            <meshBasicMaterial color="#f97316" side={THREE.DoubleSide} transparent opacity={Math.max(0, 1 - t)} />
          </mesh>
        </>
      )}
      {disaster.type === 'earthquake' && (
        <mesh position={[0, 0.15, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[t * disaster.radius * 0.55, t * disaster.radius, 28]} />
          <meshBasicMaterial color="#a8a29e" side={THREE.DoubleSide} transparent opacity={Math.max(0, 0.9 - t)} />
        </mesh>
      )}
      {disaster.type === 'tornado' && (
        <mesh position={[0, 3.8, 0]}>
          <coneGeometry args={[2.1, 7.6, 12, 1, true]} />
          <meshBasicMaterial color="#cbd5e1" wireframe transparent opacity={Math.max(0, 0.65 - t * 0.4)} />
        </mesh>
      )}
      {disaster.type === 'flood' && (
        <mesh position={[0, 0.6, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[Math.max(0.5, t * disaster.radius), 24]} />
          <meshStandardMaterial color="#0284c7" transparent opacity={Math.max(0, 0.58 - t * 0.4)} />
        </mesh>
      )}
    </group>
  );
}

export function TerrainScene({
  weather,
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
  const sunAngleRef = useRef(0.65);

  const terrainGeo = useMemo(() => buildRealisticTerrainGeometry(), []);
  const skyTex = useMemo(() => createSkyTexture(weather), [weather]);
  const windowTex = useMemo(() => createWindowTexture(), []);

  useEffect(() => {
    return () => {
      terrainGeo.dispose();
      windowTex.dispose();
    };
  }, [terrainGeo, windowTex]);

  useEffect(() => {
    return () => skyTex.dispose();
  }, [skyTex]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (sunRef.current && dayNightSpeed > 0) {
      sunAngleRef.current += dt * 0.03 * dayNightSpeed;
      const elevation = Math.max(12, Math.sin(sunAngleRef.current) * 18 + 22);
      sunRef.current.position.set(
        Math.cos(sunAngleRef.current) * 32,
        elevation,
        Math.sin(sunAngleRef.current) * 20
      );
    }
    if (waterRef.current) {
      waterRef.current.position.y = WATER_LEVEL + Math.sin(clock.getElapsedTime() * 1.4) * 0.025;
    }
  });

  const handleTerrainClick = (e: ThreeEvent<MouseEvent>) => {
    if (!armedDisaster || shaitanMode) return;
    e.stopPropagation();
    onCastDisaster(armedDisaster, e.point.x, e.point.z);
  };

  const lockTarget = lockTargetId ? agents.find((a) => a.id === lockTargetId) : null;
  const fogColor = weather === 'storm' ? '#334155' : weather === 'rain' ? '#6d8aa6' : weather === 'snow' ? '#d4e4f2' : '#b8d4ea';
  const sunIntensity = weather === 'storm' ? 0.95 : weather === 'rain' || weather === 'cloudy' ? 1.45 : 2.35;

  return (
    <>
      <fog attach="fog" args={[fogColor, 38, 98]} />

      <mesh>
        <sphereGeometry args={[92, 16, 12]} />
        <meshBasicMaterial map={skyTex} side={THREE.BackSide} depthWrite={false} />
      </mesh>

      <WeatherParticles weather={weather} />

      <ambientLight intensity={weather === 'storm' ? 0.35 : 0.62} color="#e0f2fe" />
      <hemisphereLight args={['#bae6fd', '#4d6b34', 0.68]} />
      <directionalLight
        ref={sunRef}
        position={[24, 30, 18]}
        intensity={sunIntensity}
        color="#fff6df"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-28}
        shadow-camera-right={28}
        shadow-camera-top={28}
        shadow-camera-bottom={-28}
        shadow-bias={-0.0006}
      />

      <mesh geometry={terrainGeo} receiveShadow onClick={handleTerrainClick}>
        <meshStandardMaterial vertexColors roughness={0.9} metalness={0.04} />
      </mesh>

      <mesh
        ref={waterRef}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, WATER_LEVEL, 0]}
        receiveShadow
        onClick={handleTerrainClick}
      >
        <planeGeometry args={[TERRAIN_SIZE, TERRAIN_SIZE]} />
        <meshStandardMaterial
          color={weather === 'storm' ? '#0f3f5c' : '#1e88b5'}
          roughness={0.16}
          metalness={0.28}
          transparent
          opacity={0.86}
        />
      </mesh>

      <NatureProps settlements={settlements} />
      <TerrainRoads routes={tradeRoutes} />

      {buildings.map((b) => (
        <TerrainBuilding key={b.id} b={b} windowTex={windowTex} />
      ))}

      {showLabels &&
        settlements.map((s) => {
          const sy = getTerrainHeight(s.localX, s.localZ) + 2.8;
          return (
            <Html key={s.id} position={[s.localX, sy, s.localZ]} center distanceFactor={28} zIndexRange={[12, 0]}>
              <div
                style={{
                  padding: '3px 8px',
                  borderRadius: 999,
                  background: 'rgba(8, 12, 24, 0.84)',
                  border: '1px solid rgba(56, 189, 248, 0.5)',
                  whiteSpace: 'nowrap',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: 10.5, fontWeight: 700, color: '#f8fafc' }}>{s.name}</div>
                <div style={{ fontSize: 8.5, color: '#7dd3fc' }}>
                  {s.tier} · 건물 {s.buildingCount}
                </div>
              </div>
            </Html>
          );
        })}

      {agents.map((a) => (
        <TerrainAgent
          key={a.id}
          agent={a}
          selected={a.id === selectedAgentId}
          onSelect={() => onSelectAgent(a.id)}
        />
      ))}

      <ShaitanAvatar shaitan={shaitan} active={shaitanMode} onMove={onShaitanMove} />

      {disasters.map((d) => (
        <DisasterVfx key={d.id} disaster={d} />
      ))}

      {!shaitanMode && (
        <OrbitControls
          ref={controlsRef}
          target={
            lockTarget
              ? [lockTarget.localX, getTerrainHeight(lockTarget.localX, lockTarget.localZ), lockTarget.localZ]
              : [0, 0.8, 1.5]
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
