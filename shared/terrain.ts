import type { BuildingType, EraId, SettlementTier } from './types';

/**
 * Shared deterministic realistic valley terrain for both backend placement
 * and frontend Three.js heightmap mesh rendering.
 * Valley spans [-TERRAIN_HALF, +TERRAIN_HALF] in X and Z (64m x 64m diorama).
 */
export const TERRAIN_SIZE = 64;
export const TERRAIN_HALF = TERRAIN_SIZE / 2;
export const WATER_LEVEL = -0.35;

/** Winding river centerline X as a function of Z. */
export function getRiverCenterX(z: number): number {
  return Math.sin(z * 0.095) * 6.2 + Math.cos(z * 0.042 + 0.6) * 2.4;
}

/** River half-width at a given Z. */
export function getRiverHalfWidth(z: number): number {
  return 2.2 + Math.sin(z * 0.13 + 1.2) * 0.55;
}

/** Deterministic multi-octave smooth noise for realistic mountains & hills. */
function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, z * freq) * amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return sum;
}

/**
 * Exact height (Y coordinate) of the valley terrain at local (x, z).
 * - Winding fertile river channel cut smoothly below WATER_LEVEL
 * - Gentle habitable grassy terraces on both sides of the river
 * - Rolling hills and dramatic mountain peaks around the outer perimeter
 */
export function getTerrainHeight(x: number, z: number): number {
  const riverX = getRiverCenterX(z);
  const riverW = getRiverHalfWidth(z);
  const distToRiver = Math.abs(x - riverX);

  // Outer mountain rim factor (stronger near north/west/east borders)
  const edgeX = Math.max(0, (Math.abs(x) - 11.5) / 18.5);
  const edgeZ = Math.max(0, (-z - 7.5) / 22.0); // Dramatic northern alpine ridge
  const southRidge = Math.max(0, (z - 16.0) / 16.0) * 0.45;
  const rimFactor = Math.min(1.35, Math.sqrt(edgeX * edgeX + edgeZ * edgeZ) + southRidge);

  const macro = fbm(x * 0.085 + 3.1, z * 0.085 + 7.4, 4);
  const detail = fbm(x * 0.24 - 1.7, z * 0.24 + 2.2, 3);

  // Base gentle valley meadow height
  let h = 0.35 + (macro - 0.38) * 1.15 + (detail - 0.5) * 0.22;

  // Dramatic sculpted mountains around perimeter
  if (rimFactor > 0.01) {
    const ridgeNoise = Math.pow(fbm(x * 0.11 + 11.0, z * 0.11 - 4.0, 4), 1.35);
    h += rimFactor * rimFactor * (4.2 + ridgeNoise * 9.5);
  }

  // Smooth river channel carving
  const bankWidth = riverW + 4.2;
  if (distToRiver < bankWidth) {
    const t = Math.max(0, Math.min(1, (distToRiver - riverW * 0.55) / (bankWidth - riverW * 0.55)));
    const smooth = t * t * (3 - 2 * t);
    const riverbedY = WATER_LEVEL - 0.72 + (detail - 0.5) * 0.12;
    h = riverbedY * (1 - smooth) + h * smooth;
  }

  return h;
}

export function isWaterAtLocal(x: number, z: number): boolean {
  return getTerrainHeight(x, z) < WATER_LEVEL + 0.08;
}

/** Check that a point AND a surrounding circular margin are safely on dry, flat land. */
export function hasDryLandMargin(x: number, z: number, margin = 1.6): boolean {
  if (isWaterAtLocal(x, z) || getTerrainHeight(x, z) < WATER_LEVEL + 0.45) return false;
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
    const sx = x + Math.cos(a) * margin;
    const sz = z + Math.sin(a) * margin;
    if (isWaterAtLocal(sx, sz) || getTerrainHeight(sx, sz) < WATER_LEVEL + 0.25) return false;
  }
  return true;
}

/** Clamp local coordinate safely onto dry land inside the playable valley with bank margin. */
export function clampLocalToLand(
  targetX: number,
  targetZ: number,
  fallbackX = 0,
  fallbackZ = 0
): { x: number; z: number } {
  const maxCoord = TERRAIN_HALF - 4.5;
  const x = Math.max(-maxCoord, Math.min(maxCoord, targetX));
  const z = Math.max(-maxCoord, Math.min(maxCoord, targetZ));

  if (hasDryLandMargin(x, z, 1.5) && getTerrainHeight(x, z) < 5.2) {
    return { x: Number(x.toFixed(2)), z: Number(z.toFixed(2)) };
  }

  // Spiral push away from water, riverbanks, or steep mountain peaks
  for (const r of [1.4, 2.8, 4.2, 5.8, 7.2]) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
      const cx = Math.max(-maxCoord, Math.min(maxCoord, x + Math.cos(a) * r));
      const cz = Math.max(-maxCoord, Math.min(maxCoord, z + Math.sin(a) * r));
      if (hasDryLandMargin(cx, cz, 1.5) && getTerrainHeight(cx, cz) < 5.0) {
        return { x: Number(cx.toFixed(2)), z: Number(cz.toFixed(2)) };
      }
    }
  }
  return { x: Number(fallbackX.toFixed(2)), z: Number(fallbackZ.toFixed(2)) };
}

/** Curated local valley camp anchors well inland on lush flat terraces (never touching river). */
export const TRIBE_VALLEY_ANCHORS: Record<string, { x: number; z: number }> = {
  tribe_rift: { x: -12.5, z: 3.0 },
  tribe_meso: { x: 13.0, z: 2.5 },
  tribe_east: { x: -11.5, z: -7.5 },
  tribe_euro: { x: 12.2, z: -8.5 },
  tribe_indus: { x: -12.8, z: 12.5 },
  tribe_amer: { x: 13.2, z: 11.8 },
};

export function computeSettlementTier(
  completeBuildings: number,
  population: number,
  era: EraId
): SettlementTier {
  if (era >= 5 && completeBuildings >= 5) return '메가시티';
  if (era >= 4 || completeBuildings >= 5) return '산업 도시';
  if (era >= 2 || completeBuildings >= 3) return '성곽 도시';
  if (completeBuildings >= 1 || population >= 3) return '작은 마을';
  return '모닥불 캠프';
}

export const BUILDING_TYPE_META: Record<
  BuildingType,
  { labelKo: string; minEra: EraId; baseCostMaterial: number; baseProgressPerBuild: number; targetHeight: number }
> = {
  campfire: { labelKo: '모닥불 화덕', minEra: 0, baseCostMaterial: 2, baseProgressPerBuild: 50, targetHeight: 0.7 },
  hut: { labelKo: '원형 오두막', minEra: 0, baseCostMaterial: 4, baseProgressPerBuild: 36, targetHeight: 1.5 },
  farm: { labelKo: '계단식 농경지', minEra: 1, baseCostMaterial: 3, baseProgressPerBuild: 40, targetHeight: 0.45 },
  granary: { labelKo: '곡물 창고', minEra: 1, baseCostMaterial: 6, baseProgressPerBuild: 32, targetHeight: 1.9 },
  wall: { labelKo: '석조 성벽', minEra: 2, baseCostMaterial: 8, baseProgressPerBuild: 28, targetHeight: 2.1 },
  temple: { labelKo: '돌 신전', minEra: 2, baseCostMaterial: 10, baseProgressPerBuild: 26, targetHeight: 3.2 },
  house: { labelKo: '기와 가옥', minEra: 2, baseCostMaterial: 6, baseProgressPerBuild: 34, targetHeight: 2.0 },
  factory: { labelKo: '증기 공장', minEra: 4, baseCostMaterial: 12, baseProgressPerBuild: 25, targetHeight: 3.6 },
  skyscraper: { labelKo: '마천루 타워', minEra: 5, baseCostMaterial: 16, baseProgressPerBuild: 22, targetHeight: 7.4 },
  datacenter: { labelKo: 'AI 데이터센터 돔', minEra: 5, baseCostMaterial: 18, baseProgressPerBuild: 22, targetHeight: 3.4 },
};

export function pickBuildingTypeForEra(era: EraId, seq: number): BuildingType {
  if (era === 0) return seq % 3 === 0 ? 'campfire' : 'hut';
  if (era === 1) return (['hut', 'farm', 'granary'] as BuildingType[])[seq % 3];
  if (era === 2) return (['house', 'granary', 'wall', 'temple'] as BuildingType[])[seq % 4];
  if (era === 3) return (['house', 'temple', 'wall', 'granary'] as BuildingType[])[seq % 4];
  if (era === 4) return (['factory', 'house', 'wall', 'temple'] as BuildingType[])[seq % 4];
  return (['skyscraper', 'datacenter', 'skyscraper', 'house'] as BuildingType[])[seq % 4];
}

export const AI_SETTLEMENT_NAMES = [
  '여명강 터', '붉은돌 골짜기', '바람의 쉼터', '별빛 나루',
  '새벽 들판', '솔숲 마을', '청동 언덕', '구름 성채',
  '불꽃 마루', '은하수 항구', '노을 평원', '가이아 코어',
];
