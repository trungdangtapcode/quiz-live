import { basePoints, speedBonus } from './scoring.js';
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
let draftOption = null;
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
        setupRoom(await api(hostMode ? 'state?dashboard' : 'state'));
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
  stream = new EventSource(hostMode ? '/api/events?dashboard' : '/api/events');
  stream.onopen = () => setConnection(true);
  function returnToEntry() {
    stream.close();
    pendingAnswer = undefined;
    state = undefined;
    entry();
    $('form-help').textContent = 'Phòng đã được reset. Nhập biệt danh để tham gia lượt mới.';
  }
  stream.onerror = async () => {
    setConnection(false);
    if (stream.readyState !== EventSource.CLOSED) return;
    if (!hostMode) {
      const latest = await api('state').catch(() => null);
      if (latest && !latest.me) return returnToEntry();
    }
    showError('room-error', 'Phiên đã ngắt. Tải lại trang để kiểm tra phòng.');
  };
  stream.onmessage = event => {
    const next = JSON.parse(event.data);
    if (!hostMode && !next.me) return returnToEntry();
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
    $('mode').onchange = event => hostAction(event.target.value);
    $('host-action').onclick = () => {
      if (state.phase === 'paced' && state.responses < state.playerCount &&
          !confirm(`Còn ${state.playerCount - state.responses} bạn chưa làm xong. Khóa bài và công bố điểm hiện tại?`)) return;
      hostAction(({ lobby: 'start', paced: 'end', question: 'reveal', reveal: 'next' })[state.phase]);
    };
    $('host-reset').onclick = () => {
      if (window.confirm('Đặt điểm về 0 và trở lại phòng chờ? Người chơi vẫn ở trong phòng.')) hostAction('reset');
    };
    $('clear-room').onclick = () => {
      if (window.confirm(`Reset phòng và xóa ${state.playerCount} người chơi, toàn bộ điểm và câu trả lời? Mọi người sẽ phải nhập lại biệt danh. Không thể hoàn tác.`)) hostAction('clear-room');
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
  if (pendingAnswer && (state.question?.id !== pendingAnswer.id || state.me?.selected != null || state.me?.timedOut)) pendingAnswer = undefined;
  clockSync = { serverNow: state.now, localNow: performance.now() };
  const nextKey = `${state.phase}:${state.game}:${state.index}:${state.mode}:${state.question?.correct}`;
  if (nextKey !== stageKey) {
    stageKey = nextKey;
    renderStage();
  }
  if (!hostMode) {
    $('participant-name').textContent = state.me?.name ?? '';
    $('participant-score').textContent = `${state.me?.points ?? 0} điểm`;
  }
  if (hostMode) {
    renderControls();
    if (state.phase === 'paced') {
      $('done-count').textContent = `${state.responses} / ${state.playerCount} đã hoàn thành`;
      $('progress-list').replaceChildren(...state.progress.map(({ name, answered }) => {
        const row = element('li', 'pace-row');
        const bar = element('progress');
        bar.max = state.questionCount;
        bar.value = answered;
        bar.setAttribute('aria-label', name);
        row.append(element('b', '', name), bar, element('span', '', answered === bar.max ? '✓ Xong' : `${answered}/${bar.max}`));
        return row;
      }));
    }
  }
  renderAnswers();
  renderBoard();
  tick();
}

function renderStage() {
  draftOption = null;
  const stage = $('stage');
  stage.className = 'panel stage';
  if (state.phase === 'paced' && !state.question) {
    if (hostMode) {
      const heading = element('h2', 'question-title');
      heading.id = 'done-count';
      const list = element('ul', 'pace-list');
      list.id = 'progress-list';
      stage.replaceChildren(element('p', 'room-name', 'Tiến độ trực tiếp'), heading, list);
    } else {
      stage.classList.add('waiting');
      stage.replaceChildren(element('p', 'room-name', 'Đã nộp bài'), element('h2', '', `${state.me.correctCount} / ${state.questionCount} câu đúng`),
        element('p', '', 'Bạn đã hoàn thành. Bảng xếp hạng sẽ tự hiện khi host kết thúc lượt chơi.'));
    }
    return;
  }
  if (state.phase === 'lobby' || state.phase === 'finished') {
    const finished = state.phase === 'finished';
    stage.classList.add(finished ? 'finished' : 'waiting');
    stage.replaceChildren(
      element('p', 'room-name', finished ? 'Kết quả cuối' : 'Phòng chờ'),
      element('h2', '', finished ? 'Quiz đã kết thúc' : 'Sẵn sàng chưa?'),
      element('p', '', finished ? (state.leaderboard.length ? `${state.playerCount} người chơi · Tối đa 1.000 điểm mỗi câu` : 'Chưa có người chơi.') : hostMode
        ? 'Chiếu mã QR để cả lớp tham gia. Bắt đầu khi mọi người đã sẵn sàng.'
        : state.mode === 'async' ? 'Khi host bắt đầu, bạn tự làm từng câu theo tốc độ của mình.' : 'Câu hỏi sẽ tự xuất hiện khi người điều khiển bắt đầu.'),
    );
    if (finished && state.leaderboard.length) {
      const leaders = state.leaderboard.filter(row => row.rank === 1);
      const mine = state.leaderboard.find(row => row.name === state.me?.name);
      stage.querySelector('h2').textContent = mine ? `Hạng ${mine.rank} / ${state.playerCount}`
        : leaders.length === 1 ? `🏆 ${leaders[0].name}` : `${leaders.length} người đồng hạng nhất`;
    }
    announcement.textContent = finished ? 'Quiz đã kết thúc.' : 'Đang ở phòng chờ.';
    return;
  }
  const { question, phase } = state;
  const meta = element('div', 'question-meta');
  meta.append(element('p', 'room-name', `Câu ${state.index + 1} / ${state.questionCount}`));
  const countdown = element('span', 'timer', '');
  countdown.id = 'timer';
  const showBonus = phase === 'paced' && question.correct === undefined;
  countdown.hidden = phase !== 'question' && !showBonus;
  meta.append(countdown);
  const track = element('progress', 'time-track');
  track.id = 'time-track';
  track.setAttribute('aria-label', 'Thời gian còn lại');
  track.hidden = countdown.hidden;
  track.max = state.roundSeconds * 1000;
  const options = element(hostMode ? 'ol' : 'div', 'options');
  options.id = 'options';
  if (hostMode) options.setAttribute('aria-label', 'Phương án trả lời');
  question.options.forEach((option, index) => {
    const choice = element(hostMode ? 'li' : 'button', 'option');
    if (!hostMode) {
      choice.type = 'button';
      choice.setAttribute('aria-pressed', 'false');
      choice.onclick = () => {
        if (remaining() <= 0 || pendingAnswer) return;
        draftOption = index;
        renderAnswers();
      };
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
  if (state.me?.earned && (phase === 'paced' || phase === 'reveal')) {
    stage.append(element('p', 'timer', `+${state.me.earned} điểm · ${basePoints} đúng + ${state.me.earned - basePoints} tốc độ`));
  }
  if (phase === 'paced' && question.correct !== undefined) {
    const last = state.index + 1 === state.questionCount;
    const next = element('button', 'primary advance', last ? 'Xem kết quả của tôi' : 'Câu tiếp theo →');
    next.onclick = async () => {
      next.disabled = true;
      showError('room-error', '');
      try {
        await api('next', { questionId: question.id });
      } catch (error) {
        if (state) showError('room-error', error.message);
        next.disabled = false;
      }
    };
    const correct = state.me.selected === question.correct;
    if (state.me.timedOut) stage.append(element('p', 'timer expired', 'Hết giờ · 0 điểm'));
    stage.append(element('p', 'explanation', `${correct ? 'Chính xác!' : 'Đáp án đúng là ' + letters[question.correct] + '.'} ${question.explanation}`), next);
    announcement.textContent = correct ? 'Chính xác!' : 'Đáp án đúng là ' + letters[question.correct];
    return;
  }
  if (phase === 'paced') status.hidden = false;
  if (!hostMode && !status.hidden) {
    const submit = element('button', 'primary advance', 'Gửi đáp án');
    submit.type = 'button';
    submit.id = 'submit-answer';
    submit.disabled = true;
    submit.onclick = () => submitAnswer(question.id, draftOption);
    status.setAttribute('role', 'status');
    stage.append(submit);
  }
  if (phase === 'reveal') {
    stage.append(element('p', 'explanation', `Đáp án ${letters[question.correct]}. ${question.explanation}`));
  }
  announcement.textContent = phase !== 'reveal' ? `Câu ${state.index + 1}. ${question.prompt}` : `Đáp án ${letters[question.correct]}.`;
}

function renderAnswers() {
  const options = $('options');
  if (!options) return;
  const open = state.phase === 'question' || (state.phase === 'paced' && state.question.correct === undefined);
  const saved = state.me?.selected ?? null;
  const selected = saved ?? (pendingAnswer?.id === state.question.id ? pendingAnswer.option : open ? draftOption : null);
  for (const [index, node] of [...options.children].entries()) {
    node.classList.toggle('selected', selected === index);
    node.classList.toggle('correct', !open && state.question.correct === index);
    if (!hostMode) {
      node.disabled = !open || saved !== null || Boolean(pendingAnswer) || remaining() <= 0;
      node.setAttribute('aria-pressed', String(selected === index));
    }
    const extra = node.querySelector('.option-extra');
    if (state.phase === 'paced') continue;
    extra.hidden = open;
    extra.textContent = open ? '' : hostMode ? `${state.question.counts[index]} lượt` : String(state.question.counts[index]);
    extra.setAttribute('aria-label', open ? '' : `${state.question.counts[index]} lượt chọn`);
  }
  if (open) {
    if (!hostMode) {
      const submit = $('submit-answer');
      submit.hidden = saved !== null;
      submit.disabled = selected === null || saved !== null || Boolean(pendingAnswer) || remaining() <= 0;
      submit.textContent = pendingAnswer ? 'Đang gửi…' : 'Gửi đáp án';
    }
    $('answer-status').textContent = hostMode ? `${state.responses} người đã trả lời.` : saved !== null
      ? `Đã chốt ${letters[saved]}. Đợi công bố đáp án.`
      : pendingAnswer ? 'Đang gửi đáp án…'
      : selected !== null ? `Đã chọn ${letters[selected]}. Bạn có thể đổi trước khi gửi.`
      : 'Chọn một phương án rồi bấm Gửi đáp án.';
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
    row.dataset.rank = rank;
    if (state.me?.name === name) row.classList.add('mine');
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
  if (!timer || timer.hidden) return;
  const milliseconds = remaining();
  const bonus = speedBonus(state.roundSeconds * 1000 - milliseconds, state.roundSeconds * 1000);
  const label = `${Math.ceil(milliseconds / 1000)} giây` + (state.phase === 'paced' ? ` · +${bonus}` : '');
  timer.classList.toggle('expired', milliseconds <= 5000);
  if (timer.textContent !== label) timer.textContent = label;
  $('time-track').value = milliseconds;
  if (milliseconds === 0 && !hostMode) {
    for (const choice of $('options').children) choice.disabled = true;
    if ($('submit-answer')) $('submit-answer').disabled = true;
  }
}
setInterval(tick, 120);

async function submitAnswer(id, option) {
  if (option === null || state?.question?.id !== id || pendingAnswer || !['question', 'paced'].includes(state.phase) || !state.me || state.me.selected !== null || remaining() <= 0) return;
  pendingAnswer = { id, option };
  showError('room-error', '');
  renderAnswers();
  try {
    await api('answer', { questionId: id, option });
    if (!state) return;
    if (state.phase === 'question' && state.question?.id === id && state.me) state.me.selected = option;
  } catch (error) {
    if (state) showError('room-error', error.message);
  } finally {
    if (pendingAnswer?.id === id && (state.phase !== 'paced' || !$('room-error').hidden)) pendingAnswer = undefined;
    renderAnswers();
    tick();
  }
}

function renderControls() {
  const labels = {
    lobby: state.mode === 'async' ? 'Bắt đầu quiz' : 'Bắt đầu câu 1',
    paced: 'Kết thúc và xếp hạng',
    question: 'Chốt và hiện đáp án',
    reveal: state.index + 1 === state.questionCount ? 'Hiện kết quả cuối' : 'Phát câu tiếp theo',
  };
  $('mode').value = state.mode;
  $('mode').disabled = hostBusy || state.phase !== 'lobby';
  $('mode-help').textContent = state.mode === 'async' ? 'Mỗi người tự chuyển câu. Thời gian mỗi câu từ 20 đến 30 giây.' : 'Cả lớp cùng làm từng câu trong 20 hoặc 30 giây.';
  $('host-count').textContent = `${state.playerCount} người tham gia`;
  $('host-status').textContent = `${state.onlineCount} đang kết nối · ${state.questionCount} câu hỏi`;
  $('host-action').textContent = labels[state.phase] ?? '';
  $('host-action').hidden = state.phase === 'finished';
  $('host-action').disabled = hostBusy;
  $('host-reset').hidden = state.phase === 'lobby';
  $('host-reset').disabled = hostBusy;
  $('clear-room').disabled = hostBusy;
}

async function hostAction(action) {
  if (!action || hostBusy) return;
  hostBusy = true;
  renderControls();
  showError('room-error', '');
  try {
    await api('host/action', { action, game: state.game });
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
  const initial = await api(hostMode ? 'state?dashboard' : 'state');
  if (hostMode ? initial.isHost : initial.me) setupRoom(initial);
  else entry();
}
launch().catch(() => {
  app.setAttribute('aria-busy', 'false');
  app.replaceChildren(element('p', 'form-error', 'Chưa kết nối được máy chủ quiz. Hãy tải lại trang.'));
});
