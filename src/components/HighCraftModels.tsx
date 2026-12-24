import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { WATER_LEVEL, getTerrainHeight, isWaterAtLocal } from '@shared/terrain';
import type { BuildingState, TradeRoute } from '@shared/types';

export interface CraftTexturePack {
  stone: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  thatch: THREE.CanvasTexture;
  plaster: THREE.CanvasTexture;
  tileRoof: THREE.CanvasTexture;
  brick: THREE.CanvasTexture;
  glassTower: THREE.CanvasTexture;
  dispose: () => void;
}

export function createCraftTexturePack(): CraftTexturePack {
  const makeTex = (w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, repeat = 1) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d')!);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    if (repeat > 1) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeat, repeat);
    }
    return t;
  };

  // Stone masonry
  const stone = makeTex(128, 128, (ctx) => {
    ctx.fillStyle = '#6f7378';
    ctx.fillRect(0, 0, 128, 128);
    for (let row = 0; row < 8; row++) {
      const y = row * 16;
      const offset = (row % 2) * 16;
      for (let col = -1; col < 5; col++) {
        const x = col * 32 + offset;
        const shade = 118 + ((row * 17 + col * 31) % 28);
        ctx.fillStyle = `rgb(${shade}, ${shade - 2}, ${shade - 5})`;
        ctx.fillRect(x + 1, y + 1, 30, 14);
      }
    }
  }, 2);

  // Warm timber wood grain
  const wood = makeTex(128, 128, (ctx) => {
    ctx.fillStyle = '#7c4d2b';
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 8) {
      const shade = 105 + ((y * 13) % 26);
      ctx.fillStyle = `rgb(${shade + 18}, ${shade - 18}, ${shade - 48})`;
      ctx.fillRect(0, y, 128, 7);
      ctx.fillStyle = 'rgba(40,20,8,0.28)';
      ctx.fillRect(0, y + 7, 128, 1);
    }
  });

  // Layered golden thatch roof
  const thatch = makeTex(128, 128, (ctx) => {
    ctx.fillStyle = '#b6873e';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 420; i++) {
      const x = (i * 19) % 128;
      const y = (i * 37) % 128;
      ctx.fillStyle = i % 2 === 0 ? '#d2a454' : '#8c6224';
      ctx.fillRect(x, y, 2, 12);
    }
  }, 2);

  // Warm stucco plaster with timber beams
  const plaster = makeTex(128, 128, (ctx) => {
    ctx.fillStyle = '#e7dcc8';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 300; i++) {
      ctx.fillStyle = 'rgba(130,115,95,0.08)';
      ctx.fillRect((i * 29) % 128, (i * 53) % 128, 4, 4);
    }
    ctx.fillStyle = '#5b3a22';
    ctx.fillRect(0, 0, 128, 10);
    ctx.fillRect(0, 118, 128, 10);
    ctx.fillRect(0, 0, 10, 128);
    ctx.fillRect(118, 0, 10, 128);
    ctx.fillRect(59, 0, 10, 128);
  });

  // Terracotta / Slate roof tiles
  const tileRoof = makeTex(128, 128, (ctx) => {
    ctx.fillStyle = '#8b3e2f';
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 16) {
      for (let x = 0; x < 128; x += 16) {
        const off = ((y / 16) % 2) * 8;
        ctx.fillStyle = ((x + y) % 32 === 0) ? '#a34c3a' : '#7a3427';
        ctx.beginPath();
        ctx.arc(x + off, y + 8, 8, 0, Math.PI);
        ctx.fill();
      }
    }
  }, 2);

  // Industrial red brick
  const brick = makeTex(128, 128, (ctx) => {
    ctx.fillStyle = '#b4aba2';
    ctx.fillRect(0, 0, 128, 128);
    for (let r = 0; r < 10; r++) {
      const y = r * 13;
      const off = (r % 2) * 12;
      for (let c = -1; c < 6; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#8f4437' : '#7b392e';
        ctx.fillRect(c * 24 + off + 1, y + 1, 22, 11);
      }
    }
  }, 2);

  // Illuminated modern glass skyscraper
  const glassTower = makeTex(128, 256, (ctx) => {
    ctx.fillStyle = '#0c1629';
    ctx.fillRect(0, 0, 128, 256);
    for (let y = 8; y < 246; y += 14) {
      for (let x = 8; x < 120; x += 16) {
        const lit = (x * 11 + y * 7) % 5 !== 0;
        ctx.fillStyle = lit ? ((x + y) % 3 === 0 ? '#fef08a' : '#38bdf8') : '#172540';
        ctx.fillRect(x, y, 11, 8);
      }
    }
  });

  return {
    stone,
    wood,
    thatch,
    plaster,
    tileRoof,
    brick,
    glassTower,
    dispose: () => {
      stone.dispose();
      wood.dispose();
      thatch.dispose();
      plaster.dispose();
      tileRoof.dispose();
      brick.dispose();
      glassTower.dispose();
    },
  };
}

/** Realistic timber construction scaffolding + crane arm (replaces ugly wireframe cube!) */
function TimberScaffolding() {
  const poles: Array<[number, number]> = [
    [-0.82, -0.82],
    [0.82, -0.82],
    [-0.82, 0.82],
    [0.82, 0.82],
  ];
  return (
    <group>
      {poles.map(([px, pz], i) => (
        <mesh key={i} position={[px, 0.9, pz]} castShadow>
          <cylinderGeometry args={[0.04, 0.045, 1.8, 6]} />
          <meshStandardMaterial color="#8b5a2b" roughness={0.9} />
        </mesh>
      ))}
      {/* Horizontal plank rails */}
      {[0.6, 1.35].map((ry, i) => (
        <group key={i} position={[0, ry, 0]}>
          <mesh position={[0, 0, 0.82]}>
            <boxGeometry args={[1.72, 0.06, 0.08]} />
            <meshStandardMaterial color="#a97442" roughness={0.9} />
          </mesh>
          <mesh position={[0, 0, -0.82]}>
            <boxGeometry args={[1.72, 0.06, 0.08]} />
            <meshStandardMaterial color="#a97442" roughness={0.9} />
          </mesh>
          <mesh position={[0.82, 0, 0]}>
            <boxGeometry args={[0.08, 0.06, 1.72]} />
            <meshStandardMaterial color="#a97442" roughness={0.9} />
          </mesh>
          <mesh position={[-0.82, 0, 0]}>
            <boxGeometry args={[0.08, 0.06, 1.72]} />
            <meshStandardMaterial color="#a97442" roughness={0.9} />
          </mesh>
        </group>
      ))}
      {/* Small wooden crane arm */}
      <mesh position={[0.45, 1.88, 0.82]} rotation={[0, 0, -0.35]}>
        <boxGeometry args={[1.1, 0.07, 0.07]} />
        <meshStandardMaterial color="#6e4420" roughness={0.9} />
      </mesh>
    </group>
  );
}

/** High-craft multi-part 3D Building with animated scale.y growth & glowing completion lights */
export function HighCraftBuilding({
  b,
  textures,
}: {
  b: BuildingState;
  textures: CraftTexturePack;
}) {
  const y = Math.max(WATER_LEVEL + 0.25, getTerrainHeight(b.localX, b.localZ));
  const progressRatio = Math.max(0.24, Math.min(1, b.progress / 100));
  const isBuilding = b.status === 'PLANNED' || b.status === 'CONSTRUCTING';
  const isDestroyed = b.status === 'DESTROYED';
  const bodyRef = useRef<THREE.Group>(null);
  const flameRef = useRef<THREE.Mesh>(null);
  const smokeRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (bodyRef.current) {
      const targetScaleY = isDestroyed ? 0.2 : b.status === 'COMPLETE' ? 1 : progressRatio;
      bodyRef.current.scale.y = THREE.MathUtils.lerp(bodyRef.current.scale.y, targetScaleY, 0.08);
    }
    if (flameRef.current) {
      flameRef.current.scale.set(
        0.92 + Math.sin(t * 9 + b.localX) * 0.14,
        0.82 + Math.sin(t * 13 + b.localZ) * 0.28,
        0.92 + Math.cos(t * 8 + b.localX) * 0.14
      );
    }
    if (smokeRef.current) {
      const cy = (t * 0.55 + b.localX) % 1;
      smokeRef.current.position.y = 3.2 + cy * 2.2;
      const sc = 0.45 + cy * 1.1;
      smokeRef.current.scale.set(sc, sc, sc);
    }
  });

  if (isDestroyed) {
    return (
      <group position={[b.localX, y, b.localZ]}>
        <mesh position={[0, 0.14, 0]} castShadow>
          <dodecahedronGeometry args={[0.55, 0]} />
          <meshStandardMaterial color="#332e2a" roughness={0.98} />
        </mesh>
        <mesh position={[0.38, 0.08, -0.2]} rotation={[0.3, 0.5, 0.4]}>
          <boxGeometry args={[0.62, 0.12, 0.18]} />
          <meshStandardMaterial color="#4a3829" roughness={0.95} />
        </mesh>
        <mesh position={[-0.3, 0.1, 0.28]}>
          <dodecahedronGeometry args={[0.32, 0]} />
          <meshStandardMaterial color="#44403c" roughness={0.98} />
        </mesh>
      </group>
    );
  }

  return (
    <group position={[b.localX, y, b.localZ]}>
      {/* Deep stone foundation skirt embedded into terrain slopes — zero floating! */}
      <mesh position={[0, -0.45, 0]} receiveShadow>
        <cylinderGeometry args={[1.05, 1.24, 1.0, 12]} />
        <meshStandardMaterial map={textures.stone} roughness={0.94} />
      </mesh>

      {isBuilding && <TimberScaffolding />}

      <group ref={bodyRef} scale={[1, progressRatio, 1]}>
        {/* 1. Campfire: Stone hearth ring + crossed logs + layered glowing flame */}
        {b.type === 'campfire' && (
          <group>
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <mesh
                key={i}
                position={[
                  Math.cos((i * Math.PI * 2) / 8) * 0.46,
                  0.13,
                  Math.sin((i * Math.PI * 2) / 8) * 0.46,
                ]}
              >
                <dodecahedronGeometry args={[0.14, 0]} />
                <meshStandardMaterial color={i % 2 === 0 ? '#78716c' : '#57534e'} roughness={0.95} />
              </mesh>
            ))}
            <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.38, 12]} />
              <meshBasicMaterial color="#9a3412" />
            </mesh>
            <mesh position={[0, 0.18, 0]} rotation={[0.35, 0.4, Math.PI / 2]}>
              <cylinderGeometry args={[0.055, 0.065, 0.72, 6]} />
              <meshStandardMaterial map={textures.wood} />
            </mesh>
            <mesh position={[0, 0.18, 0]} rotation={[-0.35, -0.9, Math.PI / 2]}>
              <cylinderGeometry args={[0.055, 0.065, 0.72, 6]} />
              <meshStandardMaterial map={textures.wood} />
            </mesh>
            <mesh ref={flameRef} position={[0, 0.46, 0]}>
              <coneGeometry args={[0.25, 0.72, 7]} />
              <meshStandardMaterial color="#fb923c" emissive="#f97316" emissiveIntensity={3.2} />
            </mesh>
            <mesh position={[0, 0.34, 0]}>
              <coneGeometry args={[0.13, 0.42, 6]} />
              <meshBasicMaterial color="#fef08a" />
            </mesh>
          </group>
        )}

        {/* 2. Hut: Timber-framed round cottage with layered thatched roof, woodpile & glowing door */}
        {b.type === 'hut' && (
          <group>
            <mesh position={[0, 0.5, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.68, 0.76, 0.92, 12]} />
              <meshStandardMaterial map={textures.plaster} roughness={0.9} />
            </mesh>
            {/* Overhanging layered thatch roof */}
            <mesh position={[0, 1.18, 0]} castShadow>
              <coneGeometry args={[1.08, 0.88, 12]} />
              <meshStandardMaterial map={textures.thatch} roughness={0.94} />
            </mesh>
            <mesh position={[0, 1.62, 0]}>
              <cylinderGeometry args={[0.1, 0.18, 0.18, 8]} />
              <meshStandardMaterial color="#6b4423" roughness={0.95} />
            </mesh>
            {/* Timber porch frame + warm door */}
            <mesh position={[0, 0.4, 0.72]}>
              <boxGeometry args={[0.38, 0.54, 0.14]} />
              <meshStandardMaterial map={textures.wood} />
            </mesh>
            <mesh position={[0, 0.38, 0.78]}>
              <boxGeometry args={[0.26, 0.44, 0.05]} />
              <meshStandardMaterial
                color={b.status === 'COMPLETE' ? '#fde68a' : '#3b2414'}
                emissive={b.status === 'COMPLETE' ? '#f59e0b' : '#000000'}
                emissiveIntensity={b.status === 'COMPLETE' ? 1.8 : 0}
              />
            </mesh>
            {/* Side firewood stack */}
            <mesh position={[0.78, 0.18, 0.1]} rotation={[0, 0.3, Math.PI / 2]}>
              <cylinderGeometry args={[0.08, 0.08, 0.42, 6]} />
              <meshStandardMaterial map={textures.wood} />
            </mesh>
          </group>
        )}

        {/* 3. Farm: Wooden fenced terraced plot with golden wheat rows */}
        {b.type === 'farm' && (
          <group>
            <mesh position={[0, 0.12, 0]} receiveShadow>
              <boxGeometry args={[1.8, 0.16, 1.5]} />
              <meshStandardMaterial color="#5c3d24" roughness={0.98} />
            </mesh>
            {[-0.48, -0.16, 0.16, 0.48].map((rz, i) => (
              <mesh key={i} position={[0, 0.3, rz]} castShadow>
                <boxGeometry args={[1.56, 0.22, 0.18]} />
                <meshStandardMaterial color={i % 2 === 0 ? '#ca8a04' : '#84cc16'} roughness={0.92} />
              </mesh>
            ))}
            {/* Wooden corner fence posts */}
            {[
              [-0.86, -0.7],
              [0.86, -0.7],
              [-0.86, 0.7],
              [0.86, 0.7],
            ].map(([fx, fz], i) => (
              <mesh key={i} position={[fx, 0.32, fz]}>
                <cylinderGeometry args={[0.04, 0.04, 0.48, 5]} />
                <meshStandardMaterial map={textures.wood} />
              </mesh>
            ))}
          </group>
        )}

        {/* 4. Granary / House: Half-timbered cottage with terracotta tiled roof, chimney & warm windows */}
        {(b.type === 'granary' || b.type === 'house') && (
          <group>
            <mesh position={[0, 0.68, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.38, 1.24, 1.15]} />
              <meshStandardMaterial map={textures.plaster} roughness={0.84} />
            </mesh>
            {/* Overhanging tiled pitched roof */}
            <mesh position={[0, 1.56, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
              <coneGeometry args={[1.24, 0.85, 4]} />
              <meshStandardMaterial map={textures.tileRoof} roughness={0.76} />
            </mesh>
            {/* Stone chimney */}
            <mesh position={[0.42, 1.72, -0.25]} castShadow>
              <boxGeometry args={[0.24, 0.65, 0.24]} />
              <meshStandardMaterial map={textures.stone} />
            </mesh>
            {/* Glowing windows & timber door */}
            {[-0.36, 0.36].map((wx, i) => (
              <mesh key={i} position={[wx, 0.78, 0.59]}>
                <boxGeometry args={[0.26, 0.26, 0.04]} />
                <meshBasicMaterial color={b.status === 'COMPLETE' ? '#fde047' : '#334155'} />
              </mesh>
            ))}
            <mesh position={[0, 0.36, 0.59]}>
              <boxGeometry args={[0.28, 0.48, 0.05]} />
              <meshStandardMaterial map={textures.wood} />
            </mesh>
          </group>
        )}

        {/* 5. Wall: Crenelated stone rampart + corner watchtower */}
        {b.type === 'wall' && (
          <group>
            <mesh position={[0, 0.82, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.95, 1.5, 0.56]} />
              <meshStandardMaterial map={textures.stone} roughness={0.88} />
            </mesh>
            {[-0.72, -0.24, 0.24, 0.72].map((bx, i) => (
              <mesh key={i} position={[bx, 1.7, 0.2]}>
                <boxGeometry args={[0.28, 0.26, 0.16]} />
                <meshStandardMaterial map={textures.stone} />
              </mesh>
            ))}
            <mesh position={[0.92, 1.15, 0]} castShadow>
              <cylinderGeometry args={[0.42, 0.48, 2.2, 8]} />
              <meshStandardMaterial map={textures.stone} />
            </mesh>
            <mesh position={[0.92, 2.55, 0]}>
              <coneGeometry args={[0.52, 0.65, 8]} />
              <meshStandardMaterial map={textures.tileRoof} />
            </mesh>
          </group>
        )}

        {/* 6. Temple: Stepped marble podium + 8 columns + golden sanctuary roof */}
        {b.type === 'temple' && (
          <group>
            <mesh position={[0, 0.18, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.9, 0.26, 1.9]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.7} />
            </mesh>
            <mesh position={[0, 0.38, 0]} receiveShadow>
              <boxGeometry args={[1.65, 0.18, 1.65]} />
              <meshStandardMaterial color="#f1f5f9" roughness={0.65} />
            </mesh>
            {/* 8 Perimeter Pillars */}
            {[
              [-0.65, -0.65], [0, -0.65], [0.65, -0.65],
              [-0.65, 0], [0.65, 0],
              [-0.65, 0.65], [0, 0.65], [0.65, 0.65],
            ].map(([cx, cz], i) => (
              <mesh key={i} position={[cx, 0.98, cz]} castShadow>
                <cylinderGeometry args={[0.09, 0.11, 1.08, 8]} />
                <meshStandardMaterial color="#f8fafc" roughness={0.55} />
              </mesh>
            ))}
            <mesh position={[0, 1.6, 0]}>
              <boxGeometry args={[1.62, 0.22, 1.62]} />
              <meshStandardMaterial color="#e2e8f0" />
            </mesh>
            <mesh position={[0, 2.25, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
              <coneGeometry args={[1.38, 1.08, 4]} />
              <meshStandardMaterial color="#eab308" emissive="#ca8a04" emissiveIntensity={0.35} roughness={0.35} metalness={0.55} />
            </mesh>
          </group>
        )}

        {/* 7. Factory: Red-brick hall + twin banded chimneys + rising smoke */}
        {b.type === 'factory' && (
          <group>
            <mesh position={[0, 0.85, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.82, 1.62, 1.35]} />
              <meshStandardMaterial map={textures.brick} roughness={0.82} />
            </mesh>
            <mesh position={[0, 1.82, 0]} rotation={[0, 0, 0.18]}>
              <boxGeometry args={[1.9, 0.2, 1.42]} />
              <meshStandardMaterial color="#334155" metalness={0.4} roughness={0.6} />
            </mesh>
            {[0.48, -0.48].map((sx, i) => (
              <mesh key={i} position={[sx, 2.35, -0.35]} castShadow>
                <cylinderGeometry args={[0.14, 0.22, 1.8, 8]} />
                <meshStandardMaterial map={textures.brick} />
              </mesh>
            ))}
            <mesh ref={smokeRef} position={[0.48, 3.2, -0.35]}>
              <sphereGeometry args={[0.26, 8, 8]} />
              <meshStandardMaterial color="#e2e8f0" transparent opacity={0.5} />
            </mesh>
          </group>
        )}

        {/* 8. Skyscraper: Setback glass tower + illuminated spire */}
        {b.type === 'skyscraper' && (
          <group>
            <mesh position={[0, 1.4, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.45, 2.8, 1.45]} />
              <meshStandardMaterial
                map={textures.glassTower}
                emissiveMap={textures.glassTower}
                emissive="#38bdf8"
                emissiveIntensity={b.status === 'COMPLETE' ? 0.85 : 0.15}
                roughness={0.18}
                metalness={0.82}
              />
            </mesh>
            <mesh position={[0, 3.9, 0]} castShadow>
              <boxGeometry args={[1.05, 2.4, 1.05]} />
              <meshStandardMaterial
                map={textures.glassTower}
                emissiveMap={textures.glassTower}
                emissive="#7dd3fc"
                emissiveIntensity={b.status === 'COMPLETE' ? 0.95 : 0.15}
                roughness={0.15}
                metalness={0.85}
              />
            </mesh>
            <mesh position={[0, 5.65, 0]}>
              <cylinderGeometry args={[0.04, 0.08, 1.2, 6]} />
              <meshStandardMaterial color="#e0f2fe" emissive="#22d3ee" emissiveIntensity={1.6} />
            </mesh>
          </group>
        )}

        {/* 9. Datacenter: Metallic octagonal base + glowing holographic dome */}
        {b.type === 'datacenter' && (
          <group>
            <mesh position={[0, 0.45, 0]} castShadow>
              <cylinderGeometry args={[1.08, 1.2, 0.86, 8]} />
              <meshStandardMaterial color="#1e293b" metalness={0.8} roughness={0.25} />
            </mesh>
            <mesh position={[0, 0.92, 0]}>
              <sphereGeometry args={[0.96, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshStandardMaterial
                color="#06b6d4"
                emissive="#0891b2"
                emissiveIntensity={b.status === 'COMPLETE' ? 1.8 : 0.3}
                transparent
                opacity={0.78}
              />
            </mesh>
          </group>
        )}
      </group>
    </group>
  );
}

/**
 * Clean cobblestone/dirt paths on land + ONE arched timber bridge with stone piers & lanterns over the river!
 */
export function HighCraftRoads({
  routes,
  textures,
}: {
  routes: TradeRoute[];
  textures: CraftTexturePack;
}) {
  return (
    <group>
      {routes.map((r) => {
        const steps = 20;
        const segments: Array<{
          pos: [number, number, number];
          rotY: number;
          len: number;
          isBridge: boolean;
          archLift: number;
        }> = [];

        // First find water span bounds for smooth bridge arch
        let firstWater = -1;
        let lastWater = -1;
        for (let i = 0; i < steps; i++) {
          const t = (i + 0.5) / steps;
          const mx = THREE.MathUtils.lerp(r.fromX, r.toX, t);
          const mz = THREE.MathUtils.lerp(r.fromZ, r.toZ, t);
          if (isWaterAtLocal(mx, mz)) {
            if (firstWater === -1) firstWater = i;
            lastWater = i;
          }
        }

        for (let i = 0; i < steps; i++) {
          const t0 = i / steps;
          const t1 = (i + 1) / steps;
          const x0 = THREE.MathUtils.lerp(r.fromX, r.toX, t0);
          const z0 = THREE.MathUtils.lerp(r.fromZ, r.toZ, t0);
          const x1 = THREE.MathUtils.lerp(r.fromX, r.toX, t1);
          const z1 = THREE.MathUtils.lerp(r.fromZ, r.toZ, t1);
          const mx = (x0 + x1) / 2;
          const mz = (z0 + z1) / 2;

          // Keep a slight margin from settlement center so roads never clip into buildings
          if (i === 0 || i === steps - 1) continue;

          const isBridge = firstWater !== -1 && i >= firstWater - 1 && i <= lastWater + 1;
          let archLift = 0;
          if (isBridge && lastWater >= firstWater) {
            const u = (i - (firstWater - 1)) / Math.max(1, lastWater - firstWater + 2);
            archLift = Math.sin(u * Math.PI) * 0.72;
          }
          const my = isBridge
            ? WATER_LEVEL + 0.42 + archLift
            : getTerrainHeight(mx, mz) + 0.03;
          const len = Math.hypot(x1 - x0, z1 - z0) + 0.08;
          const rotY = Math.atan2(x1 - x0, z1 - z0);
          segments.push({ pos: [mx, my, mz], rotY, len, isBridge, archLift });
        }

        return (
          <group key={r.id}>
            {segments.map((seg, idx) => (
              <group key={idx} position={seg.pos} rotation={[0, seg.rotY, 0]}>
                <mesh receiveShadow castShadow={seg.isBridge}>
                  <boxGeometry args={[seg.isBridge ? 1.08 : 0.46, seg.isBridge ? 0.12 : 0.03, seg.len]} />
                  <meshStandardMaterial
                    map={seg.isBridge ? textures.wood : undefined}
                    color={r.kind === 'data' ? '#06b6d4' : seg.isBridge ? '#9c6634' : '#bfa882'}
                    roughness={0.92}
                  />
                </mesh>
                {seg.isBridge && (
                  <>
                    {/* Side timber railings */}
                    <mesh position={[-0.5, 0.28, 0]}>
                      <boxGeometry args={[0.07, 0.08, seg.len]} />
                      <meshStandardMaterial map={textures.wood} />
                    </mesh>
                    <mesh position={[0.5, 0.28, 0]}>
                      <boxGeometry args={[0.07, 0.08, seg.len]} />
                      <meshStandardMaterial map={textures.wood} />
                    </mesh>
                    {/* Support piers reaching down into the riverbed */}
                    {idx % 2 === 0 && (
                      <>
                        <mesh position={[-0.45, -0.75, 0]}>
                          <cylinderGeometry args={[0.08, 0.1, 1.5, 6]} />
                          <meshStandardMaterial map={textures.stone} />
                        </mesh>
                        <mesh position={[0.45, -0.75, 0]}>
                          <cylinderGeometry args={[0.08, 0.1, 1.5, 6]} />
                          <meshStandardMaterial map={textures.stone} />
                        </mesh>
                      </>
                    )}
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

/** Smooth high-res procedural terrain Albedo CanvasTexture (eliminates triangle sawtooth edges!) */
export function createSmoothTerrainAlbedoTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);

  for (let py = 0; py < size; py++) {
    const z = (py / (size - 1) - 0.5) * 64;
    for (let px = 0; px < size; px++) {
      const x = (px / (size - 1) - 0.5) * 64;
      const y = getTerrainHeight(x, z);
      const hx = getTerrainHeight(x + 0.35, z);
      const hz = getTerrainHeight(x, z + 0.35);
      const slope = Math.hypot(hx - y, hz - y) / 0.35;

      const micro =
        Math.sin(x * 1.9 + z * 1.3) * 7 +
        Math.cos(x * 3.1 - z * 2.7) * 5 +
        Math.sin(x * 0.45 + z * 0.55) * 9;

      let r = 92;
      let g = 148;
      let b = 68;

      if (y < WATER_LEVEL - 0.14) {
        // Dark riverbed stones
        r = 52 + micro * 0.4;
        g = 68 + micro * 0.4;
        b = 64 + micro * 0.4;
      } else if (y < WATER_LEVEL + 0.24) {
        // Smooth blended sandy beach & pebble shoreline
        const blend = Math.max(0, Math.min(1, (y - (WATER_LEVEL - 0.14)) / 0.38));
        r = 52 * (1 - blend) + 214 * blend + micro * 0.5;
        g = 68 * (1 - blend) + 194 * blend + micro * 0.5;
        b = 64 * (1 - blend) + 148 * blend + micro * 0.4;
      } else if (y < WATER_LEVEL + 0.65) {
        // Soft sand-to-meadow coastal grass transition (NO sharp zig-zag!)
        const blend = Math.max(0, Math.min(1, (y - (WATER_LEVEL + 0.24)) / 0.41));
        r = 214 * (1 - blend) + 98 * blend + micro * 0.6;
        g = 194 * (1 - blend) + 152 * blend + micro * 0.7;
        b = 148 * (1 - blend) + 68 * blend + micro * 0.4;
      } else if (y > 6.2) {
        // Alpine snow cap
        r = 236 + micro * 0.3;
        g = 242 + micro * 0.3;
        b = 248 + micro * 0.2;
      } else if (slope > 0.72 || y > 4.2) {
        // Stratified cliff rock blending into snow at high altitude
        const snowBlend = Math.max(0, Math.min(1, (y - 4.4) / 1.9));
        r = 128 * (1 - snowBlend) + 236 * snowBlend + micro * 0.6;
        g = 124 * (1 - snowBlend) + 242 * snowBlend + micro * 0.6;
        b = 116 * (1 - snowBlend) + 248 * snowBlend + micro * 0.5;
      } else if (y > 2.0) {
        // Deep conifer highland meadow
        r = 66 + micro * 0.6;
        g = 118 + micro * 0.8;
        b = 58 + micro * 0.5;
      } else {
        // Sunlit fertile valley grass with natural patchiness
        r = 92 + micro * 0.8;
        g = 152 + micro * 0.9;
        b = 66 + micro * 0.5;
      }

      const idx = (py * size + px) * 4;
      img.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      img.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      img.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      img.data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const WATER_VERTEX = `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAGMENT = `
  uniform float uTime;
  uniform vec3 uShallowColor;
  uniform vec3 uDeepColor;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    float wave1 = sin(vWorldPos.x * 1.4 + uTime * 1.8 + vWorldPos.z * 0.6) * 0.5 + 0.5;
    float wave2 = cos(vWorldPos.z * 1.7 - uTime * 2.2 - vWorldPos.x * 0.5) * 0.5 + 0.5;
    float shimmer = pow(wave1 * wave2, 2.2) * 0.32;
    vec3 col = mix(uDeepColor, uShallowColor, wave1 * 0.45 + 0.25) + vec3(shimmer);
    gl_FragColor = vec4(col, 0.86);
  }
`;

/** Flowing GLSL animated river surface */
export function AnimatedRiverWater({ stormy }: { stormy: boolean }) {
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uShallowColor: { value: new THREE.Color('#38a3d1') },
      uDeepColor: { value: new THREE.Color('#0f5a82') },
    }),
    []
  );

  useEffect(() => {
    uniforms.uShallowColor.value.set(stormy ? '#22526e' : '#38a3d1');
    uniforms.uDeepColor.value.set(stormy ? '#0b2b40' : '#0f5a82');
  }, [stormy, uniforms]);

  useFrame((_, rawDelta) => {
    uniforms.uTime.value += Math.min(rawDelta, 0.05);
  });

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, WATER_LEVEL, 0]}>
      <planeGeometry args={[64, 64]} />
      <shaderMaterial
        vertexShader={WATER_VERTEX}
        fragmentShader={WATER_FRAGMENT}
        uniforms={uniforms}
        transparent
      />
    </mesh>
  );
}
