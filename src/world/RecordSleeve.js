import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// De modellen zijn in meters: de hoes is 0.314 × 0.314 × 0.004 m.
// Met 6.05 vermenigvuldigen maakt hem 1.9 × 1.9 × 0.05 eenheden in onze scène.
const MODEL_SCALE = 6.05;

// Hoeveel van de plaat uit de hoes steekt (0.5 = de helft).
// De open kant van de hoes is rechts (de rug zit links), dus daar komt hij uit.
const RECORD_OUT = 0.5;

// Afmetingen in de eenheden van de hoes-groep.
const SLEEVE_HALF = (0.314 / 2) * MODEL_SCALE; // halve breedte van de hoes
const RECORD_SIZE = 0.301 * MODEL_SCALE; // diameter van de plaat

// Waar de plaat staat (x) als hij half uitsteekt, en als hij helemaal uit de hoes is.
const RECORD_HALF_OUT_X = SLEEVE_HALF + RECORD_SIZE / 2 - RECORD_OUT * RECORD_SIZE;
const RECORD_FREE_X = SLEEVE_HALF + RECORD_SIZE / 2 + 0.05;

// Hoeveel de hoezen en platen hun omgeving weerspiegelen (1 = normaal, 0 = niets).
// Laag houden: anders worden ze wit als je er schuin naar kijkt (bij de hoge hoezen).
const REFLECTION = 0.15;
const MAX_CLEARCOAT = 0.1; // de extra glanslaag bijna weg: minder witte glans
const MIN_ROUGHNESS = 0.6; // hoger = matter = minder spiegelend

// Eén platenhoes met een plaat die er half uitsteekt.
//
// Hergebruik: het GLB-bestand wordt maar één keer geladen (RecordSleeve.loadModels).
// Elke nieuwe hoes is daarna een kopie (clone) van dat model. Dat is snel,
// want er hoeft niets opnieuw van het internet te komen.
export class RecordSleeve {
  static MODEL_SCALE = MODEL_SCALE; // nodig voor wie een hoes of plaat op een andere grootte wil zetten

  static #models = null; // de geladen modellen, gedeeld door alle hoezen
  static #photos = new Map(); // al geladen foto's: url → texture

  // Eén keer aanroepen (met await) voordat je hoezen maakt.
  static async loadModels() {
    if (!RecordSleeve.#models) {
      const loader = new GLTFLoader();
      RecordSleeve.#models = Promise.all([
        loader.loadAsync('/model/hoes-12inch.glb'),
        loader.loadAsync('/model/plaat-12inch.glb'),
      ]).then(([sleeve, record]) => ({ sleeve: sleeve.scene, record: record.scene }));
    }
    return RecordSleeve.#models;
  }

  // models = het resultaat van loadModels()
  constructor(models) {
    this.group = new THREE.Group();

    // 1. De hoes: kopie van het model, op de juiste grootte.
    const sleeve = models.sleeve.clone();
    sleeve.scale.setScalar(MODEL_SCALE);
    this.group.add(sleeve);

    // 2. De plaat: ligt plat in het model, dus 90 graden kantelen zodat hij
    //    rechtop in de hoes staat. Dan naar rechts schuiven tot hij half uitsteekt.
    //    De plaat kan later uit de hoes vliegen (naar de platenspeler) en terugkomen.
    this.record = models.record.clone();
    this.#putRecordInSleeve();

    // 3. Eigen materialen. Een clone van een model deelt zijn materialen met het
    //    origineel: kleur je er één, dan kleuren ze allemaal. Met material.clone()
    //    krijgt deze hoes zijn eigen kopie.
    this.group.traverse((child) => {
      if (!child.isMesh) return;
      child.material = child.material.clone();
      this.#keepDark(child.material);
      // Het deel dat de voorkant is, herken je aan de naam van zijn materiaal.
      if (child.material.name === 'Hoes_Voorkant') this.front = child.material;
    });
  }

  // De plaat (terug) in de hoes zetten: rechtop, half uitstekend.
  #putRecordInSleeve() {
    this.record.scale.setScalar(MODEL_SCALE);
    this.record.rotation.set(Math.PI / 2, 0, 0);
    this.record.position.set(RECORD_HALF_OUT_X, 0, 0);
    this.group.add(this.record);
  }

  // Een teruggevlogen plaat weer aan de hoes hangen, helemaal uit de hoes.
  // Daarna kan slideRecord(1 → 0) hem de hoes in schuiven.
  takeBackRecord() {
    this.#putRecordInSleeve();
    this.slideRecord(1);
  }

  // Plaat van half uitstekend (t = 0) naar helemaal uit de hoes (t = 1) schuiven.
  slideRecord(t) {
    this.record.position.x = RECORD_HALF_OUT_X + (RECORD_FREE_X - RECORD_HALF_OUT_X) * t;
  }

  // Een leeg punt in de hoes op de plek waar de plaat "helemaal uit de hoes" is.
  // Een terugkerende plaat vliegt hiernaartoe en schuift dan de hoes in.
  recordFreeSpot() {
    const spot = new THREE.Object3D();
    spot.rotation.x = Math.PI / 2;
    spot.position.x = RECORD_FREE_X;
    spot.scale.setScalar(MODEL_SCALE);
    this.group.add(spot);
    return spot;
  }

  // Minder weerspiegeling en minder glans, zodat de hoezen donker blijven.
  #keepDark(material) {
    material.envMapIntensity = REFLECTION;
    material.roughness = Math.max(material.roughness, MIN_ROUGHNESS);
    if (material.clearcoat !== undefined) material.clearcoat = Math.min(material.clearcoat, MAX_CLEARCOAT);
  }

  // Een effen kleur op de voorkant, bijvoorbeeld setColor(0x8b3dff) of setColor('#8b3dff').
  setColor(value) {
    this.front.map = null; // geen foto meer
    this.front.color.set(value);
    this.front.needsUpdate = true;
    return this;
  }

  // Een foto op de voorkant, bijvoorbeeld setPhoto('/images/image.jpg').
  // Een vierkante foto past het best (bijvoorbeeld 2048 × 2048 px). Is hij niet
  // vierkant, dan knippen we het midden eruit, zodat hij niet uitgerekt wordt.
  async setPhoto(url) {
    if (!RecordSleeve.#photos.has(url)) {
      RecordSleeve.#photos.set(url, new THREE.TextureLoader().loadAsync(url).then((texture) => {
        texture.colorSpace = THREE.SRGBColorSpace; // anders zien de kleuren er flets uit
        texture.flipY = false; // GLB-modellen verwachten foto's niet omgedraaid
        cropToSquare(texture);
        return texture;
      }));
    }
    this.front.map = await RecordSleeve.#photos.get(url);
    this.front.color.set(0xffffff); // wit = de foto in zijn echte kleuren
    this.front.needsUpdate = true;
    return this;
  }
}

// Laat alleen het vierkante midden van een foto zien.
// repeat = welk deel van de foto we gebruiken (0.667 = twee derde),
// offset = waar dat deel begint (zo blijft het in het midden).
function cropToSquare(texture) {
  const { width, height } = texture.image;
  if (width > height) {
    texture.repeat.x = height / width;
    texture.offset.x = (1 - texture.repeat.x) / 2;
  } else if (height > width) {
    texture.repeat.y = width / height;
    texture.offset.y = (1 - texture.repeat.y) / 2;
  }
}
