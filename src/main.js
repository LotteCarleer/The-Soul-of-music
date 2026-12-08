import { ACESFilmicToneMapping, PMREMGenerator, PointLight, Scene } from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createRenderer } from './core/Renderer.js';
import { CameraRig } from './core/CameraRig.js';
import { startLoop } from './core/Loop.js';
import { createRenderPipeline } from './core/RenderPipeline.js';
import { createEnvironment } from './world/Environment.js';
import { Piano } from './world/Piano.js';
import { NoteRing } from './world/NoteRing.js';
import { SONGS } from './data/songs.js';
import { MEMORIES } from './data/memories.js';
import { Picker } from './interaction/Picker.js';
import { Player } from './audio/Player.js';
import { MemoryPopup } from './ui/MemoryPopup.js';

const renderer = createRenderer();
renderer.toneMapping = ACESFilmicToneMapping;
await renderer.init(); // nodig voordat de PMREMGenerator de renderer kan gebruiken

const scene = new Scene();
const rig = new CameraRig();

createEnvironment(scene);

// Environment map: een onzichtbare "kamer" die de piano weerspiegelt.
// Zonder iets om te weerspiegelen ziet zwarte lak er dof uit.
const pmrem = new PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35; // laag houden, zodat de ruimte donker blijft

// Paars en roze licht, van twee kanten.
const purple = new PointLight(0x8b3dff, 40, 0, 2);
purple.position.set(-3, 2.5, 2);
scene.add(purple);

const pink = new PointLight(0xff4fa8, 40, 0, 2);
pink.position.set(3, 2, -2);
scene.add(pink);

const piano = new Piano();
scene.add(piano.group);
piano.load();

const noteRing = new NoteRing(SONGS, renderer.domElement, scene.environment);
scene.add(noteRing.group);
noteRing.load();

// Klik op een noot: het liedje speelt en de popup toont de herinneringen.
const player = new Player();
const popup = new MemoryPopup({ onClose: () => player.stop() });
const picker = new Picker({
  camera: rig.camera,
  domElement: renderer.domElement,
  noteRing,
  occluders: [piano.group],
  onSelect: (song) => {
    player.play(song);
    popup.open(song, MEMORIES.filter((memory) => memory.songId === song.id));
  },
});

// Bij het vergroten/verkleinen van het venster: camera-verhouding en canvasgrootte
// aanpassen, anders wordt het beeld uitgerekt.
window.addEventListener('resize', () => {
  rig.resize();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Scène tekenen met bloom: alleen de noten gloeien.
const pipeline = createRenderPipeline(renderer, scene, rig.camera);

startLoop(renderer, pipeline, [
  (delta) => rig.update(delta),
  (_delta, elapsed) => piano.update(elapsed),
  (delta) => noteRing.update(delta),
  () => picker.update(),
]);
