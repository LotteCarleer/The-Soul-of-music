// Kleine animaties ("tweens") die je met await na elkaar kunt afspelen.
//
// Een tween laat een getal t in `duration` seconden van 0 naar 1 lopen en roept
// elke frame onUpdate(t) aan. Wat je met t doet, kies je zelf: een arm draaien,
// een plaat verschuiven, ...
//
// tween() geeft een Promise terug die klaar is als de animatie klaar is. Zo kun je:
//   await tweens.tween(1, (t) => ...);   // eerst dit
//   await tweens.tween(2, (t) => ...);   // dan dit
//   await Promise.all([a, b]);           // of twee tegelijk
export class Tweens {
  #running = [];

  tween(duration, onUpdate, ease = easeInOut) {
    return new Promise((resolve) => {
      this.#running.push({ duration, elapsed: 0, onUpdate, ease, resolve });
    });
  }

  // Elke frame aanroepen vanuit de animatielus.
  update(delta) {
    for (const tween of [...this.#running]) {
      tween.elapsed += delta;
      const t = tween.duration > 0 ? Math.min(1, tween.elapsed / tween.duration) : 1;
      tween.onUpdate(tween.ease(t));
      if (t === 1) {
        this.#running.splice(this.#running.indexOf(tween), 1);
        tween.resolve();
      }
    }
  }
}

// Traag beginnen, traag eindigen: voelt zachter dan een constante snelheid.
export const easeInOut = (t) => t * t * (3 - 2 * t);
// Snel beginnen, zacht uitlopen: goed voor iets dat "landt".
export const easeOut = (t) => 1 - Math.pow(1 - t, 3);
