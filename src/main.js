import { ACESFilmicToneMapping, PMREMGenerator, PointLight, Scene, Vector3 } from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createRenderer } from './core/Renderer.js';
import { CameraRig } from './core/CameraRig.js';
import { startLoop } from './core/Loop.js';
import { createEnvironment } from './world/Environment.js';
import { RecordPlayer } from './world/RecordPlayer.js';
import { VinylRing } from './world/VinylRing.js';
import { SONGS } from './data/songs.js';
import { MEMORIES } from './data/memories.js';
import { Picker } from './interaction/Picker.js';
import { Player } from './audio/Player.js';
import { MemoryPopup } from './ui/MemoryPopup.js';

const renderer = createRenderer();
renderer.toneMapping = ACESFilmicToneMapping;
await renderer.init(); // nodig voordat de PMREMGenerator de renderer kan gebruiken

const scene = new Scene();
// Vaste camera: op (0, 0, 13), recht vooruit kijkend (naar -Z), kijkhoek 38 graden.
// Hij beweegt niet, ook niet met de muis.
const rig = new CameraRig({
  basePosition: new Vector3(0, 0, 13),
  lookAt: new Vector3(0, 0, 0),
  fov: 38,
  followMouse: false,
});

createEnvironment(scene);

// Environment map: een onzichtbare "kamer" die de platenspeler weerspiegelt.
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

// De platenspeler links in beeld. fitToScreen rekent uit waar "links" is
// voor deze camera en deze schermgrootte.
const recordPlayer = new RecordPlayer();
scene.add(recordPlayer.group, recordPlayer.light);
recordPlayer.fitToScreen(rig.camera);
recordPlayer.load();

const vinylRing = new VinylRing(SONGS, renderer.domElement);
scene.add(vinylRing.group);
vinylRing.load();

// Klik op een plaat: het liedje speelt en de popup toont de herinneringen.
const player = new Player();
const popup = new MemoryPopup({ onClose: () => player.stop() });
const picker = new Picker({
  camera: rig.camera,
  domElement: renderer.domElement,
  vinylRing,
  occluders: [recordPlayer.group],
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
  recordPlayer.fitToScreen(rig.camera); // ander scherm = andere plek voor "links"
});

startLoop(renderer, scene, rig.camera, [
  (delta) => rig.update(delta),
  (delta, elapsed) => recordPlayer.update(delta, elapsed),
  (delta) => vinylRing.update(delta),
  () => picker.update(),
]);
