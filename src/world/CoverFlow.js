import * as THREE from 'three/webgpu';
import { easeInOut } from '../core/Tweens.js';

// Plaats en draaiing van de hoezen (in eenheden van de scène).
const CENTER_Z = 3; // de gekozen hoes staat vooraan, vóór de platenspeler...
const CENTER_SCALE = 1.15; // ...recht en iets groter
const SIDE_MARGIN = 0.9; // ruimte tussen de speler en de eerste hoes opzij
const SIDE_SPACING = 0.75; // afstand tussen de schuine hoezen
const SIDE_ANGLE = 1.0; // hoe schuin de hoezen opzij staan (radialen, ≈ 57 graden)
const SIDE_DEPTH = 0.2; // elke hoes verder opzij staat ook een beetje verder naar achter
const PLAYER_HALF_WIDTH = 2.35; // halve breedte van de platenspeler (in zijn eigen eenheden)
const FLOW_Y = 0.65; // hoogte van de rij, gemeten vanaf de platenspeler (× zijn grootte)

const SCROLL_SPEED = 5; // hoe snel de rij meeschuift bij het bladeren
const WHEEL_SENSITIVITY = 0.004; // muiswiel / touchpad
const DAMPING = 0.04; // na 1 seconde is nog 4% van de zwiep over
const SNAP_SPEED = 0.4; // trager dan dit (hoezen per seconde)? Dan klikt de rij vast op een hoes

// Hover: de hoes draait half naar voren, komt naar voren en schuift wat naar het midden.
const HOVER_SPEED = 8;
const HOVER_TURN = 0.45; // 0.45 = nog 45% van de schuinte over
const HOVER_FORWARD = 0.8;
const HOVER_INWARD = 0.25;
const ARRIVE_TIME = 1.2; // seconden om naar een plaats in de rij te vliegen

const _euler = new THREE.Euler();
const _quaternion = new THREE.Quaternion();
const _pose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: 1 };

// Cover flow: de platenspeler in het midden, de hoezen links en rechts ervan, schuin gedraaid.
//
// Hoe weet elke hoes waar hij moet staan? We tellen hoeveel plaatsen hij van de
// gekozen hoes af staat: d. d = 0 is de gekozen hoes (vooraan, recht), d = -1 de
// eerste links, d = 2 de tweede rechts, enzovoort. Uit d rekenen we plek en
// draaiing uit (#pose). Bladeren = de gekozen plaats (this.center) één opschuiven.
// this.scroll volgt center zacht, en omdat d uit scroll komt (een kommagetal),
// schuift alles vloeiend mee.
//
// Met het muiswiel of door te slepen schuift scroll vrij. Laat je los en is de
// zwiep bijna uitgedoofd, dan klikt de rij vast op de dichtstbijzijnde hoes en
// meldt die via onSelect (die plaat gaat dan op de speler).
export class CoverFlow {
  constructor({ domElement, onSelect }) {
    this.group = new THREE.Group();
    this.sleeves = []; // alle hoezen, in volgorde (de rij loopt rond)
    this.center = 0; // index van de gekozen hoes (mag oplopen voorbij de lengte: we rekenen modulo)
    this.scroll = 0; // volgt center zacht
    this.active = false;
    this.hovered = null; // de hoes waar de muis nu op staat (zet de Picker)

    this.domElement = domElement;
    this.onSelect = onSelect;
    this.velocity = 0; // zwiep van het muiswiel of het slepen (hoezen per seconde)
    this.free = false; // true = scroll beweegt vrij (wiel/slepen), nog niet vastgeklikt
    this.dragging = false;
    this.#addInputEvents();

    this.sideStart = 4; // wordt ingevuld door fitToScreen
    this.visibleCount = 3;
    this.halfWidth = 8; // halve breedte van het scherm
  }

  // De cover flow begint: de hoezen (uit de rij) vliegen naar hun plaats.
  // `chosen` wordt de gekozen hoes in het midden.
  start(sleeves, chosen) {
    this.sleeves = sleeves;
    this.center = this.scroll = sleeves.indexOf(chosen);
    sleeves.forEach((sleeve) => this.#flyIn(sleeve));
    this.active = true;
    this.#updateVisibleCount();
  }

  // Eén hoes verder (+1, naar rechts) of terug (-1). Geeft de nieuwe gekozen hoes.
  step(direction) {
    this.center = Math.round(this.scroll) + direction; // vanaf waar de rij nu staat
    this.velocity = 0;
    this.free = false;
    return this.selected;
  }

  // Naar een bepaalde hoes bladeren (bv. na een klik erop), langs de kortste weg.
  goTo(sleeve) {
    const n = this.sleeves.length;
    let d = (((this.sleeves.indexOf(sleeve) - this.center) % n) + n) % n;
    if (d > n / 2) d -= n;
    this.center += d;
    this.velocity = 0;
    this.free = false;
    return this.selected;
  }

  get selected() {
    const n = this.sleeves.length;
    return this.sleeves[((this.center % n) + n) % n];
  }

  // De hoes gaat naar de platenspeler: de cover flow zet hem niet meer op zijn plaats.
  take(sleeve) {
    const data = sleeve.group.userData;
    data.out = true;
    data.arrival?.resolve();
    data.arrival = null;
  }

  // Terug van de platenspeler naar zijn plaats in de rij.
  putBack(sleeve) {
    sleeve.group.userData.out = false;
    return this.#flyIn(sleeve);
  }

  // Ophangen aan de cover flow (zonder te verspringen) en zacht naar zijn plaats laten vliegen.
  #flyIn(sleeve) {
    const { group } = sleeve;
    this.group.attach(group);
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

  #addInputEvents() {
    const el = this.domElement;

    // Muiswiel / touchpad: zowel op- en neer (deltaY) als opzij (deltaX) bladert.
    el.addEventListener('wheel', (event) => {
      if (!this.active) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      this.velocity += delta * WHEEL_SENSITIVITY;
      this.free = true;
    }, { passive: true });

    // Horizontaal slepen: de hoezen volgen je vinger.
    let lastX = null;
    el.addEventListener('pointerdown', (event) => {
      if (!this.active || !event.isPrimary) return;
      lastX = event.clientX;
    });
    el.addEventListener('pointermove', (event) => {
      if (lastX === null || !event.isPrimary) return;
      const dx = event.clientX - lastX;
      lastX = event.clientX;
      if (dx === 0) return;
      // Pixels omrekenen naar "hoezen": het scherm is 2 × halfWidth eenheden breed,
      // en twee hoezen staan SIDE_SPACING eenheden uit elkaar.
      const sleevesPerPixel = (2 * this.halfWidth) / window.innerWidth / SIDE_SPACING;
      this.scroll -= dx * sleevesPerPixel;
      this.velocity = -dx * sleevesPerPixel * 30; // bij loslaten: zwiep meegeven
      this.dragging = this.free = true;
    });
    const release = () => {
      lastX = null;
      this.dragging = false;
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
  }

  // Plek voor deze camera en schermgrootte. De rij staat rond de platenspeler (in het midden).
  fitToScreen(camera, recordPlayer) {
    const visH = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const visW = visH * camera.aspect;
    const s = recordPlayer.centerSize;

    this.group.position.set(0, recordPlayer.centerPosition.y + FLOW_Y * s, 0);
    this.sideStart = PLAYER_HALF_WIDTH * s + SIDE_MARGIN;
    this.halfWidth = visW / 2;
    this.#updateVisibleCount();
  }

  // "Zoveel als past": hoeveel schuine hoezen passen er tussen de speler en de rand?
  // Nooit meer dan de helft van de rij, anders zie je een hoes van de ene kant
  // naar de andere springen als de rij rondloopt.
  #updateVisibleCount() {
    const fit = Math.floor((this.halfWidth - this.sideStart) / SIDE_SPACING) + 1;
    const half = Math.floor((this.sleeves.length - 1) / 2);
    this.visibleCount = Math.max(1, Math.min(fit, half));
  }

  update(delta) {
    if (!this.active) return;
    this.#updateScroll(delta);
    const n = this.sleeves.length;

    this.sleeves.forEach(({ group }, i) => {
      const data = group.userData;
      if (data.out) return; // staat op de platenspeler

      // d = hoeveel plaatsen van de gekozen hoes af, tussen -n/2 en n/2 (de rij loopt rond).
      let d = (((i - this.scroll) % n) + n) % n;
      if (d >= n / 2) d -= n;

      // Hover: zacht naar 1 als de muis erop staat, anders terug naar 0.
      const target = group === this.hovered ? 1 : 0;
      data.hover = (data.hover ?? 0) + (target - (data.hover ?? 0)) * Math.min(1, delta * HOVER_SPEED);

      this.#pose(d, data.hover);

      // Vliegt hij nog naar zijn plaats? Dan mengen van waar hij vandaan komt naar zijn plaats.
      const arrival = data.arrival;
      if (arrival) {
        arrival.t = Math.min(1, arrival.t + delta / ARRIVE_TIME);
        const t = easeInOut(arrival.t);
        group.position.lerpVectors(arrival.position, _pose.position, t);
        _quaternion.copy(_pose.quaternion);
        group.quaternion.slerpQuaternions(arrival.quaternion, _quaternion, t);
        group.scale.setScalar(arrival.scale.x + (_pose.scale - arrival.scale.x) * t);
        if (arrival.t === 1) {
          data.arrival = null;
          arrival.resolve();
        }
        return;
      }

      group.position.copy(_pose.position);
      group.quaternion.copy(_pose.quaternion);
      group.scale.setScalar(_pose.scale);
    });
  }

  #updateScroll(delta) {
    if (this.dragging) return; // tijdens het slepen zet pointermove scroll

    if (this.free && Math.abs(this.velocity) > SNAP_SPEED) {
      // Vrij uitbollen na wiel of slepen.
      this.scroll += this.velocity * delta;
      this.velocity *= Math.pow(DAMPING, delta);
      return;
    }

    if (this.free) {
      // Bijna stil: vastklikken op de dichtstbijzijnde hoes, en die kiezen.
      this.free = false;
      this.velocity = 0;
      this.center = Math.round(this.scroll);
      this.onSelect?.(this.selected);
    }
    this.scroll += (this.center - this.scroll) * Math.min(1, delta * SCROLL_SPEED);
  }

  // Plek, draaiing en grootte voor een hoes op d plaatsen van het midden (resultaat in _pose).
  #pose(d, hover = 0) {
    const a = Math.abs(d); // afstand, zonder links/rechts
    const side = Math.sign(d); // -1 = links, 1 = rechts

    // Waar hij zou staan als hij opzij staat (a = 1 is de eerste plaats naast de speler).
    const sideX = side * (this.sideStart + Math.max(0, a - 1) * SIDE_SPACING);
    const sideZ = -Math.max(0, a - 1) * SIDE_DEPTH;
    const sideAngle = -side * SIDE_ANGLE; // links draait naar rechts, rechts naar links: naar het midden

    // Tussen het midden (a = 0) en de eerste plaats opzij (a = 1) mengen we:
    // t = 0 is helemaal "midden", t = 1 helemaal "opzij".
    const t = Math.min(1, a);
    _pose.position.set(sideX * t, 0, CENTER_Z + (sideZ - CENTER_Z) * t);

    // Hover: naar voren, wat naar het midden, en minder schuin (1 → HOVER_TURN).
    _pose.position.x -= side * HOVER_INWARD * hover * t;
    _pose.position.z += HOVER_FORWARD * hover * t;
    const turn = 1 - (1 - HOVER_TURN) * hover;
    _pose.quaternion.setFromEuler(_euler.set(0, sideAngle * t * turn, 0));

    // Wie niet meer past, krimpt weg aan de rand.
    const fade = THREE.MathUtils.clamp(this.visibleCount + 0.5 - a, 0, 1);
    _pose.scale = (CENTER_SCALE + (1 - CENTER_SCALE) * t) * fade;
  }
}
