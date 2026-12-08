import { RenderPipeline } from 'three/webgpu';
import { float, mrt, output, pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

const BLOOM_STRENGTH = 0.9; // hoe fel de gloed is
const BLOOM_RADIUS = 0.6; // hoe ver de gloed uitwaaiert (0 tot 1)
const BLOOM_THRESHOLD = 0; // alles wat mag gloeien, gloeit (de selectie gebeurt via bloomIntensity)

// Tekent de scène met een "bloom": felle dingen lekken zacht licht naar hun omgeving.
//
// Selectieve bloom: niet alles mag gloeien, alleen de noten. Daarom schrijft de
// scène twee plaatjes tegelijk weg (MRT = Multiple Render Targets):
//   1. output:         de gewone kleur van elke pixel
//   2. bloomIntensity: hoeveel die pixel mag gloeien (standaard 0)
// Een materiaal met `mrtNode: mrt({ bloomIntensity: float(1) })` (zoals de noten)
// zet zijn pixels op 1. We vermenigvuldigen kleur × bloomIntensity: wat overblijft
// zijn alleen de noten. Die laten we vervagen (bloom) en tellen we op bij het beeld.
export function createRenderPipeline(renderer, scene, camera) {
  const scenePass = pass(scene, camera);
  scenePass.setMRT(mrt({ output, bloomIntensity: float(0) }));

  const color = scenePass.getTextureNode('output');
  const glowAmount = scenePass.getTextureNode('bloomIntensity').r;
  const glow = bloom(color.mul(glowAmount), BLOOM_STRENGTH, BLOOM_RADIUS, BLOOM_THRESHOLD);

  const pipeline = new RenderPipeline(renderer);
  pipeline.outputNode = color.add(glow);
  return pipeline;
}
