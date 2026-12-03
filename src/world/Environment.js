import { Fog, Group } from 'three/webgpu';
import { color, mix, oneMinus, smoothstep, screenUV, vec2 } from 'three/tsl';
import { createLightCurtain } from './LightCurtain.js';
import { createLightRibbons } from './LightRibbons.js';
import { createParticles } from './Particles.js';

export const PALETTE = {
  midnight: '#090817',
  shadow: '#180C31', // randen van het scherm
  glow: '#462270', // gloed in het midden
  violet: '#9A45FF',
  indigo: '#7A50F5',
  pink: '#FF5CC8',
};

// Gordijnen in twee lagen achter elkaar (midden en achteraan).
// VRAAG: Welke 2 gordijnen mogen weg?
// ANTWOORD: De 2 voorste, want die waren het grootst en het felst.
// Verre lagen zijn breder en vervagen meer, dat geeft diepte en parallax.
const CURTAINS = [
  // middelste laag
  { x: -6.5, z: -5, width: 3.5, bottom: PALETTE.indigo, top: PALETTE.violet, phase: 4.3 },
  { x: -1.8, z: -5.5, width: 3.5, bottom: PALETTE.pink, top: PALETTE.indigo, phase: 1.2 },
  { x: 2.6, z: -5, width: 3.5, bottom: PALETTE.violet, top: PALETTE.indigo, phase: 3.4 },
  { x: 7.2, z: -5.5, width: 3.5, bottom: PALETTE.pink, top: PALETTE.violet, phase: 5.6 },
  // achterste laag
  { x: -9, z: -10, width: 5, bottom: PALETTE.violet, top: PALETTE.indigo, phase: 0.7 },
  { x: -3, z: -11, width: 5, bottom: PALETTE.indigo, top: PALETTE.violet, phase: 2.8 },
  { x: 3, z: -10.5, width: 5, bottom: PALETTE.pink, top: PALETTE.indigo, phase: 4.9 },
  { x: 9, z: -11, width: 5, bottom: PALETTE.indigo, top: PALETTE.violet, phase: 6.1 },
];

// VRAAG: De ruimte is nu iets donkerder. Is dit genoeg, of mogen vooral de randen nog
// donkerder? Pas `glow` (midden) en `shadow` (randen) hierboven aan.
// ANTWOORD: Nog een beetje donkerder (ongeveer 20%).

// VRAAG: De gordijnen zijn mee gedimd (van 1.6 naar 1.2). Goed zo, of moeten ze net
// de felste blikvanger blijven? Hoger = feller.
// ANTWOORD: Nog meer dimmen (van 1.2 naar 0.8).
const CURTAIN_STRENGTH = 0.8;

// Bouwt de droomruimte: achtergrond, fog, lichtgordijnen, lichtlinten en deeltjes.
export function createEnvironment(scene) {
  // Achtergrond als TSL-verloop: een paarse gloed in het midden, donkerder naar de randen.
  // screenUV is de positie op het scherm (0..1). We meten hoe ver een pixel van het
  // midden ligt; hoe verder, hoe minder gloed.
  const fromCenter = screenUV.sub(vec2(0.5, 0.5)).length();
  scene.backgroundNode = mix(
    color(PALETTE.shadow),
    color(PALETTE.glow),
    oneMinus(smoothstep(0.0, 0.75, fromCenter)),
  );

  // Fog voor de piano en de platen. Bewust niet lichter gemaakt: de fogkleur
  // verandert ook hoe de piano en de platen eruitzien.
  scene.fog = new Fog(PALETTE.midnight, 6, 22);

  const curtains = new Group();
  for (const c of CURTAINS) {
    const curtain = createLightCurtain({
      width: c.width,
      colorBottom: c.bottom,
      colorTop: c.top,
      phase: c.phase,
      height: 18,
      strength: CURTAIN_STRENGTH,
    });
    curtain.position.set(c.x, 3, c.z);
    curtain.rotation.y = Math.sin(c.phase) * 0.25; // niet allemaal recht naar de camera
    curtains.add(curtain);
  }
  scene.add(curtains);

  // Deze bewegen volledig op de GPU en hebben dus geen update() in main.js nodig.
  const ribbons = createLightRibbons();
  const particles = createParticles();
  scene.add(ribbons, particles);

  return { curtains, ribbons, particles };
}
