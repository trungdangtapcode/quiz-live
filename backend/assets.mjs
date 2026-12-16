import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const frontend = new URL('../frontend/', import.meta.url);
const models = new URL('../design-assets/leaderboard/', import.meta.url);
const three = new URL('../', import.meta.resolve('three'));
const html = 'text/html; charset=utf-8';
const script = 'text/javascript; charset=utf-8';
const css = 'text/css; charset=utf-8';
const files = [
  ['/app.js', new URL('app.js', frontend), script],
  ['/styles.css', new URL('styles.css', frontend), css],
  ['/screen.js', new URL('screen.js', frontend), script],
  ['/screen.css', new URL('screen.css', frontend), css],
  ['/monitor.js', new URL('monitor.js', frontend), script],
  ['/monitor.css', new URL('monitor.css', frontend), css],
  ...['orbit', 'earth-day', 'earth-night', 'earth-cloud', 'milky-way']
    .map(name => [`/art/${name}.webp`, new URL(`assets/${name}.webp`, frontend), 'image/webp']),
  ...['scoring.js', 'fleet-3d.js', 'fleet-world.js', 'fleet-ship.js', 'fleet-speed.js', 'race-boost.js'].map(file => [`/${file}`, new URL(file, frontend), script]),
  ...['three.module.js', 'three.core.js'].map(file => [`/three/build/${file}`, new URL(`build/${file}`, three), script]),
  ...['loaders/GLTFLoader.js', 'utils/BufferGeometryUtils.js', 'utils/SkeletonUtils.js']
    .map(file => [`/three/addons/${file}`, new URL(`examples/jsm/${file}`, three), script]),
  ...['rocket_baseA.glb', 'rocket_fuelA.glb', 'rocket_topA.glb']
    .map(file => [`/models/${file}`, new URL(file, models), 'model/gltf-binary']),
];
const [index, hostTemplates, screen, monitor, ...staticAssets] = await Promise.all([
  readFile(new URL('index.html', frontend), 'utf8'),
  readFile(new URL('host-templates.html', frontend), 'utf8'),
  readFile(new URL('screen.html', frontend), 'utf8'),
  readFile(new URL('monitor.html', frontend)),
  ...files.map(async ([path, file, type]) => [path, { type, body: await readFile(file) }]),
]);
const host = index.replace('</body>', () => `${hostTemplates}</body>`);
const importMap = screen.match(/<script type="importmap">([^<]+)<\/script>/)?.[1];
const importMapHash = createHash('sha256').update(importMap).digest('base64');
const screenPolicy = `default-src 'self'; script-src 'self' 'sha256-${importMapHash}'; img-src 'self' data: blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`;

export default new Map([
  ...staticAssets,
  ['/', { type: html, body: index }],
  ['/host', { type: html, body: host }],
  ['/screen', { type: html, body: screen, policy: screenPolicy }],
  ['/monitor', { type: html, body: monitor }],
]);
