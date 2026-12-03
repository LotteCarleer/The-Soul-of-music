import { AdditiveBlending, Color, DoubleSide, Group, Mesh, MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu';
import { cameraPosition, cross, exp, float, Fn, mix, normalize, oneMinus, positionLocal, sin, smoothstep, time, uniform, uv, vec3 } from 'three/tsl';

// VRAAG: De linten blijven nu achter de platen (z kleiner dan -2.4), zodat je de
// platen goed blijft zien. Mag er ook een lint vóór de piano langs zwiepen?
// ANTWOORD:

// VRAAG: Is dit het juiste tempo? Hoger = sneller zwiepen.
// ANTWOORD:
const SPEED = 0.3;

// VRAAG: Met "stripes" bedoelden jullie deze linten, toch? Of (ook) de strepen in de
// lichtgordijnen? Die regel je met `streaks` in LightCurtain.js.
// ANTWOORD:

// VRAAG: Zijn de linten zo rustig genoeg? 1 = vol, 0 = onzichtbaar.
// ANTWOORD: Nee, nog wat meer dimmen (van 0.4 naar 0.25).
const BRIGHTNESS = 0.25;

const LENGTH = 30; // van links naar rechts, ruim breder dan het scherm
const SEGMENTS = 120; // genoeg stukjes om vloeiend te buigen

// y = hoogte, z = diepte, slope = schuin omhoog (+) of omlaag (-), wave = hoe hard het buigt,
// width = breedte van de gloed, strength = helderheid, phase = verschuiving in de tijd
const RIBBONS = [
  { y: 2.4, z: -3.6, slope: 0.03, wave: 0.9, width: 1.0, strength: 1.0, phase: 0.0, color: '#FF6FC8' },
  { y: 1.0, z: -5.0, slope: -0.04, wave: 0.8, width: 0.8, strength: 0.6, phase: 2.2, color: '#FFB8EC' },
  { y: 4.6, z: -6.5, slope: -0.12, wave: 0.6, width: 1.6, strength: 0.3, phase: 4.0, color: '#B88CFF' },
  { y: -0.4, z: -4.2, slope: 0.06, wave: 0.7, width: 0.8, strength: 0.4, phase: 5.3, color: '#F05ACF' },
];

// Eén lint: een lang, plat vlak. De GPU buigt het, dus JavaScript heeft per frame geen werk.
function createRibbon({ y, z, slope, wave, width, strength, phase, color }) {
  // Lengte en breedte zijn 1: de shader hieronder bepaalt de echte vorm.
  const geometry = new PlaneGeometry(1, 1, SEGMENTS, 1);

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    blending: AdditiveBlending, // licht telt op bij wat erachter zit
    depthWrite: false, // een lint verbergt niets, het is maar licht
    side: DoubleSide,
  });
  material.fog = false;

  const t = time.mul(SPEED).add(phase);

  // ── 1. De kromme: geef een plek langs het lint (0..1), krijg een punt in de ruimte ──
  // Twee trage golven door elkaar ogen natuurlijker dan één.
  const curve = Fn(([s]) => {
    const x = s.sub(0.5).mul(LENGTH);
    const height = sin(x.mul(0.32).add(t)).add(sin(x.mul(0.17).sub(t.mul(0.7))).mul(0.7)).mul(wave);
    const depth = sin(x.mul(0.25).add(t.mul(0.6))).mul(0.6);
    return vec3(x, height.add(x.mul(slope)).add(y), depth.add(z));
  });

  // ── 2. Vertex: het lint langs de kromme leggen ──
  const s = uv().x;
  const center = curve(s);
  // Richting van de kromme: een punt net verder min het punt hier.
  const direction = curve(s.add(0.002)).sub(center);
  // cross() geeft de zijwaartse richting die het lint naar de camera laat kijken,
  // zodat je het nooit op zijn dunne kant ziet.
  const side = normalize(cross(direction, cameraPosition.sub(center)));
  material.positionNode = center.add(side.mul(positionLocal.y).mul(width));

  // ── 3. Fragment: een dunne witte kern met een zachte gekleurde gloed ──
  const d = uv().y.sub(0.5).abs().mul(2); // 0 = midden van het lint, 1 = rand
  const core = exp(d.mul(d).mul(-260)); // smal en fel
  // exp() wordt nooit helemaal 0; maal (1 - d) zorgt dat je geen harde rand ziet.
  const glow = exp(d.mul(d).mul(-9)).mul(oneMinus(d)).mul(0.5);

  // De uiteinden doven uit en er loopt traag een lichtgolf door het lint.
  const ends = smoothstep(0, 0.15, s).mul(oneMinus(smoothstep(0.85, 1, s)));
  const shimmer = sin(s.mul(9).sub(t.mul(2))).mul(0.15).add(0.85);

  material.colorNode = mix(uniform(new Color(color)), vec3(1), core.mul(0.5));
  material.opacityNode = core.add(glow).mul(ends).mul(shimmer).mul(float(strength * BRIGHTNESS));

  const ribbon = new Mesh(geometry, material);
  // Three.js kent alleen het vlak van 1 bij 1 en zou het lint soms onterecht weglaten.
  ribbon.frustumCulled = false;
  return ribbon;
}

export function createLightRibbons() {
  const group = new Group();
  for (const ribbon of RIBBONS) group.add(createRibbon(ribbon));
  return group;
}
