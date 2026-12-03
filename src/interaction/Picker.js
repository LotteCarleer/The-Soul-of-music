import { Raycaster, Vector2 } from 'three/webgpu';

const CLICK_TOLERANCE = 6; // meer pixels bewogen tussen indrukken en loslaten = slepen, geen klik

// Zoekt uit welke plaat onder de muis (of vinger) zit.
// Raycasting: we "schieten" een onzichtbare straal vanuit de camera door de
// muispositie en kijken welke plaat die straal het eerst raakt.
// - occluders: objecten die platen kunnen verbergen (de piano). Een plaat die
//   erachter zit, kun je niet aanwijzen.
export class Picker {
  constructor({ camera, domElement, vinylRing, occluders = [], onSelect }) {
    this.camera = camera;
    this.domElement = domElement;
    this.vinylRing = vinylRing;
    this.occluders = occluders;
    this.onSelect = onSelect;

    this.raycaster = new Raycaster();
    this.pointer = new Vector2(); // muispositie van -1 tot 1 (midden van het canvas = 0)
    this.inside = false; // is de muis boven het canvas?
    this.press = null; // waar en met welke pointer er werd ingedrukt

    this.#addPointerEvents();
  }

  #addPointerEvents() {
    const el = this.domElement;

    el.addEventListener('pointermove', (event) => {
      this.#setPointer(event);
      if (this.press?.id === event.pointerId && this.#movedTooFar(event)) this.press.dragged = true;
    });

    el.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      this.#setPointer(event);
      this.press = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false };
    });

    el.addEventListener('pointerup', (event) => {
      if (this.press?.id !== event.pointerId) return;
      const isClick = !this.press.dragged && !this.#movedTooFar(event);
      this.press = null;
      if (!isClick) return;

      this.#setPointer(event);
      const plaat = this.#pick();
      if (plaat) this.onSelect(plaat.userData.song);
    });

    el.addEventListener('pointercancel', () => {
      this.press = null;
      this.inside = false;
    });

    el.addEventListener('pointerleave', () => {
      this.inside = false;
    });
  }

  #setPointer(event) {
    const rect = this.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -(((event.clientY - rect.top) / rect.height) * 2 - 1);
    this.inside = true;
  }

  #movedTooFar(event) {
    return Math.hypot(event.clientX - this.press.x, event.clientY - this.press.y) > CLICK_TOLERANCE;
  }

  #pick() {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.raycaster.far = Infinity;

    const [hit] = this.raycaster.intersectObjects(this.vinylRing.group.children, true);
    if (!hit) return null;

    // Zit er iets vóór de plaat? Verder dan de plaat hoeven we niet te zoeken.
    this.raycaster.far = hit.distance;
    if (this.raycaster.intersectObjects(this.occluders, true).length > 0) return null;

    // De straal raakt een mesh; de plaat zelf is de Group daarboven.
    return hit.object.parent;
  }

  // Elke frame, want de platen draaien ook onder een stilstaande muis door.
  update() {
    const hovered = this.inside && !this.press ? this.#pick() : null;
    this.vinylRing.setHighlight(hovered);
    this.domElement.style.cursor = hovered ? 'pointer' : '';
  }
}
