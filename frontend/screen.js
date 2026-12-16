import { answerPoints } from './scoring.js';
import { advanceFleet, launchBoost } from './race-boost.js';

const $ = id => document.getElementById(id);
const field = $('field');
const canvas = $('fleet');
const callsigns = $('callsigns');
const hudPanels = [...field.querySelectorAll('.brief, .screen-actions, .metrics, .orbit-leaders')];
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const preview = new URLSearchParams(location.search).get('preview') === '40';
const maxShips = 48;
const letters = ['A', 'B', 'C', 'D'];
const cameraKeys = {
  ArrowLeft: [.082, 0], ArrowRight: [-.082, 0], ArrowUp: [0, -.066], ArrowDown: [0, .066],
};
let current;
let clock;
let visual;
let raf;
let signature;
let optionsKey;
let layoutWidth = 0;
let layoutHeight = 0;
let formation = [];
let byId = new Map();
let currentGame;
let drag;
let covered = [];

function text(id, value) {
  const element = $(id);
  const label = String(value);
  if (element.textContent !== label) element.textContent = label;
}

function connection(label, connected) {
  text('source', label);
  $('source').dataset.connected = String(connected);
}

function makeTag(player) {
  const node = document.createElement('li');
  node.className = 'callsign';
  node.dataset.rocket = player.id;
  const glyph = document.createElement('span');
  glyph.className = 'ship-mark';
  glyph.textContent = '▲';
  glyph.setAttribute('aria-hidden', 'true');
  const rank = document.createElement('span');
  rank.className = 'rank';
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = player.name;
  const points = document.createElement('span');
  points.className = 'points';
  const gain = document.createElement('span');
  gain.className = 'rank-gain';
  gain.setAttribute('aria-hidden', 'true');
  node.append(glyph, rank, name, points, gain);
  callsigns.append(node);
  return { node, rank, points, gain };
}

function syncFleet(state, ranksVisible) {
  const { fleet: players, game, index, revealAt, now } = state;
  const digest = JSON.stringify([state.phase, game, index, revealAt, ranksVisible, players]);
  if (digest === signature) return;
  signature = digest;
  const previous = byId;
  const usedSlots = new Set(players.map(player => previous.get(player.id)?.flightSlot));

  let nextSlot = 0;
  byId = new Map();
  formation = players.map((player, i) => {
    const last = previous.get(player.id);
    const ship = last ?? { ...makeTag(player), id: player.id };
    if (!last) {
      while (usedSlots.has(nextSlot)) nextSlot++;
      ship.flightSlot = nextSlot++;
    }
    if (!last || game !== currentGame) {
      ship.burn = null;
      ship.orbitLead = 0;
    }
    const boostStart = performance.now() - Math.max(0, now - (player.boost?.at ?? revealAt));
    const round = `${game}:${player.boost?.question ?? index}`;
    if (player.boost && Number.isFinite(boostStart) && ship.burn?.round !== round) {
      ship.burn = launchBoost(round, boostStart, player.boost);
      ship.gain.textContent = ship.burn.gained ? `↑${ship.burn.gained}` : '';
    }
    ship.order = i;
    ship.score = player.points;
    ship.rank.textContent = `#${player.rank}`;
    ship.rank.hidden = !ranksVisible;
    ship.points.textContent = `${player.points} đ`;
    ship.node.dataset.rank = player.rank;
    ship.node.classList.toggle('leader', ranksVisible && i === 0);
    ship.node.setAttribute('aria-label', ranksVisible
      ? `${player.name}, hạng ${player.rank}, ${player.points} điểm${player.boost?.from > player.rank ? `, lên ${player.boost.from - player.rank} hạng` : ''}` : player.name);
    byId.set(ship.id, ship);
    return ship;
  });
  currentGame = game;
  for (const [id, ship] of previous) if (!byId.has(id)) ship.node.remove();
  $('orbit-leaders').hidden = !ranksVisible || !players.length;
  $('leader-list').replaceChildren(...(state.phase === 'finished' ? state.leaderboard ?? players : players.slice(0, 5)).map(player => {
    const item = document.createElement('li');
    const rank = document.createElement('span');
    const name = document.createElement('b');
    const score = document.createElement('span');
    item.dataset.rank = player.rank;
    rank.textContent = `#${player.rank}`;
    name.textContent = player.name;
    score.textContent = player.points;
    const gain = document.createElement('small');
    const entry = players.find(p => p.name === player.name);
    const from = entry?.boost?.from;
    const age = now - (entry?.boost?.at ?? revealAt);
    if (from > player.rank && age < 2500 && state.phase !== 'finished') {
      gain.textContent = `↑${from - player.rank}`;
      gain.style.animationDelay = `-${Math.max(0, age)}ms`;
    }
    item.append(rank, name, gain, score);
    return item;
  }));
  layout();
}

function layout() {
  const width = field.clientWidth;
  if (visual) {
    field.style.removeProperty('min-height');
    field.style.removeProperty('--label-width');
  } else layoutGrid(width);
  const origin = field.getBoundingClientRect();
  covered = hudPanels.flatMap(element => {
    if (!element.offsetWidth) return [];
    const { left, right, top, bottom } = element.getBoundingClientRect();
    return [{ left: left - origin.left, right: right - origin.left, top: top - origin.top, bottom: bottom - origin.top }];
  });
  const height = field.clientHeight;
  if (width !== layoutWidth || height !== layoutHeight) {
    layoutWidth = width;
    layoutHeight = height;
    visual?.resize(width, height);
  }
  for (const ship of formation) {
    ship.halfWidth = ship.node.offsetWidth / 2;
    ship.tagHeight = ship.node.offsetHeight;
  }
  render(performance.now(), true);
  requestFlight();
}

function coveredByHud(x, y, halfWidth, height) {
  return covered.some(rect => x + halfWidth > rect.left && x - halfWidth < rect.right
    && y + height > rect.top && y < rect.bottom);
}

function layoutGrid(width) {
  if (field.dataset.mode === '2d') {
    field.style.removeProperty('min-height');
    field.style.setProperty('--label-width', `${Math.min(142, width * .29)}px`);
    field.style.setProperty('--fallback-earth-size', `${Math.min(width * .80, field.clientHeight * 1.02)}px`);
    return;
  }
  const maxColumns = width >= 1120 ? 8 : width >= 835 ? 7 : width >= 600 ? 5 : width >= 470 ? 4 : 3;
  const columns = Math.min(Math.max(formation.length, 1), maxColumns);
  const rows = Math.max(1, Math.ceil(formation.length / columns));
  field.style.minHeight = `${Math.max(350, rows * (width >= 835 ? 84 : 78) + 48)}px`;
  const height = field.clientHeight - 48;
  const cellWidth = Math.min(185, width / columns);
  const cellHeight = Math.min(165, height / rows);
  const top = 48 + (height - rows * cellHeight) / 2;
  field.style.setProperty('--label-width', `${cellWidth - 7}px`);
  for (const [position, ship] of formation.entries()) {
    const row = Math.floor(position / columns);
    const rowLength = Math.min(columns, formation.length - row * columns);
    ship.targetX = (width - rowLength * cellWidth) / 2 + ((position % columns) + .5) * cellWidth;
    ship.targetY = top + row * cellHeight + cellHeight * .51;
  }
}

let fallbackClock;
let fallbackFlight = 0;
const orbitTilt = -.22;
const orbitTiltX = Math.cos(orbitTilt);
const orbitTiltY = Math.sin(orbitTilt);

function drawFallback(time, moving) {
  const elapsed = Math.min(.25, Math.max(0, (time - (fallbackClock ?? time)) / 1e3));
  fallbackClock = time;
  const rate = reduced.matches ? .56 : 1;
  if (moving) fallbackFlight += elapsed * rate;
  for (const ship of formation) {
    const slot = ship.flightSlot;
    ship.cruiseSpeed = .43 + (slot % 7) * .027;
    ship.cruiseAngle = slot * .618 + fallbackFlight * ship.cruiseSpeed;
  }
  advanceFleet(formation, time, moving, rate);
  const occupied = [];
  const earthRadius = Math.min(layoutWidth * .40, layoutHeight * .51);
  for (const ship of formation) {
    const slot = ship.flightSlot;
    const lane = 1 + (slot % 5) * .065 + ship.passing * .047;
    const radiusX = layoutWidth * .395 * lane;
    const radiusY = layoutHeight * .245 * lane;
    const angle = ship.angle;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const x = layoutWidth * .34 + cos * radiusX * orbitTiltX - sin * radiusY * orbitTiltY;
    const y = layoutHeight * .58 + cos * radiusX * orbitTiltY + sin * radiusY * orbitTiltX;
    const headingX = -sin * radiusX * orbitTiltX - cos * radiusY * orbitTiltY;
    const headingY = -sin * radiusX * orbitTiltY + cos * radiusY * orbitTiltX;
    const hidden = x < 10 || x > layoutWidth - 10 || y < 48 || y > layoutHeight - 32
      || sin < 0 && Math.hypot(x - layoutWidth * .275, y - layoutHeight * .535) < earthRadius;
    const labelX = Math.max(ship.halfWidth + 4, Math.min(layoutWidth - ship.halfWidth - 4, x));
    const overlaps = coveredByHud(labelX, y, ship.halfWidth, ship.tagHeight)
      || occupied.some(label => Math.abs(label.x - labelX) < label.width + ship.halfWidth + 6 && Math.abs(label.y - y) < 27);
    ship.targetX = x;
    ship.targetY = y;
    ship.node.classList.toggle('fallback-hidden', hidden);
    ship.node.classList.toggle('fallback-symbol-only', overlaps);
    ship.node.style.setProperty('--fallback-heading', `${Math.atan2(headingY, headingX) + Math.PI / 2}rad`);
    if (!hidden && !overlaps) occupied.push({ x: labelX, y, width: ship.halfWidth });
  }
}

function render(time, repositionAll = false) {
  const moving = !document.hidden;
  visual?.draw(formation, time, moving, !drag, reduced.matches);
  if (field.dataset.mode === '2d') drawFallback(time, moving);
  const occupied = [];
  const displayOrder = visual && formation.length
    ? [...formation].sort((a, b) => Math.min(a.order, 3) - Math.min(b.order, 3)
      || (a.depth - 8 * a.thrust) - (b.depth - 8 * b.thrust)) : formation;
  for (const ship of displayOrder) {
    const x = visual ? ship.screenX : ship.targetX;
    const y = visual ? ship.screenY - 30 : ship.targetY;
    const { halfWidth, tagHeight } = ship;
    const labelX = Math.max(halfWidth + 4, Math.min(layoutWidth - halfWidth - 4, x));
    const labelY = Math.max(2, Math.min(layoutHeight - tagHeight - 4, y));
    const hide = visual && (ship.behind || !ship.inFrame || Math.abs(labelX - x) > 30 || occupied.length >= 13
      || coveredByHud(labelX, labelY, halfWidth, tagHeight)
      || occupied.some(item => Math.abs(item.x - labelX) < item.halfWidth + halfWidth + 7 && Math.abs(item.y - labelY) < 27));
    ship.node.classList.toggle('occluded', Boolean(hide));
    ship.node.classList.toggle('boosting', Boolean(ship.thrust > .20));
    ship.node.classList.toggle('overtaking', Boolean(ship.thrust > .20 && ship.burn?.gained));
    if (!hide) occupied.push({ x: labelX, y: labelY, halfWidth });
    if (!hide || repositionAll) {
      ship.node.style.transform = `translate3d(${labelX.toFixed(1)}px, ${labelY.toFixed(1)}px, 0) translateX(-50%)`;
    }
  }
}

function requestFlight() {
  if (raf || document.hidden || (!visual && field.dataset.mode !== '2d')) return;
  raf = requestAnimationFrame(time => {
    raf = undefined;
    render(time);
    requestFlight();
  });
}

field.addEventListener('pointerdown', event => {
  if (!visual || !event.isPrimary || event.button !== 0 || event.target.closest('a, button, .orbit-leaders')) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  field.setPointerCapture(drag.id);
  field.dataset.dragging = 'true';
  if (event.pointerType === 'mouse') field.focus({ preventScroll: true });
});
field.addEventListener('pointermove', event => {
  if (drag?.id !== event.pointerId || !visual) return;
  visual.orbitBy((drag.x - event.clientX) * .0043, (event.clientY - drag.y) * .0043);
  drag.x = event.clientX;
  drag.y = event.clientY;
  requestFlight();
});
field.addEventListener('lostpointercapture', event => {
  if (drag?.id !== event.pointerId) return;
  drag = undefined;
  delete field.dataset.dragging;
});
field.addEventListener('wheel', event => {
  if (event.target.closest('.orbit-leaders') || !visual || event.ctrlKey || event.metaKey || !event.deltaY) return;
  event.preventDefault();
  const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
    : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? layoutHeight : 1;
  visual.zoomBy(event.deltaY * unit);
  requestFlight();
}, { passive: false });
field.addEventListener('keydown', event => {
  if (!visual) return;
  if (event.key === '+' || event.key === '-') {
    event.preventDefault();
    visual.zoomBy(event.key === '+' ? -130 : 130);
    requestFlight();
    return;
  }
  if (!Object.hasOwn(cameraKeys, event.key)) return;
  event.preventDefault();
  visual.orbitBy(...cameraKeys[event.key]);
  requestFlight();
});

function update(next) {
  current = next;
  clock = { started: performance.now(), server: next.now };
  text('players', next.playerCount);
  text('votes', next.responses);
  $('metrics').hidden = next.phase === 'paced';
  $('votes-metric').hidden = next.phase !== 'question';
  $('time-metric').hidden = next.phase !== 'question';
  const displaysRanks = next.phase === 'paced' || next.phase === 'reveal' || next.phase === 'finished' || next.index > 0;
  const question = next.question;
  const title = next.phase === 'finished' ? 'Kết quả chung cuộc' : question?.prompt ?? 'Đội hình đang tập hợp';
  const phase = next.phase === 'finished' ? 'Kết thúc quiz' : question ? `Câu ${next.index + 1} / ${next.questionCount}` : 'Phòng chờ';
  $('phase').hidden = next.phase === 'paced';
  text('phase', next.phase === 'paced' ? '' : phase);
  text('prompt', next.phase === 'paced' ? `${next.responses} / ${next.playerCount} đã hoàn thành` : title);
  $('field').classList.toggle('results', next.phase === 'finished');
  text('leaders-title', next.phase === 'finished' ? 'Bảng xếp hạng' : 'Dẫn đầu · Top 5');
  renderOptions(next);
  const more = next.playerCount - next.fleet.length;
  $('count').hidden = next.phase === 'paced' && more <= 0;
  text('count', more > 0 ? `${next.fleet.length} tàu trên màn · +${more} ngoài khung` : `${next.fleet.length} tàu`);
  $('empty').hidden = next.fleet.length > 0;
  syncFleet(next, displaysRanks);
  tick();
}

function renderOptions({ game, index, phase, question }) {
  const key = `${game}:${index}:${phase}`;
  if (key === optionsKey) return;
  optionsKey = key;
  const options = $('distribution');
  options.hidden = !question;
  if (!question) {
    options.replaceChildren();
    return;
  }
  const revealed = phase === 'reveal';
  options.replaceChildren(...question.options.map((option, i) => {
    const item = document.createElement('li');
    item.className = 'screen-option';
    const correct = revealed && i === question.correct;
    item.classList.toggle('correct', correct);
    const letter = document.createElement('span');
    letter.className = 'option-letter';
    letter.textContent = letters[i];
    const copy = document.createElement('span');
    copy.className = 'option-copy';
    copy.textContent = option;
    item.append(letter, copy);
    if (revealed) {
      const result = document.createElement('span');
      result.className = 'option-result';
      if (correct) {
        const verdict = document.createElement('strong');
        verdict.className = 'option-verdict';
        verdict.textContent = 'Đúng';
        result.append(verdict);
      }
      const votes = document.createElement('span');
      votes.textContent = `${question.counts[i]} lượt`;
      result.append(votes);
      item.append(result);
    }
    return item;
  }));
}

function tick() {
  if (current?.phase !== 'question') return;
  const now = clock.server + performance.now() - clock.started;
  text('time', Math.max(0, Math.ceil((current.deadline - now) / 1000)));
}

const sampleNames = [
  'Orbit', 'Linh', 'Nova', 'Minh', 'Quasar', 'Sao Mai', 'Vega', 'Hà Anh',
  'Khoa', 'Pulse', 'Thiên Hà', 'Vy', 'Phúc', 'Nebula', 'Gia Hân', 'Bình',
  'Comet', 'Khánh', 'Tuấn', 'Ánh Dương', 'Stella', 'Hoàng', 'An', 'Đăng',
  'Hoshiko', 'Bảo', 'Tùng', 'Luna', 'Hải', 'Sky', 'Ngọc', 'Aster',
  'Sirius', 'Vy Anh', 'Sơn', 'Mộc', 'Tia Chớp', 'Vân', 'Cosmo', 'Nhi',
];

function startPreview() {
  connection('Dữ liệu mẫu · 40 tàu', true);
  const questionCount = 5;
  let game = 0;

  function run() {
    const start = Date.now();
    const fleet = sampleNames.map((name, i) => ({
      id: i + 1, name, points: 0, rank: 1, answered: 0,
      openedAt: start, pace: 1250 + Math.random() * 3400,
      nextAt: start + 250 + Math.random() * 2800,
    }));
    function render(phase, now) {
      update({
        phase, mode: 'async', game, index: -1, questionCount, now,
        deadline: null, question: null, playerCount: fleet.length, fleet,
        responses: fleet.filter(p => p.answered === questionCount).length,
        leaderboard: phase === 'finished' ? fleet : [],
      });
    }
    function step() {
      const now = Date.now();
      const scored = [];
      for (const player of fleet) {
        if (player.boost && now - player.boost.at > 3500) delete player.boost;
        if (player.answered === questionCount || now < player.nextAt) continue;
        player.answered++;
        player.nextAt = now + player.pace + Math.random() * 1100;
        if (Math.random() < .66) {
          player.points += answerPoints(true, now - player.openedAt);
          scored.push(player);
        }
        player.openedAt = now;
      }
      fleet.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, 'vi'));
      fleet.forEach((player, i) => {
        const from = player.rank;
        player.rank = fleet[i - 1]?.points === player.points ? fleet[i - 1].rank : i + 1;
        if (scored.includes(player)) {
          player.boost = { from, to: player.rank, at: now, question: player.answered - 1 };
        }
      });
      render('paced', now);
      const pending = fleet.filter(p => p.answered < questionCount);
      if (pending.length) {
        const nextAt = Math.min(...pending.map(p => p.nextAt));
        setTimeout(step, Math.max(100, nextAt - now));
      } else {
        // Only this local preview simulates the host ending the session.
        setTimeout(() => render('finished', Date.now()), 2400);
        setTimeout(() => { game++; run(); }, 9400);
      }
    }
    step();
  }
  run();
}

$('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    text('fullscreen', 'Dùng nút toàn màn hình của trình duyệt');
  }
};
document.addEventListener('fullscreenchange', () => text('fullscreen', document.fullscreenElement ? 'Thoát toàn màn hình' : 'Toàn màn hình'));
const viewport = new ResizeObserver(layout);
for (const element of [field, ...hudPanels]) viewport.observe(element);
reduced.addEventListener('change', layout);
document.addEventListener('visibilitychange', layout);
function useGrid() {
  if (drag && field.hasPointerCapture(drag.id)) field.releasePointerCapture(drag.id);
  drag = undefined;
  delete field.dataset.dragging;
  visual = null;
  fallbackClock = undefined;
  field.dataset.mode = '2d';
  field.removeAttribute('tabindex');
  field.removeAttribute('role');
  field.removeAttribute('aria-label');
  field.removeAttribute('aria-description');
  layout();
}
canvas.addEventListener('webglcontextlost', useGrid);
setInterval(tick, 125);
if (preview) startPreview();
else {
  const stream = new EventSource('/api/screen/events');
  stream.onopen = () => connection('Trực tiếp', true);
  stream.onerror = () => connection('Đang kết nối lại', false);
  stream.onmessage = event => update(JSON.parse(event.data));
}
import('/fleet-3d.js').then(({ createFleet }) => createFleet(canvas, maxShips)).then(renderer => {
  if (!renderer) return useGrid();
  visual = renderer;
  field.dataset.mode = '3d';
  field.tabIndex = 0;
  field.setAttribute('role', 'group');
  field.setAttribute('aria-label', 'Cảnh đua 3D');
  field.setAttribute('aria-description', 'Kéo hoặc dùng phím mũi tên để xoay. Cuộn chuột hoặc dùng phím cộng và trừ để thu phóng.');
  visual.resize(layoutWidth, layoutHeight);
  layout();
}).catch(error => {
  console.warn('Dùng đội hình 2D:', error);
  useGrid();
});
