import { useThree } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { Component, type ReactNode, useEffect, useState } from 'react';

import type { RenderQuality } from '../sims/visual-helpers';

class EffectsErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function SelectiveBloom({ intensity = 0.55, luminanceThreshold = 1.0 }: { intensity?: number; luminanceThreshold?: number }) {
  const gl = useThree((s) => s.gl);
  const [ok, setOk] = useState(false);

  useEffect(() => {
    setOk(Boolean(gl?.capabilities?.isWebGL2));
  }, [gl]);

  if (!ok) return null;
  return (
    <EffectsErrorBoundary>
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur luminanceThreshold={luminanceThreshold} intensity={intensity} radius={0.65} />
      </EffectComposer>
    </EffectsErrorBoundary>
  );
}

/**
 * Opt-in selective bloom postprocessing wrapper. Renders nothing in `standard` mode
 * and gracefully falls back if WebGL2 or postprocessing effects are unavailable.
 */
export function PostEffects({
  quality,
  intensity = 0.55,
  luminanceThreshold = 1.0,
}: {
  quality: RenderQuality;
  intensity?: number;
  luminanceThreshold?: number;
}) {
  if (quality !== 'high') return null;
  return <SelectiveBloom intensity={intensity} luminanceThreshold={luminanceThreshold} />;
}
