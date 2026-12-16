// The voice engine: one zip with the speech program and all ten voices. This
// downloads it once, checks it, unpacks it, and can delete it again. After
// that StreamPe never needs the internet to speak.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const zlib = require('zlib');

// The zip is a release file in StreamPe's own repository. To change anything
// in it, publish it under a new release name and update the values here.
const VOICE_ZIP = {
  url: 'https://github.com/clowneon1/streampe/releases/download/voices-1/streampe-voice-engine-1.zip',
  size: 133180176,
  sha256: 'd9b331274f640149f318c6034696655b01a33b7d5d68f69384d1e52d8fb09c3a'
};
const VOICE_FILES = [
  { name: 'duration_predictor.int8.onnx', size: 3700147, sha256: 'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db' },
  { name: 'text_encoder.int8.onnx', size: 36416150, sha256: 'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff' },
  { name: 'vector_estimator.int8.onnx', size: 78400833, sha256: '20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd' },
  { name: 'vocoder.int8.onnx', size: 25991073, sha256: 'e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152' },
  { name: 'tts.json', size: 8253, sha256: '42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09' },
  { name: 'unicode_indexer.bin', size: 262144, sha256: '8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30' },
  { name: 'voice.bin', size: 517168, sha256: '67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8' },
  { name: 'sherpa-onnx.node', size: 760320, sha256: '8501a425761496a0938d9cb53ee4f012dc69b1dfc4ea26c8fabac1dbf5d785fd' },
  { name: 'sherpa-onnx-c-api.dll', size: 5864960, sha256: 'a04ecaa783110bb823e712e0b15f9c38382d793e40410ba9350929b6716c07ec' },
  { name: 'onnxruntime.dll', size: 17799168, sha256: '7f66f939a881baf4f46a2216496798edf4a1429878b646d12674aa62f27d8a25' },
  { name: 'onnxruntime_providers_shared.dll', size: 104960, sha256: '551d0e1fe4c227d8542314ba718d52f4379e0c7bfe729a37c59833a884e27b4d' },
  { name: 'LICENSE-supertonic-3.txt', size: 15007, sha256: '0d944a9110fed9a9602d60e0423a272903e7bd21ab060490774efc77c2275e9f' },
  { name: 'LICENSE-sherpa-onnx.txt', size: 11358, sha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30' },
  { name: 'LICENSE-onnxruntime.txt', size: 1073, sha256: '2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c' }
];
const STALL_MS = 30000;

// Finds where each file sits inside the zip. Only plain zips made by us are
// expected, so anything unusual is an error.
async function readZipIndex(zip, zipSize) {
  const tail = Buffer.alloc(Math.min(zipSize, 65557));
  await zip.read(tail, 0, tail.length, zipSize - tail.length);
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0) throw new Error('the zip is damaged');
  const index = Buffer.alloc(tail.readUInt32LE(end + 12));
  await zip.read(index, 0, index.length, tail.readUInt32LE(end + 16));
  const entries = new Map();
  for (let at = 0; at + 46 <= index.length && index.readUInt32LE(at) === 0x02014b50;) {
    const nameLength = index.readUInt16LE(at + 28);
    const head = Buffer.alloc(30);
    const offset = index.readUInt32LE(at + 42);
    await zip.read(head, 0, 30, offset);
    entries.set(index.toString('utf8', at + 46, at + 46 + nameLength), {
      method: index.readUInt16LE(at + 10),
      packedSize: index.readUInt32LE(at + 20),
      start: offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28)
    });
    at += 46 + nameLength + index.readUInt16LE(at + 30) + index.readUInt16LE(at + 32);
  }
  return entries;
}

function createVoiceStore({ dir, zip = VOICE_ZIP, files = VOICE_FILES, stallMs = STALL_MS }) {
  const zipPath = path.join(dir, 'download.part');
  let job = null;
  let stage = '';
  let doneBytes = 0;
  let lastError = '';

  // A file only gets its final name after its hash matched, so name and size
  // are enough to know it is good.
  function hasFile(file) {
    try { return fs.statSync(path.join(dir, file.name)).size === file.size; } catch (_) { return false; }
  }

  const isReady = () => files.every(hasFile);

  // "stage" is downloading, unpacking or empty.
  const status = () => ({ ready: !job && isReady(), downloading: !!job, stage, doneBytes, totalBytes: zip.size, error: lastError });

  // Downloads into download.part. A broken connection leaves the part there
  // and the next try continues from it.
  async function fetchZip(signal) {
    const hash = crypto.createHash('sha256');
    doneBytes = 0;
    try {
      for await (const chunk of fs.createReadStream(zipPath)) {
        hash.update(chunk);
        doneBytes += chunk.length;
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    if (doneBytes < zip.size) {
      const stall = new AbortController();
      let timer = setTimeout(() => stall.abort(), stallMs);
      let out = null;
      try {
        const res = await fetch(zip.url, {
          headers: doneBytes ? { Range: `bytes=${doneBytes}-` } : {},
          signal: AbortSignal.any([signal, stall.signal])
        });
        if (!res.ok || !res.body) throw new Error(`the server answered ${res.status}`);
        if (doneBytes && res.status !== 206) {
          // The server sent the whole file again.
          await fs.promises.rm(zipPath, { force: true });
          doneBytes = 0;
        }
        const started = doneBytes > 0;
        const whole = started ? hash : crypto.createHash('sha256');
        out = await fs.promises.open(zipPath, started ? 'a' : 'w');
        for await (const chunk of res.body) {
          clearTimeout(timer);
          timer = setTimeout(() => stall.abort(), stallMs);
          if (doneBytes + chunk.length > zip.size) { doneBytes = Infinity; break; }
          whole.update(chunk);
          await out.write(chunk);
          doneBytes += chunk.length;
        }
        if (doneBytes < zip.size) throw new Error('the connection was lost');
        if (doneBytes === zip.size && whole.digest('hex') === zip.sha256) return;
      } catch (err) {
        throw stall.signal.aborted ? new Error('the connection stopped responding') : err;
      } finally {
        clearTimeout(timer);
        if (out) await out.close().catch(() => {});
      }
    } else if (doneBytes === zip.size && hash.digest('hex') === zip.sha256) {
      return;
    }
    doneBytes = 0;
    await fs.promises.rm(zipPath, { force: true });
    throw new Error('the file is damaged');
  }

  async function unpack(signal) {
    const handle = await fs.promises.open(zipPath, 'r');
    try {
      const entries = await readZipIndex(handle, zip.size);
      for (const file of files) {
        const entry = entries.get(file.name);
        if (!entry || (entry.method !== 8 && entry.method !== 0)) throw new Error(`${file.name} is missing from the zip`);
        const part = path.join(dir, `${file.name}.part`);
        const hash = crypto.createHash('sha256');
        const source = fs.createReadStream(zipPath, { start: entry.start, end: entry.start + entry.packedSize - 1 });
        const check = async function* (chunks) {
          for await (const chunk of chunks) { hash.update(chunk); yield chunk; }
        };
        try {
          await pipeline([source, ...(entry.method === 8 ? [zlib.createInflateRaw()] : []), check, fs.createWriteStream(part)], { signal });
          if (hash.digest('hex') !== file.sha256) throw new Error(`${file.name} is damaged`);
          await fs.promises.rename(part, path.join(dir, file.name));
        } finally {
          await fs.promises.rm(part, { force: true }).catch(() => {});
        }
      }
    } finally {
      await handle.close();
    }
    await fs.promises.rm(zipPath, { force: true });
  }

  // Starts the download, or joins the one already running.
  function download() {
    if (job) return job.promise;
    const abort = new AbortController();
    lastError = '';
    doneBytes = 0;
    const promise = (async () => {
      if (isReady()) return;
      await fs.promises.mkdir(dir, { recursive: true });
      stage = 'downloading';
      await fetchZip(abort.signal);
      stage = 'unpacking';
      await unpack(abort.signal);
    })().then(() => true, async (err) => {
      if (abort.signal.aborted) await fs.promises.rm(zipPath, { force: true }).catch(() => {});
      else lastError = `The voice engine could not be downloaded: ${err.message}.`;
      return false;
    }).finally(() => { job = null; stage = ''; });
    job = { abort, promise };
    return promise;
  }

  async function cancel() {
    if (!job) return;
    const running = job;
    running.abort.abort();
    await running.promise;
  }

  // Deletes only the files this module put there.
  async function remove() {
    await cancel();
    for (const name of [...files.map(f => f.name), path.basename(zipPath)]) {
      await fs.promises.rm(path.join(dir, name), { force: true, maxRetries: 5, retryDelay: 100 });
    }
    doneBytes = 0;
    lastError = '';
  }

  return { dir, status, isReady, download, cancel, remove };
}

module.exports = { createVoiceStore, VOICE_ZIP, VOICE_FILES };
