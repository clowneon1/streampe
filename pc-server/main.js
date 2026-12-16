// Start of the packaged server.exe. The same file runs the voice process, so
// nothing extra has to be installed or started by hand.

if (process.argv.includes('--voice-worker')) {
  require('./voice-worker').runVoiceWorker();
} else {
  require('./server');
}
