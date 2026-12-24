import React, { Suspense, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';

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

function ClonedGlb({ url, scale = 1, position = [0, 0, 0] as [number, number, number] }: {
  url: string;
  scale?: number;
  position?: [number, number, number];
}) {
  const { scene } = useGLTF(url);
  const cloned = useMemo(() => {
    const c = scene.clone(true);
    c.traverse((obj) => {
      if ('castShadow' in obj) {
        (obj as { castShadow: boolean }).castShadow = true;
      }
      if ('receiveShadow' in obj) {
        (obj as { receiveShadow: boolean }).receiveShadow = true;
      }
    });
    return c;
  }, [scene]);

  return <primitive object={cloned} scale={scale} position={position} />;
}

export function SafeGlbModel({
  url,
  scale = 1,
  position = [0, 0, 0],
  fallback,
}: {
  url: string;
  scale?: number;
  position?: [number, number, number];
  fallback: React.ReactNode;
}) {
  return (
    <GlbErrorBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <ClonedGlb url={url} scale={scale} position={position} />
      </Suspense>
    </GlbErrorBoundary>
  );
}
