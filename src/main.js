import { ACESFilmicToneMapping, PMREMGenerator, PointLight, Scene, Vector3 } from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createRenderer } from './core/Renderer.js';
import { CameraRig } from './core/CameraRig.js';
import { startLoop } from './core/Loop.js';
import { createEnvironment } from './world/Environment.js';
import { RecordPlayer } from './world/RecordPlayer.js';
import { SleeveColumn } from './world/SleeveColumn.js';
import { CoverFlow } from './world/CoverFlow.js';
import { SONGS } from './data/songs.js';
import { memoriesForSong } from './data/memories.js';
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

// De cover flow: na de eerste keuze staan de andere hoezen van dat nummer links en rechts van de speler.
const coverFlow = new CoverFlow({
  domElement: renderer.domElement,
  onSelect: (sleeve) => recordChanger.request(sleeve), // na wiel of slepen: vastgeklikt op deze hoes
});
scene.add(coverFlow.group);
coverFlow.fitToScreen(rig.camera, recordPlayer);

// Klik op een hoes: de plaat glijdt eruit en gaat op de platenspeler.
const tweens = new Tweens();
const recordChanger = new RecordChanger({ scene, tweens, recordPlayer, coverFlow });
const picker = new Picker({
  camera: rig.camera,
  domElement: renderer.domElement,
  shelves: [sleeveColumn, coverFlow],
  occluders: [recordPlayer.group],
  onSelect: choose,
});

// Klik op een hoes: in de rij rechts start de cover flow, in de cover flow bladeren we ernaartoe.
function choose(sleeve) {
  if (!coverFlow.active) chooseFromColumn(sleeve);
  else if (coverFlow.sleeves.includes(sleeve)) recordChanger.request(coverFlow.goTo(sleeve));
  // (een wegkrimpende hoes uit de rij rechts aanklikken doet niets)
}

// De eerste keuze (klik in de rij rechts): de cover flow start.
// De aangeklikte hoes gaat in het deksel. Rond de speler komen alleen de ANDERE
// hoezen van hetzelfde nummer; de hoezen van de andere nummers krimpen weg.
function chooseFromColumn(sleeve) {
  if (coverFlow.active || !recordPlayer.recordSpot) return; // al gestart, of speler nog niet geladen
  const { song, memory } = sleeve.group.userData;
  sleeveColumn.close(sleeve);

  // De andere versies van dit nummer. Ze groeien uit de aangeklikte hoes
  // (daar beginnen ze, piepklein) en vliegen dan naar hun plaats in de cover flow.
  const others = memoriesForSong(song.id)
    .filter((other) => other.id !== memory.id)
    .map((other, i) => {
      const version = sleeveColumn.createSleeve(song, other, i + 1);
      sleeve.group.matrixWorld.decompose(version.group.position, version.group.quaternion, version.group.scale);
      version.group.scale.setScalar(0);
      return version;
    });

  recordPlayer.moveToCenter(tweens); // de speler schuift naar het midden...
  coverFlow.start([sleeve, ...others], sleeve); // ...de versies vliegen eromheen...
  recordChanger.request(sleeve); // ...en de aangeklikte hoes gaat meteen naar het deksel
}

// Bladeren in de cover flow: -1 = vorige, 1 = volgende. De plaat wisselt mee.
// Later kan een Vue-knop gewoon browse(1) of browse(-1) aanroepen.
function browse(direction) {
  if (!coverFlow.active) return;
  recordChanger.request(coverFlow.step(direction));
}

window.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowRight') browse(1);
  if (event.key === 'ArrowLeft') browse(-1);
});

// Bij het vergroten/verkleinen van het venster: camera-verhouding en canvasgrootte
// aanpassen, anders wordt het beeld uitgerekt.
window.addEventListener('resize', () => {
  rig.resize();
  renderer.setSize(window.innerWidth, window.innerHeight);
  recordPlayer.fitToScreen(rig.camera); // ander scherm = andere plek voor "links"
  sleeveColumn.fitToScreen(rig.camera);
  coverFlow.fitToScreen(rig.camera, recordPlayer);
});

startLoop(renderer, scene, rig.camera, [
  (delta) => rig.update(delta),
  (delta, elapsed) => recordPlayer.update(delta, elapsed),
  (delta) => sleeveColumn.update(delta),
  (delta) => coverFlow.update(delta),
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
