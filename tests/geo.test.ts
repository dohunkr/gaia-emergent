import { describe, expect, it } from 'vitest';
import {
  INITIAL_SPAWN_SITES,
  clampToLand,
  getContinentName,
  isLand,
} from '../shared/geo';

describe('shared/geo (world-atlas countries-110m)', () => {
  it('detects major continental land points accurately', () => {
    // Seoul / Korean Peninsula
    expect(isLand(37.5, 127.0)).toBe(true);
    // East Africa (Nairobi)
    expect(isLand(-1.3, 36.8)).toBe(true);
    // Europe (Paris)
    expect(isLand(48.8, 2.3)).toBe(true);
    // North America (Kansas City)
    expect(isLand(39.1, -94.6)).toBe(true);
    // South America (Cusco)
    expect(isLand(-13.5, -71.9)).toBe(true);
    // Australia center
    expect(isLand(-25.0, 134.0)).toBe(true);
  });

  it('detects major ocean points accurately', () => {
    // Central Pacific Ocean
    expect(isLand(0, -150)).toBe(false);
    // Mid-Atlantic Ocean
    expect(isLand(25, -45)).toBe(false);
    // Indian Ocean
    expect(isLand(-20, 75)).toBe(false);
    // Southern Ocean
    expect(isLand(-55, 10)).toBe(false);
  });

  it('places every initial Paleolithic spawn site strictly on land', () => {
    expect(INITIAL_SPAWN_SITES.length).toBe(12);
    for (const site of INITIAL_SPAWN_SITES) {
      expect(isLand(site.lat, site.lon), `${site.name} (${site.lat}, ${site.lon})`).toBe(true);
    }
  });

  it('clamps ocean movement back onto land', () => {
    const clamped = clampToLand(0, -150, 0.4, 36.2);
    expect(isLand(clamped.lat, clamped.lon)).toBe(true);
    expect(clamped.lat).toBe(0.4);
    expect(clamped.lon).toBe(36.2);
  });

  it('classifies continent labels', () => {
    expect(getContinentName(36.5, 127.4)).toBe('아시아');
    expect(getContinentName(46.2, 9.8)).toBe('유럽');
    expect(getContinentName(19.4, -99.1)).toBe('북아메리카');
  });
});
