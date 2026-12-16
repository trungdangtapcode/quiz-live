const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const clock = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'medium' });
const phases = { paced: 'Làm bài tự do', lobby: 'Phòng chờ', question: 'Đang trả lời', reveal: 'Công bố', finished: 'Kết thúc' };
const demo = {
  io: ['Chờ I/O qua HTTP', 'Main thread await một dịch vụ mẫu phản hồi sau khoảng 400 ms. Nó có thể phục vụ request nhẹ trong khoảng chờ.'],
  main: ['CPU trên main thread', 'Callback đồng bộ giữ main thread; kiểm tra thời điểm handler của request nhẹ được chạy.'],
  worker: ['CPU trên Worker Thread', 'Worker thực thi phép tính. Main thread chờ tin nhắn và có thể tiếp tục phục vụ HTTP.'],
};
const spanLabels = { 'main-cpu': 'CPU đồng bộ', 'await-io': 'Chờ I/O', 'await-worker': 'Chờ worker', 'worker-cpu': 'CPU trong worker', light: 'Request nhẹ từ client' };
let samples = [];
let runs = [];
let view = 'live';
let archive;
let start = 0;
let end = 0;
let cursor = 0;
let hover;
let seconds = 120;
let customCount;
let drag;
const time = new Intl.DateTimeFormat('vi-VN', { timeStyle: 'medium' });
const metrics = [
  ['elu', 'Event-loop utilization', '%', '#64e4bc', s => 'Thời gian event loop hoạt động'],
  ['lagMax', 'Event-loop delay tối đa', ' ms', '#8de4fa', s => `p99 ${value(s.lagP99, ' ms')} · timer 10 ms`],
  ['p99', 'HTTP p99 phía server', ' ms', '#ffc784', s => `p95 ${value(s.p95, ' ms')} · ${s.latencySamples} mẫu`],
  ['rps', 'HTTP hoàn tất / giây', '', '#a0beff', s => `${s.errors} lỗi hoặc ngắt · ${s.inFlight} đang xử lý`],
  ['cpu', 'CPU tiến trình', '%', '#bbabff', s => `Main thread ${value(s.mainCpu, '%')} · chuẩn 1 lõi`],
  ['rss', 'Bộ nhớ RSS', ' MiB', '#ff99be', s => `Heap JS ${value(s.heap, ' MiB')}`],
  ['connections', 'Kết nối TCP', '', '#61d1ff', s => `${s.streams} kết nối SSE`],
  ['online', 'Người chơi trực tuyến', '', '#c3f6a2', s => `${s.players} đã vào phòng · ${phases[s.phase]}`],
];
let chosen;
let selected = 'main';
let activeLab;
let running = false;
let polling = false;
let unlocked = false;
let savingError = false;

function el(tag, content = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = content;
  node.className = className;
  return node;
}
const value = (numeric, unit = '') => numeric == null ? '—' : `${number.format(numeric)}${unit}`;

async function api(path, body) {
  const response = await fetch(`/api/${path}`, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
  return data;
}

async function poll() {
  if (polling || !unlocked) return;
  polling = true;
  try {
    const after = samples.at(-1)?.id ?? 0;
    const runAfter = runs.at(-1)?.id ?? 0;
    const next = await api(`host/monitor?after=${after}&runAfter=${runAfter}`);
    samples = samples.concat(next.samples).slice(-next.sampleLimit);
    runs = runs.concat(next.runs).slice(-next.runLimit);
    activeLab = next.activeLab;
    savingError = next.storageError;
    if (next.runs.length) {
      if (view !== 'runs' || running || !runs.some(run => run.id === chosen)) chosen = runs.at(-1)?.id;
      renderPicker();
    }
    render();
  } catch (error) {
    if (error.status === 401) login(false);
    else $('monitor-status').textContent = 'Mất kết nối. Sẽ thử lại.';
  } finally {
    polling = false;
  }
}

function login(authorized) {
  unlocked = authorized;
  $('login').hidden = authorized;
  $('dashboard').hidden = !authorized;
  if (authorized) void poll();
  else $('pin').focus();
}

function setView(mode) {
  view = mode;
  hover = undefined;
  if (mode === 'replay' && !archive) {
    archive = samples;
    cursor = end;
  }
  if (mode !== 'replay') archive = undefined;
  if (mode === 'runs') {
    chosen = runs.at(-1)?.id;
    renderPicker();
  }
  render();
}

function render() {
  $('runtime').hidden = view === 'runs';
  $('experiments').hidden = view !== 'runs';
  for (const [button, target] of [['live', 'live'], ['replay', 'replay'], ['runs-tab', 'runs']]) {
    $(button).setAttribute('aria-pressed', String(view === target));
  }
  $('run').disabled = running || Boolean(activeLab);
  $('monitor-status').textContent = activeLab?.mode ? `Đang đo · ${demo[activeLab.mode][0]}`
    : running || activeLab ? 'Đang chạy thí nghiệm…'
    : savingError ? 'Máy chủ đang đo. Ghi lịch sử ra đĩa gặp lỗi.' : 'Ghi trạng thái mỗi giây, kể cả khi đang chiếu đội hình bay.';
  if (view === 'runs') renderExperiment();
  else renderRuntime();
}

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const contiguous = (a, b) => a.pid === b.pid && b.up >= a.up && b.at - a.at < 3000;
const charts = metrics.map(([field, title, unit, color, describe]) => {
  const card = el('article', '', 'runtime-card');
  const readout = el('strong');
  const detail = el('small');
  const canvas = el('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', title);
  card.style.setProperty('--accent', color);
  card.append(el('span', title), readout, canvas, detail);
  $('runtime-metrics').append(card);
  function inspect(event) {
    const data = archive ?? samples;
    if (!data.length) return;
    const box = canvas.getBoundingClientRect();
    const ratio = clamp((event.clientX - box.left) / box.width, 0, 1);
    const at = data[start].at + ratio * (data[end].at - data[start].at);
    let i = start;
    while (i < end && data[i + 1].at <= at) i++;
    if (i < end && at - data[i].at > data[i + 1].at - at) i++;
    if (event.type === 'click') {
      archive = data;
      cursor = i;
      setView('replay');
    } else if (hover !== i) {
      hover = i;
      renderRuntime();
    }
  }
  canvas.onpointermove = inspect;
  canvas.onclick = inspect;
  canvas.onpointerleave = () => { hover = undefined; renderRuntime(); };
  return { field, title, unit, color, canvas, readout, detail, describe };
});

function spark(canvas, data, field, color, marker) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(devicePixelRatio, 2);
  if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
    canvas.width = Math.round(w*dpr);
    canvas.height = Math.round(h*dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,w,h);
  const full = canvas.id === 'spark';
  const span = Math.max(1, data.at(-1).at - data[0].at);
  const x = i => full ? w*i/Math.max(1,data.length-1) : w*(data[i].at-data[0].at)/span;
  const values = data.map(p => p[field]).filter(Number.isFinite);
  const low = field === 'rss' && values.length ? Math.max(0,Math.floor(Math.min(...values))-1) : 0;
  const high = Math.max(low+1, ...values);
  const y = v => h-4-(h-18)*(v-low)/(high-low);
  ctx.font = '11px monospace';
  ctx.fillStyle = '#b2c8da';
  if (!full) ctx.fillText(values.length ? value(high) : 'Chưa có mẫu', 3, 10);
  const fill = ctx.createLinearGradient(0, 0, 0, h);
  fill.addColorStop(0, color+'65');
  fill.addColorStop(1, color+'06');
  ctx.lineWidth = 1.65;
  ctx.strokeStyle = color;
  for (let i = 0; i < data.length; i++) {
    if (data[i][field] == null) continue;
    const first = i;
    ctx.beginPath();
    ctx.moveTo(x(i), y(data[i][field]));
    while (i+1 < data.length && data[i+1][field] != null && contiguous(data[i],data[i+1])) {
      i++;
      ctx.lineTo(x(i), y(data[i][field]));
    }
    ctx.stroke();
    if (first === i) {
      ctx.fillStyle = color;
      ctx.fillRect(x(i)-2,y(data[i][field])-2,4,4);
    } else {
      ctx.lineTo(x(i),h);
      ctx.lineTo(x(first),h);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
  }
  if (full) return;
  if (low > 0) {
    ctx.fillStyle = '#b2c8da';
    ctx.fillText(value(low), 3, h-3);
  }
  const px = clamp(x(marker), 2, w-2);
  ctx.fillStyle = '#e0f2ff88';
  ctx.fillRect(px,0,1,h);
  if (data[marker][field] != null) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px,y(data[marker][field]),3,0,2*Math.PI);
    ctx.fill();
  }
}

function applyDuration(data) {
  start = 0;
  if (seconds === null) {
    start = Math.max(0, end - customCount + 1);
  } else if (seconds) {
    const cutoff = data[end].at - seconds * 1000;
    while (start < end && data[start].at <= cutoff) start++;

  }
}
const rail = $('overview');
const presets = [...$('durations').children];
for (const button of presets) button.onclick = () => {
  seconds = Number(button.dataset.seconds);
  const data = archive ?? samples;
  if (!data.length) return;
  if (!seconds) end = data.length-1;
  else if (archive && data[end].at - data[0].at < seconds * 1000) {
    end = data.findLastIndex(p => p.at < data[0].at + seconds * 1000);
  }
  applyDuration(data);
  cursor = end;
  renderRuntime();
};

function moveRange({ part, left, right }, delta) {
  const last = archive.length-1;
  const min = Math.min(last, 4);
  if (part === 'left-grip') start = clamp(left+delta,0,Math.max(0,right-min));
  else if (part === 'right-grip') end = clamp(right+delta,Math.min(last,left+min),last);
  else {
    start = clamp(left+delta,0,last-(right-left));
    end = start+(right-left);
  }
  seconds = null;
  customCount = end - start + 1;
  cursor = end;
  renderRuntime();
}

rail.onpointerdown = event => {
  if (event.button !== 0 || drag || samples.length < 2) return;
  event.preventDefault();
  if (!archive) setView('replay');
  const rect = rail.getBoundingClientRect();
  const step = (archive.length-1)/rect.width;
  const part = event.target.id;
  if (part === 'overview') {
    const delta = Math.round((event.clientX-rect.left)*step - (start+end)/2);
    moveRange({part,left:start,right:end},delta);
  }
  drag = {id:event.pointerId, x:event.clientX, step, part, left:start, right:end};
  rail.setPointerCapture(event.pointerId);
};
rail.onpointermove = event => {
  if (drag?.id === event.pointerId) moveRange(drag,Math.round((event.clientX-drag.x)*drag.step));
};
rail.onlostpointercapture = () => { drag = undefined; };
rail.onkeydown = event => {
  if (!['ArrowLeft','ArrowRight'].includes(event.key) || samples.length < 2) return;
  event.preventDefault();
  if (!archive) setView('replay');
  moveRange({part:event.target.id,left:start,right:end}, (event.key === 'ArrowLeft' ? -1 : 1)*(event.shiftKey ? 10 : 1));
};

function renderRuntime() {
  const recorded = view === 'replay';
  if (recorded && !archive?.length && samples.length) {
    archive = samples;
    end = cursor = samples.length-1;
    applyDuration(samples);
  }
  const data = archive ?? samples;
  if (!data.length) {
    $('sample-time').textContent = 'Đang thu mẫu đầu tiên';
    return;
  }
  const last = data.length-1;
  if (!recorded) {
    end = cursor = last;
    applyDuration(data);
  }
  const position = clamp(hover ?? cursor, start, end);
  const sample = data[position];
  const points = data.slice(start,end+1);
  const slider = $('cursor');
  $('scrubber').hidden = !recorded;
  slider.min = start;
  slider.max = end;
  slider.value = cursor;
  slider.setAttribute('aria-valuetext', clock.format(data[cursor].at));
  $('sample-time').textContent = `${recorded || hover !== undefined ? 'Ghi lúc' : 'Cập nhật'} ${clock.format(sample.at)}`;
  $('window-label').textContent = `${time.format(data[start].at)} — ${time.format(data[end].at)} · ${points.length} mẫu`;
  $('retained').textContent = `CPU · ${data.length} mẫu đã ghi`;
  $('oldest').textContent = time.format(data[0].at);
  $('latest').textContent = time.format(data[last].at);
  for (const button of presets) button.setAttribute('aria-pressed', String(seconds === Number(button.dataset.seconds)));
  const left = last ? start/last*100 : 0;
  const right = last ? end/last*100 : 100;
  // Keep a grabbable middle even for a narrow interval on a phone.
  const width = rail.clientWidth;
  const boxWidth = Math.min(width, Math.max(40, width * (right-left)/100));
  const boxLeft = clamp(width * (left+right)/200 - boxWidth/2, 0, width-boxWidth);
  $('selection').style.left = boxLeft+'px';
  $('selection').style.width = boxWidth+'px';
  $('left-grip').style.left = boxLeft+'px';
  $('right-grip').style.left = (boxLeft+boxWidth)+'px';
  for (const [id,i] of [['selection',start],['left-grip',start],['right-grip',end]]) {
    $(id).setAttribute('aria-valuemax',last);
    $(id).setAttribute('aria-valuenow',i);
    $(id).setAttribute('aria-valuetext',time.format(data[i].at));
  }
  spark($('spark'),data,'cpu','#8babcf');
  for (const chart of charts) {
    const { field, title, unit, color, canvas, readout, detail } = chart;
    readout.textContent = value(sample[field],unit);
    detail.textContent = chart.describe(sample);
    canvas.setAttribute('aria-label', title+' · '+readout.textContent);
    spark(canvas,points,field,color,position-start);
  }
  const activity = recorded || hover !== undefined ? sample.lab : activeLab;
  const mainStatus = sample.lagMax >= 50 ? 'Trễ lập lịch quan sát được' : 'Đáp ứng theo mẫu hiện tại';
  const overview = [
    ['Tiến trình quiz', `PID ${sample.pid} · Node ${sample.node}`],
    ['libuv', sample.uv],
    ['Kích thước pool libuv theo cấu hình', sample.poolSetting ?? '—'],
    ['Main thread của quiz', mainStatus],
    ['Thí nghiệm cô lập', activity?.mode ? demo[activity.mode][0] : activity ? 'Đang chuẩn bị' : 'Không chạy'],
    ['Worker Thread thí nghiệm', activity?.mode === 'worker' ? 'Đã giao tác vụ CPU' : 'Không có tác vụ đang ghi'],
    ['Uptime', value(sample.up, ' giây')],
  ];
  $('thread-status').replaceChildren(...overview.flatMap(([name, content]) => [el('dt', name), el('dd', content)]));
  $('resources').replaceChildren(...Object.entries(sample.resources).map(([kind, count]) => el('span', `${kind} × ${count}`)));
  drawChart(points, position-start);
}

function drawChart(points, marker) {
  const canvas = $('history');
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const dpr = Math.min(devicePixelRatio, 2);
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const context = canvas.getContext('2d');
  context.scale(dpr, dpr);
  const maximum = Math.max(20, ...points.map(p => Math.max(p.lagMax ?? 0, p.p99 ?? 0)));
  const offset = 45;
  const chartHeight = height - 32;
  const chartWidth = width - offset - 8;
  context.font = '12px monospace';
  for (let step = 0; step <= 4; step++) {
    const y = 8 + chartHeight * step / 4;
    context.strokeStyle = '#244052';
    context.beginPath();
    context.moveTo(offset, y);
    context.lineTo(width, y);
    context.stroke();
    context.fillStyle = '#b3c5d2';
    context.fillText(`${Math.round(maximum * (1 - step / 4))}`, 2, y + 4);
  }
  const span = Math.max(1000, (points.at(-1)?.at ?? 0) - (points[0]?.at ?? 0));
  for (const [field, color] of [['lagMax', '#7ef4ca'], ['p99', '#ffc784']]) {
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = 2;
    context.beginPath();
    let previous;
    for (const point of points) {
      if (point[field] == null) { previous = undefined; continue; }
      const x = offset + chartWidth * (point.at - points[0].at) / span;
      const y = 8 + chartHeight * (1 - point[field] / maximum);
      if (previous && contiguous(previous, point)) context.lineTo(x, y);
      else {
        context.fillRect(x - 2, y - 2, 4, 4);
        context.moveTo(x, y);
      }
      previous = point;
    }
    context.stroke();
  }
  const markerX = offset + chartWidth * (points[marker].at - points[0].at) / span;
  context.fillStyle = '#d4f5ff88';
  context.fillRect(markerX, 8, 1, chartHeight);
  context.fillStyle = '#aebed4';
  context.textAlign = 'left';
  context.fillText(time.format(points[0].at), offset, height - 4);
  context.textAlign = 'right';
  context.fillText(time.format(points.at(-1).at), width - 8, height - 4);
  $('chart-window').textContent = `${points.length} mẫu · ms`;
}

function renderPicker() {
  const picker = $('run-picker');
  picker.replaceChildren(...[...runs].reverse().map(run => {
    const option = el('option', `#${run.id} · ${clock.format(run.at)}`);
    option.value = run.id;
    return option;
  }));
  picker.value = chosen ?? runs.at(-1)?.id ?? '';
  picker.disabled = !runs.length;
}

function renderExperiment() {
  const run = runs.find(entry => entry.id === chosen) ?? runs.at(-1);
  $('experiment-empty').hidden = Boolean(run);
  $('experiment-result').hidden = !run;
  if (!run) return;
  if (!run[selected]) selected = 'main';
  $('cases').replaceChildren(...Object.entries(demo).map(([mode, [name]]) => {
    const entry = run[mode];
    const button = el('button', '', 'case');
    button.setAttribute('aria-pressed', String(selected === mode));
    if (entry) {
      button.append(el('b', name), el('strong', value(entry.lightMs, ' ms')),
        el('span', `Request nhẹ · lag tối đa ${value(entry.metrics.eventLoopMaxMs, ' ms')}`));
      button.onclick = () => { selected = mode; renderExperiment(); };
    } else button.disabled = true;
    return button;
  }));
  const sample = run[selected];
  const max = Math.max(sample.reportMs, sample.lightFinishedMs, 1);
  const bar = (kind, start, end) => {
    const element = el('span', '', `bar ${kind}`);
    element.style.left = `${start / max * 100}%`;
    element.style.width = `${Math.min(Math.max(0, end - start), Math.max(max - start, 0)) / max * 100}%`;
    element.title = `${spanLabels[kind]} ${value(start, '–')}${value(end, ' ms')}`;
    return element;
  };
  const track = (label, spans) => {
    const row = el('div', '', 'track-row');
    const timeline = el('div', '', 'track');
    timeline.append(...spans);
    row.append(el('span', label), timeline);
    return row;
  };
  const mainSpan = sample.spans[0];
  const workerSpan = sample.spans.find(item => item.kind === 'worker-cpu');
  const marker = el('span', '', 'marker');
  marker.style.left = `${Math.min(sample.lightHandlerMs / max * 100, 100)}%`;
  marker.title = `Handler request nhẹ bắt đầu: ${value(sample.lightHandlerMs, ' ms')}`;
  const light = track('Request nhẹ', [bar('light', sample.lightStartedMs, sample.lightFinishedMs)]);
  light.lastElementChild.append(marker);
  $('time-rows').replaceChildren(track('Main thread', [bar(mainSpan.kind, mainSpan.startMs, mainSpan.endMs)]),
    track(sample.worker ? `Worker #${sample.worker.id}` : 'Worker Thread', workerSpan ? [bar('worker-cpu', workerSpan.startMs, workerSpan.endMs)] : []), light);
  $('timeline-key').replaceChildren(...[mainSpan.kind, ...(workerSpan ? ['worker-cpu'] : []), 'light'].map(kind => el('span', spanLabels[kind], kind)));
  $('timeline-end').textContent = `0 → ${value(max, ' ms')}`;
  $('experiment-note').textContent = `${demo[selected][1]} Tác vụ nặng ${value(sample.reportMs, ' ms')} · Handler request nhẹ bắt đầu tại ${value(sample.lightHandlerMs, ' ms')} · ELU ${value(sample.metrics.elu * 100, '%')} · CPU main ${value(sample.metrics.mainCpuMs, ' ms')}${sample.worker ? ` · CPU worker ${value(sample.worker.cpuMs, ' ms')}` : ''} · Timer 10 ms trễ ${value(sample.metrics.timerLateMs, ' ms')}.`;
}

$('login-form').onsubmit = async event => {
  event.preventDefault();
  try {
    await api('host/login', { pin: $('pin').value });
    login(true);
  } catch (error) {
    $('login-error').textContent = error.message;
    $('login-error').hidden = false;
  }
};
$('live').onclick = () => setView('live');
$('replay').onclick = () => setView('replay');
$('runs-tab').onclick = () => setView('runs');
$('cursor').oninput = () => { cursor = Number($('cursor').value); renderRuntime(); };
$('run-picker').onchange = () => { chosen = Number($('run-picker').value); renderExperiment(); };
$('run').onclick = async () => {
  running = true;
  render();
  try {
    await api('host/demo', {});
    await poll();
    setView('runs');
  } catch (error) {
    $('monitor-status').textContent = error.message;
  } finally {
    running = false;
    $('run').disabled = Boolean(activeLab);
  }
};
window.addEventListener('resize', () => { if (unlocked && view !== 'runs') renderRuntime(); });
setInterval(() => { if (!document.hidden) void poll(); }, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) void poll(); });
api('state').then(initial => login(initial.isHost)).catch(() => login(false));
