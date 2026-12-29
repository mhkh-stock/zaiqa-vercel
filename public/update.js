// Zaiqa real-app update system (v1.3.0), like hasho/MHSI:
// backend-connected check (GET /api/version, fallback /version.json) on
// load + every 30 min + manual (header Update button / footer chip),
// banner when a newer version is live, press Update -> service worker
// update + SKIP_WAITING + cache clear -> small restart (reload) with
// hash route and cart (localStorage) preserved -> "Updated to vX" toast.
(function () {
  'use strict';
  const APP_VERSION="1.3.0";
  var CHECK_MS = 30 * 60 * 1000;
  var dismissedVersion = null;
  var banner = null, chip = null, chipTimer = null;
  var headerBtn = null, headerLabel = null, headerTimer = null;
  var latest = null; // {version, notes} from backend
  var swReg = null, restarting = false;

  function parseVersion(v) {
    return String(v || '').replace(/^v/i, '').split('.').map(function (p) {
      var n = parseInt(p, 10); return isNaN(n) ? 0 : n;
    });
  }
  function isNewer(remote, local) {
    var r = parseVersion(remote), l = parseVersion(local);
    for (var i = 0; i < Math.max(r.length, l.length); i++) {
      var a = r[i] || 0, b = l[i] || 0;
      if (a !== b) return a > b;
    }
    return false;
  }

  // ---------- service worker ----------
  function registerSW() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    return navigator.serviceWorker.register('/sw.js').then(function (reg) {
      swReg = reg;
      reg.addEventListener('updatefound', function () {
        var nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', function () {
          // New worker installed and waiting while an old one controls
          // the page = an update is ready to apply on the user's tap.
          if (nw.state === 'installed' && navigator.serviceWorker.controller) check(false);
        });
      });
      return reg;
    }).catch(function () { return null; });
  }

  // ---------- UI ----------
  function toast(msg) {
    var t = document.createElement('div');
    t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);' +
      'bottom:calc(96px + env(safe-area-inset-bottom,0px));z-index:2147483646;' +
      'background:#14532d;color:#fff;border-radius:999px;padding:10px 18px;' +
      'font:600 14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;' +
      'box-shadow:0 4px 16px rgba(0,0,0,.3);max-width:calc(100vw - 24px);text-align:center;';
    document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 4500);
  }
  function setHeader(text, revert, badge) {
    if (!headerBtn) return;
    if (headerLabel) headerLabel.textContent = text;
    headerBtn.classList.toggle('update-available', !!badge);
    headerBtn.setAttribute('aria-label', badge
      ? 'Update available — tap to update Zaiqa' : 'Check for updates. Current version ' + APP_VERSION);
    if (headerTimer) clearTimeout(headerTimer);
    if (revert) headerTimer = setTimeout(function () {
      setHeader(latest && isNewer(latest.version, APP_VERSION) ? 'Update' : 'Update', false,
        !!(latest && isNewer(latest.version, APP_VERSION)));
    }, 3500);
  }
  function setChipText(text, revert) {
    if (!chip) return;
    chip.textContent = text;
    if (chipTimer) clearTimeout(chipTimer);
    if (revert) chipTimer = setTimeout(function () {
      chip.textContent = 'v' + APP_VERSION + ' \u00B7 Check for updates';
    }, 3500);
  }
  function showBanner(newVersion, notes) {
    hideBanner();
    banner = document.createElement('div');
    banner.setAttribute('role', 'alert');
    banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483646;' +
      'display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 12px;' +
      'padding:calc(10px + env(safe-area-inset-top,0px)) 14px 10px;' +
      'background:#14532d;color:#fff;font:500 14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;' +
      'box-shadow:0 2px 10px rgba(0,0,0,.25);text-align:center;box-sizing:border-box;';
    var msg = document.createElement('span');
    msg.textContent = 'New version available (v' + newVersion + ')' + (notes ? ' — ' + notes : '');
    var updateBtn = document.createElement('button');
    updateBtn.type = 'button'; updateBtn.textContent = 'Update now';
    updateBtn.setAttribute('aria-label', 'Update now to version ' + newVersion);
    updateBtn.style.cssText = 'background:#fff;color:#14532d;border:0;border-radius:999px;' +
      'padding:6px 16px;font:600 14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer;';
    updateBtn.addEventListener('click', function () { applyUpdate(newVersion); });
    var dismissBtn = document.createElement('button');
    dismissBtn.type = 'button'; dismissBtn.textContent = 'Later';
    dismissBtn.setAttribute('aria-label', 'Dismiss update notice');
    dismissBtn.style.cssText = 'background:transparent;color:#fff;border:1px solid rgba(255,255,255,.7);' +
      'border-radius:999px;padding:6px 14px;font:500 14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer;';
    dismissBtn.addEventListener('click', function () { dismissedVersion = newVersion; hideBanner(); });
    banner.appendChild(msg); banner.appendChild(updateBtn); banner.appendChild(dismissBtn);
    document.body.appendChild(banner);
  }
  function hideBanner() {
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  }
  function showUpdating(newVersion, swSupported) {
    hideBanner();
    var o = document.createElement('div');
    o.setAttribute('role', 'alert'); o.setAttribute('aria-live', 'assertive');
    o.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(20,83,45,.96);' +
      'color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;' +
      'font:600 17px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:center;padding:24px;';
    o.innerHTML = '<div style="font-size:34px" aria-hidden="true">\u27F3</div>' +
      '<div>Updating Zaiqa to v' + newVersion + '\u2026</div>' +
      '<div style="font-weight:400;font-size:14px;opacity:.9">Small restart — your page and cart stay as they are.' +
      (swSupported ? '' : '<br>Service worker not supported on this browser, so we clear the cache and restart instead.') +
      '</div>';
    document.body.appendChild(o);
  }

  // ---------- apply: SW update + cache clear + small restart ----------
  function applyUpdate(newVersion) {
    if (restarting) return;
    restarting = true;
    var swSupported = 'serviceWorker' in navigator;
    showUpdating(newVersion, swSupported);
    // Preserve route + remember target for the post-restart toast.
    // Cart lives in localStorage (zaiqa-cart) and survives untouched.
    try {
      sessionStorage.setItem('zaiqa-updated-to', newVersion);
      sessionStorage.setItem('zaiqa-update-hash', location.hash || '#/');
    } catch (e) {}
    var hash = location.hash || '#/';
    var done = function () {
      var url = new URL(location.href);
      url.searchParams.set('v', newVersion);
      url.hash = hash;
      location.replace(url.toString());
    };
    var jobs = [];
    if (swSupported) {
      jobs.push(registerSW().then(function (reg) {
        if (!reg) return null;
        return reg.update().catch(function () {}).then(function () {
          var waiting = reg.waiting || reg.installing;
          if (waiting) waiting.postMessage({ type: 'SKIP_WAITING' });
          return new Promise(function (resolve) {
            var settled = false;
            var finish = function () { if (!settled) { settled = true; resolve(); } };
            navigator.serviceWorker.addEventListener('controllerchange', finish);
            setTimeout(finish, 1800); // never hang the restart
          });
        });
      }));
    }
    try {
      if ('caches' in window) {
        jobs.push(caches.keys().then(function (keys) {
          return Promise.all(keys.map(function (k) { return caches.delete(k); }));
        }));
      }
    } catch (e) { /* cache clearing is best-effort */ }
    // Brief visible updating state, then restart like a real app.
    Promise.all(jobs).then(function () { setTimeout(done, 600); },
      function () { setTimeout(done, 600); });
  }

  // ---------- backend-connected check ----------
  function fetchVersion(attempt) {
    // Primary: backend GET /api/version. Fallback: static version.json.
    var urls = ['/api/version?t=' + Date.now(), '/version.json?t=' + Date.now()];
    var url = urls[Math.min(attempt, urls.length - 1)];
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 8000) : null;
    return fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res.ok) throw new Error('version check failed: ' + res.status);
        return res.json();
      })
      .catch(function (err) {
        if (timer) clearTimeout(timer);
        if (attempt < 1) return fetchVersion(attempt + 1);
        throw err;
      });
  }
  function check(manual) {
    return fetchVersion(0).then(function (data) {
      var remote = data && data.version;
      if (remote) latest = { version: remote, notes: data.notes || '' };
      if (remote && isNewer(remote, APP_VERSION)) {
        setHeader('Update', false, true);
        if (manual || remote !== dismissedVersion) showBanner(remote, data.notes);
        if (manual) setChipText('v' + APP_VERSION + ' \u00B7 Update available', true);
        return true;
      }
      setHeader('Update', false, false);
      if (manual) {
        setChipText('You are on the latest version', true);
        setHeader('Up to date \u2713', true, false);
        toast('Zaiqa is up to date (v' + APP_VERSION + ')');
      }
      return false;
    }).catch(function () {
      if (manual) {
        setChipText('Could not check \u2014 tap to retry', true);
        setHeader('Retry update', true, false);
      }
      return false;
    });
  }
  function manualCheck() {
    if (chip && chip.disabled) return;
    if (chip) chip.disabled = true;
    if (headerBtn) headerBtn.disabled = true;
    setChipText('Checking\u2026', false);
    setHeader('Checking\u2026', false, false);
    check(true).then(function (hasUpdate) {
      // If an update is ready, the banner's Update now applies it;
      // tapping header again while badged applies directly.
      if (hasUpdate && latest) { /* banner shown */ }
      if (chip) chip.disabled = false;
      if (headerBtn) headerBtn.disabled = false;
    }, function () {
      if (chip) chip.disabled = false;
      if (headerBtn) headerBtn.disabled = false;
    });
  }
  function schedule() {
    setTimeout(function () { check(false); schedule(); }, CHECK_MS);
  }

  function init() {
    registerSW();
    // Header Update button (visible in app header, like hasho/MHSI).
    headerBtn = document.getElementById('updateBtn');
    if (headerBtn) {
      headerLabel = headerBtn.querySelector('.update-label') || headerBtn;
      headerBtn.addEventListener('click', function () {
        if (latest && isNewer(latest.version, APP_VERSION)) applyUpdate(latest.version);
        else manualCheck();
      });
    }
    // Footer version chip (kept).
    chip = document.createElement('button');
    chip.type = 'button';
    chip.textContent = 'v' + APP_VERSION + ' \u00B7 Check for updates';
    chip.setAttribute('aria-label', 'Current version ' + APP_VERSION + '. Check for updates');
    chip.setAttribute('aria-live', 'polite');
    var footer = document.querySelector('footer.footer') || document.querySelector('footer');
    if (footer) {
      chip.style.cssText = 'background:rgba(17,24,39,.82);color:#fff;border:0;border-radius:999px;' +
        'padding:6px 12px;font:500 12px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;' +
        'cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25);max-width:100%;box-sizing:border-box;';
    } else {
      chip.style.cssText = 'position:fixed;right:calc(10px + env(safe-area-inset-right,0px));' +
        'bottom:calc(96px + env(safe-area-inset-bottom,0px));z-index:2147483645;' +
        'background:rgba(17,24,39,.82);color:#fff;border:0;border-radius:999px;' +
        'padding:6px 12px;font:500 12px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;' +
        'cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25);max-width:calc(100vw - 20px);box-sizing:border-box;';
    }
    chip.addEventListener('click', manualCheck);
    if (footer) footer.appendChild(chip); else document.body.appendChild(chip);
    // Post-restart toast.
    try {
      var target = sessionStorage.getItem('zaiqa-updated-to');
      if (target) {
        sessionStorage.removeItem('zaiqa-updated-to');
        sessionStorage.removeItem('zaiqa-update-hash');
        toast(isNewer(target, APP_VERSION)
          ? 'Update downloaded — tap Update to finish restarting'
          : 'Updated to v' + APP_VERSION + ' \u2713');
      }
    } catch (e) {}
    check(false);
    schedule();
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) check(false);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
