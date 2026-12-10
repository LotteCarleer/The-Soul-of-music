import * as THREE from 'three/webgpu';
import { RecordSleeve } from './RecordSleeve.js';
import { easeInOut } from '../core/Tweens.js';

const COUNT = 9; // aantal hoezen
const SPACING = 2.35; // afstand tussen twee hoezen (SP)
const TOTAL = COUNT * SPACING; // lengte van de hele rij (T = 21.15)

const AUTO_SPEED = 0.35; // hoe snel de rij vanzelf omhoog schuift (eenheden per seconde)
const DAMPING = 0.04; // na 1 seconde is nog 4% van de extra snelheid over
const WHEEL_SENSITIVITY = 0.006;
const KEY_PUSH = 3; // extra snelheid per pijltjestoets
const HOVER_SPEED = 8; // hoe snel een hoes naar voren komt als de muis erop staat
const SLOT_SPEED = 3; // hoe snel de hoezen een plaats opschuiven als er een hoes uit de rij gaat
const ARRIVE_TIME = 1.2; // seconden om terug in de rij te vliegen

// Voorlopige kleur per hoes. Verander een kleur hier en de hoes verandert mee.
const COVER_COLORS = [0x8b3dff, 0xff4fa8, 0x5b2a9e, 0xf05acf, 0x3d1f73, 0xc77dff, 0xff7eb6, 0x6a4cff, 0xb23a8a];
const TEST_PHOTO = '/images/image.jpg'; // testfoto voor de eerste hoes

// Wil de gebruiker minder beweging (instelling van het besturingssysteem)?
// Dan schuift de rij niet vanzelf; scrollen en slepen werken nog wel.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const _target = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3() };
const _euler = new THREE.Euler();
const _quaternion = new THREE.Quaternion();

// Een verticale rij platenhoezen rechts in beeld, die langzaam omhoog schuift.
// Een hoes die bovenaan verdwijnt, stroomt onderaan weer in.
//
// Er zijn COUNT plaatsen ("slots"). Gaat er een hoes uit de rij (naar de
// platenspeler), dan schuiven de hoezen erachter een plaats op. Achteraan komt
// dan een plaats vrij voor een nieuwe of terugkerende hoes (add / addNew).
export class SleeveColumn {
  constructor(songs, domElement) {
    this.songs = songs.slice(0, COUNT);
    this.spareSongs = songs.slice(COUNT); // liedjes die nog niet in de rij staan
    this.domElement = domElement;

    this.group = new THREE.Group(); // de "kolom"
    this.sleeves = []; // de hoezen (RecordSleeve) in de rij, in volgorde
    this.hovered = null; // de hoes waar de muis nu op staat (zet de Picker)
    this.createdCount = 0; // hoeveel hoezen er al gemaakt zijn (voor de kleur)

    this.offset = 0; // hoe ver de rij al geschoven is
    this.velocity = 0; // extra snelheid door scrollen, slepen of toetsen
    this.visibleHeight = 0; // wordt ingevuld door fitToScreen

    this.#addInputEvents();
  }

  async load() {
    this.models = await RecordSleeve.loadModels();

    this.songs.forEach((song) => {
      const sleeve = this.#createSleeve(song);
      this.sleeves.push(sleeve);
      this.group.add(sleeve.group);
    });

    // Test: de eerste hoes krijgt een foto in plaats van een kleur.
    this.sleeves[0]?.setPhoto(TEST_PHOTO);
    return this;
  }

  #createSleeve(song) {
    const color = COVER_COLORS[this.createdCount++ % COVER_COLORS.length];
    const sleeve = new RecordSleeve(this.models).setColor(color);
    sleeve.group.userData.song = song; // zo weet de Picker welk liedje bij deze hoes hoort
    sleeve.group.userData.sleeve = sleeve; // en welke hoes het is
    sleeve.group.userData.hover = 0; // 0 = gewoon, 1 = muis erop
    sleeve.group.userData.slot = this.sleeves.length; // plaats in de rij (schuift zacht mee)
    return sleeve;
  }

  // Een hoes uit de rij halen. De hoezen erachter schuiven een plaats op.
  take(sleeve) {
    this.sleeves.splice(this.sleeves.indexOf(sleeve), 1);
    if (this.hovered === sleeve.group) this.hovered = null;
    sleeve.group.userData.hover = 0;
  }

  // Een hoes (die ergens in de scène zweeft) achteraan in de rij laten vliegen.
  // Geeft een Promise die klaar is als hij op zijn plaats staat.
  add(sleeve) {
    const { group } = sleeve;
    this.group.attach(group); // ophangen aan de kolom, zonder dat hij verspringt
    group.userData.slot = this.sleeves.length;
    this.sleeves.push(sleeve);
    return new Promise((resolve) => {
      group.userData.arrival = {
        position: group.position.clone(),
        quaternion: group.quaternion.clone(),
        scale: group.scale.clone(),
        t: 0,
        resolve,
      };
    });
  }

  // Een hoes voor een liedje dat nog niet in de rij stond, groeit achteraan open.
  addNew() {
    const song = this.spareSongs.shift();
    if (!song) return Promise.resolve();
    const sleeve = this.#createSleeve(song);
    sleeve.group.scale.setScalar(0); // begint onzichtbaar klein
    this.group.add(sleeve.group);
    this.#slotPose(this.sleeves.length);
    sleeve.group.position.copy(_target.position);
    sleeve.group.quaternion.copy(_target.quaternion);
    return this.add(sleeve);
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

    this.sleeves.forEach(({ group }, i) => {
      const data = group.userData;

      // Plaats in de rij: schuift zacht naar i (na het weghalen van een hoes ervoor).
      data.slot += (i - data.slot) * Math.min(1, delta * SLOT_SPEED);

      // Hover: zacht naar 1 als de muis erop staat, anders terug naar 0.
      const target = group === this.hovered ? 1 : 0;
      data.hover += (target - data.hover) * Math.min(1, delta * HOVER_SPEED);

      this.#slotPose(data.slot, data.hover);

      // Vliegt de hoes nog naar zijn plaats? Dan mengen we van waar hij vandaan
      // komt (arrival) naar zijn plaats in de rij.
      const arrival = data.arrival;
      if (arrival) {
        arrival.t = Math.min(1, arrival.t + delta / ARRIVE_TIME);
        const t = easeInOut(arrival.t);
        _target.position.lerpVectors(arrival.position, _target.position, t);
        _quaternion.copy(_target.quaternion);
        _target.quaternion.slerpQuaternions(arrival.quaternion, _quaternion, t);
        _target.scale.lerpVectors(arrival.scale, _target.scale, t);
        if (arrival.t === 1) {
          data.arrival = null;
          arrival.resolve();
        }
      }

      group.position.copy(_target.position);
      group.quaternion.copy(_target.quaternion);
      group.scale.copy(_target.scale);
    });
  }

  // Waar een hoes op plaats `slot` hoort te staan (resultaat in _target).
  #slotPose(slot, hover = 0) {
    // Hoogte van deze hoes. De % (modulo) laat de waarde "rondlopen" binnen 0..TOTAL:
    // wie er bovenaan uitschuift, komt onderaan terug. (+ TOTAL) % TOTAL zorgt dat
    // het ook klopt als de waarde negatief wordt.
    const y = -((((slot * SPACING - this.offset) % TOTAL) + TOTAL) % TOTAL - TOTAL / 2);

    _target.position.set(-hover * 0.3, y, hover * 0.6); // iets naar links en naar voren
    _target.quaternion.setFromEuler(_euler.set(0, -0.3 + hover * 0.2, 0)); // en iets meer naar je toe gedraaid
    _target.scale.setScalar(1 + hover * 0.12); // en 12% groter
  }
}
