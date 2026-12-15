import { fork } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { Worker, isMainThread, parentPort, threadId } from 'node:worker_threads';

const script = new URL(import.meta.url);
const transactions = new Uint16Array(65_536);
for (let i = 0; i < transactions.length; i++) transactions[i] = (i * 13 + Math.imul(i, i)) & 1023;
const now = () => performance.timeOrigin + performance.now();
const threadCpu = () => process.threadCpuUsage?.();
const deltaCpuMs = (before, after) => before && after ? (after.user + after.system - before.user - before.system) / 1000 : null;

function makeReport(rounds) {
  const totals = new Float64Array(64);
  for (let round = 0; round < rounds; round++) {
    for (let row = 0; row < transactions.length; row++) {
      const category = (row + round) & 63;
      totals[category] += transactions[row] * (category + 1);
    }
  }
  return totals.reduce((total, value) => total + value, 0);
}

function calibrate() {
  makeReport(64);
  const start = performance.now();
  makeReport(256);
  return Math.min(7000, Math.max(64, Math.round(400 * 256 / (performance.now() - start))));
}

function calculate(rounds) {
  const start = now();
  const cpu = threadCpu();
  const checksum = makeReport(rounds);
  return { checksum, start, end: now(), threadId, cpuMs: deltaCpuMs(cpu, threadCpu()) };
}

async function target(mode, rounds, upstream) {
  const worker = mode === 'worker' ? new Worker(script) : null;
  if (worker) await once(worker, 'message');
  if (mode === 'main') makeReport(64);
  const lag = monitorEventLoopDelay({ resolution: 10 });
  lag.enable();
  let before;
  let beforeCpu;
  let job;
  let lightHandledAt;
  let timerLateMs = null;
  const server = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json');
    if (request.url === '/ping') {
      lightHandledAt = now();
      return response.end('true');
    }
    if (request.url === '/metrics' && job?.end) {
      return response.end(JSON.stringify({ job, lightHandledAt, pid: process.pid,
        elu: performance.eventLoopUtilization(before).utilization,
        eventLoopMaxMs: lag.count ? lag.max / 1e6 : null,
        timerLateMs,
        mainCpuMs: deltaCpuMs(beforeCpu, threadCpu()),
      }));
    }
    if (request.url !== '/report' || job) {
      response.statusCode = 404;
      return response.end('false');
    }
    const start = now();
    before = performance.eventLoopUtilization();
    beforeCpu = threadCpu();
    job = { start, end: null, worker: null };
    setTimeout(() => { timerLateMs = Math.max(0, now() - start - 10); }, 10);
    process.send('started');
    try {
      let result;
      if (mode === 'io') {
        const remote = await fetch(upstream, { signal: AbortSignal.timeout(3000) });
        if (!remote.ok) throw new Error(`Upstream returned ${remote.status}`);
        result = await remote.json();
      } else if (worker) {
        const done = once(worker, 'message');
        worker.postMessage(rounds);
        [result] = await done;
        job.worker = result;
      } else {
        result = calculate(rounds);
      }
      job.end = now();
      return response.end(JSON.stringify({ checksum: result.checksum }));
    } catch {
      response.statusCode = 500;
      return response.end('false');
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  await delay(45);
  process.send(server.address().port);
  process.on('disconnect', () => {
    lag.disable();
    server.closeAllConnections();
    server.close();
    worker?.terminate();
  });
}

function progress(mode, state) {
  if (process.argv.includes('--monitored')) console.error(`@lab ${JSON.stringify({ mode, state })}`);
}

function span(kind, start, end, origin) {
  return { kind, startMs: Math.max(0, start - origin), endMs: Math.max(0, end - origin) };
}

async function measure(mode, rounds, upstream = '') {
  const child = fork(script, ['--target', mode, String(rounds), upstream], { execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  const done = once(child, 'exit');
  const stopped = done.then(([code]) => { throw new Error(`Lab process stopped early (${code})`); });
  try {
    const [port] = await Promise.race([once(child, 'message'), stopped]);
    const origin = `http://127.0.0.1:${port}`;
    const started = Promise.race([once(child, 'message'), stopped]);
    const start = now();
    const report = fetch(`${origin}/report`, { signal: AbortSignal.timeout(5000) }).then(async response => {
      if (!response.ok) throw new Error(`Report returned ${response.status}`);
      const { checksum } = await response.json();
      return { checksum, reportMs: now() - start };
    });
    const probe = started.then(async () => {
      progress(mode, 'running');
      const dispatched = now();
      const response = await fetch(`${origin}/ping`, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error(`Probe returned ${response.status}`);
      await response.json();
      return { lightMs: now() - dispatched, lightStartedMs: dispatched - start, lightFinishedMs: now() - start };
    });
    const [heavy, light] = await Promise.all([report, probe]);
    // Leave time for the histogram callback that was delayed by synchronous CPU work.
    await delay(28);
    const response = await fetch(`${origin}/metrics`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new Error(`Metrics returned ${response.status}`);
    const { job, lightHandledAt, ...metrics } = await response.json();
    const spans = [span(mode === 'main' ? 'main-cpu' : mode === 'io' ? 'await-io' : 'await-worker', job.start, job.end, start)];
    if (job.worker) spans.push(span('worker-cpu', job.worker.start, job.worker.end, start));
    return { mode, ...heavy, ...light, lightBeforeReport: light.lightFinishedMs < heavy.reportMs,
      lightHandlerMs: Math.max(0, lightHandledAt - start), metrics, spans,
      worker: job.worker ? { id: job.worker.threadId, cpuMs: job.worker.cpuMs } : null,
    };
  } finally {
    if (child.connected) child.disconnect();
    await done;
  }
}

async function run() {
  const upstream = createServer(async (_request, response) => {
    await delay(400);
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ checksum: null }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  try {
    const rounds = calibrate();
    const io = await measure('io', rounds, `http://127.0.0.1:${upstream.address().port}`);
    const main = await measure('main', rounds);
    const worker = await measure('worker', rounds);
    console.log(JSON.stringify({ io, main, worker, sameResult: main.checksum === worker.checksum }));
  } finally {
    upstream.closeAllConnections();
    upstream.close();
  }
}

if (!isMainThread) {
  makeReport(64);
  parentPort.postMessage('ready');
  parentPort.on('message', rounds => parentPort.postMessage(calculate(rounds)));
} else if (process.argv[2] === '--target') {
  await target(process.argv[3], Number(process.argv[4]), process.argv[5]);
} else {
  await run();
}
