// State management
const state = {
  selectedVoiceName: 'Voice 1',
  speed: 1.05,
  language: 'hi',
  engine: 'offline',
  isPlaying: false,
  activeFilter: 'all',
  searchQuery: '',
  sampleIdx: 0,
  cachedLastEvent: null,
  lastGeneratedUrl: null
};

const OFFLINE_VOICES = ConfigSchema.OFFLINE_VOICES.map(v => ({
  ...v,
  icon: 'mic',
  persona: v.gender === 'Female' ? 'Higher voice, Hindi and English' : 'Lower voice, Hindi and English',
  tags: v.gender.toLowerCase()
}));
const STATUS_POLL_MS = 700;
let voiceStatus = null;
let statusTimer = null;
let spokenRequest = 0;
let spokenTimer = null;
let systemVoicesList = [];
let currentAudio = null;
let playbackIntervalId = null;

const SAMPLE_EVENTS = [
  { sender: 'Rahul Sharma', amount: '₹500', amountValue: 500, sourceApp: 'Google Pay', appName: 'Google Pay', message: 'Bhai maza aa gaya, super stream!' },
  { sender: 'Priya Singh', amount: '₹1000', amountValue: 1000, sourceApp: 'PhonePe', appName: 'PhonePe', message: 'Awesome stream! Keep it up 🔥' },
  { sender: 'Amit Patel', amount: '₹2500', amountValue: 2500, sourceApp: 'Amazon Pay', appName: 'Amazon Pay', message: 'Big shoutout to the best streamer!' },
  { sender: 'Vikramaditya', amount: '₹5000', amountValue: 5000, sourceApp: 'Paytm', appName: 'Paytm', message: 'ULTRA DONATION! 👑' },
  { sender: 'Sneha Rao', amount: '₹200', amountValue: 200, sourceApp: 'PhonePe', appName: 'PhonePe', message: 'Keep playing bhai!' }
];

// Global App Constants
const MAX_TTS_CHARS = 200;

// DOM Elements
const voiceSearchInput = document.getElementById('voiceSearchInput');
const btnClearSearch = document.getElementById('btnClearSearch');
const voiceCardRoster = document.getElementById('voiceCardRoster');
const voiceCountBadge = document.getElementById('voiceCountBadge');
const filterPillsContainer = document.getElementById('filterPillsContainer');
const localSettingsBanner = document.getElementById('localSettingsBanner');
const ttsText = document.getElementById('tts-text');
const charCounter = document.getElementById('char-counter');
const resolvedSpeechDisplay = document.getElementById('resolved-speech-display');
const currentVoiceNameLabel = document.getElementById('currentVoiceNameLabel');
const tuningSummary = document.getElementById('tuningSummary');
const speedSlider = document.getElementById('speedSlider');
const btnMainPlay = document.getElementById('btn-main-play');
const lblMainPlay = document.getElementById('lbl-main-play');
const iconPlayBtn = document.getElementById('icon-play-btn');
const btnReplayCached = document.getElementById('btn-replay-cached');
const audioProgressBar = document.getElementById('audioProgressBar');
const audioCurrentTime = document.getElementById('audioCurrentTime');
const audioTotalTime = document.getElementById('audioTotalTime');
const waveBars = document.querySelectorAll('.wave-bar');
const offlineVoiceHidden = document.getElementById('offline-voice');
const localVoiceHidden = document.getElementById('local-voice');
const engineOfflineBtn = document.getElementById('engineOfflineBtn');
const engineLocalBtn = document.getElementById('engineLocalBtn');

const megabytes = bytes => Math.round(bytes / 1e6);

// Until the voice engine is here, the StreamPe voices tab shows its download
// button instead of the voices.
function renderVoiceStatus(problem) {
  const s = voiceStatus || {};
  const show = (id, visible, display = 'flex') => { document.getElementById(id).style.display = visible ? display : 'none'; };
  const missing = state.engine === 'offline' && !!voiceStatus && !s.ready;
  const dot = document.getElementById('voiceHealthDot');
  dot.className = `tts-health-dot ${s.ready ? 'online' : (s.downloading ? 'checking' : 'offline')}`;
  dot.title = s.ready ? 'Voice engine installed' : (s.downloading ? 'Downloading voice engine' : 'Voice engine not downloaded');

  show('voiceDownloadCard', missing);
  show('voiceInstalledRow', state.engine === 'offline' && s.ready);
  show('voiceSearchRow', !missing);
  show('filterPillsContainer', !missing);
  show('voiceCardRoster', !missing);
  show('voiceCountBadge', !missing, 'inline-block');
  document.getElementById('voiceInstalledText').textContent = problem || 'Voice engine installed. Works without internet.';
  if (!missing) return;

  const unpacking = s.stage === 'unpacking';
  document.getElementById('voiceDownloadTitle').textContent = unpacking ? 'Unpacking voice engine' : (s.downloading ? 'Downloading voice engine' : 'Voice engine not downloaded');
  show('voiceDownloadTrack', s.downloading, 'block');
  document.getElementById('voiceDownloadBar').style.width = `${s.totalBytes ? (s.doneBytes / s.totalBytes) * 100 : 0}%`;
  document.getElementById('btn-voice-download').textContent = s.downloading ? 'Cancel' : (s.error ? 'Try again' : 'Download voice engine');
  const text = document.getElementById('voiceDownloadText');
  if (problem) text.textContent = problem;
  else if (unpacking) text.textContent = 'Almost done';
  else if (s.downloading) text.textContent = `${megabytes(s.doneBytes)} of ${megabytes(s.totalBytes)} MB`;
  else if (s.error) text.textContent = s.error;
  else text.textContent = `Ten Hindi and English voices in one ${megabytes(s.totalBytes)} MB download. After that they work without internet. Until then alerts use this computer's own voice.`;
}

async function refreshVoiceStatus() {
  clearTimeout(statusTimer);
  try {
    const res = await fetch('/api/voice/status');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    voiceStatus = await res.json();
    renderVoiceStatus();
    if (voiceStatus.downloading) statusTimer = setTimeout(refreshVoiceStatus, STATUS_POLL_MS);
  } catch (e) {
    console.warn('Could not read the voice status:', e.message);
    statusTimer = setTimeout(refreshVoiceStatus, 3000);
  }
}

async function toggleVoiceDownload() {
  const cancel = voiceStatus && voiceStatus.downloading;
  try {
    await fetch(cancel ? '/api/voice' : '/api/voice/download', { method: cancel ? 'DELETE' : 'POST' });
  } catch (e) {
    console.warn('Voice download request failed:', e.message);
  }
  refreshVoiceStatus();
}

async function removeVoices() {
  if (!window.confirm('Remove the voice engine? Alerts will use this computer\'s own voice until you download it again.')) return;
  stopAll();
  try {
    const res = await fetch('/api/voice', { method: 'DELETE' });
    const body = await res.json();
    await refreshVoiceStatus();
    if (!res.ok) renderVoiceStatus(body.error);
  } catch (e) {
    refreshVoiceStatus();
  }
}

function selectLanguage(language) {
  state.language = ConfigSchema.cleanSpeechLanguage(language);
  document.querySelectorAll('[data-click="selectLanguage"]').forEach(b => {
    b.classList.toggle('active', b.dataset.arg === state.language);
    b.setAttribute('aria-pressed', String(b.dataset.arg === state.language));
  });
  renderLiveSpeech();
}

// Shows the exact words the voice will say, in Hindi script for Hindi.
function showSpokenText(text) {
  clearTimeout(spokenTimer);
  const request = ++spokenRequest;
  if (state.engine !== 'offline' || !text) {
    resolvedSpeechDisplay.textContent = text || '(Empty speech template)';
    return;
  }
  spokenTimer = setTimeout(async () => {
    let shown = text;
    let guessed = [];
    try {
      const res = await fetch(`/api/tts/preview-text?${new URLSearchParams({ text, lang: state.language })}`);
      if (res.ok) ({ text: shown, guessed } = await res.json());
    } catch (_) { /* the typed text is still a fair preview */ }
    if (request !== spokenRequest) return;
    resolvedSpeechDisplay.textContent = shown || '(Nothing to say)';
    document.getElementById('guessedWords').textContent = guessed.length
      ? `Spelling guessed: ${[...new Set(guessed.map(g => g.word))].join(', ')}. Correct it below if it sounds wrong.`
      : '';
  }, 200);
}

// One correction per line: "Saurabh = सौरभ"
function readCorrections(text) {
  const out = {};
  for (const line of text.split('\n')) {
    const at = line.indexOf('=');
    if (at > 0 && line.slice(at + 1).trim()) out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return out;
}

function showCorrections(corrections) {
  document.getElementById('nameCorrections').value = Object.entries(corrections || {}).map(([from, to]) => `${from} = ${to}`).join('\n');
}

async function loadCorrections() {
  try {
    const res = await fetch('/api/voice/corrections');
    if (res.ok) showCorrections((await res.json()).corrections);
  } catch (e) {
    console.warn('Could not load name corrections:', e.message);
  }
}

async function saveCorrections() {
  const note = document.getElementById('correctionsNote');
  try {
    const res = await fetch('/api/voice/corrections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ corrections: readCorrections(document.getElementById('nameCorrections').value) })
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error);
    showCorrections(body.corrections);
    note.textContent = 'Saved for all alerts';
    renderLiveSpeech();
  } catch (e) {
    note.textContent = e.message || 'The corrections could not be saved';
  }
}

async function openWindowsSpeechSettings() {
  try {
    const res = await fetch('/api/system/open-speech-settings', { method: 'POST' });
    const data = await res.json();
    if (!data || !data.success) {
      window.open('ms-settings:speech', '_blank');
    }
  } catch (e) {
    window.open('ms-settings:speech', '_blank');
  }
}

function getAvailableVoices() {
  return state.engine === 'offline' ? OFFLINE_VOICES : systemVoicesList;
}

function getCurrentSelectedVoiceId() {
  return state.engine === 'offline' ? offlineVoiceHidden.value : localVoiceHidden.value;
}

function getNextSampleEvent() {
  if (state.cachedLastEvent && state.sampleIdx === 0) {
    state.sampleIdx++;
    return state.cachedLastEvent;
  }
  const ev = SAMPLE_EVENTS[state.sampleIdx % SAMPLE_EVENTS.length];
  state.sampleIdx++;
  return ev;
}

function renderVoiceRoster() {
  const voices = getAvailableVoices();
  const currentId = getCurrentSelectedVoiceId();
  const query = state.searchQuery.trim().toLowerCase();
  const filter = state.activeFilter;

  const filtered = voices.filter(v => {
    const name = (v.name || '').toLowerCase();
    const accent = (v.accent || v.friendlyLocale || '').toLowerCase();
    const persona = (v.persona || '').toLowerCase();
    const tagList = (v.tags || '').toLowerCase().split(/\s+/);
    const id = (v.id || '').toLowerCase();
    const gender = (v.gender || '').toLowerCase();
    const locale = (v.locale || '').toLowerCase();

    const matchesQuery = !query || name.includes(query) || accent.includes(query) || persona.includes(query) || id.includes(query) || locale.includes(query);
    
    let matchesCategory = true;
    if (filter === 'all') {
      matchesCategory = true;
    } else if (filter === 'male') {
      matchesCategory = (gender === 'male') || (tagList.includes('male') && !tagList.includes('female'));
    } else if (filter === 'female') {
      matchesCategory = (gender === 'female') || tagList.includes('female');
    } else if (filter === 'indian') {
      matchesCategory = tagList.includes('indian') || tagList.includes('regional') || tagList.includes('hinglish') || tagList.includes('hindi') || (v.group && v.group.toLowerCase().includes('indian')) || (locale.endsWith('-in') || locale.startsWith('hi') || locale.startsWith('mr') || locale.startsWith('ta') || locale.startsWith('te') || locale.startsWith('bn') || locale.startsWith('gu') || locale.startsWith('kn') || locale.startsWith('ml') || locale.startsWith('pa') || locale.startsWith('ur'));
    } else if (filter === 'english') {
      matchesCategory = tagList.includes('us') || tagList.includes('uk') || tagList.includes('english') || locale.startsWith('en');
    } else {
      matchesCategory = tagList.includes(filter) || (v.group && v.group.toLowerCase().includes(filter));
    }

    return matchesQuery && matchesCategory;
  });

  voiceCountBadge.textContent = `${filtered.length} Voice${filtered.length === 1 ? '' : 's'}`;

  if (filtered.length === 0) {
    voiceCardRoster.innerHTML = `
      <div style="padding: 24px 10px; text-align: center; color: var(--text-dim); font-size: 11.5px;">
        No voices found matching "${TemplateEngine.escapeHtml(state.searchQuery)}"
      </div>
    `;
    return;
  }

  let html = '';
  filtered.forEach(v => {
    const isSelected = v.id === currentId || v.name === currentId || v.shortName === currentId;
    const iconName = v.icon || (v.gender === 'Male' ? 'mic' : 'user');
    const genderBadge = v.gender ? `<span class="tag-gender">${TemplateEngine.escapeHtml(v.gender)}</span>` : '';
    const displayAccent = v.accent || v.friendlyLocale || v.locale || '';
    const accentBadge = displayAccent ? `<span class="tag-accent" title="${TemplateEngine.escapeHtml(displayAccent)}">${TemplateEngine.escapeHtml(displayAccent)}</span>` : '';

    html += `
      <div class="voice-card ${isSelected ? 'active' : ''}" data-id="${TemplateEngine.escapeHtml(v.id)}" data-click="selectVoice" data-arg="${TemplateEngine.escapeHtml(v.id)}">
        <div class="voice-card-left">
          <div class="voice-avatar">
            <i data-lucide="${TemplateEngine.escapeHtml(iconName)}" style="width: 15px; height: 15px;"></i>
          </div>
          <div class="voice-meta">
            <div class="voice-name-row">
              <span class="voice-name" title="${TemplateEngine.escapeHtml(v.name)}">${TemplateEngine.escapeHtml(v.shortName || v.name)}</span>
              ${accentBadge}
              ${genderBadge}
            </div>
            <div class="voice-desc" title="${TemplateEngine.escapeHtml(v.persona || v.name)}">${TemplateEngine.escapeHtml(v.persona || v.name)}</div>
          </div>
        </div>
        <div class="voice-card-right">
          <button class="btn-sample" type="button" data-click="sampleVoice" data-arg="${TemplateEngine.escapeHtml(v.id)}" title="Preview Voice Sample">
            <i data-lucide="play" style="width: 11px; height: 11px; fill: currentColor;"></i>
            <span>Sample</span>
          </button>
          <div class="voice-check-dot">
            <i data-lucide="check" style="width: 11px; height: 11px;"></i>
          </div>
        </div>
      </div>
    `;
  });

  voiceCardRoster.innerHTML = html;
  lucide.createIcons();
}

function selectVoice(voiceId) {
  if (state.engine === 'offline') {
    offlineVoiceHidden.value = voiceId;
  } else {
    localVoiceHidden.value = voiceId;
  }
  const voices = getAvailableVoices();
  const match = voices.find(v => v.id === voiceId || v.name === voiceId || v.shortName === voiceId);
  if (match) {
    state.selectedVoiceName = match.shortName || match.name;
    state.selectedVoiceAccent = match.accent || match.friendlyLocale || '';
  } else {
    state.selectedVoiceName = voiceId;
    state.selectedVoiceAccent = '';
  }

  currentVoiceNameLabel.textContent = `${state.selectedVoiceName} speed`;
  currentVoiceNameLabel.title = state.selectedVoiceName;

  const activeVoiceName = document.getElementById('activeVoiceName');
  const activeVoiceTag = document.getElementById('activeVoiceTag');
  if (activeVoiceName) activeVoiceName.textContent = state.selectedVoiceName;
  if (activeVoiceTag) {
    const tag = state.selectedVoiceAccent || (state.engine === 'offline' ? 'Offline voice' : "This computer's voice");
    activeVoiceTag.textContent = tag ? `• ${tag}` : '';
  }

  renderVoiceRoster();
  renderLiveSpeech();
}

function sampleVoice(voiceId) {
  selectVoice(voiceId);
  playSelectedTTS();
}

function updateTuningSummary() {
  tuningSummary.textContent = `${state.speed.toFixed(2)}x`;
}

function onSpeedSliderChange(val) {
  state.speed = parseFloat(val) || 1.0;
  const input = document.getElementById('speedInput');
  if (input) input.value = state.speed.toFixed(2);
  updateTuningSummary();
  renderLiveSpeech();
}

function onSpeedInputChange(val) {
  let num = parseFloat(val);
  if (isNaN(num)) return;
  if (num < 0.5) num = 0.5;
  if (num > 2.0) num = 2.0;
  state.speed = num;
  if (speedSlider) speedSlider.value = num;
  updateTuningSummary();
  renderLiveSpeech();
}

function renderLiveSpeech(sampleEv) {
  const template = ttsText.value;
  const ctx = sampleEv || (state.cachedLastEvent || SAMPLE_EVENTS[0]);
  let rendered = template;
  if (typeof TemplateEngine !== 'undefined' && TemplateEngine.render) {
    try {
      rendered = TemplateEngine.render(template, ctx);
    } catch (e) {
      rendered = template;
    }
  }
  rendered = (rendered || '').trim().slice(0, MAX_TTS_CHARS);
  showSpokenText(rendered);

  charCounter.textContent = `${rendered.length} / ${MAX_TTS_CHARS} chars`;
  charCounter.style.color = rendered.length >= (MAX_TTS_CHARS - 10) ? 'var(--danger)' : 'var(--accent-light)';

  // Duration estimation
  const wordCount = rendered ? rendered.trim().split(/\s+/).length : 0;
  const baseSeconds = Math.max(1.8, (wordCount / (2.6 * state.speed))).toFixed(1);
  audioTotalTime.textContent = `0:0${Math.round(baseSeconds)}`;
  return { rendered, ctx };
}

function setPreset(t) {
  ttsText.value = t;
  renderLiveSpeech();
}

function insertVariable(v) {
  const start = ttsText.selectionStart || 0;
  const end = ttsText.selectionEnd || 0;
  const text = ttsText.value;
  ttsText.value = text.substring(0, start) + v + text.substring(end);
  ttsText.focus();
  ttsText.selectionStart = ttsText.selectionEnd = start + v.length;
  renderLiveSpeech();
}

function updateFilterPillsUI() {
  if (state.engine === 'offline') {
    filterPillsContainer.innerHTML = `
      <button class="filter-pill ${state.activeFilter === 'all' ? 'active' : ''}" data-filter="all">All Voices</button>
      <button class="filter-pill ${state.activeFilter === 'female' ? 'active' : ''}" data-filter="female">Female</button>
      <button class="filter-pill ${state.activeFilter === 'male' ? 'active' : ''}" data-filter="male">Male</button>
    `;
  } else {
    filterPillsContainer.innerHTML = `
      <button class="filter-pill ${state.activeFilter === 'all' ? 'active' : ''}" data-filter="all">All Voices</button>
      <button class="filter-pill ${state.activeFilter === 'indian' ? 'active' : ''}" data-filter="indian">Indian / Hindi</button>
      <button class="filter-pill ${state.activeFilter === 'english' ? 'active' : ''}" data-filter="english">English</button>
      <button class="filter-pill ${state.activeFilter === 'female' ? 'active' : ''}" data-filter="female">Female</button>
      <button class="filter-pill ${state.activeFilter === 'male' ? 'active' : ''}" data-filter="male">Male</button>
    `;
  }
  attachFilterPillHandlers();
}

function attachFilterPillHandlers() {
  filterPillsContainer.querySelectorAll('.filter-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      filterPillsContainer.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      state.activeFilter = pill.getAttribute('data-filter');
      renderVoiceRoster();
    });
  });
}

function selectEngine(engine) {
  state.engine = engine;
  state.activeFilter = 'all';
  if (engine === 'offline') {
    engineOfflineBtn.classList.add('active');
    engineLocalBtn.classList.remove('active');
    if (localSettingsBanner) localSettingsBanner.style.display = 'none';
  } else {
    engineLocalBtn.classList.add('active');
    engineOfflineBtn.classList.remove('active');
    if (localSettingsBanner) localSettingsBanner.style.display = 'flex';
  }
  document.getElementById('languageRow').style.display = engine === 'offline' ? 'flex' : 'none';
  document.getElementById('correctionsBox').style.display = engine === 'offline' ? 'block' : 'none';
  document.getElementById('guessedWords').textContent = '';
  renderVoiceStatus();
  updateFilterPillsUI();
  selectVoice(getCurrentSelectedVoiceId());
}

// Search input handlers
voiceSearchInput.addEventListener('input', (e) => {
  state.searchQuery = e.target.value;
  btnClearSearch.style.display = state.searchQuery ? 'flex' : 'none';
  renderVoiceRoster();
});

function clearVoiceSearch() {
  voiceSearchInput.value = '';
  state.searchQuery = '';
  btnClearSearch.style.display = 'none';
  renderVoiceRoster();
  voiceSearchInput.focus();
}

attachFilterPillHandlers();

// Audio Playback State Controller
function setPlayingState(isPlaying, source = 'main') {
  state.isPlaying = isPlaying;

  const iconReplay = document.getElementById('icon-replay-btn');
  const iconMain = document.getElementById('icon-play-btn');

  if (isPlaying) {
    waveBars.forEach(b => b.classList.add('playing'));

    if (source === 'main') {
      btnMainPlay.classList.add('is-playing');
      lblMainPlay.textContent = 'Playing Audio...';
      if (iconMain) iconMain.setAttribute('data-lucide', 'square');

      btnReplayCached.classList.remove('is-playing');
      if (iconReplay) iconReplay.setAttribute('data-lucide', 'play');
    } else if (source === 'inline') {
      btnReplayCached.classList.add('is-playing');
      if (iconReplay) iconReplay.setAttribute('data-lucide', 'pause');

      btnMainPlay.classList.remove('is-playing');
      lblMainPlay.textContent = 'Play Speech Preview';
      if (iconMain) iconMain.setAttribute('data-lucide', 'play');
    }
  } else {
    btnMainPlay.classList.remove('is-playing');
    lblMainPlay.textContent = 'Play Speech Preview';
    if (iconMain) iconMain.setAttribute('data-lucide', 'play');

    btnReplayCached.classList.remove('is-playing');
    if (iconReplay) iconReplay.setAttribute('data-lucide', 'play');

    waveBars.forEach(b => b.classList.remove('playing'));
    audioProgressBar.style.width = '0%';
    audioCurrentTime.textContent = '0:00';
  }
  lucide.createIcons();
}

function stopAll() {
  if (currentAudio) {
    try { currentAudio.pause(); currentAudio.currentTime = 0; } catch(_) {}
    currentAudio = null;
  }
  if (playbackIntervalId) {
    clearInterval(playbackIntervalId);
    playbackIntervalId = null;
  }
  if (window.speechSynthesis) {
    try { window.speechSynthesis.cancel(); } catch(_) {}
  }
  setPlayingState(false);
}

// Primary action: generates & tests TTS
function playSelectedTTS() {
  if (state.isPlaying) {
    stopAll();
    return;
  }
  const sampleEv = getNextSampleEvent();
  const { rendered } = renderLiveSpeech(sampleEv);
  if (!rendered) return;

  if (state.engine === 'offline') {
    playOfflineTTS(rendered, 'main');
  } else {
    playLocalTTS(rendered, 'main');
  }
}

// Play/replay currently generated audio directly without generating new API calls
function replayCachedTTS() {
  if (state.isPlaying) {
    stopAll();
    return;
  }
  if (state.lastGeneratedUrl && state.engine === 'offline') {
    playFromAudioUrl(state.lastGeneratedUrl, 'inline');
  } else {
    const sampleEv = state.cachedLastEvent || SAMPLE_EVENTS[0];
    const { rendered } = renderLiveSpeech(sampleEv);
    if (!rendered) return;
    if (state.engine === 'offline') {
      playOfflineTTS(rendered, 'inline');
    } else {
      playLocalTTS(rendered, 'inline');
    }
  }
}

function playOfflineTTS(text, source = 'main') {
  stopAll();
  if (voiceStatus && !voiceStatus.ready) {
    renderVoiceStatus(voiceStatus.downloading ? '' : 'Download the voice engine first to hear the voices.');
    return;
  }
  // The number keeps the browser from replaying an older recording.
  const url = `/api/tts/speak?${new URLSearchParams({ text, voice: offlineVoiceHidden.value, lang: state.language, rate: state.speed, t: Date.now() })}`;
  state.lastGeneratedUrl = url;
  playFromAudioUrl(url, source);
}

function playFromAudioUrl(url, source = 'main') {
  stopAll();
  const audio = new Audio(url);
  currentAudio = audio;

  audio.onloadedmetadata = () => {
    setPlayingState(true, source);
    const totalSec = audio.duration || 3.0;
    audioTotalTime.textContent = `0:0${Math.round(totalSec)}`;

    playbackIntervalId = setInterval(() => {
      if (!currentAudio) return;
      const cur = currentAudio.currentTime || 0;
      const dur = currentAudio.duration || totalSec;
      const pct = Math.min((cur / dur) * 100, 100);
      audioProgressBar.style.width = `${pct}%`;
      audioCurrentTime.textContent = `0:0${Math.floor(cur)}`;
    }, 80);
  };

  audio.onended = () => {
    stopAll();
  };

  audio.onerror = () => {
    if (currentAudio !== audio) return;
    stopAll();
    renderVoiceStatus('The voice could not speak this. Try again in a moment.');
  };

  audio.play().catch(e => {
    stopAll();
  });
}

function playLocalTTS(text, source = 'main') {
  stopAll();
  if (!window.speechSynthesis) return;

  const utter = new SpeechSynthesisUtterance(text);
  utter.rate = state.speed;
  utter.pitch = 1.0;

  const voiceName = localVoiceHidden.value;
  const voices = window.speechSynthesis.getVoices();
  if (voices && voices.length) {
    const match = voices.find(v => v.name === voiceName);
    if (match) utter.voice = match;
  }

  utter.onstart = () => {
    setPlayingState(true, source);
  };
  utter.onend = () => {
    stopAll();
  };
  utter.onerror = () => {
    stopAll();
  };

  window.speechSynthesis.speak(utter);
}

function populateLocalVoices() {
  if (!window.speechSynthesis) return;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return;

  systemVoicesList = voices.map(v => ({
    id: v.name,
    name: v.name,
    icon: 'mic',
    accent: v.lang,
    gender: v.name.toLowerCase().includes('female') || v.name.toLowerCase().includes('zira') || v.name.toLowerCase().includes('susan') ? 'Female' : 'Male',
    persona: `Local offline synthesizer (${v.lang})${v.default ? ' • Default' : ''}`,
    tags: v.lang.toLowerCase().includes('in') || v.lang.toLowerCase().includes('hi') ? 'indian' : 'us',
    group: 'Local System'
  }));

  if (!localVoiceHidden.value && systemVoicesList.length > 0) {
    const indianMatch = systemVoicesList.find(v => v.accent.includes('IN') || v.accent.includes('hi'));
    localVoiceHidden.value = indianMatch ? indianMatch.id : systemVoicesList[0].id;
  }

  if (state.engine === 'local') {
    renderVoiceRoster();
  }
}

if (window.speechSynthesis) {
  window.speechSynthesis.onvoiceschanged = populateLocalVoices;
  populateLocalVoices();
}

function resetToDefaults() {
  state.speed = 1.05;
  if (speedSlider) speedSlider.value = 1.05;
  const speedInput = document.getElementById('speedInput');
  if (speedInput) speedInput.value = '1.05';
  ttsText.value = '{{sender}} ne {{amountValue}} rupaye bheje {{sourceApp}} se! Bhai maza aa gaya, super stream!';
  selectEngine('offline');
  selectVoice('voice-1');
  selectLanguage('hi');
  updateTuningSummary();
  renderLiveSpeech();
}

function applySettingsToParent() {
  const payload = {
    provider: state.engine,
    voice: state.engine === 'offline' ? offlineVoiceHidden.value : localVoiceHidden.value,
    rate: state.speed,
    language: state.language,
    template: ttsText.value
  };

  const saveBtn = document.getElementById('btn-apply');
  const originalHtml = saveBtn.innerHTML;
  saveBtn.innerHTML = `
    <i data-lucide="check" style="width: 14px; height: 14px;"></i>
    <span>Saved and applied</span>
  `;
  lucide.createIcons();

  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'APPLY_TTS_SETTINGS', settings: payload }, window.location.origin);
  }

  setTimeout(() => {
    saveBtn.innerHTML = originalHtml;
    lucide.createIcons();
  }, 1200);
}

// Receive initial settings from parent window
window.addEventListener('message', (e) => {
  if (e.origin !== window.location.origin) return;
  if (!e.data || e.data.type !== 'INIT_TTS_PREVIEW') return;
  const tts = e.data.tts || {};
  state.cachedLastEvent = e.data.lastEvent || null;

  if (tts.provider === 'local') {
    selectEngine('local');
    if (tts.voice) localVoiceHidden.value = tts.voice;
  } else {
    selectEngine('offline');
    offlineVoiceHidden.value = ConfigSchema.offlineVoice(tts.voice).id;
  }
  if (tts.rate !== undefined) {
    state.speed = parseFloat(tts.rate) || 1.05;
    if (speedSlider) speedSlider.value = state.speed;
    const speedInput = document.getElementById('speedInput');
    if (speedInput) speedInput.value = state.speed.toFixed(2);
  }
  selectLanguage(tts.language);
  if (tts.templateText) {
    ttsText.value = tts.templateText;
  }
  selectVoice(getCurrentSelectedVoiceId());
  updateTuningSummary();
  renderLiveSpeech();
});

// Initial setup
if (ttsText) ttsText.setAttribute('maxlength', MAX_TTS_CHARS);
refreshVoiceStatus();
loadCorrections();
selectVoice(getCurrentSelectedVoiceId());
updateTuningSummary();
renderLiveSpeech();
lucide.createIcons();

// Buttons and inputs name their handler in data-click / data-input, so the
// page carries no inline script. Only the closest element is acted on.
const ACTIONS = {
  applySettingsToParent,
  clearVoiceSearch,
  insertVariable,
  onSpeedInputChange,
  onSpeedSliderChange,
  openWindowsSpeechSettings,
  playSelectedTTS,
  populateLocalVoices,
  removeVoices,
  renderLiveSpeech,
  replayCachedTTS,
  resetToDefaults,
  sampleVoice,
  saveCorrections,
  selectEngine,
  selectLanguage,
  selectVoice,
  setPreset,
  toggleVoiceDownload
};

function runAction(kind, event) {
  const el = event.target.closest('[data-' + kind + ']');
  const action = el && ACTIONS[el.dataset[kind]];
  if (!action) return;
  if (el.hasAttribute('data-pass-value')) action(el.value);
  else if (el.hasAttribute('data-arg')) action(el.dataset.arg);
  else action();
}

document.addEventListener('click', (event) => runAction('click', event));
document.addEventListener('input', (event) => runAction('input', event));
