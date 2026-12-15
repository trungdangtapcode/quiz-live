const hostMode = location.pathname === '/host';
const app = document.querySelector('#app');
const announcement = document.querySelector('#announcement');
const letters = ['A', 'B', 'C', 'D'];
const $ = id => document.getElementById(id);
const format = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
let state;
let stageKey;
let stream;
let clockSync;
let pendingAnswer;
let hostBusy = false;
let shareLinks = [];
let leaderboardKey;

document.body.dataset.host = String(hostMode);
if (hostMode) {
  document.querySelector('meta[name="theme-color"]').content = '#071321';
}

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function useTemplate(id) {
  app.replaceChildren($(id).content.cloneNode(true));
  app.setAttribute('aria-busy', 'false');
}

async function api(path, body) {
  const response = await fetch(`/api/${path}`, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Yêu cầu gặp lỗi.');
  return result;
}

function showError(id, message) {
  const node = $(id);
  node.textContent = message;
  node.hidden = !message;
}

function entry() {
  useTemplate('sign-in');
  const input = $('entry-value');
  const button = $('entry-button');
  if (hostMode) {
    $('entry-title').textContent = 'Điều khiển quiz';
    $('entry-intro').textContent = 'Mở phòng, phát câu hỏi và chạy demo Node.js từ cùng một màn hình.';
    $('form-title').textContent = 'Đăng nhập điều khiển';
    $('form-help').textContent = 'PIN được in trong terminal đang chạy Node.js.';
    $('entry-label').textContent = 'PIN điều khiển';
    input.name = 'pin';
    input.type = 'password';
    input.inputMode = 'numeric';
    input.removeAttribute('maxlength');
    input.placeholder = 'Nhập PIN';
    button.textContent = 'Mở bảng điều khiển';
    const joinLink = element('a', 'text-link', 'Trang tham gia');
    joinLink.href = '/';
    $('entry-error').after(joinLink);
  }
  const form = $('entry-form');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    showError('entry-error', '');
    try {
      if (hostMode) {
        await api('host/login', { pin: input.value });
        setupRoom(await api('state'));
      } else {
        setupRoom(await api('join', { name: input.value }));
      }
    } catch (error) {
      showError('entry-error', error.message);
    } finally {
      button.disabled = false;
    }
  });
}

function setConnection(connected) {
  $('connection-dot').classList.toggle('online', connected);
  $('connection-label').textContent = connected ? 'Trực tiếp' : 'Đang kết nối lại';
}

function connect() {
  stream?.close();
  stream = new EventSource('/api/events');
  stream.onopen = () => setConnection(true);
  stream.onerror = () => {
    setConnection(false);
    if (stream.readyState === EventSource.CLOSED) {
      showError('room-error', 'Phiên đã ngắt. Tải lại trang để kiểm tra phòng.');
    }
  };
  stream.onmessage = event => {
    const next = JSON.parse(event.data);
    if (!hostMode && !next.me) {
      stream.close();
      entry();
      return;
    }
    update(next);
  };
}

function setupRoom(initial) {
  useTemplate('room');
  stageKey = undefined;
  leaderboardKey = undefined;
  pendingAnswer = undefined;
  if (hostMode) {
    $('room-title').textContent = 'Điều khiển quiz';
    $('connection').before($('host-navigation').content.cloneNode(true));
    $('quiz-pane').append($('host-controls').content.cloneNode(true));
    app.append($('host-lab').content.cloneNode(true));
    $('host-action').onclick = () => hostAction(({ lobby: 'start', question: 'reveal', reveal: 'next' })[state.phase]);
    $('host-reset').onclick = () => {
      if (window.confirm('Đặt điểm về 0 và trở lại phòng chờ? Người chơi vẫn ở trong phòng.')) hostAction('reset');
    };
    $('show-room').onclick = () => setPanel(false);
    $('show-lab').onclick = () => setPanel(true);
    $('run-lab').onclick = runLab;
    void loadShare();
  } else {
    $('participant').hidden = false;
  }
  update(initial);
  connect();
}

function update(nextState) {
  state = nextState;
  clockSync = { serverNow: state.now, localNow: performance.now() };
  const nextKey = `${state.phase}:${state.game}:${state.index}`;
  if (nextKey !== stageKey) {
    stageKey = nextKey;
    renderStage();
  }
  if (!hostMode) {
    $('participant-name').textContent = state.me?.name ?? '';
    $('participant-score').textContent = `${state.me?.points ?? 0} điểm`;
  }
  if (hostMode) renderControls();
  renderAnswers();
  renderBoard();
  tick();
}

function renderStage() {
  const stage = $('stage');
  stage.className = 'panel stage';
  if (state.phase === 'lobby' || state.phase === 'finished') {
    const finished = state.phase === 'finished';
    stage.classList.add(finished ? 'finished' : 'waiting');
    stage.replaceChildren(
      element('p', 'room-name', finished ? 'Kết quả cuối' : 'Phòng chờ'),
      element('h2', '', finished ? 'Quiz đã kết thúc' : 'Sẵn sàng chưa?'),
      element('p', '', finished ? 'Xem bảng xếp hạng ở dưới.' : hostMode
        ? 'Chiếu mã QR để cả lớp tham gia. Bắt đầu khi mọi người đã sẵn sàng.'
        : 'Câu hỏi sẽ tự xuất hiện khi người điều khiển bắt đầu.'),
    );
    announcement.textContent = finished ? 'Quiz đã kết thúc.' : 'Đang ở phòng chờ.';
    return;
  }
  const { question, phase } = state;
  const meta = element('div', 'question-meta');
  meta.append(element('p', 'room-name', `Câu ${state.index + 1} / ${state.questionCount}`));
  const countdown = element('span', 'timer', '');
  countdown.id = 'timer';
  countdown.hidden = phase !== 'question';
  meta.append(countdown);
  const track = element('progress', 'time-track');
  track.id = 'time-track';
  track.setAttribute('aria-label', 'Thời gian còn lại');
  track.hidden = phase !== 'question';
  track.max = state.roundSeconds * 1000;
  const options = element(hostMode ? 'ol' : 'div', 'options');
  options.id = 'options';
  if (hostMode) options.setAttribute('aria-label', 'Phương án trả lời');
  question.options.forEach((option, index) => {
    const choice = element(hostMode ? 'li' : 'button', 'option');
    if (!hostMode) {
      choice.type = 'button';
      choice.setAttribute('aria-pressed', 'false');
      choice.onclick = () => submitAnswer(question.id, index);
    }
    const extra = element('span', 'option-extra');
    extra.hidden = true;
    choice.append(element('span', 'option-letter', letters[index]), element('span', 'option-label', option));
    if (hostMode && phase === 'reveal') {
      const result = element('span', 'option-result');
      if (question.correct === index) result.append(element('strong', 'option-verdict', 'Đúng'));
      result.append(extra);
      choice.append(result);
    } else choice.append(extra);
    options.append(choice);
  });
  const status = element('p', 'answer-status');
  status.id = 'answer-status';
  status.hidden = phase !== 'question';
  stage.replaceChildren(meta, track, element('h2', 'question-title', question.prompt), options, status);
  if (phase === 'reveal') {
    stage.append(element('p', 'explanation', `Đáp án ${letters[question.correct]}. ${question.explanation}`));
  }
  announcement.textContent = phase === 'question' ? `Câu ${state.index + 1}. ${question.prompt}` : `Đáp án ${letters[question.correct]}.`;
}

function renderAnswers() {
  const options = $('options');
  if (!options) return;
  const open = state.phase === 'question';
  const saved = state.me?.selected ?? null;
  const selected = saved ?? (pendingAnswer?.id === state.question.id ? pendingAnswer.option : null);
  for (const [index, node] of [...options.children].entries()) {
    node.classList.toggle('selected', selected === index);
    node.classList.toggle('correct', !open && state.question.correct === index);
    if (!hostMode) {
      node.disabled = !open || selected !== null;
      node.setAttribute('aria-pressed', String(selected === index));
    }
    const extra = node.querySelector('.option-extra');
    extra.hidden = open;
    extra.textContent = open ? '' : hostMode ? `${state.question.counts[index]} lượt` : String(state.question.counts[index]);
    extra.setAttribute('aria-label', open ? '' : `${state.question.counts[index]} lượt chọn`);
  }
  if (open) {
    $('answer-status').textContent = hostMode ? `${state.responses} người đã trả lời.` : saved !== null
      ? `Đã chốt ${letters[saved]}. Đợi công bố đáp án.`
      : selected !== null ? 'Đang gửi đáp án…' : 'Chọn một đáp án. Đáp án được chốt ngay khi gửi.';
  }
}

function renderBoard() {
  const show = state.leaderboard.length > 0;
  $('leaderboard').hidden = !show;
  const nextKey = JSON.stringify(state.leaderboard);
  if (leaderboardKey === nextKey) return;
  leaderboardKey = nextKey;
  $('score-list').replaceChildren(...state.leaderboard.map(({ name, rank, points }) => {
    const row = element('li', 'score-row');
    row.append(element('span', 'rank', `#${rank}`), element('span', '', name), element('span', 'score-points', `${points} đ`));
    return row;
  }));
}

function remaining() {
  const estimatedNow = clockSync.serverNow + performance.now() - clockSync.localNow;
  return Math.max(0, state.deadline - estimatedNow);
}

function tick() {
  const timer = $('timer');
  if (!timer || state.phase !== 'question') return;
  const milliseconds = remaining();
  const label = `${Math.ceil(milliseconds / 1000)} giây`;
  if (timer.textContent !== label) timer.textContent = label;
  $('time-track').value = milliseconds;
  if (milliseconds === 0 && !hostMode) {
    for (const choice of $('options').children) choice.disabled = true;
  }
}
setInterval(tick, 120);

async function submitAnswer(id, option) {
  if (pendingAnswer || state.phase !== 'question' || !state.me || state.me.selected !== null || remaining() <= 0) return;
  pendingAnswer = { id, option };
  showError('room-error', '');
  renderAnswers();
  try {
    await api('answer', { questionId: id, option });
    if (state.question?.id === id && state.me) state.me.selected = option;
  } catch (error) {
    showError('room-error', error.message);
  } finally {
    pendingAnswer = undefined;
    renderAnswers();
    tick();
  }
}

function renderControls() {
  const labels = {
    lobby: 'Bắt đầu câu 1',
    question: 'Chốt và hiện đáp án',
    reveal: state.index + 1 === state.questionCount ? 'Hiện kết quả cuối' : 'Phát câu tiếp theo',
  };
  $('host-count').textContent = `${state.playerCount} người tham gia`;
  $('host-status').textContent = `${state.onlineCount} đang kết nối · ${state.questionCount} câu hỏi`;
  $('host-action').textContent = labels[state.phase] ?? '';
  $('host-action').hidden = state.phase === 'finished';
  $('host-action').disabled = hostBusy;
  $('host-reset').hidden = state.phase === 'lobby';
  $('host-reset').disabled = hostBusy;
}

async function hostAction(action) {
  if (!action || hostBusy) return;
  hostBusy = true;
  renderControls();
  showError('room-error', '');
  try {
    await api('host/action', { action });
  } catch (error) {
    showError('room-error', error.message);
  } finally {
    hostBusy = false;
    renderControls();
  }
}

async function loadShare() {
  try {
    shareLinks = await api('host/share');
    const select = $('share-choice');
    const showChoices = shareLinks.length > 1;
    select.hidden = !showChoices;
    $('share-label').hidden = !showChoices;
    select.replaceChildren(...shareLinks.map(({ url }, index) => {
      const option = element('option', '', url);
      option.value = index;
      return option;
    }));
    const updateShare = () => {
      const { url, qr } = shareLinks[Number(select.value)];
      const image = $('room-qr');
      image.src = qr;
      image.hidden = false;
      $('room-url').textContent = url;
      $('copy-link').hidden = false;
      $('copy-link').textContent = 'Sao chép liên kết';
    };
    select.onchange = updateShare;
    $('copy-link').onclick = async () => {
      const { url } = shareLinks[Number(select.value)];
      try {
        await navigator.clipboard.writeText(url);
        $('copy-link').textContent = 'Đã sao chép';
      } catch {
        window.prompt('Sao chép liên kết để gửi cho cả lớp.', url);
      }
    };
    updateShare();
  } catch {
    $('room-url').textContent = 'Chưa tạo được mã QR. Dùng địa chỉ tham gia in trong terminal.';
  }
}

function setPanel(lab) {
  $('quiz-pane').hidden = lab;
  $('lab-pane').hidden = !lab;
  $('show-room').setAttribute('aria-pressed', String(!lab));
  $('show-lab').setAttribute('aria-pressed', String(lab));
}

function labCase(data, title, max) {
  const panel = element('article', 'panel lab-case');
  panel.append(element('h3', '', title), element('p', 'lab-order', data.lightBeforeReport
    ? 'Request nhẹ hoàn tất trước báo cáo' : 'Báo cáo hoàn tất trước request nhẹ'));
  for (const [label, latency, finished, kind] of [
    ['Request nhẹ', data.lightMs, data.lightFinishedMs, 'light'], ['Tạo báo cáo', data.reportMs, data.reportMs, 'report'],
  ]) {
    const metric = element('div', 'lab-metric');
    const row = element('div');
    row.append(element('span', '', label), element('strong', '', `${format.format(latency)} ms`));
    const progress = element('progress', kind);
    progress.setAttribute('aria-label', `${label}: hoàn tất sau ${format.format(finished)} ms tính từ lúc gửi báo cáo`);
    progress.max = max;
    progress.value = finished;
    metric.append(row, progress);
    panel.append(metric);
  }
  return panel;
}

async function runLab() {
  const button = $('run-lab');
  const status = $('lab-status');
  const result = $('lab-result');
  if (button.disabled) return;
  button.disabled = true;
  result.hidden = true;
  status.textContent = 'Đang đo hai cấu hình trên máy chủ…';
  try {
    const data = await api('host/demo', {});
    const max = Math.max(data.main.lightFinishedMs, data.main.reportMs, data.worker.lightFinishedMs, data.worker.reportMs);
    result.replaceChildren(labCase(data.main, 'A · Main thread', max), labCase(data.worker, 'B · Worker Thread', max));
    result.hidden = false;
    status.textContent = data.sameResult
      ? 'Hai cấu hình trả cùng tổng doanh thu. Các thanh cho biết thời điểm hoàn tất tính từ lúc gửi báo cáo trong lượt demo này.'
      : 'Hai kết quả báo cáo khác nhau.';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function launch() {
  const initial = await api('state');
  if (hostMode ? initial.isHost : initial.me) setupRoom(initial);
  else entry();
}
launch().catch(() => {
  app.setAttribute('aria-busy', 'false');
  app.replaceChildren(element('p', 'form-error', 'Chưa kết nối được máy chủ quiz. Hãy tải lại trang.'));
});
