import { AdditiveBlending, Color, Group, InstancedBufferAttribute, Sprite, SpriteNodeMaterial } from 'three/webgpu';
import { exp, float, instancedBufferAttribute, mix, oneMinus, sin, smoothstep, time, uniform, uv, vec2, vec3 } from 'three/tsl';

// VRAAG: Zijn dit er genoeg, of mag het voller of net rustiger?
// ANTWOORD:
const CRYSTAL_COUNT = 70;
const ORB_COUNT = 60;

// VRAAG: De kristallen zijn gedimd en fonkelen minder. Goed zo, of mogen ze ook kleiner?
// 1 = fel wit, 0 = onzichtbaar.
// ANTWOORD: Niet verder dimmen.
const CRYSTAL_BRIGHTNESS = 0.4;

// VRAAG: De bolletjes liet ik even fel. Moeten die ook gedimd worden?
// ANTWOORD: Nee, de bolletjes blijven zo.

// VRAAG: In het referentiebeeld zweven ook muzieknoten. Die staan niet in issue #11,
// dus ze zijn er nog niet. Willen jullie daar een apart issue voor?
// ANTWOORD:

// De doos waarin alles zweeft. De camera staat op z = 7.5: we blijven daar ruim
// vandaan, anders vult één bolletje het hele scherm.
const BOX = { minX: -9, maxX: 9, minY: -2, maxY: 6.5, minZ: -9, maxZ: 3 };

// Vaste "willekeurige" getallen (0..1): zo is de verdeling bij elke herlaad dezelfde.
function createRandom(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

// Elke soort deeltje is één Sprite (een vlakje dat altijd naar de camera kijkt) met een
// `count`. De GPU tekent alle kopieën in één keer (instancing): dat houdt de site vlot.
function createSprites({ count, seed, minSize, maxSize, drift }) {
  const random = createRandom(seed);
  const between = (min, max) => min + random() * (max - min);

  const positions = new Float32Array(count * 3);
  const extras = new Float32Array(count * 3); // per deeltje: grootte, fase, tempo
  for (let i = 0; i < count; i++) {
    positions[i * 3] = between(BOX.minX, BOX.maxX);
    positions[i * 3 + 1] = between(BOX.minY, BOX.maxY);
    positions[i * 3 + 2] = between(BOX.minZ, BOX.maxZ);
    // random() * random() geeft vaker een klein getal: veel kleine, een paar grote
    extras[i * 3] = minSize + random() * random() * (maxSize - minSize);
    extras[i * 3 + 1] = between(0, Math.PI * 2);
    extras[i * 3 + 2] = between(0.2, 0.5);
  }

  const base = instancedBufferAttribute(new InstancedBufferAttribute(positions, 3));
  const extra = instancedBufferAttribute(new InstancedBufferAttribute(extras, 3));
  const size = extra.x;
  const phase = extra.y;
  const t = time.mul(extra.z).add(phase);

  const material = new SpriteNodeMaterial({
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  material.fog = false;
  // Traag rond de eigen plek zweven; elke as een ander tempo, dus geen saaie cirkel.
  material.positionNode = base.add(vec3(sin(t.mul(0.7)), sin(t), sin(t.mul(0.5).add(1))).mul(drift));

  const sprite = new Sprite(material);
  sprite.count = count;
  sprite.frustumCulled = false; // three.js kent de plekken van de kopieën niet
  return { sprite, material, size, phase, t };
}

// Kleine witte ruitjes die traag kantelen.
function createCrystals() {
  const { sprite, material, size, phase, t } = createSprites({
    count: CRYSTAL_COUNT, seed: 11, minSize: 0.12, maxSize: 0.42, drift: 0.35,
  });

  // Afwisselend smal en breed: zo lijkt een plat ruitje in 3D rond te draaien.
  const turn = sin(t.mul(1.5)).mul(0.25).add(0.65);
  material.scaleNode = vec2(size.mul(turn), size);
  material.rotationNode = sin(t.mul(0.4)).mul(0.6).add(sin(phase).mul(0.4));

  // Ruit: |x| + |y| is kleiner dan 1 binnen de ruit en groter erbuiten.
  const p = uv().sub(0.5).abs().mul(2);
  const d = p.x.add(p.y);
  const shape = oneMinus(smoothstep(0.55, 0.65, d));
  const halo = exp(d.mul(-4)).mul(0.5).mul(oneMinus(smoothstep(0.7, 1, d)));
  const twinkle = sin(t.mul(2)).mul(0.1).add(0.9);

  material.colorNode = vec3(0.9, 0.8, 1);
  material.opacityNode = shape.add(halo).mul(twinkle).mul(CRYSTAL_BRIGHTNESS);
  return sprite;
}

// Zachte, wazige bolletjes. Het waas is geen dure blur: het licht dooft gewoon
// langzaam uit van het midden naar de rand.
function createOrbs() {
  const { sprite, material, size, phase, t } = createSprites({
    count: ORB_COUNT, seed: 42, minSize: 0.12, maxSize: 0.5, drift: 0.6,
  });

  material.scaleNode = vec2(size);

  const d = uv().sub(0.5).length().mul(2); // 0 = midden, 1 = rand
  const soft = oneMinus(smoothstep(0, 1, d));
  const pulse = sin(t.mul(2)).mul(0.3).add(0.7);

  const pink = uniform(new Color('#FF8FD8'));
  const lilac = uniform(new Color('#C9A6FF'));
  material.colorNode = mix(pink, lilac, sin(phase).mul(0.5).add(0.5));
  material.opacityNode = soft.mul(soft).mul(pulse).mul(float(0.6));
  return sprite;
}

export function createParticles() {
  const group = new Group();
  group.add(createCrystals(), createOrbs());
  return group;
}
