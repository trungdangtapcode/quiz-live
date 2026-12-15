import { execFile } from 'node:child_process';
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import QRCode from 'qrcode';
import assets from './assets.mjs';
import questions from './quiz/questions.mjs';
import { createMonitor } from './monitor.mjs';

const runFile = promisify(execFile);
const bind = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT ?? 3013);
const pin = process.env.HOST_PIN || String(randomInt(1_000_000)).padStart(6, '0');
const maxPlayers = 180;
const maxVisibleRockets = 48;
const roundSeconds = 20;
const players = new Map();
const hosts = new Set();
const streams = new Map();
const attempts = new Map();
const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};
let phase = 'lobby';
let game = 0;
let index = -1;
let deadline = null;
let reveal;
let timer;
let broadcastTimer;
let closing = false;
let demoRunning = false;
let share;
let connections = 0;
const monitorFile = process.env.MONITOR_FILE ?? (port ? fileURLToPath(new URL('../data/monitor.json', import.meta.url)) : null);
const monitor = await createMonitor(monitorFile, () => ({ connections, streams: streams.size, players: players.size,
  online: new Set([...streams.values()].map(stream => stream.playerId).filter(Boolean)).size,
  phase, game, question: index + 1,
}));

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function json(response, status, payload, extra = {}) {
  response.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8', ...extra });
  response.end(JSON.stringify(payload));
}

function cookie(request, key) {
  return (request.headers.cookie ?? '').split(';').map(entry => entry.trim())
    .find(entry => entry.startsWith(`${key}=`))?.slice(key.length + 1);
}

function makeCookie(request, key, value) {
  const secure = request.socket.encrypted || process.env.PUBLIC_URL?.startsWith('https:');
  return `${key}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secure ? '; Secure' : ''}`;
}

async function readJson(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    fail(415, 'Yêu cầu dữ liệu JSON.');
  }
  if (Number(request.headers['content-length'] ?? 0) > 4096) fail(413, 'Dữ liệu quá lớn.');
  request.setEncoding('utf8');
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body) > 4096) fail(413, 'Dữ liệu quá lớn.');
  }
  try {
    const value = JSON.parse(body);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* Return a consistent error for malformed JSON. */ }
  fail(400, 'Dữ liệu không hợp lệ.');
}

function rankings(limit = players.size) {
  const ordered = [...players.values()].sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, 'vi'));
  let rank = 0;
  return ordered.slice(0, limit).map((player, i) => {
    if (ordered[i - 1]?.points !== player.points) rank = i + 1;
    return { id: player.number, name: player.name, points: player.points, rank };
  });
}

function snapshot(includeFleet = false) {
  const scoreVisible = phase === 'reveal' || phase === 'finished';
  const activePlayers = new Set(Array.from(streams.values(), ({ playerId }) => playerId).filter(Boolean));
  const question = questions[index];
  const counts = question ? question.options.map(() => 0) : [];
  let responses = 0;
  for (const player of players.values()) {
    const answer = player.answers.get(index);
    if (answer !== undefined) {
      responses++;
      counts[answer]++;
    }
  }
  const ranked = scoreVisible || includeFleet ? rankings(includeFleet ? maxVisibleRockets : 10) : [];
  const projectorReveal = includeFleet && phase === 'reveal' ? reveal : null;
  if (projectorReveal) {
    for (const entry of ranked) {
      const boost = projectorReveal.boosts.get(entry.id);
      if (boost) entry.boost = boost;
    }
  }
  const leaderboard = scoreVisible ? ranked.slice(0, 10).map(({ name, points, rank }) => ({ name, points, rank })) : [];
  const showQuestion = question && phase !== 'finished';
  return {
    phase, game, index, questionCount: questions.length, roundSeconds,
    now: Date.now(), deadline, playerCount: players.size, onlineCount: activePlayers.size, responses, leaderboard,
    ...(includeFleet ? { fleet: ranked } : {}),
    ...(projectorReveal ? { revealAt: projectorReveal.at } : {}),
    question: showQuestion ? {
      id: `${game}:${index}`, prompt: question.prompt, options: question.options,
      ...(scoreVisible ? { correct: question.correct, explanation: question.explanation, counts } : {}),
    } : null,
  };
}

function forPlayer(state, id) {
  const player = players.get(id);
  return { ...state, me: player ? {
    name: player.name, points: player.points, selected: player.answers.get(index) ?? null,
  } : null };
}

function sendState(response, state, playerId) {
  const frame = `data: ${JSON.stringify(state.fleet ? state : forPlayer(state, playerId))}\n\n`;
  if (response.writableLength > 128_000) response.destroy();
  else response.write(frame);
}

function publish() {
  clearTimeout(broadcastTimer);
  broadcastTimer = undefined;
  if (closing) return;
  const state = snapshot();
  let projector;
  for (const [response, { playerId, screen }] of streams) {
    if (screen) projector ??= snapshot(true);
    sendState(response, screen ? projector : state, playerId);
  }
}

function queuePublish() {
  if (!broadcastTimer && !closing) broadcastTimer = setTimeout(publish, 45);
}

function closeQuestion() {
  if (phase !== 'question') return;
  clearTimeout(timer);
  const previousRanks = new Map(rankings().map(({ id, rank }) => [id, rank]));
  const correct = new Set();
  for (const player of players.values()) {
    if (player.answers.get(index) !== questions[index].correct) continue;
    player.points += 100;
    correct.add(player.number);
  }
  const boosts = new Map();
  for (const { id, rank } of rankings()) {
    if (correct.has(id)) boosts.set(id, { from: previousRanks.get(id), to: rank });
  }
  reveal = { at: Date.now(), boosts };
  phase = 'reveal';
  publish();
}

function openQuestion(next) {
  reveal = undefined;
  index = next;
  phase = 'question';
  deadline = Date.now() + roundSeconds * 1000;
  timer = setTimeout(closeQuestion, roundSeconds * 1000);
  publish();
}

function action(name) {
  if (name === 'start' && phase === 'lobby') return openQuestion(0);
  if (name === 'reveal' && phase === 'question') return closeQuestion();
  if (name === 'next' && phase === 'reveal') {
    if (index + 1 < questions.length) return openQuestion(index + 1);
    phase = 'finished';
    deadline = null;
    return publish();
  }
  if (name === 'reset') {
    clearTimeout(timer);
    game++;
    index = -1;
    phase = 'lobby';
    deadline = null;
    reveal = undefined;
    for (const player of players.values()) {
      player.points = 0;
      player.answers.clear();
    }
    return publish();
  }
  fail(409, 'Thao tác này không phù hợp với trạng thái hiện tại.');
}

function hostLogin(request, response, input) {
  const key = request.socket.remoteAddress;
  const now = Date.now();
  const recent = attempts.get(key) ?? [];
  const active = recent.filter(time => now - time < 60_000);
  if (active.length >= 10) fail(429, 'Thử lại sau một phút.');
  const candidate = Buffer.from(String(input.pin ?? ''));
  const actual = Buffer.from(pin);
  if (candidate.length !== actual.length || !timingSafeEqual(candidate, actual)) {
    attempts.set(key, [...active, now]);
    fail(401, 'PIN điều khiển không đúng.');
  }
  attempts.delete(key);
  const token = randomBytes(24).toString('hex');
  hosts.delete(cookie(request, 'quiz_host'));
  hosts.add(token);
  json(response, 200, { ok: true }, { 'Set-Cookie': makeCookie(request, 'quiz_host', token) });
}

async function route(request, response) {
  const url = new URL(request.url, 'http://localhost');
  const path = url.pathname;
  const playerId = cookie(request, 'quiz_player');
  const player = players.get(playerId);
  const isHost = hosts.has(cookie(request, 'quiz_host'));
  if (request.method === 'GET' && assets.has(path)) {
    const { type, body, policy } = assets.get(path);
    response.writeHead(200, { ...headers, 'Content-Type': type, ...(policy ? { 'Content-Security-Policy': policy } : {}) });
    return response.end(body);
  }
  if (request.method === 'GET' && path === '/api/state') {
    return json(response, 200, { ...forPlayer(snapshot(), playerId), isHost });
  }
  if (request.method === 'GET' && (path === '/api/events' || path === '/api/screen/events')) {
    const screen = path === '/api/screen/events';
    if (!screen && !player && !isHost) fail(401, 'Hãy tham gia phòng trước.');
    if (screen && [...streams.values()].filter(stream => stream.screen).length >= 8) fail(503, 'Phòng đã mở quá nhiều màn chiếu.');
    // A participant gets one connection slot per open browser tab, within a room-wide limit.
    if (streams.size >= maxPlayers * 2 + 10) fail(503, 'Phòng đang có quá nhiều kết nối mở. Thử lại sau.');
    response.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' });
    response.write('retry: 1500\n\n');
    const participantId = !screen && player ? playerId : null;
    streams.set(response, { playerId: participantId, screen });
    response.once('close', () => {
      streams.delete(response);
      queuePublish();
    });
    sendState(response, snapshot(screen), participantId);
    return queuePublish();
  }
  if (request.method === 'POST' && path === '/api/join') {
    const { name: suppliedName } = await readJson(request);
    if (player) return json(response, 200, forPlayer(snapshot(), playerId));
    const name = typeof suppliedName === 'string' ? suppliedName.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
    if (!name || [...name].length > 24 || /[\p{Cc}\p{Cf}]/u.test(name)) fail(400, 'Nhập biệt danh từ 1 đến 24 ký tự.');
    if ([...players.values()].some(entry => entry.name.toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi'))) {
      fail(409, 'Biệt danh này đã có người dùng.');
    }
    if (players.size >= maxPlayers) fail(409, 'Phòng đã đủ người.');
    const id = randomBytes(24).toString('hex');
    players.set(id, { number: players.size + 1, name, points: 0, answers: new Map() });
    queuePublish();
    return json(response, 201, forPlayer(snapshot(), id), { 'Set-Cookie': makeCookie(request, 'quiz_player', id) });
  }
  if (request.method === 'POST' && path === '/api/answer') {
    if (!player) fail(401, 'Hãy tham gia phòng trước.');
    const { questionId, option } = await readJson(request);
    if (questionId !== `${game}:${index}`) fail(409, 'Câu hỏi đã thay đổi.');
    if (player.answers.get(index) === option && player.answers.has(index)) return json(response, 200, { saved: true });
    if (phase !== 'question' || Date.now() >= deadline) fail(409, 'Câu hỏi đã khóa.');
    if (!Number.isInteger(option) || option < 0 || option >= questions[index].options.length) fail(400, 'Đáp án không hợp lệ.');
    if (player.answers.has(index)) fail(409, 'Bạn đã chốt một đáp án.');
    player.answers.set(index, option);
    queuePublish();
    return json(response, 200, { saved: true });
  }
  if (request.method === 'POST' && path === '/api/host/login') return hostLogin(request, response, await readJson(request));
  if (!path.startsWith('/api/host/')) fail(404, 'Không tìm thấy trang.');
  if (!isHost) fail(401, 'Hãy nhập PIN điều khiển.');
  if (request.method === 'GET' && path === '/api/host/share') return json(response, 200, await share);
  if (request.method === 'GET' && path === '/api/host/monitor') {
    return json(response, 200, monitor.read(Number(url.searchParams.get('after')) || 0, Number(url.searchParams.get('runAfter')) || 0));
  }
  if (request.method === 'POST' && path === '/api/host/action') {
    action((await readJson(request)).action);
    return json(response, 200, { ok: true });
  }
  if (request.method === 'POST' && path === '/api/host/demo') {
    if (demoRunning) fail(409, 'Demo đang chạy.');
    demoRunning = true;
    monitor.status({ mode: null, state: 'preparing' });
    try {
      const experiment = runFile(process.execPath, [fileURLToPath(new URL('./demo/lab.mjs', import.meta.url)), '--monitored'], { timeout: 15_000 });
      let pending = '';
      experiment.child.stderr.setEncoding('utf8');
      experiment.child.stderr.on('data', chunk => {
        pending += chunk;
        const lines = pending.split('\n');
        pending = lines.pop();
        for (const line of lines) if (line.startsWith('@lab ')) monitor.status(JSON.parse(line.slice(5)));
      });
      const { stdout } = await experiment;
      const result = JSON.parse(stdout);
      await monitor.record(result);
      return json(response, 200, result);
    } catch (error) {
      console.error('Demo A/B:', error.message);
      fail(500, 'Demo gặp lỗi. Thử lại sau hoặc xem log của Node.js.');
    } finally {
      demoRunning = false;
      monitor.status(null);
    }
  }
  fail(404, 'Không tìm thấy trang.');
}

function shareLinks(actualPort) {
  if (process.env.PUBLIC_URL) {
    const url = new URL(process.env.PUBLIC_URL);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('PUBLIC_URL cần bắt đầu bằng http:// hoặc https://');
    return [url.origin];
  }
  const addresses = bind === '0.0.0.0' ? Object.entries(networkInterfaces())
    .filter(([name]) => !/^(docker|veth|br-|virbr)/.test(name))
    .flatMap(([, entries]) => entries.filter(entry => entry.family === 'IPv4' && !entry.internal).map(entry => entry.address)) : [bind];
  return [...new Set(addresses.length ? addresses : ['127.0.0.1'])].map(address => `http://${address}:${actualPort}`);
}

const server = createServer((request, response) => {
  const path = request.url.split('?', 1)[0];
  if (!['/api/events', '/api/screen/events', '/api/host/monitor', '/api/host/demo'].includes(path)) monitor.observe(response);
  route(request, response).catch(error => {
    if (!error.status) console.error(error);
    if (!response.headersSent && !response.destroyed) json(response, error.status ?? 500, { error: error.status ? error.message : 'Lỗi máy chủ.' });
    else response.destroy();
  });
});
server.on('connection', socket => {
  connections++;
  socket.once('close', () => { connections--; });
});
server.requestTimeout = 12_000;
server.listen(port, bind, () => {
  const actualPort = server.address().port;
  const links = shareLinks(actualPort);
  share = Promise.all(links.map(async url => ({ url, qr: await QRCode.toDataURL(url, { margin: 1, width: 280 }) })));
  share.catch(error => console.error('QR:', error.message));
  console.log(`Điều khiển: http://localhost:${actualPort}/host`);
  console.log(`PIN điều khiển: ${pin}`);
  for (const link of links) console.log(`Tham gia: ${link}`);
  process.send?.({ port: actualPort });
});

const heartbeat = setInterval(() => {
  for (const response of streams.keys()) {
    if (response.writableLength > 128_000) response.destroy();
    else response.write(': heartbeat\n\n');
  }
  for (const [key, recent] of attempts) if (Date.now() - recent.at(-1) >= 60_000) attempts.delete(key);
}, 15_000);
heartbeat.unref();

function close() {
  if (closing) return;
  closing = true;
  clearTimeout(timer);
  clearTimeout(broadcastTimer);
  for (const response of streams.keys()) response.end();
  server.close(() => { void monitor.stop(); });
}
process.on('SIGTERM', close);
process.on('SIGINT', close);
