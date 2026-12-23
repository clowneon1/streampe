// The process that holds the voice model and makes the sound. It is started by
// voice-engine.js and is separate from the server so that speaking never holds
// up alerts, and so that closing it gives the memory back.
//
// In:  one JSON line per request  { id, text, lang, sid, speed }
// Out: one JSON line per reply    { id, bytes } followed by that many bytes of
//      WAV audio, or { id, error }

const path = require('path');
const readline = require('readline');

// Generation quality. Five steps is what the voices were approved with.
const STEPS = 5;
const THREADS = 2;

function toWav(samples, sampleRate) {
  const wav = Buffer.alloc(44 + samples.length * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples.length * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    wav.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return wav;
}

function loadVoice(dir) {
  const addon = { exports: {} };
  process.dlopen(addon, path.join(dir, 'sherpa-onnx.node'));
  const at = name => path.join(dir, name);
  const handle = addon.exports.createOfflineTts({
    model: {
      supertonic: {
        durationPredictor: at('duration_predictor.int8.onnx'),
        textEncoder: at('text_encoder.int8.onnx'),
        vectorEstimator: at('vector_estimator.int8.onnx'),
        vocoder: at('vocoder.int8.onnx'),
        ttsJson: at('tts.json'),
        unicodeIndexer: at('unicode_indexer.bin'),
        voiceStyle: at('voice.bin')
      },
      numThreads: THREADS,
      provider: 'cpu',
      debug: 0
    },
    maxNumSentences: 1
  });
  if (!handle) throw new Error('The voice files could not be opened');
  return ({ text, lang, sid, speed }) => {
    const audio = addon.exports.offlineTtsGenerateWithConfig(handle, {
      text,
      enableExternalBuffer: false,
      generationConfig: { sid, speed, numSteps: STEPS, extra: { lang } }
    });
    if (!audio || !audio.samples || !audio.samples.length) throw new Error('The voice made no sound');
    return toWav(audio.samples, audio.sampleRate);
  };
}

function runVoiceWorker() {
  let speak = null;
  const reply = (head, body) => {
    process.stdout.write(`${JSON.stringify(head)}\n`);
    if (body) process.stdout.write(body);
  };
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    let id = null;
    try {
      const request = JSON.parse(line);
      id = request.id;
      if (!speak) speak = loadVoice(process.env.STREAMPE_VOICE_DIR);
      const wav = speak(request);
      reply({ id, bytes: wav.length }, wav);
    } catch (err) {
      reply({ id, error: err.message });
    }
  }).on('close', () => process.exit(0)); // StreamPe closed.
}

module.exports = { runVoiceWorker, toWav };

if (require.main === module) runVoiceWorker();
