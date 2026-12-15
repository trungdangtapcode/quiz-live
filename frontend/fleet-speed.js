import * as THREE from 'three';

// Short, feathered streaks at the frame edge keep the fleet and question legible.
export function createSpeedStreaks(scene) {
  const corners = [];
  const seeds = [];
  const indices = [];
  for (let i = 0; i < 32; i++) {
    const first = i * 4;
    corners.push(0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0);
    seeds.push(i, i, i, i);
    indices.push(first, first + 2, first + 1, first + 2, first + 3, first + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  geometry.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 1));
  geometry.setIndex(indices);
  const uniforms = {
    time: { value: 0 },
    strength: { value: 0 },
    focus: { value: new THREE.Vector2() },
    viewport: { value: new THREE.Vector2(1, 1) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute float seed;
      uniform float time, strength;
      uniform vec2 focus, viewport;
      varying vec2 strip;
      varying float opacity, warmth;
      float hash(float n) { return fract(sin(n * 127.1 + 6.71) * 43758.5453); }
      void main() {
        strip = position.xy;
        float angle = (seed + hash(seed * 1.7)) * 0.19634954;
        vec2 heading = vec2(cos(angle), sin(angle));
        vec2 ray = heading * vec2(viewport.y / viewport.x, 1.0);
        vec2 origin = focus * .34;
        vec2 clipDistance = abs(sign(ray) - origin) / max(abs(ray), vec2(.001));
        float edge = min(clipDistance.x, clipDistance.y);
        float life = fract(time * (.91 + hash(seed + 6.0) * .63) + hash(seed + 11.0));
        float radius = mix(.67, 1.08, life);
        float length = mix(.035, .115, hash(seed * 2.6 + 7.3)) * (.62 + strength * .46);
        vec2 normal = vec2(-heading.y, heading.x) * (2.0 / viewport);
        vec2 center = origin + ray * edge * (radius + strip.x * length);
        center += normal * strip.y * mix(1.05, 2.0, hash(seed + 3.2)) * mix(.30, 1.0, strip.x);
        gl_Position = vec4(center, 0.0, 1.0);
        opacity = strength * (.19 + hash(seed + 9.0) * .30)
          * smoothstep(0.0, .29, life) * (1.0 - smoothstep(.72, 1.0, life));
        warmth = hash(seed * 1.5 + 23.1);
      }`,
    fragmentShader: `
      varying vec2 strip;
      varying float opacity, warmth;
      void main() {
        float feather = pow(max(0.0, 1.0 - abs(strip.y)), 2.12);
        float along = smoothstep(0.0, .29, strip.x) * (1.0 - smoothstep(.57, 1.0, strip.x));
        vec3 color = mix(vec3(.22, .49, .78), vec3(.80, .84, .88), warmth * .61);
        gl_FragColor = vec4(color, opacity * feather * along);
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const lines = new THREE.Mesh(geometry, material);
  lines.renderOrder = 12;
  lines.frustumCulled = false;
  lines.visible = false;
  scene.add(lines);
  return {
    resize(width, height) { uniforms.viewport.value.set(width, height); },
    draw(time, strength, x, y) {
      uniforms.time.value = time;
      uniforms.strength.value = strength;
      uniforms.focus.value.set(x * 2 - 1, 1 - y * 2);
      lines.visible = strength > .012;
    },
  };
}
