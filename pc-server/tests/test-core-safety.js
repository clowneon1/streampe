// App/Core hardening checks (audit section "App/Core", findings A1-A12).
// No network is used: the update checker's HTTPS call is replaced by a fake.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const coreSafety = require('../core-safety');
const updateManager = require('../update-manager');

const SERVER_DIR = path.join(__dirname, '..');
let passed = 0;
let failed = 0;

function ok(cond, label) {
  if (cond) { passed++; console.log(`  ✅ ${label}`); }
  else { failed++; console.error(`  ❌ ${label}`); }
}

// Fake https.get: `routes` maps a URL to { status, headers, body }.
function fakeHttpsGet(routes, calls) {
  return (url, options, onResponse) => {
    calls.push(String(url));
    const req = new EventEmitter();
    req.destroy = () => { req.destroyed = true; };
    const route = routes[String(url)];
    setImmediate(() => {
      if (!route) return req.emit('error', new Error(`unexpected request to ${url}`));
      const res = new EventEmitter();
      res.statusCode = route.status || 200;
      res.headers = route.headers || {};
      res.resume = () => { };
      onResponse(res);
      if (route.body !== undefined) {
        for (const chunk of [].concat(route.body)) {
          if (req.destroyed) return;
          res.emit('data', Buffer.from(chunk));
        }
      }
      if (!req.destroyed) res.emit('end');
    });
    return req;
  };
}

const API_URL = 'https://api.github.com/repos/clowneon1/streampe/releases/latest';
const rejects = (promise) => promise.then(() => null, (e) => e.message);

(async () => {
  console.log('Speech requests cannot carry markup or extreme values (A2)');
  {
    const fallback = 'en-IN-NeerjaNeural';
    ok(coreSafety.cleanTtsVoice('hi-IN-SwaraNeural', fallback) === 'hi-IN-SwaraNeural', 'a normal voice name is kept');
    ok(coreSafety.cleanTtsVoice('zh-CN-liaoning-XiaobeiNeural', fallback) === 'zh-CN-liaoning-XiaobeiNeural', 'a regional voice name is kept');
    ok(coreSafety.cleanTtsVoice("x'><break time='60s'/><voice name='en-US-AvaNeural", fallback) === fallback, 'a voice carrying markup falls back to the default');
    ok(coreSafety.cleanTtsVoice('', fallback) === fallback && coreSafety.cleanTtsVoice(undefined, fallback) === fallback
      && coreSafety.cleanTtsVoice(['a', 'b'], fallback) === fallback, 'missing or malformed voices fall back');
    ok(coreSafety.clampNumber('9', 0.5, 2, 1) === 2 && coreSafety.clampNumber(-3, 0.5, 2, 1) === 0.5, 'rate is clamped to its range');
    ok(coreSafety.clampNumber('Infinity', -50, 50, 0) === 0 && coreSafety.clampNumber('abc', -50, 50, 0) === 0, 'non-numbers use the default');

    const limiter = coreSafety.createLimiter(2);
    const first = limiter.tryStart();
    const second = limiter.tryStart();
    ok(first && second && limiter.tryStart() === null, 'requests beyond the limit are refused');
    first(); first();
    ok(limiter.active === 1 && typeof limiter.tryStart() === 'function', 'a finished request frees exactly one slot');

    const server = fs.readFileSync(path.join(SERVER_DIR, 'server.js'), 'utf8');
    ok(/const voice = coreSafety\.cleanTtsVoice\(rawVoice, DEFAULT_TTS_VOICE\);/.test(server)
      && /ttsLimiter\.tryStart\(\)/.test(server) && /finally \{\s*release\(\);/.test(server),
      'the speech route validates the voice and always frees its slot');
  }

  console.log('Private notification text stays out of the log (A3)');
  {
    const line = coreSafety.describeIgnoredNotification('PhonePe\nFAKE [ERROR] line', 'Your OTP is 482913', 'Balance: Rs 91,250');
    ok(!/482913|91,250|OTP|Balance/.test(line), 'title and text are not included');
    ok(line.includes('PhonePe') && /\(36 characters/.test(line) && !/[\r\n]/.test(line), 'the app name and size are, on a single line');
  }

  console.log('The live log view reads only the end of the file (A12)');
  {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'streampe-core-')), 'app.log');
    fs.writeFileSync(file, Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n') + '\n');
    const whole = coreSafety.readFileTail(file);
    ok(!whole.truncated && whole.text.startsWith('line 0\n'), 'a small file is read whole');
    const tail = coreSafety.readFileTail(file, 100);
    ok(tail.truncated && /^line \d+\n/.test(tail.text) && tail.text.endsWith('line 199\n') && tail.text.length <= 100,
      'a large file returns its last complete lines');
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }

  console.log('Windows commands get their values as arguments, not shell text (A9)');
  {
    const tricky = 'C:\\Apps\\100%done & more\\StreamPe.exe';
    const args = coreSafety.startupRegistryAddArgs(tricky);
    ok(args.includes(`"${tricky}"`) && args[1] === coreSafety.RUN_KEY, 'the install path is one argument, unchanged');
    const server = fs.readFileSync(path.join(SERVER_DIR, 'server.js'), 'utf8');
    ok(!/exec\([^)]*\$\{(exePath|currentResolved|tmpScript)\}/.test(server), 'no shell command is built from a file path');
    ok(/streampe-pick-folder-\$\{crypto\.randomBytes\(8\)/.test(server), 'the folder-picker script has a random name');
  }

  console.log('Unused and duplicate routes are gone (A1, A5, A8, A10)');
  {
    const server = fs.readFileSync(path.join(SERVER_DIR, 'server.js'), 'utf8');
    ok(!/\/api\/system\/(restart|server-stop|server-start)/.test(server), 'restart, stop and start routes are removed');
    ok((server.match(/app\.get\('\/api\/tts\/google'/g) || []).length === 1, 'the Google speech route is defined once');
    ok(!/sessionToken: SESSION_TOKEN/.test(server), 'the health check does not return the session token');
    ok(/process\.on\('uncaughtException', \(err\) => \{\s*log\.error\(/.test(server)
      && /process\.on\('unhandledRejection', \(reason\) => \{\s*log\.error\(/.test(server), 'unexpected errors are written to the log file');
  }

  console.log('The desktop shell only holds the permissions it uses (A4)');
  {
    const capability = JSON.parse(fs.readFileSync(path.join(SERVER_DIR, 'src-tauri', 'capabilities', 'default.json'), 'utf8'));
    ok(JSON.stringify(capability.permissions) === JSON.stringify(['core:default']), 'pages get no shell, clipboard or autostart access');
    ok(capability.remote === undefined, 'no remote page is granted desktop access');
    const conf = JSON.parse(fs.readFileSync(path.join(SERVER_DIR, 'src-tauri', 'tauri.conf.json'), 'utf8'));
    ok(conf.app.withGlobalTauri === false && !(conf.plugins && conf.plugins.shell), 'the desktop API is not exposed to pages');
  }

  console.log('The update check only talks to GitHub, within limits (A6)');
  {
    ok(updateManager.isTrustedUrl('https://github.com/clowneon1/streampe/releases', ['github.com']), 'an https github.com link is trusted');
    ok(!updateManager.isTrustedUrl('http://github.com/x', ['github.com'])
      && !updateManager.isTrustedUrl('https://github.com.evil.example/x', ['github.com'])
      && !updateManager.isTrustedUrl('javascript:alert(1)', ['github.com']), 'http, look-alike hosts and script links are not');
    ok(updateManager.compareSemver('2.5.0-beta.10', '2.5.0-beta.2') === 1, 'beta.10 is newer than beta.2');

    const release = {
      tag_name: 'v9.0.0',
      html_url: 'https://evil.example/releases',
      body: 'notes',
      assets: [
        { name: 'StreamPe-portable.zip', size: 1, browser_download_url: 'https://github.com/clowneon1/streampe/releases/download/v9.0.0/StreamPe-portable.zip' },
        { name: 'StreamPe.apk', size: 1, browser_download_url: 'https://evil.example/StreamPe.apk' }
      ]
    };

    let calls = [];
    updateManager._resetCache();
    updateManager._setHttpsGet(fakeHttpsGet({ [API_URL]: { body: JSON.stringify(release) } }, calls));
    const result = await updateManager.checkForUpdates('2.4.1', false);
    ok(result.ok && result.updateAvailable && result.latestVersion === '9.0.0', 'a normal release is read');
    ok(result.assets.portableZip && result.assets.companionApk === null && result.assets.all.length === 1, 'a download that is not on github.com is dropped');
    ok(result.releaseUrl === 'https://github.com/clowneon1/streampe/releases/latest', 'a release page that is not on github.com is replaced');
    await updateManager.checkForUpdates('2.4.1', true);
    await updateManager.checkForUpdates('2.4.1', true);
    ok(calls.length === 1, 'forced checks inside a minute reuse the last answer');

    calls = [];
    updateManager._resetCache();
    updateManager._setHttpsGet(fakeHttpsGet({ [API_URL]: { status: 500, body: 'down' } }, calls));
    const firstFail = await updateManager.checkForUpdates('2.4.1', true);
    const secondFail = await updateManager.checkForUpdates('2.4.1', true);
    ok(firstFail.ok === false && secondFail.ok === false && calls.length === 1, 'a failed check is not retried within a minute');

    calls = [];
    updateManager._setHttpsGet(fakeHttpsGet({ [API_URL]: { status: 302, headers: { location: 'https://evil.example/latest' } } }, calls));
    ok(/not a GitHub/.test(await rejects(updateManager.fetchJson(API_URL))) && calls.length === 1, 'a redirect away from GitHub is refused');

    updateManager._setHttpsGet(fakeHttpsGet({ [API_URL]: { status: 302, headers: { location: 'http://api.github.com/x' } } }, []));
    ok(/not a GitHub/.test(await rejects(updateManager.fetchJson(API_URL))), 'a redirect to plain http is refused instead of hanging');

    const moved = 'https://api.github.com/repositories/1/releases/latest';
    updateManager._setHttpsGet(fakeHttpsGet({ [API_URL]: { status: 301, headers: { location: moved } }, [moved]: { body: '{"tag_name":"v3.0.0"}' } }, []));
    ok((await updateManager.fetchJson(API_URL)).tag_name === 'v3.0.0', 'a redirect within GitHub is followed');

    updateManager._setHttpsGet(fakeHttpsGet({ [API_URL]: { status: 302, headers: { location: API_URL } } }, []));
    ok(/too many redirects/.test(await rejects(updateManager.fetchJson(API_URL))), 'a redirect loop stops');

    const big = Array.from({ length: 12 }, () => 'x'.repeat(100 * 1024));
    updateManager._setHttpsGet(fakeHttpsGet({ [API_URL]: { body: big } }, []));
    ok(/too large/.test(await rejects(updateManager.fetchJson(API_URL))), 'an oversized response is cut off');

    updateManager._setHttpsGet(null);
    updateManager._resetCache();
  }

  console.log('The build verifies what it downloads and ships (A11)');
  {
    const bunScript = fs.readFileSync(path.join(SERVER_DIR, 'scripts', 'download-bun.ps1'), 'utf8');
    ok(/releases\/download\/bun-v\$bunVersion\//.test(bunScript) && !/releases\/latest/.test(bunScript), 'Bun is downloaded at a pinned version');
    ok(/Get-FileHash[^\n]*SHA256/.test(bunScript) && /\$expectedSha256\s*=\s*"[0-9a-f]{64}"/i.test(bunScript), 'the download is checked against a SHA-256 hash');
    const packaging = fs.readFileSync(path.join(SERVER_DIR, 'scripts', 'package-release.js'), 'utf8');
    ok(/SHA256SUMS/.test(packaging) && /createHash\('sha256'\)/.test(packaging), 'the release folder gets a SHA256SUMS file');
  }

  console.log('Only routes that need it take a large request body (N7)');
  {
    ok(coreSafety.BODY_LIMITS.small === '1mb' && coreSafety.BODY_LIMITS.large === '50mb', 'limits are 1 MB and 50 MB');
    for (const route of ['/api/settings', '/api/config', '/api/profiles/save', '/api/donations/import', '/api/test']) {
      ok(coreSafety.takesLargeBody(route), `${route} takes a large body`);
    }
    ok(coreSafety.takesLargeBody('/api/settings/'), 'a trailing slash does not change the answer');
    for (const route of ['/api/aliases', '/api/donations/record', '/api/auth/login', '/api/system/paths', '/api/settings/extra', '', undefined]) {
      ok(!coreSafety.takesLargeBody(route), `${JSON.stringify(route)} takes a small body`);
    }
    const serverJs = fs.readFileSync(path.join(SERVER_DIR, 'server.js'), 'utf8');
    ok(!/express\.json\(\{\s*limit:\s*'50mb'\s*\}\)/.test(serverJs) && /takesLargeBody\(req\.path\)/.test(serverJs), 'the server picks the limit per route');
    ok(!/app\.get\('\/api\/test'/.test(serverJs), 'GET /api/test is gone (N8)');
    ok(!/sessionRequired/.test(serverJs), 'discovery no longer claims a session is required (N10)');
  }

  console.log('Log files are capped and the viewer reads every part (A12)');
  {
    ok(coreSafety.LOG_MAX_FILE_SIZE === '10m', 'one log file stops at 10 MB');
    const names = [
      'application_2026-12-07.log.10', 'application_2026-12-07.log', 'application_2026-12-07.log.2',
      'application_2026-12-07.log.1', 'application_2026-12-06.log', 'application_2026-12-07.log.gz',
      'application_2026-12-07.log.1.bak', '.log-audit.json'
    ];
    ok(JSON.stringify(coreSafety.logPartsForDate(names, '2026-12-07')) === JSON.stringify([
      'application_2026-12-07.log', 'application_2026-12-07.log.1', 'application_2026-12-07.log.2', 'application_2026-12-07.log.10'
    ]), 'parts come back oldest first, in number order, without other files');
    ok(coreSafety.logPartsForDate(names, '2026-12-05').length === 0, 'a day with no log has no parts');
    ok(coreSafety.logPartsForDate(names, '../../etc').length === 0 && coreSafety.logPartsForDate(null, '2026-12-07').length === 0, 'bad input gives no parts');

    const serverJs = fs.readFileSync(path.join(SERVER_DIR, 'server.js'), 'utf8');
    ok(/maxSize:\s*coreSafety\.LOG_MAX_FILE_SIZE/.test(serverJs), 'the logger uses the size cap');
    ok((serverJs.match(/logFilesForDate\(targetDate\)/g) || []).length === 3, 'download, live view and clear all go through the part list');
  }

  console.log(`\nApp/Core safety: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
