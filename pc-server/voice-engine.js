// Runs the voice process: starts it when there is something to say, gives it
// one line at a time, and closes it when it has been quiet for a while.

const { spawn } = require('child_process');

const IDLE_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 20000;
const MAX_WAITING = 8;
const KEEP_RECENT = 6;

function createVoiceEngine({ command, args = [], env = {}, idleMs = IDLE_MS, timeoutMs = TIMEOUT_MS, maxWaiting = MAX_WAITING }) {
  let worker = null;
  let current = null;
  let nextId = 1;
  let idleTimer = null;
  const waiting = [];
  const recent = new Map();

  function start() {
    const child = spawn(command, args, {
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true
    });
    const self = { child, buffer: Buffer.alloc(0), head: null };
    const gone = (reason) => {
      if (worker !== self) return;
      worker = null;
      clearTimeout(idleTimer);
      finish(new Error(reason));
    };
    child.on('error', err => gone(`The voice could not be started: ${err.message}`));
    child.on('exit', () => gone('The voice stopped unexpectedly'));
    child.stdin.on('error', () => {});
    child.stdout.on('data', (chunk) => {
      if (worker !== self) return;
      self.buffer = Buffer.concat([self.buffer, chunk]);
      read(self);
    });
    worker = self;
  }

  function read(self) {
    if (!self.head) {
      const end = self.buffer.indexOf(10);
      if (end < 0) return;
      const line = self.buffer.subarray(0, end).toString('utf8');
      self.buffer = self.buffer.subarray(end + 1);
      try { self.head = JSON.parse(line); } catch (_) { return read(self); }
      if (!self.head || typeof self.head !== 'object') self.head = null;
      if (!self.head) return read(self);
    }
    const size = self.head.bytes || 0;
    if (self.buffer.length < size) return;
    const { id, error } = self.head;
    const audio = Buffer.from(self.buffer.subarray(0, size));
    self.buffer = self.buffer.subarray(size);
    self.head = null;
    if (current && current.request.id === id) finish(error ? new Error(error) : null, audio);
  }

  function finish(err, audio) {
    const job = current;
    if (!job) return;
    current = null;
    clearTimeout(job.timer);
    if (err) job.reject(err); else job.resolve(audio);
    next();
  }

  function stop() {
    clearTimeout(idleTimer);
    const old = worker;
    worker = null;
    if (!old) return Promise.resolve();
    const closed = new Promise(resolve => old.child.once('close', resolve));
    old.child.kill();
    return closed;
  }

  function next() {
    if (current) return;
    const job = waiting.shift();
    if (!job) {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(stop, idleMs);
      idleTimer.unref();
      return;
    }
    clearTimeout(idleTimer);
    current = job;
    if (!worker) start();
    job.timer = setTimeout(() => {
      stop();
      finish(new Error('The voice took too long'));
    }, timeoutMs);
    worker.child.stdin.write(`${JSON.stringify(job.request)}\n`);
  }

  // Resolves to a WAV file in memory. Every open overlay asks for the same
  // alert at the same moment, so equal requests share one result.
  function speak(request) {
    const key = JSON.stringify([request.text, request.lang, request.sid, request.speed]);
    if (recent.has(key)) return recent.get(key);
    const result = enqueue(request);
    recent.set(key, result);
    result.catch(() => { if (recent.get(key) === result) recent.delete(key); });
    if (recent.size > KEEP_RECENT) recent.delete(recent.keys().next().value);
    return result;
  }

  function enqueue({ text, lang, sid, speed }) {
    if (waiting.length >= maxWaiting) return Promise.reject(new Error('Too many alerts are waiting to be spoken'));
    return new Promise((resolve, reject) => {
      waiting.push({ request: { id: nextId++, text, lang, sid, speed }, resolve, reject, timer: null });
      next();
    });
  }

  // Closes the process and drops everything waiting, so its files can be deleted.
  async function shutdown() {
    recent.clear();
    const dropped = waiting.splice(0);
    const closed = stop();
    dropped.forEach(job => job.reject(new Error('The voice was turned off')));
    finish(new Error('The voice was turned off'));
    clearTimeout(idleTimer);
    await closed;
  }

  return { speak, shutdown, get running() { return !!worker; } };
}

module.exports = { createVoiceEngine };
