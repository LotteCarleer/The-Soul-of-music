import * as THREE from 'three/webgpu';
import { color, float } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RecordSleeve } from './RecordSleeve.js';

// Het model is in meters (ongeveer 0.47 m breed). In onze scène is 1 eenheid = 10 cm,
// dus vermenigvuldigen we de schaal met 10.
const UNITS_PER_METER = 10;

// Draaistand (in radialen). 0.82 ≈ 47 graden naar je toe gekanteld, 0.12 ≈ 7 graden opzij.
const TILT_X = 0.82;
const TURN_Y = 0.12;

// Zachte schommeling: hoe ver (radialen) en hoe snel. Zet SWAY op false voor een stilstaande platenspeler.
const SWAY = true;
const SWAY_AMOUNT = 0.05;
const SWAY_SPEED = 0.25;

// Bewegende onderdelen in het model.
const PLATTER_SPEED = 3.49; // radialen per seconde = 33⅓ toeren per minuut
const ARM_REST = 1.571; // toonarm in rust (1.05 = begin van de plaat, 0.72 = einde)
const ARM_PLAY = 1.05; // toonarm boven het begin van de plaat
const ARM_END = 0.72; // toonarm aan het einde van de plaat
const SIDE_DURATION = 240; // seconden om van het begin naar het einde van de plaat te schuiven
const ARM_LIFT = -0.1; // hoe ver de arm omhoog gaat (radialen, negatief = omhoog)
const LID_OPEN = -1.68; // deksel open

// De plaat op de speler: 2.6 eenheden breed in het model (net zo groot als de
// plaat in vintage-platenspeler.glb). Het plaatmodel is 0.3 breed, dus × 8.67.
const RECORD_SCALE = 2.6 / 0.3;
const RECORD_LIFT = 0.01; // net boven het plateau, anders zakt hij erin
const SPIN_UP_TIME = 1.5; // hoe traag de plaat op gang komt (seconden, groter = trager)

// De hoes in het open deksel: tegen de binnenkant (y) en onderaan, bij het scharnier (z).
const LID_SLEEVE_Y = 0.71;
const LID_SLEEVE_Z = 1.55;

export class RecordPlayer {
  constructor() {
    // De houder. Hierop zetten we plek, schaal en draaistand.
    this.group = new THREE.Group();
    this.group.rotation.set(TILT_X, TURN_Y, 0); // Euler XYZ (de standaard in three.js)

    // Een zacht lila licht, schuin boven en vóór de platenspeler.
    // Het staat los van de houder, zodat het niet mee-schaalt; fitToScreen zet het op zijn plek.
    this.light = new THREE.PointLight(0xd9b8ff, 30, 0, 2);

    this.leftPosition = new THREE.Vector3(); // fitToScreen vult deze twee in
    this.centerPosition = new THREE.Vector3();
    this.centered = 0; // 0 = links, 1 = in het midden
    this.leftSize = 1; // grootte links en in het midden
    this.centerSize = 1;
    this.size = 1; // grootte nu (ertussen tijdens het schuiven)
    this.playing = false; // ligt de naald op de plaat?

    this.record = null; // de plaat die nu op de speler ligt
    this.recordSpeed = 0; // hoe snel die plaat nu draait (radialen per seconde)
  }

  async load(url = '/model/vintage-platenspeler-zonder-plaat.glb') {
    const gltf = await new GLTFLoader().loadAsync(url);
    const model = gltf.scene;

    this.#makeLacquerGlossy(model);

    // Onderdelen opzoeken op hun naam in het GLB-bestand.
    // - Plateau: de draaitafel. Draait rond zijn y-as.
    // - Plaat_Positie: een leeg punt waar een plaat hoort te liggen.
    // - Toonarm_Draaipunt: draait de arm opzij (y-as), van de steun naar de plaat.
    // - Toonarm_Lift: daarin hangt de arm; kantelen rond de z-as tilt hem op of laat hem zakken.
    // - Deksel_Scharnier: het deksel, open gekanteld rond de x-as.
    this.platter = model.getObjectByName('Plateau');
    this.arm = model.getObjectByName('Toonarm_Draaipunt');
    this.armLift = model.getObjectByName('Toonarm_Lift');
    const lid = model.getObjectByName('Deksel_Scharnier');
    this.arm.rotation.y = ARM_REST;
    this.armDown = this.armLift.rotation.z; // zo ligt de naald precies op de plaat
    lid.rotation.x = LID_OPEN;

    // Lege punten ("spots") waar een plaat of hoes naartoe vliegt.
    // Een plaat die er landt, krijgt precies de plek, draaistand en grootte van de spot.
    this.recordSpot = new THREE.Object3D();
    this.recordSpot.position.y = RECORD_LIFT;
    this.recordSpot.scale.setScalar(RECORD_SCALE);
    model.getObjectByName('Plaat_Positie').add(this.recordSpot);

    // De hoes staat rechtop in het deksel, voorkant naar buiten (x 90° gekanteld)
    // en even groot als de plaat op de speler.
    this.lidSpot = new THREE.Object3D();
    this.lidSpot.position.set(0, LID_SLEEVE_Y, LID_SLEEVE_Z);
    this.lidSpot.rotation.x = Math.PI / 2;
    this.lidSpot.scale.setScalar(RECORD_SCALE / RecordSleeve.MODEL_SCALE);
    lid.add(this.lidSpot);

    this.group.add(model);
    return this;
  }

  // Het materiaal "Zwart lak" vervangen door een TSL-materiaal met een extra
  // glanslaag (clearcoat): zo vangt het het paarse licht mooi op.
  #makeLacquerGlossy(model) {
    const lacquer = new THREE.MeshPhysicalNodeMaterial();
    lacquer.colorNode = color(0x060508); // bijna zwart, met een vleugje paars
    lacquer.metalnessNode = float(0.0); // lak is geen metaal
    lacquer.roughnessNode = float(0.15); // laag = glad = scherpe reflecties
    lacquer.clearcoat = 1.0;
    lacquer.clearcoatRoughness = 0.04;

    model.traverse((child) => {
      if (child.isMesh && child.material?.name === 'Zwart lak') {
        child.material = lacquer;
      }
    });
  }

  // Grootte en plek uitrekenen voor deze camera en deze schermgrootte.
  // Opnieuw aanroepen als het venster verandert.
  fitToScreen(camera) {
    // Hoeveel zie je op diepte z = 0? De camera staat op afstand 13 en kijkt
    // met een hoek van 38 graden (verticaal). De helft daarvan (19°) en wat
    // driehoeksmeetkunde geeft de zichtbare hoogte: 2 × 13 × tan(19°) ≈ 8.953.
    const distance = camera.position.z;
    const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
    const visH = 2 * distance * Math.tan(halfFov);
    const visW = visH * camera.aspect;

    // Twee plekken: links (het begin) en in het midden (tijdens de cover flow).
    // this.centered zegt waar hij nu staat: 0 = links, 1 = midden, ertussen = onderweg.
    let s;
    if (camera.aspect >= 0.9) {
      // Liggend scherm: zo groot mogelijk, maar het moet passen in hoogte én breedte.
      s = Math.min(visH / 5.9, visW / 8.6);
      this.leftPosition.set(-0.17 * visW, -1.15 * s, 0); // -1.15: hoe lager dit getal, hoe lager hij staat
      // In het midden iets kleiner, zodat er links en rechts meer hoezen naast passen.
      this.centerSize = Math.min(visH / 6.4, visW / 12);
      this.centerPosition.set(0, -1.25 * this.centerSize, 0);
    } else {
      // Staand scherm (telefoon): kleiner en hoger in beeld.
      s = Math.min(visW / 5, visH / 11);
      this.leftPosition.set(-0.1 * visW, 0.14 * visH, 0);
      this.centerSize = s;
      this.centerPosition.set(0, 0.14 * visH, 0);
    }
    this.leftSize = s;
    this.#applyPosition();
  }

  // Zacht van links naar het midden schuiven (de cover flow start).
  moveToCenter(tweens, duration = 1.6) {
    const from = this.centered;
    return tweens.tween(duration, (t) => {
      this.centered = from + (1 - from) * t;
      this.#applyPosition();
    });
  }

  // Plek en grootte tussen links en midden, volgens this.centered. Het licht verhuist mee.
  #applyPosition() {
    this.group.position.lerpVectors(this.leftPosition, this.centerPosition, this.centered);
    const s = (this.size = this.leftSize + (this.centerSize - this.leftSize) * this.centered);
    this.group.scale.setScalar(s * UNITS_PER_METER);
    // Het licht: boven en vóór de platenspeler, op een afstand die meegroeit.
    this.light.position.copy(this.group.position).add(new THREE.Vector3(0.5 * s, 2 * s, 2.5 * s));
  }

  // Een plaat is geland: vanaf nu draait hij mee, eerst traag.
  setRecord(record) {
    this.record = record;
    this.recordSpeed = 0;
  }

  // Arm van de steun naar de plaat: omhoog, opzij, zacht zakken.
  async lowerArm(tweens) {
    await this.#moveArm(tweens, 0.5, { lift: this.armDown + ARM_LIFT });
    await this.#moveArm(tweens, 1.4, { swing: ARM_PLAY });
    await this.#moveArm(tweens, 0.9, { lift: this.armDown });
    this.playing = true; // vanaf nu schuift de arm traag naar het einde van de plaat (zie update)
  }

  // Arm terug naar de steun: omhoog, opzij, neerleggen.
  async parkArm(tweens) {
    this.playing = false;
    await this.#moveArm(tweens, 0.4, { lift: this.armDown + ARM_LIFT });
    await this.#moveArm(tweens, 1.0, { swing: ARM_REST });
    await this.#moveArm(tweens, 0.4, { lift: this.armDown });
  }

  // Draait de arm opzij (swing) en/of op en neer (lift), van waar hij nu staat.
  #moveArm(tweens, duration, { swing = this.arm.rotation.y, lift = this.armLift.rotation.z }) {
    const fromSwing = this.arm.rotation.y;
    const fromLift = this.armLift.rotation.z;
    return tweens.tween(duration, (t) => {
      this.arm.rotation.y = fromSwing + (swing - fromSwing) * t;
      this.armLift.rotation.z = fromLift + (lift - fromLift) * t;
    });
  }

  // Elke frame: het plateau draait, de plaat komt op gang, en de hele platenspeler schommelt zacht.
  update(delta, elapsed) {
    if (this.platter) this.platter.rotation.y += PLATTER_SPEED * delta;
    if (this.record) {
      // De plaat wordt door het plateau meegesleept: zijn snelheid groeit zacht naar die van het plateau.
      this.recordSpeed += (PLATTER_SPEED - this.recordSpeed) * (1 - Math.exp(-delta / SPIN_UP_TIME));
      this.record.rotation.y += this.recordSpeed * delta;
    }
    if (this.playing) {
      // De naald volgt de groef: in SIDE_DURATION seconden van het begin naar het einde.
      const step = ((ARM_PLAY - ARM_END) / SIDE_DURATION) * delta;
      this.arm.rotation.y = Math.max(ARM_END, this.arm.rotation.y - step);
    }

    // Links staat hij 7 graden opzij gedraaid, in het midden recht (centered = 1).
    const turn = TURN_Y * (1 - this.centered);
    this.group.rotation.y = SWAY ? turn + Math.sin(elapsed * SWAY_SPEED) * SWAY_AMOUNT : turn;
  }
}
