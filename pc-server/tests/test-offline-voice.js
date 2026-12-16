// Offline voices: the one-time download, the voice process, moving saved
// settings off the old online voices, and the routes. Uses a local web server
// and a fake voice process, never the internet or the real voice files.

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');
const { createVoiceStore, VOICE_FILES, VOICE_ZIP } = require('../voice-store');
const { createVoiceEngine } = require('../voice-engine');
const { toWav } = require('../voice-worker');
const { cleanEnglishSpeech } = require('../hindi-speech');
const ConfigSchema = require('../public/js/lib/config-schema');

const SERVER_DIR = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(SERVER_DIR, f), 'utf8');
const pause = ms => new Promise(r => setTimeout(r, ms));
const fails = promise => promise.then(() => '', e => e.message);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'streampe-voice-'));
let passed = 0;
let failed = 0;

function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const sha = b => crypto.createHash('sha256').update(b).digest('hex');

function makeZip(bodies) {
  const parts = [];
  const index = [];
  let offset = 0;
  for (const [name, body] of Object.entries(bodies)) {
    const packed = zlib.deflateRawSync(body);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(name.length, 26);
    const row = Buffer.alloc(46);
    row.writeUInt32LE(0x02014b50, 0);
    row.writeUInt16LE(8, 10);
    row.writeUInt32LE(packed.length, 20);
    row.writeUInt32LE(body.length, 24);
    row.writeUInt16LE(name.length, 28);
    row.writeUInt32LE(offset, 42);
    parts.push(head, Buffer.from(name), packed);
    index.push(row, Buffer.from(name));
    offset += 30 + name.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt32LE(Buffer.concat(index).length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...index, end]);
}

async function storeTests() {
  console.log('Downloading the voice engine');
  const bodies = { 'a.bin': crypto.randomBytes(200000), 'b.json': Buffer.from('{"ok":true}') };
  const files = Object.entries(bodies).map(([name, body]) => ({ name, size: body.length, sha256: sha(body) }));
  const good = makeZip({ ...bodies, '../escape.txt': Buffer.from('x') });
  const hits = [];
  let mode = 'good';
  const site = http.createServer((req, res) => {
    hits.push(req.headers.range || 'all');
    const from = mode !== 'norange' && req.headers.range ? Number(req.headers.range.match(/\d+/)[0]) : 0;
    if (mode === 'gone') { res.statusCode = 404; return res.end(); }
    if (mode === 'damaged') return res.end(Buffer.alloc(good.length));
    if (mode === 'huge') return res.end(Buffer.alloc(good.length + 50));
    if (mode === 'stall') return res.write(good.subarray(0, 5));
    if (mode === 'dropped') { res.write(good.subarray(0, 100000)); return setTimeout(() => res.destroy(), 50); }
    res.statusCode = from ? 206 : 200;
    res.end(good.subarray(from));
  });
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${site.address().port}/engine.zip`;
  const make = (name, extra = {}) => createVoiceStore({ dir: path.join(tmp, name), files, zip: { url, size: good.length, sha256: sha(good) }, ...extra });
  const list = s => fs.readdirSync(s.dir).sort().join();

  const store = make('one');
  ok(!store.isReady() && store.status().totalBytes === good.length, 'nothing is ready before the download');
  const both = [store.download(), store.download()];
  ok(both[0] === both[1] && store.status().downloading && !store.status().ready, 'two clicks share one download');
  ok(await both[0] && store.status().ready && !store.status().downloading, 'one zip is downloaded and unpacked');
  ok(Object.entries(bodies).every(([n, b]) => fs.readFileSync(path.join(store.dir, n)).equals(b)), 'the unpacked files are correct');
  ok(list(store) === 'a.bin,b.json' && !fs.existsSync(path.join(tmp, 'escape.txt')), 'the zip is cleaned up and only expected files are unpacked');
  hits.length = 0;
  await store.download();
  ok(hits.length === 0, 'an installed engine is not downloaded again');

  for (const bad of ['damaged', 'huge', 'gone']) {
    mode = bad;
    const s = make(bad);
    ok(await s.download() === false && !s.isReady() && /could not be downloaded/.test(s.status().error) && list(s) === '', `a ${bad} zip is refused and leaves nothing behind`);
  }

  mode = 'dropped';
  const dropped = make('dropped');
  ok(await dropped.download() === false && dropped.status().error !== '', 'a lost connection is reported');
  mode = 'good';
  hits.length = 0;
  ok(await dropped.download() && /^bytes=\d+-$/.test(hits[0]), 'trying again continues where it stopped');
  const again = make('norange');
  mode = 'dropped';
  await again.download();
  mode = 'norange';
  ok(await again.download() && again.isReady(), 'and starts over if the site cannot continue');

  mode = 'stall';
  const stalled = make('stall', { stallMs: 150 });
  ok(await stalled.download() === false && /stopped responding/.test(stalled.status().error), 'a frozen connection ends with a clear message');
  const cancelled = make('cancel');
  const running = cancelled.download();
  await pause(50);
  await cancelled.cancel();
  ok(await running === false && cancelled.status().error === '' && list(cancelled) === '', 'cancelling leaves no error and no files');

  mode = 'good';
  const wrong = make('wrong', { files: [files[0], { ...files[1], sha256: '0'.repeat(64) }] });
  ok(await wrong.download() === false && !wrong.isReady() && /b\.json is damaged/.test(wrong.status().error), 'every unpacked file is checked too');

  fs.writeFileSync(path.join(store.dir, 'mine.txt'), 'keep');
  await store.remove();
  ok(!store.isReady() && list(store) === 'mine.txt', 'removing the engine deletes only its own files');
  ok(await store.download() && store.isReady(), 'it can be downloaded again after removing');
  site.closeAllConnections();
  site.close();

  ok(VOICE_FILES.length === 14 && VOICE_FILES.every(f => /^[0-9a-f]{64}$/.test(f.sha256) && f.size > 0), 'every real file has a size and a hash');
  ok(/^https:\/\/github\.com\/clowneon1\/streampe\/releases\/download\/voices-1\//.test(VOICE_ZIP.url) && /^[0-9a-f]{64}$/.test(VOICE_ZIP.sha256), 'the zip comes from a fixed release in our own repository');
}

async function engineTests() {
  console.log('The voice process');
  const fake = path.join(tmp, 'fake-worker.js');
  fs.writeFileSync(fake, `
    const fs = require('fs');
    fs.appendFileSync(process.env.LOG, 'start\\n');
    console.log('a stray line from a library');
    require('readline').createInterface({ input: process.stdin }).on('line', l => {
      const r = JSON.parse(l);
      fs.appendFileSync(process.env.LOG, r.text + '\\n');
      if (r.text === 'crash') process.exit(3);
      if (r.text === 'hang') return;
      if (r.text === 'bad') return process.stdout.write(JSON.stringify({ id: r.id, error: 'no sound' }) + '\\n');
      const body = Buffer.from('{"not":"a header"}\\n' + r.text + r.sid + r.lang);
      process.stdout.write(JSON.stringify({ id: r.id, bytes: body.length }) + '\\n');
      process.stdout.write(body.subarray(0, 4));
      setTimeout(() => process.stdout.write(body.subarray(4)), 20);
    }).on('close', () => process.exit(0));
  `);
  const log = path.join(tmp, 'worker.log');
  const make = extra => createVoiceEngine({ command: process.execPath, args: [fake], env: { LOG: log }, timeoutMs: 3000, ...extra });
  const say = (engine, text, sid = 0) => engine.speak({ text, lang: 'hi', sid, speed: 1 });
  const lines = () => fs.readFileSync(log, 'utf8').trim().split('\n');

  const engine = make({ maxWaiting: 3 });
  ok(!engine.running, 'nothing runs until there is something to say');
  const [a, b] = await Promise.all([say(engine, 'एक', 1), say(engine, 'दो', 2)]);
  ok(a.toString().endsWith('एक1hi') && b.toString().endsWith('दो2hi'), 'each request gets its own audio, whole');
  ok(lines().filter(l => l === 'start').length === 1, 'one process serves them all');
  const same = await Promise.all([say(engine, 'same'), say(engine, 'same'), say(engine, 'same')]);
  ok(same[0] === same[2] && lines().filter(l => l === 'same').length === 1, 'several overlays asking for one alert share the audio');
  ok(await fails(say(engine, 'bad')) === 'no sound' && engine.running, 'an error is passed on and the process stays');
  const crash = fails(say(engine, 'crash'));
  const after = say(engine, 'after');
  ok(/stopped unexpectedly/.test(await crash) && (await after).toString().includes('after'), 'after a crash the next alert is still spoken');
  const flood = await Promise.all(Array.from({ length: 6 }, (_, i) => fails(say(engine, `flood${i}`))));
  ok(flood.filter(m => /waiting/.test(m)).length === 2, 'a flood is refused instead of piling up');
  const pending = fails(say(engine, 'hang'));
  await engine.shutdown();
  ok(/turned off/.test(await pending) && !engine.running, 'turning off ends everything waiting');

  const slow = make({ timeoutMs: 300, idleMs: 100 });
  ok(/too long/.test(await fails(say(slow, 'hang'))), 'a voice that never answers is given up on');
  ok((await say(slow, 'ok')).toString().includes('ok'), 'and works again afterwards');
  await pause(300);
  ok(!slow.running, 'the process closes after a quiet time');
  ok(/could not be started/.test(await fails(say(createVoiceEngine({ command: path.join(tmp, 'none.exe') }), 'x'))), 'a missing program gives an error, not a crash');

  const wav = toWav(new Float32Array([0, 1, -1, 2, -2]), 44100);
  ok(wav.length === 54 && wav.toString('latin1', 0, 4) === 'RIFF' && wav.readUInt32LE(24) === 44100
    && wav.readInt16LE(46) === 32767 && wav.readInt16LE(50) === 32767 && wav.readInt16LE(52) === -32767, 'audio is written as a WAV file and never wraps around');
}

function settingsTests() {
  console.log('Saved settings move to the offline voices');
  const move = tts => ConfigSchema.normalizeTTS(tts);
  const is = (tts, provider, voice, language) => tts.provider === provider && tts.voice === voice && tts.language === language;
  ok(is(move({ provider: 'edge', voice: 'en-IN-NeerjaNeural' }), 'offline', 'voice-1', 'hi'), 'an Indian female voice becomes voice 1 in Hindi');
  ok(is(move({ provider: 'edge', voice: 'hi-IN-MadhurNeural' }), 'offline', 'voice-6', 'hi'), 'an Indian male voice becomes voice 6 in Hindi');
  ok(is(move({ provider: 'edge', voice: 'en-US-GuyNeural' }), 'offline', 'voice-6', 'en'), 'an American male voice becomes voice 6 in English');
  ok(is(move({ provider: 'edge', voice: 'en-US-AndrewMultilingualNeural' }), 'offline', 'voice-6', 'en'), 'longer old names are understood');
  ok(is(move({ provider: 'local', voice: 'Microsoft Zira' }), 'local', 'Microsoft Zira', 'hi'), 'the computer\'s own voice is kept');
  ok(is(move({ provider: 'offline', voice: 'voice-9', language: 'en' }), 'offline', 'voice-9', 'en'), 'new settings are kept');
  ok([null, {}, { voice: 5 }, { voice: '__proto__', provider: 'x' }].every(t => is(move(t), 'offline', 'voice-1', 'hi')), 'missing or broken settings use the defaults');
  const again = move({ provider: 'edge', voice: 'en-US-GuyNeural', rate: 1.2, template: 'x', enabled: true });
  ok(JSON.stringify(move(again)) === JSON.stringify(again) && again.rate === 1.2 && again.template === 'x' && again.enabled, 'moving twice changes nothing more');

  const defaults = JSON.stringify(JSON.parse(read('templates/default-profile.json')));
  ok(!/edge|Neural/.test(defaults) && /"provider":"offline"/.test(defaults), 'the default profile uses an offline voice');
  ok(cleanEnglishSpeech('Rahul sent ₹1,500 🔥 & more') === 'Rahul sent 1500 rupees and more', 'English speech says rupees and drops symbols');
}

function sourceTests() {
  console.log('The app and the release');
  const shipped = ['server.js', 'constants.js', 'core-safety.js', 'public/js/overlay.js', 'public/js/config.js', 'public/js/tts-preview.js', 'public/tts-preview.html', 'public/config.html'];
  ok(shipped.every(f => !/speech\.platform\.bing|translate_tts|api\/tts\/(edge|google)|Edge Neural|TrustedClientToken/i.test(read(f))), 'no online speech service is left');
  const html = read('public/tts-preview.html');
  const js = read('public/js/tts-preview.js');
  ok([...js.matchAll(/getElementById\('([^']+)'\)/g)].every(m => html.includes(`id="${m[1]}"`) || js.includes(`id="${m[1]}"`)), 'every element the studio script uses is on the page');
  const actions = js.slice(js.indexOf('const ACTIONS'), js.indexOf('};', js.indexOf('const ACTIONS')));
  ok([...html.matchAll(/data-(?:click|input)="(\w+)"/g)].every(m => new RegExp(`\\b${m[1]}\\b`).test(actions)), 'every studio button has its action');
  ok(/licenses\/supertonic-3\.txt/.test(html) && /computer generated/.test(html), 'the licence and the computer-voice notice are shown before downloading');
  ok(/Use Restrictions/.test(read('public/licenses/supertonic-3.txt')) && ['sherpa-onnx', 'onnxruntime'].every(n => read(`public/licenses/${n}.txt`).length > 500), 'the licences ship with the app');
  ok(['sherpa-onnx.node', 'sherpa-onnx-c-api.dll', 'onnxruntime.dll', 'voice.bin', 'LICENSE-supertonic-3.txt'].every(n => VOICE_FILES.some(f => f.name === n)), 'the zip holds the speech program, the voices and the licence');
  ok(!/sherpa|voice-engine/.test(read('package.json') + read('scripts/package-release.js')), 'the app itself ships without the engine');
  ok(html.indexOf('voiceDownloadCard') < html.indexOf('voiceCardRoster') && /data-click="toggleVoiceDownload"/.test(html) && /data-click="removeVoices"/.test(html), 'the voices tab has the download and remove buttons');
  ok(/'main\.js'/.test(read('scripts/build-bun-sidecar.js')) && /--voice-worker/.test(read('main.js')) && /--voice-worker/.test(read('server.js')), 'server.exe can start as the voice process');
}

function startServer(dataDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(SERVER_DIR, 'server.js')], {
      cwd: SERVER_DIR,
      env: { ...process.env, STREAMPE_TEST_MODE: '1', STREAMPE_DATA_DIR: dataDir, PORT: '' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let out = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`server did not start\n${out}`)); }, 15000);
    const onData = (d) => {
      out += d;
      const m = out.match(/PORT=(\d+)/);
      if (m) { clearTimeout(timer); resolve({ child, port: Number(m[1]) }); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
  });
}

async function routeTests() {
  console.log('The server');
  const dataDir = path.join(tmp, 'server');
  fs.mkdirSync(dataDir);
  const { child, port } = await startServer(dataDir);
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  try {
    await pause(300);
    const status = await call('GET', '/api/voice/status');
    ok(status.json.ready === false && status.json.downloading === false && status.json.totalBytes > 100e6, 'a new install reports that the voices are not downloaded');
    const speak = await call('GET', '/api/tts/speak?text=hello');
    ok(speak.status === 503 && /not downloaded/.test(speak.json.error), 'speaking without voices answers at once, so the alert is not held up');
    ok((await call('GET', '/api/tts/speak?text=%F0%9F%94%A5')).status === 400, 'a message with nothing to say is refused');
    const voices = await call('GET', '/api/tts/voices');
    ok(voices.json.voices.length === 10, 'ten voices are listed');
    const preview = await call('GET', `/api/tts/preview-text?text=${encodeURIComponent('Rahul ne 500 rupees bheje')}`);
    ok(preview.json.text === 'राहुल ने पाँच सौ रुपये भेजे'.normalize('NFD'), 'the preview shows Hindi script');
    ok((await call('GET', '/api/tts/preview-text?lang=en&text=Rahul')).json.text === 'Rahul', 'English is left in English letters');
    const saved = await call('POST', '/api/voice/corrections', { corrections: { Zeeshan: 'ज़ीशान', bad: 3 } });
    ok(saved.status === 200 && Object.keys(saved.json.corrections).join() === 'zeeshan', 'corrections are cleaned and saved');
    ok((await call('GET', '/api/tts/preview-text?text=Zeeshan')).json.text === 'ज़ीशान'.normalize('NFD'), 'a saved correction is used straight away');
    ok(JSON.parse(fs.readFileSync(path.join(dataDir, 'config', 'name-corrections.json'), 'utf8')).zeeshan, 'and is on disk for the next start');
    ok((await call('DELETE', '/api/voice')).json.ready === false, 'deleting voices that are not there is harmless');
    ok((await call('GET', '/api/tts/edge?text=hi')).status === 404, 'the old online route is gone');
  } finally {
    child.kill();
  }
}

(async () => {
  await storeTests();
  await engineTests();
  settingsTests();
  sourceTests();
  await routeTests();
})().catch((err) => { failed++; console.error('  ❌ test crashed:', err); }).finally(async () => {
  await pause(200);
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (_) { }
  console.log(`\nOffline voice tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
