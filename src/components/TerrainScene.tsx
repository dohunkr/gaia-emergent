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

function createSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#1e4b8a');
  grad.addColorStop(0.32, '#4f92d6');
  grad.addColorStop(0.55, '#9ecdf0');
  grad.addColorStop(0.7, '#d8e7f2');
  grad.addColorStop(1.0, '#c8d6df');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 256);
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

function createGrassDetailTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) {
    const x = (i * 73) % 256;
    const y = (i * 151) % 256;
    const shade = 225 + (i % 30);
    ctx.fillStyle = `rgb(${shade}, ${shade}, ${shade - 4})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  return tex;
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
    pos.setY(i, getTerrainHeight(x, z));
  }
  geo.computeVertexNormals();
  const normals = geo.attributes.normal as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = pos.getY(i);
    const ny = normals.getY(i);
    const n = Math.sin(x * 0.65 + z * 0.35) * 0.045 + Math.cos(x * 1.15 - z * 0.85) * 0.03;

    if (y < WATER_LEVEL - 0.12) {
      color.set('#354038').offsetHSL(0, 0, n * 0.25); // riverbed pebbles
    } else if (y < WATER_LEVEL + 0.28) {
      color.set('#d2bc8e').offsetHSL(0, 0, n * 0.35); // warm sandy beach
    } else if (ny < 0.76 && y > 1.1) {
      color.set('#7a766d').offsetHSL(0, 0, n * 0.5); // rocky cliff face
    } else if (y > 6.5) {
      color.set('#f1f5f9'); // crisp snow peak
    } else if (y > 4.0) {
      color.set('#847f75').lerp(new THREE.Color('#e2e8f0'), (y - 4.0) / 2.6);
    } else if (y > 1.75) {
      color.set('#44753a').offsetHSL(0.012, n, n * 0.38); // forest hillside
    } else {
      color.set('#649844').offsetHSL(0.025 * Math.sin(z * 0.18), 0.05, n * 0.45); // vibrant sunlit meadow
    }

    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function CloudsLayer() {
  const ref = useRef<THREE.Group>(null);
  const puffs = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => ({
        x: ((i * 13.7) % 58) - 29,
        y: 13.5 + (i % 4) * 1.4,
        z: ((i * 19.3) % 52) - 26,
        s: 1.8 + (i % 3) * 0.75,
      })),
    []
  );

  useFrame((_, rawDelta) => {
    if (ref.current) {
      ref.current.position.x = Math.sin(performance.now() * 0.00004) * 4;
      ref.current.rotation.y += Math.min(rawDelta, 0.05) * 0.002;
    }
  });

  return (
    <group ref={ref}>
      {puffs.map((p, i) => (
        <group key={i} position={[p.x, p.y, p.z]} scale={[p.s * 1.5, p.s * 0.55, p.s]}>
          <mesh>
            <sphereGeometry args={[1, 10, 8]} />
            <meshStandardMaterial color="#f8fafc" transparent opacity={0.42} roughness={1} />
          </mesh>
          <mesh position={[0.85, -0.1, 0.15]} scale={[0.8, 0.75, 0.8]}>
            <sphereGeometry args={[1, 10, 8]} />
            <meshStandardMaterial color="#f8fafc" transparent opacity={0.38} roughness={1} />
          </mesh>
          <mesh position={[-0.85, -0.12, -0.1]} scale={[0.72, 0.7, 0.72]}>
            <sphereGeometry args={[1, 10, 8]} />
            <meshStandardMaterial color="#f1f5f9" transparent opacity={0.36} roughness={1} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function NatureProps({ settlements }: { settlements: SettlementState[] }) {
  const { pines, oaks, rocks } = useMemo(() => {
    const pinesList: Array<{ x: number; y: number; z: number; s: number }> = [];
    const oaksList: Array<{ x: number; y: number; z: number; s: number }> = [];
    const rocksList: Array<{ x: number; y: number; z: number; s: number; ry: number }> = [];

    for (let i = 0; i < 420; i++) {
      const rx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
      const rz = ((Math.sin(i * 78.233 + 1.3) * 24634.6345) % 1 + 1) % 1;
      const x = (rx - 0.5) * (TERRAIN_SIZE - 8);
      const z = (rz - 0.5) * (TERRAIN_SIZE - 8);
      if (isWaterAtLocal(x, z)) continue;
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.34 || y > 5.0) continue;
      if (settlements.some((s) => Math.hypot(s.localX - x, s.localZ - z) < 3.9)) continue;

      const s = 0.75 + (i % 5) * 0.14;
      if (y > 1.75 || i % 2 === 0) {
        pinesList.push({ x, y, z, s });
      } else {
        oaksList.push({ x, y, z, s });
      }
    }

    for (let i = 0; i < 120; i++) {
      const rx = ((Math.sin(i * 33.17 + 4.1) * 18932.11) % 1 + 1) % 1;
      const rz = ((Math.sin(i * 61.91 + 2.7) * 32917.47) % 1 + 1) % 1;
      const x = (rx - 0.5) * (TERRAIN_SIZE - 6);
      const z = (rz - 0.5) * (TERRAIN_SIZE - 6);
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL - 0.08 || y > 6.5) continue;
      rocksList.push({ x, y, z, s: 0.28 + (i % 4) * 0.16, ry: i * 1.1 });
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
      d.scale.set(t.s, t.s, t.s);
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
      {/* Multi-tier Pines */}
      <instancedMesh ref={pTrunk} args={[undefined, undefined, Math.max(1, pines.length)]} castShadow>
        <cylinderGeometry args={[0.07, 0.13, 0.8, 6]} />
        <meshStandardMaterial color="#5c3a21" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={pLow} args={[undefined, undefined, Math.max(1, pines.length)]} castShadow receiveShadow>
        <coneGeometry args={[0.58, 1.05, 7]} />
        <meshStandardMaterial color="#23532d" roughness={0.86} />
      </instancedMesh>
      <instancedMesh ref={pTop} args={[undefined, undefined, Math.max(1, pines.length)]} castShadow receiveShadow>
        <coneGeometry args={[0.48, 0.95, 7]} />
        <meshStandardMaterial color="#2f6b38" roughness={0.84} />
      </instancedMesh>

      {/* Lush Broadleaf Oaks */}
      <instancedMesh ref={oTrunk} args={[undefined, undefined, Math.max(1, oaks.length)]} castShadow>
        <cylinderGeometry args={[0.08, 0.14, 0.9, 6]} />
        <meshStandardMaterial color="#6b4423" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={oCrown} args={[undefined, undefined, Math.max(1, oaks.length)]} castShadow receiveShadow>
        <dodecahedronGeometry args={[0.58, 1]} />
        <meshStandardMaterial color="#4c8c33" roughness={0.85} />
      </instancedMesh>

      {/* River & Cliff Boulders */}
      <instancedMesh ref={rockRef} args={[undefined, undefined, Math.max(1, rocks.length)]} castShadow receiveShadow>
        <dodecahedronGeometry args={[0.5, 0]} />
        <meshStandardMaterial color="#807a72" roughness={0.92} />
      </instancedMesh>
    </group>
  );
}

function TerrainBuilding({
  b,
  showLabel,
  windowTex,
}: {
  b: BuildingState;
  showLabel: boolean;
  windowTex: THREE.CanvasTexture;
}) {
  const y = getTerrainHeight(b.localX, b.localZ);
  const progressRatio = Math.max(0.22, Math.min(1, b.progress / 100));
  const isBuilding = b.status === 'PLANNED' || b.status === 'CONSTRUCTING';
  const isDestroyed = b.status === 'DESTROYED';
  const bodyRef = useRef<THREE.Group>(null);
  const flameRef = useRef<THREE.Mesh>(null);
  const smokeRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (bodyRef.current) {
      const targetScaleY = isDestroyed ? 0.25 : b.status === 'COMPLETE' ? 1 : progressRatio;
      bodyRef.current.scale.y = THREE.MathUtils.lerp(bodyRef.current.scale.y, targetScaleY, 0.08);
    }
    if (flameRef.current) {
      flameRef.current.scale.set(
        0.92 + Math.sin(t * 9 + b.localX) * 0.14,
        0.85 + Math.sin(t * 12 + b.localZ) * 0.28,
        0.92 + Math.cos(t * 8 + b.localX) * 0.14
      );
    }
    if (smokeRef.current) {
      const cycle = (t * 0.65 + b.localX) % 1;
      smokeRef.current.position.y = 3.1 + cycle * 2.2;
      const sc = 0.5 + cycle * 1.1;
      smokeRef.current.scale.set(sc, sc, sc);
    }
  });

  if (isDestroyed) {
    return (
      <group position={[b.localX, y, b.localZ]}>
        <mesh position={[0, 0.14, 0]} castShadow receiveShadow>
          <dodecahedronGeometry args={[0.58, 0]} />
          <meshStandardMaterial color="#292524" roughness={0.98} />
        </mesh>
        <mesh position={[0.32, 0.08, -0.22]} rotation={[0.4, 0.2, 0.5]}>
          <boxGeometry args={[0.55, 0.14, 0.22]} />
          <meshStandardMaterial color="#44403c" roughness={0.95} />
        </mesh>
      </group>
    );
  }

  return (
    <group position={[b.localX, y, b.localZ]}>
      {/* Ground foundation */}
      <mesh position={[0, 0.05, 0]} receiveShadow>
        <cylinderGeometry args={[1.0, 1.12, 0.1, 14]} />
        <meshStandardMaterial color={isBuilding ? '#9c7f57' : '#7a756c'} roughness={0.95} />
      </mesh>

      {/* Scaffolding while PLANNED / CONSTRUCTING */}
      {isBuilding && (
        <group>
          <mesh position={[0, 0.78, 0]}>
            <boxGeometry args={[1.46, 1.46, 1.46]} />
            <meshBasicMaterial color="#fbbf24" wireframe transparent opacity={0.72} />
          </mesh>
          <mesh position={[0, 0.09, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[1.08, 1.28, 24]} />
            <meshBasicMaterial color="#f59e0b" side={THREE.DoubleSide} transparent opacity={0.85} />
          </mesh>
          {showLabel && (
            <Html position={[0, 1.95, 0]} center distanceFactor={22} zIndexRange={[8, 0]}>
              <div
                style={{
                  padding: '2px 7px',
                  borderRadius: 6,
                  background: 'rgba(15,23,42,0.88)',
                  border: '1px solid rgba(251,191,36,0.75)',
                  fontSize: 9.5,
                  color: '#fde68a',
                  whiteSpace: 'nowrap',
                  fontWeight: 600,
                }}
              >
                🏗 {b.name} {b.progress}%
              </div>
            </Html>
          )}
        </group>
      )}

      {/* Animated Building Body */}
      <group ref={bodyRef} scale={[1, progressRatio, 1]}>
        {b.type === 'campfire' && (
          <>
            {/* Stone circle */}
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <mesh
                key={i}
                position={[Math.cos((i * Math.PI * 2) / 7) * 0.42, 0.14, Math.sin((i * Math.PI * 2) / 7) * 0.42]}
                castShadow
              >
                <dodecahedronGeometry args={[0.14, 0]} />
                <meshStandardMaterial color="#64748b" roughness={0.95} />
              </mesh>
            ))}
            {/* Crossed logs */}
            <mesh position={[0, 0.16, 0]} rotation={[0.25, 0.6, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.06, 0.06, 0.62, 6]} />
              <meshStandardMaterial color="#5c3a21" />
            </mesh>
            <mesh position={[0, 0.16, 0]} rotation={[-0.25, -0.6, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.06, 0.06, 0.62, 6]} />
              <meshStandardMaterial color="#4a2e19" />
            </mesh>
            {/* Layered flame */}
            <mesh ref={flameRef} position={[0, 0.46, 0]}>
              <coneGeometry args={[0.26, 0.72, 7]} />
              <meshStandardMaterial color="#fb923c" emissive="#f97316" emissiveIntensity={3.2} />
            </mesh>
            <mesh position={[0, 0.36, 0]}>
              <coneGeometry args={[0.14, 0.42, 6]} />
              <meshBasicMaterial color="#fef08a" />
            </mesh>
            <pointLight color="#fb923c" intensity={3.4} distance={8} position={[0, 0.9, 0]} />
          </>
        )}

        {b.type === 'hut' && (
          <>
            {/* Timber clay wall */}
            <mesh position={[0, 0.48, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.6, 0.68, 0.9, 12]} />
              <meshStandardMaterial color="#d2b48c" roughness={0.92} />
            </mesh>
            {/* Thatched layered roof */}
            <mesh position={[0, 1.12, 0]} castShadow>
              <coneGeometry args={[0.92, 0.86, 12]} />
              <meshStandardMaterial color="#9a6b2e" roughness={0.95} />
            </mesh>
            {/* Warm doorway */}
            <mesh position={[0, 0.34, 0.63]}>
              <boxGeometry args={[0.26, 0.42, 0.08]} />
              <meshStandardMaterial
                color={b.status === 'COMPLETE' ? '#fde68a' : '#4a3520'}
                emissive={b.status === 'COMPLETE' ? '#f59e0b' : '#000000'}
                emissiveIntensity={b.status === 'COMPLETE' ? 1.8 : 0}
              />
            </mesh>
          </>
        )}

        {b.type === 'farm' && (
          <group>
            <mesh position={[0, 0.14, 0]} receiveShadow>
              <boxGeometry args={[1.7, 0.16, 1.4]} />
              <meshStandardMaterial color="#5c3a21" roughness={0.98} />
            </mesh>
            {[-0.45, -0.15, 0.15, 0.45].map((rz, i) => (
              <mesh key={i} position={[0, 0.28, rz]} receiveShadow>
                <boxGeometry args={[1.5, 0.16, 0.16]} />
                <meshStandardMaterial color="#65a30d" roughness={0.9} />
              </mesh>
            ))}
          </group>
        )}

        {(b.type === 'granary' || b.type === 'house') && (
          <>
            <mesh position={[0, 0.66, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.25, 1.25, 1.05]} />
              <meshStandardMaterial color={b.type === 'granary' ? '#e5d3b3' : '#f1f5f9'} roughness={0.78} />
            </mesh>
            <mesh position={[0, 1.54, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
              <coneGeometry args={[1.08, 0.78, 4]} />
              <meshStandardMaterial color={b.type === 'granary' ? '#b45309' : '#1e3a5f'} roughness={0.7} />
            </mesh>
            {/* Glowing windows & door */}
            <mesh position={[-0.3, 0.75, 0.54]}>
              <boxGeometry args={[0.24, 0.24, 0.04]} />
              <meshBasicMaterial color={b.status === 'COMPLETE' ? '#fde047' : '#334155'} />
            </mesh>
            <mesh position={[0.3, 0.75, 0.54]}>
              <boxGeometry args={[0.24, 0.24, 0.04]} />
              <meshBasicMaterial color={b.status === 'COMPLETE' ? '#fde047' : '#334155'} />
            </mesh>
            <mesh position={[0, 0.36, 0.54]}>
              <boxGeometry args={[0.24, 0.42, 0.05]} />
              <meshStandardMaterial color="#5c3a21" />
            </mesh>
          </>
        )}

        {b.type === 'wall' && (
          <group>
            <mesh position={[0, 0.85, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.85, 1.6, 0.56]} />
              <meshStandardMaterial color="#94a3b8" roughness={0.86} />
            </mesh>
            {[-0.65, 0, 0.65].map((bx, i) => (
              <mesh key={i} position={[bx, 1.78, 0]} castShadow>
                <boxGeometry args={[0.38, 0.28, 0.58]} />
                <meshStandardMaterial color="#78716c" roughness={0.88} />
              </mesh>
            ))}
          </group>
        )}

        {b.type === 'temple' && (
          <>
            <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.8, 0.35, 1.8]} />
              <meshStandardMaterial color="#cbd5e1" roughness={0.75} />
            </mesh>
            <mesh position={[0, 0.85, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.38, 1.1, 1.38]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.68} />
            </mesh>
            <mesh position={[0, 1.95, 0]} castShadow>
              <coneGeometry args={[1.22, 1.32, 4]} />
              <meshStandardMaterial color="#eab308" emissive="#ca8a04" emissiveIntensity={0.45} roughness={0.35} metalness={0.5} />
            </mesh>
          </>
        )}

        {b.type === 'factory' && (
          <>
            <mesh position={[0, 0.9, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.7, 1.75, 1.25]} />
              <meshStandardMaterial color="#64748b" roughness={0.72} metalness={0.3} />
            </mesh>
            <mesh position={[0.45, 2.35, -0.25]} castShadow>
              <cylinderGeometry args={[0.16, 0.24, 1.65, 8]} />
              <meshStandardMaterial color="#334155" roughness={0.75} />
            </mesh>
            <mesh ref={smokeRef} position={[0.45, 3.2, -0.25]}>
              <sphereGeometry args={[0.28, 8, 8]} />
              <meshStandardMaterial color="#cbd5e1" transparent opacity={0.55} />
            </mesh>
          </>
        )}

        {b.type === 'skyscraper' && (
          <>
            <mesh position={[0, 2.9, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.15, 5.7, 1.15]} />
              <meshStandardMaterial
                map={windowTex}
                emissiveMap={windowTex}
                emissive="#38bdf8"
                emissiveIntensity={b.status === 'COMPLETE' ? 0.9 : 0.15}
                roughness={0.2}
                metalness={0.8}
              />
            </mesh>
            <mesh position={[0, 6.2, 0]}>
              <cylinderGeometry args={[0.04, 0.08, 1.0, 6]} />
              <meshStandardMaterial color="#e2e8f0" emissive="#22d3ee" emissiveIntensity={1.5} />
            </mesh>
          </>
        )}

        {b.type === 'datacenter' && (
          <>
            <mesh position={[0, 0.45, 0]} castShadow>
              <cylinderGeometry args={[1.0, 1.12, 0.9, 18]} />
              <meshStandardMaterial color="#1e293b" metalness={0.75} roughness={0.25} />
            </mesh>
            <mesh position={[0, 0.94, 0]}>
              <sphereGeometry args={[0.92, 22, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshStandardMaterial
                color="#06b6d4"
                emissive="#0891b2"
                emissiveIntensity={b.status === 'COMPLETE' ? 1.8 : 0.3}
                transparent
                opacity={0.78}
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
        const steps = 26;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const x = THREE.MathUtils.lerp(r.fromX, r.toX, t);
          const z = THREE.MathUtils.lerp(r.fromZ, r.toZ, t);
          const y = Math.max(WATER_LEVEL + 0.14, getTerrainHeight(x, z) + 0.07);
          pts.push(new THREE.Vector3(x, y, z));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.TubeGeometry(curve, 30, r.kind === 'data' ? 0.09 : 0.16, 6, false);
        const color = r.kind === 'data' ? '#22d3ee' : r.kind === 'sea' ? '#94a3b8' : '#c2a87d';
        return (
          <mesh key={r.id} geometry={geo} receiveShadow>
            <meshStandardMaterial
              color={color}
              emissive={r.kind === 'data' ? '#06b6d4' : '#000000'}
              emissiveIntensity={r.kind === 'data' ? 1.4 : 0}
              roughness={0.92}
            />
          </mesh>
        );
      })}
    </group>
  );
}

/**
 * Articulated walking AI villager that smoothly strolls around its home anchor
 * every frame so the world feels genuinely alive!
 */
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
  const rootRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Mesh>(null);
  const rightLegRef = useRef<THREE.Mesh>(null);
  const leftArmRef = useRef<THREE.Mesh>(null);
  const rightArmRef = useRef<THREE.Mesh>(null);

  const seed = useMemo(() => {
    let h = 0;
    for (let i = 0; i < agent.id.length; i++) h = (h * 31 + agent.id.charCodeAt(i)) % 997;
    return h;
  }, [agent.id]);

  const currentPos = useRef(new THREE.Vector3(agent.localX, getTerrainHeight(agent.localX, agent.localZ), agent.localZ));
  const color = agent.isChildModel ? '#22d3ee' : TRIBE_INFO[agent.tribeId]?.color ?? '#f97316';

  useFrame(({ clock }, rawDelta) => {
    if (!rootRef.current) return;
    const t = clock.getElapsedTime();
    const dt = Math.min(rawDelta, 0.05);

    // Smooth continuous patrol orbit around the agent's server-assigned coordinate
    const wanderRadius = agent.action === 'EXPLORE' ? 2.2 : agent.action === 'BUILD' ? 1.15 : 1.55;
    const speed = agent.action === 'EXPLORE' ? 0.65 : 0.42;
    const targetX = agent.localX + Math.cos(t * speed + seed) * wanderRadius;
    const targetZ = agent.localZ + Math.sin(t * speed * 0.8 + seed * 1.3) * wanderRadius;

    const prevX = currentPos.current.x;
    const prevZ = currentPos.current.z;
    currentPos.current.x = THREE.MathUtils.lerp(currentPos.current.x, targetX, dt * 1.8);
    currentPos.current.z = THREE.MathUtils.lerp(currentPos.current.z, targetZ, dt * 1.8);

    const groundY = Math.max(WATER_LEVEL + 0.08, getTerrainHeight(currentPos.current.x, currentPos.current.z));
    const walkCycle = Math.sin(t * 7.5 + seed);
    currentPos.current.y = groundY + Math.abs(walkCycle) * 0.04;

    rootRef.current.position.copy(currentPos.current);

    const dx = currentPos.current.x - prevX;
    const dz = currentPos.current.z - prevZ;
    if (Math.hypot(dx, dz) > 0.001) {
      rootRef.current.rotation.y = Math.atan2(dx, dz);
    }

    // Articulated leg & arm swing animation
    if (leftLegRef.current) leftLegRef.current.rotation.x = walkCycle * 0.55;
    if (rightLegRef.current) rightLegRef.current.rotation.x = -walkCycle * 0.55;
    if (leftArmRef.current) leftArmRef.current.rotation.x = -walkCycle * 0.45;
    if (rightArmRef.current) {
      rightArmRef.current.rotation.x = agent.action === 'BUILD' ? Math.sin(t * 14) * 0.8 - 0.5 : walkCycle * 0.45;
    }
  });

  const actionIcon =
    agent.action === 'BUILD' ? '🔨' : agent.action === 'GATHER' ? '🌾' : agent.action === 'CREATE' ? '🎨' : agent.isChildModel ? '🧬' : '●';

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
          <ringGeometry args={[0.42, 0.62, 22]} />
          <meshBasicMaterial color="#38bdf8" side={THREE.DoubleSide} />
        </mesh>
      )}
      {/* Legs */}
      <mesh ref={leftLegRef} position={[-0.08, 0.16, 0]} castShadow>
        <boxGeometry args={[0.1, 0.3, 0.1]} />
        <meshStandardMaterial color="#334155" />
      </mesh>
      <mesh ref={rightLegRef} position={[0.08, 0.16, 0]} castShadow>
        <boxGeometry args={[0.1, 0.3, 0.1]} />
        <meshStandardMaterial color="#334155" />
      </mesh>
      {/* Torso */}
      <mesh position={[0, 0.48, 0]} castShadow>
        <boxGeometry args={[0.3, 0.38, 0.18]} />
        <meshStandardMaterial
          color={color}
          emissive={agent.isChildModel || selected ? color : '#000000'}
          emissiveIntensity={agent.isChildModel ? 0.6 : 0.3}
          roughness={0.55}
        />
      </mesh>
      {/* Arms */}
      <mesh ref={leftArmRef} position={[-0.22, 0.48, 0]} castShadow>
        <boxGeometry args={[0.09, 0.3, 0.09]} />
        <meshStandardMaterial color="#fde68a" />
      </mesh>
      <mesh ref={rightArmRef} position={[0.22, 0.48, 0]} castShadow>
        <boxGeometry args={[0.09, 0.3, 0.09]} />
        <meshStandardMaterial color="#fde68a" />
      </mesh>
      {/* Head */}
      <mesh position={[0, 0.82, 0]} castShadow>
        <sphereGeometry args={[0.17, 12, 12]} />
        <meshStandardMaterial color={agent.isChildModel ? '#e0f2fe' : '#fde68a'} />
      </mesh>
      {/* Floating compact speech bubble for EVERY agent when labels are on */}
      {showLabel && (
        <Html position={[0, 1.38, 0]} center distanceFactor={21} zIndexRange={[10, 0]}>
          <div
            className={`speech-pill ${selected ? 'selected' : ''}`}
            style={{ maxWidth: 155, fontSize: 10 }}
            onClick={(e) => {
              e.stopPropagation();
              onSelect();
            }}
          >
            <span style={{ color, fontWeight: 700, marginRight: 3 }}>
              {actionIcon} {agent.name}
            </span>
            <span style={{ color: '#e2e8f0' }}>
              {agent.speech.slice(0, 14)}{agent.speech.length > 14 ? '…' : ''}
            </span>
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
        <ringGeometry args={[0.48, 0.72, 24]} />
        <meshBasicMaterial color="#e11d48" side={THREE.DoubleSide} transparent opacity={0.88} />
      </mesh>
      <mesh position={[0, 0.56, 0]} castShadow>
        <coneGeometry args={[0.34, 1.18, 12]} />
        <meshStandardMaterial color="#0b0914" emissive="#4c0519" emissiveIntensity={0.65} roughness={0.35} />
      </mesh>
      <mesh position={[0, 1.28, 0]} castShadow>
        <sphereGeometry args={[0.21, 14, 14]} />
        <meshStandardMaterial color="#f5d0c5" roughness={0.48} />
      </mesh>
      <pointLight color="#fb7185" intensity={3.4} distance={7} position={[0, 1.5, 0]} />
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
          <meshStandardMaterial color="#0284c7" transparent opacity={Math.max(0, 0.58 - t * 0.4)} roughness={0.15} />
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
  const sunAngleRef = useRef(0.65);

  const terrainGeo = useMemo(() => buildRealisticTerrainGeometry(), []);
  const skyTex = useMemo(() => createSkyTexture(), []);
  const windowTex = useMemo(() => createWindowTexture(), []);
  const detailTex = useMemo(() => createGrassDetailTexture(), []);

  useEffect(() => {
    return () => {
      terrainGeo.dispose();
      skyTex.dispose();
      windowTex.dispose();
      detailTex.dispose();
    };
  }, [terrainGeo, skyTex, windowTex, detailTex]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (sunRef.current && dayNightSpeed > 0) {
      sunAngleRef.current += dt * 0.04 * dayNightSpeed;
      const elevation = Math.max(12, Math.sin(sunAngleRef.current) * 20 + 22);
      sunRef.current.position.set(
        Math.cos(sunAngleRef.current) * 32,
        elevation,
        Math.sin(sunAngleRef.current) * 20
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
      <fog attach="fog" args={['#b8d4ea', 42, 108]} />

      {/* Bright realistic sky gradient dome */}
      <mesh>
        <sphereGeometry args={[95, 24, 16]} />
        <meshBasicMaterial map={skyTex} side={THREE.BackSide} depthWrite={false} />
      </mesh>

      <CloudsLayer />

      <ambientLight intensity={0.62} color="#e0f2fe" />
      <hemisphereLight args={['#bae6fd', '#4d6b34', 0.72]} />
      <directionalLight
        ref={sunRef}
        position={[24, 30, 18]}
        intensity={2.55}
        color="#fff6df"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-30}
        shadow-camera-right={30}
        shadow-camera-top={30}
        shadow-camera-bottom={-30}
        shadow-bias={-0.0005}
      />

      {/* Sculpted realistic terrain with micro-detail texture */}
      <mesh geometry={terrainGeo} receiveShadow castShadow onClick={handleTerrainClick}>
        <meshStandardMaterial
          vertexColors
          map={detailTex}
          roughness={0.88}
          metalness={0.04}
        />
      </mesh>

      {/* Reflective animated water */}
      <mesh
        ref={waterRef}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, WATER_LEVEL, 0]}
        receiveShadow
        onClick={handleTerrainClick}
      >
        <planeGeometry args={[TERRAIN_SIZE, TERRAIN_SIZE]} />
        <meshStandardMaterial
          color="#1e88b5"
          roughness={0.14}
          metalness={0.32}
          transparent
          opacity={0.85}
        />
      </mesh>

      <NatureProps settlements={settlements} />
      <TerrainRoads routes={tradeRoutes} />

      {buildings.map((b) => (
        <TerrainBuilding key={b.id} b={b} showLabel={showLabels} windowTex={windowTex} />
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
                  border: '1px solid rgba(56, 189, 248, 0.55)',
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

      {agents.map((a) => (
        <TerrainAgent
          key={a.id}
          agent={a}
          selected={a.id === selectedAgentId}
          showLabel={showLabels}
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
