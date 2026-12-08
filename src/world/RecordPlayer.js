import * as THREE from 'three/webgpu';
import { color, float } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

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
const LID_OPEN = -1.68; // deksel open

export class RecordPlayer {
  constructor() {
    // De houder. Hierop zetten we plek, schaal en draaistand.
    this.group = new THREE.Group();
    this.group.rotation.set(TILT_X, TURN_Y, 0); // Euler XYZ (de standaard in three.js)

    // Een zacht lila licht, schuin boven en vóór de platenspeler.
    // Het staat los van de houder, zodat het niet mee-schaalt; fitToScreen zet het op zijn plek.
    this.light = new THREE.PointLight(0xd9b8ff, 30, 0, 2);
  }

  async load(url = '/model/vintage-platenspeler-zonder-plaat.glb') {
    const gltf = await new GLTFLoader().loadAsync(url);
    const model = gltf.scene;

    this.#makeLacquerGlossy(model);

    // Onderdelen opzoeken op hun naam in het GLB-bestand.
    this.platter = model.getObjectByName('Plateau');
    const arm = model.getObjectByName('Toonarm_Draaipunt');
    const lid = model.getObjectByName('Deksel_Scharnier');
    if (arm) arm.rotation.y = ARM_REST;
    if (lid) lid.rotation.x = LID_OPEN;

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

    let s;
    if (camera.aspect >= 0.9) {
      // Liggend scherm: zo groot mogelijk, maar het moet passen in hoogte én breedte.
      s = Math.min(visH / 5.9, visW / 8.6);
      this.group.position.set(-0.17 * visW, -1.15 * s, 0); // -1.15: hoe lager dit getal, hoe lager hij staat
    } else {
      // Staand scherm (telefoon): kleiner en hoger in beeld.
      s = Math.min(visW / 5, visH / 11);
      this.group.position.set(-0.1 * visW, 0.14 * visH, 0);
    }
    this.group.scale.setScalar(s * UNITS_PER_METER);

    // Het licht meeverhuizen: boven en vóór de platenspeler, op een afstand die meegroeit.
    this.light.position.copy(this.group.position).add(new THREE.Vector3(0.5 * s, 2 * s, 2.5 * s));
  }

  // Elke frame: het plateau draait, en de hele platenspeler schommelt zacht.
  update(delta, elapsed) {
    if (this.platter) this.platter.rotation.y += PLATTER_SPEED * delta;
    this.group.rotation.y = SWAY ? TURN_Y + Math.sin(elapsed * SWAY_SPEED) * SWAY_AMOUNT : TURN_Y;
  }
}
