import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { randomUnit } from './fleet-world.js';

const engineOffsets = [-.44, .44];
const liveries = [0x3aacd1, 0xd5a25c, 0x817bc6, 0x55b69d, 0xb36f87, 0x8ca7c8].map(value => new THREE.Color(value));

function plate(outline, depth, y, bevel = .028) {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 });
  return geometry.rotateX(-Math.PI / 2).translate(0, y, 0);
}

function hull(sections, top) {
  const rings = sections.map(([z, width, crown, keel]) => [
    [-width * .61, crown, z], [width * .61, crown, z], [width, crown * .24, z],
    [width * .69, keel, z], [-width * .69, keel, z], [-width, crown * .24, z],
  ]);
  const surface = [];
  for (let i = 0; i < rings.length - 1; i++) {
    for (const side of top ? [0, 1, 5] : [2, 3, 4]) {
      const next = (side + 1) % 6;
      const [a, b, c, d] = [rings[i][side], rings[i][next], rings[i + 1][side], rings[i + 1][next]];
      surface.push(...a, ...b, ...c, ...b, ...d, ...c);
    }
  }
  if (!top) {
    const nose = rings[0];
    const tail = rings.at(-1);
    for (let i = 1; i < 5; i++) surface.push(...nose[0], ...nose[i + 1], ...nose[i], ...tail[0], ...tail[i], ...tail[i + 1]);
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(surface, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function shipParts() {
  const materials = {
    ceramic: new THREE.MeshStandardMaterial({ color: 0xd9e2eb, metalness: .24, roughness: .37 }),
    panels: new THREE.MeshStandardMaterial({ color: 0x93a1b0, metalness: .42, roughness: .43 }),
    armor: new THREE.MeshStandardMaterial({ color: 0x334257, metalness: .38, roughness: .51 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x7e8894, metalness: .64, roughness: .34 }),
    trim: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: .31, roughness: .43 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x25496b, metalness: .31, roughness: .24, clearcoat: .75, emissive: 0x102237, emissiveIntensity: .75 }),
    emitter: new THREE.MeshBasicMaterial({ color: 0x88dcff, toneMapped: false }),
  };
  const surfaces = new Map();
  function add(material, geometry) {
    if (geometry.index) geometry = geometry.toNonIndexed();
    // Keep only the attributes all of the pieces use after baking their transforms.
    for (const attribute of Object.keys(geometry.attributes)) if (attribute !== 'position' && attribute !== 'normal') geometry.deleteAttribute(attribute);
    if (!surfaces.has(material)) surfaces.set(material, []);
    surfaces.get(material).push(geometry);
  }
  const sections = [
    [1.16, .043, .018, -.026], [.84, .16, .104, -.084], [.37, .315, .198, -.15],
    [-.22, .397, .235, -.17], [-.76, .35, .162, -.144], [-1.02, .265, .118, -.13],
  ];
  add('ceramic', hull(sections, true));
  add('armor', hull(sections, false));
  add('glass', new THREE.SphereGeometry(1, 20, 12).scale(.207, .206, .443).rotateX(-.06).translate(0, .146, .303));
  add('panels', plate([[-.13, -.17], [.13, -.17], [.197, -.55], [.142, -.84], [-.142, -.84], [-.197, -.55]], .033, .188));

  for (const side of [-1, 1]) {
    const mirror = outline => outline.map(([x, z]) => [x * side, z]);
    add('armor', plate(mirror([[.21, .54], [.47, .40], [1.04, -.32], [1.15, -.71], [.94, -.93], [.57, -.77], [.31, -1.02], [.21, -.43]]), .091, -.041, .033));
    add('ceramic', plate(mirror([[.284, .425], [.475, .298], [1.038, -.49], [1.073, -.651], [.886, -.807], [.564, -.65], [.412, -.72], [.286, -.35]]), .037, .042));
    add('panels', plate(mirror([[.552, .10], [.938, -.41], [1.017, -.60], [.912, -.692], [.664, -.57]]), .009, .085, .008));
    add('trim', plate(mirror([[.595, .035], [.692, -.087], [.801, -.562], [.747, -.574], [.624, -.396]]), .011, .102, .007));
    add('trim', plate(mirror([[.071, .936], [.111, .856], [.208, .573], [.181, .531], [.108, .735]]), .012, .083, .008));
    add('armor', new THREE.BoxGeometry(.089, .042, .332).rotateY(side * .20).translate(side * .265, .212, -.45));
    add('emitter', new THREE.BoxGeometry(.048, .022, .131).rotateY(side * -.42).translate(side * 1.058, .095, -.659));
    for (const z of [-.31, -.40, -.49]) {
      add('steel', new THREE.BoxGeometry(.085, .013, .025).translate(side * .263, .241, z));
    }
    const x = .44 * side;
    add('panels', new THREE.CylinderGeometry(.126, .205, .79, 14).rotateX(Math.PI / 2).translate(x, -.034, -.703));
    add('steel', new THREE.TorusGeometry(.164, .041, 6, 16).translate(x, -.034, -1.107));
    add('armor', new THREE.CylinderGeometry(.161, .109, .13, 14).rotateX(Math.PI / 2).translate(x, -.034, -1.095));
    add('emitter', new THREE.CircleGeometry(.113, 16).rotateY(Math.PI).translate(x, -.034, -1.164));
  }
  return [...surfaces].map(([name, geometries]) => ({ geometry: mergeGeometries(geometries), material: materials[name], tint: name === 'trim' }));
}

export function createShips(scene, capacity) {
  const parts = shipParts().map(part => {
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    return { mesh, tint: part.tint };
  });
  return {
    place(index, id, transform) {
      for (const { mesh, tint } of parts) {
        mesh.setMatrixAt(index, transform.matrix);
        if (tint) mesh.setColorAt(index, liveries[id % liveries.length]);
      }
    },
    flush(count) {
      for (const { mesh } of parts) {
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}

const exhaustVertex = `
  attribute float aHeat;
  attribute float aIgnition;
  varying float heat;
  varying float flash;
  varying vec2 strip;
  void main() {
    heat = aHeat;
    flash = aIgnition;
    strip = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const exhaustFragment = `
  uniform float clock;
  varying float heat;
  varying float flash;
  varying vec2 strip;
  void main() {
    float age = strip.x;
    float core = 1.0 - abs(strip.y * 2.0 - 1.0);
    float burn = smoothstep(.02, .75, heat);
    float overtake = smoothstep(.68, 1.40, heat);
    float flare = pow(core, 3.2) * pow(1.0 - age, 1.8);
    float wake = pow(core, 1.5) * pow(1.0 - age, 1.2);
    float pulse = .93 + .07 * sin(age * 33.0 - clock * 14.0);
    float nozzle = exp(-age * 24.0) * pow(core, 1.8);
    float cell = 1.0 - abs(fract(age * 8.5 - .12) * 2.0 - 1.0);
    float diamonds = pow(core, 4.0) * smoothstep(.50, .95, cell) * exp(-age * 5.0) * burn;
    vec3 tint = mix(vec3(.04, .31, .84), vec3(1.0, .24, .023), burn);
    tint = mix(tint, vec3(1.0, .51, .11), overtake);
    float white = clamp(pow(core, 4.0) * (1.0 - age) + diamonds + flash * nozzle * .75, 0.0, 1.0);
    vec3 color = mix(tint, vec3(1.0, .96, .81), white * (.32 + burn * .68));
    float alpha = ((.56 + burn * .43) * flare + (.18 + burn * .26) * wake + diamonds * .30 + flash * nozzle * .71) * pulse;
    gl_FragColor = vec4(color, min(alpha, 1.0));
    #include <colorspace_fragment>
  }
`;

const trailSamples = 30;
const sparksPerEngine = 18;
const particlesPerEngine = sparksPerEngine + 1;
const attribute = (count, length) => new THREE.BufferAttribute(new Float32Array(count * length), length).setUsage(THREE.DynamicDrawUsage);

export function createExhaust(scene, capacity) {
  const engines = capacity * engineOffsets.length;
  const verticesPerEngine = trailSamples * 2;
  const position = attribute(engines * verticesPerEngine, 3);
  const glow = attribute(position.count, 1);
  const ignition = attribute(position.count, 1);
  const coordinates = [];
  const indices = [];
  for (let engine = 0; engine < engines; engine++) {
    for (let j = 0; j < trailSamples; j++) {
      const age = j / (trailSamples - 1);
      const a = engine * verticesPerEngine + j * 2;
      coordinates.push(age, 0, age, 1);
      if (j > 0) indices.push(a - 2, a - 1, a, a - 1, a + 1, a);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', position).setAttribute('aHeat', glow).setAttribute('aIgnition', ignition)
    .setAttribute('uv', new THREE.Float32BufferAttribute(coordinates, 2));
  geometry.setIndex(indices);
  const clock = { value: 0 };
  const plume = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { clock }, vertexShader: exhaustVertex, fragmentShader: exhaustFragment,
    side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  plume.frustumCulled = false;
  plume.renderOrder = 4;
  scene.add(plume);

  const pointGeometry = new THREE.BufferGeometry();
  const sparks = attribute(engines * particlesPerEngine, 3);
  const particleEffect = attribute(sparks.count, 4);
  pointGeometry.setAttribute('position', sparks).setAttribute('aEffect', particleEffect);
  const pixelRatio = { value: 1 };
  const particles = new THREE.Points(pointGeometry, new THREE.ShaderMaterial({
    uniforms: { pixelRatio },
    vertexShader: `attribute vec4 aEffect; uniform float pixelRatio; varying vec3 effect;
      void main() {
        effect = aEffect.xyw;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp((24.0 + aEffect.x * 78.0) * aEffect.z / max(1.0, -view.z), 1.0, 21.0) * pixelRatio;
      }`,
    fragmentShader: `varying vec3 effect;
      void main() {
        float distance = length(gl_PointCoord - .5) * 2.0;
        float alpha = exp(-distance * distance * mix(5.0, 4.0, effect.z)) * (1.0 - smoothstep(.54, 1.0, distance));
        vec3 color = mix(vec3(.13, .55, 1.0), vec3(1.0, .47, .068), smoothstep(.05, .75, effect.x));
        color = mix(color, vec3(1.0, .94, .77), effect.z * exp(-distance * distance * 8.0));
        gl_FragColor = vec4(color, alpha * effect.y);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  particles.frustumCulled = false;
  particles.renderOrder = 5;
  scene.add(particles);

  const nozzle = new THREE.Vector3();
  const side = new THREE.Vector3();
  const center = new THREE.Vector3();
  const sight = new THREE.Vector3();
  const spray = new THREE.Vector3();
  function tailPoint(age, length, time, phase) {
    const trailAngle = age * length;
    const cos = Math.cos(trailAngle);
    const sin = Math.sin(trailAngle);
    const ripple = Math.sin(phase + time * 8.0 - age * 10) * age * .094;
    center.set(nozzle.x * cos - nozzle.z * sin, nozzle.y + ripple, nozzle.z * cos + nozzle.x * sin);
  }
  return {
    setPixelRatio(value) { pixelRatio.value = value; },
    place(index, id, transform, forward, eye, time, heat, flash = 0) {
      const length = .115 + heat * .375 + flash * .14;
      for (const [engine, x] of engineOffsets.entries()) {
        const offset = index * engineOffsets.length + engine;
        const firstParticle = offset * particlesPerEngine;
        const phase = id * .98 + engine * 2.4;
        nozzle.set(x, -.034, -1.166).applyMatrix4(transform.matrix);
        // The one extra point shares the spark draw call and stays at the nozzle.
        sparks.setXYZ(firstParticle, nozzle.x, nozzle.y, nozzle.z);
        particleEffect.setXYZW(firstParticle, heat, Math.min(.86, flash * .76 + heat * .15), 1.4 + flash * 1.35, 1);
        sight.subVectors(eye, nozzle).normalize();
        side.crossVectors(forward, sight).normalize();
        spray.crossVectors(forward, side);
        for (let j = 0; j < trailSamples; j++) {
          const age = j / (trailSamples - 1);
          tailPoint(age, length, time, phase);
          const width = transform.scale.x * .13 + Math.sin(age * Math.PI * .95) * (.062 + heat * .21)
            + flash * .15 * Math.exp(-age * 4);
          const vertex = offset * verticesPerEngine + j * 2;
          position.setXYZ(vertex, center.x - side.x * width, center.y - side.y * width, center.z - side.z * width);
          position.setXYZ(vertex + 1, center.x + side.x * width, center.y + side.y * width, center.z + side.z * width);
          glow.setX(vertex, heat);
          glow.setX(vertex + 1, heat);
          ignition.setX(vertex, flash);
          ignition.setX(vertex + 1, flash);
        }
        for (let j = 0; j < sparksPerEngine; j++) {
          const age = (j / sparksPerEngine + time * 1.15 + phase * .13) % 1;
          tailPoint(age, length * 1.27, time, phase);
          const seed = randomUnit(j + id * 13, engine);
          const spread = (seed - .5) * age * (.36 + heat * .89 + flash * .35);
          const lift = Math.sin(j * 8.53 + phase) * spread * .64;
          center.addScaledVector(side, spread).addScaledVector(spray, lift);
          const particle = firstParticle + j + 1;
          sparks.setXYZ(particle, center.x, center.y, center.z);
          particleEffect.setXYZW(particle, heat, (1 - age * .86) * Math.min(.96, .43 + heat * .40 + flash * .19), .65 + seed * .53, 0);
        }
      }
    },
    flush(count, time) {
      clock.value = time;
      for (const buffer of [position, glow, ignition, sparks, particleEffect]) buffer.needsUpdate = true;
      const enginesInFlight = count * engineOffsets.length;
      geometry.setDrawRange(0, enginesInFlight * (trailSamples - 1) * 6);
      pointGeometry.setDrawRange(0, enginesInFlight * particlesPerEngine);
    },
  };
}
