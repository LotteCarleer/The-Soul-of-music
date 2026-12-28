import { ACESFilmicToneMapping, PMREMGenerator, PointLight, Scene, Vector3 } from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createRenderer } from './core/Renderer.js';
import { CameraRig } from './core/CameraRig.js';
import { startLoop } from './core/Loop.js';
import { createEnvironment } from './world/Environment.js';
import { RecordPlayer } from './world/RecordPlayer.js';
import { SleeveColumn } from './world/SleeveColumn.js';
import { SONGS } from './data/songs.js';
import { Picker } from './interaction/Picker.js';
import { RecordChanger } from './interaction/RecordChanger.js';
import { Tweens } from './core/Tweens.js';
import { send } from './bridge.js';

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

// Lager gezet (y 2 → 1) en iets zachter (40 → 32), zodat de bovenste platenhoezen
// minder fel zijn. Het midden en de onderkant blijven ongeveer even licht.
const pink = new PointLight(0xff4fa8, 32, 0, 2);
pink.position.set(3, 1, -2);
scene.add(pink);

// De platenspeler links in beeld. fitToScreen rekent uit waar "links" is
// voor deze camera en deze schermgrootte.
const recordPlayer = new RecordPlayer();
scene.add(recordPlayer.group, recordPlayer.light);
recordPlayer.fitToScreen(rig.camera);
const recordPlayerLoaded = recordPlayer.load();

// Rechts: een rij platenhoezen die langzaam omhoog schuift.
const sleeveColumn = new SleeveColumn(SONGS, renderer.domElement);
scene.add(sleeveColumn.group);
sleeveColumn.fitToScreen(rig.camera);
const sleeveColumnLoaded = sleeveColumn.load();

// Klik op een hoes: de plaat glijdt eruit en gaat op de platenspeler.
const tweens = new Tweens();
const recordChanger = new RecordChanger({ scene, tweens, recordPlayer, sleeveColumn });
const picker = new Picker({
  camera: rig.camera,
  domElement: renderer.domElement,
  sleeveColumn,
  occluders: [recordPlayer.group],
  onSelect: (sleeve) => recordChanger.select(sleeve),
});

// Bij het vergroten/verkleinen van het venster: camera-verhouding en canvasgrootte
// aanpassen, anders wordt het beeld uitgerekt.
window.addEventListener('resize', () => {
  rig.resize();
  renderer.setSize(window.innerWidth, window.innerHeight);
  recordPlayer.fitToScreen(rig.camera); // ander scherm = andere plek voor "links"
  sleeveColumn.fitToScreen(rig.camera);
});

startLoop(renderer, scene, rig.camera, [
  (delta) => rig.update(delta),
  (delta, elapsed) => recordPlayer.update(delta, elapsed),
  (delta) => sleeveColumn.update(delta),
  () => picker.update(),
  (delta) => tweens.update(delta),
]);

// Laat de Vue-app weten dat de 3D-wereld klaar is, of dat het laden mislukt is.
try {
  await Promise.all([recordPlayerLoaded, sleeveColumnLoaded]);
  // Twee frames wachten: dan zijn de modellen zeker één keer getekend.
  await nextFrame();
  await nextFrame();
  send('scene:ready');
} catch (error) {
  console.error('De 3D-wereld kon niet laden:', error);
  send('scene:error', { message: 'De 3D-modellen konden niet laden.' });
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}
