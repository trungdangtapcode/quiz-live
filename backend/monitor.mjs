import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';

const sampleLimit = 1200;
const runLimit = 30;
const toMs = value => value / 1e6;
const oneDecimal = value => Math.round(value * 10) / 10;

function percentile(sorted, part) {
  return sorted.length ? oneDecimal(sorted[Math.ceil(sorted.length * part) - 1]) : null;
}

export async function createMonitor(file, roomStatus) {
  let samples = [];
  let runs = [];
  let storageError = false;
  let storageReady = Boolean(file);
  if (file) {
    try {
      const saved = JSON.parse(await readFile(file, 'utf8'));
      if (!Array.isArray(saved.samples) || !Array.isArray(saved.runs)) throw new Error('Invalid monitor history');
      samples = saved.samples.slice(-sampleLimit);
      runs = saved.runs.slice(-runLimit);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        storageError = true;
        storageReady = false;
        console.error('Monitor history:', error.message);
      }
    }
  }
  let sampleId = samples.at(-1)?.id ?? 0;
  let runId = runs.at(-1)?.id ?? 0;
  let saveJob = Promise.resolve();
  let http = { count: 0, errors: 0, durations: [] };
  let inFlight = 0;
  let lastAt = performance.now();
  let lastElu = performance.eventLoopUtilization();
  let lastCpu = process.cpuUsage();
  let lastThread = process.threadCpuUsage?.();
  let activeLab = null;
  const histogram = monitorEventLoopDelay({ resolution: 10 });
  histogram.enable();

  function save() {
    if (!storageReady) return saveJob;
    const serialized = JSON.stringify({ samples, runs });
    saveJob = saveJob.then(async () => {
      await mkdir(dirname(file), { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;
      await writeFile(temporary, serialized, { mode: 0o600 });
      await rename(temporary, file);
      storageError = false;
    }).catch(error => {
      storageError = true;
      console.error('Monitor history:', error.message);
    });
    return saveJob;
  }

  function collect() {
    const now = performance.now();
    const elapsed = Math.max(now - lastAt, 1);
    const cpu = process.cpuUsage(lastCpu);
    lastCpu = process.cpuUsage();
    const thread = lastThread ? process.threadCpuUsage(lastThread) : null;
    lastThread = process.threadCpuUsage?.();
    const elu = performance.eventLoopUtilization(lastElu);
    lastElu = performance.eventLoopUtilization();
    const ram = process.memoryUsage();
    const window = http.durations.sort((a, b) => a - b);
    const resources = {};
    for (const resource of process.getActiveResourcesInfo()) resources[resource] = (resources[resource] ?? 0) + 1;
    samples.push({
      id: ++sampleId, at: Date.now(), pid: process.pid, node: process.version, uv: process.versions.uv,
      poolSetting: process.env.UV_THREADPOOL_SIZE ?? '4 (mặc định)',
      up: Math.floor(process.uptime()), intervalMs: Math.round(elapsed),
      elu: oneDecimal(elu.utilization * 100), lagMax: histogram.count ? oneDecimal(toMs(histogram.max)) : null,
      lagP99: histogram.count ? oneDecimal(toMs(histogram.percentile(99))) : null,
      cpu: oneDecimal((cpu.user + cpu.system) / (elapsed * 10)),
      mainCpu: thread ? oneDecimal((thread.user + thread.system) / (elapsed * 10)) : null,
      rss: oneDecimal(ram.rss / 2 ** 20), heap: oneDecimal(ram.heapUsed / 2 ** 20),
      requests: http.count, rps: oneDecimal(http.count / elapsed * 1000), errors: http.errors,
      p95: percentile(window, .95), p99: percentile(window, .99), latencySamples: window.length, inFlight,
      resources, ...roomStatus(), lab: activeLab,
    });
    if (samples.length > sampleLimit) samples.shift();
    histogram.reset();
    lastAt = now;
    http = { count: 0, errors: 0, durations: [] };
  }
  const sampler = setInterval(collect, 1000);
  const writes = setInterval(save, 5000);
  sampler.unref();
  writes.unref();

  return {
    observe(response) {
      const start = performance.now();
      inFlight++;
      response.once('close', () => {
        inFlight--;
        http.count++;
        if (!response.writableFinished || response.statusCode >= 400) http.errors++;
        if (response.writableFinished && http.durations.length < 4096) http.durations.push(performance.now() - start);
      });
    },
    status(value) { activeLab = value ? { ...value, at: Date.now() } : null; },
    async record(result) {
      runs.push({ id: ++runId, at: Date.now(), ...result });
      if (runs.length > runLimit) runs.shift();
      await save();
    },
    read(after, runAfter) {
      return { samples: samples.filter(sample => sample.id > after), runs: runs.filter(run => run.id > runAfter),
        activeLab, storageError, sampleLimit, runLimit };
    },
    stop() {
      clearInterval(sampler);
      clearInterval(writes);
      histogram.disable();
      return save();
    },
  };
}
