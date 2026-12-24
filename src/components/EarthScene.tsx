import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Stars } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { classifyBiome, getLandPolygonsForCanvas, latLonToVector3 } from '@shared/geo';
import type { EraId } from '@shared/types';

export const EARTH_RADIUS = 2.15;

interface EarthSceneProps {
  era: EraId;
  dayNightSpeed: number;
  showClouds: boolean;
  showAtmosphere: boolean;
  lockTargetLatLon: { lat: number; lon: number } | null;
  autoRotate: boolean;
  children?: React.ReactNode;
}

function createProceduralEarthTextures(): {
  colorMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  cloudMap: THREE.CanvasTexture;
} {
  const width = 1024;
  const height = 512;

  const landCanvas = document.createElement('canvas');
  landCanvas.width = width;
  landCanvas.height = height;
  const lctx = landCanvas.getContext('2d')!;
  lctx.fillStyle = '#000000';
  lctx.fillRect(0, 0, width, height);

  // Draw crisp real-Earth landmass polygons from world-atlas onto an offscreen mask canvas
  const polygons = getLandPolygonsForCanvas();
  lctx.fillStyle = '#ffffff';
  for (const poly of polygons) {
    lctx.beginPath();
    poly.outer.forEach(([lon, lat], i) => {
      const x = ((lon + 180) / 360) * width;
      const y = ((90 - lat) / 180) * height;
      if (i === 0) lctx.moveTo(x, y);
      else lctx.lineTo(x, y);
    });
    lctx.closePath();
    for (const hole of poly.holes) {
      hole.forEach(([lon, lat], i) => {
        const x = ((lon + 180) / 360) * width;
        const y = ((90 - lat) / 180) * height;
        if (i === 0) lctx.moveTo(x, y);
        else lctx.lineTo(x, y);
      });
      lctx.closePath();
    }
    lctx.fill('evenodd');
  }

  const maskData = lctx.getImageData(0, 0, width, height).data;

  // Color + Bump canvases
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const cctx = colorCanvas.getContext('2d')!;
  const colorImg = cctx.createImageData(width, height);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bctx = bumpCanvas.getContext('2d')!;
  const bumpImg = bctx.createImageData(width, height);

  for (let y = 0; y < height; y++) {
    const lat = 90 - (y / height) * 180;
    for (let x = 0; x < width; x++) {
      const lon = (x / width) * 360 - 180;
      const idx = (y * width + x) * 4;
      const isLandPx = maskData[idx] > 128;

      // Subtle deterministic micro noise for natural texture
      const n =
        Math.sin(lon * 0.27 + lat * 0.43) * 0.5 +
        Math.cos(lon * 0.71 - lat * 0.59) * 0.35 +
        Math.sin(lat * 1.13 + lon * 0.19) * 0.15;

      let r = 8;
      let g = 28;
      let b = 62;
      let elev = 12;

      if (!isLandPx) {
        const absLat = Math.abs(lat);
        // Check shallow coastal halo by sampling neighbor pixels
        const leftIdx = (y * width + Math.max(0, x - 4)) * 4;
        const rightIdx = (y * width + Math.min(width - 1, x + 4)) * 4;
        const upIdx = (Math.max(0, y - 4) * width + x) * 4;
        const downIdx = (Math.min(height - 1, y + 4) * width + x) * 4;
        const nearCoast =
          maskData[leftIdx] > 128 ||
          maskData[rightIdx] > 128 ||
          maskData[upIdx] > 128 ||
          maskData[downIdx] > 128;

        if (nearCoast) {
          r = 18;
          g = 76;
          b = 122;
        } else if (absLat > 68) {
          r = 22;
          g = 62;
          b = 104;
        } else {
          const depth = Math.max(0, n * 8);
          r = 7 + depth * 0.5;
          g = 28 + depth;
          b = 64 + depth * 1.6;
        }
        elev = 8;
      } else {
        const biome = classifyBiome(lat, lon, true);
        switch (biome) {
          case 'ice':
            r = 216 + n * 10;
            g = 228 + n * 10;
            b = 240 + n * 8;
            elev = 140;
            break;
          case 'tundra':
            r = 112 + n * 14;
            g = 126 + n * 14;
            b = 108 + n * 10;
            elev = 110;
            break;
          case 'boreal':
            r = 46 + n * 12;
            g = 86 + n * 14;
            b = 58 + n * 10;
            elev = 118;
            break;
          case 'temperate_forest':
            r = 56 + n * 14;
            g = 114 + n * 18;
            b = 58 + n * 10;
            elev = 125;
            break;
          case 'grassland':
            r = 118 + n * 16;
            g = 132 + n * 14;
            b = 72 + n * 12;
            elev = 112;
            break;
          case 'desert':
            r = 188 + n * 16;
            g = 158 + n * 14;
            b = 108 + n * 12;
            elev = 122;
            break;
          case 'rainforest':
            r = 28 + n * 10;
            g = 94 + n * 16;
            b = 46 + n * 10;
            elev = 118;
            break;
          case 'mountain':
            r = 132 + n * 24;
            g = 126 + n * 20;
            b = 118 + n * 20;
            elev = 220 + n * 25;
            break;
          default:
            r = 68;
            g = 110;
            b = 64;
            elev = 115;
        }
      }

      colorImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      colorImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      colorImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      colorImg.data[idx + 3] = 255;

      const ev = Math.max(0, Math.min(255, Math.round(elev)));
      bumpImg.data[idx] = ev;
      bumpImg.data[idx + 1] = ev;
      bumpImg.data[idx + 2] = ev;
      bumpImg.data[idx + 3] = 255;
    }
  }

  cctx.putImageData(colorImg, 0, 0);
  bctx.putImageData(bumpImg, 0, 0);

  // Subtle crisp coastline stroke overlay
  cctx.strokeStyle = 'rgba(125, 211, 252, 0.22)';
  cctx.lineWidth = 1.0;
  for (const poly of polygons) {
    cctx.beginPath();
    poly.outer.forEach(([lon, lat], i) => {
      const x = ((lon + 180) / 360) * width;
      const y = ((90 - lat) / 180) * height;
      if (i === 0) cctx.moveTo(x, y);
      else cctx.lineTo(x, y);
    });
    cctx.closePath();
    cctx.stroke();
  }

  // Soft procedural clouds texture
  const cloudCanvas = document.createElement('canvas');
  cloudCanvas.width = 512;
  cloudCanvas.height = 256;
  const clctx = cloudCanvas.getContext('2d')!;
  clctx.clearRect(0, 0, 512, 256);
  for (let i = 0; i < 140; i++) {
    const cx = ((i * 73.1) % 512);
    const cy = 22 + ((i * 41.7) % 212);
    const rx = 18 + (i % 6) * 9;
    const ry = 6 + (i % 4) * 3;
    const grad = clctx.createRadialGradient(cx, cy, 1, cx, cy, rx);
    grad.addColorStop(0, 'rgba(241, 245, 249, 0.24)');
    grad.addColorStop(1, 'rgba(241, 245, 249, 0)');
    clctx.fillStyle = grad;
    clctx.beginPath();
    clctx.ellipse(cx, cy, rx, ry, (i % 5) * 0.2, 0, Math.PI * 2);
    clctx.fill();
  }

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  const cloudMap = new THREE.CanvasTexture(cloudCanvas);

  return { colorMap, bumpMap, cloudMap };
}

const ATMOSPHERE_VERTEX = `
  varying vec3 vNormal;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ATMOSPHERE_FRAGMENT = `
  varying vec3 vNormal;
  uniform vec3 uColor;
  void main() {
    float intensity = pow(0.66 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 3.2);
    gl_FragColor = vec4(uColor, clamp(intensity, 0.0, 0.85));
  }
`;

export function EarthScene({
  era,
  dayNightSpeed,
  showClouds,
  showAtmosphere,
  lockTargetLatLon,
  autoRotate,
  children,
}: EarthSceneProps) {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const cloudsRef = useRef<THREE.Mesh>(null);
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const sunAngleRef = useRef(0.6);

  const textures = useMemo(() => createProceduralEarthTextures(), []);

  useEffect(() => {
    return () => {
      textures.colorMap.dispose();
      textures.bumpMap.dispose();
      textures.cloudMap.dispose();
    };
  }, [textures]);

  const atmosphereColor = useMemo(() => {
    if (era >= 5) return new THREE.Color('#22d3ee');
    if (era === 4) return new THREE.Color('#7dd3fc');
    return new THREE.Color('#38bdf8');
  }, [era]);

  const atmosphereUniforms = useMemo(
    () => ({
      uColor: { value: atmosphereColor },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    atmosphereUniforms.uColor.value.copy(atmosphereColor);
  }, [atmosphereColor, atmosphereUniforms]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);

    if (cloudsRef.current) {
      cloudsRef.current.rotation.y += dt * 0.012;
    }

    if (sunRef.current && dayNightSpeed > 0) {
      sunAngleRef.current += dt * 0.14 * dayNightSpeed;
      sunRef.current.position.set(
        Math.cos(sunAngleRef.current) * 9,
        2.6,
        Math.sin(sunAngleRef.current) * 9
      );
    }

    if (lockTargetLatLon && controlsRef.current) {
      const [tx, ty, tz] = latLonToVector3(
        lockTargetLatLon.lat,
        lockTargetLatLon.lon,
        EARTH_RADIUS * 2.15
      );
      const desired = new THREE.Vector3(tx, ty, tz);
      camera.position.lerp(desired, 0.06);
      controlsRef.current.target.lerp(new THREE.Vector3(0, 0, 0), 0.1);
      controlsRef.current.update();
    }
  });

  return (
    <>
      <color attach="background" args={['#030712']} />
      <Stars radius={90} depth={50} count={3600} factor={3.2} saturation={0.1} fade speed={0.4} />

      <ambientLight intensity={0.42} color="#b9d4ff" />
      <hemisphereLight args={['#93c5fd', '#0f172a', 0.35]} />
      <directionalLight
        ref={sunRef}
        position={[7.5, 2.6, 5.2]}
        intensity={2.2}
        color="#fff6e5"
      />
      <directionalLight position={[-6, -3, -4]} intensity={0.35} color="#38bdf8" />

      {/* Core Earth Sphere */}
      <mesh receiveShadow castShadow>
        <sphereGeometry args={[EARTH_RADIUS, 96, 64]} />
        <meshStandardMaterial
          map={textures.colorMap}
          bumpMap={textures.bumpMap}
          bumpScale={0.045}
          roughness={0.78}
          metalness={0.08}
        />
      </mesh>

      {/* Subtle latitude/longitude grid wireframe for scientific globe feel */}
      <mesh>
        <sphereGeometry args={[EARTH_RADIUS + 0.008, 24, 12]} />
        <meshBasicMaterial color="#38bdf8" wireframe transparent opacity={0.045} />
      </mesh>

      {/* Translucent Cloud Layer */}
      {showClouds && (
        <mesh ref={cloudsRef}>
          <sphereGeometry args={[EARTH_RADIUS + 0.042, 64, 48]} />
          <meshStandardMaterial
            map={textures.cloudMap}
            transparent
            opacity={0.72}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* Atmospheric Scattering Fresnel Halo */}
      {showAtmosphere && (
        <mesh>
          <sphereGeometry args={[EARTH_RADIUS + 0.14, 64, 48]} />
          <shaderMaterial
            vertexShader={ATMOSPHERE_VERTEX}
            fragmentShader={ATMOSPHERE_FRAGMENT}
            uniforms={atmosphereUniforms}
            blending={THREE.AdditiveBlending}
            side={THREE.BackSide}
            transparent
            depthWrite={false}
          />
        </mesh>
      )}

      {/* All world entities mounted on Earth's surface */}
      {children}

      <OrbitControls
        ref={controlsRef}
        enablePan={false}
        enableDamping
        dampingFactor={0.06}
        minDistance={EARTH_RADIUS + 0.65}
        maxDistance={9.5}
        autoRotate={autoRotate && !lockTargetLatLon}
        autoRotateSpeed={0.32}
      />
    </>
  );
}
