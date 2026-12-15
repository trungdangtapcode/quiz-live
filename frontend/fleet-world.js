import * as THREE from 'three';

export const planetRadius = 10;
const atmosphereRadius = 10.54;
const twoPi = Math.PI * 2;

const worldVertex = `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const surfaceFragment = `
  uniform sampler2D dayMap, nightMap, cloudMap;
  uniform vec3 sun;
  uniform float cloudOffset;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec2 vUv;
  void main() {
    vec3 normal = normalize(vNormal);
    vec3 eye = normalize(cameraPosition - vWorld);
    float illumination = dot(normal, sun);
    float daytime = smoothstep(-.17, .36, illumination);
    vec3 land = texture2D(dayMap, vUv).rgb;
    float ocean = smoothstep(.012, .105, land.b - max(land.r, land.g));
    vec3 water = land * vec3(.75, 1.34, 1.83) + vec3(.001, .010, .028);
    vec3 albedo = mix(land * vec3(1.05, 1.15, 1.02), water, ocean);
    float cloudShadow = texture2D(cloudMap, vUv + vec2(cloudOffset + .006, .004)).r;
    float diffuse = .23 + .92 * max(0.0, illumination);
    vec3 color = albedo * mix(.16, diffuse, daytime) * (1.0 - cloudShadow * .20 * daytime);
    float specular = pow(max(0.0, dot(normal, normalize(sun + eye))), 38.0);
    color += vec3(.48, .65, .79) * specular * ocean * daytime * (1.0 - cloudShadow * .7) * .48;
    float nightLight = texture2D(nightMap, vUv).r;
    color += vec3(1.0, .55, .22) * pow(nightLight, 1.33) * (1.0 - daytime) * .88;
    float horizon = pow(1.0 - max(0.0, dot(normal, eye)), 3.25);
    color += vec3(.017, .17, .5) * horizon * (.17 + .7 * daytime);
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const cloudsFragment = `
  uniform sampler2D cloudMap;
  uniform vec3 sun;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec2 vUv;
  void main() {
    float cover = texture2D(cloudMap, vUv).r;
    float alpha = smoothstep(.10, .92, cover);
    float relief = cover - texture2D(cloudMap, vUv + vec2(.002, .001)).r;
    float day = smoothstep(-.20, .63, dot(normalize(vNormal), sun));
    vec3 color = mix(vec3(.016, .040, .082), vec3(.73, .90, 1.07), day) * (1.0 + .6 * relief);
    gl_FragColor = vec4(color, alpha * .81);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const atmosphereFragment = `
  uniform vec3 sun;
  varying vec3 vWorld;
  void main() {
    const float ground = ${planetRadius.toFixed(2)};
    const float sky = ${atmosphereRadius.toFixed(2)};
    vec3 ray = normalize(vWorld - cameraPosition);
    float along = dot(cameraPosition, ray);
    float missSquared = dot(cameraPosition, cameraPosition) - along * along;
    float skyDepth = sqrt(max(0.0, sky * sky - missSquared));
    float start = -along - skyDepth;
    float stop = -along + skyDepth;
    if (missSquared < ground * ground) {
      stop = -along - sqrt(ground * ground - missSquared);
    }
    float stepSize = max(0.0, stop - start) * .2;
    float scattering = 0.0;
    float twilight = 0.0;
    for (int i = 0; i < 5; i++) {
      vec3 samplePoint = cameraPosition + ray * (start + (float(i) + .5) * stepSize);
      float density = exp(-max(0.0, length(samplePoint) - ground) * 7.4);
      float lighting = dot(normalize(samplePoint), sun);
      scattering += density * (.045 + .955 * smoothstep(-.20, .54, lighting));
      twilight += density * (1.0 - smoothstep(.06, .37, abs(lighting + .045)));
    }
    float phase = .69 + .31 * pow(dot(ray, sun), 2.0);
    float opacity = 1.0 - exp(-scattering * stepSize * 1.27 * phase);
    vec3 blue = mix(vec3(.06, .33, .89), vec3(.13, .57, 1.0), opacity);
    vec3 amber = vec3(.65, .19, .065) * min(1.0, twilight * stepSize) * .30;
    gl_FragColor = vec4(blue + amber, opacity * .84);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function makeEarth(scene, textures, sun) {
  const [dayMap, nightMap, cloudMap] = textures;
  const sunUniform = { value: sun };
  const cloudOffset = { value: 0 };
  const axis = new THREE.Group();
  axis.rotation.z = -.23;
  const surface = new THREE.Mesh(new THREE.SphereGeometry(planetRadius, 112, 72), new THREE.ShaderMaterial({
    vertexShader: worldVertex,
    fragmentShader: surfaceFragment,
    uniforms: { dayMap: { value: dayMap }, nightMap: { value: nightMap }, cloudMap: { value: cloudMap }, sun: sunUniform, cloudOffset },
  }));
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(planetRadius * 1.011, 96, 60), new THREE.ShaderMaterial({
    vertexShader: worldVertex,
    fragmentShader: cloudsFragment,
    uniforms: { cloudMap: { value: cloudMap }, sun: sunUniform },
    transparent: true,
    depthWrite: false,
  }));
  clouds.renderOrder = 1;
  axis.add(surface, clouds);
  const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(atmosphereRadius, 100, 64), new THREE.ShaderMaterial({
    vertexShader: worldVertex,
    fragmentShader: atmosphereFragment,
    uniforms: { sun: sunUniform },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  atmosphere.renderOrder = 2;
  scene.add(axis, atmosphere);
  return time => {
    const turn = -1.25 + time * .039;
    surface.rotation.y = turn;
    clouds.rotation.y = turn + time * .009;
    cloudOffset.value = time * .009 / twoPi;
  };
}

function makeSky(scene, map) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(230, 48, 32), new THREE.ShaderMaterial({
    uniforms: { map: { value: map } },
    vertexShader: `varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D map; varying vec2 vUv;
      void main() {
        vec3 textureColor = texture2D(map, vUv).rgb;
        vec3 sky = vec3(.0018, .0030, .0087) + textureColor * vec3(.27, .31, .52);
        gl_FragColor = vec4(sky, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
  }));
  sky.rotation.set(.28, .96, .38);
  sky.renderOrder = -10;
  scene.add(sky);

  const stars = new THREE.BufferGeometry();
  const positions = [];
  const sizes = [];
  const colors = [];
  const blue = new THREE.Color(0x93c6ff);
  const gold = new THREE.Color(0xffd4ac);
  const white = new THREE.Color(0xf1f8ff);
  const starColor = new THREE.Color();
  const count = 1350;
  for (let i = 0; i < count; i++) {
    const y = 1 - 2 * (i + .5) / count;
    const angle = i * 2.399963;
    const horizontal = Math.sqrt(1 - y * y);
    const depth = 135 + 77 * randomUnit(i, 4);
    positions.push(Math.sin(angle) * horizontal * depth, y * depth, Math.cos(angle) * horizontal * depth);
    const intensity = randomUnit(i, 10) ** 4;
    sizes.push(1.4 + intensity * 3.7);
    starColor.copy(white).lerp(i % 3 ? blue : gold, randomUnit(i, 3) * .54).multiplyScalar(.31 + intensity * .67);
    colors.push(starColor.r, starColor.g, starColor.b);
  }
  stars.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  stars.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
  stars.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
  const pixelRatio = { value: 1 };
  const starField = new THREE.Points(stars, new THREE.ShaderMaterial({
    uniforms: { pixelRatio },
    vertexShader: `attribute vec3 aColor; attribute float aSize; uniform float pixelRatio; varying vec3 color;
      void main() {
        color = aColor;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * pixelRatio;
      }`,
    fragmentShader: `varying vec3 color;
      void main() {
        float d = length(gl_PointCoord - .5) * 2.0;
        gl_FragColor = vec4(color, exp(-d * d * 6.0) * (1.0 - smoothstep(.6, 1.0, d)));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  starField.renderOrder = -4;
  scene.add(starField);
  return value => { pixelRatio.value = value; };
}

function makeTracks(scene, radii) {
  for (const [lane, radius] of radii.entries()) {
    const guide = new THREE.RingGeometry(radius - .019, radius + .019, 260);
    guide.rotateX(-Math.PI / 2);
    scene.add(new THREE.Mesh(guide, new THREE.MeshBasicMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      color: lane === 0 ? 0xabcfff : 0x6596cc,
      opacity: lane === 0 ? .34 : .22,
    })));
    if (lane !== 0 && lane !== radii.length - 1) continue;
    const ticks = [];
    for (let n = 0; n < 120; n++) {
      const angle = n / 120 * twoPi;
      const inner = radius + .08;
      const outer = inner + (n % 5 === 0 ? .30 : .077);
      const x = Math.sin(angle);
      const z = Math.cos(angle);
      ticks.push(inner * x, .01, inner * z, outer * x, .01, outer * z);
    }
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(ticks, 3));
    scene.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x97bcec, transparent: true, opacity: .46, depthWrite: false })));
  }
}

export function randomUnit(value, salt) {
  const result = Math.sin(value * 127.13 + salt * 71.57) * 43758.5453;
  return result - Math.floor(result);
}

function makeAsteroids(scene) {
  const raw = new THREE.IcosahedronGeometry(1, 3);
  const positions = raw.attributes.position;
  const colors = new Float32Array(positions.count * 3);
  const strata = new THREE.Color();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const ridges = Math.sin(7.2 * x + 3.8 * y) * Math.cos(5.9 * z - 2.0 * x);
    const dents = Math.cos(13.1 * z + 6.0 * y) * Math.sin(13.0 * y - 3.3 * x);
    const radius = .93 + ridges * .15 + dents * .07;
    positions.setXYZ(i, x * radius * 1.26, y * radius * .88, z * radius);
    strata.set(0x7f7b80).multiplyScalar(.73 + .17 * ridges + .12 * dents);
    strata.toArray(colors, i * 3);
  }
  raw.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  raw.computeVertexNormals();
  const rocks = new THREE.InstancedMesh(raw, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92 }), 49);
  rocks.frustumCulled = false;
  rocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(rocks);
  const model = new THREE.Object3D();
  const orbits = Array.from({ length: rocks.count }, (_, i) => ({
    angle: [1.31, .87, 2.06][i] ?? randomUnit(i, 1) * twoPi,
    radius: [17.4, 17.0, 16.2][i] ?? 15 + randomUnit(i, 2) * 9.0,
    y: [-3.05, -2.8, 2.3][i] ?? (randomUnit(i, 3) - .5) * 13,
    scale: [.63, .38, .31][i] ?? .032 + randomUnit(i, 4) ** 2 * .28,
    speed: .079 + (randomUnit(i, 5) - .5) * .046,
    tumble: .12 + randomUnit(i, 6) * .13,
  }));
  return time => {
    for (const [i, rock] of orbits.entries()) {
      const angle = rock.angle + time * rock.speed;
      model.position.set(Math.sin(angle) * rock.radius, rock.y + .3 * Math.sin(angle * 2 + i), Math.cos(angle) * rock.radius);
      model.rotation.set(i * .73 + time * rock.tumble, i * 1.91 + time * .09, -i * .61 + time * .1);
      model.scale.set(rock.scale, rock.scale * (i % 3 ? 1 : .68), rock.scale * (i % 2 ? .81 : 1));
      model.updateMatrix();
      rocks.setMatrixAt(i, model.matrix);
    }
    rocks.instanceMatrix.needsUpdate = true;
  };
}

export async function createWorld(scene, radii) {
  const loader = new THREE.TextureLoader();
  const textures = await Promise.all(['earth-day', 'earth-night', 'earth-cloud', 'milky-way'].map(name => loader.loadAsync(`/art/${name}.webp`)));
  for (const [index, texture] of textures.entries()) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    if (index !== 2) texture.colorSpace = THREE.SRGBColorSpace;
  }
  const sun = new THREE.Vector3();
  const setPixelRatio = makeSky(scene, textures[3]);
  const turnEarth = makeEarth(scene, textures, sun);
  makeTracks(scene, radii);
  const turnRocks = makeAsteroids(scene);
  return {
    sun,
    setPixelRatio,
    draw(time) {
      turnEarth(time);
      turnRocks(time);
    },
  };
}
