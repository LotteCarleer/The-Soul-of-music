import { Raycaster, Vector2 } from 'three/webgpu';

const CLICK_TOLERANCE = 6; // meer pixels bewogen tussen indrukken en loslaten = slepen, geen klik

// Zoekt uit welke platenhoes onder de muis (of vinger) zit.
// Raycasting: we "schieten" een onzichtbare straal vanuit de camera door de
// muispositie en kijken welke hoes die straal het eerst raakt.
// - shelves: waar hoezen staan (de rij rechts en de cover flow). Elk heeft een
//   `group` met de hoezen erin en een `hovered` die de Picker invult.
// - occluders: objecten die hoezen kunnen verbergen (de platenspeler). Een hoes die
//   erachter zit, kun je niet aanwijzen.
export class Picker {
  constructor({ camera, domElement, shelves, occluders = [], onSelect }) {
    this.camera = camera;
    this.domElement = domElement;
    this.shelves = shelves;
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
      const sleeve = this.#pick();
      if (sleeve) this.onSelect(sleeve.userData.sleeve); // de RecordSleeve die bij deze groep hoort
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

    const groups = this.shelves.flatMap((shelf) => shelf.group.children);
    const [hit] = this.raycaster.intersectObjects(groups, true);
    if (!hit) return null;

    // Zit er iets vóór de hoes? Verder dan de hoes hoeven we niet te zoeken.
    this.raycaster.far = hit.distance;
    if (this.raycaster.intersectObjects(this.occluders, true).length > 0) return null;

    // De straal raakt een klein onderdeel (een mesh). We klimmen omhoog tot
    // de groep van de hoes: die heeft een liedje in userData.
    let object = hit.object;
    while (object && !object.userData.song) object = object.parent;
    return object;
  }

  // Elke frame, want de hoezen schuiven ook onder een stilstaande muis door.
  update() {
    const hovered = this.inside && !this.press ? this.#pick() : null;
    for (const shelf of this.shelves) shelf.hovered = hovered?.parent === shelf.group ? hovered : null;
    this.domElement.style.cursor = hovered ? 'pointer' : '';
  }
}
