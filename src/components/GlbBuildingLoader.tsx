import React, { Suspense, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

class GlbErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

/**
 * Automatically normalizes any Sketchfab GLB using THREE.Box3 so it is:
 * - Centered on X/Z
 * - Grounded cleanly at Y = 0
 * - Scaled to an exact targetHeight (prevents invisible tiny/huge FBX exports!)
 */
function ClonedGlb({
  url,
  scale = 1,
  targetHeight,
  position = [0, 0, 0] as [number, number, number],
}: {
  url: string;
  scale?: number;
  targetHeight?: number;
  position?: [number, number, number];
}) {
  const { scene } = useGLTF(url);

  const normalized = useMemo(() => {
    const wrapper = new THREE.Group();
    const cloned = scene.clone(true);
    cloned.traverse((obj) => {
      if ('castShadow' in obj) (obj as { castShadow: boolean }).castShadow = true;
      if ('receiveShadow' in obj) (obj as { receiveShadow: boolean }).receiveShadow = true;
    });

    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const fitScale = targetHeight ? targetHeight / size.y || targetHeight / maxDim : scale;

    cloned.position.set(-center.x, -box.min.y, -center.z);
    wrapper.add(cloned);
    wrapper.scale.setScalar(fitScale);
    return wrapper;
  }, [scene, scale, targetHeight]);

  return <primitive object={normalized} position={position} />;
}

export function SafeGlbModel({
  url,
  scale = 1,
  targetHeight,
  position = [0, 0, 0],
  fallback,
}: {
  url: string;
  scale?: number;
  targetHeight?: number;
  position?: [number, number, number];
  fallback: React.ReactNode;
}) {
  return (
    <GlbErrorBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <ClonedGlb url={url} scale={scale} targetHeight={targetHeight} position={position} />
      </Suspense>
    </GlbErrorBoundary>
  );
}
