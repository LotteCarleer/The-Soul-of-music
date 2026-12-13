import * as THREE from 'three/webgpu';
import { RecordSleeve } from './RecordSleeve.js';
import { memoriesForSong } from '../data/memories.js';
import { easeInOut } from '../core/Tweens.js';

const COUNT = 9; // aantal hoezen
const SPACING = 2.35; // afstand tussen twee hoezen (SP)
const TOTAL = COUNT * SPACING; // lengte van de hele rij (T = 21.15)

const AUTO_SPEED = 0.35; // hoe snel de rij vanzelf omhoog schuift (eenheden per seconde)
const DAMPING = 0.04; // na 1 seconde is nog 4% van de extra snelheid over
const WHEEL_SENSITIVITY = 0.006;
const KEY_PUSH = 3; // extra snelheid per pijltjestoets
const HOVER_SPEED = 8; // hoe snel een hoes naar voren komt als de muis erop staat
const CLOSE_TIME = 0.8; // seconden waarin de andere hoezen wegkrimpen na een keuze

// Voorlopige kleur per hoes. Verander een kleur hier en de hoes verandert mee.
const COVER_COLORS = [0x8b3dff, 0xff4fa8, 0x5b2a9e, 0xf05acf, 0x3d1f73, 0xc77dff, 0xff7eb6, 0x6a4cff, 0xb23a8a];

// Wil de gebruiker minder beweging (instelling van het besturingssysteem)?
// Dan schuift de rij niet vanzelf; scrollen en slepen werken nog wel.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// Een verticale rij platenhoezen rechts in beeld, die langzaam omhoog schuift.
// Een hoes die bovenaan verdwijnt, stroomt onderaan weer in.
// Eén hoes per nummer. Kies je een hoes, dan neemt de cover flow die hoes over
// en krimpen de hoezen van de andere nummers weg (close).
export class SleeveColumn {
  constructor(songs, domElement) {
    this.songs = songs.slice(0, COUNT);
    this.domElement = domElement;

    this.group = new THREE.Group(); // de "kolom"
    this.sleeves = []; // de hoezen (RecordSleeve) in de rij, in volgorde
    this.hovered = null; // de hoes waar de muis nu op staat (zet de Picker)

    this.offset = 0; // hoe ver de rij al geschoven is
    this.velocity = 0; // extra snelheid door scrollen, slepen of toetsen
    this.visibleHeight = 0; // wordt ingevuld door fitToScreen
    this.closing = null; // 0 → 1 tijdens het wegkrimpen (null = gewoon zichtbaar)

    this.#addInputEvents();
  }

  async load() {
    this.models = await RecordSleeve.loadModels();

    // Per nummer één hoes: die van de eerste herinnering.
    this.songs.forEach((song, i) => {
      const sleeve = this.createSleeve(song, memoriesForSong(song.id)[0], i);
      this.sleeves.push(sleeve);
      this.group.add(sleeve.group);
    });
    return this;
  }

  // Een hoes voor één herinnering van een nummer. Met foto als die er is, anders een kleur.
  // Ook de cover flow maakt hiermee de andere versies van een nummer (dus pas na load()).
  createSleeve(song, memory, colorIndex) {
    const sleeve = new RecordSleeve(this.models).setColor(COVER_COLORS[colorIndex % COVER_COLORS.length]);
    if (memory.photo) sleeve.setPhoto(memory.photo);
    sleeve.group.userData.song = song; // zo weet de Picker welk liedje bij deze hoes hoort
    sleeve.group.userData.memory = memory; // welke herinnering
    sleeve.group.userData.sleeve = sleeve; // en welke hoes het is
    sleeve.group.userData.hover = 0; // 0 = gewoon, 1 = muis erop
    return sleeve;
  }

  // Er is een hoes gekozen: die gaat uit de rij (de cover flow neemt hem over),
  // de hoezen van de andere nummers krimpen weg.
  close(chosen) {
    this.sleeves = this.sleeves.filter((sleeve) => sleeve !== chosen);
    chosen.group.userData.hover = 0;
    this.hovered = null;
    this.closing = 0;
  }

  // Plek en grootte van de kolom voor deze camera en schermgrootte.
  fitToScreen(camera) {
    const visH = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const visW = visH * camera.aspect;
    this.visibleHeight = visH;

    let scale;
    if (camera.aspect >= 0.9) {
      // Breed scherm
      this.group.position.set(0.33 * visW, 0, 0.6);
      scale = Math.min(1, visW / 13);
    } else {
      // Staand scherm (telefoon)
      this.group.position.set(0.3 * visW, -0.05 * visH, 1.2);
      scale = Math.min(0.75, visW / 7);
    }
    this.group.scale.setScalar(scale);
  }

  #addInputEvents() {
    const el = this.domElement;
    el.style.touchAction = 'none'; // anders scrollt de browser bij slepen met een vinger

    // Muiswiel / touchpad
    el.addEventListener('wheel', (event) => {
      this.velocity += event.deltaY * WHEEL_SENSITIVITY;
    }, { passive: true });

    // Slepen (muis en vinger). Pixels omrekenen naar eenheden in de scène:
    // het hele scherm (innerHeight pixels) is visibleHeight eenheden hoog.
    let lastY = null;
    el.addEventListener('pointerdown', (event) => {
      if (!event.isPrimary) return;
      lastY = event.clientY;
      el.setPointerCapture(event.pointerId); // blijf events krijgen, ook buiten het canvas
    });
    el.addEventListener('pointermove', (event) => {
      if (lastY === null || !event.isPrimary) return;
      const dy = event.clientY - lastY;
      lastY = event.clientY;
      const unitsPerPixel = this.visibleHeight / window.innerHeight;
      this.offset -= dy * unitsPerPixel; // de hoezen volgen je vinger
      this.velocity = -dy * unitsPerPixel * 30; // bij loslaten: zwiep meegeven
    });
    const release = () => { lastY = null; };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);

    // Pijltjestoetsen
    window.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') this.velocity += KEY_PUSH;
      if (event.key === 'ArrowUp') this.velocity -= KEY_PUSH;
    });
  }

  update(delta) {
    // Vanzelf schuiven + extra snelheid, die langzaam uitdooft.
    const autoSpeed = reducedMotion.matches ? 0 : AUTO_SPEED;
    this.offset += (autoSpeed + this.velocity) * delta;
    this.velocity *= Math.pow(DAMPING, delta);

    // Na een keuze: alles zacht kleiner maken (shrink van 1 naar 0).
    if (this.closing !== null) this.closing = Math.min(1, this.closing + delta / CLOSE_TIME);
    const shrink = this.closing === null ? 1 : 1 - easeInOut(this.closing);

    this.sleeves.forEach(({ group }, i) => {
      // Hoogte van deze hoes. De % (modulo) laat de waarde "rondlopen" binnen 0..TOTAL:
      // wie er bovenaan uitschuift, komt onderaan terug. (+ TOTAL) % TOTAL zorgt dat
      // het ook klopt als de waarde negatief wordt.
      const y = -((((i * SPACING - this.offset) % TOTAL) + TOTAL) % TOTAL - TOTAL / 2);

      // Hover: zacht naar 1 als de muis erop staat, anders terug naar 0.
      const target = group === this.hovered ? 1 : 0;
      const hover = (group.userData.hover += (target - group.userData.hover) * Math.min(1, delta * HOVER_SPEED));

      group.position.set(-hover * 0.3, y, hover * 0.6); // iets naar links en naar voren
      group.rotation.set(0, -0.3 + hover * 0.2, 0); // en iets meer naar je toe gedraaid
      group.scale.setScalar((1 + hover * 0.12) * shrink); // en 12% groter
    });

    // Helemaal weggekrompen? Dan halen we de hoezen uit de scène.
    if (this.closing === 1) {
      this.sleeves.forEach(({ group }) => group.removeFromParent());
      this.sleeves = [];
    }
  }
}
