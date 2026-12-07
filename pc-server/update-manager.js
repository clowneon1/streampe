const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { getDefaultAppDataDir, APP_VERSION } = require('./constants');

const GITHUB_REPO = 'clowneon1/streampe';
const GITHUB_API_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour cache
const MIN_FORCED_CHECK_GAP_MS = 60 * 1000;
const MAX_RELEASE_BYTES = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 10000;
const MAX_REDIRECTS = 2;
const API_HOSTS = ['api.github.com', 'github.com'];
const DEFAULT_RELEASE_URL = `https://github.com/${GITHUB_REPO}/releases/latest`;

let cachedRelease = null;
let lastCheckTime = 0;
let lastAttemptTime = 0;
let lastError = null;
let httpsGet = https.get;

function getUpdatesDir() {
  const baseDir = getDefaultAppDataDir ? getDefaultAppDataDir() : path.join(process.env.APPDATA || os.tmpdir(), 'StreamPe');
  const updatesDir = path.join(baseDir, 'updates');
  if (!fs.existsSync(updatesDir)) {
    fs.mkdirSync(updatesDir, { recursive: true });
  }
  return updatesDir;
}

/**
 * Normalizes semver string: "release-v2.1.0" -> "2.1.0", "v2.1.0-beta.1" -> "2.1.0-beta.1"
 */
function cleanVersionString(v) {
  if (!v) return '0.0.0';
  let cleaned = String(v).trim();
  if (cleaned.startsWith('release-v')) cleaned = cleaned.substring(9);
  else if (cleaned.startsWith('release-')) cleaned = cleaned.substring(8);
  else if (cleaned.startsWith('v')) cleaned = cleaned.substring(1);
  return cleaned;
}

/**
 * Compares two semantic version strings.
 * Returns:
 *   1 if v1 > v2
 *  -1 if v1 < v2
 *   0 if v1 === v2
 */
function compareSemver(v1, v2) {
  const clean1 = cleanVersionString(v1);
  const clean2 = cleanVersionString(v2);

  const [core1, pre1] = clean1.split('-');
  const [core2, pre2] = clean2.split('-');

  const parts1 = core1.split('.').map(n => parseInt(n, 10) || 0);
  const parts2 = core2.split('.').map(n => parseInt(n, 10) || 0);

  const maxLen = Math.max(parts1.length, parts2.length);
  for (let i = 0; i < maxLen; i++) {
    const num1 = parts1[i] || 0;
    const num2 = parts2[i] || 0;
    if (num1 > num2) return 1;
    if (num1 < num2) return -1;
  }

  if (!pre1 && pre2) return 1;
  if (pre1 && !pre2) return -1;
  if (pre1 && pre2) {
    const ids1 = pre1.split('.');
    const ids2 = pre2.split('.');
    for (let i = 0; i < Math.max(ids1.length, ids2.length); i++) {
      const a = ids1[i];
      const b = ids2[i];
      if (a === undefined) return -1;
      if (b === undefined) return 1;
      const bothNumeric = /^\d+$/.test(a) && /^\d+$/.test(b);
      const diff = bothNumeric ? Number(a) - Number(b) : (a > b ? 1 : a < b ? -1 : 0);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    }
  }

  return 0;
}

// True for an https URL on one of the given hosts.
function isTrustedUrl(rawUrl, hosts) {
  try {
    const u = new URL(String(rawUrl));
    return u.protocol === 'https:' && hosts.includes(u.hostname.toLowerCase());
  } catch (_) {
    return false;
  }
}

// Download links shown in the dashboard must point at github.com.
function githubLinkOrNull(rawUrl) {
  return isTrustedUrl(rawUrl, ['github.com']) ? String(rawUrl) : null;
}

/**
 * Fetches JSON from GitHub. Redirects are followed only to GitHub over https,
 * and the response is limited in size and time.
 */
function fetchJson(urlString, redirectsLeft = MAX_REDIRECTS) {
  return new Promise((resolve, reject) => {
    if (!isTrustedUrl(urlString, API_HOSTS)) {
      return reject(new Error('Update check refused: not a GitHub https address'));
    }
    let settled = false;
    const finish = (fn, value) => { if (!settled) { settled = true; fn(value); } };

    const req = httpsGet(urlString, {
      headers: {
        'User-Agent': `StreamPe-UpdateManager/${APP_VERSION || '2.2.8'}`,
        'Accept': 'application/vnd.github.v3+json'
      },
      timeout: REQUEST_TIMEOUT_MS
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) return finish(reject, new Error('Update check failed: too many redirects'));
        let next;
        try { next = new URL(res.headers.location, urlString).toString(); } catch (_) { next = ''; }
        return fetchJson(next, redirectsLeft - 1).then(v => finish(resolve, v), e => finish(reject, e));
      }

      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_RELEASE_BYTES) {
          req.destroy();
          return finish(reject, new Error('Update check failed: response too large'));
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        if (res.statusCode !== 200) {
          return finish(reject, new Error(`GitHub API returned status ${res.statusCode}`));
        }
        try {
          finish(resolve, JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (e) {
          finish(reject, new Error(`Failed to parse GitHub release JSON: ${e.message}`));
        }
      });
      res.on('error', (e) => finish(reject, e));
    });

    req.on('error', (e) => finish(reject, e));
    req.on('timeout', () => {
      req.destroy();
      finish(reject, new Error('GitHub API request timed out after 10s'));
    });
  });
}

function fetchLatestReleaseFromGitHub() {
  return fetchJson(GITHUB_API_URL);
}

/**
 * Checks for updates against currentVersion
 */
async function checkForUpdates(currentVersion = APP_VERSION, forceRefresh = false) {
  const now = Date.now();
  let releaseData = cachedRelease;

  // GitHub is contacted at most once a minute, forced or not, so repeated
  // requests cannot use up its hourly limit.
  const triedRecently = lastAttemptTime > 0 && now - lastAttemptTime < MIN_FORCED_CHECK_GAP_MS;
  const wantsFetch = forceRefresh || !releaseData || (now - lastCheckTime > CACHE_TTL_MS);
  const fetched = wantsFetch && !triedRecently;

  if (fetched) {
    lastAttemptTime = now;
    try {
      releaseData = await fetchLatestReleaseFromGitHub();
      cachedRelease = releaseData;
      lastCheckTime = now;
      lastError = null;
    } catch (err) {
      lastError = err.message;
      releaseData = cachedRelease;
    }
  }

  if (!releaseData) {
    return {
      ok: false,
      error: lastError || 'Update check failed',
      currentVersion,
      checkedAt: new Date().toISOString()
    };
  }

  const rawTag = releaseData.tag_name || releaseData.name || '';
  const latestVersion = cleanVersionString(rawTag);
  const isUpdateAvailable = compareSemver(latestVersion, currentVersion) > 0;

  const assets = {
    portableZip: null,
    companionApk: null,
    all: []
  };

  for (const asset of (releaseData.assets || [])) {
    const downloadUrl = githubLinkOrNull(asset.browser_download_url);
    if (!downloadUrl) continue;
    const assetObj = {
      name: asset.name,
      size: asset.size,
      downloadUrl,
      downloadCount: asset.download_count,
      updatedAt: asset.updated_at
    };
    assets.all.push(assetObj);

    const nameLower = (asset.name || '').toLowerCase();
    if (nameLower.endsWith('.zip') && (nameLower.includes('portable') || nameLower.includes('streampe') || nameLower.includes('windows'))) {
      assets.portableZip = assetObj;
    } else if (nameLower.endsWith('.apk')) {
      assets.companionApk = assetObj;
    }
  }

  return {
    ok: true,
    currentVersion,
    latestVersion,
    updateAvailable: isUpdateAvailable,
    releaseName: releaseData.name || `StreamPe v${latestVersion}`,
    tagName: rawTag,
    releaseNotes: releaseData.body || '',
    releaseUrl: githubLinkOrNull(releaseData.html_url) || DEFAULT_RELEASE_URL,
    publishedAt: releaseData.published_at,
    prerelease: releaseData.prerelease || false,
    assets,
    cached: !fetched || !!lastError,
    checkedAt: new Date(lastCheckTime).toISOString()
  };
}

module.exports = {
  cleanVersionString,
  compareSemver,
  checkForUpdates,
  isTrustedUrl,
  fetchJson,
  // Tests swap the network call and reset the cache.
  _setHttpsGet(fn) { httpsGet = fn || https.get; },
  _resetCache() { cachedRelease = null; lastCheckTime = 0; lastAttemptTime = 0; lastError = null; },
  getUpdatesDir
};
