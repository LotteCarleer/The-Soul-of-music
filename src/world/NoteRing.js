import * as THREE from 'three/webgpu';
import { float, mrt } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// De drie notenmodellen. Ze worden om de beurt gebruikt:
// kwartnoot, achtste noot, dubbele achtste noot, kwartnoot, ...
const NOTE_MODELS = ['/model/Kwartnoot.glb', '/model/Achtste_noot.glb', '/model/Dubbele_achtste_noot.glb'];

// De noten zweven in een losse "wolk" rond de piano: een dikke ring met een
// gat in het midden, zodat er nooit een noot ín de piano zit.
const MIN_RADIUS = 1.9; // dichtstbij de piano (de piano is 2.5 m lang, dus ~1.25 m vanaf het midden)
const MAX_RADIUS = 3.4; // verst van de piano
const CLOUD_HEIGHT = 1.1; // hoeveel een noot maximaal hoger of lager dan het midden mag zweven
const MIN_GAP = 0.8; // minimale afstand tussen twee noten, zodat ze niet in elkaar zitten
const SEED = 12; // ander getal = andere "willekeurige" plekken (zelfde getal = elke herlaad dezelfde)
const NOTE_HEIGHT = 0.7; // hoogte van één noot, in meters
const HEIGHT = 1.7; // hoogte van het midden van de wolk (zelfde als baseY in Piano.js)
const BASE_SPEED = 0.12; // trage draaisnelheid van de cirkel (radialen per seconde)
const DRAG_SENSITIVITY = 0.006; // hoeveel radialen draaien per pixel slepen
const HIGHLIGHT_COLOR = 0xf05acf; // roze gloed bij hover
const FRICTION = 1.5; // hoe snel het uitdraaien afremt (hoger = sneller terug naar BASE_SPEED)
// VRAAG: De noten draaien nu heen en weer (zo'n 30° naar elke kant) in plaats van
// helemaal rond. Ze zijn plat, dus bij een volle draai zie je ze even als een
// dun streepje en zijn ze moeilijk aan te klikken. Liever toch helemaal rond?
const SPIN_AMOUNT = 0.5; // hoe ver een noot heen en weer draait rond zichzelf (radialen)
const SPIN_SPEED = 0.6; // hoe snel dat heen-en-weer draaien gaat
const BOB_AMOUNT = 0.04; // hoeveel een noot op en neer deint (meters)
const BOB_SPEED = 1.2; // hoe snel dat deinen gaat

// Glans. De noten krijgen een laagje "lak" (clearcoat) bovenop hun kleur, zoals
// een gelakte piano. Hoe lager de roughness, hoe scherper de weerspiegeling.
const SHINE = {
  metalness: 0.6, // iets metaalachtig: weerspiegelingen krijgen de kleur van de noot
  roughness: 0.12, // glad oppervlak onder de lak
  clearcoat: 1, // volle laklaag
  clearcoatRoughness: 0.03, // spiegelgladde lak: scherpe witte glimlichtjes
  envMapIntensity: 1.6, // sterkere weerspiegeling dan de rest van de scène (0.35)
};

// Gloed. EMISSIVE_BOOST vermenigvuldigt het eigen licht van de noten uit het
// model (1 = zoals in het bestand). Hoger = feller, maar dan worden ze snel wit.
// GLOW is hoe sterk een noot meedoet aan de bloom (zie core/RenderPipeline.js):
// 0 = geen gloed, 1 = volle gloed. Alles zonder deze waarde (piano, achtergrond)
// staat op 0 en gloeit dus niet.
// VRAAG: Is de gloed nu goed, of mogen de noten nog feller (dan worden ze witter)
// of juist kleurrijker en zachter?
const EMISSIVE_BOOST = 1.0;
const GLOW = 0.6;

export class NoteRing {
  // envMap: de environment map van de scène. De noten krijgen die als eigen
  // envMap, zodat ze sterker kunnen weerspiegelen zonder dat de achtergrond
  // en de piano lichter worden.
  constructor(songs, domElement, envMap = null) {
    this.songs = songs;
    this.domElement = domElement;
    this.envMap = envMap;

    // De ring is één Group. We draaien alleen deze Group;
    // de noten erin draaien vanzelf mee.
    this.group = new THREE.Group();
    this.group.position.y = HEIGHT;

    this.highlighted = null; // de noot die nu gloeit
    this.glowMaterials = new Map(); // gewoon materiaal → gloeiende kopie

    this.velocity = BASE_SPEED; // huidige draaisnelheid (rad/s)
    this.dragging = false;
    this.lastX = 0;
    this.lastTime = 0;
    this.time = 0; // eigen klok voor het draaien en deinen van elke noot

    this.#addDragEvents();
  }

  async load(urls = NOTE_MODELS) {
    // Alle drie de modellen tegelijk downloaden (sneller dan na elkaar).
    const loader = new GLTFLoader();
    const models = await Promise.all(urls.map((url) => loader.loadAsync(url)));
    const partsPerModel = models.map((gltf) => this.#extractParts(gltf.scene));

    // 14 noten op willekeurige plekken. Noten van hetzelfde model delen dezelfde
    // geometrie en hetzelfde materiaal: de GPU houdt die maar één keer bij.
    const spots = randomSpots(this.songs.length);
    this.songs.forEach((song, i) => {
      const noot = new THREE.Group();
      // i % 3 geeft 0, 1, 2, 0, 1, 2, ...: zo wisselen de drie modellen elkaar af.
      for (const { geometry, material } of partsPerModel[i % partsPerModel.length]) {
        noot.add(new THREE.Mesh(geometry, material));
      }

      const { position, angle } = spots[i];
      noot.position.copy(position);
      // De voorkant van de noot (+Z) naar buiten draaien, weg van de piano.
      noot.rotation.y = Math.PI / 2 - angle;

      // Startwaarden onthouden: update() draait en deint rond deze waarden.
      noot.userData.baseY = position.y;
      noot.userData.baseRotation = noot.rotation.y;
      noot.userData.phase = i * 1.7; // elke noot een ander moment in de beweging
      noot.userData.song = song;
      this.group.add(noot);
    });

    return this;
  }

  // Maakt een model klaar voor gebruik: we "bakken" de transformaties van het
  // bestand in de geometrie, zodat elke noot rechtop rond (0,0,0) staat, met de
  // voorkant naar +Z en een hoogte van NOTE_HEIGHT.
  #extractParts(scene) {
    scene.updateMatrixWorld(true);

    const parts = [];
    scene.traverse((child) => {
      if (!child.isMesh) return;
      const geometry = child.geometry.clone();
      geometry.applyMatrix4(child.matrixWorld);
      parts.push({ geometry, material: this.#shinyMaterial(child.material) });
    });

    // Alle delen samen meten, zodat ze bij elkaar blijven
    const box = new THREE.Box3();
    for (const { geometry } of parts) {
      geometry.computeBoundingBox();
      box.union(geometry.boundingBox);
    }
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    // De noten staan al rechtop in het bestand (Y = hoogte). We schalen op de
    // hoogte, zodat alle drie de noten even hoog zijn, ook al is de ene breder.
    const scale = NOTE_HEIGHT / size.y;

    for (const { geometry } of parts) {
      geometry.translate(-center.x, -center.y, -center.z);
      geometry.scale(scale, scale, scale);
      geometry.computeBoundingSphere();
    }
    return parts;
  }

  // Maakt van het materiaal uit het bestand een glanzende versie. Kleur en
  // eigen gloed (emissive) blijven hetzelfde; alleen de glans verandert.
  // MeshPhysicalNodeMaterial kan, anders dan het gewone materiaal, een laklaag.
  #shinyMaterial(original) {
    return new THREE.MeshPhysicalNodeMaterial({
      name: original.name,
      color: original.color,
      emissive: original.emissive,
      emissiveIntensity: original.emissiveIntensity * EMISSIVE_BOOST,
      envMap: this.envMap,
      // mrtNode: schrijft naast de gewone kleur ook "hoeveel gloed" weg.
      // De bloom gebruikt dat om alleen de noten te laten gloeien.
      mrtNode: mrt({ bloomIntensity: float(GLOW) }),
      ...SHINE,
    });
  }

  // Slepen met muis én vinger. Pointer events werken voor allebei.
  #addDragEvents() {
    const el = this.domElement;
    el.style.touchAction = 'none'; // anders scrollt/zoomt de browser bij slepen met een vinger

    el.addEventListener('pointerdown', (event) => {
      this.dragging = true;
      this.lastX = event.clientX;
      this.lastTime = event.timeStamp;
      this.velocity = 0; // vastpakken = de ring stopt onder je vinger
      el.setPointerCapture(event.pointerId); // blijf events krijgen, ook buiten het canvas
    });

    el.addEventListener('pointermove', (event) => {
      if (!this.dragging) return;
      const dx = event.clientX - this.lastX;
      const dt = Math.max((event.timeStamp - this.lastTime) / 1000, 1 / 240);
      this.lastX = event.clientX;
      this.lastTime = event.timeStamp;

      // Naar rechts slepen = de voorste noten gaan naar rechts
      const step = dx * DRAG_SENSITIVITY;
      this.group.rotation.y += step;

      // Snelheid onthouden (licht uitgevlakt, anders schokt het).
      // Die snelheid gebruiken we bij loslaten voor het uitdraaien.
      this.velocity = THREE.MathUtils.lerp(this.velocity, step / dt, 0.5);
    });

    const release = (event) => {
      if (!this.dragging) return;
      this.dragging = false;
      // Lang stilgehouden voor het loslaten? Dan geen zwiep meegeven.
      if (event.timeStamp - this.lastTime > 100) this.velocity = 0;
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
  }

  // Laat één noot roze gloeien (null = geen enkele).
  setHighlight(noot) {
    if (noot === this.highlighted) return;

    this.highlighted?.children.forEach((mesh) => {
      mesh.material = mesh.userData.baseMaterial;
    });
    noot?.children.forEach((mesh) => {
      mesh.userData.baseMaterial = mesh.material;
      mesh.material = this.#glowMaterial(mesh.material);
    });
    this.highlighted = noot;
  }

  // Noten van hetzelfde model delen hun materiaal. Daarom gloeit een kopie
  // (één per materiaal), anders zouden alle gelijke noten tegelijk oplichten.
  #glowMaterial(material) {
    if (!this.glowMaterials.has(material)) {
      const glow = material.clone();
      glow.emissive.set(HIGHLIGHT_COLOR);
      glow.emissiveIntensity = 0.8;
      glow.mrtNode = material.mrtNode; // de hover-kopie blijft ook gloeien in de bloom
      this.glowMaterials.set(material, glow);
    }
    return this.glowMaterials.get(material);
  }

  update(delta) {
    // Elke noot draait zacht heen en weer rond zichzelf en deint op en neer.
    // Math.sin geeft een golf tussen -1 en 1; met een andere `phase` per noot
    // bewegen ze niet allemaal tegelijk. Dit loopt ook door tijdens het slepen.
    this.time += delta;
    for (const noot of this.group.children) {
      const { baseY, baseRotation, phase } = noot.userData;
      noot.rotation.y = baseRotation + Math.sin(this.time * SPIN_SPEED + phase) * SPIN_AMOUNT;
      noot.position.y = baseY + Math.sin(this.time * BOB_SPEED + phase) * BOB_AMOUNT;
    }

    if (this.dragging) return; // tijdens slepen bepaalt de pointer de draaiing

    // Inertie: de snelheid schuift elke frame een stukje terug naar de trage
    // basissnelheid. Na een harde zwiep draait de ring dus zacht uit.
    const t = 1 - Math.exp(-FRICTION * delta);
    this.velocity += (BASE_SPEED - this.velocity) * t;
    this.group.rotation.y += this.velocity * delta;
  }
}

// Zoekt `count` willekeurige plekken in de wolk rond de piano.
// We gebruiken geen Math.random(), maar een eigen "random" met een vast
// startgetal (SEED). Die geeft getallen die willekeurig lijken, maar bij elke
// herlaad precies dezelfde zijn. Zo staan de noten altijd op dezelfde plek.
function randomSpots(count) {
  const random = seededRandom(SEED);
  const spots = [];

  for (let i = 0; i < count; i++) {
    let spot;
    // Een plek proberen; zit hij te dicht bij een andere noot, dan opnieuw.
    // Na 200 pogingen nemen we de laatste, zodat dit nooit eindeloos doorgaat.
    for (let attempt = 0; attempt < 200; attempt++) {
      const angle = random() * Math.PI * 2;
      // sqrt zorgt dat de noten gelijk verspreid raken over de hele ring,
      // en niet samenklonteren aan de binnenkant.
      const radius = Math.sqrt(random() * (MAX_RADIUS ** 2 - MIN_RADIUS ** 2) + MIN_RADIUS ** 2);
      const y = (random() * 2 - 1) * CLOUD_HEIGHT;
      const position = new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      spot = { position, angle };
      if (spots.every((other) => other.position.distanceTo(position) >= MIN_GAP)) break;
    }
    spots.push(spot);
  }
  return spots;
}

// Een kleine random-generator met een startgetal (mulberry32). Elke aanroep geeft
// een nieuw getal tussen 0 en 1, net als Math.random(), maar altijd in dezelfde volgorde.
function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
