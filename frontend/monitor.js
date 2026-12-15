const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const clock = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'medium' });
const phases = { lobby: 'Phòng chờ', question: 'Đang trả lời', reveal: 'Công bố', finished: 'Kết thúc' };
const demo = {
  io: ['Chờ I/O qua HTTP', 'Main thread await một dịch vụ mẫu phản hồi sau khoảng 400 ms. Nó có thể phục vụ request nhẹ trong khoảng chờ.'],
  main: ['CPU trên main thread', 'Callback đồng bộ giữ main thread; kiểm tra thời điểm handler của request nhẹ được chạy.'],
  worker: ['CPU trên Worker Thread', 'Worker thực thi phép tính. Main thread chờ tin nhắn và có thể tiếp tục phục vụ HTTP.'],
};
const spanLabels = { 'main-cpu': 'CPU đồng bộ', 'await-io': 'Chờ I/O', 'await-worker': 'Chờ worker', 'worker-cpu': 'CPU trong worker', light: 'Request nhẹ từ client' };
let samples = [];
let runs = [];
let view = 'live';
let frozen;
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
  if (mode === 'replay') frozen = samples.at(-1)?.id;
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

function renderRuntime() {
  const recorded = view === 'replay';
  const savedIndex = samples.findIndex(sample => sample.id === frozen);
  const position = recorded ? Math.max(0, savedIndex) : samples.length - 1;
  const sample = samples[position];
  const slider = $('cursor');
  $('scrubber').hidden = !recorded || !samples.length;
  slider.max = Math.max(samples.length - 1, 0);
  slider.value = Math.max(position, 0);
  $('sample-time').textContent = sample ? `${recorded ? 'Ghi lúc ' : 'Cập nhật '}${clock.format(sample.at)}` : 'Đang thu mẫu đầu tiên';
  if (!sample) return;
  const cards = [
    ['Event-loop utilization', value(sample.elu, '%'), 'Tỷ lệ thời gian event loop hoạt động'],
    ['Event-loop delay tối đa', value(sample.lagMax, ' ms'), `p99 ${value(sample.lagP99, ' ms')} · timer 10 ms`],
    ['HTTP p99 phía server', value(sample.p99, ' ms'), `p95 ${value(sample.p95, ' ms')} · ${sample.latencySamples} mẫu`],
    ['HTTP hoàn tất / giây', value(sample.rps), `${sample.errors} lỗi hoặc ngắt · ${sample.inFlight} đang xử lý`],
    ['CPU tiến trình', value(sample.cpu, '%'), `Main thread ${value(sample.mainCpu, '%')} · chuẩn 1 lõi`],
    ['Bộ nhớ RSS', value(sample.rss, ' MiB'), `Heap JS ${value(sample.heap, ' MiB')}`],
    ['Kết nối TCP', value(sample.connections), `${sample.streams} kết nối SSE`],
    ['Người chơi trực tuyến', value(sample.online), `${sample.players} đã vào phòng · ${phases[sample.phase]}`],
  ];
  $('runtime-metrics').replaceChildren(...cards.map(([label, readout, help], index) => {
    const card = el('div', '', `runtime-card${index < 2 ? ' primary' : ''}`);
    card.append(el('span', label), el('strong', readout), el('small', help));
    return card;
  }));
  const activity = recorded ? sample.lab : activeLab;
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
  drawChart(samples.slice(Math.max(0, position - 119), position + 1));
}

function drawChart(points) {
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
    let open = false;
    for (const point of points) {
      if (point[field] === null) { open = false; continue; }
      const x = offset + chartWidth * (point.at - points[0].at) / span;
      const y = 8 + chartHeight * (1 - point[field] / maximum);
      if (open) context.lineTo(x, y);
      else {
        context.fillRect(x - 2, y - 2, 4, 4);
        context.moveTo(x, y);
      }
      open = true;
    }
    context.stroke();
  }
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
$('cursor').oninput = () => { frozen = samples[Number($('cursor').value)]?.id; renderRuntime(); };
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
