import { Timer } from 'three/webgpu';

// De animatielus: roept elke frame alle update-functies aan en tekent daarna de scène
// via de render pipeline (scène + bloom, zie RenderPipeline.js).
// delta = seconden sinds de vorige frame, elapsed = seconden sinds de start.
export function startLoop(renderer, pipeline, updates = []) {
  const timer = new Timer();

  renderer.setAnimationLoop((timestamp) => {
    timer.update(timestamp);
    const delta = Math.min(timer.getDelta(), 0.1); // niet springen na een inactief tabblad
    const elapsed = timer.getElapsed();

    for (const update of updates) update(delta, elapsed);
    pipeline.render();
  });
}
