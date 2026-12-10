import { Quaternion, Vector3 } from 'three/webgpu';

const ARC = 1.2; // hoe hoog een plaat of hoes boogt tijdens het vliegen (eenheden)

const _position = new Vector3();
const _quaternion = new Quaternion();
const _scale = new Vector3();

// Het draaiboek als je een hoes kiest:
//   1. De plaat glijdt uit de hoes.
//   2. De plaat vliegt naar de draaitafel en komt traag op gang.
//   3. De lege hoes vliegt naar het open deksel.
//   4. De toonarm gaat naar de plaat en zakt erop.
// Lag er al een plaat? Dan gaat eerst de arm terug, vliegt de oude plaat terug
// in zijn hoes en gaat die hoes terug in de rij.
//
// Elke stap is een Promise (zie Tweens.js). Met await wacht je tot een stap klaar
// is; een stap starten zonder await laat hem tegelijk met de volgende lopen.
export class RecordChanger {
  constructor({ scene, tweens, recordPlayer, sleeveColumn }) {
    this.scene = scene;
    this.tweens = tweens;
    this.recordPlayer = recordPlayer;
    this.sleeveColumn = sleeveColumn;

    this.current = null; // de hoes die nu in het deksel staat
    this.busy = false; // tijdens een animatie negeren we nieuwe klikken
  }

  async select(sleeve) {
    if (this.busy || !this.recordPlayer.recordSpot) return; // bezig, of platenspeler nog niet geladen
    this.busy = true;

    try {
      const previous = this.current;
      this.current = sleeve;

      // De hoes uit de rij halen. Hij blijft zweven waar hij is; de rij schuift op.
      this.sleeveColumn.take(sleeve);
      this.scene.attach(sleeve.group);

      // 1. De plaat glijdt uit de hoes (zonder await: ondertussen ruimen we de oude plaat op).
      const slideOut = this.tweens.tween(1.0, (t) => sleeve.slideRecord(t));

      // Achteraan in de rij komt een plaats vrij: de vorige hoes komt terug,
      // of de eerste keer groeit er een hoes met een nieuw liedje.
      let backInColumn;
      if (previous) {
        await this.recordPlayer.parkArm(this.tweens);
        await this.#recordBackInSleeve(previous);
        backInColumn = this.sleeveColumn.add(previous);
      } else {
        backInColumn = this.sleeveColumn.addNew();
      }
      await slideOut;

      // 2. De plaat vliegt naar de draaitafel en begint traag te draaien.
      await this.#fly(sleeve.record, this.recordPlayer.recordSpot, 1.6);
      this.recordPlayer.setRecord(sleeve.record);

      // 3. De lege hoes gaat in het deksel staan.
      await this.#fly(sleeve.group, this.recordPlayer.lidSpot, 1.4);

      // 4. De arm gaat naar de plaat.
      await this.recordPlayer.lowerArm(this.tweens);
      await backInColumn;
    } finally {
      this.busy = false;
    }
  }

  // De oude plaat stopt met draaien, vliegt naar zijn hoes in het deksel en schuift erin.
  async #recordBackInSleeve(sleeve) {
    this.recordPlayer.setRecord(null);
    const spot = sleeve.recordFreeSpot();
    await this.#fly(sleeve.record, spot, 1.4);
    spot.removeFromParent();
    sleeve.takeBackRecord(); // terug in de hoes-groep, nog helemaal uit de hoes
    await this.tweens.tween(0.8, (t) => sleeve.slideRecord(1 - t));
  }

  // Laat een object in een boog naar een spot vliegen (een leeg Object3D, zie RecordPlayer).
  // Onderweg hangt het aan de scène; bij aankomst hangt het aan de spot, op precies
  // dezelfde plek, draaistand en grootte. De spot mag bewegen (de speler schommelt):
  // we kijken elke frame opnieuw waar hij is.
  async #fly(object, spot, duration) {
    this.scene.attach(object); // loskoppelen, zonder dat het verspringt
    const fromPosition = object.position.clone();
    const fromQuaternion = object.quaternion.clone();
    const fromScale = object.scale.clone();

    await this.tweens.tween(duration, (t) => {
      spot.updateWorldMatrix(true, false);
      spot.matrixWorld.decompose(_position, _quaternion, _scale);
      object.position.lerpVectors(fromPosition, _position, t);
      object.position.y += Math.sin(Math.PI * t) * ARC; // boog: in het midden het hoogst
      object.quaternion.slerpQuaternions(fromQuaternion, _quaternion, t);
      object.scale.lerpVectors(fromScale, _scale, t);
    });

    spot.add(object);
    object.position.set(0, 0, 0);
    object.quaternion.identity();
    object.scale.setScalar(1);
  }
}
