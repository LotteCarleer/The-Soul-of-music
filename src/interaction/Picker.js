import { Raycaster, Vector2 } from 'three/webgpu';

const CLICK_TOLERANCE = 6; // meer pixels bewogen tussen indrukken en loslaten = slepen, geen klik

// Zoekt uit welke noot onder de muis (of vinger) zit.
// Raycasting: we "schieten" een onzichtbare straal vanuit de camera door de
// muispositie en kijken welke noot die straal het eerst raakt.
// - occluders: objecten die noten kunnen verbergen (de piano). Een noot die
//   erachter zit, kun je niet aanwijzen.
export class Picker {
  constructor({ camera, domElement, noteRing, occluders = [], onSelect }) {
    this.camera = camera;
    this.domElement = domElement;
    this.noteRing = noteRing;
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
      const noot = this.#pick();
      if (noot) this.onSelect(noot.userData.song);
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

    const [hit] = this.raycaster.intersectObjects(this.noteRing.group.children, true);
    if (!hit) return null;

    // Zit er iets vóór de noot? Verder dan de noot hoeven we niet te zoeken.
    this.raycaster.far = hit.distance;
    if (this.raycaster.intersectObjects(this.occluders, true).length > 0) return null;

    // De straal raakt een mesh, niet de noot zelf. Een model kan uit meerdere
    // delen bestaan, soms in groepjes in elkaar genest. Daarom klimmen we
    // omhoog tot we het object vinden dat het liedje draagt (userData.song).
    let object = hit.object;
    while (object && !object.userData.song) object = object.parent;
    return object;
  }

  // Elke frame, want de noten draaien ook onder een stilstaande muis door.
  update() {
    const hovered = this.inside && !this.press ? this.#pick() : null;
    this.noteRing.setHighlight(hovered);
    this.domElement.style.cursor = hovered ? 'pointer' : '';
  }
}
