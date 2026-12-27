import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';

/** Ultra only: bloom on lanterns, stones and gold, plus a light vignette. Loaded on demand. */
export default function Post() {
  return (
    <EffectComposer multisampling={4}>
      <Bloom luminanceThreshold={0.95} luminanceSmoothing={0.2} intensity={0.55} mipmapBlur />
      <Vignette offset={0.25} darkness={0.55} />
    </EffectComposer>
  );
}
