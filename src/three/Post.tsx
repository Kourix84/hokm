import { Bloom, EffectComposer, N8AO, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';

/**
 * Ultra only, loaded on demand. Soft shade where things touch, a glow on lanterns, stones and
 * gold, then the same film curve the other levels get from the renderer. Without that curve
 * everything bright, above all the cards, would burn out to white.
 */
export default function Post({ shade }: { shade: boolean }) {
  return (
    <EffectComposer multisampling={4}>
      {shade ? <N8AO halfRes aoRadius={0.9} distanceFalloff={0.6} intensity={2.2} quality="medium" color="#1c1408" /> : <></>}
      <Bloom luminanceThreshold={1.15} luminanceSmoothing={0.25} intensity={0.5} mipmapBlur />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.2} darkness={0.38} />
    </EffectComposer>
  );
}
