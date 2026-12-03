import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const RADIUS = 2.4; // afstand van het midden (de piano) tot elke plaat, in meters
const RECORD_SIZE = 0.7; // diameter van één plaat
const HEIGHT = 1.7; // hoogte van het midden van de platen (zelfde als baseY in Piano.js)
const HEIGHT_VARIATION = 0.15; // hoeveel een plaat maximaal hoger of lager mag staan
const BASE_SPEED = 0.12; // trage draaisnelheid van de cirkel (radialen per seconde)
const DRAG_SENSITIVITY = 0.006; // hoeveel radialen draaien per pixel slepen
const HIGHLIGHT_COLOR = 0xf05acf; // roze gloed bij hover
const FRICTION = 1.5; // hoe snel het uitdraaien afremt (hoger = sneller terug naar BASE_SPEED)

export class VinylRing {
  constructor(songs, domElement) {
    this.songs = songs;
    this.domElement = domElement;

    // De ring is één Group. We draaien alleen deze Group;
    // de platen erin draaien vanzelf mee.
    this.group = new THREE.Group();
    this.group.position.y = HEIGHT;

    this.highlighted = null; // de plaat die nu gloeit
    this.glowMaterials = new Map(); // gewoon materiaal → gloeiende kopie

    this.velocity = BASE_SPEED; // huidige draaisnelheid (rad/s)
    this.dragging = false;
    this.lastX = 0;
    this.lastTime = 0;

    this.#addDragEvents();
  }

  async load(url = '/model/vinyl_record.glb') {
    const gltf = await new GLTFLoader().loadAsync(url);
    const parts = this.#extractParts(gltf.scene);

    // 14 platen in een cirkel. Alle platen delen dezelfde geometrieën en
    // materialen: de GPU hoeft die maar één keer in het geheugen te houden.
    const count = this.songs.length;
    this.songs.forEach((song, i) => {
      const plaat = new THREE.Group();
      for (const { geometry, material } of parts) {
        plaat.add(new THREE.Mesh(geometry, material));
      }

      // Hoek van deze plaat op de cirkel: gelijk verdeeld over 2π (een volle cirkel).
      const angle = (i / count) * Math.PI * 2;
      // cos en sin zetten een hoek om naar een punt op een cirkel met straal 1.
      // Maal RADIUS = een punt op onze grotere cirkel.
      // Elke plaat een iets andere hoogte. sin(i * 2.4) springt onregelmatig
      // tussen -1 en 1, dus naburige platen staan niet op dezelfde hoogte. Omdat
      // er geen Math.random() in zit, staan ze bij elke herlaad op dezelfde plek.
      const y = Math.sin(i * 2.4) * HEIGHT_VARIATION;
      plaat.position.set(Math.cos(angle) * RADIUS, y, Math.sin(angle) * RADIUS);
      // De voorkant van de plaat (+Z) naar buiten draaien, weg van de piano.
      plaat.rotation.y = Math.PI / 2 - angle;

      plaat.userData.song = song;
      this.group.add(plaat);
    });

    return this;
  }

  // Het model heeft twee delen: de zwarte plaat met groeven ('tracks') en het label.
  // Het zit in rare eenheden en draaiingen (export uit Sketchfab/FBX). We "bakken"
  // die transformaties in de geometrie, zodat elk deel netjes rond (0,0,0) ligt
  // met de voorkant naar +Z en een diameter van RECORD_SIZE.
  #extractParts(scene) {
    scene.updateMatrixWorld(true);

    const parts = [];
    scene.traverse((child) => {
      if (!child.isMesh) return;
      const geometry = child.geometry.clone();
      geometry.applyMatrix4(child.matrixWorld);
      parts.push({ geometry, material: child.material });
    });

    // Samen meten, zodat het label in het midden van de plaat blijft
    const box = new THREE.Box3();
    for (const { geometry } of parts) {
      geometry.computeBoundingBox();
      box.union(geometry.boundingBox);
    }
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const scale = RECORD_SIZE / Math.max(size.x, size.y, size.z);

    // Welke as is het dunst? Dat is de "dikte" van de plaat; die moet naar Z wijzen.
    const thinnest = size.x < size.y && size.x < size.z ? 'x' : size.y < size.z ? 'y' : 'z';

    for (const { geometry } of parts) {
      geometry.translate(-center.x, -center.y, -center.z);
      geometry.scale(scale, scale, scale);
      if (thinnest === 'x') geometry.rotateY(Math.PI / 2);
      if (thinnest === 'y') geometry.rotateX(Math.PI / 2);
      geometry.computeBoundingSphere();
    }
    return parts;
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

      // Naar rechts slepen = de voorste platen gaan naar rechts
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

  // Laat één plaat roze gloeien (null = geen enkele).
  setHighlight(plaat) {
    if (plaat === this.highlighted) return;

    this.highlighted?.children.forEach((mesh) => {
      mesh.material = mesh.userData.baseMaterial;
    });
    plaat?.children.forEach((mesh) => {
      mesh.userData.baseMaterial = mesh.material;
      mesh.material = this.#glowMaterial(mesh.material);
    });
    this.highlighted = plaat;
  }

  // Alle platen delen hun materialen. Daarom gloeit een kopie (één per materiaal),
  // anders zouden alle platen tegelijk oplichten.
  #glowMaterial(material) {
    if (!this.glowMaterials.has(material)) {
      const glow = material.clone();
      glow.emissive.set(HIGHLIGHT_COLOR);
      glow.emissiveIntensity = 0.8;
      this.glowMaterials.set(material, glow);
    }
    return this.glowMaterials.get(material);
  }

  update(delta) {
    if (this.dragging) return; // tijdens slepen bepaalt de pointer de draaiing

    // Inertie: de snelheid schuift elke frame een stukje terug naar de trage
    // basissnelheid. Na een harde zwiep draait de ring dus zacht uit.
    const t = 1 - Math.exp(-FRICTION * delta);
    this.velocity += (BASE_SPEED - this.velocity) * t;
    this.group.rotation.y += this.velocity * delta;
  }
}
