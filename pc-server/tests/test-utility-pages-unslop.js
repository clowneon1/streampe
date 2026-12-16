// Checks the utility pages of the StreamPe UI (preview, desktop window and TTS studio) after
// the unslop pass: no emoji in their buttons, "and" instead of ampersands in visible copy and
// titles, sentence-case page titles, and weights capped at 500.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'public');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

const EMOJI = /\p{Extended_Pictographic}/u;

console.log('\n--- Utility pages (preview, app, TTS studio) ---');
const preview = read('preview.html');
ok(!EMOJI.test(preview), 'Preview page has no emoji');
ok(/class="preview-trigger-btn">Test alert</.test(preview), 'Preview trigger button reads "Test alert"');

const app = read('app.html');
ok(!/&amp;/.test(app), 'Desktop window copy has no ampersands');
ok(/Mobile and OBS connection URL/.test(app), 'Desktop window card title says "and"');

const tts = read('tts-preview.html');
ok(!/&amp;/.test(tts), 'TTS studio copy has no ampersands');
ok(/<title>StreamPe voice lab and TTS studio<\/title>/.test(tts), 'TTS studio title is sentence case');
ok(!/font-weight:\s*(600|700|800|900)/.test(tts), 'TTS studio has no emphasis above weight 500');
const ttsCss = tts.slice(0, tts.indexOf('</style>'));
ok(!/text-transform:\s*uppercase/.test(ttsCss), 'TTS studio labels are sentence case');
ok(!/--accent-glow|--accent-gradient/.test(ttsCss), 'TTS studio has no glows or accent gradient');
ok((ttsCss.match(/box-shadow: 0 0 0 1px var\(--accent\)/g) || []).length === 3, 'TTS studio fields keep a solid focus ring');
ok(!EMOJI.test(tts.replace(/\{\{[^}]*\}\}|data-arg="[^"]*"|<textarea[\s\S]*?<\/textarea>/g, '')), 'TTS studio controls have no emoji');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
