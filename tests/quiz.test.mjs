import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { advanceFleet, launchBoost } from '../frontend/race-boost.js';

const total = 80;

test('a rank-gain boost passes a coasting ship and keeps the gained distance', () => {
  const climber = { cruiseSpeed: .4, orbitLead: 0, score: 200, burn: launchBoost('0:1', 0, { from: 5, to: 2 }) };
  const coasting = { cruiseSpeed: .5, orbitLead: 0, score: 200 };
  const correct = { cruiseSpeed: .4, orbitLead: 0, score: 300, burn: launchBoost('0:1', 0, { from: 1, to: 1 }) };
  const fleet = [climber, coasting, correct];
  function frame(time) {
    for (const ship of fleet) ship.cruiseAngle = ship.cruiseSpeed * time / 1000 + (ship === coasting ? 1.4 : 0);
    advanceFleet(fleet, time, true, 1);
  }
  frame(0);
  assert.ok(climber.angle < coasting.angle);
  assert.ok(climber.thrust > correct.thrust);
  frame(120);
  assert.ok(climber.ignition > correct.ignition && correct.ignition > .6);
  assert.equal(coasting.ignition, 0);
  frame(1400);
  assert.ok(climber.passing > 0);
  assert.equal(climber.ignition, 0);
  assert.equal(coasting.thrust, 0);
  frame(3200);
  assert.ok(climber.angle > coasting.angle);
  assert.ok(climber.orbitLead > correct.orbitLead);
  const passed = climber.orbitLead;
  frame(3200);
  frame(4200);
  assert.equal(climber.orbitLead, passed);
  assert.equal(climber.thrust, 0);
});

async function waitFor(check, label) {
  const expires = performance.now() + 12_000;
  while (!check()) {
    if (performance.now() > expires) throw Error(`Timed out: ${label}`);
    await delay(20);
  }
}

function listen(url, cookie) {
  const controller = new AbortController();
  const client = { latest: null, error: null, close: () => controller.abort() };
  client.done = (async () => {
    try {
      const response = await fetch(url, { headers: cookie ? { cookie } : {}, signal: controller.signal });
      assert.equal(response.status, 200);
      const text = new TextDecoder();
      let pending = '';
      for await (const chunk of response.body) {
        pending += text.decode(chunk, { stream: true });
        const frames = pending.split('\n\n');
        pending = frames.pop();
        for (const frame of frames) {
          if (frame.startsWith('data: ')) client.latest = JSON.parse(frame.slice(6));
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) client.error = error;
    }
  })();
  return client;
}

test('80 live players, projector, simultaneous votes, ranking, reconnect and isolated A/B demo', { timeout: 35_000 }, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'node-quiz-monitor-'));
  const monitorFile = join(folder, 'history.json');
  const child = fork(new URL('../backend/server.mjs', import.meta.url), [], {
    execArgv: [], env: { ...process.env, PORT: '0', HOST: '127.0.0.1', HOST_PIN: '654321', PUBLIC_URL: '', MONITOR_FILE: monitorFile },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const stopped = once(child, 'exit');
  const connections = [];
  t.after(async () => {
    for (const client of connections) client.close();
    child.kill('SIGTERM');
    await Promise.all([stopped, ...connections.map(client => client.done)]);
    await rm(folder, { recursive: true, force: true });
  });
  const [{ port }] = await Promise.race([once(child, 'message'), stopped.then(() => { throw Error('Server stopped'); })]);
  const origin = `http://127.0.0.1:${port}`;

  function call(path, cookie, body) {
    return fetch(origin + path, {
      method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(10_000),
      headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  const addConnection = (cookie, path = '/api/events') => {
    const stream = listen(`${origin}${path}`, cookie);
    connections.push(stream);
    return stream;
  };
  const assertStatus = async (pending, status) => {
    const response = await pending;
    assert.equal(response.status, status);
    await response.json();
  };
  for (const path of ['/', '/host', '/screen', '/app.js', '/styles.css', '/screen.js', '/fleet-3d.js', '/three/build/three.module.js']) {
    const response = await call(path);
    assert.equal(response.status, 200);
    assert.ok((await response.text()).length > 0);
  }
  const playerPage = await (await call('/')).text();
  const hostPage = await (await call('/host')).text();
  assert.doesNotMatch(playerPage, /href="\/(host|monitor|screen)"|Demo A\/B|id="host-nav"/);
  assert.match(hostPage, /Demo A\/B/);
  assert.match(hostPage, /id="host-action"/);
  for (const path of ['/art/orbit.webp', '/models/rocket_baseA.glb', '/models/rocket_fuelA.glb', '/models/rocket_topA.glb']) {
    const response = await call(path);
    assert.equal(response.status, 200);
    assert.ok((await response.arrayBuffer()).byteLength > 0);
  }
  await assertStatus(call('/api/host/action', undefined, { action: 'start' }), 401);
  await assertStatus(call('/api/host/monitor'), 401);
  const login = await call('/api/host/login', undefined, { pin: '654321' });
  assert.equal(login.status, 200);
  const host = login.headers.get('set-cookie').split(';')[0];
  await login.json();
  const share = await (await call('/api/host/share', host)).json();
  assert.equal(share[0].url, origin);
  assert.match(share[0].qr, /^data:image\/png;base64,/);
  const hostConnection = addConnection(host);
  const projector = addConnection(undefined, '/api/screen/events');

  const cookies = await Promise.all(Array.from({ length: total }, async (_, index) => {
    const response = await call('/api/join', undefined, { name: `Bạn ${index + 1}` });
    assert.equal(response.status, 201);
    assert.equal((await response.json()).me.name, `Bạn ${index + 1}`);
    return response.headers.get('set-cookie').split(';')[0];
  }));
  const clients = cookies.map(cookie => addConnection(cookie));
  await waitFor(() => clients.every(client => client.latest) && hostConnection.latest?.onlineCount === total, 'all devices connected');
  await waitFor(() => projector.latest?.playerCount === total, 'projector sees participants in lobby');
  assert.equal(projector.latest.fleet.length, 48);
  assert.equal(new Set(projector.latest.fleet.map(rocket => rocket.id)).size, 48);
  assert.equal('me' in projector.latest, false);
  const before = projector.latest.fleet.map(rocket => rocket.id);
  await assertStatus(call('/api/host/action', host, { action: 'start' }), 200);
  await waitFor(() => clients.every(client => client.latest?.phase === 'question'), 'all see question');
  await waitFor(() => projector.latest?.phase === 'question', 'projector sees question');
  const questionId = clients[0].latest.question.id;
  assert.ok(clients.every(client => !('correct' in client.latest.question)));
  assert.equal('correct' in projector.latest.question, false);
  assert.equal('revealAt' in projector.latest, false);
  assert.ok(projector.latest.fleet.every(player => !player.boost));
  const demo = call('/api/host/demo', host, {});
  const start = performance.now();
  await Promise.all(cookies.map((cookie, index) => assertStatus(call('/api/answer', cookie, { questionId, option: index % 2 }), 200)));
  const answerWindow = performance.now() - start;
  await waitFor(() => hostConnection.latest?.responses === total, 'host sees all answers');
  await waitFor(() => projector.latest?.responses === total, 'projector sees vote count');
  assert.deepEqual(projector.latest.fleet.map(rocket => rocket.id), before);
  await assertStatus(call('/api/answer', cookies[0], { questionId, option: 1 }), 409);
  await assertStatus(call('/api/answer', cookies[0], { questionId, option: 0 }), 200);
  await assertStatus(call('/api/host/action', host, { action: 'reveal' }), 200);
  await waitFor(() => clients.every(client => client.latest?.phase === 'reveal'), 'all see reveal');
  await waitFor(() => projector.latest?.phase === 'reveal', 'projector sees ranking update');
  assert.notDeepEqual(projector.latest.fleet.map(rocket => rocket.id), before);
  assert.deepEqual(projector.latest.question.counts, [40, 40, 0, 0]);
  assert.deepEqual(projector.latest.fleet.slice(0, 2).map(p => [p.rank, p.points]), [[1, 100], [1, 100]]);
  assert.ok(Number.isFinite(projector.latest.revealAt));
  assert.ok(projector.latest.fleet.every(player => player.points ? player.boost?.from === 1 && player.boost.to === 1 : !player.boost));
  assert.equal('revealAt' in clients[0].latest, false);
  assert.deepEqual(hostConnection.latest.question.counts, [40, 40, 0, 0]);
  assert.equal(clients[0].latest.me.points, 0);
  assert.equal(clients[1].latest.me.points, 100);
  assert.equal(hostConnection.latest.leaderboard[0].rank, 1);
  assert.equal(hostConnection.latest.leaderboard[1].rank, 1);
  const rejoined = await (await call('/api/state', cookies[1])).json();
  assert.equal(rejoined.me.selected, 1);
  // A new stream with the same cookie sees the same score without a second player.
  clients[1].close();
  const reconnected = addConnection(cookies[1]);
  await waitFor(() => reconnected.latest?.me.points === 100 && hostConnection.latest?.onlineCount === total, 'reconnect preserves score and count');
  const demoResponse = await demo;
  assert.equal(demoResponse.status, 200);
  const sample = await demoResponse.json();
  assert.equal(sample.sameResult, true);
  assert.ok(sample.main.lightMs > sample.worker.lightMs);
  assert.equal(sample.worker.lightBeforeReport, true);
  assert.equal(sample.io.lightBeforeReport, true);
  assert.equal(sample.io.spans[0].kind, 'await-io');
  assert.equal(sample.main.spans[0].kind, 'main-cpu');
  assert.ok(sample.worker.worker.id > 0);
  assert.ok(sample.main.metrics.eventLoopMaxMs > sample.io.metrics.eventLoopMaxMs);
  const history = await (await call('/api/host/monitor', host)).json();
  assert.equal(history.runs.length, 1);
  assert.ok(history.samples.length > 0);
  assert.equal(history.runs[0].worker.worker.id, sample.worker.worker.id);
  assert.equal(JSON.parse(await readFile(monitorFile, 'utf8')).runs.length, 1);
  const delta = await (await call(`/api/host/monitor?after=${history.samples.at(-1).id}&runAfter=${history.runs[0].id}`, host)).json();
  assert.equal(delta.runs.length, 0);
  await assertStatus(call('/api/host/action', host, { action: 'reset' }), 200);
  await waitFor(() => hostConnection.latest?.phase === 'lobby' && reconnected.latest?.me.points === 0, 'reset');
  await assertStatus(call('/api/host/action', host, { action: 'start' }), 200);
  await assertStatus(call('/api/answer', cookies[0], { questionId, option: 0 }), 409);
  const rounds = hostConnection.latest.questionCount;
  for (let question = 0; question < rounds; question++) {
    await assertStatus(call('/api/host/action', host, { action: 'reveal' }), 200);
    await assertStatus(call('/api/host/action', host, { action: 'next' }), 200);
  }
  await waitFor(() => hostConnection.latest?.phase === 'finished' && reconnected.latest?.phase === 'finished', 'finish event');
  for (const connection of connections) assert.equal(connection.error, null);
  t.diagnostic(`${total} answers acknowledged in ${answerWindow.toFixed(0)} ms from one local load generator. Demo light request: ${sample.main.lightMs.toFixed(1)} ms main, ${sample.worker.lightMs.toFixed(1)} ms worker.`);
});
