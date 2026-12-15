import * as THREE from 'three';
import { createExhaust, createShips } from './fleet-ship.js';
import { createSpeedStreaks } from './fleet-speed.js';
import { createWorld, planetRadius, randomUnit } from './fleet-world.js';
import { advanceFleet } from './race-boost.js';

const radii = [15.46, 13.79, 12.37, 16.94, 11.37];
const launchAngles = [1.17, .91, 1.47, 1.81, .66, 2.18, 2.55, .38, 3.45, 5.02];
const cruiseRate = .41;
const baseFov = 45;
const up = new THREE.Vector3(0, 1, 0);
const clamp = THREE.MathUtils.clamp;
const softTurn = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const clearanceSteps = [1, .69, .39, 0];

export async function createFleet(canvas, capacity) {
  const context = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
  if (!context) return null;
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.setClearColor(0x060914);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(baseFov, 1, .16, 280);
  const world = await createWorld(scene, radii);
  const ships = createShips(scene, capacity);
  const exhaust = createExhaust(scene, capacity);
  const speedStreaks = createSpeedStreaks(scene);
  const key = new THREE.DirectionalLight(0xffeedc, 2.75);
  const reflected = new THREE.DirectionalLight(0x7aabf1, 2.15);
  const ambient = new THREE.HemisphereLight(0xc1dcff, 0x334a70, 1.63);
  scene.add(key, reflected, ambient);

  const craft = new THREE.Object3D();
  const slots = Array.from({ length: capacity }, (_, slot) => {
    const lane = slot % radii.length;
    const wave = Math.floor(slot / radii.length);
    return {
      radius: radii[lane] + (randomUnit(slot, 1) - .5) * .17,
      start: launchAngles[wave] + (lane - 2) * .054 + (randomUnit(slot, 2) - .5) * .073,
      scale: .235 + randomUnit(slot, 4) * .070,
      speed: cruiseRate * (15 / radii[lane]) ** .45 + (randomUnit(slot, 7) - .5) * .17,
      rhythm: .32 + randomUnit(slot, 5) * .12,
      sway: .061 + randomUnit(slot, 6) * .051,
    };
  });
  const pose = new THREE.Matrix4();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const dorsal = new THREE.Vector3();
  const bearing = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const label = new THREE.Vector3();
  const pivot = new THREE.Vector3();
  const pivotView = new THREE.Vector3();
  const nominalPosition = new THREE.Vector3();
  const nominalRotation = new THREE.Quaternion();
  const cameraRight = new THREE.Vector3();
  const yawRotation = new THREE.Quaternion();
  const pitchRotation = new THREE.Quaternion();
  const verticalFov = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  let width = 1;
  let height = 1;
  let distance = 20;
  let centerX = .20;
  let lastTime;
  let flight = 0;
  let cameraFlight = 0;
  let focusAngle;
  let focusRadius;
  let focusHeight;
  let yaw = 0;
  let pitch = 0;
  let zoomTarget = 1;
  let speedCue = 0;
  let subjectX = .7;
  let subjectY = .55;

  function hiddenByEarth(point, eye, radius = planetRadius) {
    bearing.subVectors(point, eye);
    const range = bearing.length();
    bearing.multiplyScalar(1 / range);
    const closest = -eye.dot(bearing);
    const obstruction = radius ** 2 - (eye.lengthSq() - closest * closest);
    return closest > 0 && obstruction > 0 && closest - Math.sqrt(obstruction) < range;
  }

  function updateSpeedCue(fleet, elapsed, moving, reducedMotion) {
    if (!moving || reducedMotion) {
      speedCue = 0;
    } else {
      let impulse = 0;
      for (const [index, ship] of fleet.entries()) {
        const weight = index === 0 ? 1 : ship.inFrame && !ship.behind ? .94 : .43;
        impulse = Math.max(impulse, ship.ignition * weight);
      }
      const response = impulse > speedCue ? 24 : 7.5;
      speedCue = THREE.MathUtils.lerp(speedCue, impulse, 1 - Math.exp(-elapsed * response));
    }
    camera.fov = baseFov + 8.2 * speedCue;
  }

  function frameCamera(leader, dt, moving, reducedMotion) {
    const targetAngle = leader?.angle ?? flight * cruiseRate + slots[0].start;
    const targetRadius = leader?.radius ?? slots[0].radius;
    const targetHeight = leader?.altitude ?? 0;
    if (focusAngle === undefined || !moving) focusAngle = targetAngle;
    // Keep the handoff on the orbit so switching leaders cannot cut the camera through Earth.
    const maxTurn = dt * (1.05 + (leader?.thrust ?? 0) * .74);
    focusAngle += clamp(softTurn(focusAngle, targetAngle), -maxTurn, maxTurn);
    const blend = focusRadius === undefined || !moving ? 1 : 1 - Math.exp(-dt * 5.6);
    focusRadius = THREE.MathUtils.lerp(focusRadius ?? targetRadius, targetRadius, blend);
    focusHeight = THREE.MathUtils.lerp(focusHeight ?? targetHeight, targetHeight, blend);
    pivot.set(Math.sin(focusAngle) * focusRadius, focusHeight, Math.cos(focusAngle) * focusRadius);

    // Vary the distance along the track so even the only ship in the room travels through the shot.
    const lag = 1.10 + (reducedMotion ? .17 : .30) * Math.sin(cameraFlight * 1.03 - .56);
    const route = focusAngle - lag;
    const elevation = .71 + .038 * Math.sin(cameraFlight * .47);
    const reach = Math.cos(elevation) * distance;
    camera.position.set(Math.sin(route) * reach, Math.sin(elevation) * distance, Math.cos(route) * reach);
    camera.lookAt(0, 0, 0);
    camera.rotateZ(-.23 + (reducedMotion ? 0 : .07 * Math.sin(cameraFlight * .49)));
    nominalPosition.copy(camera.position);
    nominalRotation.copy(camera.quaternion);
    cameraRight.set(1, 0, 0).applyQuaternion(nominalRotation);

    const swing = yaw + (reducedMotion ? 0 : .19 * Math.sin(cameraFlight * .57));
    const lift = pitch + (reducedMotion ? 0 : .067 * Math.sin(cameraFlight * .72));
    // Orbit the whole camera pose about the ship to keep the same framing through a drag.
    for (const weight of clearanceSteps) {
      yawRotation.setFromAxisAngle(up, swing * weight);
      pitchRotation.setFromAxisAngle(cameraRight, lift * weight);
      yawRotation.multiply(pitchRotation);
      camera.position.copy(nominalPosition).sub(pivot).applyQuaternion(yawRotation).add(pivot);
      if (camera.position.lengthSq() > (planetRadius + 1.15) ** 2 && !hiddenByEarth(pivot, camera.position, planetRadius + .16)) break;
    }
    camera.quaternion.copy(nominalRotation).premultiply(yawRotation);
    camera.updateMatrixWorld();

    // Camera space keeps the followed ship inside the composition on narrow projectors too.
    pivotView.copy(pivot).applyMatrix4(camera.matrixWorldInverse);
    const screenScale = .5 / (-pivotView.z * verticalFov);
    const rawX = centerX + pivotView.x * screenScale * height / width;
    const rawY = .518 - pivotView.y * screenScale;
    subjectX = clamp(rawX, .54, .87);
    subjectY = clamp(rawY, .31, .78);
    const lensScale = camera.zoom * verticalFov / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const safeX = subjectX - (rawX - centerX) * lensScale;
    const safeY = subjectY - (rawY - .518) * lensScale;
    camera.setViewOffset(width, height, (.5 - safeX) * width, (.5 - safeY) * height, width, height);
    world.sun.set(Math.sin(route) * .24 + Math.cos(route) * .60, .73, Math.cos(route) * .24 - Math.sin(route) * .60).normalize();
    key.position.copy(world.sun).multiplyScalar(32);
    reflected.position.set(Math.sin(route) * 8, -9, Math.cos(route) * 8);
  }

  function labelPosition(ship) {
    ship.behind = hiddenByEarth(craft.position, camera.position);
    projected.copy(craft.position).project(camera);
    label.copy(craft.position).addScaledVector(up, craft.scale.x * .32).project(camera);
    ship.screenX = (label.x * .5 + .5) * width;
    ship.screenY = (.5 - label.y * .5) * height;
    ship.depth = camera.position.distanceTo(craft.position);
    ship.inFrame = projected.z >= -1 && projected.z <= 1 && Math.abs(projected.x) < .98 && Math.abs(projected.y) < .96;
  }

  return {
    resize(nextWidth, nextHeight) {
      width = Math.max(1, nextWidth);
      height = Math.max(1, nextHeight);
      const aspect = width / height;
      const radiusOnScreen = clamp(.30 + aspect * .21, .45, .70);
      distance = planetRadius / Math.sin(Math.atan(radiusOnScreen * 2 * verticalFov));
      centerX = Math.max(-.09, .55 - radiusOnScreen / aspect);
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.35, Math.sqrt(1650000 / (width * height)));
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      world.setPixelRatio(pixelRatio);
      exhaust.setPixelRatio(pixelRatio);
      speedStreaks.resize(width, height);
    },
    orbitBy(horizontal, vertical) {
      yaw = clamp(yaw + horizontal, -.48, .53);
      pitch = clamp(pitch + vertical, -.28, .28);
    },
    zoomBy(delta) {
      zoomTarget = clamp(zoomTarget * Math.exp(-delta * .0015), .62, 1.95);
    },
    draw(fleet, time, moving, automaticCamera, reducedMotion) {
      const elapsed = lastTime === undefined ? 0 : clamp((time - lastTime) / 1000, 0, .25);
      const rate = reducedMotion ? .56 : 1;
      const dt = moving ? elapsed * rate : 0;
      lastTime = time;
      camera.zoom = THREE.MathUtils.lerp(camera.zoom, zoomTarget, 1 - Math.exp(-elapsed * 18));
      flight += dt;
      if (automaticCamera) cameraFlight += dt;
      for (const ship of fleet) {
        const slot = ship.flightSlot;
        const orbit = slots[slot];
        const cruise = orbit.sway * (Math.sin(flight * orbit.rhythm + slot * .89) - Math.sin(slot * .89));
        ship.cruiseSpeed = orbit.speed;
        ship.cruiseAngle = flight * orbit.speed + orbit.start + cruise;
      }
      advanceFleet(fleet, time, moving, rate);
      updateSpeedCue(fleet, elapsed, moving, reducedMotion);
      for (const ship of fleet) {
        ship.radius = slots[ship.flightSlot].radius + ship.passing * (reducedMotion ? .42 : .95);
        ship.altitude = .31 * Math.sin(ship.angle * 1.85 + ship.flightSlot * .72) + ship.thrust * .21 + ship.passing * .35;
      }
      frameCamera(fleet[0], dt, moving, reducedMotion);
      world.draw(flight);

      for (const [index, ship] of fleet.entries()) {
        const slot = ship.flightSlot;
        const { scale } = slots[slot];
        const angle = ship.angle;
        const x = Math.sin(angle);
        const z = Math.cos(angle);
        const bank = .34 + .17 * ship.thrust + .26 * ship.passing + .17 * Math.sin(flight * .83 + slot);
        craft.position.set(x * ship.radius, ship.altitude, z * ship.radius);
        forward.set(z, .045 * Math.cos(angle * 1.85 + slot * .72), -x).normalize();
        dorsal.set(x * bank, 1, z * bank);
        right.crossVectors(dorsal, forward).normalize();
        dorsal.crossVectors(forward, right);
        craft.quaternion.setFromRotationMatrix(pose.makeBasis(right, dorsal, forward));
        craft.scale.setScalar(scale);
        craft.updateMatrix();
        ships.place(index, ship.id, craft);
        exhaust.place(index, ship.id, craft, forward, camera.position, flight, ship.thrust, ship.ignition);
        labelPosition(ship);
      }
      ships.flush(fleet.length);
      exhaust.flush(fleet.length, flight);
      speedStreaks.draw(flight, speedCue, subjectX, subjectY);
      renderer.render(scene, camera);
      canvas.dataset.rockets = String(fleet.length);
    },
  };
}
