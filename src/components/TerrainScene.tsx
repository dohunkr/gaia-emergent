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
import { getSeoulEventInfo } from '@shared/calendar';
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
import {
  AnimatedRiverWater,
  HighCraftBuilding,
  HighCraftRoads,
  createCraftTexturePack,
  createSmoothTerrainAlbedoTexture,
} from './HighCraftModels';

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
    grad.addColorStop(0.0, '#1b4988');
    grad.addColorStop(0.38, '#5a9ee0');
    grad.addColorStop(0.68, '#b2d9f5');
    grad.addColorStop(1.0, '#e2eef7');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 8, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildSmoothTerrainGeometry(): THREE.BufferGeometry {
  const segs = 76;
  const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, getTerrainHeight(pos.getX(i), pos.getZ(i)));
  }
  geo.computeVertexNormals();
  return geo;
}

function WeatherParticles({ weather }: { weather: WeatherType }) {
  const ref = useRef<THREE.Points>(null);
  const active = weather === 'rain' || weather === 'storm' || weather === 'snow';
  const count = weather === 'storm' ? 850 : weather === 'rain' ? 560 : 450;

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
    const fallSpeed = weather === 'snow' ? 2.5 : weather === 'storm' ? 22 : 16;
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

/** Lush multi-tiered conifers + organic clustered broadleaf oaks + boulders */
function NatureProps({ settlements }: { settlements: SettlementState[] }) {
  const { pines, oaks, rocks } = useMemo(() => {
    const pinesList: Array<{ x: number; y: number; z: number; s: number }> = [];
    const oaksList: Array<{ x: number; y: number; z: number; s: number }> = [];
    const rocksList: Array<{ x: number; y: number; z: number; s: number; ry: number }> = [];

    for (let i = 0; i < 200; i++) {
      const rx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
      const rz = ((Math.sin(i * 78.233 + 1.3) * 24634.6345) % 1 + 1) % 1;
      const x = (rx - 0.5) * (TERRAIN_SIZE - 9);
      const z = (rz - 0.5) * (TERRAIN_SIZE - 9);
      if (isWaterAtLocal(x, z)) continue;
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.5 || y > 4.9) continue;
      if (settlements.some((s) => Math.hypot(s.localX - x, s.localZ - z) < 4.5)) continue;

      const s = 0.8 + (i % 5) * 0.14;
      if (y > 1.75 || i % 2 === 0) pinesList.push({ x, y, z, s });
      else oaksList.push({ x, y, z, s });
    }

    for (let i = 0; i < 55; i++) {
      const rx = ((Math.sin(i * 33.17 + 4.1) * 18932.11) % 1 + 1) % 1;
      const rz = ((Math.sin(i * 61.91 + 2.7) * 32917.47) % 1 + 1) % 1;
      const x = (rx - 0.5) * (TERRAIN_SIZE - 8);
      const z = (rz - 0.5) * (TERRAIN_SIZE - 8);
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL - 0.05 || y > 6.5) continue;
      rocksList.push({ x, y, z, s: 0.28 + (i % 4) * 0.15, ry: i * 1.1 });
    }

    return { pines: pinesList, oaks: oaksList, rocks: rocksList };
  }, [settlements]);

  const pTrunk = useRef<THREE.InstancedMesh>(null);
  const pLow = useRef<THREE.InstancedMesh>(null);
  const pMid = useRef<THREE.InstancedMesh>(null);
  const pTop = useRef<THREE.InstancedMesh>(null);
  const oTrunk = useRef<THREE.InstancedMesh>(null);
  const oCrownA = useRef<THREE.InstancedMesh>(null);
  const oCrownB = useRef<THREE.InstancedMesh>(null);
  const rockRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const d = new THREE.Object3D();
    pines.forEach((t, i) => {
      d.position.set(t.x, t.y + 0.36 * t.s, t.z);
      d.scale.set(t.s, t.s, t.s);
      d.rotation.set(0, i, 0);
      d.updateMatrix();
      pTrunk.current?.setMatrixAt(i, d.matrix);

      d.position.set(t.x, t.y + 0.88 * t.s, t.z);
      d.scale.set(t.s * 1.05, t.s, t.s * 1.05);
      d.updateMatrix();
      pLow.current?.setMatrixAt(i, d.matrix);

      d.position.set(t.x, t.y + 1.38 * t.s, t.z);
      d.scale.set(t.s * 0.82, t.s * 0.9, t.s * 0.82);
      d.updateMatrix();
      pMid.current?.setMatrixAt(i, d.matrix);

      d.position.set(t.x, t.y + 1.82 * t.s, t.z);
      d.scale.set(t.s * 0.56, t.s * 0.78, t.s * 0.56);
      d.updateMatrix();
      pTop.current?.setMatrixAt(i, d.matrix);
    });
    if (pTrunk.current) pTrunk.current.instanceMatrix.needsUpdate = true;
    if (pLow.current) pLow.current.instanceMatrix.needsUpdate = true;
    if (pMid.current) pMid.current.instanceMatrix.needsUpdate = true;
    if (pTop.current) pTop.current.instanceMatrix.needsUpdate = true;

    oaks.forEach((t, i) => {
      d.position.set(t.x, t.y + 0.45 * t.s, t.z);
      d.scale.set(t.s, t.s, t.s);
      d.rotation.set(0, i * 0.6, 0);
      d.updateMatrix();
      oTrunk.current?.setMatrixAt(i, d.matrix);

      d.position.set(t.x, t.y + 1.08 * t.s, t.z);
      d.scale.set(t.s * 1.08, t.s * 0.84, t.s * 1.04);
      d.updateMatrix();
      oCrownA.current?.setMatrixAt(i, d.matrix);

      d.position.set(t.x + 0.34 * t.s, t.y + 1.24 * t.s, t.z - 0.18 * t.s);
      d.scale.set(t.s * 0.75, t.s * 0.72, t.s * 0.78);
      d.updateMatrix();
      oCrownB.current?.setMatrixAt(i, d.matrix);
    });
    if (oTrunk.current) oTrunk.current.instanceMatrix.needsUpdate = true;
    if (oCrownA.current) oCrownA.current.instanceMatrix.needsUpdate = true;
    if (oCrownB.current) oCrownB.current.instanceMatrix.needsUpdate = true;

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
        <coneGeometry args={[0.62, 0.95, 7]} />
        <meshStandardMaterial color="#214d2b" roughness={0.88} />
      </instancedMesh>
      <instancedMesh ref={pMid} args={[undefined, undefined, Math.max(1, pines.length)]}>
        <coneGeometry args={[0.56, 0.88, 7]} />
        <meshStandardMaterial color="#2a6134" roughness={0.86} />
      </instancedMesh>
      <instancedMesh ref={pTop} args={[undefined, undefined, Math.max(1, pines.length)]}>
        <coneGeometry args={[0.48, 0.8, 7]} />
        <meshStandardMaterial color="#367a42" roughness={0.84} />
      </instancedMesh>

      <instancedMesh ref={oTrunk} args={[undefined, undefined, Math.max(1, oaks.length)]}>
        <cylinderGeometry args={[0.08, 0.14, 0.95, 6]} />
        <meshStandardMaterial color="#6b4423" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={oCrownA} args={[undefined, undefined, Math.max(1, oaks.length)]} castShadow>
        <icosahedronGeometry args={[0.58, 1]} />
        <meshStandardMaterial color="#488532" roughness={0.86} />
      </instancedMesh>
      <instancedMesh ref={oCrownB} args={[undefined, undefined, Math.max(1, oaks.length)]}>
        <icosahedronGeometry args={[0.5, 1]} />
        <meshStandardMaterial color="#5ea13f" roughness={0.84} />
      </instancedMesh>

      <instancedMesh ref={rockRef} args={[undefined, undefined, Math.max(1, rocks.length)]}>
        <dodecahedronGeometry args={[0.5, 0]} />
        <meshStandardMaterial color="#807a72" roughness={0.92} />
      </instancedMesh>
    </group>
  );
}

/** Stylized RPG Villager Character with ERA-EVOLVING TOOLS, hair, belt, walking/swimming & tombstone */
function TerrainAgent({
  era,
  agent,
  selected,
  onSelect,
}: {
  era: EraId;
  agent: AgentState;
  selected: boolean;
  onSelect: () => void;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Mesh>(null);
  const rightLegRef = useRef<THREE.Mesh>(null);
  const rightArmRef = useRef<THREE.Group>(null);

  const seed = useMemo(() => {
    let h = 0;
    for (let i = 0; i < agent.id.length; i++) h = (h * 31 + agent.id.charCodeAt(i)) % 997;
    return h;
  }, [agent.id]);

  const currentPos = useRef(
    new THREE.Vector3(agent.localX, Math.max(WATER_LEVEL + 0.1, getTerrainHeight(agent.localX, agent.localZ)), agent.localZ)
  );
  const color = agent.isChildModel ? '#22d3ee' : TRIBE_INFO[agent.tribeId]?.color ?? '#f97316';
  const hairColor = seed % 3 === 0 ? '#1e293b' : seed % 3 === 1 ? '#5c3a21' : '#7c2d12';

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
      currentPos.current.y = WATER_LEVEL - 0.1 + Math.sin(t * 5 + seed) * 0.05;
      rootRef.current.rotation.x = Math.PI / 2.2;
    } else {
      currentPos.current.y = getTerrainHeight(currentPos.current.x, currentPos.current.z) + Math.abs(walkCycle) * 0.04;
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
      {/* Boots/Legs */}
      <mesh ref={leftLegRef} position={[-0.08, 0.16, 0]}>
        <boxGeometry args={[0.1, 0.3, 0.11]} />
        <meshStandardMaterial color="#292524" />
      </mesh>
      <mesh ref={rightLegRef} position={[0.08, 0.16, 0]}>
        <boxGeometry args={[0.1, 0.3, 0.11]} />
        <meshStandardMaterial color="#292524" />
      </mesh>
      {/* Belted Tunic & Cape */}
      <mesh position={[0, 0.48, 0]} castShadow>
        <cylinderGeometry args={[0.15, 0.2, 0.42, 8]} />
        <meshStandardMaterial
          color={color}
          emissive={agent.isChildModel || selected ? color : '#000000'}
          emissiveIntensity={agent.isChildModel ? 0.5 : 0.2}
          roughness={0.62}
        />
      </mesh>
      <mesh position={[0, 0.38, 0]}>
        <cylinderGeometry args={[0.18, 0.18, 0.07, 8]} />
        <meshStandardMaterial color="#451a03" />
      </mesh>
      {/* Right arm + ERA-EVOLVING TOOL (Paleolithic club → Neolithic hoe → Bronze blade → Industrial wrench → AI tablet) */}
      <group ref={rightArmRef} position={[0.21, 0.56, 0]}>
        <mesh position={[0, -0.1, 0]}>
          <boxGeometry args={[0.08, 0.26, 0.08]} />
          <meshStandardMaterial color="#f5d0b5" />
        </mesh>
        {era === 0 && (
          <group position={[0, -0.22, 0.14]} rotation={[0.5, 0, 0]}>
            <mesh>
              <cylinderGeometry args={[0.025, 0.04, 0.34, 5]} />
              <meshStandardMaterial color="#6b4423" />
            </mesh>
            <mesh position={[0, 0.14, 0]}>
              <dodecahedronGeometry args={[0.065, 0]} />
              <meshStandardMaterial color="#78716c" />
            </mesh>
          </group>
        )}
        {era === 1 && (
          <group position={[0, -0.22, 0.16]} rotation={[0.45, 0, 0]}>
            <mesh>
              <cylinderGeometry args={[0.02, 0.02, 0.42, 5]} />
              <meshStandardMaterial color="#78350f" />
            </mesh>
            <mesh position={[0, 0.19, 0.06]}>
              <boxGeometry args={[0.04, 0.06, 0.16]} />
              <meshStandardMaterial color="#cbd5e1" roughness={0.4} />
            </mesh>
          </group>
        )}
        {(era === 2 || era === 3) && (
          <group position={[0, -0.22, 0.16]} rotation={[0.35, 0, 0]}>
            <mesh>
              <boxGeometry args={[0.035, 0.42, 0.06]} />
              <meshStandardMaterial color={era === 2 ? '#d97706' : '#e2e8f0'} metalness={0.75} roughness={0.25} />
            </mesh>
            <mesh position={[0, -0.14, 0]}>
              <boxGeometry args={[0.14, 0.03, 0.04]} />
              <meshStandardMaterial color="#78350f" />
            </mesh>
          </group>
        )}
        {era === 4 && (
          <group position={[0, -0.22, 0.15]} rotation={[0.5, 0, 0]}>
            <mesh>
              <boxGeometry args={[0.05, 0.3, 0.04]} />
              <meshStandardMaterial color="#eab308" metalness={0.7} roughness={0.3} />
            </mesh>
          </group>
        )}
        {era >= 5 && (
          <mesh position={[0, -0.16, 0.18]} rotation={[-0.6, 0, 0]}>
            <boxGeometry args={[0.16, 0.2, 0.02]} />
            <meshStandardMaterial color="#06b6d4" emissive="#22d3ee" emissiveIntensity={1.6} />
          </mesh>
        )}
      </group>
      {/* Head + Hair Cap */}
      <mesh position={[0, 0.84, 0]}>
        <sphereGeometry args={[0.17, 12, 12]} />
        <meshStandardMaterial color={agent.isChildModel ? '#e0f2fe' : '#f5d0b5'} />
      </mesh>
      <mesh position={[0, 0.91, -0.02]}>
        <sphereGeometry args={[0.18, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
        <meshStandardMaterial color={agent.isChildModel ? '#0284c7' : hairColor} />
      </mesh>

      {selected && (
        <Html position={[0, 1.48, 0]} center distanceFactor={20} zIndexRange={[10, 0]}>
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

    posRef.current.y = Math.max(WATER_LEVEL + 0.05, getTerrainHeight(posRef.current.x, posRef.current.z));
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

/** Festive Seoul-Date Christmas Tree placed on dry plaza land during Dec 23–26 */
function ChristmasTree() {
  const starRef = useRef<THREE.Mesh>(null);
  const tx = -9.5;
  const tz = 0.0;
  const ty = Math.max(WATER_LEVEL + 0.3, getTerrainHeight(tx, tz));

  useFrame(({ clock }) => {
    if (starRef.current) {
      starRef.current.rotation.y = clock.getElapsedTime() * 1.4;
    }
  });

  const ornaments: Array<[number, number, number, string]> = [
    [0.95, 1.1, 0.2, '#ef4444'],
    [-0.85, 1.25, 0.45, '#fbbf24'],
    [0.15, 1.4, -0.95, '#38bdf8'],
    [0.6, 2.0, -0.55, '#ef4444'],
    [-0.62, 2.1, -0.45, '#fde047'],
    [0.2, 2.75, 0.55, '#f43f5e'],
    [-0.35, 2.85, 0.42, '#22d3ee'],
  ];

  return (
    <group position={[tx, ty, tz]}>
      <mesh position={[0, 0.4, 0]} castShadow>
        <cylinderGeometry args={[0.25, 0.32, 0.85, 8]} />
        <meshStandardMaterial color="#5c3a21" />
      </mesh>
      <mesh position={[0, 1.35, 0]} castShadow>
        <coneGeometry args={[1.45, 1.85, 9]} />
        <meshStandardMaterial color="#166534" roughness={0.85} />
      </mesh>
      <mesh position={[0, 2.35, 0]} castShadow>
        <coneGeometry args={[1.1, 1.55, 9]} />
        <meshStandardMaterial color="#15803d" roughness={0.82} />
      </mesh>
      <mesh position={[0, 3.2, 0]} castShadow>
        <coneGeometry args={[0.72, 1.2, 9]} />
        <meshStandardMaterial color="#16a34a" roughness={0.8} />
      </mesh>
      {/* Glowing Golden Star */}
      <mesh ref={starRef} position={[0, 3.98, 0]}>
        <octahedronGeometry args={[0.32, 0]} />
        <meshStandardMaterial color="#fef08a" emissive="#facc15" emissiveIntensity={2.6} />
      </mesh>
      {/* Ornaments */}
      {ornaments.map(([ox, oy, oz, col], i) => (
        <mesh key={i} position={[ox, oy, oz]}>
          <sphereGeometry args={[0.13, 8, 8]} />
          <meshStandardMaterial color={col} emissive={col} emissiveIntensity={1.6} />
        </mesh>
      ))}
      {/* Gift boxes beneath tree */}
      <mesh position={[0.75, 0.22, 0.65]} castShadow>
        <boxGeometry args={[0.45, 0.42, 0.45]} />
        <meshStandardMaterial color="#dc2626" />
      </mesh>
      <mesh position={[-0.72, 0.18, 0.72]} castShadow>
        <boxGeometry args={[0.38, 0.34, 0.38]} />
        <meshStandardMaterial color="#eab308" />
      </mesh>
      <pointLight color="#fde68a" intensity={4.0} distance={9} position={[0, 2.6, 0]} />
    </group>
  );
}

export function TerrainScene({
  era,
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
  const sunAngleRef = useRef(0.65);

  const terrainGeo = useMemo(() => buildSmoothTerrainGeometry(), []);
  const terrainAlbedo = useMemo(() => createSmoothTerrainAlbedoTexture(), []);
  const skyTex = useMemo(() => createSkyTexture(weather), [weather]);
  const craftTextures = useMemo(() => createCraftTexturePack(), []);

  useEffect(() => {
    return () => {
      terrainGeo.dispose();
      terrainAlbedo.dispose();
      craftTextures.dispose();
    };
  }, [terrainGeo, terrainAlbedo, craftTextures]);

  useEffect(() => {
    return () => skyTex.dispose();
  }, [skyTex]);

  useFrame((_, rawDelta) => {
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
  });

  const handleTerrainClick = (e: ThreeEvent<MouseEvent>) => {
    if (!armedDisaster || shaitanMode) return;
    e.stopPropagation();
    onCastDisaster(armedDisaster, e.point.x, e.point.z);
  };

  const seoulInfo = useMemo(() => getSeoulEventInfo(), []);
  const effectiveWeather: WeatherType = seoulInfo.suggestedWeather ?? weather;
  const lockTarget = lockTargetId ? agents.find((a) => a.id === lockTargetId) : null;
  const fogColor =
    effectiveWeather === 'storm' ? '#334155' : effectiveWeather === 'rain' ? '#6d8aa6' : effectiveWeather === 'snow' ? '#d4e4f2' : '#c4ddf0';
  const sunIntensity = effectiveWeather === 'storm' ? 0.95 : effectiveWeather === 'rain' || effectiveWeather === 'cloudy' ? 1.45 : 2.4;

  return (
    <>
      <fog attach="fog" args={[fogColor, 40, 102]} />

      <mesh>
        <sphereGeometry args={[92, 16, 12]} />
        <meshBasicMaterial map={skyTex} side={THREE.BackSide} depthWrite={false} />
      </mesh>

      <WeatherParticles weather={effectiveWeather} />

      <ambientLight intensity={effectiveWeather === 'storm' ? 0.35 : 0.65} color="#e0f2fe" />
      <hemisphereLight args={['#bae6fd', '#4d6b34', 0.72]} />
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

      {/* Smooth 512x512 procedural albedo terrain — ZERO zig-zag sawtooth riverbanks! */}
      <mesh geometry={terrainGeo} receiveShadow onClick={handleTerrainClick}>
        <meshStandardMaterial map={terrainAlbedo} roughness={0.92} metalness={0.03} />
      </mesh>

      {/* Flowing GLSL animated river */}
      <AnimatedRiverWater stormy={weather === 'storm' || weather === 'rain'} />

      <NatureProps settlements={settlements} />
      {seoulInfo.holidayId === 'christmas' && <ChristmasTree />}
      <HighCraftRoads routes={tradeRoutes} textures={craftTextures} />

      {buildings.map((b) => (
        <HighCraftBuilding key={b.id} b={b} textures={craftTextures} />
      ))}

      {showLabels &&
        settlements.map((s) => {
          const sy = getTerrainHeight(s.localX, s.localZ) + 3.0;
          return (
            <Html key={s.id} position={[s.localX, sy, s.localZ]} center distanceFactor={28} zIndexRange={[12, 0]}>
              <div
                style={{
                  padding: '3px 9px',
                  borderRadius: 999,
                  background: 'rgba(8, 12, 24, 0.86)',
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
          era={era}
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
