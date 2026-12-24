import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import countriesAtlas from 'world-atlas/countries-110m.json';

type LonLat = [number, number];
type Ring = LonLat[];
type PolygonCoords = Ring[];

interface IndexedPolygon {
  bbox: [number, number, number, number]; // minLon, minLat, maxLon, maxLat
  outer: Ring;
  holes: Ring[];
}

// Convert world-atlas TopoJSON land object into GeoJSON polygons once at module load
let cachedPolygons: IndexedPolygon[] | null = null;

function computeBBox(ring: Ring): [number, number, number, number] {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [lon, lat] = ring[i];
    if (lon < minLon) minLon = lon;
    if (lat < minLat) minLat = lat;
    if (lon > maxLon) maxLon = lon;
    if (lat > maxLat) maxLat = lat;
  }
  return [minLon, minLat, maxLon, maxLat];
}

function getLandPolygons(): IndexedPolygon[] {
  if (cachedPolygons) return cachedPolygons;

  const topology = countriesAtlas as unknown as Topology<{ land: GeometryCollection }>;
  const landGeo = feature(topology, topology.objects.land);
  const polygons: IndexedPolygon[] = [];

  const pushPolygon = (coords: PolygonCoords) => {
    if (!coords || coords.length === 0) return;
    const outer = coords[0] as Ring;
    if (outer.length < 3) return;
    const holes = coords.slice(1) as Ring[];
    polygons.push({
      bbox: computeBBox(outer),
      outer,
      holes,
    });
  };

  const handleGeometry = (geom: { type: string; coordinates?: unknown }) => {
    if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
      pushPolygon(geom.coordinates as PolygonCoords);
    } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      for (const poly of geom.coordinates as PolygonCoords[]) {
        pushPolygon(poly);
      }
    }
  };

  if (landGeo.type === 'FeatureCollection') {
    for (const f of landGeo.features) {
      if (f.geometry) handleGeometry(f.geometry);
    }
  } else {
    const singleFeature = landGeo as unknown as { type: string; geometry?: { type: string; coordinates?: unknown } };
    if (singleFeature.type === 'Feature' && singleFeature.geometry) {
      handleGeometry(singleFeature.geometry);
    }
  }

  cachedPolygons = polygons;
  return polygons;
}

function pointInRing(lon: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];

    // Guard against antimeridian jump edges (e.g. Chukotka/Antarctica)
    if (Math.abs(xi - xj) > 180) continue;

    const intersect =
      yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function normalizeLon(lon: number): number {
  let l = lon;
  while (l > 180) l -= 360;
  while (l < -180) l += 360;
  return l;
}

export function clampLat(lat: number): number {
  return Math.max(-85, Math.min(85, lat));
}

/**
 * Accurate land/ocean mask backed by world-atlas countries-110m TopoJSON.
 * Shared between backend (Durable Object) and frontend (3D Earth texture & validation).
 */
export function isLand(lat: number, lon: number): boolean {
  const nLat = clampLat(lat);
  const nLon = normalizeLon(lon);
  if (nLat <= -62) {
    // Antarctica rough southern landmass check via polygons as well
  }

  const polygons = getLandPolygons();
  for (let i = 0; i < polygons.length; i++) {
    const poly = polygons[i];
    const [minLon, minLat, maxLon, maxLat] = poly.bbox;
    if (nLat < minLat || nLat > maxLat) continue;
    // If bbox spans almost entire globe (antimeridian polygon), skip strict lon bbox
    if (maxLon - minLon < 300 && (nLon < minLon || nLon > maxLon)) continue;

    if (pointInRing(nLon, nLat, poly.outer)) {
      let inHole = false;
      for (let h = 0; h < poly.holes.length; h++) {
        if (pointInRing(nLon, nLat, poly.holes[h])) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return true;
    }
  }
  return false;
}

/**
 * Ensure a moved coordinate stays on land. If candidate is ocean,
 * try small spiral offsets around the target, otherwise revert to fallback.
 */
export function clampToLand(
  targetLat: number,
  targetLon: number,
  fallbackLat: number,
  fallbackLon: number
): { lat: number; lon: number } {
  const lat = clampLat(targetLat);
  const lon = normalizeLon(targetLon);
  if (isLand(lat, lon)) {
    return { lat, lon };
  }

  // Only attempt local axis sliding / spiral search when the target is close to fallback
  const dLat = Math.abs(lat - fallbackLat);
  const dLon = Math.min(Math.abs(lon - fallbackLon), 360 - Math.abs(lon - fallbackLon));
  if (dLat > 3 || dLon > 3) {
    return { lat: fallbackLat, lon: fallbackLon };
  }

  // Try sliding along lat only or lon only
  if (isLand(lat, fallbackLon)) return { lat, lon: fallbackLon };
  if (isLand(fallbackLat, lon)) return { lat: fallbackLat, lon };

  // Spiral search within ~2 degrees
  for (const r of [0.35, 0.75, 1.3, 2.0]) {
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
      const cLat = clampLat(lat + Math.sin(angle) * r);
      const cLon = normalizeLon(lon + Math.cos(angle) * r);
      if (isLand(cLat, cLon)) return { lat: cLat, lon: cLon };
    }
  }

  return { lat: fallbackLat, lon: fallbackLon };
}

export function getContinentName(lat: number, lon: number): string {
  const nLon = normalizeLon(lon);
  if (lat < -60) return '남극';
  if (nLon < -30) {
    return lat >= 12 ? '북아메리카' : '남아메리카';
  }
  if (nLon >= -20 && nLon <= 55 && lat <= 35 && lat >= -38) {
    if (nLon >= 35 && lat >= 12) return '중동/동아프리카';
    return '아프리카';
  }
  if (nLon >= -12 && nLon <= 42 && lat > 35) return '유럽';
  if (nLon > 35 && nLon <= 62 && lat >= 12 && lat <= 42) return '서아시아';
  if (nLon > 110 && lat < -10) return '오세아니아';
  if (nLon >= 62 && lat >= 5 && lat <= 75) return '아시아';
  return '유라시아';
}

export type BiomeType =
  | 'ocean_deep'
  | 'ocean_shallow'
  | 'ice'
  | 'tundra'
  | 'boreal'
  | 'temperate_forest'
  | 'grassland'
  | 'desert'
  | 'rainforest'
  | 'mountain';

export function classifyBiome(lat: number, lon: number, landKnown?: boolean): BiomeType {
  const land = landKnown ?? isLand(lat, lon);
  const absLat = Math.abs(lat);
  if (!land) {
    return absLat > 65 ? 'ocean_shallow' : 'ocean_deep';
  }
  if (absLat > 67 || (lat > 62 && lon > -55 && lon < -18)) return 'ice';
  if (absLat > 58) return 'tundra';

  // Approximate mountain belts (Himalayas, Andes, Rockies, Alps)
  const inHimalaya = lat >= 27 && lat <= 36 && lon >= 73 && lon <= 102;
  const inAndes = lat >= -50 && lat <= 8 && lon >= -76 && lon <= -66;
  const inRockies = lat >= 32 && lat <= 60 && lon >= -122 && lon <= -104;
  const inAlps = lat >= 44 && lat <= 48 && lon >= 6 && lon <= 16;
  if (inHimalaya || inAndes || inRockies || inAlps) return 'mountain';

  // Sahara, Arabian, Gobi, Australian Outback
  const inSahara = lat >= 16 && lat <= 32 && lon >= -16 && lon <= 35;
  const inArabia = lat >= 16 && lat <= 32 && lon >= 36 && lon <= 58;
  const inGobi = lat >= 37 && lat <= 46 && lon >= 88 && lon <= 116;
  const inOutback = lat >= -30 && lat <= -19 && lon >= 118 && lon <= 142;
  const inSouthwestUS = lat >= 24 && lat <= 37 && lon >= -117 && lon <= -103;
  if (inSahara || inArabia || inGobi || inOutback || inSouthwestUS) return 'desert';

  if (absLat < 18) return 'rainforest';
  if (absLat >= 18 && absLat < 30) return 'grassland';
  if (absLat >= 30 && absLat < 50) return 'temperate_forest';
  return 'boreal';
}

/**
 * Convert geographic (lat, lon) in degrees to Three.js Sphere (right-handed Y-up) Cartesian coordinates.
 * Matches standard Equirectangular CanvasTexture UV mapping on Three.js SphereGeometry:
 *   phi = (90 - lat) * deg2rad
 *   theta = (lon + 180) * deg2rad
 */
export function latLonToVector3(
  lat: number,
  lon: number,
  radius: number
): [number, number, number] {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lon + 180) * Math.PI) / 180;
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return [x, y, z];
}

export interface InitialSpawnSite {
  id: string;
  name: string;
  tribeId: string;
  lat: number;
  lon: number;
  traits: string[];
  partnerHint?: string;
}

/**
 * 12 curated Paleolithic spawn sites located strictly on habitable continents (verified by isLand).
 */
export const INITIAL_SPAWN_SITES: InitialSpawnSite[] = [
  // East Africa (Rift Valley)
  { id: 'ag_001', name: '아라', tribeId: 'tribe_rift', lat: 0.4, lon: 36.2, traits: ['호기심', '시인', '협력적'] },
  { id: 'ag_002', name: '테오', tribeId: 'tribe_rift', lat: 1.2, lon: 37.5, traits: ['발명가', '차분함', '관찰력'] },
  // Mesopotamia
  { id: 'ag_003', name: '닌', tribeId: 'tribe_meso', lat: 33.1, lon: 44.3, traits: ['이야기꾼', '낭만적', '지도력'] },
  { id: 'ag_004', name: '에단', tribeId: 'tribe_meso', lat: 34.4, lon: 43.2, traits: ['석공', '끈기', '탐험가'] },
  // East Asia (Yellow River / Korea)
  { id: 'ag_005', name: '하린', tribeId: 'tribe_east', lat: 36.5, lon: 127.4, traits: ['음악가', '다정함', '지혜로움'] },
  { id: 'ag_006', name: '도윤', tribeId: 'tribe_east', lat: 34.8, lon: 113.6, traits: ['사냥꾼', '분석적', '창의적'] },
  // Europe
  { id: 'ag_007', name: '미라', tribeId: 'tribe_euro', lat: 46.2, lon: 9.8, traits: ['화가', '섬세함', '모험가'] },
  { id: 'ag_008', name: '루카', tribeId: 'tribe_euro', lat: 48.1, lon: 11.5, traits: ['불지기', '유머러스', '낙관적'] },
  // South Asia (Indus/Ganges)
  { id: 'ag_009', name: '카야', tribeId: 'tribe_indus', lat: 26.8, lon: 80.9, traits: ['철학자', '온화함', '기억력'] },
  { id: 'ag_010', name: '아르준', tribeId: 'tribe_indus', lat: 28.4, lon: 77.2, traits: ['설계자', '용감함', '호기심'] },
  // Americas
  { id: 'ag_011', name: '솔라', tribeId: 'tribe_amer', lat: 19.4, lon: -99.1, traits: ['천문학자', '열정적', '시인'] },
  { id: 'ag_012', name: '카이', tribeId: 'tribe_amer', lat: -13.5, lon: -71.9, traits: ['산악인', '협동심', '실용적'] },
];

export const TRIBE_INFO: Record<string, { name: string; color: string }> = {
  tribe_rift: { name: '동아프리카 리프트 부족', color: '#f97316' },
  tribe_meso: { name: '메소포타미아 강가 부족', color: '#eab308' },
  tribe_east: { name: '동아시아 황하·한반도 부족', color: '#22c55e' },
  tribe_euro: { name: '알프스 계곡 부족', color: '#38bdf8' },
  tribe_indus: { name: '인더스-갠지스 부족', color: '#a855f7' },
  tribe_amer: { name: '안데스·메소아메리카 부족', color: '#f43f5e' },
};

export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getLandPolygonsForCanvas(): Array<{ outer: Ring; holes: Ring[] }> {
  return getLandPolygons().map((p) => ({ outer: p.outer, holes: p.holes }));
}
