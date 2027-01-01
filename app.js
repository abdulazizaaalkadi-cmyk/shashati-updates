/* Vulture TV — works with Xtream Codes logins (server + username + password).
 * Runs on PC (served by Vulture TV.exe, which relays requests) and on LG webOS TVs (as a packaged app).
 * Netflix-style layout with "Who's watching?" profiles. Optional TMDB key adds artwork, descriptions and cast.
 * Written in ES2015 without async/await so it also runs on older TV browsers (webOS 4+). */
(function () {
  'use strict';

  var IS_TV = /Web0S|webOS/i.test(navigator.userAgent) || typeof window.PalmSystem !== 'undefined';
  var IS_PC = !IS_TV && /^https?:$/.test(location.protocol) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  // A native service bridge backs the USB library + dubbed-audio soundtracks. It exists on LG TVs
  // (webOS PalmServiceBridge) and on an Android host that provides the same shim; it is absent in the
  // browser and in the Windows host. This is a capability check, separate from IS_TV (which stays
  // webOS-only): a non-TV host that supplies the bridge can serve USB/dub too.
  var HAS_SVC = typeof window.PalmServiceBridge !== 'undefined';

  // Device persona. A non-webOS host (e.g. the Android host) can set window.VT_HOST before this
  // script to make the UI say its own name instead of "Windows". Every field is optional and the
  // defaults reproduce the current LG / Windows / Web behaviour exactly, so LG and Windows are unchanged.
  //   window.VT_HOST = { name:'Android TV', nameShort:'Android', nameAr:'تلفاز أندرويد', isTv:true, netPrompt:false };
  var HOST = window.VT_HOST || {};
  function devName()  { return HOST.name || (IS_TV ? 'LG TV' : IS_PC ? 'Windows PC' : 'Web'); }
  function devShort() { return HOST.nameShort || HOST.name || (IS_TV ? 'LG TV' : IS_PC ? 'Windows' : 'Web'); }
  function devIsTv()  { return (typeof HOST.isTv === 'boolean') ? HOST.isTv : IS_TV; }
  // The Windows-only "allow on your network" line: shown on the Windows build, hidden on TVs and on any named host (Android).
  function devNetPrompt() { return (typeof HOST.netPrompt === 'boolean') ? HOST.netPrompt : (!devIsTv() && !HOST.name); }

  var HLS_JS = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js';
  var MPEGTS_JS = 'https://cdn.jsdelivr.net/npm/mpegts.js@1.7.3/dist/mpegts.js';

  var S = { server: '', user: '', pass: '', demo: false, src: '', m3uId: '', info: null, fmt: 'm3u8', formats: [], cache: {}, view: '', tok: 0, lists: {}, lastCat: {}, sort: {}, profile: null };
  var ACT = {};
  var COLORS = ['#7c5cff', '#e50914', '#0071eb', '#f5c518', '#2fbf71', '#9b51e0', '#ff7a00', '#e91e8c', '#00b7c2'];

  var ICON = {
    usb: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v14"/><circle cx="12" cy="19.5" r="1.8"/><path d="M12 13l-4-3V7M12 11l4-3V5"/><rect x="6.6" y="5" width="2.8" height="2.4" rx=".4"/><circle cx="16" cy="4.2" r="1.3"/></svg>',
    lists: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h11M4 12h11M4 18h7M18 15v6M15 18h6"/></svg>',
    phone: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>',
    clock: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    play: '<svg class="ic" viewBox="0 0 24 24"><path d="M6 4.6v14.8a1 1 0 0 0 1.5.86l12.3-7.4a1 1 0 0 0 0-1.72L7.5 3.74A1 1 0 0 0 6 4.6z" fill="currentColor"/></svg>',
    info: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg>',
    plus: '<svg class="ic" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/></svg>',
    check: '<svg class="ic" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
    close: '<svg class="ic" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/></svg>',
    back: '<svg class="ic" viewBox="0 0 24 24"><path d="M19 12H5M11 5l-7 7 7 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
    search: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L20 20"/></svg>',
    chevron: '<svg class="ic" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
    restart: '<svg class="ic" viewBox="0 0 24 24"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4v4h4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
    pencil: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"><path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/></svg>',
    lock: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>',
    bell: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>',
    bellOn: '<svg class="ic" viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" fill="currentColor"/><path d="M10 20.5a2 2 0 0 0 4 0" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
    tv: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M8 2.5l4 3.5 4-3.5"/></svg>',
    grid: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/></svg>',
    caret: '<svg class="ic" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    fix: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h11a4 4 0 0 1 0 8"/><path d="M7 5L4 8l3 3"/><path d="M20 16H9"/><path d="M17 13l3 3-3 3"/></svg>',
    vlc: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M10.2 3h3.6l4.7 15.5H5.5z"/><path d="M8.3 10.5h7.4M7.1 14.5h9.8"/><path d="M3.5 18.5h17v2.5h-17z"/></svg>',
    backspace: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7z"/><path d="M12.5 9.5l5 5M17.5 9.5l-5 5"/></svg>',
    up: '<svg class="ic" viewBox="0 0 24 24"><path d="M6 15l6-6 6 6" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    down: '<svg class="ic" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    left: '<svg class="ic" viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    right: '<svg class="ic" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    tick: '<svg class="ic" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
    logout: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M9 16l-4-4 4-4M5 12h11"/></svg>',
    heart: '<svg class="ic" viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" fill="none"/></svg>',
    heartFill: '<svg class="ic" viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" fill="currentColor"/></svg>',
    star: '<svg class="ic" viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z" fill="currentColor"/></svg>',
    film: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5v5l4-2.5z" fill="currentColor"/></svg>',
    pause: '<svg class="ic" viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>',
    rew: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 7l-5 5 5 5M18 7l-5 5 5 5"/></svg>',
    fwd: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7l5 5-5 5M13 7l5 5-5 5"/></svg>'
  };
  var FACE = '<svg viewBox="0 0 100 100"><circle cx="33" cy="40" r="6.5" fill="#fff"/><circle cx="67" cy="40" r="6.5" fill="#fff"/><path d="M27 61 Q50 82 73 61" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round"/></svg>';

  // App-wide preferences (Settings), shared by all profiles on this device.
  var CFG = (function () {
    var d = { lang: 'en', gender: 'm', skipIntro: true, introLen: 90, autoNext: true, notify: true, startPage: 'home', intro: true };
    var had = false;
    try { var raw = localStorage.getItem('iptv.cfg'); had = !!raw; var s = JSON.parse(raw || '{}'); Object.keys(s).forEach(function (k) { d[k] = s[k]; }); } catch (e) {}
    // Vulture Red was removed (it matched Netflix Style); anyone on it, or on no theme yet, gets Netflix Style.
    // A brand-new device (nothing saved yet) starts on Vulture Blue.
    if (!d.theme || d.theme === 'vulture') d.theme = had ? 'netflix' : 'vblue';
    return d;
  })();
  function setCfg(k, v) { CFG[k] = v; save('cfg', CFG); }
  // Built-in keys for this home (house-keys.js). Sign-in details are never built in.
  var HOUSE = window.VT_HOUSE_KEYS || {};
  /* The app's name and your provider's name come from brand.js (the one place to change them for a rebrand).
     APP = this app; PROV = your IPTV provider (in "renew with …", "not on … yet"). The _AR forms go in Arabic text. */
  var BRAND = window.VT_BRAND || {};
  var APP = BRAND.name || 'Vulture TV', APP_AR = BRAND.nameAr || APP, PROV = BRAND.provider || 'Vulture TV', PROV_AR = BRAND.providerAr || PROV;
  var WORDMARK = BRAND.wordmark || APP.toUpperCase(), SHORT = BRAND.short || APP.split(' ')[0];
  // The logo text: the name in IBM Plex Sans Arabic Bold ("Vizta"); with a distinct Arabic form it's "Vizta | <ar>" with a green bar between.
  function wordmarkHTML() {
    var e = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    var h = '<span class="wm-en">' + e(WORDMARK) + '</span>';
    if (APP_AR && APP_AR !== APP) h += '<i class="wm-bar"></i><span class="wm-ar" lang="ar">' + e(APP_AR) + '</span>';
    return h;
  }
  try { document.title = APP; $$('.wordmark').forEach(function (el) { el.innerHTML = wordmarkHTML(); el.classList.add('duo'); }); } catch (e) {}
  // Dates follow the app language (Arabic month names, but ordinary 0-9 digits).
  var LOCALE = CFG.lang === 'ar' ? 'ar-u-nu-latn' : undefined;
  var QR_JS = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';

  /* ---------- helpers ---------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function enc(s) { return encodeURIComponent(s); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function px(u) { return IS_PC ? '/proxy?url=' + enc(u) : u; }
  function arr(d) {
    if (Array.isArray(d)) return d;
    if (d && typeof d === 'object') return Object.keys(d).map(function (k) { return d[k]; });
    return [];
  }
  function load(k, d) { try { var v = localStorage.getItem('iptv.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function save(k, v) { v = syncHook(k, v); try { localStorage.setItem('iptv.' + k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } backupSoon(k); }
  /* Google sync bookkeeping (see gdSync): a profile edited here gets the time of the edit (_at, so the newest edit wins
     on every TV), and a change to anything that syncs marks this TV as having news to upload. Not while merging. */
  var SYNC_IN = false;
  function syncHook(k, v) {
    if (SYNC_IN) return v;
    try {
      if (/^profiles\./.test(k) && Array.isArray(v)) {
        var old = JSON.parse(localStorage.getItem('iptv.' + k) || '[]') || [], by = {};
        old.forEach(function (p) { if (p && p.id) by[p.id] = p; });
        var clean = function (p) { var c = {}; Object.keys(p || {}).forEach(function (x) { if (x !== '_at') c[x] = p[x]; }); return JSON.stringify(c); };
        v.forEach(function (p) { if (p && !p.guest && clean(p) !== clean(by[p.id])) p._at = Date.now(); });
      }
      if (/^(profiles|resume|fav|seen|ulists|stats|myTeams|gone|goneP|shield|shieldOff)\./.test(k) && k.indexOf('#guest') < 0 && HOUSE.googleClient && localStorage.getItem('iptv.gdrive') && localStorage.getItem('iptv.gdrive') !== 'null') localStorage.setItem('iptv.gdDirty', String(Date.now()));
    } catch (e) {}
    return v;
  }

  /* ---------- backup (LG TV) ----------
     DATA SAFETY RULE: saved data must survive every update. Never rename or delete a saved key in an update;
     if a format changes, convert the old value when it's read (see CFG.theme) and keep the key.
     On the TV, everything except caches is also copied to a file by the background service (outside the
     app's install folder), and restored automatically if the app ever starts with empty storage.
     "iptv.bk" marks storage that has been checked against the backup, so signing out never brings back an old sign-in. */
  var APP_VERSION = '3.37.1';
  // Tell the updater which web-core version is actually running now (this may be a downloaded one).
  try { if (window.VT_UPD) { VT_UPD.running = window.VT_RUNNING_OTA || APP_VERSION; } } catch (e) {}
  var BK = { on: false, timer: 0, status: 'off', at: 0 };
  function isCacheKey(k) { return /^iptv\.(pk\.|tmdbArt|castPhotos|kidsCheck|kidsOk|espn\.)/.test(k); }
  function userData() {
    var o = {};
    try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('iptv.') === 0 && !isCacheKey(k)) o[k] = localStorage.getItem(k); }); } catch (e) {}
    return o;
  }
  function backupSoon(k) {
    if (!BK || !BK.on || isCacheKey('iptv.' + k)) return;
    clearTimeout(BK.timer); BK.timer = setTimeout(backupNow, 3000);
  }
  function backupNow() {
    try {
      var answered = false;
      // Keep the connection until the service answers (the TV can drop an unreferenced one before the reply).
      BK.bridge = lunaCall('backupSave', { data: userData(), savedAt: Date.now(), appVersion: APP_VERSION }, function (r) {
        answered = true;
        if (r && r.ok) { BK.status = 'ok'; BK.at = Date.now(); BK.outside = !!r.outside; BK.err = ''; }
        else { BK.status = 'fail'; BK.err = (r && ((r.errors || []).join('; ') || r.errorText)) || ''; }
      });
      setTimeout(function () { if (!answered) { BK.status = 'fail'; BK.err = 'the TV\'s background service didn\'t answer'; } }, 10000);
    } catch (e) { BK.status = 'fail'; BK.err = e.message; }
  }
  // What Settings → About shows for the backup.
  function backupText() {
    if (BK.status === 'ok') return 'Saved at ' + clock12(new Date(BK.at)) + (BK.outside ? '' : ' (kept until the app is removed)');
    if (BK.status === 'fail') return 'Couldn\'t save' + (BK.err ? ': ' + BK.err : '') + '. Your data is still kept through updates.';
    if (BK.status === 'off') return 'Starting…';
    return BK.status;
  }
  function backupStart(then) {
    if (!(IS_TV && typeof window.PalmServiceBridge !== 'undefined')) { then(); return; }
    var started = false, answered = false;
    // If the service is slow, start anyway, but without backups this time, so an empty start can never overwrite a good backup.
    var timer = setTimeout(function () { started = true; BK.status = 'Not available right now'; then(); }, 12000);
    try {
      LINK.bkBridge = lunaCall('backupLoad', {}, function (r) {
        if (answered) return; answered = true;
        var mine = userData();
        if (!mine['iptv.bk'] && !mine['iptv.login'] && r && r.found && r.data) {
          var n = 0;
          try { Object.keys(r.data).forEach(function (k) { if (k.indexOf('iptv.') === 0 && typeof r.data[k] === 'string') { localStorage.setItem(k, r.data[k]); n++; } }); } catch (e) {}
          if (n) { clearTimeout(timer); location.reload(); return; }
        }
        if (started) return;
        clearTimeout(timer); started = true;
        try { localStorage.setItem('iptv.bk', '1'); } catch (e) {}
        BK.on = true; backupNow();
        then();
      });
    } catch (e) { clearTimeout(timer); BK.status = 'Not available'; then(); }
  }
  function acctBase() { return S.demo ? 'demo' : S.src === 'm3u' ? 'm3u@' + S.m3uId : S.user + '@' + S.server; }
  function acct() { return acctBase() + (S.profile ? '#' + S.profile.id : ''); }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function fmtLeft(sec) {
    var m = Math.max(1, Math.round(sec / 60));
    return m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm left' : m + 'm left';
  }
  function fmtRuntime(min) {
    min = +min || 0; if (!min) return '';
    return (min >= 60 ? Math.floor(min / 60) + 'h ' : '') + (min % 60 ? (min % 60) + 'm' : '');
  }
  // 12-hour times everywhere ("9:40 PM", or "9:40 م" in Arabic).
  function clock12(d) {
    var h = d.getHours(), m = d.getMinutes(), pm = h >= 12;
    h = h % 12 || 12;
    return h + ':' + (m < 10 ? '0' : '') + m + ' ' + (CFG.lang === 'ar' ? (pm ? 'م' : 'ص') : (pm ? 'PM' : 'AM'));
  }
  function clock(ts) { return clock12(new Date(ts * 1000)); }
  function b64(s) {
    if (!s) return '';
    try { return decodeURIComponent(escape(atob(s))); } catch (e) { try { return atob(s); } catch (e2) { return s; } }
  }
  function initials(name) {
    var w = String(name || '?').replace(/[^\w\s؀-ۿ]/g, ' ').trim().split(/\s+/);
    return ((w[0] || '?').charAt(0) + (w[1] ? w[1].charAt(0) : '')).toUpperCase();
  }
  // IPTV titles often look like "EN - The Matrix (1999) [4K]"; this gets "The Matrix" + 1999.
  // Remembered per name: big libraries ask about the same 20,000+ titles many times (rows, matching, search).
  var CT_MEMO = {}, CT_N = 0;
  function cleanTitle(name) {
    var key = String(name || ''), c = CT_MEMO[key];
    if (c) return { title: c.title, year: c.year };
    if (++CT_N > 80000) { CT_MEMO = {}; CT_N = 1; }
    c = CT_MEMO[key] = cleanTitleRaw(key);
    return { title: c.title, year: c.year };
  }
  function cleanTitleRaw(name) {
    var s = String(name || ''), year = null;
    s = s.replace(/^\s*\|[^|]{1,8}\|\s*/, '').replace(/^\s*[\[(]?[A-Z]{2,4}[\])]?\s*[-:|•]\s+/, '');
    var m = s.match(/[\[(]((?:19|20)\d{2})[\])]/) || s.match(/\s((?:19|20)\d{2})\s*$/);
    if (m) year = m[1];
    s = s.replace(/[\[(][^\])]*[\])]/g, ' ')
      .replace(/\s(?:19|20)\d{2}\s*$/, ' ')
      .replace(/\b(4K|UHD|FHD|HDR10?|HDR|HEVC|H\.?265|x265|1080p|720p|2160p|MULTI[-\s]?SUBS?|VOSTFR|DUBBED|SUBBED)\b/gi, ' ')
      .replace(/[_]+/g, ' ').replace(/\s+[-|:]\s*$/, '').replace(/\s{2,}/g, ' ').trim();
    return { title: s || String(name || ''), year: year };
  }
  function qualityBadges(name) {
    var n = String(name || ''), b = [];
    if (/\b(4K|UHD|2160p)\b/i.test(n)) b.push('4K'); else if (/\b(FHD|1080p|HD)\b/.test(n)) b.push('HD');
    if (/\bHDR/i.test(n)) b.push('HDR');
    return b;
  }
  function withTimeout(p, ms, fallback) {
    return new Promise(function (ok) {
      var t = setTimeout(function () { ok(fallback); }, ms);
      p.then(function (v) { clearTimeout(t); ok(v); }, function () { clearTimeout(t); ok(fallback); });
    });
  }
  var toastTimer = 0;
  function toast(msg, ms) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, ms || 2800);
  }
  var scripts = {};
  function loadScript(src) {
    if (!scripts[src]) {
      scripts[src] = new Promise(function (ok, bad) {
        var s = document.createElement('script'); s.src = src; s.onload = ok;
        s.onerror = function () { delete scripts[src]; bad(new Error('script')); };
        document.head.appendChild(s);
      });
    }
    return scripts[src];
  }

  /* ---------- plain-language errors ---------- */
  function err(kind, extra) { var e = new Error(kind); e.kind = kind; if (extra) e.detail = extra; return e; }
  // Turns any failure into a title + a sentence anyone can act on.
  function explain(e) {
    var k = e && e.kind, st = e && e.status;
    if (k === 'relay') return { t: 'Can\'t connect to the TV server', m: e.detail };
    if (k === 'timeout') return { t: 'The TV server isn\'t answering', m: 'It may be busy or down right now. Wait a minute and try again. If it keeps happening, check your internet connection.' };
    if (k === 'offline') return { t: 'No connection', m: 'Check that this device is connected to the internet, then try again.' };
    if (k === 'notserver') return { t: 'That address isn\'t a TV server', m: 'Double-check the Server URL. It usually looks like http://something.com:8080 — your provider sends it with your username and password.' };
    if (k === 'badlogin') return { t: 'Wrong username or password', m: 'Check them against the details ' + PROV + ' sent you. They are case-sensitive, so watch for capital letters and extra spaces.' };
    if (k === 'expired') return { t: 'Your subscription has ended', m: 'Renew it with ' + PROV + ' to keep watching. Once it\'s renewed, sign in again with the same details.' };
    if (k === 'disabled') return { t: 'This account is turned off', m: 'The provider has paused or blocked this account. Contact ' + PROV + ' to sort it out.' };
    if (st === 401 || st === 403) return { t: 'The server said no', m: 'Your account may be blocked, expired, or already in use on too many devices. Close ' + APP + ' on other devices and try again.' };
    if (st === 404) return { t: 'That address doesn\'t look right', m: 'The server exists, but this isn\'t the right address for the TV service. Check the Server URL with your provider.' };
    if (st >= 500) return { t: 'The TV server is having problems', m: 'This is on the provider\'s side. Try again in a few minutes.' };
    if (k === 'script') return { t: 'Couldn\'t load the video player', m: 'Check your internet connection, then try again.' };
    return { t: 'Something went wrong', m: (e && e.message && e.message.length < 200 ? e.message + ' ' : '') + 'Try again in a moment.' };
  }
  function errHTML(e, retryAct) {
    var x = explain(e);
    return '<div class="errbox"><div class="ei">!</div><div><h4>' + esc(x.t) + '</h4><p>' + esc(x.m) + '</p>' +
      (retryAct ? '<button class="f btn white" data-act="' + retryAct + '">Try Again</button>' : '') + '</div></div>';
  }

  function fetchJson(url, ms, headers, body) {
    return new Promise(function (ok, bad) {
      var done = false;
      var timer = setTimeout(function () { done = true; bad(err('timeout')); }, ms || 25000);
      var opts = {};
      if (headers) opts.headers = headers;
      if (body) { opts.method = 'POST'; opts.body = body; }
      fetch(url, opts).then(function (r) {
        if (!r.ok) {
          // A 502 from the PC relay carries a plain-English reason.
          return r.text().catch(function () { return ''; }).then(function (body) {
            var e = r.status === 502 && IS_PC && body && body.length < 300 ? err('relay', body) : new Error('HTTP ' + r.status);
            e.status = r.status; throw e;
          });
        }
        return r.text();
      }).then(function (t) {
        if (done) return; clearTimeout(timer);
        try { ok(t ? JSON.parse(t) : null); } catch (e) { var pe = err('notserver'); pe.parse = true; bad(pe); }
      }).catch(function (e) {
        if (done) return; clearTimeout(timer);
        bad(e && (e.status || e.kind) ? e : err(navigator.onLine === false ? 'offline' : IS_PC ? 'offline' : 'notserver'));
      });
    });
  }

  /* ---------- Xtream Codes API ---------- */
  function api(action, extra, nocache) {
    // Your own USB titles (personal library) are answered here, never sent to the provider.
    var cat = extra && extra.category_id;
    if (cat === 'usb-mov' || cat === 'usb-ser') {
      // Never sent to the provider; empty when the library is off or in a kids profile.
      if (!plOn()) return Promise.resolve([]);
      if (!PL.built) { var old = load('plib', null); if (old && old.items) plBuild(old.items, {}); }
      return plReady().then(function () { return cat === 'usb-mov' ? PL.movies.slice() : PL.shows.slice(); });
    }
    if (plOn() && !PL.built) { var old2 = load('plib', null); if (old2 && old2.items) plBuild(old2.items, {}); }
    if (action === 'get_series_info' && extra && /^usb/.test(String(extra.series_id))) {
      var sr = PL.shows.filter(function (s) { return s.series_id === extra.series_id; })[0];
      return Promise.resolve(sr ? plSeriesInfo(sr) : { info: {}, episodes: {} });
    }
    if (action === 'get_vod_info' && extra && /^usb/.test(String(extra.vod_id))) return Promise.resolve({ info: {}, movie_data: {} });
    var p = isKids() && KIDS_ACTIONS[action] ? kidsApi(action, extra || {}, nocache) : rawApi(action, extra, nocache);
    if (action === 'get_series') return p.then(mergeSubDub).then(function (l) { return cat ? l : plInto(arr(l), 'tv'); });
    if (action === 'get_vod_streams') return p.then(mergeMovieDubs).then(function (l) { return cat ? l : plInto(arr(l), 'movie'); });
    if (action === 'get_vod_categories' || action === 'get_series_categories') return p.then(function (c) { return arr(c).concat(plCats(action === 'get_series_categories' ? 'tv' : 'movie')); });
    return p;
  }
  /* Movies listed twice, the original and a dubbed copy ("Frozen" and "Frozen مدبلج", or a "Dubbed Movies" category),
     show as one movie. Its page and the player's Audio panel switch between the original and the dub; each profile's
     choice is remembered (movieLang.<acct>). Copies with only an Arabic title can't be matched by name and stay apart. */
  var MV_DUB = /مدبلج|دبلجة|\bdub(bed)?\b|\bdoblad[oa]\b|\bVF\b/i;
  function mvBase(name) {
    return normT(String(name || '').replace(new RegExp(MV_DUB.source, 'gi'), ' ').replace(/\b(arabic|english|eng)\b|عربي|انجليزي|إنجليزي/gi, ' ').replace(/[\[\]()|]/g, ' '));
  }
  function mvDubLang(name, cat) { var s = String(name || '') + ' ' + String(cat || ''); return !MV_DUB.test(s) ? '' : /arab|عرب|مدبلج|دبلجة/i.test(s) ? 'Arabic' : 'Dubbed'; }
  function mergeMovieDubs(d) {
    var list = arr(d);
    if (!list.length) return Promise.resolve(d);
    var pref = load('movieLang.' + acct(), '') === 'dub' ? 'dub' : 'orig';
    if (d && d.__mvm && d.__mvm.pref === pref) return Promise.resolve(d.__mvm.out);
    return rawApi('get_vod_categories').then(function (c) { return c; }, function () { return []; }).then(function (cr) {
      var cats = {}; arr(cr).forEach(function (c) { cats[String(c.category_id)] = c.category_name; });
      // Only titles that could have a pair are looked at closely (the dubbed ones, then originals with the same name).
      var dubs = {}, any = false;
      list.forEach(function (m, i) {
        var lang = mvDubLang(m.name, cats[String(m.category_id)]); if (!lang) return;
        var k = mvBase(m.name) + '|' + (cleanTitle(m.name).year || ''); if (k.charAt(0) === '|') return;
        if (!dubs[k]) { dubs[k] = { i: i, m: m, lang: lang }; any = true; }
      });
      if (!any) return keep(list);
      var drop = {};
      list.forEach(function (m, i) {
        if (mvDubLang(m.name, cats[String(m.category_id)])) return;
        var y = cleanTitle(m.name).year || '', b = mvBase(m.name), x = dubs[b + '|' + y] || (!y ? null : dubs[b + '|']);
        if (!x || x.used) return;
        x.used = true;
        var alt = { orig: m, dub: x.m, lang: x.lang };
        m._alt = alt; x.m._alt = alt;
        if (pref === 'dub') drop[i] = 1; else drop[x.i] = 1;
      });
      return keep(list.filter(function (m, i) { return !drop[i]; }));
    });
    function keep(out) { try { Object.defineProperty(d, '__mvm', { value: { pref: pref, out: out }, configurable: true, writable: true }); } catch (e) {} return out; }
  }
  function mvLangLabel(alt, v) { return v === 'dub' ? (alt.lang === 'Arabic' ? 'Arabic (dubbed)' : 'Dubbed') : 'Original language'; }
  /* When the provider lists an anime twice ("Naruto (Sub)" and "Naruto (Dub)", or in "Anime Subbed" and "Anime Dubbed"
     categories), every list shows it once: the version the profile prefers (Sub if no choice yet). The other version is
     reached with the Sub | Dub switch on the show page and in the player (findVersions reads the unmerged list). */
  function mergeSubDub(d) {
    var list = arr(d);
    if (!list.length) return Promise.resolve(d);
    var pref = load('animePref.' + acct(), '') || 'sub';
    if (d && d.__sdm && d.__sdm.pref === pref) return Promise.resolve(d.__sdm.out);
    return rawApi('get_series_categories').then(function (c) { return c; }, function () { return []; }).then(function (cr) {
      var cats = {}; arr(cr).forEach(function (c) { cats[String(c.category_id)] = c.category_name; });
      var groups = {}, marked = [], alias = {};
      list.forEach(function (x, i) { var k = sdKind(x.name, cats[String(x.category_id)]); if (k) marked.push({ x: x, i: i, k: k }); });
      // Names from AniList already looked up (when a show was opened) join versions with different names,
      // e.g. "Shingeki no Kyojin (Sub)" and "Attack on Titan (Dub)". Nothing is fetched here.
      marked.forEach(function (v) {
        var c = pkCache('al2.' + plainAnimeTitle(v.x.name).toLowerCase() + '|' + (cleanTitle(v.x.name).year || ''), 30), m = c && c.m;
        if (m && m.id) m.names.forEach(function (n) { alias[n] = 'al' + m.id; });
      });
      marked.forEach(function (v) {
        var x = v.x, i = v.i, k = v.k, b = sdBase(x.name); if (!b) return;
        var key = alias[b] || (b + '|' + (cleanTitle(x.name).year || ''));
        (groups[key] = groups[key] || []).push({ i: i, k: k });
      });
      var drop = {};
      Object.keys(groups).forEach(function (key) {
        var g = groups[key];
        var has = function (k) { return g.some(function (v) { return v.k === k; }); };
        if (!has('sub') || !has('dub')) return;   // only one kind: nothing to merge
        var keep = g.filter(function (v) { return v.k === pref; })[0] || g[0];
        g.forEach(function (v) { if (v !== keep) drop[v.i] = 1; });
      });
      var out = list.filter(function (x, i) { return !drop[i]; });
      try { Object.defineProperty(d, '__sdm', { value: { pref: pref, out: out }, configurable: true, writable: true }); } catch (e) {}
      return out;
    });
  }
  function rawApi(action, extra, nocache) {
    if (S.demo) return Promise.resolve(Demo.api(action, extra || {}));
    if (S.src === 'm3u') return Promise.resolve(m3uApi(action, extra || {}));
    var q = 'username=' + enc(S.user) + '&password=' + enc(S.pass);
    if (action) q += '&action=' + action;
    if (extra) Object.keys(extra).forEach(function (k) { q += '&' + k + '=' + enc(extra[k]); });
    var url = S.server + '/player_api.php?' + q;
    if (!nocache && S.cache[url]) return Promise.resolve(S.cache[url]);
    return fetchJson(px(url)).then(function (d) { if (!nocache) S.cache[url] = d; return d; });
  }
  function base(kind) { return S.server + '/' + kind + '/' + enc(S.user) + '/' + enc(S.pass) + '/'; }
  function liveUrl(ch, fmt) { return ch._url || base('live') + ch.stream_id + '.' + (fmt || S.fmt); }
  function movieUrl(m) { return m._url || base('movie') + m.stream_id + '.' + (m.container_extension || 'mp4'); }
  function epUrl(ep) { return ep._url || base('series') + ep.id + '.' + (ep.container_extension || 'mp4'); }

  /* ---------- Playlist (M3U) provider ----------
     A second kind of sign-in for providers that give a playlist link instead of an Xtream login. The playlist is
     parsed into the same shapes the Xtream API returns (see Demo.api), so the whole app — rows, search, My List,
     the player, kids filtering, USB dubs — works with no other change. The playlist and TV guide live in memory
     only, never in localStorage, so they can't fill the quota that your sign-in, profiles and history rely on. */
  var M3U = null;
  function fetchText(url, ms) {
    return new Promise(function (ok, bad) {
      var done = false, timer = setTimeout(function () { done = true; bad(err('timeout')); }, ms || 45000);
      fetch(px(url), { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      }).then(function (t) { if (done) return; clearTimeout(timer); ok(t); })
        .catch(function (e) { if (done) return; clearTimeout(timer); bad(err(navigator.onLine === false ? 'offline' : 'notserver')); });
    });
  }
  function hashNum(s) { // stable positive 31-bit id from a string (same input, same id across playlist refreshes)
    var h = 0x811c9dc5 >>> 0; s = String(s);
    for (var i = 0; i < s.length; i++) { h = (h ^ s.charCodeAt(i)) >>> 0; h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
    return (h & 0x7fffffff) || 1;
  }
  function uniqNum(seen, s) { var n = hashNum(s); while (seen[n]) { n = n >= 0x7ffffffe ? 1 : n + 1; } seen[n] = 1; return n; }
  function b64enc(s) { try { return btoa(unescape(encodeURIComponent(String(s)))); } catch (e) { return ''; } }
  var EXT_VOD = /\.(mp4|mkv|avi|mov|flv|wmv|m4v|mpg|mpeg|webm|ogv|3gp)(\?|$)/i;
  var RE_SE = /(?:^|[^a-z0-9])s\s*(\d{1,3})\s*[ex]\s*(\d{1,4})(?:[^0-9]|$)/i;   // S01E02, s1 e2, s01x02
  var RE_SE2 = /(?:^|[^a-z0-9])(\d{1,2})\s*x\s*(\d{1,3})(?:[^0-9]|$)/i;         // 1x02
  function mAttr(line, name) {
    var m = new RegExp(name + '="([^"]*)"', 'i').exec(line); if (m) return m[1];
    m = new RegExp(name + "='([^']*)'", 'i').exec(line); return m ? m[1] : '';
  }
  function seKind(name) {
    var s = ' ' + String(name) + ' ', m = RE_SE.exec(s) || RE_SE2.exec(s);
    if (m) return { s: +m[1], e: +m[2] };
    var ae = /الحلقة\s*(\d{1,4})/.exec(name);   // Arabic "episode N"
    if (ae) { var as = /الموسم\s*(\d{1,3})/.exec(name); return { s: as ? +as[1] : 1, e: +ae[1] }; }
    return null;
  }
  function extOf(url) { var m = EXT_VOD.exec(String(url).split('?')[0]); return (m ? m[1] : 'mp4').toLowerCase(); }
  function mKind(name, url, group) {
    var path = String(url).split('?')[0];
    if (/\/series\//i.test(path)) return 'series';
    if (/\/movie\/|\/vod\//i.test(path)) return seKind(name) ? 'series' : 'movie';
    if (/\/live\//i.test(path)) return 'live';
    var vod = EXT_VOD.test(path);
    if (vod && seKind(name)) return 'series';
    if (vod) return /ser(ie|i)|مسلسل|مسلسلات/i.test(String(group || '')) ? 'series' : 'movie';
    return 'live';
  }
  function showBase(name) {
    return String(name).replace(RE_SE, ' ').replace(RE_SE2, ' ')
      .replace(/(?:الموسم|الحلقة)\s*\d{1,4}/g, ' ')
      .replace(/\b(s\d{1,3}|season\s*\d{1,3})\b/ig, ' ')
      .replace(/[\[\(][^\]\)]*[\]\)]/g, ' ')
      .replace(/\b(FHD|UHD|HD|SD|4K|VF|VOSTFR|MULTI|VO)\b/ig, ' ')
      .replace(/[._|]+/g, ' ').replace(/\s*-\s*$/, '').replace(/\s+/g, ' ').trim() || String(name);
  }
  // Parses the playlist incrementally, yielding to the UI every few thousand lines so a huge list can't freeze a TV.
  function m3uBuild(text, cb) {
    var lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    var liveSeen = {}, movSeen = {}, epSeen = {};
    var live = [], movies = [], shows = {}, liveCats = {}, movCats = {}, srCats = {};
    var sidToEpg = {}, cur = null, i = 0, liveNum = 0, defEpg = '';
    var h = /(?:url-tvg|x-tvg-url)="([^"]+)"/i.exec(lines[0] || ''); if (h) defEpg = h[1].split(',')[0].trim();
    function catId(map, name, pre) { name = (name || '').trim() || arOr('General', 'عام'); var id = pre + hashNum(name); if (!map[id]) map[id] = name; return id; }
    function step() {
      var n = 0;
      for (; i < lines.length && n < 4000; i++, n++) {
        var ln = lines[i]; if (!ln) continue;
        if (ln.charAt(0) === '#') {
          if (/^#EXTINF/i.test(ln)) {
            var mm = /^#EXTINF:(?:"[^"]*"|[^",])*,(.*)$/.exec(ln);
            var nm = (mm ? mm[1] : ln.replace(/^#EXTINF:[^,]*,/, '')).trim();
            cur = { name: nm || mAttr(ln, 'tvg-name') || arOr('Unknown', 'بدون اسم'), logo: mAttr(ln, 'tvg-logo'), group: mAttr(ln, 'group-title'), tvg: mAttr(ln, 'tvg-id') };
          } else if (/^#EXTGRP/i.test(ln) && cur && !cur.group) { cur.group = ln.replace(/^#EXTGRP:\s*/i, '').trim(); }
          continue;
        }
        var url = ln.trim(); if (!url || !cur || !/^https?:\/\//i.test(url)) { cur = null; continue; }
        var it = cur; cur = null;
        var k = mKind(it.name, url, it.group);
        if (k === 'live') {
          var sid = uniqNum(liveSeen, url);
          var ch = { num: ++liveNum, name: it.name, stream_id: sid, stream_icon: it.logo, category_id: catId(liveCats, it.group, 'lc'), _url: url };
          if (it.tvg) sidToEpg[sid] = it.tvg;
          live.push(ch);
        } else if (k === 'movie') {
          movies.push({ name: it.name, stream_id: uniqNum(movSeen, url), stream_icon: it.logo, category_id: catId(movCats, it.group, 'mc'), container_extension: extOf(url), _url: url, added: 0, rating: '' });
        } else {
          var bk = showBase(it.name) + '|' + (it.group || ''), sh = shows[bk];
          if (!sh) sh = shows[bk] = { name: showBase(it.name), series_id: hashNum('sr' + bk), cover: it.logo, category_id: catId(srCats, it.group, 'sc'), episodes: {} };
          var se = seKind(it.name), sx = se ? (se.s || 1) : 1, arrS = sh.episodes[sx] = sh.episodes[sx] || [];
          arrS.push({ id: uniqNum(epSeen, url), episode_num: se ? se.e : arrS.length + 1, title: it.name, container_extension: extOf(url), _url: url, info: { movie_image: it.logo, plot: '' } });
          if (!sh.cover && it.logo) sh.cover = it.logo;
        }
      }
      if (i < lines.length) { setTimeout(step, 0); return; }
      finish();
    }
    function finish() {
      var seriesList = [], byId = {};
      Object.keys(shows).forEach(function (k) {
        var sh = shows[k];
        Object.keys(sh.episodes).forEach(function (s) { sh.episodes[s].sort(function (a, b) { return a.episode_num - b.episode_num; }); });
        byId[sh.series_id] = sh;
        seriesList.push({ name: sh.name, series_id: sh.series_id, cover: sh.cover, category_id: sh.category_id, rating: '' });
      });
      function cats(map) { return Object.keys(map).map(function (id) { return { category_id: id, category_name: map[id] }; }); }
      cb({ live: live, movies: movies, showsById: byId, seriesList: seriesList, liveCats: cats(liveCats), movieCats: cats(movCats), seriesCats: cats(srCats), sidToEpg: sidToEpg, epgById: {}, defEpg: defEpg });
    }
    step();
  }
  function mFind(list, key, val) { for (var i = 0; i < list.length; i++) if (String(list[i][key]) === String(val)) return list[i]; return null; }
  function m3uApi(action, x) {
    var M = M3U; if (!M) return action === '' ? { user_info: { auth: 0 } } : [];
    switch (action) {
      case '': return { user_info: { auth: 1, status: 'Active', username: 'playlist', exp_date: '', max_connections: '', active_cons: '0', allowed_output_formats: ['m3u8', 'ts'] }, server_info: {} };
      case 'get_live_categories': return M.liveCats.slice();
      case 'get_live_streams': return x.category_id ? M.live.filter(function (c) { return c.category_id === x.category_id; }) : M.live.slice();
      case 'get_vod_categories': return M.movieCats.slice();
      case 'get_vod_streams': return x.category_id ? M.movies.filter(function (m) { return m.category_id === x.category_id; }) : M.movies.slice();
      case 'get_vod_info':
        var mv = mFind(M.movies, 'stream_id', x.vod_id) || {};
        return { info: { plot: '', releasedate: '', genre: '', duration: '', rating: mv.rating || '', director: '', cast: '' }, movie_data: { container_extension: mv.container_extension || 'mp4' } };
      case 'get_series_categories': return M.seriesCats.slice();
      case 'get_series': return x.category_id ? M.seriesList.filter(function (s) { return s.category_id === x.category_id; }) : M.seriesList.slice();
      case 'get_series_info':
        var sh = M.showsById[x.series_id];
        return sh ? { info: { plot: '', genre: '', cover: sh.cover }, episodes: sh.episodes } : { info: {}, episodes: {} };
      case 'get_short_epg':
        var tv = M.sidToEpg[x.stream_id], list = (tv && M.epgById[String(tv).toLowerCase()]) || [], now = Math.floor(Date.now() / 1000);
        return { epg_listings: list.filter(function (e) { return e.stop_timestamp > now; }).slice(0, x.limit || 4) };
    }
    return [];
  }
  function xtvTime(s) {
    var m = /^\s*(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/.exec(String(s || '')); if (!m) return 0;
    var d = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    if (m[7]) { var sign = m[7].charAt(0) === '-' ? 1 : -1, oh = +m[7].slice(1, 3), om = +m[7].slice(3, 5); d += sign * (oh * 60 + om) * 60000; }
    return Math.floor(d / 1000);
  }
  function xmlUnesc(s) {
    return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(+n); }).replace(/&#x([0-9a-f]+);/ig, function (_, n) { return String.fromCharCode(parseInt(n, 16)); }).replace(/&amp;/g, '&');
  }
  // Fills M.epgById from an XMLTV guide (only this playlist's channels, a short window), in small
  // batches with setTimeout between them so a big guide can't freeze a TV. Channel ids match case-insensitively.
  function parseXmltv(M, xml, done) {
    done = done || function () {};
    if (!xml || xml.length > 25000000) return done();
    var want = {}, any = false;
    Object.keys(M.sidToEpg).forEach(function (k) { want[String(M.sidToEpg[k]).toLowerCase()] = 1; any = true; });
    if (!any) return done();
    var lo = Math.floor(Date.now() / 1000) - 6 * 3600, hi = Math.floor(Date.now() / 1000) + 36 * 3600;
    var re = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/gi, by = M.epgById;
    function chunk() {
      var n = 0, m;
      try {
        while (n < 3000 && (m = re.exec(xml))) {
          n++;
          var at = m[1], ch = (/channel="([^"]*)"/i.exec(at) || /channel='([^']*)'/i.exec(at) || [])[1];
          if (!ch) continue; ch = ch.toLowerCase(); if (!want[ch]) continue;
          var st = xtvTime((/start="([^"]*)"/i.exec(at) || [])[1]), sp = xtvTime((/stop="([^"]*)"/i.exec(at) || [])[1]);
          if (!st || !sp || sp < lo || st > hi) continue;
          var t = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(m[2]) || [])[1] || '';
          (by[ch] = by[ch] || []).push({ title: b64enc(xmlUnesc(t).trim()), start_timestamp: st, stop_timestamp: sp });
        }
      } catch (e) { m = null; }
      if (m) { setTimeout(chunk, 0); return; }
      Object.keys(by).forEach(function (c) { by[c].sort(function (a, b) { return a.start_timestamp - b.start_timestamp; }); });
      done();
    }
    chunk();
  }
  function m3uLoadEpg(M, cb) {
    var url = M.defEpg;
    if (!url || /\.gz($|\?)/i.test(url)) { cb && cb(); return; } // gzipped guides aren't decoded in-browser
    fetchText(url, 60000).then(function (xml) { parseXmltv(M, xml, cb); }, function () { cb && cb(); });
  }
  // A pasted Xtream get.php / player_api link → the real Xtream login (keeps movies, series and the full TV guide).
  function xtreamFromLink(u) {
    u = String(u).trim(); if (!/^https?:\/\//i.test(u)) u = 'http://' + u;   // tolerate a scheme-less paste
    var m = /^(https?:\/\/.+?)\/(?:get|player_api|panel_api)\.php\?(.+)$/i.exec(u); if (!m) return null;  // .+? keeps any path prefix in the server
    var host = m[1], user = '', pass = '';
    m[2].split('&').forEach(function (p) {
      var i = p.indexOf('='), k = (i < 0 ? p : p.slice(0, i)).toLowerCase(), raw = (i < 0 ? '' : p.slice(i + 1)).replace(/\+/g, ' '), v;
      try { v = decodeURIComponent(raw); } catch (e) { v = raw; }   // a stray % must not kill the sign-in
      if (k === 'username') user = v; else if (k === 'password') pass = v;
    });
    return user && pass ? { server: host, user: user, pass: pass } : null;
  }
  function signInM3U(url, epg) {
    url = String(url || '').trim(); if (url && !/^https?:\/\//i.test(url)) url = 'http://' + url;
    epg = epg ? String(epg).trim() : '';
    S.demo = false; S.src = 'm3u'; S.server = ''; S.user = ''; S.pass = ''; S.cache = {}; M3U = null;
    S.m3uId = hashNum(url) + '';
    return fetchText(url, 45000).then(function (text) {
      if (!/#EXTM3U/i.test(text) && !/#EXTINF/i.test(text)) throw err('notserver');
      return new Promise(function (ok) { m3uBuild(text, ok); });
    }).then(function (M) {
      if (!M.live.length && !M.movies.length && !M.seriesList.length) throw err('notserver');
      M3U = M; M3U.url = url; if (epg) M3U.defEpg = epg;
      S.info = m3uApi(''); S.formats = ['m3u8', 'ts']; S.fmt = 'm3u8';
      save('login', { src: 'm3u', url: url, epg: epg });
      m3uLoadEpg(M3U, function () { EPG.cache = {}; }); // TV guide loads in the background; clear the "on now" cache when it arrives
      showProfiles();
    });
  }

  /* ---------- subscription days left ---------- */
  function daysLeft() {
    var e = +((S.info && S.info.user_info && S.info.user_info.exp_date) || 0);
    if (!e) return null;
    return Math.ceil((e * 1000 - Date.now()) / 86400000);
  }
  function daysText(d) {
    if (d === null) return 'No end date';
    if (d < 0) return 'Expired';
    if (d === 0) return 'Ends today';
    return d === 1 ? '1 day left' : d + ' days left';
  }
  function daysClass(d) { return d === null ? 'good' : d <= 2 ? 'bad' : d <= 7 ? 'warn' : 'good'; }
  function expDate() {
    var e = +((S.info && S.info.user_info && S.info.user_info.exp_date) || 0);
    return e ? new Date(e * 1000).toLocaleDateString(LOCALE, { year: 'numeric', month: 'long', day: 'numeric' }) : 'Never';
  }
  function updateDays() {
    var d = daysLeft(), el = $('#daysLeft');
    el.hidden = d === null;
    el.textContent = daysText(d);
    // Just shows the days left: it isn't a button (nothing opens when you move past or press it).
    el.className = 'navb days' + (d !== null && d <= 2 ? ' bad' : d !== null && d <= 7 ? ' warn' : '');
    el.title = 'Subscription ends ' + expDate();
  }
  function daysBanner() {
    var d = daysLeft();
    if (d === null || d > 7) return '';
    return '<div class="banner' + (d <= 2 ? ' bad' : '') + '"><b>' + (d <= 0 ? 'Your subscription ends today.' : 'Your subscription ends in ' + d + (d === 1 ? ' day.' : ' days.')) + '</b> Renew with ' + PROV + ' before ' + esc(expDate()) + ' to keep watching.</div>';
  }

  /* ---------- TMDB (optional artwork, descriptions, cast) ---------- */
  var TM = {
    mem: {},
    // A key pasted on this device wins; otherwise the home's built-in key (house-keys.js).
    key: function () { return load('tmdbKey', '') || HOUSE.tmdb || ''; },
    img: function (p, size) { return p ? 'https://image.tmdb.org/t/p/' + size + p : ''; },
    // lang: optional; genre rows ask in English so titles match the provider's names.
    get: function (path, params, lang) {
      var key = TM.key(); if (!key) return Promise.reject(new Error('no key'));
      var bearer = key.length > 60;
      var url = 'https://api.themoviedb.org/3/' + path + '?language=' + (lang || (CFG.lang === 'ar' ? 'ar-SA' : 'en-US')) + (bearer ? '' : '&api_key=' + enc(key)) + (params || '');
      if (TM.mem[url]) return Promise.resolve(TM.mem[url]);
      return fetchJson(url, 10000, bearer ? { Authorization: 'Bearer ' + key } : null).then(function (d) { TM.mem[url] = d; return d; });
    },
    // Only accept a search result whose title really matches (and whose year matches, when we know it).
    // No match is better than the wrong show.
    search: function (kind, name) {
      var c = cleanTitle(name);
      var yp = c.year ? (kind === 'movie' ? '&year=' : '&first_air_date_year=') + c.year : '';
      var pick = function (d) { return bestMatch(d && d.results, name, kind); };
      return TM.get('search/' + kind, '&query=' + enc(c.title) + yp).then(function (d) {
        var r = pick(d);
        if (r || !yp) return r;
        return TM.get('search/' + kind, '&query=' + enc(c.title)).then(pick);
      });
    },
    details: function (kind, item, info) {
      if (!TM.key()) return Promise.resolve(null);
      // TV: external_ids gives the IMDb id, so TVMaze (exact air times) finds exactly the same show.
      var extra = kind === 'movie' ? 'credits,images' : 'aggregate_credits,images,external_ids';
      // Kids profiles also need the age ratings.
      if (isKids()) extra += kind === 'movie' ? ',release_dates' : ',content_ratings';
      var fetchId = function (tid) { return TM.get(kind + '/' + tid, '&append_to_response=' + extra + '&include_image_language=' + (CFG.lang === 'ar' ? 'ar,en,null' : 'en,null')); };
      var bySearch = function () { return TM.search(kind, item.name).then(function (r) { return r ? fetchId(r.id) : null; }); };
      // Providers often attach a TMDB id, but it's sometimes wrong (or for the wrong kind of title),
      // so it's only trusted if the title matches; otherwise we search by name.
      var id = (info && (info.tmdb_id || info.tmdb)) || item.tmdb || item.tmdb_id;
      // A match you chose yourself (Fix Match on a USB title, or Change Match on the Artwork page) is always trusted.
      var pk = artPick(kind, item.name);
      if (pk && pk.id) return fetchId(pk.id).catch(function () { return null; });
      if (item._tmFixed && id) return fetchId(id).catch(function () { return null; });
      var p = id && /^\d+$/.test(String(id))
        ? fetchId(id).then(function (t) { return t && titleMatches(t, item.name, kind) ? t : bySearch(); }, bySearch)
        : bySearch();
      return p.catch(function () { return null; });
    },
    season: function (tvId, n) { return TM.get('tv/' + tvId + '/season/' + n).catch(function () { return null; }); }
  };
  /* Title matching for TMDB: "EN - Dexter: Resurrection (2025)" should match "Dexter: Resurrection", not another show. */
  var NT_MEMO = {}, NT_N = 0;
  function normT(s) {
    var key = String(s || ''), v = NT_MEMO[key];
    if (v !== undefined) return v;
    if (++NT_N > 80000) { NT_MEMO = {}; NT_N = 1; }
    return NT_MEMO[key] = cleanTitle(key).title.toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9؀-ۿ]+/g, ' ')
      .replace(/\b(the|a|an|season|series)\b/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function sameTitle(a, b) {
    a = normT(a); b = normT(b);
    if (!a || !b) return false;
    if (a === b) return true;
    var A = a.split(' '), B = b.split(' ');
    var hit = A.filter(function (w) { return B.indexOf(w) >= 0; }).length;
    // Most words in common (and the shorter name fully contained) counts as the same title.
    return hit / Math.max(A.length, B.length) >= 0.75 || (hit === Math.min(A.length, B.length) && hit >= 2);
  }
  function titleMatches(t, name, kind) {
    if (!t) return false;
    var names = [t.title, t.name, t.original_title, t.original_name].filter(Boolean);
    if (!names.some(function (n) { return sameTitle(n, name); })) return false;
    var y = cleanTitle(name).year, ty = String(t.release_date || t.first_air_date || '').slice(0, 4);
    return !y || !ty || Math.abs(+y - +ty) <= 1;
  }
  function bestMatch(results, name, kind) {
    var ok = (results || []).filter(function (r) { return titleMatches(r, name, kind); });
    // Prefer exact titles, then the most popular.
    ok.sort(function (a, b) {
      var ea = normT(a.title || a.name) === normT(name) ? 1 : 0, eb = normT(b.title || b.name) === normT(name) ? 1 : 0;
      return eb - ea || (b.popularity || 0) - (a.popularity || 0);
    });
    return ok[0] || null;
  }
  function pickLogo(images) {
    // Title logo in the app language first (Arabic logos exist for many films), then English.
    var pref = CFG.lang === 'ar' ? ['ar', 'en'] : ['en'];
    var l = (images && images.logos || []).filter(function (x) { return pref.indexOf(x.iso_639_1) >= 0 || !x.iso_639_1; });
    l.sort(function (a, b) { return (pref.indexOf(a.iso_639_1) + 1 || 9) - (pref.indexOf(b.iso_639_1) + 1 || 9) || (b.vote_average || 0) - (a.vote_average || 0); });
    return l[0] ? TM.img(l[0].file_path, 'w500') : '';
  }
  function tmdbCast(list) {
    return (list || []).slice(0, 16).map(function (c) {
      return { name: c.name, role: c.character || (c.roles && c.roles[0] && c.roles[0].character) || '', photo: TM.img(c.profile_path, 'w185') };
    });
  }
  function providerCast(str) {
    return String(str || '').split(/\s*,\s*/).filter(Boolean).slice(0, 16).map(function (n) { return { name: n, role: '', photo: '' }; });
  }
  // Is this mostly Arabic script?
  function isArabicText(s) {
    var a = (String(s || '').match(/[؀-ۿ]/g) || []).length, l = (String(s || '').match(/[A-Za-z]/g) || []).length;
    return a > l;
  }
  // Choose the description that matches the app language: the provider's (p) or TMDB's (t).
  function bestPlot(p, t) {
    p = String(p || '').trim(); t = String(t || '').trim();
    if (p && t) {
      var wantAr = CFG.lang === 'ar';
      var pOk = isArabicText(p) === wantAr, tOk = isArabicText(t) === wantAr;
      if (tOk && !pOk) return t;
      if (pOk && !tOk) return p;
    }
    return (!p || p.length < 40) && t ? t : (p || t || '');
  }

  // Fills in missing (or broken) poster art from TMDB as cards scroll into view.
  // Posters saved by the old, looser matching are dropped (some belonged to the wrong title).
  try { localStorage.removeItem('iptv.tmdbArt'); } catch (e) {}
  var ART = { q: [], active: 0, io: null, mem: load('tmdbArt2', {}), dirty: 0 };
  function artObserve(box) {
    kidsObserve(box);
    if (!TM.key() || !window.IntersectionObserver || !box) return;
    if (!ART.io) ART.io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { ART.io.unobserve(e.target); ART.q.push(e.target); } });
      artPump();
    }, { rootMargin: '300px' });
    $$('.card[data-noart="1"]', box).forEach(function (el) { el.setAttribute('data-noart', '2'); ART.io.observe(el); });
  }
  function artPump() {
    // Wait while the remote is moving; artwork can fill in a moment later.
    if (busyMoving()) { clearTimeout(ART.wait); ART.wait = setTimeout(artPump, 300); return; }
    while (ART.active < 3 && ART.q.length) {
      var el = ART.q.shift();
      if (!document.body.contains(el)) continue;
      ART.active++;
      (function (el) {
        var list = S.lists[el.getAttribute('data-l')], item = list && list[+el.getAttribute('data-i')];
        var kind = el.getAttribute('data-k') === 'series' ? 'tv' : 'movie';
        if (!item) { ART.active--; artPump(); return; }
        var ck = kind + ':' + item.name;
        var p = ck in ART.mem ? Promise.resolve(ART.mem[ck]) : TM.search(kind, item.name).then(function (r) {
          var path = (r && r.poster_path) || '';
          ART.mem[ck] = path; ART.dirty++;
          if (ART.dirty % 10 === 0) saveArt();
          return path;
        });
        p.then(function (path) {
          if (!path) return;
          // Smaller pictures on a TV: they look the same at poster size and decode much faster.
          item._art = TM.img(path, IS_TV || isLite() ? 'w185' : 'w342');
          var pos = $('.poster', el), old = $('img', pos);
          if (old) old.parentNode.removeChild(old);
          pos.insertAdjacentHTML('beforeend', '<img src="' + esc(item._art) + '" alt="">');
        }).catch(function () {}).then(function () { ART.active--; artPump(); });
      })(el);
    }
  }
  function saveArt() {
    var keys = Object.keys(ART.mem);
    if (keys.length > 3000) keys.slice(0, keys.length - 3000).forEach(function (k) { delete ART.mem[k]; });
    save('tmdbArt2', ART.mem);
  }
  window.addEventListener('beforeunload', saveArt);

  /* ---------- Your artwork: choose the poster, background, title logo and episode pictures of any title ----------
     Saved on this device (iptv.artPick) per title: { 'tv:resident evil': { id, poster, back, logo, ep: { '1x3': path } } }.
     id is the TMDB title you settled on, so it also fixes a wrong match (details, cast and episode pictures follow it).
     logo '' means "no logo, show the name as text". Everything is optional; nothing chosen = the automatic artwork. */
  var ARTP = load('artPick', {}) || {};
  function artKey(kind, name) { return (kind === 'movie' ? 'movie' : 'tv') + ':' + normT(cleanTitle(name).title); }
  function artPick(kind, name) { return name ? ARTP[artKey(kind, name)] || null : null; }
  function artSet(kind, name, changes) {
    var k = artKey(kind, name), p = ARTP[k] || {};
    Object.keys(changes).forEach(function (f) { if (changes[f] === null) delete p[f]; else p[f] = changes[f]; });
    if (Object.keys(p).length) ARTP[k] = p; else delete ARTP[k];
    save('artPick', ARTP);
  }
  function artPoster(kind, m) { var p = artPick(kind, m && m.name); return p && p.poster ? TM.img(p.poster, IS_TV || isLite() ? 'w185' : 'w342') : ''; }
  // An episode's picture: the one you chose (Artwork > Episode pictures), then the real still from TMDB, then the provider's
  // picture (providers often send the show's cover for every episode, so it comes last).
  // No spoilers: an episode you haven't started shows the show's own background instead of a picture from inside the
  // episode (stills often give away what happens). Your own choice always shows. Settings > Playback can turn this off.
  function epImg(ep, s, n) {
    var mine = artEp(ep && ep._sr, s, n); if (mine) return mine;
    var still = (ep && ep._still) || (ep && ep.info && ep.info.movie_image) || '';
    if (still && !setting('epSpoilers') && ep && ep.id != null && !seenEps()['e:' + ep.id] && !resumes()['e:' + ep.id]) return String(ep._back || ep._poster || '').replace(/\/w(780|1280)\//, '/w300/');
    return still;
  }
  function artEp(sr, s, n) { var p = artPick('tv', sr && sr.name), x = p && p.ep && p.ep[s + 'x' + n]; return x ? TM.img(x, 'w300') : ''; }
  // Your choices on top of the automatic artwork (title pages).
  function artApply(o, kind, name) {
    var p = artPick(kind, name); if (!p) return o;
    if (p.back) o.backdrop = TM.img(p.back, bdSize());
    if (p.poster) o.poster = TM.img(p.poster, 'w500');
    if (p.logo !== undefined) o.logo = p.logo ? TM.img(p.logo, 'w500') : '';
    return o;
  }
  function artBtnHTML(kind) { return TM.key() ? '<button class="f btn" data-act="artOpen" data-k="' + kind + '">' + ICON.grid + esc(arOr('Artwork', 'الصور')) + '</button>' : ''; }

  // The Artwork page (inside the title page): tabs for each kind of picture, a finder for every picture TMDB has,
  // and Change Match for when the pictures belong to a different title altogether.
  var AP = null;
  ACT.artOpen = function (el) {
    var item = S.lists.modal && S.lists.modal[0]; if (!item) return;
    var kind = el.getAttribute('data-k') === 'movie' ? 'movie' : 'tv', p = artPick(kind, item.name);
    AP = { kind: kind, item: item, tab: 'poster', id: p && p.id, t: null, imgs: null, all: false, season: null, eps: null, ep: null, stills: null, results: null };
    $('#mbox').innerHTML = '<div class="art-page"><div class="spinner" style="margin:4rem auto"></div></div>';
    var go = AP.id ? TM.get(kind + '/' + AP.id).catch(function () { return null; }) : TM.details(kind, item, null);
    go.then(function (t) {
      if (!AP || AP.item !== item) return;
      AP.t = t; AP.id = t && t.id;
      if (AP.id) artImages(); else { AP.tab = 'match'; artDraw(); }
    });
  };
  function artImages() {
    var langs = AP.all ? 'en,ar,null,ja,ko,fr,de,es,it,pt,hi,tr,zh,ru' : (CFG.lang === 'ar' ? 'ar,en,null' : 'en,null');
    AP.imgs = null; artDraw();
    TM.get(AP.kind + '/' + AP.id + '/images', '&include_image_language=' + langs).then(function (d) {
      if (!AP) return;
      // The best pictures first: most liked, then biggest.
      var rank = function (a) { return arr(a).slice().sort(function (x, y) { return (y.vote_average || 0) - (x.vote_average || 0) || (y.width || 0) - (x.width || 0); }); };
      AP.imgs = { poster: rank(d && d.posters), back: rank(d && d.backdrops), logo: rank(d && d.logos) };
      artDraw();
    }).catch(function () { if (AP) { AP.imgs = { poster: [], back: [], logo: [] }; artDraw(); } });
  }
  function artDraw() {
    if (!AP || $('#modal').hidden) return;
    var k = AP.kind, item = AP.item, p = artPick(k, item.name) || {}, t = AP.t;
    var name = t ? (t.title || t.name) + ' (' + String(t.release_date || t.first_air_date || '').slice(0, 4) + ')' : arOr('No match yet', 'لا توجد مطابقة بعد');
    var tab = function (id, label) { return '<button class="f btn' + (AP.tab === id ? ' white' : '') + '" data-act="artTab" data-t="' + id + '">' + esc(label) + '</button>'; };
    var tile = function (path, cls, on, extra) {
      return '<button class="f art-tile ' + cls + (on ? ' on' : '') + '" data-act="artUse" data-p="' + esc(path) + '"' + (extra || '') + '>' +
        (path ? '<img loading="lazy" src="' + esc(TM.img(path, cls === 'poster' ? 'w185' : 'w300')) + '" alt="">' : '<span class="art-none">' + esc(arOr('No logo, show the name', 'بدون شعار، اعرض الاسم')) + '</span>') + '</button>';
    };
    var body = '';
    if (AP.tab === 'match') {
      body = !AP.results ? '<p class="set-sub">' + esc(arOr('Search for the right title to fix its pictures and details.', 'ابحث عن العنوان الصحيح لتصحيح صوره وتفاصيله.')) + '</p>'
        : !AP.results.length ? '<p class="set-sub">' + esc(arOr('Nothing found. Try another name.', 'لم يُعثر على شيء. جرّب اسماً آخر.')) + '</p>'
        : '<div class="art-grid">' + AP.results.slice(0, 18).map(function (r) {
          return '<button class="f art-tile poster' + (r.id === AP.id ? ' on' : '') + '" data-act="artMatchUse" data-id="' + r.id + '">' +
            (r.poster_path ? '<img loading="lazy" src="' + esc(TM.img(r.poster_path, 'w185')) + '" alt="">' : '') +
            '<span class="art-cap">' + esc((r.title || r.name) + ' ' + String(r.release_date || r.first_air_date || '').slice(0, 4)) + '</span></button>';
        }).join('') + '</div>';
    } else if (AP.tab === 'ep') {
      var seasons = arr(t && t.seasons).filter(function (s) { return s.season_number > 0; });
      body = '<div class="art-tabs">' + seasons.map(function (s) { return '<button class="f btn' + (AP.season === s.season_number ? ' white' : '') + '" data-act="artSeason" data-s="' + s.season_number + '">' + esc(arOr('Season ', 'الموسم ') + s.season_number) + '</button>'; }).join('') + '</div>';
      if (AP.season != null && !AP.eps) body += '<div class="spinner" style="margin:2rem 0"></div>';
      if (AP.eps && AP.ep == null) body += '<div class="art-grid">' + AP.eps.map(function (e) {
        var mine = p.ep && p.ep[AP.season + 'x' + e.episode_number], still = mine || e.still_path;
        return '<button class="f art-tile wide" data-act="artEpOpen" data-e="' + e.episode_number + '">' + (still ? '<img loading="lazy" src="' + esc(TM.img(still, 'w300')) + '" alt="">' : '') +
          '<span class="art-cap">' + esc(e.episode_number + '. ' + (e.name || '')) + '</span></button>';
      }).join('') + '</div>';
      if (AP.ep != null) body += '<p class="set-sub">' + esc(arOr('Episode ', 'الحلقة ') + AP.ep) + ' · <button class="f btn" data-act="artEpBack">' + esc(arOr('All episodes', 'كل الحلقات')) + '</button></p>' +
        (!AP.stills ? '<div class="spinner" style="margin:2rem 0"></div>' : !AP.stills.length ? '<p class="set-sub">' + esc(arOr('No pictures for this episode yet.', 'لا توجد صور لهذه الحلقة بعد.')) + '</p>'
          : '<div class="art-grid">' + AP.stills.map(function (s) { return tile(s.file_path, 'wide', p.ep && p.ep[AP.season + 'x' + AP.ep] === s.file_path); }).join('') + '</div>');
    } else if (!AP.imgs) {
      body = '<div class="spinner" style="margin:3rem 0"></div>';
    } else {
      var list = AP.imgs[AP.tab] || [], cls = AP.tab === 'poster' ? 'poster' : AP.tab === 'back' ? 'wide' : 'logo';
      body = '<div class="art-grid">' + (AP.tab === 'logo' ? tile('', 'logo', p.logo === '') : '') +
        list.slice(0, 40).map(function (x) { return tile(x.file_path, cls, p[AP.tab] === x.file_path); }).join('') + '</div>' +
        (!list.length ? '<p class="set-sub">' + esc(arOr('None found. Try Find All Artwork.', 'لم يُعثر على شيء. جرّب البحث عن كل الصور.')) + '</p>' : '');
    }
    $('#mbox').innerHTML = '<button class="f mclose" data-act="artBack" aria-label="Back">' + ICON.close + '</button><div class="art-page">' +
      '<h2>' + esc(arOr('Artwork', 'الصور')) + '</h2><p class="set-sub">' + esc(arOr('Matched to ', 'مطابق لـ ')) + '<b>' + esc(name) + '</b></p>' +
      '<div class="art-tabs">' + tab('poster', arOr('Posters', 'الملصقات')) + tab('back', arOr('Backgrounds', 'الخلفيات')) + tab('logo', arOr('Title logos', 'شعارات العنوان')) +
      (k === 'tv' && t ? tab('ep', arOr('Episode pictures', 'صور الحلقات')) : '') + tab('match', arOr('Change match', 'تغيير المطابقة')) + '</div>' +
      '<div class="art-tabs">' + (AP.id && AP.tab !== 'match' && AP.tab !== 'ep' ? '<button class="f btn" data-act="artAll">' + ICON.search + esc(AP.all ? arOr('Showing all artwork', 'تُعرض كل الصور') : arOr('Find all artwork', 'ابحث عن كل الصور')) + '</button>' : '') +
      (AP.tab === 'match' ? '<button class="f btn" data-act="artSearch">' + ICON.search + esc(arOr('Search titles', 'ابحث عن عنوان')) + '</button>' : '') +
      '<button class="f btn" data-act="artReset">' + ICON.restart + esc(arOr('Back to automatic', 'العودة للتلقائي')) + '</button></div>' + body + '</div>';
    var f = $('#mbox .art-tile.on') || $('#mbox .art-tabs .btn.white') || $('#mbox .f'); if (f) f.focus();
  }
  ACT.artTab = function (el) {
    AP.tab = el.getAttribute('data-t');
    if (AP.tab === 'ep' && AP.season == null) { var s = arr(AP.t && AP.t.seasons).filter(function (x) { return x.season_number > 0; })[0]; if (s) { artSeason(s.season_number); return; } }
    if (AP.tab === 'match' && !AP.results) { artDraw(); ACT.artSearch(); return; }
    artDraw();
  };
  ACT.artAll = function () { AP.all = !AP.all; artImages(); };
  function artSeason(n) {
    AP.season = n; AP.eps = null; AP.ep = null; artDraw();
    TM.season(AP.id, n).then(function (d) { if (AP && AP.season === n) { AP.eps = arr(d && d.episodes); artDraw(); } });
  }
  ACT.artSeason = function (el) { artSeason(+el.getAttribute('data-s')); };
  ACT.artEpOpen = function (el) {
    var e = +el.getAttribute('data-e'); AP.ep = e; AP.stills = null; artDraw();
    TM.get('tv/' + AP.id + '/season/' + AP.season + '/episode/' + e + '/images', '&include_image_language=en,ar,null').then(function (d) {
      if (AP && AP.ep === e) { AP.stills = arr(d && d.stills).sort(function (x, y) { return (y.vote_average || 0) - (x.vote_average || 0); }); artDraw(); }
    }).catch(function () { if (AP && AP.ep === e) { AP.stills = []; artDraw(); } });
  };
  ACT.artEpBack = function () { AP.ep = null; artDraw(); };
  ACT.artUse = function (el) {
    var path = el.getAttribute('data-p'), k = AP.kind, name = AP.item.name, ch = { id: AP.id };
    if (AP.tab === 'ep') { var p = artPick(k, name) || {}, ep = p.ep || {}; ep[AP.season + 'x' + AP.ep] = path; ch.ep = ep; }
    else ch[AP.tab] = path;
    artSet(k, name, ch);
    if (AP.tab === 'poster') artRefreshCards(name);
    toast(arOr('Saved', 'تم الحفظ'));
    artDraw();
  };
  ACT.artSearch = function () {
    nameDialog(arOr('Find the right title', 'ابحث عن العنوان الصحيح'), (AP.t && (AP.t.title || AP.t.name)) || cleanTitle(AP.item.name).title, arOr('Search', 'بحث'), function (v) {
      AP.tab = 'match'; AP.results = null; artDraw();
      TM.get('search/' + AP.kind, '&query=' + enc(v)).then(function (d) { if (AP) { AP.results = arr(d && d.results); artDraw(); } }).catch(function () { if (AP) { AP.results = []; artDraw(); } });
    });
  };
  ACT.artMatchUse = function (el) {
    var id = +el.getAttribute('data-id');
    // A new match starts clean: the old title's pictures don't belong to it.
    artSet(AP.kind, AP.item.name, { id: id, poster: null, back: null, logo: null, ep: null });
    artRefreshCards(AP.item.name);
    AP.id = id; AP.tab = 'poster'; AP.season = null; AP.eps = null;
    TM.get(AP.kind + '/' + id).then(function (t) { if (AP) { AP.t = t; artImages(); } });
    toast(arOr('Match saved', 'تم حفظ المطابقة'));
  };
  ACT.artReset = function () {
    artSet(AP.kind, AP.item.name, { id: null, poster: null, back: null, logo: null, ep: null });
    artRefreshCards(AP.item.name);
    toast(arOr('Back to the automatic artwork', 'عادت الصور التلقائية'));
    ACT.artBack();
  };
  ACT.artBack = function () { var it = AP && AP.item, k = AP && AP.kind; AP = null; if (!it) return; if (k === 'movie') openMovie(it); else openSeries(it); };
  // Posters already on screen change straight away.
  function artRefreshCards(name) {
    $$('.card[data-l]').forEach(function (c) {
      var l = S.lists[c.getAttribute('data-l')], it = l && l[+c.getAttribute('data-i')];
      if (!it || it.name !== name) return;
      var k = c.getAttribute('data-k') === 'series' ? 'series' : 'movie', src = artPoster(k, it) || tmdbSized(it.stream_icon || it.cover || it._art, 'w185');
      var pos = $('.poster', c), img = pos && $('img', pos);
      if (!pos) return;
      if (img) img.src = src; else if (src) pos.insertAdjacentHTML('beforeend', '<img src="' + esc(src) + '" alt="">');
    });
  }

  /* ---------- live "on now" info under each channel ---------- */
  var EPG = { cache: {}, q: [], active: 0, io: null };
  function parseEpg(x) {
    return { title: b64(x.title), start: +x.start_timestamp || Date.parse(x.start) / 1000, end: +x.stop_timestamp || Date.parse(x.end) / 1000 };
  }
  function epgGet(id) {
    var c = EPG.cache[id];
    if (c && Date.now() - c.at < 300000) return Promise.resolve(c.list);
    return api('get_short_epg', { stream_id: id, limit: 3 }, true).then(function (d) {
      var now = Date.now() / 1000;
      var l = arr(d && d.epg_listings).map(parseEpg).filter(function (x) { return x.end > now; });
      EPG.cache[id] = { at: Date.now(), list: l };
      return l;
    });
  }
  function epgObserve(box) {
    if (!window.IntersectionObserver || !box) return;
    if (!EPG.io) EPG.io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { EPG.io.unobserve(e.target); EPG.q.push(e.target); } });
      epgPump();
    }, { rootMargin: '200px' });
    $$('[data-sid]:not([data-epg])', box).forEach(function (el) { el.setAttribute('data-epg', '1'); EPG.io.observe(el); });
  }
  function epgPump() {
    if (busyMoving()) { clearTimeout(EPG.wait); EPG.wait = setTimeout(epgPump, 300); return; }
    while (EPG.active < 4 && EPG.q.length) {
      var el = EPG.q.shift();
      if (!document.body.contains(el)) continue;
      EPG.active++;
      (function (el) {
        epgGet(el.getAttribute('data-sid')).then(function (l) { fillNow(el, l); }, function () {})
          .then(function () { EPG.active--; epgPump(); });
      })(el);
    }
  }
  function fillNow(el, l) {
    var cur = l[0], now = $('.now', el), bar = $('.mini', el);
    if (!now) return;
    if (!cur) { now.textContent = ''; return; }
    var t = Date.now() / 1000, pct = cur.start <= t ? Math.min(100, (t - cur.start) / (cur.end - cur.start) * 100) : 0;
    now.innerHTML = '<b>' + esc(cur.title) + '</b> &nbsp;' + clock(cur.start) + ' – ' + clock(cur.end);
    bar.hidden = false; $('i', bar).style.width = pct + '%';
  }

  /* ---------- favorites & resume (per profile) ---------- */
  function favs() { return load('fav.' + acct(), []); }
  function favKey(kind, item) { return kind + ':' + (kind === 'series' ? item.series_id : item.stream_id); }
  function isFav(kind, item) { var k = favKey(kind, item); return favs().some(function (f) { return f.key === k; }); }
  function toggleFav(kind, item) {
    var list = favs(), k = favKey(kind, item), i = -1;
    list.forEach(function (f, j) { if (f.key === k) i = j; });
    if (i >= 0) { list.splice(i, 1); toast('Removed from My List'); goneMark('f', k, true); }
    else { list.unshift({ key: k, kind: kind, item: item, at: Date.now() }); toast('Added to My List'); goneMark('f', k, false); }
    save('fav.' + acct(), list);
    return i < 0;
  }

  /* "Are you sure?" box, above everything (profiles, dialogs, pages). onYes runs only after Yes. */
  var CFM = { open: false };
  function confirmBox(title, text, yes, onYes, danger, onNo, noText) {
    var prev = CFM.open && CFM.prev ? CFM.prev : document.activeElement;
    var el = $('#cfm'); if (!el) { el = document.createElement('div'); el.id = 'cfm'; document.body.appendChild(el); }
    el.innerHTML = '<div class="cfm-box" role="alertdialog" aria-label="' + esc(title) + '"><h2>' + esc(title) + '</h2>' + (text ? '<p>' + esc(text) + '</p>' : '') +
      '<div class="cfm-btns"><button class="f btn' + (danger === false ? ' white' : ' red') + '" data-cfm="yes">' + esc(yes) + '</button><button class="f btn" data-cfm="no">' + esc(noText || arOr('Cancel', 'إلغاء')) + '</button></div></div>';
    el.hidden = false; CFM.open = true;
    CFM.prev = prev;
    CFM.close = function (ok) {
      el.hidden = true; el.innerHTML = ''; CFM.open = false;
      if (prev && document.body.contains(prev)) prev.focus();
      if (ok) onYes(); else if (onNo) onNo();
    };
    el.onclick = function (e) { var b = e.target.closest && e.target.closest('[data-cfm]'); if (b) CFM.close(b.getAttribute('data-cfm') === 'yes'); else if (e.target === el) CFM.close(false); };
    var no = $('[data-cfm="no"]', el); if (no) no.focus();   // the safe choice is selected first
  }
  function listName(kind) { return kind === 'live' ? arOr('your channels', 'قنواتك') : arOr('My List', 'قائمتي'); }
  // Removing from My List always asks first; adding never does.
  function favToggleAsk(kind, item, after) {
    if (!isFav(kind, item)) { after(toggleFav(kind, item)); return; }
    var name = kind === 'live' ? item.name : cleanTitle(item.name).title;
    confirmBox(arOr('Remove "' + name + '" from ' + listName(kind) + '?', 'إزالة "' + name + '" من ' + listName(kind) + '؟'), '', arOr('Remove', 'إزالة'), function () { after(toggleFav(kind, item)); });
  }

  /* Your own lists, besides My List (which stays where it always was: fav.<acct>). Each profile has its own:
     ulists.<acct> = [{ id, name, items: [{ key, kind, item }] }]. Movies and shows can be in any number of lists. */
  function ulists() { return load('ulists.' + acct(), []); }
  function saveUlists(l) { save('ulists.' + acct(), l); }
  function inUlist(l, kind, item) { var k = favKey(kind, item); return l.items.some(function (x) { return x.key === k; }); }
  /* ---------- First-time setup: "Personalize My Experience" (spec §2) ----------
     Offered once. Explore / Skip close it for good (Settings → Personalize Your Experience brings it back).
     Saved per device: CFG.onboard (answers), CFG.audioPref { anime, tv, movies }, CFG.extAudio and CFG.personal
     ('on' | 'off' | 'later'). External audio and personal media are separate and never switched on without a yes.
     Turning one off keeps its setup (USB mappings, sync profiles) for when it's turned back on. */
  var AUDIO_CHOICES = [['original', 'Original audio'], ['en', 'English'], ['ar', 'Arabic'], ['any', 'No preference']];
  var OB = { step: 1, a: {} };
  function obOpen(step) {
    OB.rerun = !!CFG.onboard;   // opened again from Settings: Back just closes, nothing changes
    OB.step = step || 1; OB.a = JSON.parse(JSON.stringify(CFG.onboard || {})); OB.a.audio = OB.a.audio || JSON.parse(JSON.stringify(CFG.audioPref || {}));
    obDraw();
  }
  function obOpt(v, t, sub) { return '<button class="f btn" data-ob="' + v + '">' + esc(t) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</button>'; }
  function obDraw() {
    var el = $('#cfm'); if (!el) { el = document.createElement('div'); el.id = 'cfm'; document.body.appendChild(el); }
    var s = OB.step, a = OB.a, h = '';
    if (s === 1) {
      h = '<div class="ob-step">' + esc(arOr('Welcome', 'أهلاً بك')) + '</div><h2>' + esc(arOr('Make ' + APP + ' yours?', 'هل تريد تخصيص ' + APP_AR + '؟')) + '</h2>' +
        '<p>' + esc(arOr('A few quick questions about languages and your own media. Everything is optional and you can change it any time in Settings.', 'أسئلة سريعة عن اللغات ووسائطك الخاصة. كل شيء اختياري ويمكنك تغييره في أي وقت من الإعدادات.')) + '</p>' +
        '<div class="ob-opts">' + obOpt('personalize', arOr('Personalize My Experience', 'خصّص تجربتي'), arOr('About 1 minute', 'حوالي دقيقة')) +
        obOpt('explore', arOr('Explore ' + APP + '', 'استكشف ' + APP_AR + ''), arOr('Start watching straight away', 'ابدأ المشاهدة مباشرة')) +
        obOpt('skip', arOr('Skip Setup for Now', 'تخطَّ الإعداد الآن'), arOr('You won\'t be asked again', 'لن يُطلب منك مرة أخرى')) + '</div>';
    } else if (s === 2) {
      h = '<div class="ob-step">1 / 4</div><h2>' + esc(arOr('Which audio do you prefer?', 'أي صوت تفضّل؟')) + '</h2><p>' + esc(arOr('Used when a title has more than one language.', 'يُستخدم عندما يكون للعنوان أكثر من لغة.')) + '</p>' +
        [['anime', arOr('Anime', 'الأنمي')], ['tv', arOr('TV shows', 'المسلسلات')], ['movies', arOr('Movies', 'الأفلام')]].map(function (c) {
          return '<div class="ob-row"><b>' + esc(c[1]) + '</b>' + AUDIO_CHOICES.map(function (o) {
            return '<button class="f btn' + ((a.audio[c[0]] || 'any') === o[0] ? ' white' : '') + '" data-obl="' + c[0] + ':' + o[0] + '">' + esc(arOr(o[1], { original: 'الصوت الأصلي', en: 'الإنجليزية', ar: 'العربية', any: 'لا يهم' }[o[0]])) + '</button>';
          }).join('') + '</div>';
        }).join('') + '<div class="cfm-btns"><button class="f btn red" data-ob="next">' + esc(arOr('Next', 'التالي')) + '</button><button class="f btn" data-ob="back">' + esc(arOr('Back', 'رجوع')) + '</button></div>';
    } else if (s === 3) {
      h = '<div class="ob-step">2 / 4</div><h2>' + esc(arOr('Does your subscription have the dub you want?', 'هل يتوفر في اشتراكك الدبلجة التي تريدها؟')) + '</h2>' +
        '<p>' + esc(arOr('' + APP + ' can\'t tell this for sure: providers label dubs differently. Your answer just decides what to offer you.', 'لا يمكن لـ ' + APP_AR + ' التأكد من ذلك، فإجابتك تحدد ما يُعرض عليك فقط.')) + '</p><div class="ob-opts">' +
        obOpt('nat:yes', arOr('Yes', 'نعم')) + obOpt('nat:some', arOr('Only for some content', 'لبعض المحتوى فقط')) + obOpt('nat:no', arOr('No', 'لا')) +
        obOpt('nat:unsure', arOr('Not sure', 'لست متأكداً'), arOr('Look around first; each show\'s Audio panel shows what it has', 'استكشف أولاً؛ تعرض لوحة الصوت لكل مسلسل ما يتوفر')) +
        obOpt('nat:original', arOr('I don\'t mind original audio', 'لا مانع من الصوت الأصلي')) + '</div>' +
        '<div class="cfm-btns"><button class="f btn" data-ob="back">' + esc(arOr('Back', 'رجوع')) + '</button></div>';
    } else if (s === 4) {
      h = '<div class="ob-step">3 / 4</div><h2>' + esc(arOr('Use your own dubbed audio?', 'استخدام ملفات الدبلجة الخاصة بك؟')) + '</h2>' +
        '<p>' + esc(arOr('If you have dubbed audio files you\'re entitled to use, ' + APP + ' can play them with the picture from a USB stick, kept in step by SmartSync.', 'إذا كانت لديك ملفات دبلجة يحق لك استخدامها، يشغّلها ' + APP_AR + ' مع الصورة من ذاكرة USB بمزامنة SmartSync.')) + '</p><div class="ob-opts">' +
        obOpt('ext:on', arOr('Set Up', 'إعداد'), arOr('Shows how to arrange the USB stick', 'يعرض طريقة ترتيب ذاكرة USB')) + obOpt('ext:off', arOr('Continue With Original Audio', 'المتابعة بالصوت الأصلي')) + obOpt('ext:later', arOr('Decide Later', 'أقرر لاحقاً')) + '</div>' +
        '<div class="cfm-btns"><button class="f btn" data-ob="back">' + esc(arOr('Back', 'رجوع')) + '</button></div>';
    } else if (s === 41) {
      h = '<div class="ob-step">3 / 4</div><h2>' + esc(arOr('Arrange your USB stick like this', 'رتّب ذاكرة USB هكذا')) + '</h2>' +
        '<div class="ob-tree">VultureAudio/\n  Anime/\n    Death Note/\n      Season 1/\n        Episode 01.m4a\n  TV Shows/\n    Show Name/Season 1/Episode 01.m4a\n  Movies/\n    Movie Name (Year)/English.m4a</div>' +
        '<p>' + esc(arOr('Language folders (English, Arabic…) inside a show work too, and the older "Vulture Dubs" folder still works. M4A (AAC) or MP3 play best. Plug the stick into the TV, then on an episode press Down and choose Dub (your audio file).', 'تعمل مجلدات اللغات داخل المسلسل، ويعمل مجلد "Vulture Dubs" القديم. ملفات M4A أو MP3 هي الأفضل.')) + '</p>' +
        '<div class="cfm-btns"><button class="f btn red" data-ob="next">' + esc(arOr('Next', 'التالي')) + '</button><button class="f btn" data-ob="back">' + esc(arOr('Back', 'رجوع')) + '</button></div>';
    } else if (s === 5) {
      h = '<div class="ob-step">4 / 4</div><h2>' + esc(arOr('Anything missing from your subscription?', 'هل هناك شيء ناقص في اشتراكك؟')) + '</h2>' +
        '<p>' + esc(arOr('You can add your own authorized movies, shows and anime from a USB stick. Nothing is ever downloaded for you.', 'يمكنك إضافة أفلامك ومسلسلاتك المصرح لك بها من ذاكرة USB. لا يتم تنزيل أي شيء نيابة عنك.')) + '</p><div class="ob-opts">' +
        obOpt('per:on', arOr('Yes, I\'ll add my own', 'نعم، سأضيف ملفاتي')) + obOpt('per:off', arOr('No', 'لا')) + obOpt('per:later', arOr('Decide Later', 'أقرر لاحقاً')) + '</div>' +
        '<div class="cfm-btns"><button class="f btn" data-ob="back">' + esc(arOr('Back', 'رجوع')) + '</button></div>';
    } else if (s === 6) {
      var lines = [];
      var choiceName = function (v) { return arOr(({ original: 'original audio', en: 'English', ar: 'Arabic', any: 'no preference' })[v], ({ original: 'الصوت الأصلي', en: 'الإنجليزية', ar: 'العربية', any: 'لا يهم' })[v]); };
      lines.push(arOr('Audio: ', 'الصوت: ') + ['anime', 'tv', 'movies'].map(function (c) { return { anime: arOr('anime', 'الأنمي'), tv: arOr('shows', 'المسلسلات'), movies: arOr('movies', 'الأفلام') }[c] + ' ' + choiceName(a.audio[c] || 'any'); }).join(arOr(', ', '، ')));
      lines.push(arOr('Your own dubbed audio: ', 'الدبلجة الخاصة بك: ') + ({ on: arOr('on', 'مفعّلة'), off: arOr('off', 'متوقفة'), later: arOr('decide later', 'لاحقاً') }[a.ext] || arOr('off', 'متوقفة')));
      lines.push(arOr('Your own movies and shows: ', 'أفلامك ومسلسلاتك: ') + ({ on: arOr('on', 'مفعّلة'), off: arOr('off', 'متوقفة'), later: arOr('decide later', 'لاحقاً') }[a.per] || arOr('decide later', 'لاحقاً')));
      h = '<div class="ob-step">' + esc(arOr('All set', 'تم')) + '</div><h2>' + esc(arOr('You\'re ready', 'أنت جاهز')) + '</h2><p>' + lines.map(esc).join('<br>') + '</p>' +
        '<p>' + esc(arOr('Change any of this in Settings → Personalize Your Experience.', 'غيّر أياً من ذلك من الإعدادات ← خصّص تجربتك.')) + '</p>' +
        '<div class="cfm-btns"><button class="f btn red" data-ob="finish">' + esc(arOr('Start Watching', 'ابدأ المشاهدة')) + '</button></div>';
    }
    el.innerHTML = '<div class="cfm-box ob-box">' + h + '</div>';
    el.hidden = false; CFM.open = true;
    // Back on the remote: the first time = skip for now (never asked again); from Settings = just close.
    CFM.close = function () { if (OB.rerun) { el.hidden = true; el.innerHTML = ''; CFM.open = false; } else obFinish('skip'); };
    el.onclick = function (e) {
      var b = e.target.closest && e.target.closest('[data-ob],[data-obl]'); if (!b) return;
      var l = b.getAttribute('data-obl');
      if (l) { var p = l.split(':'); OB.a.audio[p[0]] = p[1]; obDraw(); var again = $('[data-obl="' + l + '"]', el); if (again) again.focus(); return; }
      var v = b.getAttribute('data-ob'), st = OB.step;
      if (v === 'personalize') OB.step = 2;
      else if (v === 'explore' || v === 'skip') { obFinish(v); return; }
      else if (v === 'finish') { obFinish('personalize'); return; }
      else if (v === 'back') OB.step = st === 41 ? 4 : st === 5 ? (OB.a.ext === 'on' ? 41 : OB.a.native === 'some' || OB.a.native === 'no' ? 4 : 3) : st === 4 ? 3 : st === 3 ? 2 : 1;
      else if (v === 'next') OB.step = st === 2 ? 3 : st === 41 ? 5 : st + 1;
      else if (v.indexOf('nat:') === 0) {
        OB.a.native = v.slice(4);
        // Yes / original audio: no external setup. Partly / no: ask whether external audio is wanted. Not sure: explore first.
        if (OB.a.native === 'some' || OB.a.native === 'no') OB.step = 4;
        else { OB.a.ext = OB.a.native === 'unsure' ? 'later' : 'off'; OB.step = 5; }
      } else if (v.indexOf('ext:') === 0) { OB.a.ext = v.slice(4); OB.step = OB.a.ext === 'on' ? 41 : 5; }
      else if (v.indexOf('per:') === 0) { OB.a.per = v.slice(4); OB.step = 6; }
      obDraw();
    };
    var first = $('[data-ob].red', el) || $('[data-ob]', el); if (first) first.focus();
  }
  function obFinish(path) {
    var a = OB.a; a.v = 1; a.at = Date.now(); a.path = path;
    CFG.onboard = a; save('cfg', CFG);
    if (path === 'personalize') {
      CFG.audioPref = a.audio; if (a.ext) CFG.extAudio = a.ext; if (a.per) CFG.personal = a.per; save('cfg', CFG);
      // Anime preference also sets this profile's Sub / Dub choice (original = Sub, a language = Dub).
      var an = a.audio.anime; if (an && an !== 'any' && S.profile) save('animePref.' + acct(), an === 'original' ? 'sub' : 'dub');
    }
    var el = $('#cfm'); el.hidden = true; el.innerHTML = ''; CFM.open = false;
    if (path !== 'personalize') toast(arOr('You can personalize any time: Settings → Personalize Your Experience', 'يمكنك التخصيص في أي وقت: الإعدادات ← خصّص تجربتك'), 4500);
    if (S.view === 'settings') drawSettings();
  }
  ACT.obRerun = function () { obOpen(2); };
  ACT.pzAudio = function (el) {
    var c = el.getAttribute('data-c'), ap = CFG.audioPref || {}, i = 0;
    AUDIO_CHOICES.forEach(function (o, j) { if (o[0] === (ap[c] || 'any')) i = j; });
    ap[c] = AUDIO_CHOICES[(i + 1) % AUDIO_CHOICES.length][0]; CFG.audioPref = ap; save('cfg', CFG);
    if (c === 'anime' && ap[c] !== 'any' && S.profile) save('animePref.' + acct(), ap[c] === 'original' ? 'sub' : 'dub');
    drawSettings(); var again = $('[data-act="pzAudio"][data-c="' + c + '"]'); if (again) again.focus();
  };
  ACT.pzSet = function (el) {
    var k = el.getAttribute('data-k'), v = el.getAttribute('data-v');
    setCfg(k, v); if (k === 'extAudio' && v !== 'on' && DUB.on) dubOff('own audio turned off in Settings');
    drawSettings(); var again = $('[data-act="pzSet"][data-k="' + k + '"][data-v="' + v + '"]'); if (again) again.focus();
  };
  function ulistToggle(id, kind, item) {
    var all = ulists(), l = all.filter(function (x) { return x.id === id; })[0]; if (!l) return false;
    var k = favKey(kind, item), i = -1; l.items.forEach(function (x, j) { if (x.key === k) i = j; });
    if (i >= 0) l.items.splice(i, 1); else l.items.unshift({ key: k, kind: kind, item: item });
    saveUlists(all); return i < 0;
  }
  function resumes() { return load('resume.' + acct(), {}); }
  function seenEps() { return load('seen.' + acct(), {}) || {}; }
  function setResume(key, data) {
    // Episodes you've started are remembered (for spoiler-free episode pictures: see epImg).
    if (data && /^e:/.test(key)) { var sn = seenEps(); if (!sn[key]) { sn[key] = Date.now(); var ks = Object.keys(sn); if (ks.length > 4000) ks.sort(function (a, b) { return sn[a] - sn[b]; }).slice(0, ks.length - 4000).forEach(function (k) { delete sn[k]; }); save('seen.' + acct(), sn); } }
    var r = resumes();
    if (!data && r[key]) goneMark('r', key, true); else if (data) goneMark('r', key, false);
    if (data) r[key] = data; else delete r[key];
    var keys = Object.keys(r).sort(function (a, b) { return r[b].at - r[a].at; });
    keys.slice(40).forEach(function (k) { delete r[k]; });
    save('resume.' + acct(), r);
  }

  /* ---------- sign in ---------- */
  function normServer(s) {
    s = String(s || '').trim();
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    return s.replace(/\/(player_api|get|panel_api|xmltv)\.php.*$/i, '').replace(/\/+$/, '');
  }
  function signIn(server, user, pass, demo) {
    S.demo = !!demo; S.src = ''; M3U = null; S.server = demo ? 'demo' : normServer(server); S.user = demo ? 'demo' : String(user).trim(); S.pass = demo ? '' : pass; S.cache = {};
    return api('', null, true).then(function (d) {
      var ui = d && d.user_info;
      if (!ui) throw err('notserver');
      if (String(ui.auth) !== '1') throw err('badlogin');
      var st = String(ui.status || 'Active').toLowerCase();
      if (st === 'expired') throw err('expired');
      if (st !== 'active') throw err('disabled');
      S.info = d;
      S.formats = arr(ui.allowed_output_formats);
      var pref = load('fmt', '');
      S.fmt = pref && S.formats.indexOf(pref) >= 0 ? pref : (S.formats.indexOf('m3u8') >= 0 || !S.formats.length ? 'm3u8' : 'ts');
      save('login', demo ? { demo: true } : { server: S.server, user: S.user, pass: S.pass });
      showProfiles();
    });
  }
  function showOnly(id) {
    ['splash', 'login', 'profiles', 'app'].forEach(function (x) { $('#' + x).hidden = x !== id; });
    // The first real screen is up: the opening intro may finish now (intro.js).
    if (id !== 'splash' && window.VT_INTRO) window.VT_INTRO.ready();
    if (id !== 'splash') pushLook(id === 'app');
  }
  function showLogin(e) {
    showOnly('login');
    ensureLoginUi();
    // Bring back whatever was typed last time, even if that sign-in didn't work.
    var draft = load('loginDraft', null), saved = load('login', null);
    var mode = (draft && draft.mode) || load('loginMode', '') || (saved && saved.src === 'm3u' ? 'm3u' : 'xtream');
    setLoginMode(mode);
    if (draft) {
      $('#lServer').value = draft.server || ''; $('#lUser').value = draft.user || ''; $('#lPass').value = draft.pass || '';
      if ($('#lEpg')) $('#lEpg').value = draft.epg || '';
    } else if (saved && saved.src === 'm3u') {
      $('#lServer').value = saved.url || ''; if ($('#lEpg')) $('#lEpg').value = saved.epg || '';
    } else if (saved && !saved.demo) {
      $('#lServer').value = saved.server || ''; $('#lUser').value = saved.user || ''; $('#lPass').value = saved.pass || '';
    }
    setLoginError(e);
    loginQr(false);
    // "Sign in with your phone" only when no phone is connected yet; a connected one already shows the form.
    $('#lPhone').hidden = !HAS_LINK || phoneConnected();
    $('#lPhoneOn').hidden = !phoneConnected();
    $('#lPhone').onclick = function () { loginQr(true); };
    setTimeout(function () {
      var ready = LOGMODE === 'm3u' ? $('#lServer').value : ($('#lServer').value && $('#lUser').value && $('#lPass').value);
      (ready ? $('#lGo') : $('#lServer')).focus();
    }, 50);
  }
  function setLoginError(e) {
    var box = $('#lErr');
    if (!e) { box.classList.remove('show'); box.innerHTML = ''; return; }
    var x = explain(e);
    box.innerHTML = '<b>' + esc(x.t) + '.</b> ' + esc(x.m);
    box.classList.add('show');
  }
  // Two ways to sign in: a normal Xtream login, or just a playlist (M3U) link. Built here in code so it ships
  // through the in-app update (which carries app.js and style.css only), with no change to index.html.
  var LOGMODE = 'xtream';
  function ensureLoginUi() {
    if ($('#lMode')) return;
    var fields = $('#lFields'); if (!fields) return;
    var seg = document.createElement('div'); seg.className = 'l-seg'; seg.id = 'lMode';
    // Labels and the guide placeholder are set by setLoginMode(), never here: ensureLoginUi()
    // runs at module init, before PLAY_KEYS exists, so an arOr() call in Arabic would crash here.
    seg.innerHTML =
      '<button type="button" class="f l-seg-b" data-m="xtream"></button>' +
      '<button type="button" class="f l-seg-b" data-m="m3u"></button>';
    fields.insertBefore(seg, fields.firstChild);
    var passField = $('#lPass').closest('.field');
    var wrap = document.createElement('label'); wrap.className = 'field'; wrap.id = 'lEpgWrap';
    wrap.innerHTML = '<input class="f" id="lEpg" spellcheck="false" autocapitalize="off">';
    passField.parentNode.insertBefore(wrap, passField.nextSibling);
    $$('.l-seg-b', seg).forEach(function (b) { b.addEventListener('click', function () { setLoginMode(b.getAttribute('data-m')); $('#lServer').focus(); }); });
  }
  function setLoginMode(m) {
    LOGMODE = m === 'm3u' ? 'm3u' : 'xtream'; save('loginMode', LOGMODE);
    var m3u = LOGMODE === 'm3u';
    $$('.l-seg-b', $('#lMode')).forEach(function (b) {
      var bm = b.getAttribute('data-m');   // set labels here, not once at build, so they follow a language change
      b.textContent = bm === 'm3u' ? arOr('Playlist link', 'رابط قائمة') : arOr('Xtream login', 'دخول Xtream');
      b.classList.toggle('on', bm === LOGMODE);
    });
    var epgEl = $('#lEpg'); if (epgEl) epgEl.placeholder = arOr('TV guide link — XMLTV (optional)', 'رابط دليل القنوات XMLTV (اختياري)');
    var uf = $('#lUser').closest('.field'), pf = $('#lPass').closest('.field'), ew = $('#lEpgWrap');
    if (uf) uf.style.display = m3u ? 'none' : '';
    if (pf) pf.style.display = m3u ? 'none' : '';
    if (ew) ew.style.display = m3u ? '' : 'none';
    $('#lServer').placeholder = m3u
      ? arOr('Playlist link (.m3u or .m3u8)', 'رابط قائمة التشغيل (m3u أو m3u8)')
      : arOr('Server URL, or paste a full get.php link', 'رابط السيرفر، أو الصق رابط get.php كامل');
  }
  function lockGo(b) { var g = $('#lGo'); g.disabled = b; g.textContent = b ? 'Signing In…' : 'Sign In'; }
  function loginHint(msg) { setLoginError({ kind: 'x', message: '' }); $('#lErr').innerHTML = '<b>' + esc(arOr('Almost there', 'خطوة أخيرة')) + '.</b> ' + esc(msg); }
  function saveLoginDraft() { save('loginDraft', { server: $('#lServer').value, user: $('#lUser').value, pass: $('#lPass').value, epg: $('#lEpg') ? $('#lEpg').value : '', mode: LOGMODE }); }
  ensureLoginUi();
  ['lServer', 'lUser', 'lPass', 'lEpg'].forEach(function (id) { var el = $('#' + id); if (el) el.addEventListener('input', saveLoginDraft); });
  $('#lForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var raw = $('#lServer').value.trim();
    if (LOGMODE === 'm3u') {
      if (!raw) { loginHint(arOr('Paste your playlist (M3U) link to continue.', 'الصق رابط قائمة التشغيل (M3U) للمتابعة.')); return; }
      var link = xtreamFromLink(raw), epg = $('#lEpg') ? $('#lEpg').value.trim() : '';
      setLoginError(null); lockGo(true);
      var go = link
        ? signIn(link.server, link.user, link.pass, false).catch(function (er) {
            // Some providers serve get.php but block player_api: fall back to reading the link as a playlist.
            if (er && (er.kind === 'notserver' || er.kind === 'timeout')) return signInM3U(raw, epg);
            throw er;
          })
        : signInM3U(raw, epg);
      go.catch(function (er) { setLoginError(er); }).then(function () { lockGo(false); });
      return;
    }
    // In Xtream mode, a pasted get.php / player_api link signs in the full account (live, movies, series, guide).
    var link2 = xtreamFromLink(raw);
    if (link2) {
      setLoginError(null); lockGo(true);
      signIn(link2.server, link2.user, link2.pass, false).catch(function (er) {
        if (er && (er.kind === 'notserver' || er.kind === 'timeout')) return signInM3U(raw, '');  // get.php that blocks player_api
        throw er;
      }).catch(function (er) { setLoginError(er); }).then(function () { lockGo(false); });
      return;
    }
    var user = $('#lUser').value, pass = $('#lPass').value;
    if (!raw || !user.trim() || !pass) { loginHint(arOr('Fill in the Server URL, username and password from your ' + PROV + ' details.', 'أدخل رابط السيرفر واسم المستخدم وكلمة المرور من اشتراكك.')); return; }
    setLoginError(null); lockGo(true);
    signIn(raw, user, pass, false).catch(function (er) { setLoginError(er); }).then(function () { lockGo(false); });
  });
  $('#lDemo').addEventListener('click', function () { signIn('', '', '', true); });
  function signOut() {
    closePlayer(); save('login', null); S.info = null; S.cache = {}; S.profile = null; S.src = ''; S.m3uId = ''; M3U = null;
    showLogin(null);
  }

  /* ---------- Who's watching? ---------- */
  var PF = { mode: 'pick', edit: null, delArm: false };
  function pkey() { return 'profiles.' + acctBase(); }
  function getProfiles() {
    var p = load(pkey(), null);
    if (!p || !p.length) {
      // A new user's first profile starts on Vulture Blue.
      p = [{ id: 'p' + Date.now().toString(36), name: 'Main', color: COLORS[0], theme: 'vblue', lang: CFG.lang === 'ar' ? 'ar' : 'en' }];
      // Keep My List / Continue Watching saved before profiles existed.
      ['fav.', 'resume.', 'lastCat.'].forEach(function (k) {
        var old = load(k + acctBase(), null);
        if (old) save(k + acctBase() + '#' + p[0].id, old);
      });
      save(pkey(), p);
    }
    // Profiles from before per-profile settings: give them the device's current language and theme,
    // so nothing changes for anyone on update. Only adds missing fields; never removes or renames.
    var added = false;
    p.forEach(function (x) {
      if (x.lang !== 'ar' && x.lang !== 'en') { x.lang = CFG.lang === 'ar' ? 'ar' : 'en'; added = true; }
      if (!x.theme && !x.kids) { x.theme = isKidsTheme(CFG.theme) ? 'netflix' : (CFG.theme || 'netflix'); added = true; }
      // Kids profiles that never picked a look keep the one they've been using (Ocean Fun).
      if (!x.theme && x.kids) { x.theme = 'kocean'; added = true; }
    });
    if (added) save(pkey(), p);
    return p;
  }
  function avatarHTML(p, small) {
    return '<div class="pav' + (small ? ' small' : '') + '" style="background:linear-gradient(150deg, rgba(255,255,255,.2), rgba(0,0,0,.32)), ' + esc(p.color || COLORS[0]) + '">' +
      (p.img ? '<img class="pav-img' + (p.cut || isCutout(p.img) ? ' cut' : '') + '" src="' + esc(p.img) + '" alt="">' : FACE) +
      (p.kids && !small ? '<span class="pav-kids">KIDS</span>' : '') + (p.pin && !small ? '<span class="pav-lock">' + ICON.lock + '</span>' : '') + '</div>';
  }
  function isKids() { return !!(S.profile && S.profile.kids); }
  /* ---------- Kids profiles ----------
     Category names that count as children's content (English and Arabic). "Anime" and "Family" are left out on purpose:
     those categories usually hold grown-up shows too. */
  var KIDS_RE = /kid|child|cartoon|animation|animated|toon|disney|pixar|dreamworks|junior|\bjr\b|baby|nick|cocomelon|spacetoon|majid|cbeebies|boomerang|baraem|أطفال|اطفال|كرتون|رسوم متحركة|سبيستون|ماجد|براعم|طيور الجنة|كراميش/i;
  var NOT_KIDS_CAT = /anime|أنمي|انمي|adult|xxx|(^|[^0-9])18\s*\+|\+\s*18|for adults|للكبار|horror|رعب|erotic|mature/i;
  // Kids channels, wherever the provider put them.
  var KIDS_CH_RE = /spacetoon|سبيستون|cartoon|كرتون|nickelodeon|nick\s?jr|nicktoons|\bnick\b|disney\s?(junior|jr|channel|xd|kids)|baby\s?tv|cbeebies|boomerang|cartoonito|\bpogo\b|majid|ماجد|baraem|براعم|\bjeem\b|جيم|mbc\s?3|\bkids?\b|toons?\b|duck\s?tv|da\s?vinci|ajyal|أجيال|karameesh|كراميش|toyor|طيور|cocomelon|pbs\s?kids|tiji|gulli|minimax|\bkika\b|rai\s?yoyo|zoomoo|discovery\s?kids|nat\s?geo\s?kids|أطفال|اطفال/i;
  var NOT_KIDS_CH = /news|أخبار|اخبار|sport|رياض|xxx|adult|(^|[^0-9])18\s*\+|\+\s*18|horror|رعب|\bbein\b|\bssc\b|mbc\s?(1|2|4|max|action|drama|bollywood|masr)\b/i;
  var ADULT_TITLE = /(^|[^0-9])18\s*\+|\+\s*18|\bxxx\b|\badult\b|erotic|hentai|ecchi|للكبار|إباحي/i;
  // Cartoons made for grown-ups (they often sit in "Cartoons" or "Animation" categories).
  var ADULT_TOONS = ('family guy|american dad|rick and morty|south park|bojack horseman|archer|big mouth|paradise pd|harley quinn|invincible|castlevania|' +
    'love death and robots|love death robots|hazbin hotel|helluva boss|beavis and butt head|beavis and butthead|king of the hill|solar opposites|disenchantment|' +
    'primal|blood of zeus|arcane|cyberpunk edgerunners|sausage party|inside job|f is for family|robot chicken|aqua teen hunger force|mr pickles|smiling friends|' +
    'boondocks|brickleberry|ugly americans|happy tree friends|superjail|metalocalypse|tuca and bertie|undone|legend of vox machina|velma|krapopolis|' +
    'squidbillies|venture bros|drawn together|moral orel|hit monkey|q force|fairfax|human resources|the great north|duncanville|sealab 2021|futurama|' +
    'devilman crybaby|attack on titan|chainsaw man|jujutsu kaisen|berserk|tokyo ghoul|hellsing|elfen lied|akira|perfect blue|heavy metal|fritz the cat|' +
    'team america|the simpsons movie|bob s burgers|bobs burgers|final space|digman|mike tyson mysteries|kaos|clone high').split('|');
  function kidsCatOk(c) { var n = String(c.category_name || ''); return c.category_id === 'kidsch' || (KIDS_RE.test(n) && !NOT_KIDS_CAT.test(n)); }
  function kidsCats(cats) { return isKids() ? cats.filter(kidsCatOk) : cats; }
  function kidsTitleOk(name) {
    if (ADULT_TITLE.test(name || '')) return false;
    var n = ' ' + normT(name) + ' ';
    return !ADULT_TOONS.some(function (t) { return n.indexOf(' ' + t + ' ') >= 0; });
  }
  function kidsChannelOk(name, inKidsCat) {
    name = String(name || '');
    if (ADULT_TITLE.test(name)) return false;
    if (KIDS_CH_RE.test(name)) return !/xxx|adult|18\s*\+|\+\s*18/i.test(name);
    return inKidsCat && !NOT_KIDS_CH.test(name);
  }
  // In a kids profile every list goes through here: only kids categories, a "Kids Channels" row gathered from
  // every category (Spacetoon, Cartoon Network…), and grown-up titles taken out.
  var KIDS_ACTIONS = { get_live_categories: 1, get_vod_categories: 1, get_series_categories: 1, get_live_streams: 1, get_vod_streams: 1, get_series: 1 };
  function kidsApi(action, extra, nocache) {
    var catAction = /_categories$/.test(action);
    if (catAction) return rawApi(action, extra, nocache).then(function (cats) {
      var k = arr(cats).filter(kidsCatOk);
      if (action === 'get_live_categories') k.unshift({ category_id: 'kidsch', category_name: 'Kids Channels' });
      return k;
    });
    var isLive = action === 'get_live_streams', cid = extra && extra.category_id;
    var catOf = isLive ? 'get_live_categories' : action === 'get_series' ? 'get_series_categories' : 'get_vod_categories';
    if (isLive && cid === 'kidsch') return rawApi(action, null, nocache).then(function (l) {
      var seen = {};
      return arr(l).filter(function (ch) { var ok = kidsChannelOk(ch.name, false) && !seen[ch.stream_id]; seen[ch.stream_id] = 1; return ok; });
    });
    // ids: kids categories -> 'strict' (clearly for kids) or 'mixed' (Disney, Pixar, Animation… can hold grown-up titles).
    var kidsIds = rawApi(catOf).then(function (c) {
      var ids = {};
      arr(c).filter(kidsCatOk).forEach(function (x) {
        var n = x.category_name || '';
        // Brand / animation categories hold grown-up titles too (Marvel, Star Wars…), even when they also say "Kids".
        ids[String(x.category_id)] = { mixed: KIDS_MIXED.test(n) || !KIDS_STRICT.test(n), en: /\b(en|eng|english)\b|انجليزي|إنجليزي/i.test(n) };
      });
      return ids;
    }).catch(function () { return {}; });
    return Promise.all([rawApi(action, cid ? extra : null, nocache), kidsIds]).then(function (r) {
      var ids = r[1], kind = action === 'get_series' ? 'tv' : 'movie', seen = {};
      var list = arr(r[0]).filter(function (x) {
        var c = ids[String(x.category_id)];
        if (isLive) return kidsChannelOk(x.name, !!c);
        if (!c || !kidsTitleOk(x.name) || KIDS_CHECK.bad[kind + ':' + x.name]) return false;
        // English categories: no Arabic-only titles.
        if (c.en && isArabicText(x.name)) return false;
        // The same show listed in several categories appears once.
        var k = normT(x.name); if (k) { if (seen[k]) return false; seen[k] = 1; }
        return true;
      });
      if (isLive) return list;
      return kidsVerify(list, kind, ids);
    });
  }
  /* Kids: titles from "mixed" categories (Disney, Pixar, DreamWorks, Animation, Nick) only show once TMDB confirms they're
     Animation, Family or Kids and nothing grown-up (this keeps Marvel, Star Wars and the like out). Verdicts are remembered. */
  var KIDS_STRICT = /kid|child|cartoon|toon|junior|\bjr\b|baby|cocomelon|spacetoon|majid|cbeebies|boomerang|baraem|أطفال|اطفال|كرتون|رسوم متحركة|سبيستون|ماجد|براعم|طيور الجنة|كراميش/i;
  var KIDS_MIXED = /disney|pixar|dreamworks|marvel|lucas|animation|animated|\bnick/i;
  var KIDS_OK = load('kidsOk', {});
  function kidsFamilyOk(r) {
    if (!r || r.adult) return false;
    var g = r.genre_ids || (r.genres || []).map(function (x) { return x.id; });
    var family = g.some(function (x) { return x === 16 || x === 10751 || x === 10762; });
    var grown = g.some(function (x) { return x === 27 || x === 80 || x === 53 || x === 10752 || x === 10768 || x === 10749; });
    return family && !grown;
  }
  // Every kids title is checked once with TMDB: found but not Animation/Family/Kids = hidden. Titles TMDB doesn't know
  // stay only in clearly-kids categories (Kids, Cartoons, أطفال…), not in brand/animation categories.
  function kidsVerify(list, kind, ids) {
    var unknown = [], unknownKeep = [];
    var keep = list.filter(function (x) {
      var c = ids[String(x.category_id)] || {}, ck = kind + ':' + x.name;
      if (KIDS_OK[ck]) return true;
      if (KIDS_CHECK.bad[ck]) return false;
      if (unknown.length < 60) { unknown.push(x); return false; }
      return !c.mixed;     // beyond today's checks: only clearly-kids categories, checked next time
    });
    if (!unknown.length || !TM.key()) return Promise.resolve(keep.concat(unknown.filter(function (x) { return !(ids[String(x.category_id)] || {}).mixed; })));
    var i = 0, changed = false;
    var worker = function () {
      if (i >= unknown.length) return Promise.resolve();
      var x = unknown[i++], ck = kind + ':' + x.name, mixed = (ids[String(x.category_id)] || {}).mixed;
      return TM.search(kind, x.name).then(function (r) {
        if (r && kidsFamilyOk(r)) { KIDS_OK[ck] = 1; keep.push(x); }
        else if (r) { KIDS_CHECK.bad[ck] = 1; }
        else if (!mixed) keep.push(x);   // not on TMDB, but in a clearly-kids category
        changed = true;
      }, function () { if (!mixed) keep.push(x); }).then(worker);
    };
    return Promise.all([worker(), worker(), worker(), worker()]).then(function () {
      if (changed) { save('kidsOk', KIDS_OK); save('kidsCheck', KIDS_CHECK.bad); }
      return keep;
    });
  }
  /* Second check with TMDB: titles whose details show they're for grown-ups (horror, crime, thriller, war, adult)
     are hidden as their cards appear, and remembered so they stay hidden. */
  var KIDS_BAD_GENRES = { 27: 1, 80: 1, 53: 1, 10752: 1, 10768: 1 };
  var KIDS_GOOD_GENRES = { 16: 1, 10751: 1, 10762: 1, 12: 1, 14: 1 };
  var KIDS_CHECK = { bad: load('kidsCheck', {}), q: [], active: 0, io: null };
  function kidsGenresBad(r) {
    if (!r) return false;
    if (r.adult) return true;
    var g = r.genre_ids || (r.genres || []).map(function (x) { return x.id; });
    var bad = g.some(function (x) { return KIDS_BAD_GENRES[x]; }), good = g.some(function (x) { return KIDS_GOOD_GENRES[x]; });
    return bad && !(good && g.indexOf(27) < 0 && g.indexOf(80) < 0);
  }
  function kidsObserve(box) {
    if (!isKids() || !TM.key() || !window.IntersectionObserver || !box) return;
    if (!KIDS_CHECK.io) KIDS_CHECK.io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { KIDS_CHECK.io.unobserve(e.target); KIDS_CHECK.q.push(e.target); } });
      kidsPump();
    }, { rootMargin: '400px' });
    $$('.card:not([data-kc])', box).forEach(function (el) { el.setAttribute('data-kc', '1'); KIDS_CHECK.io.observe(el); });
  }
  function kidsPump() {
    while (KIDS_CHECK.active < 2 && KIDS_CHECK.q.length) {
      var el = KIDS_CHECK.q.shift();
      if (!document.body.contains(el)) continue;
      var list = S.lists[el.getAttribute('data-l')], item = list && list[+el.getAttribute('data-i')];
      if (!item) continue;
      var kind = el.getAttribute('data-k') === 'series' ? 'tv' : 'movie', ck = kind + ':' + item.name;
      if (KIDS_CHECK.bad[ck]) { el.classList.add('kid-hide'); continue; }
      if (KIDS_OK[ck]) continue;
      KIDS_CHECK.active++;
      (function (el, kind, ck, name) {
        TM.search(kind, name).then(function (r) {
          // Found on TMDB but not Animation/Family/Kids (or grown-up genres): hidden and remembered.
          if (r && !kidsFamilyOk(r)) { KIDS_CHECK.bad[ck] = 1; el.classList.add('kid-hide'); save('kidsCheck', KIDS_CHECK.bad); }
          else if (r) { KIDS_OK[ck] = 1; save('kidsOk', KIDS_OK); }
        }).catch(function () {}).then(function () { KIDS_CHECK.active--; kidsPump(); });
      })(el, kind, ck, item.name);
    }
  }
  // Age ratings that are fine for children (US, UK and others), used when a kids profile opens a title.
  var KIDS_OK_CERT = /^(G|PG|U|TV-Y|TV-Y7|TV-Y7-FV|TV-G|TV-PG|0|6|7|L|AL|A|E|ATP|T|K-7|Btl|Tous publics)$/i;
  function kidsDetailsOk(t, kind) {
    if (!t) return true;
    if (kidsGenresBad(t)) return false;
    var certs = [];
    if (kind === 'movie') ((t.release_dates && t.release_dates.results) || []).forEach(function (r) { (r.release_dates || []).forEach(function (d) { if (d.certification) certs.push([r.iso_3166_1, d.certification]); }); });
    else ((t.content_ratings && t.content_ratings.results) || []).forEach(function (r) { if (r.rating) certs.push([r.iso_3166_1, r.rating]); });
    var pick = certs.filter(function (c) { return c[0] === 'US'; })[0] || certs.filter(function (c) { return c[0] === 'GB'; })[0] || certs[0];
    return !pick || KIDS_OK_CERT.test(String(pick[1]).trim());
  }
  function kidsBlockedHTML(o) {
    return heroHTML({ title: o.title, poster: o.poster, backdrop: o.backdrop }, '') + '<div class="mbody"><div class="kid-block"><h3>This title isn\'t for kids</h3>' +
      '<p>Its age rating or genre is for older viewers, so it\'s hidden in Kids profiles.</p><button class="f btn white" data-act="closeModal">Back</button></div></div>';
  }
  function showProfiles(mode) {
    closePlayer(); closeModal(true);
    if (isGuest()) { S.profile = null; guestWipe(); document.body.classList.remove('easy'); }
    var back = !mode ? bootProfile(getProfiles()) : null;
    if (back) {
      S.profile = back; save('lastProfile.' + acctBase(), back.id); applyLook(profPrefs(back));
      // Back from a language restart into a kids profile: its intro still plays.
      if (back.kids && window.VT_INTRO && CFG.intro !== false) window.VT_INTRO.play(true, profPrefs(back).theme);
      enterApp(); return;
    }
    showOnly('profiles');
    PF.mode = mode || 'pick'; PF.edit = null; PF.delArm = false;
    renderProfiles();
  }
  // The time next to the logo on the "Who's watching?" screen.
  // The time: right of the logo on "Who's watching?", left of the logo inside every profile. Updates on the minute.
  function pfClock() {
    var t = clock12(new Date());
    var a = $('#pfClock'), b = $('#tbClock');
    if (a) a.textContent = t;
    if (b) { var rl = typeof ramadanLine === 'function' ? ramadanLine() : ''; b.textContent = t + (rl ? '  ·  ' + rl : ''); }
    // The greeting follows the clock too (morning → afternoon …) without redrawing the screen.
    var g = $('#pfGreet'), q = $('#pfAsk');
    if (g && q && typeof pfGreeting === 'function') { var gr = pfGreeting(); if (g.textContent !== gr.hello) { g.textContent = gr.hello; q.textContent = gr.ask; } }
    clearTimeout(S.pfClockT);
    S.pfClockT = setTimeout(pfClock, 60500 - Date.now() % 60000);
  }
  /* "Who's watching?": a short greeting for the time of day above one plain question that never changes. */
  var PF_HELLO = { morning: ['Good morning', 'صباح الخير'], afternoon: ['Good afternoon', 'مساء الخير'], evening: ['Good evening', 'مساء الخير'], night: ['Good evening', 'مساء الخير'] };
  function pfGreeting() {
    var h = new Date().getHours(), p = h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 22 ? 'evening' : 'night';
    var ar = CFG.lang === 'ar' ? 1 : 0;
    // In Ramadan (prayer times turned on): "Ramadan Kareem · Iftar in 1 h 12 min".
    var rl = ramadanLine();
    if (rl || isRamadan()) return { period: p, hello: (ar ? 'رمضان كريم' : 'Ramadan Kareem') + (rl ? '  ·  ' + rl : ''), ask: ar ? 'مين يشاهد؟' : 'Who\'s watching?' };
    return { period: p, hello: PF_HELLO[p][ar], ask: ar ? 'مين يشاهد؟' : 'Who\'s watching?' };
  }
  function renderProfiles() {
    pfClock();
    var list = getProfiles(), box = $('#pfBox');
    if (PF.mode === 'edit') { renderProfileEdit(list); return; }
    var order = PF.mode === 'order', manage = PF.mode === 'manage' || order, d = daysLeft(), gr = pfGreeting();
    box.innerHTML = (order ? '<h1>Change Order</h1><p class="pf-hint">' + esc(arOr('Select a profile, then move it with ← and →. Press OK again to put it down.', 'اختر ملفاً ثم حرّكه بالسهمين ← و →. اضغط OK مرة أخرى لتثبيته.')) + '</p>' : manage ? '<h1>Manage Profiles</h1>' : '<div class="pf-greet" id="pfGreet">' + esc(gr.hello) + '</div><h1 id="pfAsk">' + esc(gr.ask) + '</h1>') + '<div class="pf-list">' +
      list.map(function (p, i) {
        return '<div class="f pf' + (order && PF.grab === i ? ' grab' : '') + '" tabindex="0" data-act="' + (order ? 'pfGrab' : manage ? 'pfEdit' : 'pfPick') + '" data-i="' + i + '"><div style="position:relative">' + avatarHTML(p) +
          (manage && !order ? '<div class="pf-pen">' + ICON.pencil + '</div>' : '') + (order ? '<div class="pf-move">' + ICON.left + ICON.right + '</div>' : '') + '</div><div class="pf-name">' + esc(p.name) + '</div></div>';
      }).join('') +
      (!manage ? '<div class="f pf" tabindex="0" data-act="pfGuest"><div class="pav pf-guest"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 19.5c1.2-3.4 3.8-5 7-5s5.8 1.6 7 5"/></svg></div><div class="pf-name">' + esc(arOr('Guest', 'ضيف')) + '</div></div>' : '') +
      (list.length < 10 && manage && !order ? '<div class="f pf" tabindex="0" data-act="pfAdd"><div class="pav pf-add">' + ICON.plus + '</div><div class="pf-name">Add Profile</div></div>' : '') +
      '</div><div class="pf-actions">' + (manage && !order && list.length > 1 ? '<button class="f btn outline" data-act="pfOrder">Change Order</button>' : '') +
      '<button class="f btn outline" data-act="' + (order ? 'pfOrderDone' : 'pfManage') + '">' + (manage ? 'Done' : 'Manage Profiles') + '</button></div>' +
      // The subscription line shows here only when it's running out (the full status is in Settings > Account).
      (!manage && (daysClass(d) === 'warn' || daysClass(d) === 'bad') ? '<div class="pf-days">Subscription: <b class="' + daysClass(d) + '" style="color:' + (daysClass(d) === 'bad' ? 'var(--red)' : daysClass(d) === 'warn' ? 'var(--amber)' : 'var(--text2)') + '">' + esc(daysText(d)) + '</b>' + (d !== null && d >= 0 ? ' &middot; ends ' + esc(expDate()) : '') + '</div>' : '') +
      '<div class="pf-phone" id="pfPhone" hidden></div>';
    S.phoneWasOn = undefined; setTimeout(pfPhoneFill, 0);
    var last = load('lastProfile.' + acctBase(), ''), idx = 0;
    list.forEach(function (p, i) { if (p.id === last) idx = i; });
    if (order && PF.focusI != null) idx = PF.focusI;
    var tiles = $$('.pf', box); if (tiles[idx]) tiles[idx].focus();
    pfRowFade();
  }
  // Many profiles: one row that scrolls sideways; the edges fade only when there's more to see that way.
  function pfRowFade() {
    var r = $('#pfBox .pf-list'); if (!r) return;
    var upd = function () {
      var max = r.scrollWidth - r.clientWidth, x = Math.abs(r.scrollLeft);
      r.classList.toggle('more-start', max > 4 && x > 4); r.classList.toggle('more-end', max > 4 && x < max - 4);
    };
    r.onscroll = upd; upd();
  }
  /* Change Order (Manage Profiles): OK picks a profile up, ← and → move it, OK puts it down. The order is saved as you go. */
  ACT.pfOrder = function () { PF.mode = 'order'; PF.grab = -1; PF.focusI = 0; renderProfiles(); };
  ACT.pfOrderDone = function () { PF.mode = 'manage'; PF.grab = -1; PF.focusI = null; renderProfiles(); };
  ACT.pfGrab = function (el, l, i) { i = +el.getAttribute('data-i'); PF.grab = PF.grab === i ? -1 : i; PF.focusI = i; renderProfiles(); };
  function profileOrderKey(e) {
    if ($('#profiles').hidden || PF.mode !== 'order' || !(PF.grab >= 0) || (e.keyCode !== 37 && e.keyCode !== 39)) return false;
    e.preventDefault(); e.stopPropagation();
    var list = getProfiles(), i = PF.grab, rtl = document.documentElement.getAttribute('dir') === 'rtl';
    var j = i + (e.keyCode === 39 ? 1 : -1) * (rtl ? -1 : 1);
    if (j < 0 || j >= list.length) return true;
    var x = list.splice(i, 1)[0]; list.splice(j, 0, x); save(pkey(), list);
    PF.grab = j; PF.focusI = j; renderProfiles();
    return true;
  }
  function renderProfileEdit(list) {
    var e = PF.edit, isNew = e.i < 0;
    $('#pfBox').innerHTML = '<h1>' + (isNew ? 'Add Profile' : 'Edit Profile') + '</h1>' +
      '<div class="pf-editor"><button class="f pf-change" data-act="pfIcon" title="Change icon">' + avatarHTML({ color: e.color, img: e.img }) +
      '<span class="pf-change-lbl">' + ICON.pencil + 'Change icon</span></button><div class="pf-form">' +
      '<input class="f pf-input" id="pfName" maxlength="20" placeholder="Name" spellcheck="false" autocomplete="off" autocorrect="off" value="' + esc(e.name) + '">' +
      '<div class="lbl">Background colour</div><div class="swatches">' + COLORS.map(function (c) {
        return '<button class="f sw' + (c === e.color ? ' on' : '') + '" data-act="pfColor" data-c="' + c + '" style="background:' + c + '" title="Choose colour"></button>';
      }).join('') + '</div>' +
      '<div class="pf-opt f" tabindex="0" data-act="pfKids"><div><b>Kids profile</b><span>Only shows children\'s movies, shows and channels.</span></div><span class="switch' + (e.kids ? ' on' : '') + '"></span></div>' +
      '<div class="lbl">Profile lock (PIN)</div><input class="f pf-input pf-pin" id="pfPin" maxlength="4" inputmode="numeric" type="text" autocomplete="off" placeholder="No lock: type 4 numbers to add one" value="' + esc(e.pin || '') + '">' +
      '<div class="pf-err" id="pfErr"></div></div></div>' +
      '<div class="pf-actions"><button class="f btn white" data-act="pfSave">Save</button><button class="f btn outline" data-act="pfCancel">Cancel</button>' +
      (!isNew && list.length > 1 ? '<button class="f btn outline" data-act="pfDelete">' + (PF.delArm ? 'Press again to delete' : 'Delete Profile') + '</button>' : '') + '</div>';
  }
  function pickProfile(p) {
    // Speed check for the Log: how long until the home rows are on screen.
    var pt0 = performance.now();
    (function wait(n) {
      if ($$('#hrows .hrow').length > 2 || n > 120) { dlog('Speed: profile opened, ' + $$('#hrows .hrow').length + ' rows on screen after ' + Math.round(performance.now() - pt0) + ' ms'); return; }
      setTimeout(function () { wait(n + 1); }, 50);
    })(0);
    S.profile = p;
    if (!p.guest) save('lastProfile.' + acctBase(), p.id);
    pinNoteShow(p);
    var pr = profPrefs(p);
    applyLook(pr);
    // A different language needs a quick restart; come straight back into this profile afterwards.
    if (pr.lang !== langNow()) { setCfg('lang', pr.lang); restartInto(p); return; }
    // Kids profiles get their own playful intro when they're picked (a grown-up profile after a kids one gets the cinematic one).
    // Only kids profiles get an intro when picked (their playful one, in their colours). Grown-up profiles go straight in;
    // the blue and white intro plays once, when the app opens.
    if (p.kids && window.VT_INTRO && CFG.intro !== false) window.VT_INTRO.play(true, pr.theme);
    enterApp();
  }
  function restartInto(p) {
    if (p) save('bootProfile', { id: p.id, at: Date.now() });
    var f = $('#fader'); f.classList.add('on', 'slow'); setTimeout(function () { location.reload(); }, 450);
  }
  // After a restart for a language change, open the profile that asked for it (once, within a minute).
  function bootProfile(list) {
    var b = load('bootProfile', null);
    if (!b || !b.id) return null;
    save('bootProfile', null);
    if (Date.now() - (b.at || 0) > 60000) return null;
    return list.filter(function (p) { return p.id === b.id; })[0] || null;
  }
  ACT.pfPick = function (el, l, i) {
    var p = getProfiles()[i];
    if (p.pin) { PF.mode = 'pin'; PF.pinFor = p; PF.pinVal = ''; PF.pinPurpose = 'open'; renderPin(); return; }
    pickProfile(p);
  };
  /* PIN screen, two ways to type (remembered on this device):
     - Remote buttons (like a games console): each button is a number, shown on screen. ↑ 1, → 2, ← 3, ↓ 4, OK 5,
       CH+ 6, CH− 7, and on remotes that have them Red 8, Green 9, Blue 0. Number keys always work too. Back deletes.
     - Number pad: the on-screen keypad, moved around with the arrows. */
  var PIN_BTNS = [[38, '1', '↑'], [39, '2', '→'], [37, '3', '←'], [40, '4', '↓'], [13, '5', 'OK'], [33, '6', 'CH +'], [34, '7', 'CH −'], [403, '8', 'Red'], [404, '9', 'Green'], [406, '0', 'Blue']];
  function pinUse() { return load('pinUse', 'buttons') === 'pad' ? 'pad' : 'buttons'; }
  function renderPin(bad) {
    var p = PF.pinFor, pad = pinUse() === 'pad', lockLeft = pinLockLeft();
    clearTimeout(PF.lockT); if (lockLeft) PF.lockT = setTimeout(function () { if (PF.mode === 'pin' && !$('#profiles').hidden) renderPin(false); }, 1000);
    var dots = '<div class="pin-dots">' + [0, 1, 2, 3].map(function (i) { return '<span class="' + (i < PF.pinVal.length ? 'on' : '') + (i === PF.pinVal.length ? ' next' : '') + '"><i></i></span>'; }).join('') + '</div>';
    var legend = '<div class="pin-legend">' + PIN_BTNS.map(function (b) {
      var c = b[2] === 'Red' ? ' red' : b[2] === 'Green' ? ' green' : b[2] === 'Blue' ? ' blue' : '';
      return '<div class="pin-map"><span class="pin-btn' + c + '">' + (c ? '' : esc(b[2])) + '</span><b>' + b[1] + '</b></div>';
    }).join('') + '</div>';
    var keypad = '<div class="pin-pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 'x', 0, '‹'].map(function (d) {
      return d === 'x' ? '<button class="f btn outline pin-k" data-act="pfManageBack">' + esc(arOr('Cancel', 'إلغاء')) + '</button>'
        : '<button class="f pin-k" data-act="pinKey" data-d="' + d + '"' + (d === '‹' ? ' title="Delete" aria-label="Delete">' + ICON.backspace : '>' + d) + '</button>';
    }).join('') + '</div>';
    $('#pfBox').innerHTML = '<div class="pin' + (bad ? ' shake' : '') + '"><div class="pin-av">' + avatarHTML(p) + '</div><p class="pin-lbl">Profile lock is on.</p><h1>' + (PF.pinPurpose === 'edit' ? esc(arOr('Enter the PIN to change this profile.', 'أدخل الرمز لتعديل هذا الملف.')) : 'Enter your PIN to access this profile.') + '</h1>' +
      dots + '<div class="pf-err" style="text-align:center">' + (lockLeft ? esc(arOr('Too many wrong tries. Try again in ' + lockLeft + ' seconds.', 'محاولات خاطئة كثيرة. حاول بعد ' + lockLeft + ' ثانية.')) : bad ? 'Wrong PIN. Try again.' : '&nbsp;') + '</div>' +
      (pad ? keypad : '<p class="pin-hint">' + esc(arOr('Press the remote button for each number. Back deletes. Yellow opens the number pad.', 'اضغط زر الريموت لكل رقم. زر الرجوع يحذف. الأصفر يفتح لوحة الأرقام.')) + '</p>' + legend) +
      '<div class="pin-switch"><button class="f btn outline" data-act="pinUseSwitch">' + esc(pad ? arOr('Use remote buttons', 'استخدم أزرار الريموت') : arOr('Use number pad', 'استخدم لوحة الأرقام')) + '</button>' +
      (pad ? '' : '<button class="f btn outline" data-act="pfManageBack">' + esc(arOr('Cancel', 'إلغاء')) + '</button>') +
      '<button class="f btn outline" data-act="pinForgot">' + esc(arOr('Forgot PIN?', 'نسيت الرمز؟')) + '</button></div></div>';
    if (pad) { var k = $('[data-d="1"]'); if (k) k.focus(); }
    else if (document.activeElement) document.activeElement.blur();
  }
  ACT.pinUseSwitch = function () { save('pinUse', pinUse() === 'pad' ? 'buttons' : 'pad'); PF.pinVal = ''; renderPin(false); };
  // Remote-buttons mode: called first by the key handler; true when the key was a PIN button.
  function pinButtonKey(e) {
    if ($('#profiles').hidden || PF.mode !== 'pin' || pinUse() !== 'buttons') return false;
    var ae = document.activeElement;
    // OK on the on-screen buttons (pointer or phone) still presses them.
    if (e.keyCode === 13 && ae && ae.closest && ae.closest('.pin-switch')) return false;
    var b = PIN_BTNS.filter(function (x) { return x[0] === e.keyCode; })[0];
    // Yellow (not a number) switches to the number pad, so remotes without a pointer can reach Forgot PIN and the rest.
    if (e.keyCode === 405) { e.preventDefault(); e.stopPropagation(); ACT.pinUseSwitch(); return true; }
    if (b) { e.preventDefault(); e.stopPropagation(); pinPress(b[1]); return true; }
    if ((e.keyCode === 461 || e.keyCode === 8) && PF.pinVal) { e.preventDefault(); e.stopPropagation(); pinPress('‹'); return true; }
    return false;
  }
  /* PIN safety, kept light: 5 wrong tries in a row pause the PIN screen for 30 seconds; editing a locked profile needs its
     PIN; and when a PIN is changed, removed or reset, the profile's owner gets a note the next time they open it. */
  PF.fails = {}; PF.lockUntil = {};
  function pinLockLeft() { var u = PF.pinFor && PF.lockUntil[PF.pinFor.id]; return u && u > Date.now() ? Math.ceil((u - Date.now()) / 1000) : 0; }
  function pinPress(d) {
    if (pinLockLeft()) { renderPin(false); return; }
    if (d === '‹') PF.pinVal = PF.pinVal.slice(0, -1);
    else if (PF.pinVal.length < 4) PF.pinVal += d;
    if (PF.pinVal.length === 4) {
      if (PF.pinVal === PF.pinFor.pin) {
        var p = PF.pinFor; PF.fails[p.id] = 0;
        if (PF.pinPurpose === 'edit') { PF.pinPurpose = null; pfEditOpen(PF.editI); return; }
        PF.mode = 'pick'; pickProfile(p); return;
      }
      var id = PF.pinFor.id; PF.fails[id] = (PF.fails[id] || 0) + 1;
      if (PF.fails[id] >= 5) { PF.fails[id] = 0; PF.lockUntil[id] = Date.now() + 30000; }
      PF.pinVal = ''; var f = document.activeElement && document.activeElement.getAttribute('data-d'); renderPin(true);
      var b = f && $('[data-d="' + f + '"]'); if (b) b.focus();
      return;
    }
    var keep = document.activeElement && document.activeElement.getAttribute('data-d');
    renderPin(false);
    var kb = keep && $('[data-d="' + keep + '"]'); if (kb) kb.focus();
  }
  ACT.pinKey = function (el) { pinPress(el.getAttribute('data-d')); };
  ACT.pfManageBack = function () { PF.mode = PF.pinPurpose === 'edit' ? 'manage' : 'pick'; PF.pinPurpose = null; renderProfiles(); };
  // Forgot PIN: removes the PIN after a short pause to confirm (no passwords), and leaves the owner a note.
  ACT.pinForgot = function () {
    var p = PF.pinFor; if (!p) return; clearTimeout(PF.lockT);
    PF.forgotAt = Date.now() + 5000;
    $('#pfBox').innerHTML = '<div class="pin"><div class="pin-av">' + avatarHTML(p) + '</div><h1>' + esc(arOr('Reset the PIN for ', 'إعادة تعيين رمز ') + p.name + arOr('?', '؟')) + '</h1>' +
      '<p class="pf-hint">' + esc(arOr('The PIN will be removed, and ' + p.name + ' will see a note about it the next time they open this profile. They can set a new PIN in Manage Profiles.',
        'سيُحذف الرمز، وسيرى ' + p.name + ' تنبيهاً بذلك عند فتح هذا الملف في المرة القادمة. يمكن تعيين رمز جديد من إدارة الملفات.')) + '</p>' +
      '<div class="pin-switch"><button class="f btn white" data-act="pinForgotYes" id="pinForgotYes" disabled></button><button class="f btn outline" data-act="pinForgotNo">' + esc(arOr('Cancel', 'إلغاء')) + '</button></div></div>';
    var tick = function () {
      var b = $('#pinForgotYes'); if (!b) return;
      var left = Math.ceil((PF.forgotAt - Date.now()) / 1000);
      if (left > 0) { b.disabled = true; b.textContent = arOr('Reset PIN (' + left + ')', 'إعادة التعيين (' + left + ')'); setTimeout(tick, 250); }
      else { b.disabled = false; b.textContent = arOr('Reset PIN', 'إعادة تعيين الرمز'); }
    };
    tick();
    var no = $('[data-act="pinForgotNo"]'); if (no) no.focus();
  };
  ACT.pinForgotNo = function () { PF.pinVal = ''; renderPin(false); };
  ACT.pinForgotYes = function () {
    if (Date.now() < (PF.forgotAt || 0)) return;
    var list = getProfiles(), id = PF.pinFor && PF.pinFor.id;
    list.forEach(function (x) { if (x.id === id) { x.pin = ''; x.pinNote = { t: Date.now(), how: 'reset' }; } });
    save(pkey(), list);
    PF.mode = 'pick'; PF.pinPurpose = null; PF.pinFor = null; renderProfiles();
    toast(arOr('PIN removed', 'تم حذف الرمز'));
  };
  // The note for the profile's owner (shown once, when they open the profile).
  function pinNoteShow(p) {
    var n = p && p.pinNote; if (!n || !n.t) return;
    var d = new Date(n.t), mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
    var when = d.getDate() + ' ' + mo + ', ' + clock12(d), what = n.how === 'reset' ? arOr('was reset with Forgot PIN', 'أُعيد تعيينه عبر نسيت الرمز') : n.how === 'removed' ? arOr('was removed', 'حُذف') : arOr('was changed', 'تغيّر');
    setTimeout(function () { toast(arOr('Your profile PIN ' + what + ' on ' + when + '. If that wasn\'t you, set a new one in Manage Profiles.', 'رمز ملفك ' + what + ' في ' + when + '. إن لم تكن أنت، عيّن رمزاً جديداً من إدارة الملفات.'), 10000); }, 1200);
    saveProfile({ pinNote: null });
  }
  ACT.pfKids = function (el) { PF.edit.kids = !PF.edit.kids; $('.switch', el).classList.toggle('on', PF.edit.kids); };
  ACT.pfManage = function () { PF.mode = PF.mode === 'manage' ? 'pick' : 'manage'; renderProfiles(); };
  // A locked profile asks for its PIN before it can be changed (picture, name, kids, PIN or deleting it).
  ACT.pfEdit = function (el, l, i) { var p = getProfiles()[i]; if (p && p.pin) { PF.mode = 'pin'; PF.pinFor = p; PF.pinVal = ''; PF.pinPurpose = 'edit'; PF.editI = i; renderPin(); return; } pfEditOpen(i); };
  function pfEditOpen(i) { var p = getProfiles()[i]; PF.mode = 'edit'; PF.delArm = false; PF.edit = { i: i, name: p.name, color: p.color, img: p.img || '', cut: !!p.cut, kids: !!p.kids, pin: p.pin || '' }; renderProfiles(); $('#pfName').focus(); };
  ACT.pfAdd = function () { PF.mode = 'edit'; PF.delArm = false; PF.edit = { i: -1, name: '', color: COLORS[0], img: '', kids: false, pin: '' }; renderProfiles(); $('#pfName').focus(); };
  function keepEdits() { PF.edit.name = $('#pfName').value; var pin = $('#pfPin'); if (pin) PF.edit.pin = pin.value; }
  ACT.pfIcon = function () {
    keepEdits();
    PK.kids = !!PF.edit.kids;
    openPicker(PF.edit.name || 'this profile', { color: PF.edit.color, img: PF.edit.img, cut: PF.edit.cut }, function (choice) {
      if (choice) { PF.edit.img = choice.img; PF.edit.cut = !!choice.cut; if (choice.color) PF.edit.color = choice.color; }
      renderProfiles();
      var b = $('.pf-change'); if (b) b.focus();
    });
  };
  ACT.pfColor = function (el) {
    keepEdits(); PF.edit.color = el.getAttribute('data-c');
    renderProfiles();
    var sw = $('.sw[data-c="' + PF.edit.color + '"]'); if (sw) sw.focus();
  };
  ACT.pfSave = function () {
    var list = getProfiles(), name = $('#pfName').value.trim(), e = PF.edit;
    if (!name) { $('#pfErr').textContent = 'Give this profile a name.'; $('#pfName').focus(); return; }
    var dup = list.some(function (p, i) { return i !== e.i && p.name.toLowerCase() === name.toLowerCase(); });
    if (dup) { $('#pfErr').textContent = 'There\'s already a profile called ' + name + '.'; $('#pfName').focus(); return; }
    var pin = $('#pfPin').value.trim();
    if (pin && !/^\d{4}$/.test(pin)) { $('#pfErr').textContent = 'A PIN is exactly 4 numbers. Leave it empty for no lock.'; $('#pfPin').focus(); return; }
    var rec = { name: name, color: e.color, img: e.img || '', cut: !!e.cut, kids: !!e.kids, pin: pin };
    // A PIN that was there and changed or went away: the owner is told the next time they open the profile.
    if (e.i >= 0 && list[e.i].pin && list[e.i].pin !== pin) rec.pinNote = { t: Date.now(), how: pin ? 'changed' : 'removed' };
    // New profiles start with the device's current language (and theme, unless it's a kids profile).
    // New profiles: blue and pink for kids, Vulture Blue for grown-ups.
    if (e.i < 0) { rec.lang = CFG.lang === 'ar' ? 'ar' : 'en'; rec.theme = e.kids ? 'kpink' : 'vblue'; }
    // An existing profile turned into a kids profile starts on the blue and pink kids look.
    else if (e.kids && !list[e.i].kids) rec.theme = 'kpink';
    else if (!e.kids && list[e.i].kids) rec.theme = 'vblue';
    if (e.i < 0) { rec.id = 'p' + Date.now().toString(36); list.push(rec); }
    else { Object.keys(rec).forEach(function (k) { list[e.i][k] = rec[k]; }); if (S.profile && S.profile.id === list[e.i].id) S.profile = list[e.i]; }
    save(pkey(), list);
    toast(e.i < 0 ? 'Profile added' : 'Profile saved');
    PF.mode = e.i < 0 ? 'pick' : 'manage'; PF.edit = null; renderProfiles();
  };
  ACT.pfCancel = function () { PF.mode = PF.edit && PF.edit.i >= 0 ? 'manage' : 'pick'; PF.edit = null; renderProfiles(); };
  ACT.pfDelete = function () {
    var p0 = getProfiles()[PF.edit.i]; if (!p0) return;
    keepEdits();
    confirmBox(arOr('Delete ' + p0.name + '\'s profile?', 'حذف ملف ' + p0.name + '؟'),
      arOr('Their My List, lists, Continue Watching and settings will be deleted. This can\'t be undone.', 'ستُحذف قائمته وقوائمه ومتابعة المشاهدة وإعداداته. لا يمكن التراجع عن ذلك.'),
      arOr('Delete Profile', 'حذف الملف'), function () {
        var list = getProfiles(), p = list[PF.edit.i]; if (!p) return;
        ['fav.', 'resume.', 'lastCat.', 'ulists.'].forEach(function (k) { try { localStorage.removeItem('iptv.' + k + acctBase() + '#' + p.id); } catch (x) {} });
        list.splice(PF.edit.i, 1); save(pkey(), list);
        if (!syncSkip()[p.id]) { var gp = load('goneP.' + acctBase(), {}) || {}; gp[p.id] = Date.now(); save('goneP.' + acctBase(), gp); }
        toast(p.name + ' was deleted');
        PF.mode = 'manage'; PF.edit = null; PF.delArm = false; renderProfiles();
      });
  };
  ACT.switchProfile = function () { showProfiles(); };

  /* ---------- profile icon picker ---------- */
  // Sources (all free, no key): TVMaze for TV characters, AniList for anime,
  // TheSportsDB (public test key) for footballers, basketball and volleyball players.
  var SDB = 'https://www.thesportsdb.com/api/v1/json/123/';
  var PK = { tab: 'tv', chip: '', q: '', items: [], gen: 0, done: null, cur: null, io: null };
  var PK_TABS = [['tv', 'TV Shows'], ['anime', 'Anime'], ['football', 'Football'], ['basketball', 'Basketball'], ['volleyball', 'Volleyball'], ['classic', 'Classic'], ['custom', 'Your Picture']];
  var PK_KIDS_TABS = [['kids', 'Cartoons'], ['kidsanime', 'Kids Anime'], ['classic', 'Classic'], ['custom', 'Your Picture']];
  function pkTabs() { return PK.kids ? PK_KIDS_TABS : PK_TABS; }
  var PK_CUT_TABS = { football: 1, basketball: 1, volleyball: 1 };
  // Full current squads with photos from API-Sports (needs the user's own key in Settings; free plan = 100 requests a day,
  // each squad is cached for a week so browsing costs very little).
  var AS_CLUBS = [[541, 'Real Madrid'], [529, 'Barcelona'], [2939, 'Al-Nassr'], [2932, 'Al-Hilal'], [2938, 'Al-Ittihad'], [2929, 'Al-Ahli'],
    [50, 'Manchester City'], [40, 'Liverpool'], [42, 'Arsenal'], [33, 'Manchester United'], [49, 'Chelsea'], [47, 'Tottenham'],
    [157, 'Bayern Munich'], [165, 'Borussia Dortmund'], [85, 'Paris Saint-Germain'], [530, 'Atlético Madrid'], [505, 'Inter'],
    [496, 'Juventus'], [489, 'AC Milan'], [492, 'Napoli'], [9568, 'Inter Miami']];
  function asKey() { return load('apiSportsKey', '') || HOUSE.apiSports || ''; }
  function asSquad(id, sec) {
    var ck = 'as.' + id, c = pkCache(ck, 7);
    var done = function (r) { if (sec && r.t) $('h3', sec).textContent = r.t; return r.p; };
    if (c) return Promise.resolve(done(c));
    return fetchJson('https://v3.football.api-sports.io/players/squads?team=' + id, 15000, { 'x-apisports-key': asKey() }).then(function (d) {
      var errs = d && d.errors && !Array.isArray(d.errors) ? d.errors : null;
      if (errs && Object.keys(errs).length) { PK.asError = errs.requests ? 'You\'ve used today\'s 100 free API-Sports requests. Clubs you\'ve already opened still work; the rest come back tomorrow.' : 'API-Sports didn\'t accept the key. Check it in Settings.'; return []; }
      var r = d && d.response && d.response[0];
      var out = { t: r ? r.team.name : '', p: r ? r.players.filter(function (p) { return p.photo; }).map(function (p) {
        return { n: p.name, img: p.photo, sub: (p.number ? '#' + p.number + ' · ' : '') + (p.position || '') };
      }) : [] };
      if (out.p.length) pkStore(ck, out);
      return done(out);
    }, function () { return []; });
  }
  // Top TV shows, each tagged with a genre for the filter chips.
  var TV_TOP = ('Breaking Bad|Crime;Game of Thrones|Fantasy;The Sopranos|Crime;Stranger Things|Sci-Fi;Friends|Comedy;The Office|Comedy;' +
    'Better Call Saul|Crime;The Wire|Crime;Peaky Blinders|Crime;Succession|Drama;The Last of Us|Drama;House of the Dragon|Fantasy;' +
    'The Boys|Action;Squid Game|Drama;Money Heist|Crime;Wednesday|Comedy;Dark|Sci-Fi;Severance|Sci-Fi;The Bear|Drama;Shōgun|Drama;' +
    'The Crown|Drama;Ozark|Crime;Narcos|Crime;Dexter|Crime;Sherlock|Crime;Prison Break|Action;Lost|Drama;Mad Men|Drama;' +
    'The Walking Dead|Horror;Vikings|Action;The Witcher|Fantasy;The Mandalorian|Sci-Fi;Andor|Sci-Fi;Loki|Sci-Fi;WandaVision|Sci-Fi;' +
    'Westworld|Sci-Fi;Black Mirror|Sci-Fi;Mr. Robot|Drama;True Detective|Crime;Fargo|Crime;Mindhunter|Crime;Chernobyl|Drama;' +
    'Band of Brothers|Action;Boardwalk Empire|Crime;Yellowstone|Drama;Suits|Drama;House|Drama;Grey\'s Anatomy|Drama;' +
    'The Handmaid\'s Tale|Drama;Euphoria|Drama;Downton Abbey|Drama;Bridgerton|Drama;Cobra Kai|Action;The Umbrella Academy|Action;' +
    'Lupin|Crime;Reacher|Action;24|Action;Fallout|Sci-Fi;The Expanse|Sci-Fi;Doctor Who|Sci-Fi;Star Trek: The Next Generation|Sci-Fi;' +
    'The X-Files|Sci-Fi;Twin Peaks|Drama;Supernatural|Horror;The Haunting of Hill House|Horror;American Horror Story|Horror;' +
    'Lucifer|Fantasy;The Rings of Power|Fantasy;Shadow and Bone|Fantasy;Arcane|Animation;The Simpsons|Animation;Family Guy|Animation;' +
    'South Park|Animation;Rick and Morty|Animation;BoJack Horseman|Animation;Avatar: The Last Airbender|Animation;SpongeBob SquarePants|Animation;' +
    'Seinfeld|Comedy;How I Met Your Mother|Comedy;The Big Bang Theory|Comedy;Brooklyn Nine-Nine|Comedy;Parks and Recreation|Comedy;' +
    'Modern Family|Comedy;Ted Lasso|Comedy;Arrested Development|Comedy;Fleabag|Comedy;Community|Comedy;Two and a Half Men|Comedy;' +
    'Malcolm in the Middle|Comedy;Abbott Elementary|Comedy;Schitt\'s Creek|Comedy;It\'s Always Sunny in Philadelphia|Comedy;' +
    'The Fresh Prince of Bel-Air|Comedy;Scrubs|Comedy;Criminal Minds|Crime;NCIS|Crime;The Blacklist|Crime;Luther|Crime;Line of Duty|Crime;' +
    'Diriliş: Ertuğrul|Arabic & Turkish;Kuruluş: Osman|Arabic & Turkish;Magnificent Century|Arabic & Turkish;' +
    'Jack Ryan|Action;Daredevil|Action;Invincible|Animation;Gravity Falls|Animation;Attack on Titan|Animation;One Piece|Action')
    .split(';').map(function (s) { var p = s.split('|'); return { t: p[0], g: p[1] }; });
  var TV_GENRES = ['All', 'Drama', 'Comedy', 'Crime', 'Action', 'Sci-Fi', 'Fantasy', 'Horror', 'Animation', 'Arabic & Turkish'];
  var ANIME_GENRES = ['All', 'Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Mystery', 'Psychological'];
  var LEAGUES = [['Stars', ''], ['Premier League', 'English Premier League'], ['La Liga', 'Spanish La Liga'], ['Serie A', 'Italian Serie A'],
    ['Bundesliga', 'German Bundesliga'], ['Ligue 1', 'French Ligue 1'], ['Saudi Pro League', 'Saudi-Arabian Pro League'], ['MLS', 'American Major League Soccer']];
  var FOOTBALL_STARS = ('Lionel Messi;Cristiano Ronaldo;Kylian Mbappé;Erling Haaland;Vinícius Júnior;Jude Bellingham;Mohamed Salah;Lamine Yamal;' +
    'Kevin De Bruyne;Harry Kane;Neymar;Karim Benzema;Robert Lewandowski;Pedri;Bukayo Saka;Phil Foden;Rodri;Virgil van Dijk;Son Heung-min;' +
    'Luka Modrić;Antoine Griezmann;Lautaro Martínez;Victor Osimhen;Rafael Leão;Florian Wirtz;Jamal Musiala;Declan Rice;Martin Ødegaard;' +
    'Bruno Fernandes;Federico Valverde;Raphinha;Ousmane Dembélé;Achraf Hakimi;Thibaut Courtois;Alisson Becker;Sadio Mané;Riyad Mahrez;' +
    'Salem Al-Dawsari;Firas Al-Buraikan;Aleksandar Mitrović;N\'Golo Kanté;Yassine Bounou;Rúben Neves;Kalidou Koulibaly;Sergej Milinković-Savić;' +
    'Ivan Toney;João Félix;Marcus Rashford;Cole Palmer;Alexander Isak;Khvicha Kvaratskhelia;Ronaldinho;Kaká;David Beckham;Thierry Henry;' +
    'Zlatan Ibrahimović;Wayne Rooney;Sergio Ramos;Andrés Iniesta;Gianluigi Buffon;Zinedine Zidane;Andrea Pirlo').split(';');
  var BASKETBALL_STARS = ('LeBron James;Stephen Curry;Kevin Durant;Giannis Antetokounmpo;Nikola Jokić;Luka Dončić;Joel Embiid;Jayson Tatum;' +
    'Shai Gilgeous-Alexander;Anthony Edwards;Victor Wembanyama;Ja Morant;Devin Booker;Jimmy Butler;Kawhi Leonard;Damian Lillard;Anthony Davis;' +
    'Kyrie Irving;James Harden;Trae Young;Donovan Mitchell;Jalen Brunson;Tyrese Haliburton;Paolo Banchero;Zion Williamson;Chris Paul;' +
    'Klay Thompson;Draymond Green;Russell Westbrook;Paul George;Jaylen Brown;Bam Adebayo;Michael Jordan;Kobe Bryant;Shaquille O\'Neal;' +
    'Tim Duncan;Dirk Nowitzki;Magic Johnson;Kareem Abdul-Jabbar;Dwyane Wade;Allen Iverson').split(';');
  var VOLLEY_MEN = ('Earvin Ngapeth;Wilfredo León;Yuki Ishikawa;Ran Takahashi;Yuji Nishida;Simone Giannelli;Alessandro Michieletto;Bartosz Kurek;' +
    'Kamil Semeniuk;Aleksander Śliwka;Ivan Zaytsev;Matt Anderson;Micah Christenson;Aaron Russell;Taylor Sander;Ricardo Lucarelli;' +
    'Bruno Rezende;Darlan Souza;Nimir Abdel-Aziz;Tsvetan Sokolov;Osmany Juantorena;Maxim Mikhaylov;Facundo Conte;Yoandy Leal').split(';');
  var VOLLEY_WOMEN = ('Paola Egonu;Zhu Ting;Gabriela Guimarães;Tijana Bošković;Kim Yeon-koung;Isabelle Haak;Jordan Larson;Annie Drews;' +
    'Kathryn Plummer;Miriam Sylla;Alessia Orro;Melissa Vargas;Ebrar Karakurt;Sheilla Castro;Natália Pereira;Haleigh Washington;' +
    'Andrea Drews;Jordyn Poulter;Li Yingying;Yuan Xinyue').split(';');

  // Small request queues so the free services aren't flooded.
  function makeQueue(gap, conc) {
    var q = [], active = 0, last = 0, timer = 0;
    function pump() {
      if (active >= conc || !q.length || timer) return;
      var wait = last + gap - Date.now();
      if (wait > 0) { timer = setTimeout(function () { timer = 0; pump(); }, wait); return; }
      var job = q.shift();
      if (job.gen !== PK.gen) { job.bad(new Error('stale')); pump(); return; }
      active++; last = Date.now();
      job.fn().then(job.ok, job.bad).then(function () { active--; pump(); });
      pump();
    }
    return function (fn) { return new Promise(function (ok, bad) { q.push({ fn: fn, ok: ok, bad: bad, gen: PK.gen }); pump(); }); };
  }
  var qSports = makeQueue(2100, 1);   // TheSportsDB free key: about 30 requests a minute
  var qMaze = makeQueue(550, 2);      // TVMaze: 20 requests per 10 seconds
  function pkCache(key, days) { var c = load('pk.' + key, null); return c && Date.now() - c.at < days * 864e5 ? c.d : null; }
  function pkStore(key, d) { save('pk.' + key, { at: Date.now(), d: d }); }

  function sdbPlayer(name, sport) {
    var ck = 'sp.' + name, c = pkCache(ck, 30);
    if (c) return Promise.resolve(c.n ? c : null);
    return qSports(function () { return fetchJson(SDB + 'searchplayers.php?p=' + enc(name), 15000); }).then(function (d) {
      var p = (d && d.player || []).filter(function (x) { return !sport || x.strSport === sport; })[0];
      var img = p && (p.strCutout || p.strThumb);
      var r = img ? { n: p.strPlayer, img: sdbPic(img), hi: img, sub: p.strTeam || '', cut: !!p.strCutout } : {};
      pkStore(ck, r); return r.n ? r : null;
    }, function () { return null; });
  }
  function sdbTeams(league) {
    var ck = 'tm.' + league, c = pkCache(ck, 14);
    if (c) return Promise.resolve(c);
    return qSports(function () { return fetchJson(SDB + 'search_all_teams.php?l=' + enc(league), 15000); }).then(function (d) {
      var r = (d && d.teams || []).map(function (t) { return { id: t.idTeam, name: t.strTeam }; });
      pkStore(ck, r); return r;
    }, function () { return []; });
  }
  function sdbRoster(team) {
    var ck = 'ro.' + team.id, c = pkCache(ck, 14);
    if (c) return Promise.resolve(c);
    return qSports(function () { return fetchJson(SDB + 'lookup_all_players.php?id=' + enc(team.id), 15000); }).then(function (d) {
      var r = (d && d.player || []).filter(function (p) { return p.strCutout || p.strThumb; }).map(function (p) {
        var im = p.strCutout || p.strThumb;
        return { n: p.strPlayer, img: sdbPic(im), hi: im, sub: p.strPosition || team.name, cut: !!p.strCutout };
      });
      pkStore(ck, r); return r;
    }, function () { return []; });
  }
  function sdbSearch(q, sport) {
    return qSports(function () { return fetchJson(SDB + 'searchplayers.php?p=' + enc(q), 15000); }).then(function (d) {
      return (d && d.player || []).filter(function (p) { return p.strSport === sport && (p.strCutout || p.strThumb); }).map(function (p) {
        var im = p.strCutout || p.strThumb;
        return { n: p.strPlayer, img: sdbPic(im), hi: im, sub: p.strTeam || '', cut: !!p.strCutout };
      });
    }, function () { return []; });
  }
  // Small picture for the grid, full-size picture ("hi") for the chosen profile icon.
  function mazeCast(url, label, charOnly) {
    var seen = {};
    return qMaze(function () { return fetchJson(url, 15000); }).then(function (d) {
      var cast = Array.isArray(d) ? d : (d && d._embedded && d._embedded.cast) || [];
      return cast.map(function (x) {
        var ch = x.character || {}, pe = x.person || {};
        // Only the character's own picture (the character in the show), never a photo of the actor or voice actor.
        // Shows that only have actor photos (e.g. The Walking Dead on TVMaze) get no row instead of actor headshots.
        var im = ch.image || null;
        return im && im.medium ? { n: ch.name || pe.name, img: im.medium, hi: im.original || im.medium, sub: label } : null;
      }).filter(Boolean).filter(function (x) {
        // The same character voiced by several actors (Ryder, Peppa…) is listed once.
        var k = String(x.n).toLowerCase().replace(/[^a-z0-9]/g, '') + '|';
        if (seen[k] || seen[x.img]) return false;
        seen[k] = seen[x.img] = 1; return true;
      }).slice(0, 18);
    }, function () { return []; });
  }
  function tvShowChars(title, charOnly) {
    // tv4: character pictures only (tv3 lists could hold actor photos).
    var ck = 'tv4.' + title + (charOnly ? ':c' : ''), c = pkCache(ck, 30);
    if (c) return Promise.resolve(c);
    var store = function (r) { if (r.length) pkStore(ck, r); return r; };
    if (!charOnly) return mazeCast('https://api.tvmaze.com/singlesearch/shows?q=' + enc(title) + '&embed=cast', title).then(store);
    // Kids: always the cartoon, never a live-action remake with real actors (e.g. Avatar: The Last Airbender).
    return qMaze(function () { return fetchJson('https://api.tvmaze.com/search/shows?q=' + enc(title), 15000); }).then(function (res) {
      var hit = arr(res).map(function (x) { return x.show; }).filter(function (s) { return s && s.type === 'Animation'; })[0];
      return hit ? mazeCast('https://api.tvmaze.com/shows/' + hit.id + '/cast', title, true).then(store) : [];
    }, function () { return []; });
  }
  // TheSportsDB pictures come in sizes: a small one for the grid, the full one for the profile.
  function sdbPic(url) { return url && /thesportsdb\.com\/images\//.test(url) && !/\/(tiny|small|medium)$/.test(url) ? url + '/small' : url; }
  // Cut-out photos (no background) let the profile colour show behind them.
  function isCutout(url) { return /\/cutout\//.test(url || ''); }
  // Kids profiles get their own icons: cartoon characters and kids' anime.
  var KIDS_SHOWS = ['SpongeBob SquarePants', 'Peppa Pig', 'PAW Patrol', 'Bluey', 'Tom and Jerry', 'Looney Tunes', 'Mickey Mouse Clubhouse', 'Dora the Explorer',
    'Ben 10', 'Teen Titans Go!', 'The Amazing World of Gumball', 'Phineas and Ferb', 'Scooby-Doo, Where Are You!', 'Masha and the Bear', 'Miraculous: Tales of Ladybug & Cat Noir',
    'PJ Masks', 'Gravity Falls', 'Avatar: The Last Airbender', 'The Powerpuff Girls', 'Spidey and His Amazing Friends', 'Sofia the First', 'Octonauts', 'Shaun the Sheep',
    'Hey Duggee', 'Thomas & Friends', 'LEGO Ninjago: Masters of Spinjitzu', 'We Bare Bears', 'The Loud House', 'Adventure Time', 'Curious George', 'Bob the Builder', 'Kung Fu Panda: Legends of Awesomeness'];
  var KIDS_ANIME = ['Pokémon', 'Doraemon', 'Detective Conan', 'Captain Tsubasa', 'Digimon Adventure', 'Beyblade', 'Yu-Gi-Oh!', 'Dragon Ball', 'Hamtaro',
    'Sailor Moon', 'Chibi Maruko-chan', 'My Neighbor Totoro', 'Spirited Away', 'Kiki\'s Delivery Service', 'Ponyo', 'Inazuma Eleven', 'Bakugan Battle Brawlers', 'Grendizer'];
  function alShow(title) {
    var ck = 'al.' + title, c = pkCache(ck, 30);
    if (c) return Promise.resolve(c);
    return anilist('query($s:String){Media(search:$s,type:ANIME){title{romaji english} characters(sort:FAVOURITES_DESC,perPage:14){nodes{name{full} image{large}}}}}', { s: title }).then(function (d) {
      var m = d.Media, r = m ? ((m.characters && m.characters.nodes) || []).map(function (c) { return alChar(c, title); }).filter(Boolean) : [];
      if (r.length) pkStore(ck, r); return r;
    }, function () { return []; });
  }
  function anilist(query, vars) {
    // Public service: no key needed. Your own access token (Developer Options) is added when you've set one.
    var h = { 'Content-Type': 'application/json', Accept: 'application/json' }, tok = load('anilistToken', '');
    if (tok) h.Authorization = 'Bearer ' + tok;
    return fetchJson('https://graphql.anilist.co', 20000, h,
      JSON.stringify({ query: query, variables: vars || {} })).then(function (d) { return (d && d.data) || {}; });
  }
  function alChar(c, sub) {
    var img = c && c.image && c.image.large;
    return img && !/\/default\.(jpg|png)$/.test(img) ? { n: c.name.full, img: img, sub: sub || '' } : null;
  }
  function alTitle(m) { return (m.title && (m.title.english || m.title.romaji)) || ''; }

  function openPicker(name, cur, done) {
    PK.done = done; PK.q = ''; PK.cur = cur;
    if (!pkTabs().some(function (t) { return t[0] === PK.tab; })) PK.tab = pkTabs()[0][0];
    var el = $('#picker');
    el.innerHTML = '<div class="pk-head"><button class="f pk-back" data-act="pkClose" aria-label="Back">' + ICON.back + '</button>' +
      '<div class="pk-ttl"><h1>Choose a profile icon</h1><div class="pk-for">' + (CFG.lang === 'ar' ? 'لـ ' : 'for ') + '<bdi>' + esc(name) + '</bdi></div></div><div class="pk-cur">' + avatarHTML(cur) + '</div></div>' +
      '<div class="pk-tabs" id="pkTabs">' + pkTabs().map(function (t) { return '<button class="f pk-tab" data-act="pkTab" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="pk-tools"><label class="pk-searchbox">' + ICON.search + '<input class="f pk-search" id="pkQ" placeholder="Search characters, players or shows" spellcheck="false" autocomplete="off"></label>' +
      '<div class="chips" id="pkChips"></div></div><div class="pk-opts" id="pkOpts"></div><div id="pkBody"></div>';
    el.hidden = false; el.scrollTop = 0;
    var timer = 0;
    $('#pkQ').oninput = function () { var v = this.value; clearTimeout(timer); timer = setTimeout(function () { PK.q = v; pkRender(); }, 500); };
    pkRender();
    var t = $('.pk-tab.on'); if (t) t.focus();
  }
  function closePicker(choice) {
    var el = $('#picker'); if (el.hidden) return;
    PK.phone = false;
    ghostOut(el);
    el.hidden = true; el.innerHTML = ''; PK.gen++;
    if (PK.io) PK.io.disconnect();
    var d = PK.done; PK.done = null;
    if (d) d(choice);
  }
  ACT.pkClose = function () { closePicker(null); };
  ACT.pkTab = function (el) { PK.tab = el.getAttribute('data-t'); PK.chip = ''; PK.q = ''; $('#pkQ').value = ''; pkRender(); var t = $('.pk-tab.on'); if (t) t.focus(); };
  ACT.pkChip = function (el) { PK.chip = el.getAttribute('data-c'); pkRender(); var c = $('#pkChips .chip.on'); if (c) c.focus(); };
  // The full-size picture is saved (sharp on a big TV); cut-outs keep the profile colour behind them.
  ACT.pkChoose = function (el) {
    var it = PK.items[+el.getAttribute('data-i')]; if (!it) return;
    var img = it.hi || it.img || '', cut = !!it.cut || isCutout(it.img);
    // A picture with no background (a cut-out): choose the colour behind it first.
    if (cut && img) { pkColourStep(img, it.n, it.color || (PK.cur && PK.cur.color) || COLORS[0]); return; }
    closePicker({ img: img, color: it.color, cut: cut });
  };
  function pkColourStep(img, name, color) {
    var el = $('#cfm'); if (!el) { el = document.createElement('div'); el.id = 'cfm'; document.body.appendChild(el); }
    var prev = document.activeElement, cur = color;
    var draw = function () {
      el.innerHTML = '<div class="cfm-box pk-col"><h2>' + esc(arOr('Pick a background colour', 'اختر لون الخلفية')) + '</h2><p>' + esc(name || '') + '</p>' +
        '<div class="pk-col-row"><div class="pav" style="background:' + esc(cur) + '"><img class="pav-img cut" src="' + esc(img) + '" alt=""></div>' +
        '<div class="swatches">' + COLORS.concat(['#ffffff', '#141414']).map(function (c) { return '<button class="f sw' + (c === cur ? ' on' : '') + '" data-col="' + c + '" style="background:' + c + '"></button>'; }).join('') + '</div></div>' +
        '<div class="cfm-btns"><button class="f btn red" data-col="ok">' + esc(arOr('Use This Colour', 'استخدم هذا اللون')) + '</button><button class="f btn" data-col="no">' + esc(arOr('Back', 'رجوع')) + '</button></div></div>';
    };
    draw(); el.hidden = false; CFM.open = true; CFM.prev = prev;
    CFM.close = function () { el.hidden = true; el.innerHTML = ''; CFM.open = false; if (prev && document.body.contains(prev)) prev.focus(); };
    el.onclick = function (e) {
      var b = e.target.closest && e.target.closest('[data-col]'); if (!b) return;
      var v = b.getAttribute('data-col');
      if (v === 'no') { CFM.close(); return; }
      if (v === 'ok') { CFM.close(); closePicker({ img: img, color: cur, cut: true }); return; }
      cur = v; draw(); var again = $('[data-col="' + v + '"]', el); if (again) again.focus();
    };
    var on = $('.sw.on', el) || $('[data-col]', el); if (on) on.focus();
  }
  ACT.pkCutOnly = function (el) { PK.cutOnly = !PK.cutOnly; pkRender(); var b = $('[data-act="pkCutOnly"]'); if (b) b.focus(); };

  function pkTile(it) {
    if (PK.cutOnly && PK_CUT_TABS[PK.tab] && !(it.cut || isCutout(it.img))) return '';
    var i = PK.items.push(it) - 1;
    var pic = it.img ? '<img loading="lazy" src="' + esc(it.img) + '" alt="">' : FACE;
    return '<button class="f pk-ic" data-act="pkChoose" data-i="' + i + '" title="' + esc(it.n) + '">' +
      '<span class="pk-img' + (it.cut ? ' cut' : '') + '" style="background:' + esc(it.color || (PK.cur && PK.cur.color) || COLORS[0]) + '">' + pic + '</span>' +
      '<span class="pk-name">' + esc(it.n) + '</span>' + (it.sub ? '<span class="pk-sub">' + esc(it.sub) + '</span>' : '') + '</button>';
  }
  function pkSkel(n) { var h = ''; for (var i = 0; i < n; i++) h += '<span class="pk-ic sk"><span class="pk-img"></span></span>'; return h; }
  // A row that loads its icons only when scrolled into view.
  function pkLazyRow(body, title, loader) {
    body.insertAdjacentHTML('beforeend', '<section class="pk-row"><h3>' + esc(title) + '</h3><div class="hscroll pk-scroll">' + pkSkel(7) + '</div></section>');
    var sec = body.lastElementChild; sec._load = loader;
    PK.io.observe(sec);
  }
  // A grid that fills in one icon at a time (used for famous-player lists).
  function pkProgressive(body, title, names, sport, note) {
    var gen = PK.gen;
    body.insertAdjacentHTML('beforeend', '<section class="pk-row"><h3>' + esc(title) + '</h3>' + (note ? '<p class="pk-note">' + esc(note) + '</p>' : '') + '<div class="pk-grid">' + pkSkel(8) + '</div></section>');
    var grid = $('.pk-grid', body.lastElementChild), first = true, left = names.length;
    names.forEach(function (n) {
      sdbPlayer(n, sport).then(function (r) {
        if (gen !== PK.gen) return;
        if (first && r) { grid.innerHTML = ''; first = false; }
        if (r) grid.insertAdjacentHTML('beforeend', pkTile(r));
        if (--left === 0 && first) grid.innerHTML = '<p class="pk-note">Couldn\'t load players right now. Check your internet and try again.</p>';
      });
    });
  }
  function pkGridOf(body, title, items) {
    if (!items.length) return;
    body.insertAdjacentHTML('beforeend', '<section class="pk-row"><h3>' + esc(title) + '</h3><div class="pk-grid">' + items.map(pkTile).join('') + '</div></section>');
  }
  function pkRowOf(body, title, items) {
    if (!items.length) return;
    body.insertAdjacentHTML('beforeend', '<section class="pk-row"><h3>' + esc(title) + '</h3><div class="hscroll pk-scroll">' + items.map(pkTile).join('') + '</div></section>');
  }

  function pkRender() {
    PK.gen++; PK.items = []; PK.phone = false;   // any redraw (another tab, a photo arriving) leaves "from my phone" mode
    var gen = PK.gen, body = $('#pkBody'), q = PK.q.trim();
    if (PK.io) PK.io.disconnect();
    PK.io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        PK.io.unobserve(e.target);
        var sec = e.target;
        sec._load(sec).then(function (items) {
          if (gen !== PK.gen) return;
          if (!items || !items.length) { if (sec.parentNode) sec.parentNode.removeChild(sec); return; }
          $('.pk-scroll', sec).innerHTML = items.map(pkTile).join('');
        });
      });
    }, { root: $('#picker'), rootMargin: '500px' });
    $$('.pk-tab').forEach(function (t) { t.classList.toggle('on', t.getAttribute('data-t') === PK.tab); });
    var chips = PK.tab === 'tv' ? TV_GENRES : PK.tab === 'anime' ? ANIME_GENRES : PK.tab === 'football' ? ['Top Clubs'].concat(LEAGUES.map(function (l) { return l[0]; }))
      : PK.tab === 'basketball' ? ['Stars', 'NBA'] : PK.tab === 'volleyball' ? ['Men', 'Women'] : [];
    if (!PK.chip || chips.indexOf(PK.chip) < 0) PK.chip = chips[0] || '';
    $('#pkChips').innerHTML = q ? '' : chips.map(function (c) { return '<button class="f chip' + (c === PK.chip ? ' on' : '') + '" data-act="pkChip" data-c="' + esc(c) + '">' + esc(c) + '</button>'; }).join('');
    $('.pk-searchbox').hidden = PK.tab === 'classic' || PK.tab === 'custom';
    // Sports players come as cut-out photos (no background), so the profile colour shows behind them.
    $('#pkOpts').innerHTML = PK_CUT_TABS[PK.tab] ? '<div class="f grow tog pk-cuttog" tabindex="0" data-act="pkCutOnly"><span class="k" style="color:inherit"><b>No background only</b><small>Show only cut-out photos, so your profile colour shows behind them</small></span><span class="switch' + (PK.cutOnly ? ' on' : '') + '"></span></div>' : '';
    body.innerHTML = '';
    if (PK.tab === 'custom') { pkCustom(body); return; }
    if (PK.tab === 'kids' || PK.tab === 'kidsanime') {
      var src = PK.tab === 'kids' ? KIDS_SHOWS : KIDS_ANIME, lq = q.toLowerCase();
      var shows = src.filter(function (t) { return !lq || t.toLowerCase().indexOf(lq) >= 0; });
      if (!shows.length) body.innerHTML = '<p class="pk-note" style="margin-left:3.5rem">No cartoon matches &ldquo;' + esc(q) + '&rdquo;.</p>';
      shows.forEach(function (t) { pkLazyRow(body, t, function () { return PK.tab === 'kids' ? tvShowChars(t, true) : alShow(t); }); });
      return;
    }
    if (q.length >= 2 && PK.tab !== 'classic') { pkSearch(body, q, gen); return; }

    if (PK.tab === 'football' && PK.chip === 'Top Clubs') {
      if (!asKey()) {
        body.innerHTML = '<p class="pk-note" style="margin-left:3.5rem">Full squads of the biggest clubs (Real Madrid, Al-Nassr, Al-Hilal, Man City and more) need a free API-Sports key. ' +
          'Paste yours in <b>Settings → Player Photos</b>. Until then, try the <b>Stars</b> and league chips.</p>';
        return;
      }
      PK.asError = '';
      AS_CLUBS.forEach(function (c) { pkLazyRow(body, c[1], function (sec) { return asSquad(c[0], sec).then(function (p) { if (PK.asError && !$('#asErr')) body.insertAdjacentHTML('afterbegin', '<p class="pk-note" id="asErr" style="margin-left:3.5rem">' + esc(PK.asError) + '</p>'); return p; }); }); });
      return;
    }
    if (PK.tab === 'classic') {
      pkGridOf(body, 'Classic', COLORS.map(function (c, i) { return { n: ['Red', 'Blue', 'Yellow', 'Green', 'Purple', 'Orange', 'Pink', 'Teal'][i], img: '', color: c }; }));
    } else if (PK.tab === 'tv') {
      TV_TOP.filter(function (s) { return PK.chip === 'All' || s.g === PK.chip; }).forEach(function (s) {
        pkLazyRow(body, s.t, function () { return tvShowChars(s.t); });
      });
    } else if (PK.tab === 'anime') {
      var genre = PK.chip === 'All' ? null : PK.chip;
      if (!genre) {
        body.insertAdjacentHTML('beforeend', '<section class="pk-row"><h3>Most Popular Characters</h3><div class="hscroll pk-scroll">' + pkSkel(7) + '</div></section>');
        var top = body.lastElementChild;
        anilist('query{Page(perPage:50){characters(sort:FAVOURITES_DESC){name{full} image{large} media(perPage:1){nodes{title{romaji english}}}}}}').then(function (d) {
          if (gen !== PK.gen) return;
          var items = ((d.Page && d.Page.characters) || []).map(function (c) { return alChar(c, c.media && c.media.nodes[0] ? alTitle(c.media.nodes[0]) : ''); }).filter(Boolean);
          $('.pk-scroll', top).innerHTML = items.length ? items.map(pkTile).join('') : '<p class="pk-note">Couldn\'t load anime characters right now. Try again in a moment.</p>';
        }, function () { if (gen === PK.gen) $('.pk-scroll', top).innerHTML = '<p class="pk-note">Couldn\'t reach the anime library. Check your internet and try again.</p>'; });
      }
      // 100 most popular anime, loaded 25 at a time as you scroll.
      var page = 0;
      var more = function () {
        page++;
        body.insertAdjacentHTML('beforeend', '<div class="pk-more"><div class="spinner"></div></div>');
        var sent = body.lastElementChild;
        sent._load = function () {
          return anilist('query($p:Int,$g:String){Page(page:$p,perPage:25){media(type:ANIME,sort:POPULARITY_DESC,genre:$g){title{romaji english} characters(sort:FAVOURITES_DESC,perPage:14){nodes{name{full} image{large}}}}}}', { p: page, g: genre })
            .then(function (d) {
              if (gen !== PK.gen) return [];
              if (sent.parentNode) sent.parentNode.removeChild(sent);
              ((d.Page && d.Page.media) || []).forEach(function (m) {
                var t = alTitle(m);
                pkRowOf(body, t, (m.characters.nodes || []).map(function (c) { return alChar(c, t); }).filter(Boolean));
              });
              if (page < 4) more();
              return [];
            }, function () { return []; });
        };
        PK.io.observe(sent);
      };
      more();
    } else if (PK.tab === 'football') {
      if (PK.chip === 'Stars') pkProgressive(body, 'Football Stars', FOOTBALL_STARS, 'Soccer', 'Loading the first time can take a minute. After that they open instantly.');
      else {
        var lg = LEAGUES.filter(function (l) { return l[0] === PK.chip; })[0][1];
        body.insertAdjacentHTML('beforeend', '<div class="pk-more"><div class="spinner"></div></div>');
        sdbTeams(lg).then(function (teams) {
          if (gen !== PK.gen) return;
          body.innerHTML = teams.length ? '' : '<p class="pk-note">Couldn\'t load this league right now. Try again in a minute.</p>';
          teams.forEach(function (t) { pkLazyRow(body, t.name, function () { return sdbRoster(t); }); });
        });
      }
    } else if (PK.tab === 'basketball') {
      if (PK.chip === 'Stars') pkProgressive(body, 'Basketball Stars', BASKETBALL_STARS, 'Basketball', 'Loading the first time can take a minute. After that they open instantly.');
      else sdbTeams('NBA').then(function (teams) {
        if (gen !== PK.gen) return;
        teams.forEach(function (t) { pkLazyRow(body, t.name, function () { return sdbRoster(t); }); });
      });
    } else if (PK.tab === 'volleyball') {
      pkProgressive(body, PK.chip === 'Women' ? 'Women\'s Volleyball' : 'Men\'s Volleyball', PK.chip === 'Women' ? VOLLEY_WOMEN : VOLLEY_MEN, 'Volleyball', 'Loading the first time can take a minute. After that they open instantly.');
    }
  }
  /* "Your Picture": upload a file (or paste a link), then adjust it. Saved as a 320 × 320 JPEG on this device. */
  var CU = { img: null, zoom: 1, x: 0, y: 0, rot: 0, fit: 'fill', bg: '#141414', w: 0, h: 0, size: 0, name: '' };
  var CU_OUT = 512;   // saved size of your own pictures (was 320; bigger keeps them sharp on big TVs)
  function pkCustom(body) {
    body.innerHTML = '<div class="cu">' +
      '<div class="cu-left"><div class="cu-frame"><canvas id="cuCanvas" width="' + CU_OUT + '" height="' + CU_OUT + '"></canvas>' +
      '<div class="cu-empty" id="cuEmpty">' + ICON.plus + '<span>Your picture</span></div></div>' +
      '<div class="cu-hint" id="cuHint">Drag the picture to move it · scroll to zoom</div></div>' +
      '<div class="cu-right"><h3>Use your own picture</h3>' +
      '<div class="cu-spec"><div><b>Formats</b> JPG, PNG, WebP, GIF, BMP</div><div><b>Best size</b> square, at least 320 × 320 px</div>' +
      '<div><b>Largest file</b> 10 MB</div><div><b>Saved as</b> 512 × 512 px, high quality, on this device only</div></div>' +
      '<div class="btns">' + (HAS_LINK ? '<button class="f btn white" data-act="cuPhone">' + ICON.phone + 'Choose from my phone</button>' : '') +
      '<button class="f btn' + (HAS_LINK ? '' : ' white') + '" data-act="cuPick">' + ICON.plus + 'Choose a picture</button></div>' +
      '<div id="cuPhoneBox" hidden></div>' +
      '<input type="file" id="cuFile" accept="image/*" hidden>' +
      '<div class="cu-url"><input class="f pk-search" id="cuUrl" placeholder="…or paste a picture link (https://…)" spellcheck="false" autocomplete="off"><button class="f btn" data-act="cuUrlGo">Load</button></div>' +
      '<div class="pf-err" id="cuErr"></div>' +
      '<div id="cuCtl" hidden>' +
      '<div class="cu-info" id="cuInfo"></div>' +
      '<div class="cu-lbl">Zoom <span id="cuZv">100%</span></div><input class="f cu-range" id="cuZoom" type="range" min="50" max="400" step="5" value="100">' +
      '<div class="cu-lbl">Position</div><div class="cu-pad">' +
      '<button class="f cbtn" data-act="cuNudge" data-d="0,-1" title="Move up">' + ICON.up + '</button><button class="f cbtn" data-act="cuNudge" data-d="-1,0" title="Move left">' + ICON.left + '</button>' +
      '<button class="f cbtn" data-act="cuNudge" data-d="1,0" title="Move right">' + ICON.right + '</button><button class="f cbtn" data-act="cuNudge" data-d="0,1" title="Move down">' + ICON.down + '</button>' +
      '<button class="f btn" data-act="cuRotate">Rotate</button><button class="f btn" data-act="cuFit" id="cuFitBtn">Show whole picture</button><button class="f btn" data-act="cuReset">Reset</button>' +
      (IS_TV ? '' : '<button class="f btn" data-act="cuRmBg" id="cuRmBg">Remove Background</button>') + '</div>' +
      (IS_TV && HAS_LINK ? '<div class="cu-hint">To remove the background, choose the photo from your phone: it has a Remove Background button.</div>' : '') +
      '<div class="cu-lbl">Background (shows behind transparent or small pictures)</div><div class="swatches">' +
      ['#141414', '#ffffff'].concat(COLORS).map(function (c) { return '<button class="f sw' + (c === CU.bg ? ' on' : '') + '" data-act="cuBg" data-c="' + c + '" style="background:' + c + '"></button>'; }).join('') + '</div>' +
      '<div class="btns" style="margin-top:1.2rem"><button class="f btn red" data-act="cuUse">Use This Picture</button></div></div>' +
      '</div></div>';
    var file = $('#cuFile');
    file.onchange = function () { if (file.files && file.files[0]) cuFromFile(file.files[0]); };
    $('#cuZoom').oninput = function () { CU.zoom = this.value / 100; cuDraw(); };
    var cv = $('#cuCanvas'), drag = null;
    cv.addEventListener('pointerdown', function (e) { if (!CU.img) return; drag = { x: e.clientX, y: e.clientY, ox: CU.x, oy: CU.y }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var k = CU_OUT / cv.getBoundingClientRect().width;
      CU.x = drag.ox + (e.clientX - drag.x) * k; CU.y = drag.oy + (e.clientY - drag.y) * k; cuDraw();
    });
    cv.addEventListener('pointerup', function () { drag = null; });
    cv.addEventListener('wheel', function (e) { if (!CU.img) return; e.preventDefault(); cuSetZoom(CU.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
    if (CU.img) cuReady(); else cuDraw();
  }
  function cuErr(m) { var e = $('#cuErr'); if (e) e.textContent = m || ''; }
  function cuFromFile(f) {
    cuErr('');
    if (!/^image\//.test(f.type)) { cuErr('That file isn\'t a picture. Choose a JPG, PNG, WebP, GIF or BMP.'); return; }
    if (f.size > 10 * 1024 * 1024) { cuErr('That picture is ' + (f.size / 1048576).toFixed(1) + ' MB. Choose one under 10 MB.'); return; }
    var r = new FileReader();
    r.onload = function () { cuLoad(r.result, f.name, f.size); };
    r.onerror = function () { cuErr('Couldn\'t read that file. Try another picture.'); };
    r.readAsDataURL(f);
  }
  function cuLoad(src, name, size) {
    var im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = function () {
      CU.img = im; CU.w = im.naturalWidth; CU.h = im.naturalHeight; CU.name = name || ''; CU.size = size || 0;
      CU.zoom = 1; CU.x = 0; CU.y = 0; CU.rot = 0; CU.fit = 'fill';
      cuReady();
    };
    im.onerror = function () { cuErr('Couldn\'t open that picture. If it\'s a link, make sure it goes straight to an image file.'); };
    im.src = src;
  }
  function cuReady() {
    $('#cuCtl').hidden = false; $('#cuEmpty').hidden = true;
    var small = Math.min(CU.w, CU.h) < CU_OUT;
    $('#cuInfo').innerHTML = (CU.name ? '<b>' + esc(CU.name) + '</b> · ' : '') + CU.w + ' × ' + CU.h + ' px' + (CU.size ? ' · ' + (CU.size / 1024 < 1024 ? Math.round(CU.size / 1024) + ' KB' : (CU.size / 1048576).toFixed(1) + ' MB') : '') +
      (small ? '<br><span style="color:var(--amber)">This picture is smaller than 320 px, so it may look a little blurry.</span>' : '');
    $('#cuZoom').value = Math.round(CU.zoom * 100);
    $('#cuFitBtn').textContent = CU.fit === 'fill' ? 'Show whole picture' : 'Fill the square';
    cuDraw();
  }
  function cuSetZoom(z) { CU.zoom = Math.max(0.5, Math.min(4, z)); var r = $('#cuZoom'); if (r) r.value = Math.round(CU.zoom * 100); cuDraw(); }
  function cuDraw() {
    var cv = $('#cuCanvas'); if (!cv) return;
    var g = cv.getContext('2d');
    g.fillStyle = CU.bg; g.fillRect(0, 0, CU_OUT, CU_OUT);
    var zv = $('#cuZv'); if (zv) zv.textContent = Math.round(CU.zoom * 100) + '%';
    if (!CU.img) return;
    var turned = CU.rot % 180 !== 0, w = turned ? CU.h : CU.w, h = turned ? CU.w : CU.h;
    var base = CU.fit === 'fill' ? Math.max(CU_OUT / w, CU_OUT / h) : Math.min(CU_OUT / w, CU_OUT / h);
    var s = base * CU.zoom;
    g.save();
    g.translate(CU_OUT / 2 + CU.x, CU_OUT / 2 + CU.y);
    g.rotate(CU.rot * Math.PI / 180);
    g.imageSmoothingQuality = 'high';
    g.drawImage(CU.img, -CU.w * s / 2, -CU.h * s / 2, CU.w * s, CU.h * s);
    g.restore();
  }
  ACT.cuPick = function () { $('#cuFile').click(); };
  // Remove Background (Windows / browsers; the LG TV sends you to the phone for this): an on-device picture model.
  ACT.cuRmBg = function () {
    if (!CU.img) return;
    var b = $('#cuRmBg'); if (b) { b.disabled = true; b.textContent = arOr('Removing…', 'جارٍ الإزالة…'); }
    var c = document.createElement('canvas'); c.width = CU.w; c.height = CU.h;
    var blobP;
    try { c.getContext('2d').drawImage(CU.img, 0, 0); blobP = new Promise(function (ok, bad) { c.toBlob(function (bl) { bl ? ok(bl) : bad(); }, 'image/png'); }); }
    catch (e) { blobP = Promise.reject(e); }
    blobP.then(function (bl) {
      // Written this way so older TVs, which can't read import(), still start the app.
      return (new Function('u', 'return import(u)'))('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm').then(function (m) { return m.removeBackground(bl, { model: 'isnet_quint8', output: { format: 'image/png' } }); });
    }).then(function (out) {
      var i = new Image();
      i.onload = function () { CU.img = i; cuDraw(); toast(arOr('Background removed. Pick a colour below.', 'أُزيلت الخلفية. اختر لوناً بالأسفل.'), 3500); if (b) b.textContent = arOr('Background Removed', 'أُزيلت الخلفية'); };
      i.src = URL.createObjectURL(out);
    }).catch(function () {
      cuErr(arOr('Couldn\'t remove the background of this picture. Its website may not allow editing it here: download it and choose it as a file.', 'تعذّرت إزالة خلفية هذه الصورة.'));
      if (b) { b.disabled = false; b.textContent = arOr('Remove Background', 'إزالة الخلفية'); }
    });
  };
  // "Choose from my phone": the phone remote switches to its photo picker (both screens in step). The QR code is only
  // there for a phone that isn't connected yet; the photo then arrives here by itself.
  ACT.cuPhone = function () {
    PK.phone = true; phoneSync(true);
    var box = $('#cuPhoneBox'); if (!box) return;
    box.hidden = false;
    box.innerHTML = '<div class="cu-phone"><b>' + esc(arOr('Now pick a photo on your phone', 'اختر صورة من هاتفك الآن')) + '</b><span>' +
      esc(arOr('Your phone remote is showing the photo picker. Frame the photo and press Send to Screen.', 'يعرض جهاز التحكم في هاتفك أداة اختيار الصور. اضبط الصورة ثم اضغط إرسال إلى الشاشة.')) + '</span>' +
      '<button class="f btn" data-act="cuPhoneStop">' + esc(arOr('Cancel', 'إلغاء')) + '</button></div>' +
      qrHTML('avatar', 'Phone not connected yet?', 'It opens the photo picker by itself.');
    qrFill(box);
    var q = $('.qrbox', box); if (q) q.hidden = phoneConnected();   // a connected phone needs no code
  };
  ACT.cuPhoneStop = function () { PK.phone = false; phoneSync(true); var box = $('#cuPhoneBox'); if (box) { box.hidden = true; box.innerHTML = ''; } };
  ACT.cuUrlGo = function () {
    var u = $('#cuUrl').value.trim();
    if (!/^https?:\/\/\S+$/i.test(u)) { cuErr('Paste a full link that starts with http:// or https://'); return; }
    cuErr(''); cuLoad(px(u), u.split('/').pop().split('?')[0], 0);
  };
  ACT.cuNudge = function (el) { var d = el.getAttribute('data-d').split(','); CU.x += +d[0] * 12; CU.y += +d[1] * 12; cuDraw(); };
  ACT.cuRotate = function () { CU.rot = (CU.rot + 90) % 360; cuDraw(); };
  ACT.cuFit = function () { CU.fit = CU.fit === 'fill' ? 'fit' : 'fill'; CU.zoom = 1; CU.x = 0; CU.y = 0; cuReady(); };
  ACT.cuReset = function () { CU.zoom = 1; CU.x = 0; CU.y = 0; CU.rot = 0; CU.fit = 'fill'; cuReady(); };
  ACT.cuBg = function (el) { CU.bg = el.getAttribute('data-c'); $$('.cu .sw').forEach(function (b) { b.classList.toggle('on', b === el); }); cuDraw(); };
  ACT.cuUse = function () {
    try {
      var data = $('#cuCanvas').toDataURL('image/jpeg', 0.95);
      closePicker({ img: data, color: CU.bg });
    } catch (e) {
      cuErr('This picture\'s website doesn\'t allow it to be edited here. Download the picture and choose it as a file instead.');
    }
  };

  function pkSearch(body, q, gen) {
    body.innerHTML = '<div class="pk-more"><div class="spinner"></div></div>';
    var lower = q.toLowerCase(), p;
    if (PK.tab === 'tv') {
      // Characters from shows already loaded, plus matching shows from the top list and TVMaze.
      var chars = [];
      TV_TOP.forEach(function (s) { (pkCache('tv4.' + s.t, 30) || []).forEach(function (c) { if (c.n.toLowerCase().indexOf(lower) >= 0) chars.push(c); }); });
      p = qMaze(function () { return fetchJson('https://api.tvmaze.com/search/shows?q=' + enc(q), 15000); }).then(function (res) {
        if (gen !== PK.gen) return;
        body.innerHTML = '';
        pkGridOf(body, 'Characters', chars.slice(0, 40));
        (res || []).slice(0, 8).forEach(function (r) {
          pkLazyRow(body, r.show.name, function () { return mazeCast('https://api.tvmaze.com/shows/' + r.show.id + '/cast', r.show.name); });
        });
      });
    } else if (PK.tab === 'anime') {
      p = anilist('query($q:String){c:Page(perPage:30){characters(search:$q,sort:FAVOURITES_DESC){name{full} image{large} media(perPage:1){nodes{title{romaji english}}}}} m:Page(perPage:6){media(search:$q,type:ANIME,sort:POPULARITY_DESC){title{romaji english} characters(sort:FAVOURITES_DESC,perPage:14){nodes{name{full} image{large}}}}}}', { q: q })
        .then(function (d) {
          if (gen !== PK.gen) return;
          body.innerHTML = '';
          pkGridOf(body, 'Characters', ((d.c && d.c.characters) || []).map(function (c) { return alChar(c, c.media && c.media.nodes[0] ? alTitle(c.media.nodes[0]) : ''); }).filter(Boolean));
          ((d.m && d.m.media) || []).forEach(function (m) { var t = alTitle(m); pkRowOf(body, t, (m.characters.nodes || []).map(function (c) { return alChar(c, t); }).filter(Boolean)); });
        });
    } else {
      var sport = PK.tab === 'football' ? 'Soccer' : PK.tab === 'basketball' ? 'Basketball' : 'Volleyball';
      p = sdbSearch(q, sport).then(function (items) {
        if (gen !== PK.gen) return;
        body.innerHTML = '';
        pkGridOf(body, 'Players', items);
      });
    }
    p.then(function () {
      if (gen === PK.gen && !body.children.length) body.innerHTML = '<p class="pk-note">No icons found for &ldquo;' + esc(q) + '&rdquo;. Try a different spelling or another tab.</p>';
    }, function () {
      if (gen === PK.gen) body.innerHTML = '<p class="pk-note">Search isn\'t available right now. Check your internet and try again.</p>';
    });
  }

  function enterApp() {
    showOnly('app');
    // The optional first-time setup, offered once (never for kids profiles or the demo).
    if (!CFG.onboard && !isKids() && !S.demo) setTimeout(function () { if (!CFG.onboard && !$('#app').hidden && player.hidden) obOpen(1); }, 1500);
    // Your USB titles: the remembered list shows at once; the stick is checked a moment later (quietly, in the background).
    if (plOn()) setTimeout(function () { dubScan(true); }, 2500);
    S.lastCat = load('lastCat.' + acct(), {});
    $('#avBtn').innerHTML = avatarHTML(S.profile, true);
    $('#avBtn').title = S.profile.name + ' · Switch profile';
    $('#kidsTag').hidden = !isKids();
    pfClock();
    $('.navb[data-view="sports"]').hidden = isKids();
    $('#phoneBtn').hidden = !HAS_LINK;
    updateDays();
    if (!S.noteTimer) { S.noteTimer = setInterval(noteTick, 20000); setTimeout(noteTick, 3000); }
    if (!isGuest()) guestWipe();
    easyApply();
    gdAuto();
    go('home');
    setTimeout(function () { var b = $('.navb[data-view="home"]'); if (b) b.focus(); }, 30);
    whatsNewCheck();
    updPromptCheck();
    var d = daysLeft();
    if (d !== null && d <= 7) setTimeout(function () { toast(d <= 0 ? 'Your subscription ends today' : 'Your subscription ends in ' + d + (d === 1 ? ' day' : ' days'), 4500); }, 600);
  }

  /* ---------- phone link: sign in, profile picture and remote from a phone ----------
     Windows: the helper exe serves the phone page and the app long-polls /pair/events.
     LG TV: the app's own background service (webos/service) serves the phone page and
     sends phone messages to the app through a subscription on the webOS bus. */
  var LINK = { since: null, on: false };
  var HAS_LINK = IS_PC || (IS_TV && typeof window.PalmServiceBridge !== 'undefined');
  var LINK_SVC = 'luna://com.homebrew.vulturetv.service/';
  function lunaCall(method, params, onReply) {
    var b = new window.PalmServiceBridge();
    b.onservicecallback = function (s) { var r; try { r = JSON.parse(s); } catch (e) { return; } onReply(r); };
    b.call(LINK_SVC + method, JSON.stringify(params || {}));
    return b;
  }
  function linkInfo() {
    if (IS_PC) return fetchJson('/pair/info', 6000);
    return new Promise(function (ok) {
      var done = false, fail = { ok: false, error: 'The phone link didn\'t start on this TV. Close ' + APP + ' and open it again.' };
      var finish = function (r) { if (!done) { done = true; ok(r); } };
      setTimeout(function () { finish(fail); }, 10000);
      try {
        LINK.infoBridge = lunaCall('pairInfo', {}, function (r) {
          if (!r || r.returnValue === false) { finish(fail); return; }
          if (r.urls && r.urls.length) { finish(r); return; }
          // An older copy of the background service is still running from before an update.
          if (!r.token) {
            // Show what the service actually sent, plus what the TV reports, so the cause can be found.
            tvAddress(function (ip) {
              finish({ ok: false, error: 'Phone link problem. Please send a photo of this to Claude. Service: ' + JSON.stringify(r).slice(0, 300) + ' TV address: ' + (ip || 'none') });
            });
            return;
          }
          // The service couldn't see the TV's address: ask the TV's connection manager from here.
          tvAddress(function (ip) {
            if (ip) finish({ ok: true, urls: ['http://' + ip + ':' + (r.port || 17862) + '/?t=' + r.token] });
            else finish({ ok: false, error: 'Couldn\'t find this TV\'s network address. Check Settings → Network on the TV, then close ' + APP + ' and open it again.' });
          });
        });
      } catch (e) { finish(fail); }
    });
  }
  function tvAddress(cb) {
    var done = false, finish = function (ip) { if (!done) { done = true; cb(ip); } };
    setTimeout(function () { finish(null); }, 5000);
    try {
      var b = new window.PalmServiceBridge();
      LINK.netBridge = b;
      b.onservicecallback = function (s) {
        var r = {}; try { r = JSON.parse(s); } catch (e) { }
        var n = [r.wired, r.wifi].filter(function (x) { return x && x.ipAddress && x.state !== 'disconnected'; })[0];
        finish(n ? n.ipAddress : null);
      };
      b.call('luna://com.webos.service.connectionmanager/getStatus', '{}');
    } catch (e) { finish(null); }
  }
  function linkStart() {
    if (!HAS_LINK || LINK.on) return;
    LINK.on = true;
    if (IS_TV) {
      // Hold a subscription for as long as the app runs; it also keeps the service alive.
      var sub = function () {
        var failed = false;
        try {
          LINK.bridge = lunaCall('link', { subscribe: true }, function (r) {
            if (r.returnValue === false) { if (!failed) { failed = true; setTimeout(sub, 5000); } return; }
            if (r.event) { var m; try { m = JSON.parse(r.event); } catch (x) { return; } onPhone(m); }
          });
        } catch (e) { setTimeout(sub, 5000); }
      };
      sub();
      return;
    }
    var poll = function () {
      // The first call only learns the current position, so old messages are never replayed.
      var since = LINK.since === null ? 999999999999 : LINK.since;
      fetch('/pair/events?since=' + since).then(function (r) { return r.json(); }).then(function (d) {
        var first = LINK.since === null;
        LINK.since = d.seq;
        if (!first) (d.events || []).forEach(function (e) { var m; try { m = JSON.parse(e.data); } catch (x) { return; } onPhone(m); });
        setTimeout(poll, 30);
      }, function () { setTimeout(poll, 3000); });
    };
    poll();
  }
  function onPhone(m) {
    if (m.type === 'login') {
      if ($('#login').hidden) { toast('Your phone sent sign-in details. Sign out first to use them.', 4500); return; }
      setLoginMode('xtream');   // the phone sends server+user+pass, so never read it as a playlist link
      $('#lServer').value = m.server || ''; $('#lUser').value = m.user || ''; $('#lPass').value = m.pass || '';
      save('loginDraft', { server: $('#lServer').value, user: $('#lUser').value, pass: $('#lPass').value, mode: 'xtream' });
      loginQr(false);
      toast('Details received from your phone');
      $('#lGo').click();
    } else if (m.type === 'avatar' && /^data:image\//.test(m.img || '')) {
      var deliver = function () { PK.tab = 'custom'; PK.q = ''; pkRender(); cuLoad(m.img, 'Photo from your phone', Math.round(m.img.length * 0.75)); toast('Photo received from your phone'); };
      if (!$('#picker').hidden) deliver();
      else if (!$('#profiles').hidden && PF.mode === 'edit') { PK.tab = 'custom'; ACT.pfIcon(); deliver(); }
      else toast('Open a profile, choose "Change icon", then send the photo again.', 5000);
    } else if (m.type === 'key') remoteKey(String(m.key || ''));
    else if (m.type === 'pic') { picFromPhone(String(m.op || '')); phoneSync(true); }
    else if (m.type === 'as') asChoose(String(m.k || ''), String(m.v || ''), false);
    else if (m.type === 'ss') ssCmd(m);
    else if (m.type === 'avatarCancel') { if (PK.phone) { ACT.cuPhoneStop(); toast(arOr('Cancelled on your phone', 'أُلغي من هاتفك')); } }
    else if (m.type === 'text') remoteText(String(m.text || ''));
    // Files were sent to (or deleted from) the TV from the phone page: look again.
    else if (m.type === 'filesChanged') {
      DUB.lib = null;
      dubScan(true).then(function () { dubStatShow(); toast(arOr('Your files on the TV were updated · ', 'تم تحديث ملفاتك على التلفاز · ') + dubStatus(), 5000); if (S.view === 'settings') drawSettings(); });
    }
    // The remote page's Log button: send the latest log now (it's normally sent a few seconds after each change).
    else if (m.type === 'logReq') { LOG.dirty = true; clearTimeout(LOG.timer); LOG.timer = 0; try { LOG.bridge = lunaCall('setLog', { text: logText().slice(-60000) }, function () {}); } catch (e) {} LOG.dirty = false; }
    else if (m.type === 'apikey') { S.keyRid = String(m.rid || '').slice(0, 20); phoneApiKey(String(m.p || ''), String(m.key || '').trim(), !!m.remove); }
  }
  /* Your own API keys, sent from the phone (Remote → Your own API keys). Each key is tested with one small request first;
     if the test fails, the key in use doesn't change. The phone only ever hears "worked / didn't" and which kind of key
     is in use (yours / shared / none), never a key. */
  var KEY_NAMES = { yt: 'YouTube', tmdb: 'TMDB', omdb: 'OMDb', as: 'API-Sports' };
  var KEY_STORE = { yt: 'ytKey', tmdb: 'tmdbKey', omdb: 'omdbKey', as: 'apiSportsKey' };
  var KEY_BUILT = { yt: 'youtube', tmdb: 'tmdb', omdb: 'omdb', as: 'apiSports' };
  function keySrc(p) { return load(KEY_STORE[p], '') ? 'own' : HOUSE[KEY_BUILT[p]] ? 'shared' : 'none'; }
  function keyCheck(p, v) {
    if (p === 'yt') return ytCall('videos', 'part=id&id=jNQXAC9IVRw', 'other', YT_CHECK_COST, v).then(function () { return true; }, function (e) { throw new Error(ytErrText(e)); });
    if (p === 'tmdb') {
      var bearer = v.length > 60;
      return fetchJson('https://api.themoviedb.org/3/configuration' + (bearer ? '' : '?api_key=' + enc(v)), 12000, bearer ? { Authorization: 'Bearer ' + v } : null)
        .then(function () { return true; }, function (e) { throw new Error(e && e.status === 401 ? 'TMDB didn\'t accept that key.' : 'Couldn\'t reach TMDB.'); });
    }
    if (p === 'omdb') return omdb('i=tt0903747', v).then(function () { return true; }, function (e) {
      throw new Error(e && e.kind === 'omdbkey' ? 'OMDb didn\'t accept that key. Make sure you clicked the link in OMDb\'s email.' : e && e.kind === 'omdblimit' ? 'That key has used today\'s lookups. Try again tomorrow.' : 'Couldn\'t reach OMDb.');
    });
    if (p === 'as') return fetchJson('https://v3.football.api-sports.io/status', 12000, { 'x-apisports-key': v }).then(function (d) {
      var e = d && d.errors && !Array.isArray(d.errors) ? d.errors : null;
      if (e && Object.keys(e).length) throw new Error('API-Sports didn\'t accept that key.');
      return true;
    }, function () { throw new Error('Couldn\'t reach API-Sports.'); });
    return Promise.reject(new Error('Unknown service.'));
  }
  function keyResult(p, ok, text) {
    S.keyRes = { p: p, ok: ok, msg: text, at: Date.now(), rid: S.keyRid || '' };
    S.lastLook = ''; pushLook(!$('#app').hidden);
    if (ok !== null) toast(text, 4500);
  }
  function phoneApiKey(p, v, remove) {
    if (!KEY_STORE[p]) return;
    var name = KEY_NAMES[p];
    if (isKids()) { keyResult(p, false, 'Keys can\'t be changed from a kids profile. Switch to another profile on the TV first.'); return; }
    var after = function () {
      if (p === 'tmdb') { TM.mem = {}; ART.mem = {}; saveArt(); }
      if (p === 'omdb') { try { Object.keys(localStorage).forEach(function (k) { if (/^iptv\.pk\.om\./.test(k)) localStorage.removeItem(k); }); } catch (e) {} }
      if (S.view === 'settings' && S.setSec === 'dev') drawSettings();
    };
    if (remove) {
      if (!load(KEY_STORE[p], '')) { keyResult(p, true, 'There was no key of yours for ' + name + ' on this TV.'); return; }
      save(KEY_STORE[p], ''); after();
      keyResult(p, true, 'Your ' + name + ' key was removed from this TV' + (HOUSE[KEY_BUILT[p]] ? '. The shared key is used again.' : '.'));
      return;
    }
    if (!/^[\w.\-]{6,400}$/.test(v)) { keyResult(p, false, 'That doesn\'t look like a ' + name + ' key. Copy it again, without spaces.'); return; }
    keyResult(p, null, 'Checking your ' + name + ' key on the TV…');
    keyCheck(p, v).then(function () {
      save(KEY_STORE[p], v); if (p === 'yt') ytCount('other', YT_CHECK_COST);
      after();
      keyResult(p, true, 'Your ' + name + ' key works and is now in use on this TV.');
    }, function (e) { keyResult(p, false, ((e && e.message) || 'That key didn\'t work.').replace(' Check it in Developer Options.', ' Copy it again.') + ' The key in use didn\'t change.'); });
  }
  // Phone remote shortcuts: straight to a page, or to the TV Guide / New Episodes inside one.
  var REMOTE_VIEWS = { home: 1, search: 1, mylist: 1, settings: 1, movies: 1, series: 1, live: 1, sports: 1 };
  function whenPageReady(view, fn) {
    var tries = 0;
    (function wait() {
      if (S.view !== view) return;
      if ($('#pbody') && S.pageCats && $('#gBtn')) { fn(); return; }
      if (++tries < 40) setTimeout(wait, 150);
    })();
  }
  function remoteKey(k) {
    if (REMOTE_VIEWS[k] || k === 'sched' || k === 'guide') {
      if ($('#app').hidden) return;
      if (!player.hidden) closePlayer();
      closeModal(true); closeGenres();
      S.pageCats = null;   // wait for the new page's own categories (not the last page's)
      if (k === 'sched') { go('series'); whenPageReady('series', function () { showPage('series', S.pageCats, 'sched'); var b = $('#gBtn'); if (b) b.focus(); }); return; }
      if (k === 'guide') { go('live'); whenPageReady('live', function () { ACT.openGuide(); }); return; }
      go(k); return;
    }
    if (k === 'audio') { if (!player.hidden && P.cur && P.cur.kind === 'vod') { if (P.asOpen) closeAS(); else openAS(); } else toast('Start a movie or episode first.', 2500); return; }
    if (k === 'nextep') {
      if (!player.hidden && P.cur && P.cur.queue && P.cur.qi + 1 < P.cur.queue.length) playNext();
      else toast(player.hidden ? 'Start an episode first.' : 'This is the last episode available.', 2500);
      return;
    }
    if (!player.hidden) { playerKey(k); return; }
    if (k === 'stop') return;
    var ae = document.activeElement;
    if (k === 'enter') {
      if (ae && ae.tagName === 'INPUT' && ae.form) { if (ae.form.requestSubmit) ae.form.requestSubmit(); else ae.form.dispatchEvent(new Event('submit')); return; }
      if (ae && ae.classList.contains('f')) ae.click(); else move('down');
      return;
    }
    if (k === 'back') { if (ae && ae.tagName === 'INPUT') ae.blur(); goBack(); return; }
    if (k === 'up' || k === 'down' || k === 'left' || k === 'right') move(k);
  }
  function remoteText(t) {
    var ae = document.activeElement;
    if (ae && ae.tagName === 'INPUT') { ae.value = t; ae.dispatchEvent(new Event('input')); return; }
    if ($('#app').hidden) return;
    go('search');
    setTimeout(function () { var q = $('#q'); if (q) { q.value = t; q.dispatchEvent(new Event('input')); } }, 60);
  }
  // A QR code block; call qrFill() after inserting it into the page.
  function qrHTML(mode, title, steps) {
    return '<div class="qrbox" data-qr="' + mode + '"><div class="qr-code"><div class="spinner"></div></div><div class="qr-text"><h3>' + esc(title) + '</h3><ol>' +
      '<li>Connect your phone to the same Wi-Fi as this ' + (devIsTv() ? 'TV' : (HOST.name ? 'device' : 'PC')) + '.</li><li>Point your phone\'s camera at this code and open the link.</li><li>' + esc(steps) + '</li></ol>' +
      '<p class="qr-small">The code changes every time ' + APP + ' starts, so only someone in front of this screen can use it.</p></div></div>';
  }
  function qrFill(scope) {
    $$('.qrbox[data-qr]:not([data-done])', scope || document).forEach(function (box) {
      box.setAttribute('data-done', '1');
      var holder = $('.qr-code', box);
      if (!HAS_LINK) { holder.innerHTML = '<p class="qr-small">Phone link works in the ' + APP + ' apps for Windows and LG TV.</p>'; return; }
      Promise.all([linkInfo(), loadScript(QR_JS)]).then(function (r) {
        var info = r[0];
        if (!info || !info.ok || !info.urls || !info.urls.length) {
          holder.innerHTML = '<p class="qr-small">' + esc((info && info.error) || 'This ' + (IS_TV ? 'TV' : 'PC') + ' isn\'t connected to a Wi-Fi or home network.') + '</p>'; return;
        }
        var q = window.qrcode(0, 'M'); q.addData(info.urls[0] + '&m=' + box.getAttribute('data-qr')); q.make();
        holder.innerHTML = q.createSvgTag(6, 2);
        manualHTML(box, info);
      }, function () { holder.innerHTML = '<p class="qr-small">Couldn\'t make the code. Check your internet connection and try again.</p>'; });
    });
  }
  // No camera: the address to type in the phone's browser, and the TV's 6-digit code (LG TV; new every start).
  function manualHTML(box, info) {
    var m = /^https?:\/\/([^/?#]+)/.exec((info && info.urls && info.urls[0]) || ''), code = info && info.code;
    if (!m || !code || $('.qr-manual', box)) return;
    var where = $('.qr-text', box) || box;
    var p = document.createElement('p'); p.className = 'qr-manual';
    p.innerHTML = arOr('No camera? In your phone\'s browser go to ', 'لا توجد كاميرا؟ افتح في متصفح هاتفك ') + '<b>' + esc(m[1]) + '</b>' +
      arOr(' and type the code ', ' واكتب الرمز ') + '<b class="qr-pin">' + esc(String(code).slice(0, 3) + ' ' + String(code).slice(3)) + '</b>';
    where.appendChild(p);
  }
  function loginQr(on) {
    $('#lFields').hidden = on; $('#lQr').hidden = !on;
    if (on) { $('#lQr').innerHTML = qrHTML('login', 'Sign in with your phone', 'On your phone, type your details and press "Send to Screen".') + '<button class="f btn" type="button" id="lQrBack">Type them here instead</button>'; qrFill($('#lQr')); $('#lQrBack').onclick = function () { loginQr(false); $('#lServer').focus(); }; $('#lQrBack').focus(); }
  }
  /* Is a phone connected right now? (LG TV: the background service hears from the phone page every second.)
     When one is, the "scan with your phone" offers are hidden: sign-in, profile picture and "Who's watching?". */
  S.phoneAgo = -1;
  function phoneConnected() { return S.phoneAgo >= 0 && S.phoneAgo < 6000; }
  function phoneUi() {
    var on = phoneConnected();
    if (on === S.phoneWasOn) return; S.phoneWasOn = on;
    var lp = $('#lPhone'); if (lp) lp.hidden = !HAS_LINK || on;
    var lh = $('#lPhoneOn'); if (lh) lh.hidden = !on;
    if (on && !$('#lQr').hidden) loginQr(false);
    pfPhoneFill();
    var cq = $('#cuPhoneBox .qrbox'); if (cq) cq.hidden = on;
  }
  if (IS_TV && typeof window.PalmServiceBridge !== 'undefined') setInterval(function () {
    try { S.phoneBridge = lunaCall('phoneStatus', {}, function (r) { if (r && typeof r.phoneAgo === 'number') { S.phoneAgo = r.phoneAgo; phoneUi(); } }); } catch (e) {}
  }, 3000);
  // "Who's watching?": a small "use your phone as a remote" code, only while no phone is connected.
  function pfPhoneFill() {
    var box = $('#pfPhone'); if (!box) return;
    if (!HAS_LINK || phoneConnected() || PF.mode !== 'pick') { box.innerHTML = ''; box.hidden = true; return; }
    if (box.getAttribute('data-on')) { box.hidden = false; return; }
    box.setAttribute('data-on', '1'); box.hidden = false;
    box.innerHTML = qrHTML('remote', 'Use your phone as a remote', 'It shows the right buttons for whatever is on the TV.');
    qrFill(box);
  }
  ACT.phoneRemote = function () {
    openModal('<button class="f mclose" data-act="closeModal" aria-label="Close" style="position:absolute">' + ICON.close + '</button><div class="mbody" style="padding-top:2.6rem">' +
      qrHTML('remote', 'Use your phone as a remote', 'Tap "Remote": arrows, OK, Back, play/pause, channel up/down, and typing for search.') + '</div>');
    qrFill($('#mbox'));
  };

  /* ---------- views ---------- */
  var main = $('#main');
  var VIEWS = {
    home: viewHome,
    live: function () { viewMedia('live'); },
    movies: function () { viewMedia('movies'); },
    series: function () { viewMedia('series'); },
    mylist: viewMyList,
    sports: viewSports,
    search: viewSearch,
    settings: viewSettings
  };
  function go(v) {
    if (isKids() && v === 'sports') v = 'home';
    closeGenres(true);
    S.view = v; S.tok++; S.lists = {};
    $$('.navb').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-view') === v && !b.classList.contains('days')); });
    $('#app').classList.toggle('on-home', v === 'home' || v === 'movies' || v === 'series' || v === 'live');
    $('#topbar').classList.remove('solid');
    main.innerHTML = '';
    VIEWS[v]();
  }
  $('#topbar').addEventListener('click', function (e) {
    var b = e.target.closest('.navb[data-view]'); if (b) go(b.getAttribute('data-view'));
  });
  document.addEventListener('scroll', function (e) {
    if (e.target && e.target.id === 'home') $('#topbar').classList.toggle('solid', e.target.scrollTop > 30);
  }, true);
  function showErr(box, e, retry) {
    box.innerHTML = errHTML(e, 'retry');
    ACT.retry = retry || function () { go(S.view); };
  }

  // Rows that fetch their contents only when scrolled near, so hundreds of categories stay fast.
  // cats: [{category_id, category_name, _view}], load(c) -> Promise<list>, render(list, listName, c) -> html
  /* Smooth scrolling: heavy page work (building a row, loading artwork) waits until the remote has been still
     for a moment and runs one piece at a time, so moving never has to wait for it. */
  var IDLE = { q: [], t: 0 };
  function busyMoving() { return Date.now() - MOVE_AT < 260; }
  function whenIdle(fn) { IDLE.q.push(fn); idlePump(); }
  function idlePump() {
    if (IDLE.t || !IDLE.q.length) return;
    IDLE.t = setTimeout(function () {
      IDLE.t = 0;
      if (busyMoving()) { idlePump(); return; }
      var fn = IDLE.q.shift();
      try { fn(); } catch (e) {}
      idlePump();
    }, busyMoving() ? 140 : 24);
  }
  // Fewer cards per row on a TV (the rest are one press away in "Explore all").
  // Background pictures: 780 px wide on a TV (decodes about three times faster than 1280 px, looks the same at a distance).
  function bdSize() { return IS_TV || isLite() ? 'w780' : 'w1280'; }
  // Providers often link TMDB's full-size originals (thousands of pixels): ask TMDB for the right size instead.
  function tmdbSized(u, size) {
    if (!u || !(IS_TV || isLite())) return u;
    return String(u).replace(/(image\.tmdb\.org\/t\/p\/)(original|w\d+(_and_h\d+_[a-z]+)?)\//i, '$1' + size + '/');
  }
  function rowMax() { return IS_TV || WEAK || isLite() ? 16 : 30; }
  function lazyRows(box, cats, load, render, skel, onFirst) {
    var tok = S.tok, first = true;
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        io.unobserve(e.target);
        var sec = e.target, k = sec.getAttribute('data-k'), c = cats[+k];
        load(c).then(function (list) {
          if (tok !== S.tok) return;
          if (!list.length) { whenIdle(function () { if (sec.parentNode) sec.parentNode.removeChild(sec); }); return; }
          list = list.slice(0, rowMax());
          var ln = 'r' + k + '_' + tok;
          S.lists[ln] = list;
          whenIdle(function () {
            if (tok !== S.tok || !sec.parentNode) return;
            $('.hscroll', sec).innerHTML = render(list, ln, c);
            artObserve(sec); epgObserve(sec);
            if (first && onFirst) { first = false; onFirst(list, c); }
          });
        }, function () { if (tok === S.tok && sec.parentNode) sec.parentNode.removeChild(sec); });
      });
    }, { rootMargin: IS_TV || WEAK ? '500px' : '1200px' });
    cats.forEach(function (c, k) {
      box.insertAdjacentHTML('beforeend', '<section class="hrow" data-k="' + k + '"><h2><button class="f rowlink" data-act="openCat" data-v="' + c._view + '" data-c="' + esc(c.category_id) + '">' +
        esc(c.category_name) + '<span class="explore">Explore all' + ICON.chevron + '</span></button></h2><div class="hscroll">' + skel + '</div></section>');
      io.observe(box.lastElementChild);
    });
  }
  ACT.openCat = function (el) {
    var v = el.getAttribute('data-v'), id = el.getAttribute('data-c');
    closeModal(true);
    S.lastCat[v] = id; save('lastCat.' + acct(), S.lastCat);
    if (S.view === v) { ACT.pageChip({ getAttribute: function () { return id; } }); return; }
    go(v);
    setTimeout(function () { var c = $('#gBtn'); if (c) c.focus(); }, 400);
  };
  // Renders long lists in chunks as you scroll, so 10,000-channel categories stay fast.
  function chunked(box, items, fn, listName, n, after) {
    n = n || 120;
    S.lists[listName] = items;
    if (!items.length) { box.innerHTML = '<div class="empty">Nothing here yet.</div>'; return; }
    box.innerHTML = '';
    var pos = 0, io = null;
    function more() {
      var end = Math.min(pos + n, items.length), html = '';
      for (var i = pos; i < end; i++) html += fn(items[i], i, listName);
      var sent = $('.sentinel', box); if (sent) sent.parentNode.removeChild(sent);
      box.insertAdjacentHTML('beforeend', html);
      pos = end;
      if (after) after(box);
      if (pos < items.length) {
        box.insertAdjacentHTML('beforeend', '<div class="sentinel" style="width:100%;height:1px"></div>');
        if (!io) io = new IntersectionObserver(function (es) {
          if (es.some(function (x) { return x.isIntersecting; })) { io.disconnect(); more(); }
        }, { rootMargin: '900px' });
        io.observe($('.sentinel', box));
      }
    }
    more();
  }
  function logoHTML(ch) {
    return ch.stream_icon ? '<img loading="lazy" decoding="async" src="' + esc(ch.stream_icon) + '" data-ini="' + esc(initials(ch.name)) + '" alt="">' : '<span>' + esc(initials(ch.name)) + '</span>';
  }
  function chRow(ch, i, l) {
    var fav = isFav('live', ch);
    return '<div class="row"><div class="f rowmain" tabindex="0" data-act="playLive" data-l="' + l + '" data-i="' + i + '"' + (ch.stream_id != null ? ' data-sid="' + esc(ch.stream_id) + '"' : '') + '>' +
      '<div class="chlogo">' + logoHTML(ch) + '</div>' +
      '<div class="chinfo"><div class="chname">' + esc(ch.name) + '</div><div class="now"></div><div class="mini" hidden><i></i></div></div>' +
      '<span class="chnum">' + esc(ch.num || i + 1) + '</span></div>' +
      '<button class="f favb' + (fav ? ' on' : '') + '" data-act="favLive" data-l="' + l + '" data-i="' + i + '" title="My List">' + (fav ? ICON.heartFill : ICON.heart) + '</button></div>';
  }
  // Live channel card: logo, what's on now and how far through it is.
  function chCard(ch, i, l) {
    return '<div class="f chcard" tabindex="0" data-act="playLive" data-l="' + l + '" data-i="' + i + '"' + (ch.stream_id != null ? ' data-sid="' + esc(ch.stream_id) + '"' : '') + '>' +
      '<div class="cc-art"><div class="cc-logo">' + logoHTML(ch) + '</div><span class="cc-live">LIVE</span>' +
      (isFav('live', ch) ? '<span class="pfav">' + ICON.heartFill + '</span>' : '') + '<span class="cc-num">' + esc(ch.num || i + 1) + '</span></div>' +
      '<div class="cc-name">' + esc(ch.name) + '</div><div class="now"></div><div class="mini" hidden><i></i></div></div>';
  }
  function chSkel(n) { var h = ''; for (var i = 0; i < n; i++) h += '<div class="chcard sk"><div class="cc-art"></div></div>'; return h; }
  function posterCard(m, i, l, kind, prog, sub) {
    var k = kind === 'series' ? 'series' : 'movie';
    var img = artPoster(k, m) || tmdbSized(m.stream_icon || m.cover || m._art, 'w185');
    return '<div class="f card" tabindex="0" data-act="' + (k === 'series' ? 'openSeries' : 'openMovie') + '" data-l="' + l + '" data-i="' + i + '" data-k="' + k + '"' + (img ? '' : ' data-noart="1"') + '>' +
      '<div class="poster"><div class="pph"><i></i><span>' + esc(cleanTitle(m.name).title) + '</span></div>' +
      (img ? '<img loading="lazy" decoding="async" src="' + esc(img) + '" alt="">' : '') +
      (isFav(k, m) ? '<span class="pfav">' + ICON.heartFill + '</span>' : '') +
      // Your USB titles (and subscription titles you also have on USB) carry a small source label.
      (m._personal || m._usb ? '<span class="usb-b' + (m._personal && !m._personal.avail ? ' off' : '') + '">USB</span>' : '') +
      (prog ? '<div class="prog"><i style="width:' + Math.round(prog * 100) + '%"></i></div>' : '') + '</div>' +
      '<div class="cname">' + esc(cleanTitle(m.name).title) + '</div>' + (sub ? '<div class="csub">' + esc(sub) + '</div>' : '') + '</div>';
  }
  function contCard(c, i, l) {
    return '<div class="f card" tabindex="0" data-act="resume" data-l="' + l + '" data-i="' + i + '"><div class="poster"><div class="pph"><i></i><span>' + esc(c.title) + '</span></div>' +
      (c.poster ? '<img loading="lazy" decoding="async" src="' + esc(tmdbSized(c.poster, 'w185')) + '" alt="">' : '') +
      '<div class="prog"><i style="width:' + Math.round(c.t / (c.d || 1) * 100) + '%"></i></div></div><div class="cname">' + esc(c.kicker || c.title) + '</div><div class="csub">' + fmtLeft(c.d - c.t) + '</div></div>';
  }
  function skeleton(n) { var h = ''; for (var i = 0; i < n; i++) h += '<div class="card sk"><div class="poster"></div></div>'; return h; }

  /* Home: billboard + rows */
  function viewHome() {
    var tok = S.tok;
    main.innerHTML = '<div class="scroller" id="home"><div class="billboard" id="bb"><div class="bb-bg empty"></div><div class="bb-shade"></div></div><div class="rows" id="hrows">' + daysBanner() + '</div></div>';
    var rows = $('#hrows'), n = 0;
    function addRow(title, html, after) {
      var id = 'hr' + (n++);
      rows.insertAdjacentHTML('beforeend', '<section class="hrow" id="s' + id + '"><h2>' + esc(title) + '</h2><div class="hscroll" id="' + id + '">' + html + '</div></section>');
      var box = $('#' + id); if (after) after(box); return box;
    }
    var rp = recentlyPlayed();
    if (rp.length) { S.lists.hRp = rp; addRow('Recently Played', rp.map(function (x, i) { return rpCard(x, i, 'hRp'); }).join('')); $('#hrows .hrow:last-child h2').insertAdjacentHTML('beforeend', '<span class="row-hint">Hold OK to remove</span>'); }
    var f = favs();
    var vf = f.filter(function (x) { return x.kind !== 'live'; });
    if (vf.length) { S.lists.hFav = vf.map(function (x) { return x.item; }); addRow('My List', vf.map(function (x, i) { return posterCard(x.item, i, 'hFav', x.kind === 'series' ? 'series' : 'movies'); }).join(''), artObserve); }
    var ch = f.filter(function (x) { return x.kind === 'live'; }).map(function (x) { return x.item; });
    if (ch.length) { S.lists.hLive = ch; addRow('Your Channels', ch.map(function (c, i) { return chCard(c, i, 'hLive'); }).join(''), epgObserve); }
    ramadanRow(rows);
    ramTrack(rows);
    peerRows(rows);
    yrBanner(rows);
    mdBanner(rows);
    schedRow(rows);
    if (plOn()) plRows(rows);
    top10Row(rows, 'movies', 'Top 10 Movies Today');
    top10Row(rows, 'series', 'Top 10 TV Shows Today');

    // Movie and TV-show categories alternate, each row loading as you scroll down.
    Promise.all([api('get_vod_categories').catch(function () { return []; }), api('get_series_categories').catch(function () { return []; })]).then(function (r) {
      if (tok !== S.tok) return;
      var vc = kidsCats(arr(r[0])), sc = kidsCats(arr(r[1])), order = [];
      if (isKids() && !vc.length && !sc.length) { noBillboard(); rows.insertAdjacentHTML('beforeend', '<div class="empty" style="padding:2rem 3.5rem">Your provider doesn\'t have categories marked for kids (like "Kids" or "Cartoons"), so there\'s nothing to show in a kids profile yet.</div>'); return; }
      // "Because you watched…" and "Similar to…", then real genre rows (movies and shows alternating).
      recoRows(rows, 'home');
      var hasBB = false;
      genreRows(rows, ['movie', 'tv'], function (list, c) { if (tok === S.tok && list.length) { hasBB = true; pickBillboard(list, c._view); } });
      setTimeout(function () { if (tok === S.tok && !hasBB) noBillboard(); }, 12000);
    });
    function mix(c, v) { return { category_id: c.category_id, category_name: c.category_name, _view: v }; }
    function noBillboard() { var bb = $('#bb'); if (bb) bb.parentNode.removeChild(bb); rows.classList.add('flat'); $('#topbar').classList.add('solid'); }
  }
  /* Hero carousel: up to 5 featured titles that cross-fade every 9 seconds (pauses while you're on it). */
  var BB = { items: [], kind: '', i: 0, timer: 0, tok: -1 };
  function pickBillboard(list, kind) {
    var withArt = list.filter(function (m) { return m.stream_icon || m.cover; });
    var pool = (withArt.length ? withArt : list).slice(0, 12);
    for (var k = pool.length - 1; k > 0; k--) { var j = Math.floor(Math.random() * (k + 1)), t = pool[k]; pool[k] = pool[j]; pool[j] = t; }
    BB.items = pool.slice(0, 5); BB.kind = kind; BB.tok = S.tok; BB.i = 0;
    S.lists.bb = BB.items;
    clearInterval(BB.timer);
    showSlide(0);
    if (BB.items.length > 1) BB.timer = setInterval(function () {
      if (BB.tok !== S.tok || !$('#bb')) { clearInterval(BB.timer); return; }
      var ae = document.activeElement;
      if ((ae && ae.closest && ae.closest('#bb')) || !player.hidden || !$('#modal').hidden || document.hidden) return;
      // Never while you're browsing: only when the banner is on screen and the remote has been still for 6 seconds.
      // (Swapping a full-screen picture mid-scroll is what made Home stutter.)
      var home = $('#home');
      if (Date.now() - MOVE_AT < 6000 || (home && home.scrollTop > 120)) return;
      showSlide((BB.i + 1) % BB.items.length);
    }, 9000);
  }
  function slideInfo(m, isS) {
    if (m._bb) return Promise.resolve(m._bb);
    return api(isS ? 'get_series_info' : 'get_vod_info', isS ? { series_id: m.series_id } : { vod_id: m.stream_id }).catch(function () { return null; }).then(function (d) {
      var info = (d && d.info) || {};
      return withTimeout(TM.details(isS ? 'tv' : 'movie', m, info), 6000, null).then(function (t) { m._bb = { info: info, t: t }; return m._bb; });
    });
  }
  function showSlide(i) {
    var m = BB.items[i], isS = BB.kind === 'series', tok = BB.tok;
    if (!m) return;
    BB.i = i;
    slideInfo(m, isS).then(function (x) {
      var bb = $('#bb');
      if (tok !== S.tok || !bb || BB.i !== i) return;
      var info = x.info, t = x.t, c = cleanTitle(m.name);
      var back = t && t.backdrop_path ? TM.img(t.backdrop_path, bdSize()) : tmdbSized(arr(info.backdrop_path)[0] || '', 'w780');
      var poster = tmdbSized(m.stream_icon || m.cover || info.movie_image || info.cover || '', 'w342');
      var logo = t && pickLogo(t.images), plot = bestPlot(info.plot || info.description, t && t.overview);
      var bp = artPick(isS ? 'tv' : 'movie', m.name);   // your own artwork choices win
      if (bp) { if (bp.back) back = TM.img(bp.back, bdSize()); if (bp.poster) poster = TM.img(bp.poster, 'w342'); if (bp.logo !== undefined) logo = bp.logo ? TM.img(bp.logo, 'w500') : ''; }
      var year = String((t && (t.release_date || t.first_air_date)) || info.releasedate || info.releaseDate || c.year || '').slice(0, 4);
      var genre = t && t.genres && t.genres.length ? t.genres.slice(0, 3).map(function (g) { return g.name; }).join(' / ') : (info.genre || '');
      if (back) m._back = back;
      var ae = document.activeElement, had = ae && ae.closest && ae.closest('#bb') ? (ae.getAttribute('data-act') + '|' + ae.getAttribute('data-i')) : '';
      var layer = document.createElement('div');
      layer.className = 'bb-layer';
      layer.innerHTML = (back ? '<div class="bb-bg kb" style="background-image:url(\'' + esc(back) + '\')"></div>'
        : poster ? '<div class="bb-bg blur" style="background-image:url(\'' + esc(poster) + '\')"></div><div class="bb-poster" style="background-image:url(\'' + esc(poster) + '\')"></div>'
          : '<div class="bb-bg empty"></div>') +
        '<div class="bb-shade"></div><div class="bb-content"><div class="kicker">' + (isS ? 'Featured series' : 'Featured film') + '</div>' +
        (logo ? '<img class="bb-logo" src="' + esc(logo) + '" alt="' + esc(c.title) + '">' : '<h1 class="bb-title">' + esc((t && (t.title || t.name)) || c.title) + '</h1>') +
        ((year || genre) ? '<div class="bb-meta">' + (year ? '<span class="yr">' + esc(year) + '</span>' : '') + esc(genre) + '</div>' : '') +
        (plot ? '<p class="bb-plot">' + esc(plot) + '</p>' : '') +
        '<div class="bb-btns"><button class="f btn white" data-act="' + (isS ? 'openSeries' : 'playMovie') + '" data-l="bb" data-i="' + i + '">' + ICON.play + 'Play</button>' +
        '<button class="f btn" data-act="' + (isS ? 'openSeries' : 'openMovie') + '" data-l="bb" data-i="' + i + '">' + ICON.info + 'More Info</button></div></div>' +
        (BB.items.length > 1 ? '<div class="bb-dots">' + BB.items.map(function (_, j) { return '<button class="f bb-dot' + (j === i ? ' on' : '') + '" data-act="bbDot" data-i="' + j + '" aria-label="Show title ' + (j + 1) + '"></button>'; }).join('') + '</div>' : '');
      var put = function () {
        if (tok !== S.tok || !document.body.contains(bb) || BB.i !== i) return;
        bb.appendChild(layer);
        requestAnimationFrame(function () { requestAnimationFrame(function () { layer.classList.add('in'); }); });
        setTimeout(function () { $$('.bb-layer', bb).forEach(function (l) { if (l !== layer) l.parentNode.removeChild(l); }); }, 900);
        if (had) {
          var p = had.split('|'), target = p[0] === 'bbDot' ? $('.bb-dot[data-i="' + i + '"]', layer) : $('[data-act="' + p[0] + '"]', layer);
          if (target) target.focus();
        }
      };
      // Decode the big background picture first (off the main thread), then swap: no freeze while it appears.
      var pic = back || poster;
      if (pic && window.Image) {
        var im = new Image(); im.src = pic;
        if (im.decode) im.decode().then(put, put); else { im.onload = put; im.onerror = put; }
      } else put();
      if (BB.items[i + 1]) slideInfo(BB.items[i + 1], isS);   // get the next one ready
    });
  }
  ACT.bbDot = function (el) { showSlide(+el.getAttribute('data-i')); };

  /* Recently Played (movies, episodes and live channels together) */
  function recentLive() { return load('recentLive.' + acct(), []); }
  function noteLive(ch) {
    if (!ch) return;
    var l = recentLive().filter(function (x) { return String(x.ch.stream_id) !== String(ch.stream_id); });
    l.unshift({ ch: ch, at: Date.now() }); save('recentLive.' + acct(), l.slice(0, 15));
    var c = load('chanCount.' + acct(), {}), k = String(ch.stream_id);
    c[k] = { n: ((c[k] && c[k].n) || 0) + 1, ch: ch }; save('chanCount.' + acct(), c);
  }
  function recentlyPlayed() {
    var rs = resumes();
    var v = Object.keys(rs).map(function (k) { return { kind: 'vod', at: rs[k].at, r: rs[k] }; });
    var l = recentLive().map(function (x) { return { kind: 'live', at: x.at, ch: x.ch }; });
    // One card per show (its latest episode), like Netflix; the saved progress of every episode is kept.
    var seen = {};
    return v.concat(l).sort(function (a, b) { return b.at - a.at; }).filter(function (x) {
      if (x.kind !== 'vod' || !x.r.ref || x.r.ref.type !== 'episode') return true;
      var k = seriesKeyOf(x.r.ref); if (!k || k === 'name:') return true;
      if (seen[k]) return false; seen[k] = 1; return true;
    }).slice(0, 20);
  }
  function rpCard(x, i, l) {
    if (x.kind === 'live') return '<div class="f rpcard" tabindex="0" data-act="rpPlay" data-l="' + l + '" data-i="' + i + '"><div class="rp-art live"><div class="cc-logo">' + logoHTML(x.ch) + '</div>' +
      '<span class="cc-live">LIVE</span><span class="rp-play">' + ICON.play + '</span></div><div class="rp-t">' + esc(x.ch.name) + '</div><div class="rp-s">Live channel</div></div>';
    var r = x.r, img = r.back || r.poster;
    return '<div class="f rpcard" tabindex="0" data-act="rpPlay" data-l="' + l + '" data-i="' + i + '"><div class="rp-art"' + (img ? ' style="background-image:url(\'' + esc(img) + '\')"' : '') + '>' +
      (img ? '' : '<span class="rp-ph">' + esc(r.title) + '</span>') + '<span class="rp-play">' + ICON.play + '</span><div class="prog"><i style="width:' + Math.round(r.t / (r.d || 1) * 100) + '%"></i></div></div>' +
      '<div class="rp-t">' + esc(r.kicker || r.title) + '</div><div class="rp-s">' + (r.kicker ? esc(r.title) + ' · ' : '') + fmtLeft(r.d - r.t) + '</div></div>';
  }
  /* ---------- removing titles from Recently Watched and My List ----------
     Hold OK on a title (or right-click / long-press with a pointer) for a small menu; the My List page also has an
     Edit mode; a movie or show page has "Remove from Recently Watched". Removing an episode removes its whole show. */
  var RM_LISTS = { hRp: 'recent', rp: 'recent', hFav: 'fav', favMov: 'fav', favSer: 'fav', favLive: 'fav' };
  function seriesKeyOf(ref) {
    var it = ref && ref.item; if (!it) return '';
    return it._sr && it._sr.series_id != null ? 'id:' + it._sr.series_id : 'name:' + String(it._series || '');
  }
  // Removes a movie, a whole show (every episode) or a live channel from Recently Watched.
  function removeRecent(x) {
    if (!x) return;
    if (x.kind === 'live') {
      var sid = String(x.ch.stream_id);
      save('recentLive.' + acct(), recentLive().filter(function (y) { return String(y.ch.stream_id) !== sid; }));
      return;
    }
    var r = x.r || x, rs = resumes();
    if (r.ref && r.ref.type === 'episode') {
      var sk = seriesKeyOf(r.ref);
      Object.keys(rs).forEach(function (k) { if (rs[k].ref && rs[k].ref.type === 'episode' && seriesKeyOf(rs[k].ref) === sk) delete rs[k]; });
      save('resume.' + acct(), rs);
    } else setResume(r.key, null);
  }
  function inRecent(x) { return !!x && (x.kind === 'live' || !!(x.r || x).key); }
  // What a card stands for: { recent: entry, fav: [kind, item], title }.
  function rmTarget(el) {
    var l = el.getAttribute('data-l'), list = S.lists[l], i = +el.getAttribute('data-i'), x = list && list[i];
    if (!x || !RM_LISTS[l]) return null;
    if (RM_LISTS[l] === 'recent') {
      var fk = x.kind === 'live' ? ['live', x.ch] : x.r && x.r.ref ? (x.r.ref.type === 'movie' ? ['movie', x.r.ref.item] : x.r.ref.item && x.r.ref.item._sr ? ['series', x.r.ref.item._sr] : null) : null;
      return { recent: x, fav: fk && isFav(fk[0], fk[1]) ? fk : null, title: x.kind === 'live' ? x.ch.name : (x.r.ref && x.r.ref.type === 'episode' ? (x.r.ref.item._series || x.r.title) : x.r.title) };
    }
    var kind = l === 'favLive' ? 'live' : l === 'favSer' ? 'series' : l === 'favMov' ? 'movie' : (el.getAttribute('data-k') === 'series' ? 'series' : 'movie');
    var rec = null;
    recentlyPlayed().forEach(function (y) {
      if (rec) return;
      if (kind === 'live' && y.kind === 'live' && String(y.ch.stream_id) === String(x.stream_id)) rec = y;
      if (kind === 'movie' && y.r && y.r.key === 'm:' + x.stream_id) rec = y;
      if (kind === 'series' && y.r && y.r.ref && y.r.ref.item && y.r.ref.item._sr && String(y.r.ref.item._sr.series_id) === String(x.series_id)) rec = y;
    });
    return { recent: rec, fav: [kind, x], title: cleanTitle(x.name).title, ulist: (S.ulMeta && S.ulMeta[l]) || null };
  }
  function refreshAfterRemove() {
    var v = S.view, ae = document.activeElement, l = ae && ae.getAttribute && ae.getAttribute('data-l'), i = ae && ae.getAttribute && +ae.getAttribute('data-i');
    if (v === 'mylist') viewMyList(); else if (v === 'home') go('home'); else return;
    setTimeout(function () {
      var same = l && ($('[data-l="' + l + '"][data-i="' + i + '"]') || $('[data-l="' + l + '"][data-i="' + Math.max(0, i - 1) + '"]'));
      var f = same || $('#ml .f') || $('.navb[data-view="' + v + '"]'); if (f) f.focus();
    }, v === 'home' ? 400 : 30);
  }
  function openRemoveMenu(el) {
    var t = rmTarget(el); if (!t) return false;
    RM.cur = t;
    var opts = '';
    if (t.recent && inRecent(t.recent)) opts += '<button class="f btn white rm-opt" data-act="rmRecent">' + ICON.close + 'Remove from Recently Watched</button>';
    if (t.fav) opts += '<button class="f btn rm-opt" data-act="rmFav">' + ICON.close + esc(t.ulist ? arOr('Remove from ', 'إزالة من ') + t.ulist.name : t.fav[0] === 'live' ? arOr('Remove from your channels', 'إزالة من قنواتك') : arOr('Remove from My List', 'إزالة من قائمتي')) + '</button>';
    if (!opts) return false;
    openModal('<div class="mbody rm-menu"><h2>' + esc(t.title || '') + '</h2>' + opts + '<button class="f btn outline rm-opt" data-act="closeModal">Cancel</button></div>');
    focusFirst($('#mbox'));
    return true;
  }
  var RM = { cur: null, hold: null, edit: false };
  function askRemove(title, where, go) {
    confirmBox(arOr('Remove "' + title + '" from ' + where + '?', 'إزالة "' + title + '" من ' + where + '؟'), '', arOr('Remove', 'إزالة'), go);
  }
  ACT.rmRecent = function () {
    var t = RM.cur; closeModal(true); if (!t) return;
    askRemove(t.title, arOr('Recently Watched', 'المشاهدة مؤخراً'), function () { removeRecent(t.recent); toast('Removed from Recently Watched'); refreshAfterRemove(); });
  };
  ACT.rmFav = function () {
    var t = RM.cur; closeModal(true); if (!t || !t.fav) return;
    askRemove(t.title, t.ulist ? t.ulist.name : listName(t.fav[0]), function () {
      if (t.ulist) { ulistToggle(t.ulist.id, t.fav[0], t.fav[1]); toast(arOr('Removed from ', 'أُزيل من ') + t.ulist.name); }
      else if (isFav(t.fav[0], t.fav[1])) toggleFav(t.fav[0], t.fav[1]);
      refreshAfterRemove();
    });
  };
  // My List page, Edit mode: OK on any title removes it (from Recently Watched or My List, depending on the section).
  ACT.mlEdit = function () { RM.edit = !RM.edit; viewMyList(); var b = $('[data-act="mlEdit"]'); if (b) b.focus(); };
  ACT.rmItem = function (el) {
    var t = rmTarget(el); if (!t) return;
    var l = el.getAttribute('data-l'), recent = RM_LISTS[l] === 'recent';
    askRemove(t.title, recent ? arOr('Recently Watched', 'المشاهدة مؤخراً') : t.ulist ? t.ulist.name : listName(t.fav && t.fav[0]), function () {
      if (recent) { removeRecent(t.recent); toast('Removed from Recently Watched'); }
      else if (t.ulist) ulistToggle(t.ulist.id, t.fav[0], t.fav[1]);
      else if (t.fav && isFav(t.fav[0], t.fav[1])) toggleFav(t.fav[0], t.fav[1]);
      refreshAfterRemove();
    });
  };
  // From a movie or show page.
  ACT.rmResumeTitle = function (el) {
    var x = S.lists.modal && S.lists.modal[0]; if (!x) return;
    if (x.series_id != null) {
      var rs = resumes(); Object.keys(rs).forEach(function (k) { var it = rs[k].ref && rs[k].ref.item; if (rs[k].ref && rs[k].ref.type === 'episode' && it && it._sr && String(it._sr.series_id) === String(x.series_id)) delete rs[k]; });
      save('resume.' + acct(), rs);
    } else setResume('m:' + x.stream_id, null);
    toast('Removed from Recently Watched');
    el.parentNode.removeChild(el);
    var b = $('#mbox .bb-btns .f'); if (b) b.focus();
  };
  function hasResumeFor(x) {
    if (!x) return false;
    var rs = resumes();
    if (x.series_id == null) return !!rs['m:' + x.stream_id];
    return Object.keys(rs).some(function (k) { var it = rs[k].ref && rs[k].ref.item; return rs[k].ref && rs[k].ref.type === 'episode' && it && it._sr && String(it._sr.series_id) === String(x.series_id); });
  }
  function rmResumeBtn(x) { return hasResumeFor(x) ? '<button class="f btn" data-act="rmResumeTitle" title="Remove from Recently Watched">' + ICON.close + 'Remove from Recently Watched</button>' : ''; }

  ACT.rpPlay = function (el, list, i) {
    var x = list[i];
    if (x.kind === 'live') {
      var chans = list.filter(function (y) { return y.kind === 'live'; }).map(function (y) { return y.ch; });
      openPlayer({ kind: 'live', list: chans, i: chans.indexOf(x.ch) });
    } else resumeEntry(x.r);
  };

  /* Top 10: what's trending this week (TMDB) that your provider actually has, otherwise its best-rated new arrivals. */
  function allowedCatIds(kind) {
    return api(kind === 'series' ? 'get_series_categories' : kind === 'live' ? 'get_live_categories' : 'get_vod_categories').then(function (c) {
      var ids = {}; kidsCats(arr(c)).forEach(function (x) { ids[String(x.category_id)] = 1; }); return ids;
    });
  }
  function top10(kind) {
    var isS = kind === 'series', key = 'top10:' + kind + (isKids() ? ':kids' : '');
    if (S.cache[key]) return Promise.resolve(S.cache[key]);
    var lib = api(isS ? 'get_series' : 'get_vod_streams').then(arr);
    if (isKids()) lib = Promise.all([lib, allowedCatIds(kind)]).then(function (r) { return r[0].filter(function (m) { return r[1][String(m.category_id)]; }); });
    var trend = TM.key() && !isKids() ? TM.get('trending/' + (isS ? 'tv' : 'movie') + '/week').then(function (d) { return (d && d.results) || []; }).catch(function () { return []; }) : Promise.resolve([]);
    return Promise.all([lib, trend]).then(function (r) {
      var all = r[0], out = [], used = {};
      if (r[1].length) {
        var idx = {};
        all.forEach(function (m) { var t = cleanTitle(m.name).title.toLowerCase(); if (!idx[t]) idx[t] = m; });
        r[1].forEach(function (t) { var m = idx[String(t.title || t.name || '').toLowerCase()]; if (m && out.length < 10 && !used[m.name]) { used[m.name] = 1; out.push(m); } });
      }
      if (out.length < 10) {
        sortItems(all, 2).slice(0, 400).sort(function (a, b) { return (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0); })
          .forEach(function (m) { if (out.length < 10 && !used[m.name]) { used[m.name] = 1; out.push(m); } });
      }
      S.cache[key] = out;
      return out;
    });
  }
  function top10Card(m, i, l, kind) {
    var k = kind === 'series' ? 'series' : 'movie', img = artPoster(k, m) || m.stream_icon || m.cover || m._art;
    return '<div class="f card t10' + (i >= 9 ? ' t10-2' : '') + '" tabindex="0" data-act="' + (k === 'series' ? 'openSeries' : 'openMovie') + '" data-l="' + l + '" data-i="' + i + '" data-k="' + k + '"' + (img ? '' : ' data-noart="1"') + '>' +
      '<span class="t10-n">' + (i + 1) + '</span><div class="poster"><div class="pph"><i></i><span>' + esc(cleanTitle(m.name).title) + '</span></div>' +
      (img ? '<img loading="lazy" src="' + esc(img) + '" alt="">' : '') + '</div></div>';
  }
  function top10Row(box, kind, title) {
    var tok = S.tok, ln = 't10' + kind;
    box.insertAdjacentHTML('beforeend', '<section class="hrow t10row"><h2><span class="rowlink">' + esc(title) + '</span></h2><div class="hscroll">' + skeleton(6) + '</div></section>');
    var sec = box.lastElementChild;
    setTimeout(function () {
      top10(kind).then(function (list) {
        if (tok !== S.tok) return;
        if (list.length < 3) { if (sec.parentNode) sec.parentNode.removeChild(sec); return; }
        S.lists[ln] = list;
        $('.hscroll', sec).innerHTML = list.map(function (m, i) { return top10Card(m, i, ln, kind); }).join('');
        artObserve(sec);
      }, function () { if (sec.parentNode) sec.parentNode.removeChild(sec); });
    }, 600);
  }
  /* ---------- Genre rows, "Because you watched" and "Similar to" ----------
     Providers' categories ("ENGLISH VOD 26") say nothing about what's inside, so rows are built from real genres:
     TMDB lists the titles in each genre (and by original language), and only those your provider actually has are
     shown, matched by title and year. Every title shows once per page (first row wins). Kids get kids-only genres. */
  /* Rows like Netflix and Shahid: each main genre, then its most important subgenres. [id, name, spec]:
     g = genres that must all match ("28,35"), any = any of these genres ("28|12"), kw = a TMDB keyword (looked up by name),
     co = a studio (looked up by name), lang = original language, cert = US age rating (movies: "G" or "lte:PG"),
     not = genres to leave out. No region rows (Arabic, Turkish, Bollywood…) and never the provider's category names. */
  var GENRES = {
    movie: [
      ['new', 'New on ' + APP + ''],
      ['act', 'Action & Adventure', { any: '28|12', not: '16,10751' }], ['actcom', 'Action Comedies', { g: '28,35' }], ['actthr', 'Action Thrillers', { g: '28,53' }],
      ['martial', 'Martial Arts Movies', { kw: 'martial arts' }], ['spy', 'Spy Action & Adventure', { g: '28', kw: 'spy' }],
      ['com', 'Comedies', { g: '35', not: '16,10751' }], ['romcom', 'Romantic Comedies', { g: '35,10749' }], ['darkcom', 'Dark Comedies', { kw: 'dark comedy' }],
      ['standup', 'Stand-up Comedy', { kw: 'stand-up comedy' }],
      ['dra', 'Dramas', { g: '18' }], ['crimedra', 'Crime Dramas', { g: '18,80' }], ['truedra', 'Dramas based on Real Life', { g: '18', kw: 'based on true story' }],
      ['romdra', 'Romantic Dramas', { g: '18,10749' }], ['sportdra', 'Sports Dramas', { g: '18', kw: 'sports' }], ['period', 'Period Pieces', { g: '18,36' }],
      ['thr', 'Thrillers & Crime', { any: '53|80' }], ['psythr', 'Psychological Thrillers', { kw: 'psychological thriller' }], ['mys', 'Mystery', { g: '9648' }],
      ['gang', 'Gangster Movies', { kw: 'gangster' }], ['scithr', 'Sci-Fi Thrillers', { g: '878,53' }],
      ['hor', 'Horror', { g: '27' }], ['suphor', 'Supernatural Horror Movies', { g: '27', kw: 'supernatural' }], ['zombie', 'Zombie Horror Movies', { kw: 'zombie' }],
      ['slasher', 'Slasher and Serial Killer Movies', { g: '27', kw: 'slasher' }], ['monster', 'Monster Movies', { g: '27', kw: 'monster' }],
      ['scifi', 'Sci-Fi & Fantasy', { any: '878|14', not: '16,10751' }], ['alien', 'Alien Sci-Fi', { g: '878', kw: 'alien' }], ['fantasy', 'Fantasy Movies', { g: '14', not: '16,10751' }],
      ['sciadv', 'Sci-Fi Adventure', { g: '878,12', not: '16,10751' }],
      ['rom', 'Romance', { g: '10749' }],
      ['anim', 'Anime & Animation', { g: '16' }], ['animefeat', 'Anime Features', { g: '16', lang: 'ja' }], ['animal', 'Animal Tales', { g: '16', kw: 'animal' }],
      ['doc', 'Documentaries', { g: '99' }], ['crimedoc', 'Crime Documentaries', { g: '99,80' }], ['musicdoc', 'Music & Concert Documentaries', { g: '99,10402' }],
      ['histdoc', 'Historical Documentaries', { g: '99,36' }],
      ['fam', 'Kids & Family', { g: '10751' }],
      ['musical', 'Musicals', { g: '10402', not: '99' }], ['western', 'Westerns', { g: '37' }], ['sports', 'Sports Movies', { kw: 'sports' }], ['war', 'Military & War', { g: '10752' }]
    ],
    tv: [
      ['new', 'New on ' + APP + ''],
      ['dra', 'TV Dramas', { g: '18' }], ['crime', 'Crime TV Shows', { g: '80' }], ['com', 'TV Comedies', { g: '35', not: '16' }],
      ['act', 'Action & Adventure Shows', { g: '10759' }], ['scifi', 'Sci-Fi & Fantasy Shows', { g: '10765' }], ['mys', 'Mystery Shows', { g: '9648' }],
      ['teen', 'Teen TV Shows', { g: '18', kw: 'high school' }], ['anime', 'Anime Series', { g: '16', lang: 'ja' }], ['adultanim', 'Adult Animation', { g: '16', not: '10762,10751', kw: 'adult animation' }],
      ['doc', 'Docuseries', { g: '99' }], ['crimedoc', 'True Crime', { g: '99,80' }], ['reality', 'Reality TV', { g: '10764' }], ['war', 'War & Politics', { g: '10768' }]
    ]
  };
  var KIDS_GENRES = {
    movie: [
      ['new', 'New for Kids'],
      ['fam', 'Children & Family Movies', { g: '10751' }], ['feat', 'Family Features', { g: '10751', cert: 'G' }],
      ['age2', 'Movies for ages 2 to 4', { g: '16,10751', cert: 'G' }], ['age5', 'Movies for ages 5 to 7', { g: '10751', cert: 'G', not: '16' }],
      ['age8', 'Movies for ages 8 to 10', { g: '10751,12', cert: 'lte:PG' }], ['age11', 'Movies for ages 11 to 12', { any: '14|878', g: '10751', cert: 'lte:PG' }],
      ['animal', 'Animal Tales', { g: '10751', kw: 'animal' }], ['famadv', 'Family Adventures', { g: '10751,12' }], ['famanim', 'Family Animation', { g: '10751,16' }],
      ['famcom', 'Family Comedies', { g: '10751,35' }], ['famsci', 'Family Sci-Fi & Fantasy', { g: '10751', any: '14|878' }], ['music', 'Kids Music', { g: '10751,10402' }],
      ['books', 'Movies based on children\'s books', { g: '10751', kw: 'based on children\'s book' }], ['edu', 'Education for Kids', { g: '99,10751' }],
      ['disney', 'Disney', { co: 'Walt Disney Pictures|Walt Disney Animation Studios|Pixar' }], ['disneyanim', 'Disney & Pixar Animation', { co: 'Walt Disney Animation Studios|Pixar', g: '16' }],
      ['disneymus', 'Disney Musicals', { co: 'Walt Disney Pictures|Walt Disney Animation Studios|Pixar', g: '10402' }]
    ],
    tv: [
      ['new', 'New for Kids'],
      ['kidstv', 'Kids\' TV', { g: '10762' }], ['cartoons', 'TV Cartoons', { g: '16', any: '10762|10751' }], ['famtv', 'Family TV', { g: '10751' }],
      ['teen', 'Teen TV Shows', { any: '10762|10751', kw: 'teenager' }], ['animekids', 'Anime for Kids', { g: '16', lang: 'ja', any: '10762|10751' }],
      ['edutv', 'Education for Kids', { g: '99', any: '10762|10751' }]
    ]
  };
  // Keyword and studio names -> TMDB ids, looked up once and remembered.
  var TM_IDS = load('pk.tmIds', {});
  function tmId(type, name) {
    var k = type + ':' + name;
    if (TM_IDS[k] !== undefined) return Promise.resolve(TM_IDS[k]);
    return tmQueued('search/' + type, '&query=' + enc(name), 'en-US').then(function (d) {
      var l = (d && d.results) || [], n = name.toLowerCase();
      var hit = l.filter(function (x) { return String(x.name || '').toLowerCase() === n; })[0] || l[0];
      TM_IDS[k] = hit ? hit.id : 0; save('pk.tmIds', TM_IDS);
      return TM_IDS[k];
    }, function () { return 0; });
  }
  // TMDB turns away bursts, so these lookups go 4 at a time (and are remembered in TM.mem).
  var TMQ = { q: [], n: 0 };
  function tmQueued(path, params, lang) {
    return new Promise(function (ok, bad) {
      TMQ.q.push(function () { return TM.get(path, params, lang).then(ok, bad); });
      tmPump();
    });
  }
  function tmPump() {
    while (TMQ.n < 4 && TMQ.q.length) {
      var job = TMQ.q.shift(); TMQ.n++;
      job().catch(function () {}).then(function () { TMQ.n--; setTimeout(tmPump, 30); });
    }
  }
  function genreList(kind) { return (isKids() ? KIDS_GENRES : GENRES)[kind === 'series' || kind === 'tv' ? 'tv' : 'movie']; }
  function tmKind(kind) { return kind === 'series' || kind === 'tv' ? 'tv' : 'movie'; }
  // The provider's library, indexed by normalised title (kids profiles: only their allowed titles).
  function libIndex(kind) {
    var tk = tmKind(kind), key = 'idx:' + tk + (isKids() ? ':k' : '');
    if (S.cache[key]) return Promise.resolve(S.cache[key]);
    return api(tk === 'tv' ? 'get_series' : 'get_vod_streams').then(function (l) {
      var idx = {}, list = arr(l);
      list.forEach(function (m) { var k = normT(m.name); if (k) (idx[k] = idx[k] || []).push(m); });
      return (S.cache[key] = { list: list, idx: idx });
    });
  }
  // The provider's copy of a TMDB title (same name, same year when both are known; one with a picture preferred).
  function libMatch(ix, t) {
    var y = +String(t.release_date || t.first_air_date || '').slice(0, 4) || 0;
    var names = [t.title, t.name, t.original_title, t.original_name].filter(Boolean);
    for (var i = 0; i < names.length; i++) {
      var c = ix.idx[normT(names[i])]; if (!c) continue;
      var ok = c.filter(function (m) { var my = +cleanTitle(m.name).year; return !my || !y || Math.abs(my - y) <= 1; });
      if (ok.length) return ok.sort(function (a, b) { return (b.stream_icon || b.cover ? 1 : 0) - (a.stream_icon || a.cover ? 1 : 0); })[0];
    }
    return null;
  }
  // TMDB "discover" requests for one row (popular titles, plus the well-known classics), from the row's recipe.
  function discoverReqs(tk, id) {
    var spec = typeof id === 'number' ? { g: String(id) } : null;   // a plain TMDB genre number ("Because you watched" fill-up)
    if (!spec) genreList(tk).forEach(function (g) { if (String(g[0]) === String(id)) spec = g[2]; });
    if (!spec) return Promise.resolve([]);
    var kids = isKids();
    // Several studios ("A|B|C") = any of them.
    var coIds = spec.co ? Promise.all(spec.co.split('|').map(function (n) { return tmId('company', n); })).then(function (l) { return l.filter(Boolean).join('|'); }) : 0;
    return Promise.all([spec.kw ? tmId('keyword', spec.kw) : 0, coIds]).then(function (ids) {
      if ((spec.kw && !ids[0]) || (spec.co && !ids[1])) return [];
      // Genre filters: "g" must all match, "any" is one-of. Both together = one request per option ("g,option").
      var gsets = spec.g && spec.any ? spec.any.split('|').map(function (a) { return spec.g + ',' + a; }) : [spec.any || spec.g || ''];
      var x = '';
      if (ids[0]) x += '&with_keywords=' + ids[0];
      if (ids[1]) x += '&with_companies=' + ids[1];
      if (spec.lang) x += '&with_original_language=' + spec.lang;
      var without = [spec.not || ''];
      if (kids) without.push(tk === 'movie' ? '27,80,53,10752,10749' : '80,27,53,10768,10764,9648');
      without = without.filter(Boolean).join(',');
      if (without) x += '&without_genres=' + without;
      if (tk === 'movie' && (spec.cert || kids)) {
        var c = spec.cert || 'lte:PG';
        x += '&certification_country=US' + (/^lte:/.test(c) ? '&certification.lte=' + c.slice(4) : '&certification=' + c);
      }
      var q = [], base = 'discover/' + tk, pop = gsets.length > 1 ? 2 : 4;
      gsets.forEach(function (gs) {
        var y = (gs ? '&with_genres=' + gs : '') + x;
        for (var i = 1; i <= pop; i++) q.push([base, '&sort_by=popularity.desc&vote_count.gte=' + (kids ? 10 : 30) + y + '&page=' + i]);
        q.push([base, '&sort_by=vote_count.desc' + y + '&page=1']);
        if (gsets.length === 1) q.push([base, '&sort_by=vote_count.desc' + y + '&page=2']);
      });
      return q;
    });
  }
  // Remembered per page so a title shows in only one row.
  function pageSeen() { if (S.seenTok !== S.tok) { S.seenTok = S.tok; S.seen = {}; } return S.seen; }
  // Up to max titles not shown in another row yet (only the ones shown are claimed).
  function takeUnseen(list, max) {
    var seen = pageSeen(), out = [];
    max = max || rowMax();
    for (var i = 0; i < list.length && out.length < max; i++) {
      var m = list[i], k = (m.series_id != null ? 's' + m.series_id : 'm' + m.stream_id);
      if (!seen[k]) { seen[k] = 1; out.push(m); }
    }
    return out;
  }
  function attachArt(m, t) { if (!m.stream_icon && !m.cover && !m._art && t && t.poster_path) m._art = TM.img(t.poster_path, IS_TV || isLite() ? 'w185' : 'w342'); return m; }
  function genreItems(kind, g) {
    var tk = tmKind(kind), ck = 'gr:' + tk + ':' + g + (isKids() ? ':k' : '');
    if (S.cache[ck]) return Promise.resolve(S.cache[ck]);
    return libIndex(tk).then(function (ix) {
      if (g === 'new') return sortItems(ix.list, 2).slice(0, 40);
      if (!TM.key()) return [];
      return discoverReqs(tk, g).then(function (reqs) { return Promise.all(reqs.map(function (r) {
        return tmQueued(r[0], r[1], 'en-US').then(function (d) { return (d && d.results) || []; }, function () { return []; });
      })); }).then(function (pages) {
        var out = [], had = {};
        pages.forEach(function (pg) { pg.forEach(function (t) {
          var m = libMatch(ix, t); if (!m) return;
          var k = m.series_id != null ? 's' + m.series_id : 'm' + m.stream_id; if (had[k]) return; had[k] = 1;
          out.push(attachArt(m, t));
        }); });
        return out;
      });
    }).then(function (l) { S.cache[ck] = l; return l; });
  }
  // "Because you watched X" (TMDB recommendations) and "Similar to Y" (TMDB similar), from your own history and My List.
  function recoSeeds(kind) {
    var tk = tmKind(kind), seeds = [], seen = {};
    var rs = resumes();
    Object.keys(rs).map(function (k) { return rs[k]; }).sort(function (a, b) { return b.at - a.at; }).forEach(function (r) {
      if (!r.ref) return;
      var it = r.ref.item || {}, isTv = r.ref.type === 'episode', name = isTv ? ((it._sr && it._sr.name) || it._series) : (it.name || r.title);
      if (!name || (isTv ? 'tv' : 'movie') !== tk && kind !== 'home' || seen[normT(name)]) return;
      seen[normT(name)] = 1; seeds.push({ kind: isTv ? 'tv' : 'movie', name: name, from: 'watched' });
    });
    favs().forEach(function (f) {
      if (f.kind === 'live') return;
      var k = f.kind === 'series' ? 'tv' : 'movie', name = f.item && f.item.name;
      if (!name || (k !== tk && kind !== 'home') || seen[normT(name)]) return;
      seen[normT(name)] = 1; seeds.push({ kind: k, name: name, from: 'list' });
    });
    return seeds;
  }
  function recoItems(seed, how) {
    var ck = 'reco:' + how + ':' + seed.kind + ':' + seed.name + (isKids() ? ':k' : '');
    if (S.cache[ck]) return Promise.resolve(S.cache[ck]);
    if (!TM.key()) return Promise.resolve([]);
    return Promise.all([TM.search(seed.kind, seed.name), libIndex(seed.kind)]).then(function (r) {
      var t = r[0], ix = r[1]; if (!t) return [];
      // 1) TMDB's own picks (recommendations or similar, plus the other one), if your provider has them.
      var other = how === 'similar' ? 'recommendations' : 'similar';
      var reqs = [[how, 1], [how, 2], [other, 1]].map(function (q) { return tmQueued(seed.kind + '/' + t.id + '/' + q[0], '&page=' + q[1], 'en-US').then(function (d) { return (d && d.results) || []; }, function () { return []; }); });
      return Promise.all(reqs).then(function (pages) {
        var out = [], had = {}, me = normT(seed.name);
        var add = function (m, x) {
          var k = m.series_id != null ? 's' + m.series_id : 'm' + m.stream_id; if (had[k] || normT(m.name) === me) return; had[k] = 1;
          out.push(x ? attachArt(m, x) : m);
        };
        pages.forEach(function (pg) { pg.forEach(function (x) {
          if (isKids() && !kidsFamilyOk(x)) return;
          var m = libMatch(ix, x); if (m) add(m, x);
        }); });
        if (out.length >= 8) return out;
        // 2) Fill up with your provider's titles that share the most genres with it (most shared first).
        var gs = (t.genre_ids || []).slice(0, 3);
        if (!gs.length) return out;
        return Promise.all(gs.map(function (g) { return genreItems(seed.kind, g).catch(function () { return []; }); })).then(function (lists) {
          var score = {}, items = {}, order = [];
          lists.forEach(function (l) { l.forEach(function (m, i) {
            var k = m.series_id != null ? 's' + m.series_id : 'm' + m.stream_id;
            if (!items[k]) { items[k] = m; order.push(k); score[k] = 0; }
            score[k] += 10 - Math.min(9, i / 4);   // more shared genres (and higher in each genre) first
          }); });
          order.sort(function (a, b) { return score[b] - score[a]; }).forEach(function (k) { add(items[k]); });
          return out;
        });
      });
    }).catch(function () { return []; }).then(function (l) { S.cache[ck] = l; return l; });
  }
  // A row whose titles arrive later; removed if fewer than 3 titles turn up.
  function asyncRow(box, title, loader, kind, before) {
    var tok = S.tok, ln = 'ar' + (S.arN = (S.arN || 0) + 1) + '_' + tok;
    var html = '<section class="hrow"><h2><span class="rowlink">' + esc(title) + '</span></h2><div class="hscroll">' + skeleton(6) + '</div></section>';
    if (before && before.parentNode) before.insertAdjacentHTML('beforebegin', html); else box.insertAdjacentHTML('beforeend', html);
    var sec = before && before.parentNode ? before.previousElementSibling : box.lastElementChild;
    loader().then(function (list) {
      if (tok !== S.tok) return;
      list = takeUnseen(list);
      if (list.length < 3) { if (sec.parentNode) sec.parentNode.removeChild(sec); return; }
      S.lists[ln] = list;
      whenIdle(function () {
        if (tok !== S.tok || !sec.parentNode) return;
        $('.hscroll', sec).innerHTML = list.map(function (m, i) { return posterCard(m, i, ln, m.series_id != null ? 'series' : 'movies'); }).join('');
        artObserve(sec);
      });
    }, function () { if (sec.parentNode) sec.parentNode.removeChild(sec); });
    return sec;
  }
  /* ---------- Airing schedule: new episodes this week of shows your provider has ----------
     Anime: AniList's public airing schedule (one paged request, no key). Everything else: TVMaze's free daily TV guides
     (streaming worldwide + US, UK and Korean TV), one request per day. Both are matched against your provider's shows,
     so only shows you actually have appear. Only the matches are remembered (6 hours, per account and kids/grown-up). */
  var SCHED_TV = ['web', 'US', 'GB', 'KR'];
  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function dayStart(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
  // The provider's show for these names (any of them), same year when both are known.
  function schedMatch(ix, names, year) {
    for (var i = 0; i < names.length; i++) {
      var c = ix.idx[normT(names[i] || '')]; if (!c) continue;
      var ok = c.filter(function (m) { var y = +cleanTitle(m.name).year; return !y || !year || Math.abs(y - year) <= 1; });
      if (ok.length) return ok.sort(function (a, b) { return (b.cover ? 1 : 0) - (a.cover ? 1 : 0); })[0];
    }
    return null;
  }
  function schedAnime(from, to) {
    var q = 'query($p:Int,$a:Int,$b:Int){Page(page:$p,perPage:50){pageInfo{hasNextPage} airingSchedules(airingAt_greater:$a,airingAt_lesser:$b,sort:TIME){episode airingAt media{seasonYear isAdult title{romaji english} synonyms}}}}';
    var out = [];
    var page = function (p) {
      return withTimeout(anilist(q, { p: p, a: Math.floor(from / 1000), b: Math.floor(to / 1000) }), 15000, null).then(function (d) {
        var pg = d && d.Page; if (!pg) return out;
        (pg.airingSchedules || []).forEach(function (s) {
          var m = s.media; if (!m || m.isAdult) return;
          out.push({ names: [m.title.english, m.title.romaji].concat(m.synonyms || []), year: m.seasonYear || 0, s: 0, e: s.episode, t: s.airingAt * 1000, anime: true });
        });
        return pg.pageInfo && pg.pageInfo.hasNextPage && p < 8 ? page(p + 1) : out;
      }, function () { return out; });
    };
    return page(1);
  }
  function schedTv(from, days) {
    var reqs = [];
    for (var i = 0; i < days; i++) {
      var day = ymd(new Date(from + i * 864e5 + 36e5));
      SCHED_TV.forEach(function (c) {
        var url = c === 'web' ? 'https://api.tvmaze.com/schedule/web?date=' + day : 'https://api.tvmaze.com/schedule?country=' + c + '&date=' + day;
        reqs.push(qMaze(function () { return fetchJson(url, 20000); }).then(function (l) {
          return arr(l).map(function (x) {
            var sh = x.show || (x._embedded && x._embedded.show); if (!sh || !x.airstamp) return null;
            return { names: [sh.name], year: +String(sh.premiered || '').slice(0, 4) || 0, s: +x.season || 0, e: +x.number || 0, t: Date.parse(x.airstamp) };
          }).filter(Boolean);
        }, function () { return []; }));
      });
    }
    return Promise.all(reqs).then(function (ls) { return [].concat.apply([], ls); });
  }
  // Resolves to [{ m: provider show, s, e, n: how many episodes that day, t: time (ms), anime }], soonest first.
  function airingSoon() {
    var ck = 'sched.' + acctBase() + (isKids() ? ':k' : ''), c = pkCache(ck, 0.25);
    if (S.schedP && S.schedP.k === ck) return S.schedP.p;
    var from = dayStart(Date.now()), to = from + 7 * 864e5;
    var done = libIndex('tv').then(function (ix) {
      var bySid = {}; ix.list.forEach(function (m) { bySid[String(m.series_id)] = m; });
      if (c) return c.map(function (x) { var m = bySid[x.sid]; return m ? { m: m, s: x.s, e: x.e, n: x.n, t: x.t, anime: x.a } : null; }).filter(Boolean);
      return Promise.all([schedAnime(from, to), schedTv(from, 7)]).then(function (r) {
        var groups = {}, list = [];
        r[0].concat(r[1]).forEach(function (x) {
          if (!x.t || x.t < from || x.t >= to) return;
          var m = schedMatch(ix, x.names, x.year); if (!m) return;
          // One entry per show per day ("E1–E8" when a whole season comes out at once).
          var k = m.series_id + '|' + ymd(new Date(x.t)), g = groups[k];
          if (!g) { g = groups[k] = { m: m, s: x.s, e: x.e, n: 1, t: x.t, anime: !!x.anime }; list.push(g); }
          else if (x.e && x.e !== g.e && (!x.s || x.s === g.s)) { g.n++; if (x.e < g.e) { g.e = x.e; g.t = Math.min(g.t, x.t); } }
        });
        list.sort(function (a, b) { return a.t - b.t; });
        pkStore(ck, list.map(function (g) { return { sid: String(g.m.series_id), s: g.s, e: g.e, n: g.n, t: g.t, a: g.anime ? 1 : 0 }; }));
        return list;
      });
    }).catch(function () { return []; });
    var entry = S.schedP = { k: ck, p: done };
    done.then(function () { setTimeout(function () { if (S.schedP === entry) S.schedP = null; }, 6 * 36e5); });
    return done;
  }
  // Built-in Arabic for text made of several pieces (the page translator only handles whole phrases).
  /* Arabic speaks to the viewer as a man or a woman (each profile's "gender" setting, Language page).
     arG(en, man, woman) for text written both ways; anything else in Arabic gets its common
     commands and "you" words switched to the feminine form by AR_FEM. */
  var AR_FEM = [['اضغط', 'اضغطي'], ['اختر', 'اختاري'], ['استخدم', 'استخدمي'], ['حاول', 'حاولي'], ['ابحث', 'ابحثي'], ['شغّل', 'شغّلي'],
    ['جرّب', 'جرّبي'], ['اكتب', 'اكتبي'], ['افتح', 'افتحي'], ['افتحه', 'افتحيه'], ['خصّص', 'خصّصي'], ['أضف', 'أضيفي'], ['سجّل', 'سجّلي'],
    ['الصق', 'الصقي'], ['استكشف', 'استكشفي'], ['أعد', 'أعيدي'], ['وصّل', 'وصّلي'], ['وصّلها', 'وصّليها'], ['ارجع', 'ارجعي'], ['انتظر', 'انتظري'],
    ['أدخل', 'أدخلي'], ['اذهب', 'اذهبي'], ['امسح', 'امسحي'], ['احفظ', 'احفظي'], ['غيّر', 'غيّري'], ['تحقق', 'تحققي'], ['شاهد', 'شاهدي'],
    ['تعال', 'تعالي'], ['متأكداً', 'متأكدة'], ['هل تريد', 'هل تريدين'], ['تريدها', 'تريدينها'], ['تشاهدها', 'تشاهدينها'], ['تشاهد باسم', 'تشاهدين باسم'],
    ['تواجه', 'تواجهين'], ['تكتبه', 'تكتبينه'], ['فلن تحتاج', 'فلن تحتاجي'], ['ستحتاج', 'ستحتاجين'], ['تبي', 'تبين'], ['أنت', 'أنتِ']];
  var AR_FEM_RX = null;
  function arFem() { return CFG.lang === 'ar' && setting('gender') === 'f'; }
  function gFem(s) {
    if (!s || typeof s !== 'string' || !arFem()) return s;
    if (!AR_FEM_RX) AR_FEM_RX = AR_FEM.map(function (p) { return [new RegExp('(^|[^\\u0621-\\u063A\\u0641-\\u0652\\u0670])([وف]?)' + p[0] + '(?=$|[^\\u0621-\\u063A\\u0641-\\u0652\\u0670])', 'g'), '$1$2' + p[1]]; });
    for (var i = 0; i < AR_FEM_RX.length; i++) s = s.replace(AR_FEM_RX[i][0], AR_FEM_RX[i][1]);
    return s;
  }
  function arOr(en, ar) { return CFG.lang === 'ar' ? gFem(ar) : en; }
  function arG(en, man, woman) { return CFG.lang === 'ar' ? (arFem() ? woman : man) : en; }
  // "Today 9:00 PM", "Tomorrow 2:30 AM", "Sun 9:00 PM".
  function airDay(t) {
    var d0 = dayStart(Date.now()), dd = Math.round((dayStart(t) - d0) / 864e5), d = new Date(t);
    var days = arOr(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']);
    return dd === 0 ? arOr('Today', 'اليوم') : dd === 1 ? arOr('Tomorrow', 'غداً') : dd === -1 ? arOr('Yesterday', 'أمس') : days[d.getDay()];
  }
  function epLabel(g) {
    // Daily shows (news, talk shows) number seasons by year ("S2026:E230"): no episode label for those.
    if (g.s >= 1900) return '';
    var e = g.e ? 'E' + g.e + (g.n > 1 ? '–' + (g.e + g.n - 1) : '') : '';
    return (g.s ? 'S' + g.s + ':' : '') + e;
  }
  function schedSub(g) {
    var aired = g.t <= Date.now();
    return (aired ? arOr('New · ', 'جديد · ') : '') + airDay(g.t) + ' ' + clock12(new Date(g.t)) + (epLabel(g) ? ' · ' + epLabel(g) : '');
  }
  // The row on Home and TV Shows: the shows coming soonest (and today's new ones), with "Explore all" for the full week.
  function schedRow(box, before) {
    var tok = S.tok, ln = 'sch' + tok;
    var html = '<section class="hrow"><h2><button class="f rowlink" data-act="openCat" data-v="series" data-c="sched">New Episodes This Week<span class="explore">Explore all' + ICON.chevron + '</span></button></h2><div class="hscroll">' + skeleton(6) + '</div></section>';
    if (before && before.parentNode) before.insertAdjacentHTML('beforebegin', html); else box.insertAdjacentHTML('beforeend', html);
    var sec = before && before.parentNode ? before.previousElementSibling : box.lastElementChild;
    airingSoon().then(function (list) {
      if (tok !== S.tok) return;
      var now = Date.now(), seen = {}, l = [];
      // Aired in the last 24 hours first, then the next ones coming up; each show once.
      list.filter(function (g) { return g.t <= now && now - g.t < 864e5; }).concat(list.filter(function (g) { return g.t > now; })).forEach(function (g) {
        if (!seen[g.m.series_id]) { seen[g.m.series_id] = 1; l.push(g); }
      });
      l = l.slice(0, rowMax());
      if (l.length < 2) { if (sec.parentNode) sec.parentNode.removeChild(sec); return; }
      S.lists[ln] = l.map(function (g) { return g.m; });
      whenIdle(function () {
        if (tok !== S.tok || !sec.parentNode) return;
        $('.hscroll', sec).innerHTML = l.map(function (g, i) { return posterCard(g.m, i, ln, 'series', 0, schedSub(g)); }).join('');
        artObserve(sec);
      });
    });
    return sec;
  }
  // The full week, one section per day.
  function schedPage(body, tok) {
    body.innerHTML = '<div class="catpage"><div class="head"><h1>New Episodes This Week</h1><span class="count"></span></div><div id="schDays"><div class="loading">Loading the schedule…</div></div></div>';
    airingSoon().then(function (list) {
      if (tok !== S.tok) return;
      var box = $('#schDays'); if (!box) return;
      if (!list.length) { box.innerHTML = '<div class="empty">None of your provider\'s shows have new episodes this week.</div>'; return; }
      $('.count', body).textContent = list.length + arOr(list.length === 1 ? ' episode' : ' episodes', ' حلقة');
      var days = {}, order = [];
      list.forEach(function (g) { var k = dayStart(g.t); if (!days[k]) { days[k] = []; order.push(k); } days[k].push(g); });
      var html = '';
      order.forEach(function (k, di) {
        var ln = 'schd' + di + '_' + tok, gs = days[k];
        S.lists[ln] = gs.map(function (g) { return g.m; });
        var d = new Date(+k), dd = Math.round((+k - dayStart(Date.now())) / 864e5);
        html += '<h3 class="sec">' + esc(airDay(+k)) + (dd === 0 || dd === 1 ? '' : ' ' + d.getDate() + '/' + (d.getMonth() + 1)) + '</h3><div class="grid">' +
          gs.map(function (g, i) { return posterCard(g.m, i, ln, 'series', 0, clock12(new Date(g.t)) + (epLabel(g) ? ' · ' + epLabel(g) : '')); }).join('') + '</div>';
      });
      box.innerHTML = html;
      artObserve(box);
    });
  }
  /* ---------- Upcoming episodes, like IMDb (2.6, 2.7 …), with reminders ----------
     TVMaze has every episode with its exact air time (a UTC time stamp, so it's right in any time zone), title and
     description. The show is found by its IMDb id from TMDB (exact), else by name and year. Only recent and future
     episodes are remembered (6 hours). An episode your provider already has is never shown as upcoming. */
  function plainText(html) {
    if (!html) return '';
    try { return (new DOMParser().parseFromString(String(html), 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim(); }
    catch (e) { return String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }
  }
  function mazeShowEps(sr, t) {
    var imdb = t && t.external_ids && t.external_ids.imdb_id;
    var name = (t && t.name) || cleanTitle(sr.name).title, year = +String((t && t.first_air_date) || '').slice(0, 4) || +cleanTitle(sr.name).year || 0;
    var ck = 'tvm.' + (imdb || normT(name) + '|' + year), c = pkCache(ck, 0.25);
    if (c) return Promise.resolve(c.e || null);
    S.mzP = S.mzP || {};
    if (S.mzP[ck]) return S.mzP[ck];   // already being looked up (the next-episode line and the season list ask at once)
    var p, byImdb = imdb ? qMaze(function () { return fetchJson('https://api.tvmaze.com/lookup/shows?imdb=' + enc(imdb), 15000); }).catch(function () { return null; }) : Promise.resolve(null);
    p = byImdb.then(function (sh) {
      if (sh && sh.id) return sh;
      return qMaze(function () { return fetchJson('https://api.tvmaze.com/search/shows?q=' + enc(name), 15000); }).then(function (res) {
        return arr(res).map(function (r) { return r.show; }).filter(function (s) {
          var y = +String(s.premiered || '').slice(0, 4);
          return s && normT(s.name) === normT(name) && (!year || !y || Math.abs(y - year) <= 1);
        })[0] || null;
      });
    }).then(function (sh) {
      if (!sh) return null;
      return qMaze(function () { return fetchJson('https://api.tvmaze.com/shows/' + sh.id + '/episodes', 15000); }).then(function (l) {
        var keepFrom = Date.now() - 45 * 864e5;
        return arr(l).filter(function (e) { return e.number && e.season; }).map(function (e) {
          return { s: +e.season, e: +e.number, n: e.name || '', d: plainText(e.summary), t: e.airstamp ? Date.parse(e.airstamp) : 0 };
        }).filter(function (x) { return !x.t || x.t > keepFrom; });
      });
    }).then(function (eps) { pkStore(ck, { e: eps }); delete S.mzP[ck]; return eps; }, function () { delete S.mzP[ck]; return null; });
    return S.mzP[ck] = p;
  }
  // TVMaze sometimes names unannounced episodes just "TBA" or "Episode 6".
  function realEpName(n) { return n && !/^(tba|tbd|episode\s*\d+)$/i.test(n.trim()) ? n : ''; }
  // "Sun 9:00 PM" this week, else "Sat 12 Dec · 9:00 PM".
  function fullWhen(ms) {
    var dd = Math.round((dayStart(ms) - dayStart(Date.now())) / 864e5), d = new Date(ms);
    return dd >= 0 && dd <= 6 ? airDay(ms) + ' ' + clock12(d) : d.toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + clock12(d);
  }
  function epReminders() { return load('epRem', {}); }
  function epRemId(sid, x) { return 'tv:' + sid + ':' + x.s + ':' + x.e; }
  // One upcoming episode in the season list (pressing OK sets or removes its reminder).
  function upRow(x, i, sid) {
    var now = Date.now(), future = x.t > now, on = !!epReminders()[epRemId(sid, x)];
    var when = !x.t ? 'Date not announced yet' : future ? fullWhen(x.t) : 'Out now · not on ' + APP + ' yet';
    var name = realEpName(x.n) || 'Episode ' + x.e;
    return '<div class="f eprow up' + (future ? '' : ' out') + '" tabindex="0" data-act="epRemind" data-l="upEps" data-i="' + i + '"><div class="epn up-n">' + x.s + '.' + x.e + '</div>' +
      '<div class="eptext"><div class="eptop"><span class="ept">' + esc(name) + '</span><span class="epdur">' + esc(when) + '</span></div>' +
      '<div class="epd' + (x.d ? '' : ' none') + '">' + esc(x.d || 'Description unavailable') + '</div></div>' +
      (future ? '<span class="ep-bell' + (on ? ' on' : '') + '">' + (on ? ICON.bellOn : ICON.bell) + '<span>' + (on ? 'Reminder set' : 'Remind me') + '</span></span>' : '') + '</div>';
  }
  ACT.epRemind = function (el, list, i) {
    var x = list[i], m = S.upShow; if (!x || !m) return;
    if (!x.t) { toast('There\'s no air date for this episode yet.', 3500); return; }
    if (x.t <= Date.now()) { toast('It\'s out. Your provider usually adds new episodes within a day.', 4500); return; }
    var r = epReminders(), id = epRemId(m.sr.series_id, x);
    if (r[id]) { delete r[id]; toast('Reminder removed'); }
    else {
      r[id] = { sr: { series_id: m.sr.series_id, name: m.sr.name, cover: m.sr.cover || m.sr._art || '' }, show: m.title, s: x.s, e: x.e, n: realEpName(x.n), t: x.t, poster: m.poster || '' };
      toast('We\'ll let you know when ' + x.s + '.' + x.e + ' is out (' + fullWhen(x.t) + ')', 4500);
    }
    save('epRem', r);
    el.outerHTML = upRow(x, i, m.sr.series_id);
    var again = $('#epList [data-act="epRemind"][data-i="' + i + '"]'); if (again) again.focus();
  };
  // Episodes your provider has, as { season: { episode: 1 } }.
  function haveEps(eps) {
    var have = {};
    Object.keys(eps || {}).forEach(function (s) { arr(eps[s]).forEach(function (ep, i) { (have[+s] = have[+s] || {})[+(ep.episode_num || i + 1)] = 1; }); });
    return have;
  }
  // Recent and future episodes the provider doesn't have yet (soonest first).
  function upcomingFor(sr, t, have) {
    return mazeShowEps(sr, t).then(function (eps) {
      return arr(eps).filter(function (x) { return !(have[x.s] && have[x.s][x.e]); }).sort(function (a, b) { return a.s - b.s || a.e - b.e; });
    });
  }
  // A system notification too when Vulture TV is in the background (LG TV), so it shows over other apps.
  function sysToast(msg) {
    if (!IS_TV || typeof window.PalmServiceBridge === 'undefined') return;
    try {
      var b = new window.PalmServiceBridge(); b.onservicecallback = function () {};
      b.call('luna://com.webos.notification/createToast', JSON.stringify({ message: msg, sourceId: 'com.homebrew.vulturetv', onclick: { appId: 'com.homebrew.vulturetv' } }));
      NOTE._bridge = b;
    } catch (e) {}
  }
  function epNoteTick() {
    var r = epReminders(), now = Date.now(), changed = false;
    Object.keys(r).forEach(function (id) {
      var x = r[id];
      if (now > x.t + 2 * 864e5) { delete r[id]; changed = true; return; }
      if (!x.done && now >= x.t) { x.done = 1; changed = true; notifyEp(x); }
    });
    if (changed) save('epRem', r);
  }
  function notifyEp(x) {
    var id = 'n' + Date.now() + Math.floor(Math.random() * 1000), line = x.s + '.' + x.e + (x.n ? ' · ' + x.n : '');
    NOTE[id] = { ep: x };
    $('#notes').insertAdjacentHTML('beforeend', '<div class="note" id="' + id + '">' + (x.poster ? '<div class="note-logos"><img class="note-poster" src="' + esc(x.poster) + '" alt=""></div>' : '') +
      '<div class="note-text"><div class="note-k">' + ICON.bell + 'New episode out now</div><b>' + esc(x.show) + '</b><span>' + esc(line) + '</span>' +
      '<div class="note-btns"><button class="f btn white" data-act="noteShow" data-n="' + id + '">Open Show</button><button class="f btn" data-act="noteClose" data-n="' + id + '">Dismiss</button></div></div></div>');
    var el = $('#' + id);
    requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add('in'); }); });
    setTimeout(function () { closeNote(id); }, 60000);
    if (document.hidden) sysToast(x.show + ' ' + line + ' is out now');
  }
  ACT.noteShow = function (el) {
    var id = el.getAttribute('data-n'), x = NOTE[id] && NOTE[id].ep; closeNote(id);
    if (!x) return;
    closePlayer(); openSeries(x.sr);
  };
  // On a show's page: when its next episode comes out. Exact times from TVMaze first, then this week's schedule, then TMDB.
  // Never an episode the provider already has (that one is out, not "coming").
  function nextEpLine(sr, t, have) {
    have = have || {};
    var ne = t && t.next_episode_to_air, now = Date.now();
    var fmt = function (ms, s, e) {
      var dd = Math.round((dayStart(ms) - dayStart(now)) / 864e5), d = new Date(ms);
      var when = dd <= 6 ? airDay(ms) : d.toLocaleDateString(CFG.lang === 'ar' ? 'ar' : 'en-GB', { day: 'numeric', month: 'short' });
      var lb = epLabel({ s: +s || 0, e: +e || 0, n: 1 });
      return arOr('Next episode: ', 'الحلقة القادمة: ') + (lb ? lb + ' · ' : '') + when + (dd <= 6 ? ' ' + clock12(d) : '');
    };
    var has = function (s, e) { return !!(have[+s] && have[+s][+e]); };
    return Promise.all([mazeShowEps(sr, t), airingSoon()]).then(function (r) {
      // 1) TVMaze: the first episode that hasn't aired yet (exact time).
      // Exact times are known here, so always with the time ("Fri 4 Dec · 3:00 PM").
      var exact = function (ms, s, e) { var lb = epLabel({ s: +s || 0, e: +e || 0, n: 1 }); return arOr('Next episode: ', 'الحلقة القادمة: ') + (lb ? lb + ' · ' : '') + fullWhen(ms); };
      var m = arr(r[0]).filter(function (x) { return x.t > now && !has(x.s, x.e); }).sort(function (a, b) { return a.t - b.t; })[0];
      if (m) return exact(m.t, m.s, m.e);
      var g = r[1].filter(function (x) { return String(x.m.series_id) === String(sr.series_id) && x.t > now && !has(x.s, x.e); })[0];
      if (g) return exact(g.t, g.s, g.e);
      // 2) TMDB only has the US date, so it's only used for a date at least a day away (never "today": it may be out already).
      if (ne && ne.air_date && !has(ne.season_number, ne.episode_number)) {
        var ms = Date.parse(ne.air_date + 'T12:00:00');
        if (dayStart(ms) > dayStart(now)) return fmt(ms, ne.season_number, ne.episode_number).replace(/ \d{1,2}:\d\d (AM|PM|ص|م)$/, '');
      }
      return '';
    });
  }
  function nextEpAttach(sr, t, have) {
    nextEpLine(sr, t, have).then(function (txt) {
      if (!txt || $('#modal').hidden || S.lists.modal[0] !== sr) return;
      var box = $('#mbox .mbody'); if (!box || $('.next-ep', box)) return;
      box.insertAdjacentHTML('afterbegin', '<div class="next-ep">' + ICON.clock + '<span>' + esc(txt) + '</span></div>');
    }, function () {});
  }
  function recoRows(box, kind) {
    var seeds = recoSeeds(kind), watched = seeds.filter(function (s) { return s.from === 'watched'; }), listed = seeds.filter(function (s) { return s.from === 'list'; });
    if (watched[0]) asyncRow(box, 'Because you watched ' + cleanTitle(watched[0].name).title, function () { return recoItems(watched[0], 'recommendations'); });
    var sim = listed[0] || watched[1];
    if (sim) asyncRow(box, 'Similar to ' + cleanTitle(sim.name).title, function () { return recoItems(sim, 'similar'); });
  }
  /* ---------- Pick for Me: one title for tonight that this profile hasn't watched ----------
     From (a) TMDB picks for something you watched, (b) things waiting in your list, (c) what's on the page.
     "Pick Another" never repeats a title in the same sitting. */
  var PICK = { seen: {}, n: 0 };
  function pickKind(m) { return m && m.series_id != null ? 'series' : m && m.stream_id != null && m.stream_type !== 'live' && (m.stream_type === 'movie' || m.container_extension || m._personal) ? 'movie' : ''; }
  function pickWatched() {
    var w = {}, rs = resumes();
    Object.keys(rs).forEach(function (k) { var r = rs[k], it = r && r.ref && r.ref.item; if (!it) return; var n = r.ref.type === 'episode' ? ((it._sr && it._sr.name) || it._series) : it.name; if (n) w[normT(n)] = 1; });
    return w;
  }
  function pickPool() {
    var seeds = recoSeeds('home'), watched = seeds.filter(function (s) { return s.from === 'watched'; }), done = pickWatched();
    var fresh = function (m) { var n = normT(m.name || ''); return n && !done[n] && !PICK.seen[n] && pickKind(m); };
    var lists = [];
    // Your list, things you haven't started
    var mine = favs().filter(function (f) { return f.kind !== 'live' && f.item; }).map(function (f) { return f.item; }).filter(fresh);
    if (mine.length) lists.push({ w: 1, items: mine, why: arOr('It\'s been waiting in your list long enough. Tonight\'s the night', 'صار له زمان ينتظر في قائمتك. الليلة ليلته') });
    var tm = watched.slice(0, 3);
    var seed = tm.length ? tm[Math.floor(Math.random() * tm.length)] : null;
    var reco = seed ? recoItems(seed, 'recommendations').then(function (l) { return l; }, function () { return []; }) : Promise.resolve([]);
    return reco.then(function (l) {
      l = arr(l).filter(fresh);
      if (l.length) lists.unshift({ w: 2, items: l.slice(0, 20), why: arOr('Because you watched ' + cleanTitle(seed.name).title, 'لأنك شاهدت ' + cleanTitle(seed.name).title) });
      var page = [], had = {};
      Object.keys(S.lists).forEach(function (k) { arr(S.lists[k]).forEach(function (m) { if (m && typeof m === 'object' && fresh(m)) { var n = normT(m.name); if (!had[n]) { had[n] = 1; page.push(m); } } }); });
      if (page.length) lists.push({ w: 1, items: page, why: arOr('Something you haven\'t tried yet', 'شي ما جربته للحين') });
      return lists;
    });
  }
  ACT.pickTonight = function () {
    openModal('<button class="f mclose" data-act="closeModal" aria-label="Close" style="position:absolute">' + ICON.close + '</button><div class="pick-box"><div class="loading">' + arOr('Choosing something good…', 'نختار لك شي حلو…') + '</div></div>');
    pickPool().then(function (lists) {
      if ($('#modal').hidden || !$('.pick-box')) return;
      if (!lists.length) { $('.pick-box').innerHTML = '<div class="empty">' + arOr('Open Movies or TV Shows first, then try again.', 'افتح الأفلام أو المسلسلات أولاً ثم حاول مرة ثانية.') + '</div>'; return; }
      // Weighted: picks from your history count double.
      var bag = []; lists.forEach(function (l, j) { for (var w = 0; w < l.w; w++) bag.push(j); });
      var L = lists[bag[Math.floor(Math.random() * bag.length)]], m = L.items[Math.floor(Math.random() * Math.min(L.items.length, 12))];
      PICK.seen[normT(m.name)] = 1; PICK.n++;
      pickShow(m, L.why);
    });
  };
  function pickShow(m, why) {
    var isS = pickKind(m) === 'series', c = cleanTitle(m.name);
    S.lists.pick = [m];
    var poster = artPoster(isS ? 'series' : 'movie', m) || tmdbSized(m.stream_icon || m.cover || m._art || '', 'w342');
    $('.pick-box').innerHTML = '<div class="pick-art" id="pickArt">' + (poster ? '<img src="' + esc(poster) + '" alt="">' : '') + '</div>' +
      '<div class="pick-text"><div class="kicker">' + arOr('Tonight\'s pick', 'اختيار الليلة') + (PICK.n > 3 ? ' · ' + arOr('attempt ' + PICK.n + '. We believe in you', 'المحاولة ' + PICK.n + '. نؤمن فيك') : '') + '</div>' +
      '<h2>' + esc(c.title) + '</h2><div class="pick-meta" id="pickMeta">' + (c.year ? esc(c.year) : '') + '</div>' +
      '<p class="pick-why">' + esc(why) + '</p><p class="pick-plot" id="pickPlot"></p>' +
      '<div class="bb-btns"><button class="f btn white" data-act="' + (isS ? 'openSeries' : 'playMovie') + '" data-l="pick" data-i="0">' + ICON.play + (isS ? arOr('Watch', 'شاهد') : arOr('Play', 'تشغيل')) + '</button>' +
      (isS ? '' : '<button class="f btn" data-act="openMovie" data-l="pick" data-i="0">' + ICON.info + arOr('More Info', 'التفاصيل') + '</button>') +
      '<button class="f btn" data-act="pickTonight">' + arOr('Pick Another', 'اختر غيره') + '</button></div></div>';
    var b = $('.pick-box .bb-btns .f'); if (b) b.focus();
    slideInfo(m, isS).then(function (x) {
      if (S.lists.pick[0] !== m || !$('#pickPlot')) return;
      var info = x.info || {}, t = x.t, plot = bestPlot(info.plot || info.description, t && t.overview);
      var genre = t && t.genres && t.genres.length ? t.genres.slice(0, 3).map(function (g) { return g.name; }).join(' / ') : (info.genre || '');
      var year = String((t && (t.release_date || t.first_air_date)) || info.releasedate || c.year || '').slice(0, 4);
      $('#pickMeta').textContent = [year, genre].filter(Boolean).join('  ·  ');
      if (plot) $('#pickPlot').textContent = plot.length > 320 ? plot.slice(0, 317).replace(/\s+\S*$/, '') + '…' : plot;
      var back = t && t.backdrop_path ? TM.img(t.backdrop_path, 'w780') : '';
      if (back) $('.pick-box').style.backgroundImage = 'linear-gradient(' + (document.documentElement.dir === 'rtl' ? 270 : 90) + 'deg, rgba(8,10,11,.96) 38%, rgba(8,10,11,.55)), url(\'' + back + '\')';
    }, function () {});
  }
  // Genre rows for a page: kinds = ['movie'] / ['tv'] / both (Home alternates them). onFirst gets the first filled row.
  function genreRows(box, kinds, onFirst) {
    var cats = [];
    var lists = kinds.map(function (k) { return genreList(k).map(function (g) { return { category_id: 'g:' + tmKind(k) + ':' + g[0], category_name: g[1], _view: tmKind(k) === 'tv' ? 'series' : 'movies', _g: g[0], _k: tmKind(k) }; }); });
    // Home: movie rows and show rows alternate; a single page keeps its own order (main genre, then its subgenres).
    for (var i = 0; i < Math.max.apply(null, lists.map(function (l) { return l.length; })); i++) lists.forEach(function (l) { if (l[i]) cats.push(l[i]); });
    if (kinds.length > 1) cats = cats.filter(function (c, i) { return !(c._g === 'new' && i > 0); });   // one "New" row on Home
    lazyRows(box, cats, function (c) { return genreItems(c._k, c._g).then(takeUnseen); }, function (list, ln, c) {
      return list.map(function (m, i) { return posterCard(m, i, ln, c._view); }).join('');
    }, skeleton(8), onFirst);
    return cats;
  }
  function topChannels() {
    var c = load('chanCount.' + acct(), {});
    return Object.keys(c).map(function (k) { return c[k]; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 10).map(function (x) { return x.ch; });
  }

  /* Movies, TV Shows and Live TV pages: genre chips on top, then either a billboard with
   * rows per category ("All"), or one category as a full grid. */
  function viewMedia(kind) {
    var tok = S.tok, isLive = kind === 'live', isS = kind === 'series';
    var title = isLive ? 'Live TV' : isS ? 'TV Shows' : 'Movies';
    S.guide = false;
    main.innerHTML = '<div class="scroller page" id="home"><div class="pagehead"><h1>' + title + '</h1>' +
      '<button class="f genres-btn" data-act="openGenres" id="gBtn" title="' + (isLive ? 'Categories' : 'Genres') + '"><span id="gLbl">' + (isLive ? 'All Channels' : isS ? 'All TV Shows' : 'All Movies') + '</span>' + ICON.caret + '</button>' +
      (isLive ? '<button class="f genres-btn" data-act="openGuide" id="guideBtn">' + ICON.grid + '<span>TV Guide</span></button>' : '') + '</div>' +
      '<div id="pbody"><div class="loading" style="padding:10rem 3.5rem 0">Loading…</div></div></div>';
    api(isLive ? 'get_live_categories' : isS ? 'get_series_categories' : 'get_vod_categories').then(function (cats) {
      if (tok !== S.tok) return;
      cats = kidsCats(arr(cats));
      S.pageCats = cats;
      // Always opens on "All"; a genre is only picked from the Genres menu.
      var want = '*'; S.lastCat[kind] = '*';
      setGenreLabel(want);
      showPage(kind, cats, want);
    }).catch(function (e) { if (tok === S.tok) { $('#home').classList.add('flat'); showErr($('#pbody'), e); } });
  }
  function setGenreLabel(id) {
    var c = (S.pageCats || []).filter(function (x) { return String(x.category_id) === String(id); })[0];
    var l = $('#gLbl'), b = $('#gBtn'); if (!l) return;
    l.textContent = id === '*' || !c ? (S.view === 'live' ? 'All Channels' : S.view === 'series' ? 'All TV Shows' : 'All Movies') : c.category_name;
    b.classList.toggle('on', id !== '*');
  }
  ACT.pageChip = function (el) {
    var id = el.getAttribute('data-c');
    S.lastCat[S.view] = id; save('lastCat.' + acct(), S.lastCat);
    setGenreLabel(id);
    if (S.guide) showGuide(); else showPage(S.view, S.pageCats || [], id);
    var b = $('#gBtn'); if (b) b.focus();
  };
  // Netflix-style "Genres" menu: every category in a grid, with a search box to find one fast.
  function openGenres() {
    var cats = S.pageCats || [], cur = S.lastCat[S.view] || '*', isLive = S.view === 'live';
    var g = $('#genres');
    g.innerHTML = '<div class="gnr-box"><div class="gnr-head"><h2>' + (isLive ? 'Channel Categories' : S.view === 'series' ? 'TV Show Genres' : 'Movie Genres') + '</h2>' +
      '<label class="pk-searchbox">' + ICON.search + '<input class="f pk-search" id="gnrQ" placeholder="Search ' + cats.length + ' categories" spellcheck="false" autocomplete="off"></label>' +
      '<button class="f mclose" data-act="closeGenres" aria-label="Close" style="position:static">' + ICON.close + '</button></div><div class="gnr-grid" id="gnrGrid"></div></div>';
    g.hidden = false;
    function draw(q) {
      var l = cats.filter(function (c) { return !q || String(c.category_name).toLowerCase().indexOf(q) >= 0; });
      $('#gnrGrid').innerHTML = (q ? '' : '<button class="f gnr-item' + (cur === '*' ? ' on' : '') + '" data-act="pickGenre" data-c="*">All ' + (isLive ? 'Channels' : S.view === 'series' ? 'TV Shows' : 'Movies') + '</button>') +
        l.map(function (c) { return '<button class="f gnr-item' + (String(c.category_id) === String(cur) ? ' on' : '') + '" data-act="pickGenre" data-c="' + esc(c.category_id) + '">' + esc(c.category_name) + '</button>'; }).join('') +
        (l.length ? '' : '<p class="pk-note">No category matches &ldquo;' + esc(q) + '&rdquo;.</p>');
    }
    draw('');
    $('#gnrQ').oninput = function () { draw(this.value.trim().toLowerCase()); };
    var on = $('#gnrGrid .gnr-item.on') || $('#gnrGrid .gnr-item');
    if (on) { on.focus(); if (on.scrollIntoView) on.scrollIntoView({ block: 'center' }); }
  }
  function closeGenres(keepFocus) {
    var g = $('#genres'); if (!g || g.hidden) return;
    ghostOut(g);
    g.hidden = true; g.innerHTML = '';
    if (!keepFocus) { var b = $('#gBtn'); if (b) b.focus(); }
  }
  ACT.openGenres = function () { openGenres(); };
  ACT.closeGenres = function () { closeGenres(); };
  ACT.pickGenre = function (el) { var id = el.getAttribute('data-c'); closeGenres(true); ACT.pageChip({ getAttribute: function () { return id; } }); };

  function showPage(kind, cats, id) {
    S.tok++; S.guide = false;
    var tok = S.tok, body = $('#pbody'), page = $('#home'), isLive = kind === 'live', isS = kind === 'series';
    if (!body) return;
    var gb = $('#guideBtn'); if (gb) gb.classList.remove('on');
    page.scrollTop = 0;
    $('#topbar').classList.remove('solid');
    var get = isLive ? 'get_live_streams' : isS ? 'get_series' : 'get_vod_streams';
    if (id === '*') {
      page.classList.remove('flat');
      var rowsCats = cats.map(function (c) { return { category_id: c.category_id, category_name: c.category_name, _view: kind }; });
      if (isLive) {
        body.innerHTML = '<div class="livehero" id="lhero"><div class="lh-glow"></div></div><div class="rows" id="prows"></div>';
        var rows = $('#prows');
        var favCh = favs().filter(function (x) { return x.kind === 'live'; }).map(function (x) { return x.item; });
        var recent = recentLive().map(function (x) { return x.ch; });
        var tops = topChannels();
        var addCh = function (title, list, ln, numbered) {
          if (!list.length) return;
          S.lists[ln] = list;
          rows.insertAdjacentHTML('beforeend', '<section class="hrow' + (numbered ? ' t10row' : '') + '"><h2><span class="rowlink">' + esc(title) + '</span></h2><div class="hscroll">' +
            list.map(function (c, i) { return (numbered ? '<div class="t10ch"><span class="t10-n">' + (i + 1) + '</span>' : '') + chCard(c, i, ln) + (numbered ? '</div>' : ''); }).join('') + '</div></section>');
        };
        addCh('Continue Watching', recent, 'pRecent');
        addCh('Your Channels', favCh, 'pFav');
        if (tops.length >= 3) addCh('Your Top 10 Channels', tops, 'pTop', true);
        epgObserve(rows);
        var heroFrom = recent.length ? ['pRecent', recent] : favCh.length ? ['pFav', favCh] : null;
        if (heroFrom) liveHero(heroFrom[1][0], heroFrom[0], 0);
        var loadCh = function (c) { return api(get, { category_id: c.category_id }).then(function (l) { return arr(l).slice(0, 30); }); };
        if (!heroFrom && rowsCats.length) loadCh(rowsCats[0]).then(function (l) { if (tok === S.tok && l.length) { S.lists.lHero = l; liveHero(l[0], 'lHero', 0); } }, function () {});
        lazyRows(rows, rowsCats, loadCh, function (list, ln) { return list.map(function (ch, i) { return chCard(ch, i, ln); }).join(''); }, chSkel(6));
      } else {
        body.innerHTML = '<div class="billboard" id="bb"><div class="bb-bg empty"></div><div class="bb-shade"></div></div><div class="rows" id="prows"></div>';
        if (isS) schedRow($('#prows'));
        top10Row($('#prows'), kind, isS ? 'Top 10 TV Shows Today' : 'Top 10 Movies Today');
        // Real genres instead of the provider's category names; the categories stay in the "All …" menu.
        recoRows($('#prows'), kind);
        var gotBB = false;
        genreRows($('#prows'), [kind], function (list) { if (tok === S.tok && list.length) { gotBB = true; pickBillboard(list, kind); } });
        setTimeout(function () {
          if (tok !== S.tok || gotBB || !rowsCats.length) return;
          api(get, { category_id: rowsCats[0].category_id }).then(function (l) { l = arr(l); if (tok === S.tok && l.length) pickBillboard(sortItems(l, 2).slice(0, 30), kind); }, function () {});
        }, 6000);
      }
      if (!cats.length) { page.classList.add('flat'); body.innerHTML = '<div class="empty" style="padding:2rem 3.5rem">' + (isKids() ? 'Your provider doesn\'t have any categories marked for kids here.' : 'Nothing here yet. Your provider hasn\'t added any ' + (isLive ? 'channels' : isS ? 'TV shows' : 'movies') + '.') + '</div>'; }
      return;
    }
    // One category, as a full grid you can search and sort. "g:…" is a genre row's "Explore all".
    page.classList.add('flat');
    if (id === 'sched') { schedPage(body, tok); return; }
    var gm = /^g:(movie|tv):(.+)$/.exec(String(id)), gdef = null;
    if (gm) genreList(gm[1]).forEach(function (g) { if (String(g[0]) === gm[2]) gdef = g; });
    var c = gdef ? { category_name: gdef[1] } : cats.filter(function (x) { return String(x.category_id) === String(id); })[0] || { category_name: '' };
    var mode = S.sort[kind] || 0;
    body.innerHTML = '<div class="catpage"><div class="head"><h1>' + esc(c.category_name) + '</h1><span class="count"></span>' +
      '<label class="pk-searchbox cat-search">' + ICON.search + '<input class="f pk-search" id="catQ" placeholder="Search in ' + esc(c.category_name) + '" spellcheck="false" autocomplete="off"></label>' +
      (isLive ? '' : '<button class="f btn" id="sortBtn">Sort: ' + SORTS[mode] + '</button>') + '</div>' +
      '<div class="' + (isLive ? 'cgrid' : 'grid') + '" id="grid">' + (isLive ? chSkel(8) : skeleton(12)) + '</div></div>';
    (gdef ? genreItems(gm[1], gdef[0]) : api(get, { category_id: id })).then(function (list) {
      if (tok !== S.tok) return;
      list = arr(list);
      $('.count', body).textContent = list.length + (isLive ? (list.length === 1 ? ' channel' : ' channels') : isS ? (list.length === 1 ? ' show' : ' shows') : (list.length === 1 ? ' movie' : ' movies'));
      var q = '';
      function draw() {
        var l = q ? list.filter(function (m) { return String(m.name || '').toLowerCase().indexOf(q) >= 0; }) : list;
        if (isLive) chunked($('#grid'), l, chCard, 'cat', 60, epgObserve);
        else chunked($('#grid'), sortItems(l, S.sort[kind] || 0), function (m, i, ln) { return posterCard(m, i, ln, kind); }, 'cat', 60, artObserve);
        if (q && !l.length) $('#grid').innerHTML = '<div class="empty">Nothing in ' + esc(c.category_name) + ' matches &ldquo;' + esc(q) + '&rdquo;.</div>';
      }
      draw();
      var timer = 0;
      $('#catQ').oninput = function () { var v = this.value.trim().toLowerCase(); clearTimeout(timer); timer = setTimeout(function () { q = v; draw(); }, 250); };
      var sb = $('#sortBtn');
      if (sb) sb.onclick = function () { S.sort[kind] = ((S.sort[kind] || 0) + 1) % SORTS.length; this.textContent = 'Sort: ' + SORTS[S.sort[kind]]; draw(); };
    }).catch(function (e) { if (tok === S.tok) showErr($('#grid'), e, function () { showPage(kind, cats, id); }); });
  }

  /* TV Guide: channels down the side, the next 3 hours across, like a cable guide. */
  var GUIDE = { epg: {} };
  function guideEpg(id) {
    var c = GUIDE.epg[id];
    if (c && Date.now() - c.at < 600000) return Promise.resolve(c.list);
    return api('get_short_epg', { stream_id: id, limit: 10 }, true).then(function (d) {
      var l = arr(d && d.epg_listings).map(parseEpg);
      GUIDE.epg[id] = { at: Date.now(), list: l }; return l;
    });
  }
  function showGuide() {
    S.tok++;
    var tok = S.tok, page = $('#home'), body = $('#pbody');
    if (!body) return;
    S.guide = true;
    var gb = $('#guideBtn'); if (gb) gb.classList.add('on');
    page.classList.add('flat'); page.scrollTop = 0;
    var cats = S.pageCats || [], want = S.lastCat.live && S.lastCat.live !== '*' ? S.lastCat.live : null;
    var favCh = favs().filter(function (x) { return x.kind === 'live'; }).map(function (x) { return x.item; });
    var cat = want ? cats.filter(function (x) { return String(x.category_id) === String(want); })[0] : null;
    var useFav = !cat && favCh.length;
    if (!cat && !useFav) cat = cats[0];
    if (!cat && !useFav) { body.innerHTML = '<div class="empty" style="padding:2rem 3.5rem">No channels to show yet.</div>'; return; }
    var now = Date.now() / 1000, t0 = Math.floor(now / 1800) * 1800, span = 3 * 3600;
    var ticks = '';
    for (var k = 0; k < 6; k++) ticks += '<span style="left:' + (k * 100 / 6) + '%">' + clock(t0 + k * 1800) + '</span>';
    var nowPct = (now - t0) / span * 100;
    body.innerHTML = '<div class="guide"><div class="head"><h1>TV Guide</h1><span class="count">' + esc(useFav ? 'Your Channels' : cat.category_name) + ' · use Categories to switch</span></div>' +
      '<div class="g-times"><div class="g-chcol"></div><div class="g-track">' + ticks + '<i class="g-now" style="left:' + nowPct + '%"></i></div></div><div id="gRows"><div class="loading">Loading channels…</div></div></div>';
    var src = useFav ? Promise.resolve(favCh) : api('get_live_streams', { category_id: cat.category_id }).then(arr);
    src.then(function (list) {
      if (tok !== S.tok) return;
      chunked($('#gRows'), list, function (ch, i, ln) {
        return '<div class="g-row" data-gid="' + esc(ch.stream_id) + '" data-gi="' + i + '"><div class="f g-ch" tabindex="0" data-act="playLive" data-l="' + ln + '" data-i="' + i + '">' +
          '<span class="g-logo">' + logoHTML(ch) + '</span><span class="g-name"><b>' + esc(ch.num || i + 1) + '</b>' + esc(ch.name) + '</span></div>' +
          '<div class="g-track"><i class="g-now" style="left:' + nowPct + '%"></i><div class="g-wait"></div></div></div>';
      }, 'guide', 40, function (box) {
        if (!window.IntersectionObserver) return;
        var io = new IntersectionObserver(function (es) {
          es.forEach(function (e) {
            if (!e.isIntersecting) return;
            io.unobserve(e.target);
            var row = e.target, id = row.getAttribute('data-gid'), i = row.getAttribute('data-gi');
            guideEpg(id).then(function (l) {
              var track = $('.g-track', row), html = '<i class="g-now" style="left:' + nowPct + '%"></i>';
              var shown = l.filter(function (p) { return p.end > t0 && p.start < t0 + span; });
              shown.forEach(function (p) {
                var a = Math.max(0, (p.start - t0) / span * 100), b = Math.min(100, (p.end - t0) / span * 100);
                var live = p.start <= now && p.end > now;
                html += '<div class="f g-prog' + (live ? ' live' : '') + '" tabindex="0" data-act="playLive" data-l="guide" data-i="' + i + '" style="left:' + a + '%;width:' + (b - a) + '%">' +
                  '<b>' + esc(p.title) + '</b><span>' + clock(p.start) + ' – ' + clock(p.end) + '</span></div>';
              });
              if (!shown.length) html += '<div class="g-none">No guide information for this channel</div>';
              track.innerHTML = html;
            }, function () { $('.g-track', row).innerHTML = '<div class="g-none">Guide unavailable</div>'; });
          });
        }, { rootMargin: '300px' });
        $$('.g-row:not([data-go])', box).forEach(function (r) { r.setAttribute('data-go', '1'); io.observe(r); });
      });
    }, function (e) { if (tok === S.tok) showErr($('#gRows'), e, showGuide); });
  }
  ACT.openGuide = function () { if (S.guide) { showPage('live', S.pageCats || [], S.lastCat.live || '*'); } else showGuide(); var b = $('#guideBtn'); if (b) b.focus(); };
  // Live TV's top banner: a featured channel with what's on now.
  function liveHero(ch, l, i) {
    var box = $('#lhero'); if (!box || !ch) return;
    box.innerHTML = '<div class="lh-glow"></div><div class="lh-logo">' + logoHTML(ch).replace(' loading="lazy"', '') + '</div>' +
      '<div class="lh-content"><div class="kicker"><span class="live-pill">LIVE</span>&nbsp; ON NOW</div><h1 class="bb-title">' + esc(ch.name) + '</h1>' +
      '<p class="bb-plot" id="lhNow">&nbsp;</p><div class="bb-btns"><button class="f btn white" data-act="playLive" data-l="' + l + '" data-i="' + i + '">' + ICON.play + 'Watch Live</button></div></div>';
    if (ch.stream_id != null) epgGet(ch.stream_id).then(function (e) {
      var n = $('#lhNow'), cur = e[0], nx = e[1]; if (!n || !cur) return;
      n.innerHTML = '<b>' + esc(cur.title) + '</b> &nbsp;' + clock(cur.start) + ' – ' + clock(cur.end) + (nx ? '<br><span style="color:var(--text2)">Next: ' + esc(nx.title) + ' at ' + clock(nx.start) + '</span>' : '');
    }, function () {});
  }
  ACT.playLive = function (el, list, i) { openPlayer({ kind: 'live', list: list, i: i }); };
  ACT.favLive = function (el, list, i) {
    favToggleAsk('live', list[i], function (on) { el.classList.toggle('on', on); el.innerHTML = on ? ICON.heartFill : ICON.heart; });
  };

  /* Movies & TV Shows */
  var SORTS = ['Suggested', 'A–Z', 'Newest', 'Top Rated'];
  function sortItems(list, mode) {
    list = list.slice();
    if (mode === 1) list.sort(function (a, b) { return cleanTitle(a.name).title.localeCompare(cleanTitle(b.name).title); });
    if (mode === 2) list.sort(function (a, b) { return (+(b.added || b.last_modified || 0)) - (+(a.added || a.last_modified || 0)); });
    if (mode === 3) list.sort(function (a, b) { return (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0); });
    return list;
  }

  /* ---------- "More Info" dialog ---------- */
  function heroHTML(o, btns) {
    var bg = o.backdrop ? '<div class="mhero" style="background-image:url(\'' + esc(o.backdrop) + '\')">'
      : o.poster ? '<div class="mhero blur"><div class="mbg" style="background-image:url(\'' + esc(o.poster) + '\')"></div><div class="mposter" style="background-image:url(\'' + esc(o.poster) + '\')"></div>'
        : '<div class="mhero" style="background:radial-gradient(circle at 70% 30%,#3b0a0d,#181818 70%)">';
    return bg + '<button class="f mclose" data-act="closeModal" aria-label="Close">' + ICON.close + '</button>' +
      '<div class="mhero-content">' + (o.logo ? '<img class="mlogo" src="' + esc(o.logo) + '" alt="' + esc(o.title) + '">' : '<h1 class="mtitle">' + esc(o.title) + '</h1>') +
      '<div class="bb-btns">' + btns + '</div></div></div>';
  }
  function bodyHTML(o) {
    var meta = (o.year ? '<span class="yr">' + esc(o.year) + '</span>' : '') + (o.runtime ? '<span>' + esc(o.runtime) + '</span>' : '') +
      (o.badges || []).map(function (b) { return '<span class="qbadge">' + esc(b) + '</span>'; }).join('') +
      (o.rating ? '<span class="rate">' + ICON.star + ' ' + Number(o.rating).toFixed(1) + '</span>' : '');
    var castNames = (o.cast || []).slice(0, 5).map(function (c) { return c.name; }).join(', ');
    return '<div class="mcols"><div class="mleft"><div class="mmeta">' + meta + '</div>' +
      (o.tagline ? '<p class="tagline">' + esc(o.tagline) + '</p>' : '') +
      '<p class="mplot">' + esc(o.plot || 'No description available yet.') + '</p></div>' +
      '<div class="mright">' + (castNames ? '<p><span>Cast:</span> ' + esc(castNames) + '</p>' : '') +
      (o.genres ? '<p><span>Genres:</span> ' + esc(o.genres) + '</p>' : '') +
      (o.director ? '<p><span>' + (o.creatorLabel || 'Director') + ':</span> ' + esc(o.director) + '</p>' : '') + '</div></div>';
  }
  function castHTML(cast) {
    if (!cast || !cast.length) return '';
    return '<div class="msec" id="castSec"><div class="msec-head"><h3>Cast</h3></div><div class="mcast">' + cast.map(function (p, i) {
      return '<div class="f person" tabindex="0" data-ci="' + i + '"><div class="avatar">' +
        (p.photo ? '<img loading="lazy" src="' + esc(p.photo) + '" data-ini="' + esc(initials(p.name)) + '" alt="">' : '<span>' + esc(initials(p.name)) + '</span>') + '</div>' +
        '<div class="pname">' + esc(p.name) + '</div>' + (p.role ? '<div class="prole">' + esc(p.role) + '</div>' : '') + '</div>';
    }).join('') + '</div></div>';
  }
  // Every cast member gets a photo: TMDB when there's a key, otherwise (or if TMDB has none) TVMaze.
  var PP = { mem: load('castPhotos', {}), n: 0 };
  function personPhoto(name) {
    if (name in PP.mem) return Promise.resolve(PP.mem[name]);
    var maze = function () {
      return fetchJson('https://api.tvmaze.com/search/people?q=' + enc(name), 12000).then(function (a) {
        var hit = (a || []).filter(function (x) { return x.person && x.person.image && x.person.name.toLowerCase() === name.toLowerCase(); })[0] || (a && a[0]);
        return (hit && hit.person && hit.person.image && hit.person.image.medium) || '';
      });
    };
    var p = TM.key()
      ? TM.get('search/person', '&query=' + enc(name)).then(function (d) {
          var r = d && d.results && d.results.filter(function (x) { return x.profile_path; })[0];
          return r ? TM.img(r.profile_path, 'w185') : '';
        }).catch(function () { return ''; }).then(function (u) { return u || maze(); })
      : maze();
    return p.catch(function () { return ''; }).then(function (url) {
      PP.mem[name] = url;
      if (++PP.n % 5 === 0) { var k = Object.keys(PP.mem); if (k.length > 2000) k.slice(0, k.length - 2000).forEach(function (x) { delete PP.mem[x]; }); save('castPhotos', PP.mem); }
      return url;
    });
  }
  window.addEventListener('beforeunload', function () { save('castPhotos', PP.mem); });
  function fillCastPhotos(cast) {
    (cast || []).forEach(function (p, i) {
      if (p.photo) return;
      personPhoto(p.name).then(function (url) {
        if (!url) return;
        p.photo = url;
        var el = $('#castSec [data-ci="' + i + '"] .avatar');
        if (el) el.innerHTML = '<img src="' + esc(url) + '" data-ini="' + esc(initials(p.name)) + '" alt="">';
      });
    });
  }
  function loadingDialog(poster, name) {
    return heroHTML({ poster: poster, title: cleanTitle(name).title }, '<div class="spinner"></div>') + '<div class="mbody"></div>';
  }
  function favBtn(act, on) {
    return '<button class="f cbtn" data-act="' + act + '" data-l="modal" data-i="0" title="' + (on ? 'Remove from My List' : 'Add to My List') + '">' + (on ? ICON.check : ICON.plus) + '</button>' +
      (act === 'favLive' ? '' : '<button class="f cbtn" data-act="ulPick" title="' + esc(arOr('Add to one of your lists', 'أضف إلى إحدى قوائمك')) + '">' + ICON.lists + '</button>');
  }
  /* "Your lists" dialog (from a movie or show page): tick the lists it's in, or make a new one. */
  function ulDialog(item, focusId) {
    var kind = item.series_id != null ? 'series' : 'movie', all = ulists();
    var el = $('#cfm'); if (!el) { el = document.createElement('div'); el.id = 'cfm'; document.body.appendChild(el); }
    var prev = CFM.open ? CFM.prev : document.activeElement;
    el.innerHTML = '<div class="cfm-box"><h2>' + esc(arOr('Your lists', 'قوائمك')) + '</h2><p>' + esc(cleanTitle(item.name).title) + '</p><div class="ul-pick">' +
      all.map(function (l) { var on = inUlist(l, kind, item); return '<button class="f btn' + (on ? ' white' : '') + '" data-ul="' + esc(l.id) + '">' + (on ? ICON.check : ICON.plus) + esc(l.name) + '</button>'; }).join('') +
      (all.length ? '' : '<p class="empty" style="margin:0">' + esc(arOr('You don\'t have any lists yet. Make one below.', 'لا توجد لديك قوائم بعد. أنشئ واحدة بالأسفل.')) + '</p>') + '</div>' +
      '<label class="grow inp ul-new"><input class="f" id="ulName" maxlength="40" placeholder="' + esc(arOr('New list name, e.g. Weekend Movies', 'اسم قائمة جديدة، مثل أفلام العطلة')) + '" spellcheck="false" autocomplete="off"' + (IS_TV ? ' readonly' : '') + '></label>' +
      '<div class="cfm-btns"><button class="f btn red" data-ul="new">' + ICON.plus + esc(arOr('Make List', 'إنشاء قائمة')) + '</button><button class="f btn" data-ul="close">' + esc(arOr('Done', 'تم')) + '</button></div></div>';
    el.hidden = false; CFM.open = true; CFM.prev = prev;
    CFM.close = function () { el.hidden = true; el.innerHTML = ''; CFM.open = false; if (prev && document.body.contains(prev)) prev.focus(); };
    el.onclick = function (e) {
      var b = e.target.closest && e.target.closest('[data-ul]'); if (!b) { if (e.target === el) CFM.close(); return; }
      var id = b.getAttribute('data-ul');
      if (id === 'close') { CFM.close(); return; }
      if (id === 'new') { ulNew(item); return; }
      var l = ulists().filter(function (x) { return x.id === id; })[0]; if (!l) return;
      if (inUlist(l, kind, item)) {
        confirmBox(arOr('Remove "' + cleanTitle(item.name).title + '" from ' + l.name + '?', 'إزالة "' + cleanTitle(item.name).title + '" من ' + l.name + '؟'), '', arOr('Remove', 'إزالة'),
          function () { ulistToggle(id, kind, item); ulDialog(item, id); }, true, function () { ulDialog(item, id); });
      } else { ulistToggle(id, kind, item); toast(arOr('Added to ', 'أُضيف إلى ') + l.name); ulDialog(item, id); }
    };
    var f = focusId && $('[data-ul="' + focusId + '"]', el); (f || $('[data-ul]', el)).focus();
  }
  function ulNew(item) {
    var inp = $('#ulName'), name = inp ? inp.value.trim() : '';
    if (!name) { toast(arOr('Type a name for the list first', 'اكتب اسماً للقائمة أولاً')); if (inp) { inp.focus(); if (IS_TV) unlockInput(inp); } return; }
    var all = ulists();
    if (all.some(function (l) { return l.name.toLowerCase() === name.toLowerCase(); })) { toast(arOr('You already have a list with that name', 'لديك قائمة بهذا الاسم')); return; }
    var l = { id: 'l' + Date.now().toString(36), name: name, items: [] };
    if (item) l.items.push({ key: favKey(item.series_id != null ? 'series' : 'movie', item), kind: item.series_id != null ? 'series' : 'movie', item: item });
    all.push(l); saveUlists(all);
    toast(item ? arOr('Added to ', 'أُضيف إلى ') + name : arOr('List made: ', 'تم إنشاء القائمة: ') + name);
    if (item) ulDialog(item, l.id); else { CFM.close(); if (S.view === 'mylist') viewMyList(); }
  }
  // A name box (new list, rename), in the same "Are you sure?" style.
  function nameDialog(title, initial, okLabel, onSave) {
    var el = $('#cfm'); if (!el) { el = document.createElement('div'); el.id = 'cfm'; document.body.appendChild(el); }
    var prev = document.activeElement;
    el.innerHTML = '<div class="cfm-box"><h2>' + esc(title) + '</h2><label class="grow inp"><input class="f" id="ulName" maxlength="40" value="' + esc(initial || '') + '" spellcheck="false" autocomplete="off"' + (IS_TV ? ' readonly' : '') + '></label>' +
      '<div class="cfm-btns"><button class="f btn red" data-nm="ok">' + esc(okLabel) + '</button><button class="f btn" data-nm="no">' + esc(arOr('Cancel', 'إلغاء')) + '</button></div></div>';
    el.hidden = false; CFM.open = true; CFM.prev = prev;
    CFM.close = function () { el.hidden = true; el.innerHTML = ''; CFM.open = false; if (prev && document.body.contains(prev)) prev.focus(); };
    CFM.nameOk = function () {
      var v = $('#ulName').value.trim(); if (!v) { toast(arOr('Type a name first', 'اكتب اسماً أولاً')); return; }
      if (onSave(v) !== false) CFM.close();
    };
    el.onclick = function (e) { var b = e.target.closest && e.target.closest('[data-nm]'); if (!b) { if (e.target === el) CFM.close(); return; } if (b.getAttribute('data-nm') === 'ok') CFM.nameOk(); else CFM.close(); };
    var inp = $('#ulName'); inp.focus(); if (IS_TV) unlockInput(inp);
  }
  function ulNameTaken(name, except) { return ulists().some(function (l) { return l.id !== except && l.name.toLowerCase() === name.toLowerCase(); }); }
  ACT.ulNewPage = function () {
    nameDialog(arOr('Name your new list', 'سمِّ قائمتك الجديدة'), '', arOr('Make List', 'إنشاء قائمة'), function (v) {
      if (ulNameTaken(v)) { toast(arOr('You already have a list with that name', 'لديك قائمة بهذا الاسم')); return false; }
      var all = ulists(); all.push({ id: 'l' + Date.now().toString(36), name: v, items: [] }); saveUlists(all);
      toast(arOr('List made: ', 'تم إنشاء القائمة: ') + v); setTimeout(viewMyList, 0);
    });
  };
  ACT.ulRename = function (el) {
    var id = el.getAttribute('data-id'), l = ulists().filter(function (x) { return x.id === id; })[0]; if (!l) return;
    nameDialog(arOr('Rename list', 'إعادة تسمية القائمة'), l.name, arOr('Save', 'حفظ'), function (v) {
      if (ulNameTaken(v, id)) { toast(arOr('You already have a list with that name', 'لديك قائمة بهذا الاسم')); return false; }
      var all = ulists(); all.forEach(function (x) { if (x.id === id) x.name = v; }); saveUlists(all); setTimeout(viewMyList, 0);
    });
  };
  ACT.ulDelete = function (el) {
    var id = el.getAttribute('data-id'), l = ulists().filter(function (x) { return x.id === id; })[0]; if (!l) return;
    confirmBox(arOr('Delete the list "' + l.name + '"?', 'حذف القائمة "' + l.name + '"؟'),
      arOr('The ' + l.items.length + ' titles in it stay on ' + APP + '; only the list goes.', 'تبقى العناوين على ' + APP_AR + '؛ تُحذف القائمة فقط.'), arOr('Delete List', 'حذف القائمة'), function () {
        saveUlists(ulists().filter(function (x) { return x.id !== id; })); toast(arOr('List deleted', 'حُذفت القائمة')); setTimeout(viewMyList, 0);
      });
  };
  ACT.ulPick = function () { var it = S.lists.modal && S.lists.modal[0]; if (it) ulDialog(it); };

  /* Movie */
  // A title on both your subscription and your USB stick opens the copy you chose last time.
  function srcPick(x) {
    var pk = x._usb ? x._usb._personal.key : x._sub && x._personal ? x._personal.key : '';
    if (!pk) return x;
    var pref = load('srcPref.' + pk, '');
    return pref === 'usb' && x._usb ? x._usb : pref === 'sub' && x._sub ? x._sub : x;
  }
  function srcSwitchHTML(x) {
    var usb = x._personal ? x : x._usb, sub = x._personal ? x._sub : x; if (!usb || !sub) return '';
    var onUsb = !!x._personal;
    return '<div class="subdub" role="group" aria-label="Source"><button class="f sd' + (!onUsb ? ' on' : '') + '" data-act="srcPick" data-v="sub">' + esc(arOr('Subscription', 'الاشتراك')) + '</button>' +
      '<button class="f sd' + (onUsb ? ' on' : '') + '" data-act="srcPick" data-v="usb">' + esc(arOr('Your USB copy', 'نسختك على USB')) + '</button></div>';
  }
  ACT.srcPick = function (el) {
    var x = S.lists.modal && S.lists.modal[0], v = el.getAttribute('data-v'); if (!x) return;
    var usb = x._personal ? x : x._usb, sub = x._personal ? x._sub : x; if (!usb || !sub) return;
    save('srcPref.' + usb._personal.key, v);
    var target = v === 'usb' ? usb : sub; if (target === x) return;
    if (target.series_id != null) openSeries(target); else openMovie(target);
  };
  // "From your USB stick" (or "plug in the USB stick") under the title of a USB title's page.
  function usbNoteHTML(x) {
    if (!x || !x._personal) return '';
    var ok = x.series_id != null ? x._personal.avail : x._personal.avail;
    return '<div class="usb-note' + (ok ? '' : ' off') + '">' + ICON.usb + esc(ok ? arOr('From your USB stick', 'من ذاكرة USB الخاصة بك') : arOr('USB stick needed: plug it in to play', 'تحتاج ذاكرة USB: وصّلها للتشغيل')) + '</div>';
  }
  ACT.openMovie = function (el, list, i) { openMovie(srcPick(list[i])); };
  function openMovie(m) {
    openModal(loadingDialog(m.stream_icon || m._art, m.name));
    S.lists.modal = [m];
    api('get_vod_info', { vod_id: m.stream_id }).catch(function () { return null; }).then(function (d) {
      var info = (d && d.info) || {};
      return withTimeout(TM.details('movie', m, info), 8000, null).then(function (t) { return [d, t]; });
    }).then(function (r) {
      if ($('#modal').hidden || S.lists.modal[0] !== m) return;
      renderMovie(m, r[0], r[1]);
    });
  }
  function renderMovie(m, d, t) {
    var info = (d && d.info) || {}, md = (d && d.movie_data) || {};
    if (md.container_extension && !m.container_extension) m.container_extension = md.container_extension;
    var c = cleanTitle(m.name);
    var o = {
      title: (t && t.title) || c.title,
      logo: t && pickLogo(t.images),
      backdrop: t && t.backdrop_path ? TM.img(t.backdrop_path, bdSize()) : arr(info.backdrop_path)[0] || '',
      poster: info.movie_image || info.cover_big || m.stream_icon || m._art || (t && TM.img(t.poster_path, 'w500')),
      year: String((t && t.release_date) || info.releasedate || info.release_date || c.year || '').slice(0, 4),
      genres: t && t.genres && t.genres.length ? t.genres.slice(0, 3).map(function (g) { return g.name; }).join(', ') : info.genre,
      runtime: t && t.runtime ? fmtRuntime(t.runtime) : info.duration ? String(info.duration).replace(/^00:/, '') : '',
      rating: (t && t.vote_average) || parseFloat(info.rating) || 0,
      tagline: t && t.tagline,
      plot: bestPlot(info.plot || info.description, t && t.overview),
      cast: t && t.credits && t.credits.cast && t.credits.cast.length ? tmdbCast(t.credits.cast) : providerCast(info.cast || info.actors),
      director: (t && t.credits ? (t.credits.crew || []).filter(function (x) { return x.job === 'Director'; }).map(function (x) { return x.name; }).slice(0, 2).join(', ') : '') || info.director,
      badges: qualityBadges(m.name)
    };
    artApply(o, 'movie', m.name);
    if (!m._art && o.poster) m._art = o.poster;
    if (isKids() && !kidsDetailsOk(t, 'movie')) {
      KIDS_CHECK.bad['movie:' + m.name] = 1; save('kidsCheck', KIDS_CHECK.bad);
      $('#mbox').innerHTML = kidsBlockedHTML(o); focusFirst($('#mbox')); return;
    }
    var r = resumes()['m:' + m.stream_id];
    var btns = r
      ? '<button class="f btn white" data-act="playMovie" data-resume="1" data-l="modal" data-i="0">' + ICON.play + 'Resume</button>' +
        '<button class="f btn" data-act="playMovie" data-l="modal" data-i="0">' + ICON.restart + 'Start Over</button>'
      : '<button class="f btn white" data-act="playMovie" data-l="modal" data-i="0">' + ICON.play + 'Play</button>';
    btns += favBtn('favMovie', isFav('movie', m)) + rmResumeBtn(m);
    btns += srcSwitchHTML(m);
    btns += trlBtnHTML(trlBase('movie', t, o.title, o.year, m));
    btns += artBtnHTML('movie');
    // The same movie in its original language and dubbed: one switch, like Sub | Dub for anime.
    if (m._alt) {
      var cur = m._alt.dub === m ? 'dub' : 'orig';
      btns += '<div class="subdub" role="group" aria-label="Language">' + ['orig', 'dub'].map(function (v) {
        return '<button class="f sd' + (cur === v ? ' on' : '') + '" data-act="movieLang" data-v="' + v + '">' + esc(v === 'dub' ? (m._alt.lang === 'Arabic' ? 'Arabic dub' : 'Dub') : 'Original') + '</button>';
      }).join('') + '</div>';
    }
    $('#mbox').innerHTML = heroHTML(o, btns) + '<div class="mbody">' + usbNoteHTML(m) + bodyHTML(o) + castHTML(o.cast) + '</div>';
    fillCastPhotos(o.cast);
    imdbAttach(m, t);
    ownDubAttach('movie', m);
    focusFirst($('#mbox'));
  }
  ACT.playMovie = function (el, list, i) {
    var m = list[i], r = el.getAttribute('data-resume') ? resumes()['m:' + m.stream_id] : null;
    // A USB title plays only with its stick plugged in.
    if (m._personal) {
      toast(arOr('Checking your USB stick…', 'جارٍ التحقق من ذاكرة USB…'), 1500);
      plCanPlay(m._personal.rel).then(function (ok) {
        if (!ok) { toast(arOr('Plug in the USB stick with this movie, then try again.', 'وصّل ذاكرة USB التي فيها هذا الفيلم ثم حاول مجدداً.'), 4500); return; }
        closeModal(true); playMovieItem(m, r ? r.t : 0);
      });
      return;
    }
    closeModal(true);
    playMovieItem(m, r ? r.t : 0);
  };
  function playMovieItem(m, at) {
    openPlayer({ kind: 'vod', title: cleanTitle(m.name).title, url: movieUrl(m), key: 'm:' + m.stream_id, startAt: at || 0,
      ref: { type: 'movie', item: m }, poster: m.stream_icon || m._art, back: m._back });
  }
  ACT.movieLang = function (el) {
    var m = S.lists.modal && S.lists.modal[0], v = el.getAttribute('data-v'); if (!m || !m._alt) return;
    save('movieLang.' + acct(), v);
    var target = m._alt[v]; if (target && target !== m) openMovie(target);
  };
  // In the player: the same movie in the other language, from the same moment.
  function movieSwitch(v) {
    var it = P.cur, m = it && it.ref && it.ref.type === 'movie' ? it.ref.item : null;
    if (!m || !m._alt || m._alt[v] === m) return;
    save('movieLang.' + acct(), v);
    toast(v === 'dub' ? 'Switching to the dubbed version…' : 'Switching to the original version…');
    var at = curT(); saveProgress(true);
    playMovieItem(m._alt[v], Math.max(0, at - 3));
  }
  ACT.favMovie = function (el, list, i) { favToggleAsk('movie', list[i], function (on) { el.innerHTML = on ? ICON.check : ICON.plus; }); };

  /* Anime Sub / Dub: providers usually list the subtitled and dubbed versions as two separate shows
     ("Naruto (Sub)", "Naruto [Dub]", or separate "Anime Subbed / Dubbed" categories). The show page finds both
     and shows a Sub | Dub switch; each profile's choice is remembered and used for the next anime too. */
  var SD_DUB = /\b(dub|dubbed|eng(lish)?\s?dub|arabic\s?dub|dublado|doblado|doublé|vf)\b|مدبلج|دبلجة/i;
  var SD_SUB = /\b(sub|subbed|subs|subtitled|vostfr|raw|eng(lish)?\s?sub)\b|مترجم|ترجمة/i;
  function sdKind(name, cat) { var s = String(name || '') + ' ' + String(cat || ''); return SD_DUB.test(s) ? 'dub' : SD_SUB.test(s) ? 'sub' : ''; }
  function sdBase(name) { return normT(String(name || '').replace(new RegExp(SD_DUB.source, 'gi'), ' ').replace(new RegExp(SD_SUB.source, 'gi'), ' ')); }
  function isAnime(sr, t, cat) {
    return /anime|أنمي|انمي/i.test(cat || '') || /anime/i.test(sr.name || '') ||
      !!(t && t.original_language === 'ja' && (t.genres || []).some(function (g) { return g.id === 16; }));
  }
  /* Finds the Sub and Dub versions of a show (used by the show page and by the player).
     Resolves to { sub, dub, mine } or null when the provider has only one version. Remembered per show. */
  function sameShow(a, b) { return !!a && !!b && String(a.series_id) === String(b.series_id); }
  // The show's name without Sub/Dub markers, years and tags, as people would type it ("Death Note").
  function plainAnimeTitle(name) {
    return cleanTitle(String(name || '').replace(new RegExp(SD_DUB.source, 'gi'), ' ').replace(new RegExp(SD_SUB.source, 'gi'), ' ')).title.replace(/[\[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  /* AniList (free, no key): the anime's official names (Japanese, English, alternatives) and year, so the two versions
     are found even under different names ("Shingeki no Kyojin" / "Attack on Titan"), and remakes from other years
     aren't mixed up. Remembered for 30 days. Resolves to { id, year, names: [normalised names] } or null. */
  function alAnime(name) {
    var title = plainAnimeTitle(name), year = +cleanTitle(name).year || 0;
    if (!title) return Promise.resolve(null);
    var ck = 'al2.' + title.toLowerCase() + '|' + (year || ''), c = pkCache(ck, 30);
    if (c) return Promise.resolve(c.m || null);
    var q = 'query($s:String){Page(perPage:8){media(search:$s,type:ANIME,sort:SEARCH_MATCH){id seasonYear format title{romaji english native} synonyms}}}';
    return withTimeout(anilist(q, { s: title }).then(function (d) {
      var list = (d && d.Page && d.Page.media) || [], nt = normT(title);
      var namesOf = function (m) { return [m.title && m.title.romaji, m.title && m.title.english].concat(m.synonyms || []).filter(Boolean); };
      // The entry whose name really is this title (and the same year when the provider gives one).
      var hit = list.filter(function (m) {
        return namesOf(m).some(function (n) { return normT(n) === nt; }) && (!year || !m.seasonYear || Math.abs(m.seasonYear - year) <= 1);
      })[0] || null;
      var out = hit ? { id: hit.id, year: hit.seasonYear || 0, names: namesOf(hit).map(function (n) { return normT(n); }).filter(Boolean) } : null;
      pkStore(ck, { m: out });
      return out;
    }), 7000, null).then(function (v) { return v || null; }, function () { return null; });
  }
  function findVersions(sr, t) {
    S.sdCache = S.sdCache || {};
    var sid = String(sr && sr.series_id);
    if (!sr || sid === 'undefined') return Promise.resolve(null);
    if (sid in S.sdCache) return Promise.resolve(S.sdCache[sid]);
    // The unmerged list: the lists show only one card per anime, but both versions are needed here.
    return Promise.all([rawApi('get_series'), api('get_series_categories')]).then(function (r) {
      var cats = {}; arr(r[1]).forEach(function (c) { cats[String(c.category_id)] = c.category_name; });
      var cat = cats[String(sr.category_id)] || '';
      var base = sdBase(sr.name);
      if (!base || !(isAnime(sr, t, cat) || sdKind(sr.name, cat))) return [r, cats, null, false];
      return alAnime(sr.name).then(function (al) { return [r, cats, al, true]; });
    }).then(function (x) {
      var r = x[0], cats = x[1], al = x[2], res = null;
      var base = sdBase(sr.name);
      if (x[3]) {
        // Names that count as this anime: the provider's name plus every official name from AniList.
        var names = {}; names[base] = 1;
        if (al) al.names.forEach(function (n) { names[n] = 1; });
        // Only other anime count: one of those names AND (an anime category, or marked Sub/Dub), never live action,
        // and the same year when known. (A live-action "Death Note" drama has the same name.)
        var myYear = +cleanTitle(sr.name).year || (al && al.year) || 0;
        var animeLike = function (x) {
          if (sameShow(x, sr)) return true;
          var cn = cats[String(x.category_id)] || '', n = String(x.name || '');
          if (/live[\s-]?action|\bdrama\b|مسلسل|دراما/i.test(n + ' ' + cn) && !/anime|أنمي|انمي/i.test(cn)) return false;
          var y = +cleanTitle(n).year;
          if (myYear && y && Math.abs(myYear - y) > 1) return false;
          return /anime|أنمي|انمي|cartoon|كرتون/i.test(cn) || !!sdKind(n, '');
        };
        var all = arr(r[0]).filter(function (x) { return names[sdBase(x.name)] && animeLike(x); }).map(function (x) { return { item: x, kind: sdKind(x.name, cats[String(x.category_id)]) }; });
        var subs = all.filter(function (v) { return v.kind === 'sub'; }), dubs = all.filter(function (v) { return v.kind === 'dub'; }), plain = all.filter(function (v) { return !v.kind; });
        // An unmarked copy counts as the other version when only one kind is marked.
        if (!subs.length && dubs.length) subs = plain; else if (!dubs.length && subs.length) dubs = plain;
        if (subs.length && dubs.length) {
          var mine = subs.some(function (v) { return sameShow(v.item, sr); }) ? 'sub' : 'dub';
          res = { sub: subs[0].item, dub: dubs[0].item, mine: mine };
        }
      }
      S.sdCache[sid] = res;
      (S.sdAnime = S.sdAnime || {})[sid] = !!x[3];   // Sub / Dub choices are only shown for anime
      return res;
    }).catch(function () { return null; });
  }
  /* Which audio exists for an anime (AniList's public data, no sign-in): the languages its main characters are voiced in.
     Japanese = the original (Sub); any other = a dub exists somewhere. AniList doesn't track Arabic.
     Metadata only: it says what exists, it never plays anything. Remembered for 30 days. */
  var AL_LANGS = [['ja', 'JAPANESE', 'Japanese'], ['en', 'ENGLISH', 'English'], ['es', 'SPANISH', 'Spanish'], ['pt', 'PORTUGUESE', 'Portuguese'],
    ['fr', 'FRENCH', 'French'], ['de', 'GERMAN', 'German'], ['it', 'ITALIAN', 'Italian'], ['ko', 'KOREAN', 'Korean']];
  function alAudio(name) {
    var title = plainAnimeTitle(name); if (!title) return Promise.resolve(null);
    var ck = 'al3.' + title.toLowerCase() + '|' + (cleanTitle(name).year || ''), c = pkCache(ck, 30);
    if (c) return Promise.resolve(c.a || null);
    var fields = AL_LANGS.map(function (l) { return l[0] + ': voiceActors(language: ' + l[1] + ') { id }'; }).join(' ');
    return alAnime(name).then(function (al) {
      // GraphQL refuses declared-but-unused variables, so declare only the one used.
      var q = 'query(' + (al ? '$id:Int' : '$s:String') + '){Media(' + (al ? 'id:$id' : 'search:$s') + ',type:ANIME){id episodes status characters(perPage:8,sort:[ROLE,RELEVANCE]){edges{' + fields + '}}}}';
      return withTimeout(anilist(q, al ? { id: al.id } : { s: title }), 8000, null);
    }).then(function (d) {
      var m = d && d.Media, have = {};
      if (m) ((m.characters && m.characters.edges) || []).forEach(function (e) { AL_LANGS.forEach(function (l) { if (e[l[0]] && e[l[0]].length) have[l[0]] = 1; }); });
      var out = m ? { langs: AL_LANGS.filter(function (l) { return have[l[0]]; }).map(function (l) { return l[2]; }), episodes: m.episodes || 0, status: m.status || '' } : null;
      pkStore(ck, { a: out });
      return out;
    }, function () { return null; });
  }
  function audioInfoAttach(sr, t) {
    // Anime only, and only what's on Vulture TV (plus your own dub files on a USB stick), not what exists elsewhere.
    Promise.all([findVersions(sr, t), dubScan()]).then(function (r) {
      if ($('#modal').hidden || S.lists.modal[0] !== sr) return;
      var sid = String(sr.series_id); if (!(S.sdAnime && S.sdAnime[sid])) return;
      var pair = r[0], names = {}; names[normT(plainAnimeTitle(sr.name))] = 1;
      var usb = DUB.lib && DUB.lib.shows.some(function (s) { return names[s.key]; });
      var mine = sdKind(sr.name, '') || 'sub';
      var have = pair ? ['Sub (original Japanese voices)', 'Dub'] : [mine === 'dub' ? 'Dub only' : 'Sub only (original Japanese voices)'];
      if (usb) have.push('Dub from your USB stick');
      var box = $('#mbox .mbody'); if (!box || $('.al-audio', box)) return;
      box.insertAdjacentHTML('afterbegin', '<div class="al-audio"><b>' + esc(arOr('Versions on ' + APP + '', 'الإصدارات على ' + APP_AR + '')) + '</b><span>' + esc(have.join(' · ')) + '</span></div>');
    }).catch(function () {});
  }
  function subDubAttach(sr, t) {
    audioInfoAttach(sr, t);
    findVersions(sr, t).then(function (v) {
      if ($('#modal').hidden || S.lists.modal[0] !== sr || !v) return;
      var mine = v.mine;
      S.subdub = { sub: v.sub, dub: v.dub };
      var pref = load('animePref.' + acct(), '');
      if (pref && pref !== mine && !S.sdNoAuto) { toast(pref === 'dub' ? 'Showing the dubbed version' : 'Showing the subtitled version'); openSeries(S.subdub[pref], true); return; }
      var box = $('#mbox .bb-btns'); if (!box) return;
      box.insertAdjacentHTML('beforeend', '<div class="subdub" role="group" aria-label="Sub or Dub"><button class="f sd' + (mine === 'sub' ? ' on' : '') + '" data-act="subDub" data-v="sub" title="Original voices with subtitles">Sub</button>' +
        '<button class="f sd' + (mine === 'dub' ? ' on' : '') + '" data-act="subDub" data-v="dub" title="Voices in your language">Dub</button></div>');
    });
  }
  ACT.subDub = function (el) {
    var v = el.getAttribute('data-v'), it = S.subdub && S.subdub[v];
    save('animePref.' + acct(), v);
    if (it && S.lists.modal[0] !== it) openSeries(it, true);
  };

  /* TV show */
  ACT.openSeries = function (el, list, i) { openSeries(srcPick(list[i])); };
  function openSeries(sr, fromSwitch) {
    S.sdNoAuto = !!fromSwitch;
    openModal(loadingDialog(sr.cover || sr._art, sr.name));
    S.lists.modal = [sr];
    api('get_series_info', { series_id: sr.series_id }).then(function (d) {
      return withTimeout(TM.details('tv', sr, (d && d.info) || {}), 8000, null).then(function (t) { return [d, t]; });
    }).then(function (r) {
      if ($('#modal').hidden || S.lists.modal[0] !== sr) return;
      renderSeries(sr, r[0] || {}, r[1]);
    }).catch(function (e) {
      if ($('#modal').hidden) return;
      $('#mbox').innerHTML = heroHTML({ title: cleanTitle(sr.name).title, poster: sr.cover }, '') + '<div class="mbody">' + errHTML(e, 'closeModal') + '</div>';
      focusFirst($('#mbox'));
    });
  }
  function renderSeries(sr, d, t) {
    var info = d.info || {}, eps = d.episodes || {};
    var seasons = Object.keys(eps).filter(function (s) { return arr(eps[s]).length; }).sort(function (a, b) { return a - b; });
    var c = cleanTitle(sr.name);
    var o = {
      title: (t && t.name) || c.title,
      logo: t && pickLogo(t.images),
      backdrop: t && t.backdrop_path ? TM.img(t.backdrop_path, bdSize()) : arr(info.backdrop_path)[0] || '',
      poster: info.cover || sr.cover || sr._art || (t && TM.img(t.poster_path, 'w500')),
      year: String((t && t.first_air_date) || info.releaseDate || info.release_date || c.year || '').slice(0, 4),
      genres: t && t.genres && t.genres.length ? t.genres.slice(0, 3).map(function (g) { return g.name; }).join(', ') : info.genre,
      runtime: seasons.length ? seasons.length + (seasons.length === 1 ? ' Season' : ' Seasons') : '',
      rating: (t && t.vote_average) || parseFloat(info.rating) || 0,
      tagline: t && t.tagline,
      plot: bestPlot(info.plot, t && t.overview),
      cast: t && t.aggregate_credits && t.aggregate_credits.cast && t.aggregate_credits.cast.length ? tmdbCast(t.aggregate_credits.cast) : providerCast(info.cast),
      director: (t && t.created_by && t.created_by.length ? t.created_by.map(function (x) { return x.name; }).slice(0, 2).join(', ') : '') || info.director,
      creatorLabel: t && t.created_by && t.created_by.length ? 'Created by' : 'Director',
      badges: qualityBadges(sr.name)
    };
    artApply(o, 'tv', sr.name);
    if (!sr._art && o.poster) sr._art = o.poster;
    if (isKids() && !kidsDetailsOk(t, 'tv')) {
      KIDS_CHECK.bad['tv:' + sr.name] = 1; save('kidsCheck', KIDS_CHECK.bad);
      $('#mbox').innerHTML = kidsBlockedHTML(o); focusFirst($('#mbox')); return;
    }
    var lists = {};
    seasons.forEach(function (s) {
      lists[s] = arr(eps[s]);
      lists[s].forEach(function (ep, i) { ep._series = o.title; ep._season = s; ep._poster = o.poster; ep._back = o.backdrop; ep._sr = sr; ep._i = i; });
    });
    var rs = resumes(), best = null;
    seasons.forEach(function (s) {
      lists[s].forEach(function (ep, i) { var r = rs['e:' + ep.id]; if (r && (!best || r.at > best.r.at)) best = { s: s, i: i, r: r }; });
    });
    var cur = best ? best.s : seasons[0];
    var btns = '';
    if (seasons.length) {
      var target = best || { s: seasons[0], i: 0 };
      S.lists.target = lists[target.s];
      var tep = lists[target.s][target.i];
      btns = '<button class="f btn white" data-act="playEp" data-l="target" data-i="' + target.i + '">' + ICON.play +
        (best ? 'Resume S' + target.s + ':E' + (tep.episode_num || target.i + 1) : 'Play') + '</button>';
    }
    btns += favBtn('favSeries', isFav('series', sr)) + rmResumeBtn(sr) + srcSwitchHTML(sr);
    if (t && t.id) { S.rtShow = { t: t, title: o.title }; btns += '<button class="f btn" data-act="ratings">' + ICON.star + 'Ratings</button>'; }
    var trB = trlBase('tv', t, o.title, o.year, sr);
    btns += trlBtnHTML(trB);
    btns += artBtnHTML('tv');
    $('#mbox').innerHTML = heroHTML(o, btns) + '<div class="mbody">' + usbNoteHTML(sr) + bodyHTML(o) +
      (seasons.length ? '<div class="msec"><div class="msec-head"><h3>Episodes</h3><div class="stabs">' + seasons.map(function (s) {
        return '<button class="f stab' + (s === cur ? ' on' : '') + '" data-act="season" data-s="' + esc(s) + '">Season ' + esc(s) + '</button>';
      }).join('') + '</div></div><div id="epList"></div></div>' : '<div class="msec"><p class="empty">No episodes are available for this show yet.</p></div>') +
      castHTML(o.cast) + '</div>';
    fillCastPhotos(o.cast);
    subDubAttach(sr, t);
    ownDubAttach('tv', sr);
    imdbAttach(sr, t);
    var have = haveEps(eps), ups = [];
    nextEpAttach(sr, t, have);
    S.upShow = { sr: sr, title: o.title, poster: o.poster };
    // Upcoming episodes (and whole seasons only announced so far) join the season list.
    if (seasons.length) upcomingFor(sr, t, have).then(function (l) {
      if ($('#modal').hidden || S.lists.modal[0] !== sr || !l.length) return;
      ups = l;
      // The next episode (TVMaze's exact times are better than TMDB's dates) for the Trailers panel.
      var nx = l.filter(function (x) { return x.t > Date.now(); })[0];
      if (nx) {
        trB.up = { s: +nx.s, e: +nx.e, n: nx.n || '', t: nx.t };
        if (!trB.seasons.some(function (z) { return z.s === +nx.s; })) trB.seasons.push({ s: +nx.s, air: '', future: true });
      }
      var tabs = $('#mbox .stabs');
      l.forEach(function (x) {
        var s = String(x.s);
        if (lists[s] || !tabs || $('.stab[data-s="' + s + '"]', tabs)) return;
        lists[s] = []; lists[s]._soon = true;
        tabs.insertAdjacentHTML('beforeend', '<button class="f stab soon" data-act="season" data-s="' + esc(s) + '">Season ' + esc(s) + ' · Soon</button>');
      });
      drawSeason(cur);
    });

    function drawSeason(s) {
      var list = lists[s] || [], box = $('#epList'); if (!box) return;
      S.lists.eps = list;
      var ae = document.activeElement, keep = ae && box.contains(ae) ? [ae.getAttribute('data-act'), ae.getAttribute('data-i')] : null;
      var r = resumes();
      var up = ups.filter(function (x) { return String(x.s) === String(s); });
      S.lists.upEps = up;
      box.innerHTML = list.map(function (ep, i) {
        var ei = ep.info || {}, n = ep.episode_num || i + 1;
        var img = epImg(ep, s, n);
        // Provider episode titles are often just "Show Name - S02E01"; use the real episode name from TMDB when we have it.
        var title = ep._name && (!ep.title || /^(episode|ep\.?|e)\s*\d+$/i.test(ep.title) || /\bS\d{1,2}\s*E\d{1,3}\b/i.test(ep.title) || sameTitle(ep.title.replace(/\s*[-–:]?\s*S\d+\s*E\d+.*$/i, ''), sr.name))
          ? ep._name : (ep.title || 'Episode ' + n);
        var desc = bestPlot(ei.plot, ep._overview);
        var dur = ei.duration ? String(ei.duration).replace(/^00:/, '') : '';
        var rp = r['e:' + ep.id];
        return '<div class="f eprow" tabindex="0" data-act="playEp" data-l="eps" data-i="' + i + '"><div class="epn">' + esc(n) + '</div>' +
          '<div class="epthumb"' + (img ? ' style="background-image:url(\'' + esc(img) + '\')"' : '') + '><span class="pl">' + ICON.play + '</span>' +
          (rp ? '<div class="prog"><i style="width:' + Math.round(rp.t / (rp.d || 1) * 100) + '%"></i></div>' : '') + '</div>' +
          '<div class="eptext"><div class="eptop"><span class="ept">' + esc(title) + '</span><span class="epdur">' + esc(dur) + '</span></div>' +
          (desc ? '<div class="epd">' + esc(desc) + '</div>' : '') + '</div></div>';
      }).join('') + (up.length ? '<h4 class="up-head">' + (list.length ? 'Coming up' : 'Episodes announced so far') + '</h4>' + up.map(function (x, i) { return upRow(x, i, sr.series_id); }).join('') : '') +
        (trB.up && String(trB.up.s) === String(s) ? (function () {
          var c = { kind: 'tv', tmdb: trB.tmdb, s: trB.up.s, e: trB.up.e }, has = trlBest(trlGet(c));
          return '<div class="trl-acts up-trl"><button class="f btn" data-act="trlEp">' + ICON.film + (has ? 'Watch Episode Trailer' : 'Find Episode Trailer') + ' · ' + trB.up.s + '.' + trB.up.e + '</button></div>';
        })() : '');
      if (keep) { var k = $('[data-act="' + keep[0] + '"][data-i="' + keep[1] + '"]', box); if (k) k.focus(); }
    }
    ACT.season = function (el) {
      cur = el.getAttribute('data-s');
      $$('.stab').forEach(function (b) { b.classList.toggle('on', b === el); });
      drawSeason(cur); enrichSeason(cur);
    };
    function enrichSeason(s) {
      if (!t || !t.id || !lists[s] || lists[s]._enriched || lists[s]._soon) return;
      TM.season(t.id, s).then(function (sd) {
        if (!sd || !sd.episodes) return;
        lists[s]._enriched = true;
        var byNum = {};
        sd.episodes.forEach(function (e) { byNum[e.episode_number] = e; });
        lists[s].forEach(function (ep, i) {
          var e = byNum[+(ep.episode_num || i + 1)]; if (!e) return;
          ep._still = TM.img(e.still_path, 'w300'); ep._overview = e.overview; ep._name = e.name;
        });
        if (s === cur && !$('#modal').hidden) drawSeason(s);
      });
    }
    if (seasons.length) { drawSeason(cur); enrichSeason(cur); }
    focusFirst($('#mbox'));
  }
  /* Ratings: every episode's score in a grid (seasons across, episodes down), coloured like IMDb's ratings chart.
     Scores are TMDB viewers' ratings (out of 10). Uses the same overlay as the Genres menu; Back closes it. */
  /* ---------- IMDb ratings (through OMDb) ----------
     IMDb has no free official API. OMDb (omdbapi.com, free key, 1,000 lookups a day) returns IMDb's own ratings and
     vote counts, for a title and for every episode of a season. Used for the Ratings grid and the rating on show and
     movie pages when a key is set (Settings → Developer Options); otherwise TMDB's ratings are shown as before.
     Remembered for a day, so a show costs one lookup plus one per season. */
  function omdbKey() { return load('omdbKey', '') || HOUSE.omdb || ''; }
  function imdbIdOf(t) { return (t && (t.imdb_id || (t.external_ids && t.external_ids.imdb_id))) || ''; }
  function omdb(q, key) {
    // A key that was just refused (not activated yet, or over today's limit) isn't retried for 10 minutes.
    if (!key && S.omdbBad && Date.now() - S.omdbBad < 6e5) return Promise.reject(err('omdbkey'));
    var bad = function (d) {
      var e = err(/api key/i.test((d && d.Error) || '') ? 'omdbkey' : /limit/i.test((d && d.Error) || '') ? 'omdblimit' : 'omdbnone'); e.msg = d && d.Error;
      if (!key && e.kind !== 'omdbnone') S.omdbBad = Date.now();
      throw e;
    };
    return fetchJson('https://www.omdbapi.com/?apikey=' + enc(key || omdbKey()) + '&' + q, 12000).then(function (d) {
      if (!d || d.Response === 'False') bad(d);
      return d;
    }, function (e) { if (e && (e.status === 401 || e.status === 403)) bad({ Error: 'Invalid API key' }); throw e; });
  }
  function num(v) { var n = parseFloat(String(v || '').replace(/,/g, '')); return isFinite(n) ? n : 0; }
  /* How often ratings refresh: a show's overall score every 12 hours; a season that's airing now (an episode out in
     the last 30 days) every 6 hours, since new episodes' scores move fast; older seasons once a week. */
  var RT_TITLE_DAYS = 0.5, RT_AIRING_DAYS = 0.25, RT_OLD_DAYS = 7;
  function seasonFresh(eps) {
    var recent = Date.now() - 30 * 864e5;
    return arr(eps).some(function (e) { var d = Date.parse(e.d); return !d || d > recent; }) ? RT_AIRING_DAYS : RT_OLD_DAYS;
  }
  function imdbTitle(id) {
    if (!id || !omdbKey()) return Promise.resolve(null);
    var c = pkCache('om.t.' + id, RT_TITLE_DAYS); if (c) return Promise.resolve(c.r ? c : null);
    return omdb('i=' + enc(id)).then(function (d) {
      var r = { r: num(d.imdbRating), v: num(d.imdbVotes), seasons: num(d.totalSeasons) };
      pkStore('om.t.' + id, r); return r.r ? r : null;
    }, function (e) { if (e && e.kind === 'omdbnone') pkStore('om.t.' + id, { r: 0 }); return null; });
  }
  function imdbSeason(id, n) {
    var ck = 'om.s.' + id + '.' + n, c = pkCache(ck, RT_OLD_DAYS);
    // Still fresh for this kind of season (airing: 6 hours, older: a week)?
    if (c) { var raw = load('pk.' + ck, null); if (raw && Date.now() - raw.at < seasonFresh(c.e) * 864e5) return Promise.resolve(c.e); }
    var old = c ? c.e : null;
    return omdb('i=' + enc(id) + '&Season=' + n).then(function (d) {
      var eps = arr(d.Episodes).map(function (e) { return { e: num(e.Episode), n: e.Title || '', v: num(e.imdbRating), d: e.Released || '', id: /^tt\d+$/.test(e.imdbID || '') ? e.imdbID : '' }; }).filter(function (e) { return e.e; });
      pkStore(ck, { e: eps }); return eps;
    }, function () { return old; });   // offline or out of lookups: the last ratings we had
  }
  // The rating pill on a show or movie page becomes IMDb's (yellow IMDb badge) when it's known.
  function imdbAttach(item, t) {
    var id = imdbIdOf(t); if (!id || !omdbKey()) return;
    imdbTitle(id).then(function (r) {
      // IMDb's official numbers from today's file, when the Ratings grid has fetched them for this show.
      var off = pkCache('om.d.' + id, 0.25);
      if (off && off.r && off.r[id]) r = { r: off.r[id][0], v: off.r[id][1] };
      if (!r || $('#modal').hidden || S.lists.modal[0] !== item) return;
      var meta = $('#mbox .mmeta'); if (!meta) return;
      var pill = $('.rate', meta), html = '<span class="imdb-b">IMDb</span> ' + r.r.toFixed(1) + (r.v ? '<small>' + compactNum(r.v) + '</small>' : '');
      if (pill) { pill.classList.add('imdb'); pill.innerHTML = html; } else meta.insertAdjacentHTML('beforeend', '<span class="rate imdb">' + html + '</span>');
    });
  }
  /* IMDb's official daily ratings file (LG TV: the background service downloads it once a day and looks ids up).
     Resolves to { r: { ttId: [rating, votes] }, date } or null where the service isn't available or can't get it.
     Answers are remembered for 6 hours per show. */
  var HAS_IMDB_FILE = HAS_SVC;
  function imdbOfficial(showId, ids) {
    if (!HAS_IMDB_FILE || !ids.length) return Promise.resolve(null);
    var ck = 'om.d.' + showId, c = pkCache(ck, 0.25);
    if (c && ids.every(function (id) { return id in c.r || (c.miss || {})[id]; })) return Promise.resolve(c);
    return new Promise(function (ok) {
      var done = false, fin = function (v) { if (!done) { done = true; ok(v); } };
      setTimeout(function () { fin(null); }, 90000);
      try {
        S.imdbBridge = lunaCall('imdbRatings', { ids: ids }, function (r) {
          if (!r || r.returnValue === false || !r.ok) { fin(null); return; }
          var miss = {}; ids.forEach(function (id) { if (!(id in r.r)) miss[id] = 1; });
          var out = { r: r.r || {}, miss: miss, date: r.date || Date.now() };
          pkStore(ck, out); fin(out);
        });
      } catch (e) { fin(null); }
    });
  }
  function compactNum(n) { return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n); }
  function rtClass(v) { return !v ? 'rt-na' : v >= 9.5 ? 'rt-95' : v >= 9 ? 'rt-9' : v >= 8 ? 'rt-8' : v >= 7 ? 'rt-7' : v >= 6 ? 'rt-6' : v >= 5 ? 'rt-5' : 'rt-4'; }
  ACT.ratings = function () {
    var m = S.rtShow; if (!m) return;
    var t = m.t, g = $('#genres');
    var seasons = arr(t.seasons).filter(function (s) { return s.season_number > 0 && s.episode_count > 0; }).slice(-15);
    S.rtOpen = true;
    var id = imdbIdOf(t), useImdb = !!(id && omdbKey());
    var pill = function (src, r, v) {
      return '<span class="rt-all">' + (src === 'imdb' ? '<span class="imdb-b">IMDb</span>' : ICON.star) + Number(r).toFixed(1) +
        '<small>/10' + (v ? ' · ' + Number(v).toLocaleString(LOCALE) + arOr(' votes', ' تقييم') : '') + '</small></span>';
    };
    g.innerHTML = '<div class="gnr-box rt-box"><div class="gnr-head"><h2>' + esc(m.title) + ' · Ratings</h2><span id="rtTop">' +
      (!useImdb && t.vote_average ? pill('tmdb', t.vote_average, t.vote_count) : '') + '</span>' +
      '<button class="f mclose" data-act="closeRatings" aria-label="Close" style="position:static;margin-left:auto">' + ICON.close + '</button></div>' +
      '<div class="rt-body" id="rtBody"><div class="loading">Loading ratings…</div></div><div class="rt-info" id="rtInfo"></div></div>';
    g.hidden = false;
    var cb = $('.mclose', g); if (cb) cb.focus();
    var now = Date.now();
    // Episodes as { e, n, v (rating), c (votes; -1 = IMDb, not given per episode) }, one column per season.
    var fromTmdb = function () {
      return Promise.all(seasons.map(function (s) { return TM.season(t.id, s.season_number); })).then(function (sd) {
        return { src: 'tmdb', cols: sd.map(function (d, i) {
          return { s: seasons[i].season_number, eps: arr(d && d.episodes).filter(function (e) { return e.air_date && Date.parse(e.air_date) <= now; })
            .map(function (e) { return { e: e.episode_number, n: e.name, v: e.vote_count ? e.vote_average : 0, c: e.vote_count || 0 }; }) };
        }) };
      });
    };
    var fromImdb = function () {
      return Promise.all([imdbTitle(id)].concat(seasons.map(function (s) { return imdbSeason(id, s.season_number); }))).then(function (r) {
        var ss = r.slice(1); if (!ss.some(function (x) { return x && x.length; })) return null;
        if (r[0] && S.rtOpen) $('#rtTop').innerHTML = pill('imdb', r[0].r, r[0].v);
        return { src: 'imdb', cols: ss.map(function (eps, i) {
          return { s: seasons[i].season_number, eps: arr(eps).filter(function (e) { return e.v || (Date.parse(e.d) <= now); }).map(function (e) { return { e: e.e, n: /^Episode #\d/i.test(e.n || '') ? '' : e.n, v: e.v, c: -1, id: e.id || '' }; }) };
        }) };
      });
    };
    // TMDB gives the real names for OMDb's placeholders ("Episode #2.2"). Its scores are only used (marked as TMDB)
    // where IMDb's official numbers can't be had: OMDb is a few days behind on brand-new episodes.
    var fillGaps = function (x, scores) {
      return fromTmdb().then(function (tm) {
        x.cols.forEach(function (c) {
          var tc = tm.cols.filter(function (y) { return y.s === c.s; })[0]; if (!tc) return;
          tc.eps.forEach(function (te) {
            var ie = c.eps.filter(function (y) { return y.e === te.e; })[0];
            // OMDb's placeholder names ("Episode #2.2") get the real title from TMDB.
            if (ie && (!ie.n || /^Episode #\d/i.test(ie.n)) && te.n) ie.n = te.n;
            if (!scores) return;
            if (ie && !ie.v && te.v) { ie.v = te.v; ie.c = te.c; ie.alt = 1; }
            else if (!ie) c.eps.push({ e: te.e, n: te.n, v: te.v, c: te.c, alt: te.v ? 1 : 0 });
          });
        });
        return x;
      }, function () { return x; });
    };
    // LG TV: every score is then replaced with IMDb's official number from today's ratings file.
    var official = function (res) {
      var ids = [];
      res.cols.forEach(function (c) { c.eps.forEach(function (x) { if (x.id) ids.push(x.id); }); });
      $('#rtInfo').textContent = arOr('Getting today\'s numbers from IMDb…', 'جارٍ جلب أرقام اليوم من IMDb…');
      imdbOfficial(id, ids.concat([id])).then(function (off) {
        if (!S.rtOpen) return;
        if (!off) { fillGaps(res, true).then(function (r2) { if (S.rtOpen) draw(r2); }); return; }
        res.cols.forEach(function (c) { c.eps.forEach(function (x) { var o = x.id && off.r[x.id]; if (o) { x.v = o[0]; x.c = o[1]; x.alt = 0; } }); });
        res.official = off.date;
        if (off.r[id]) $('#rtTop').innerHTML = pill('imdb', off.r[id][0], off.r[id][1]);
        draw(res);
      });
    };
    var flow = useImdb ? fromImdb().then(function (x) { return x ? fillGaps(x, !HAS_IMDB_FILE) : fromTmdb(); }, fromTmdb) : fromTmdb();
    flow.then(function (res) {
      if (!S.rtOpen) return;
      if (res.src === 'tmdb' && useImdb && t.vote_average) $('#rtTop').innerHTML = pill('tmdb', t.vote_average, t.vote_count);
      draw(res);
      if (res.src === 'imdb' && HAS_IMDB_FILE) official(res);
    });
    function draw(res) {
      var ae = document.activeElement, keepK = ae && ae.classList && ae.classList.contains('rt-cell') ? ae.getAttribute('data-k') : null;
      S.rtSrc = res.src;
      var cols = res.cols.filter(function (c) { return c.eps.length; });
      if (!cols.length) { $('#rtBody').innerHTML = '<div class="empty">No episode ratings yet.</div>'; return; }
      var maxE = Math.max.apply(null, cols.map(function (c) { return Math.max.apply(null, c.eps.map(function (x) { return x.e; })); })), all = [];
      var html = '<div class="rt-grid" style="grid-template-columns:3rem repeat(' + cols.length + ',minmax(2.6rem,1fr))"><span class="rt-h"></span>' +
        cols.map(function (c) { return '<span class="rt-h">S' + c.s + '</span>'; }).join('');
      for (var e = 1; e <= maxE; e++) {
        html += '<span class="rt-h">E' + e + '</span>';
        cols.forEach(function (c) {
          var x = c.eps.filter(function (y) { return y.e === e; })[0];
          if (!x) { html += '<span class="rt-empty"></span>'; return; }
          var k = all.push({ s: c.s, e: x.e, n: x.n, v: x.v, c: x.c, alt: x.alt }) - 1;
          html += '<button class="f rt-cell ' + rtClass(x.v) + (x.alt ? ' rt-alt' : '') + '" data-k="' + k + '">' + (x.v ? x.v.toFixed(1) : '–') + '</button>';
        });
      }
      // Each season's average (rated episodes only).
      html += '<span class="rt-sep"></span><span class="rt-h">AVG.</span>' + cols.map(function (c) {
        var r = c.eps.filter(function (x) { return x.v; }), a = r.length ? r.reduce(function (s, x) { return s + x.v; }, 0) / r.length : 0;
        return '<span class="rt-avg ' + rtClass(a) + '">' + (a ? a.toFixed(1) : '–') + '</span>';
      }).join('');
      html += '</div>';
      var rated = all.filter(function (x) { return x.v && (x.c < 0 || x.c >= 3); }).sort(function (a, b) { return b.v - a.v; });
      var line = function (x) { return x.s + '.' + x.e + ' ' + (x.n || '') + ' (' + x.v.toFixed(1) + ')'; };
      var legend = [['rt-95', '9.5+'], ['rt-9', '9–9.5'], ['rt-8', '8–9'], ['rt-7', '7–8'], ['rt-6', '6–7'], ['rt-5', '5–6'], ['rt-4', 'Under 5']].map(function (l) { return '<span class="rt-key ' + l[0] + '">' + l[1] + '</span>'; }).join('');
      $('#rtBody').innerHTML = (rated.length > 2 ? '<div class="rt-best"><span><b>Best:</b> ' + esc(line(rated[0])) + '</span><span><b>Lowest:</b> ' + esc(line(rated[rated.length - 1])) + '</span></div>' : '') +
        html + '<div class="rt-legend">' + legend + '<span class="rt-src">' + (res.official ? esc(arOr('IMDb\'s official ratings, updated ', 'تقييمات IMDb الرسمية، محدّثة ') + new Date(res.official).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' }) + arOr(' · refreshed daily', ' · تتحدّث يومياً')) : res.src === 'imdb' ? (all.some(function (x) { return x.alt && x.v; }) ? '<span class="rt-key rt-alt-key">8.0</span> ' + esc(arOr('= TMDB score (not on IMDb yet)', '= تقييم TMDB (غير متوفر على IMDb بعد)')) + ' · ' : '') + esc(arOr('Ratings from IMDb (through OMDb) · new episodes refresh every 6 hours', 'التقييمات من IMDb (عبر OMDb) · تتحدّث الحلقات الجديدة كل 6 ساعات')) : 'Ratings from TMDB viewers' + (useImdb ? '' : ' · add a free OMDb key in Developer Options for IMDb ratings')) + '</span></div>';
      S.rtCells = all;
      $$('.rt-cell', $('#rtBody')).forEach(function (b) {
        b.addEventListener('focus', function () {
          var x = S.rtCells[+b.getAttribute('data-k')];
          $('#rtInfo').textContent = x.s + '.' + x.e + ' · ' + (x.n || arOr('Episode ', 'الحلقة ') + x.e) + ' · ' + (x.v ? x.v.toFixed(1) + '/10' + (x.alt ? arOr(' on TMDB (not rated on IMDb yet)', ' على TMDB (لم يُقيّم على IMDb بعد)') : x.c < 0 ? arOr(' on IMDb', ' على IMDb') : ' (' + Number(x.c).toLocaleString(LOCALE) + arOr(x.c === 1 ? ' vote)' : ' votes)', ' تقييم)')) : arOr('not rated yet', 'لم تُقيّم بعد'));
        });
      });
      if (keepK != null) { var kb = $('.rt-cell[data-k="' + keepK + '"]', $('#rtBody')); if (kb) kb.focus(); }
      if (res.official && !keepK) $('#rtInfo').textContent = '';
    }
  };
  function closeRatings() {
    var g = $('#genres'); if (!S.rtOpen) return;
    S.rtOpen = false; g.hidden = true; g.innerHTML = '';
    var b = $('#mbox [data-act="ratings"]'); if (b) b.focus();
  }
  ACT.closeRatings = function () { closeRatings(); };

  /* ---------- Trailers & previews ----------
     Nothing is looked up until you press Find Trailer (browsing never uses YouTube quota). Then:
     1) TMDB's own list of videos for that movie / show / season / episode (free, no YouTube quota);
     2) only if that has nothing trustworthy and a YouTube key is set: ONE YouTube search (100 quota units) for that exact
        title, season or episode, then one cheap check of the results (1 unit: channel, embeddable, removed).
     Only small details are kept (video id, names, dates), never the videos. Trailers are picked automatically only from
     official channels (checked by channel id, never by name), trusted promo channels, channels you chose to trust, or
     TMDB's own list; anything else is shown only on request, marked "Unverified". */
  var YT_SEARCH_COST = 100, YT_CHECK_COST = 1;
  // Handle, the channel's exact real name (so a wrong or someone else's handle is ignored), kind.
  // Checked against YouTube on 2 Dec 2026. Version 2: the list Vulture TV remembers is rebuilt when this changes.
  var TRUST_VER = 2;
  var TRUST_HANDLES = [
    ['@Showtime', /^showtime$/i, 'official'], ['@paramountplus', /^paramount\s*(plus|\+)$/i, 'official'], ['@ParamountPictures', /^paramount pictures$/i, 'official'],
    ['@Netflix', /^netflix$/i, 'official'], ['@PrimeVideo', /^prime video$/i, 'official'], ['@HBO', /^hbo$/i, 'official'], ['@HBOMax', /^hbo max$/i, 'official'],
    ['@max', /^max$/i, 'official'], ['@DisneyPlus', /^disney\s*(plus|\+)$/i, 'official'], ['@AppleTV', /^apple tv\+?$/i, 'official'], ['@hulu', /^hulu$/i, 'official'],
    ['@FXNetworks', /^fx networks$/i, 'official'], ['@amcplus', /^amc\+$/i, 'official'], ['@peacock', /^peacock$/i, 'official'], ['@STARZ', /^starz$/i, 'official'],
    ['@Crunchyroll', /^crunchyroll$/i, 'official'], ['@SonyPictures', /^sony pictures( entertainment)?$/i, 'official'], ['@warnerbros', /^warner bros\.?$/i, 'official'],
    ['@WarnerBrosTV', /^warner bros\.? tv$/i, 'official'], ['@UniversalPictures', /^universal pictures$/i, 'official'], ['@20thCenturyStudios', /^20th century studios$/i, 'official'],
    ['@marvel', /^marvel entertainment$/i, 'official'], ['@LionsgateMovies', /^lionsgate movies$/i, 'official'], ['@A24', /^a24$/i, 'official'],
    ['@NBC', /^nbc$/i, 'official'], ['@CBS', /^cbs$/i, 'official'], ['@ABC', /^abc$/i, 'official'], ['@BBC', /^bbc$/i, 'official'], ['@OSNplus', /^osnplus$/i, 'official'],
    ['@TVPromos', /^tv promos$/i, 'promo']
  ];
  function ytOwnKey() { return load('ytKey', ''); }
  function ytKey() { return ytOwnKey() || HOUSE.youtube || ''; }
  function ytSrc() { return ytOwnKey() ? 'own' : HOUSE.youtube ? 'built' : ''; }
  // Usage is counted per key (a different key = a different count). Only the last 4 characters are kept as a label.
  function ytFp() { var k = ytKey(); return k ? ytSrc() + ':' + k.slice(-4) : ''; }
  // YouTube's daily quota resets at midnight Pacific Time (UTC-8, or UTC-7 in US daylight time).
  function ptOffsetH(ms) {
    var y = new Date(ms).getUTCFullYear();
    var nthSun = function (m, n) { var first = (7 - new Date(Date.UTC(y, m, 1)).getUTCDay()) % 7 + 1; return Date.UTC(y, m, first + (n - 1) * 7); };
    return ms >= nthSun(2, 2) + 10 * 36e5 && ms < nthSun(10, 1) + 9 * 36e5 ? -7 : -8;
  }
  function ptDay(ms) { return new Date(ms + ptOffsetH(ms) * 36e5).toISOString().slice(0, 10); }
  function ptNextReset(ms) {
    var l = new Date(ms + ptOffsetH(ms) * 36e5), mid = Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate() + 1);
    return mid - ptOffsetH(mid + 9 * 36e5) * 36e5;
  }
  function ytUsage(fp) {
    fp = fp || ytFp();
    var u = load('ytUse', {})[fp], day = ptDay(Date.now());
    if (!u || u.day !== day) u = { day: day, units: 0, n: {}, u: {}, last: u ? u.last : 0, blocked: 0 };
    return u;
  }
  function ytSaveUsage(u, fp) { var all = load('ytUse', {}); all[fp || ytFp()] = u; save('ytUse', all); }
  // Counts real requests only (retries too). Cached results never reach this.
  function ytCount(cat, units, fp) {
    fp = fp || ytFp(); if (!fp) return;
    var u = ytUsage(fp);
    u.units += units; u.u[cat] = (u.u[cat] || 0) + units;
    if (units >= YT_SEARCH_COST) u.n[cat] = (u.n[cat] || 0) + 1;
    u.last = Date.now(); ytSaveUsage(u, fp);
  }
  function ytQuota() { return +CFG.ytQuota > 0 ? +CFG.ytQuota : 10000; }
  function ytLeft() { var u = ytUsage(); return u.blocked > Date.now() ? 0 : Math.max(0, ytQuota() - u.units); }
  function ytSearchesLeft() { return Math.floor(ytLeft() / YT_SEARCH_COST); }
  // One YouTube Data API request: same request at once = one call; short retries for passing failures only
  // (never for a used-up quota or a wrong key).
  var YT_INFLIGHT = {};
  function ytCall(path, params, cat, cost, key) {
    var own = !!key; key = key || ytKey();
    if (!key) return Promise.reject(err('ytnokey'));
    var fp = own ? 'test:' + key.slice(-4) : ytFp();
    if (!own && ytUsage().blocked > Date.now()) return Promise.reject(err('ytquota'));
    var url = 'https://www.googleapis.com/youtube/v3/' + path + '?' + params + '&key=' + enc(key);
    if (YT_INFLIGHT[url]) return YT_INFLIGHT[url];
    var attempt = function (n) {
      return new Promise(function (ok, bad) {
        var done = false, timer = setTimeout(function () { done = true; bad(err('timeout')); }, 15000);
        fetch(url).then(function (r) {
          return r.text().then(function (t) { var j = null; try { j = JSON.parse(t); } catch (e) {} return { s: r.status, j: j }; });
        }).then(function (x) { if (!done) { done = true; clearTimeout(timer); ok(x); } },
          function () { if (!done) { done = true; clearTimeout(timer); bad(err(navigator.onLine === false ? 'offline' : 'ytnet')); } });
      }).then(function (x) {
        if (x.s >= 200 && x.s < 300) { if (!own) ytCount(cat, cost); return x.j; }
        var e0 = (x.j && x.j.error) || {}, reason = (e0.errors && e0.errors[0] && e0.errors[0].reason) || (e0.status || ''), msg = e0.message || '';
        var info = JSON.stringify(e0.details || '');
        if (/quotaExceeded|dailyLimitExceeded/.test(reason)) {
          if (!own) { var u = ytUsage(); u.blocked = ptNextReset(Date.now()); ytSaveUsage(u); }
          throw err('ytquota');
        }
        if (x.s >= 500 || x.s === 429 || /rateLimitExceeded|backendError/.test(reason)) { var b = err('ytbusy'); b.retry = true; throw b; }
        if (/keyInvalid|API_KEY_INVALID/.test(reason + info) || /api key not valid/i.test(msg)) throw err('ytkey');
        if (/accessNotConfigured|SERVICE_DISABLED/.test(reason + info) || /has not been used|is disabled/i.test(msg)) throw err('ytoff');
        if (/Referer|referer|ipRefererBlocked|API_KEY_.*BLOCKED|forbidden/.test(reason + info + msg)) throw err('ytblocked');
        throw err('ytfail', msg);
      }).catch(function (e) {
        if (n < 2 && (e.retry || e.kind === 'timeout' || e.kind === 'ytnet')) {
          return new Promise(function (r) { setTimeout(r, n ? 4000 : 1500); }).then(function () { return attempt(n + 1); });
        }
        throw e;
      });
    };
    var p = YT_INFLIGHT[url] = attempt(0);
    var clear = function () { delete YT_INFLIGHT[url]; };
    p.then(clear, clear);
    return p;
  }
  function ytErrText(e) {
    var k = e && e.kind;
    return k === 'ytquota' ? arOr('Today\'s YouTube quota for this key is used up. It resets at ', 'انتهت حصة YouTube لهذا اليوم لهذا المفتاح. تتجدد ') + clock12(new Date(ptNextReset(Date.now()))) + '.' :
      k === 'ytkey' ? arOr('YouTube didn\'t accept the key. Check it in Developer Options.', 'لم يقبل YouTube المفتاح. تحقق منه في خيارات المطوّر.') :
      k === 'ytoff' ? arOr('The YouTube Data API is turned off for this key\'s Google Cloud project. Turn it on in the Google Cloud console.', 'واجهة YouTube Data API غير مفعّلة لمشروع هذا المفتاح في Google Cloud.') :
      k === 'ytblocked' ? arOr('The key\'s restrictions block this app. In Google Cloud, allow the YouTube Data API for this key (and remove website restrictions).', 'قيود المفتاح تمنع هذا التطبيق. عدّلها في Google Cloud.') :
      k === 'ytnokey' ? arOr('No YouTube key is set.', 'لا يوجد مفتاح YouTube.') :
      k === 'offline' ? arOr('You\'re offline. Check the internet and try again.', 'أنت غير متصل بالإنترنت.') :
      k === 'ytbusy' ? arOr('YouTube is busy right now. Try again in a minute.', 'YouTube مشغول الآن. حاول بعد دقيقة.') :
      k === 'timeout' || k === 'ytnet' ? arOr('Couldn\'t reach YouTube. Check the internet and try again.', 'تعذّر الوصول إلى YouTube.') :
      arOr('YouTube returned an error', 'أعاد YouTube خطأ') + (e && e.detail ? ': ' + e.detail : '.');
  }
  // Official channel ids, found once from their handles (1 unit each) and remembered for 30 days.
  function trustMap() {
    var m = {}, t = load('ytTrust', null), mine = load('ytTrustMine', {});
    if (t && t.ids && t.v === TRUST_VER) Object.keys(t.ids).forEach(function (id) { m[id] = t.ids[id].k; });
    Object.keys(mine).forEach(function (id) { if (!m[id]) m[id] = 'mine'; });
    return m;
  }
  function trustReady() {
    var t = load('ytTrust', null);
    if (t && t.v === TRUST_VER && t.at && Date.now() - t.at < 30 * 864e5 && Object.keys(t.ids || {}).length) return Promise.resolve();
    var ids = {}, list = TRUST_HANDLES.slice(), fatal = null;
    var next = function () {
      var h = list.shift(); if (!h || fatal) return Promise.resolve();
      return ytCall('channels', 'part=snippet&forHandle=' + enc(h[0]), 'other', YT_CHECK_COST).then(function (d) {
        var c = d && d.items && d.items[0];
        if (c && h[1].test(String(c.snippet && c.snippet.title || '').trim())) ids[c.id] = { n: c.snippet.title, k: h[2], h: h[0] };
      }, function (e) { if (/ytquota|ytkey|ytoff|ytblocked/.test(e.kind)) fatal = e; }).then(next);
    };
    return Promise.all([next(), next(), next(), next()]).then(function () {
      if (fatal) throw fatal;
      if (Object.keys(ids).length) save('ytTrust', { v: TRUST_VER, at: Date.now(), ids: ids });
    });
  }
  function unent(s) { var t = document.createElement('textarea'); t.innerHTML = String(s || ''); return t.value; }
  // Season / episode named in a video title: "S2E5", "2x05", "Season 2", "Episode 5".
  function vidSE(n) {
    n = String(n || ''); var m, s = 0, e = 0;
    if ((m = /\bS(\d{1,2})\s*[:.]?\s*E(\d{1,3})\b/i.exec(n)) || (m = /\b(\d{1,2})x(\d{1,3})\b/.exec(n))) { s = +m[1]; e = +m[2]; }
    else {
      if ((m = /\bseason\s*(\d{1,2})\b/i.exec(n)) || (m = /\bS(\d{1,2})\b/.exec(n))) s = +m[1];
      if ((m = /\bepisode\s*(\d{1,3})\b/i.exec(n)) || (m = /\bep\.?\s*(\d{1,3})\b/i.exec(n))) e = +m[1];
    }
    return { s: s, e: e };
  }
  var TRL_BAD = /\b(reactions?|reacts?|reacting|reviews?|recap|explained|breakdown|theor(y|ies)|fan[\s-]*made|fanmade|fan[\s-]*trailer|concept|ai|a\.i\.|ai[\s-]*generated|parody|mashup|easter eggs?|ending|predictions?|podcast|interview|analysis|ranking|ranked|full episode|behind the scenes|bloopers|scene|clip|edit|spoilers?|what to expect|everything we know|leaked|unofficial)\b/i;
  var TRL_GENERIC = /^(official|trailer|teaser|promo|preview|season|seasons|episode|ep|final|first|look|sneak|peek|part|hd|4k|uhd|series|tv|show|movie|film|the|with|on|and|date|announcement|announce|\d+|s\d+|e\d+|s\d+e\d+|\d+x\d+)$/;
  function trlKind(n, e) {
    return /teaser/i.test(n) ? 'teaser' : /promo|preview|sneak peek|next on|next time|next week/i.test(n) ? 'promo' : /announce|date reveal|release date|renewed/i.test(n) ? 'announcement' : e ? 'promo' : 'trailer';
  }
  // Does the video's title name this exact title (and not a spin-off: "Dexter" must not pick "Dexter: New Blood")?
  function trlTitleOk(vn, title) {
    var v = ' ' + normT(vn) + ' ', t = normT(title); if (!t) return false;
    var i = v.indexOf(' ' + t + ' '); if (i < 0) return false;
    var after = v.slice(i + t.length + 2).trim().split(' ')[0] || '';
    return !after || TRL_GENERIC.test(after) || /^(19|20)\d\d$/.test(after);
  }
  // Keeps only real trailers / promos for this exact scope, scored best first. tmdb=true: TMDB already tied it to the title.
  function trlRank(c, list, tmdb) {
    var tm = trustMap(), titleWords = ' ' + normT(c.title) + ' ';
    return list.map(function (x) {
      var n = x.n || '', se = vidSE(n);
      var bad = TRL_BAD.exec(n);
      if (bad && titleWords.indexOf(' ' + bad[0].toLowerCase() + ' ') < 0) return null;
      if (!tmdb && !trlTitleOk(n, c.title)) return null;
      if (!tmdb && !/trailer|teaser|promo|preview|sneak peek|first look|announce|next on/i.test(n)) return null;
      if (tmdb && x.ty && !/^(Trailer|Teaser)$/.test(x.ty) && !(c.e && x.ty === 'Clip' && /promo|preview|sneak|next/i.test(n))) return null;
      if (c.kind === 'tv' && c.s) {
        if (se.s && se.s !== c.s) return null;                // another season's trailer is never used for this one
        if (c.e && se.e && se.e !== c.e) return null;
        if (c.e && !se.e && !tmdb) return null;              // an episode promo must name the episode
      }
      if (c.kind === 'tv' && !c.s && se.s && se.s > 1 && !tmdb) x.sNote = se.s; // a whole-show search that found a season trailer: labelled
      var tr = x.cid && tm[x.cid] ? tm[x.cid] : x.tr || 'unverified';
      if (tr === 'unverified' && x.tr && /^tmdb/.test(x.tr)) tr = x.tr;
      var kind = trlKind(n, c.e), sc = { official: 100, mine: 90, tmdbOff: 85, promo: 70, tmdb: 60 }[tr] || 0;
      if (c.e ? kind === 'promo' || kind === 'trailer' || kind === 'teaser' : kind === 'trailer') sc += 20; else if (kind === 'teaser') sc += 10;
      if (c.s && (se.s === c.s || x.inScope)) sc += 15; else if (c.s && !se.s) { sc -= 30; x.noSeason = 1; }
      if (x.emb === false) sc -= 40;
      if (x.pub) sc += Math.min(10, Math.max(0, 10 - (Date.now() - x.pub) / (60 * 864e5)));
      x.tr = tr; x.kind = kind; x.s = se.s || c.s || 0; x.e = se.e || c.e || 0; x.sc = sc;
      return x;
    }).filter(Boolean).sort(function (a, b) { return b.sc - a.sc; });
  }
  function trlOk(x) { return x && x.tr !== 'unverified' && !x.gone; }
  function trlFromTmdb(c) {
    if (!TM.key() || !/^\d+$/.test(String(c.tmdb))) return Promise.resolve([]);
    var one = function (p, scoped) {
      return TM.get(p, '&include_video_language=en,ar,null', 'en-US').then(function (d) { return arr(d && d.results).map(function (v) { v._scoped = scoped; return v; }); }, function () { return []; });
    };
    var base = (c.kind === 'movie' ? 'movie/' : 'tv/') + c.tmdb;
    var p = one(c.kind === 'movie' || !c.s ? base + '/videos' : c.e ? base + '/season/' + c.s + '/episode/' + c.e + '/videos' : base + '/season/' + c.s + '/videos', !!(c.kind === 'tv' && c.s));
    // A season's own list is often empty; the show's list sometimes names the season ("Season 2 Official Trailer").
    // For Season 1 a show trailer that names no season is also offered (marked "doesn't say which season").
    if (c.kind === 'tv' && c.s && !c.e) p = p.then(function (l) {
      return l.length ? l : one(base + '/videos', false).then(function (all) { return all.filter(function (v) { var s = vidSE(v.name).s; return s === c.s || (c.s === 1 && !s); }); });
    });
    return p.then(function (l) {
      return l.filter(function (v) { return v.site === 'YouTube' && v.key; }).map(function (v) {
        return { id: v.key, n: v.name || '', ch: '', cid: '', ty: v.type, pub: v.published_at ? Date.parse(v.published_at) || 0 : 0, tr: v.official ? 'tmdbOff' : 'tmdb', src: 'tmdb', inScope: v._scoped };
      });
    });
  }
  // "PT2M31S" → 151 seconds.
  function isoSecs(s) { var m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(s || '')); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0; }
  /* A YouTube Short is never a trailer: it's upright or square and up to 3 minutes, or tagged #shorts.
     The API has no "is a Short" field, so the player size (portrait) and the #shorts tag are checked. */
  function isShort(v) {
    var sn = v.snippet || {}, pl = v.player || {}, cd = v.contentDetails || {};
    var w = +pl.embedWidth || 0, h = +pl.embedHeight || 0, secs = isoSecs(cd.duration);
    if (/#shorts?\b/i.test((sn.title || '') + ' ' + (sn.description || '')) || arr(sn.tags).some(function (t) { return /^#?shorts?$/i.test(t); })) return true;
    return !!(w && h && h >= w && (!secs || secs <= 180));   // upright or square (both are Shorts shapes)
  }
  // One cheap check (1 unit for up to 50 videos): the channel, whether it may play inside apps, removed / private /
  // age-restricted, and whether it's a YouTube Short (dropped).
  function trlCheck(list, cat) {
    if (!list.length || !ytKey()) return Promise.resolve(list);
    var ids = list.slice(0, 50).map(function (x) { return x.id; }).join(',');
    return ytCall('videos', 'part=snippet,status,contentDetails,player&maxWidth=1280&id=' + enc(ids), cat, YT_CHECK_COST).then(function (d) {
      var by = {}; arr(d && d.items).forEach(function (v) { by[v.id] = v; });
      return list.filter(function (x) {
        var v = by[x.id]; if (!v) return false;   // removed or private
        var st = v.status || {}, sn = v.snippet || {}, cd = v.contentDetails || {};
        if (st.privacyStatus === 'private' || st.uploadStatus === 'rejected' || st.uploadStatus === 'deleted') return false;
        if (isShort(v)) return false;
        x.cid = sn.channelId || x.cid; x.ch = sn.channelTitle || x.ch;
        if (!x.pub && sn.publishedAt) x.pub = Date.parse(sn.publishedAt) || 0;
        x.emb = st.embeddable !== false && !(cd.contentRating && cd.contentRating.ytRating === 'ytAgeRestricted');
        x.region = cd.regionRestriction || null;
        return true;
      });
    }, function () { return list; });
  }
  function trlQuery(c) {
    var q = '"' + c.title + '"';
    if (c.kind === 'movie') return q + (c.year ? ' ' + c.year : '') + ' official trailer';
    if (c.e) return q + ' season ' + c.s + ' episode ' + c.e + ' promo';
    if (c.s) return q + ' season ' + c.s + ' official trailer';
    return q + ' official trailer';
  }
  function trlFromYoutube(c) {
    var cat = c.e ? 'episode' : 'trailer';
    return trustReady().catch(function (e) { if (/ytquota|ytkey|ytoff|ytblocked/.test(e.kind)) throw e; }).then(function () {
      return ytCall('search', 'part=snippet&type=video&maxResults=25&q=' + enc(trlQuery(c)), cat, YT_SEARCH_COST);
    }).then(function (d) {
      var l = arr(d && d.items).filter(function (it) { return it.id && it.id.videoId; }).map(function (it) {
        var sn = it.snippet || {};
        return { id: it.id.videoId, n: unent(sn.title), ch: unent(sn.channelTitle), cid: sn.channelId || '', pub: Date.parse(sn.publishedAt) || 0, src: 'yt' };
      });
      return trlCheck(trlRank(c, l, false), cat).then(function (l2) { return trlRank(c, l2, false); });
    });
  }
  // The whole lookup for one scope. wantYt: also search YouTube even if TMDB found something (Find Another / Refresh).
  function trlDiscover(c, wantYt) {
    var cat = c.e ? 'episode' : 'trailer';
    return trlFromTmdb(c).then(function (tm) { return trlCheck(tm, cat); }).then(function (tm) {
      var r = trlRank(c, tm, true);
      if (!ytKey() || (!wantYt && r.some(trlOk))) return { v: r, yt: false };
      return trlFromYoutube(c).then(function (y) {
        var seen = {}; r.forEach(function (x) { seen[x.id] = 1; });
        return { v: r.concat(y.filter(function (x) { return !seen[x.id]; })).sort(function (a, b) { return b.sc - a.sc; }), yt: true };
      }, function (e) { return { v: r, yt: false, err: e }; });
    });
  }
  // Remembered results (small: ids and names only).
  function trlKey(c) { return c.kind + ':' + c.tmdb + ':' + (c.s || 0) + ':' + (c.e || 0); }
  // Results saved before Shorts were filtered out (no "ver") are looked up again the next time you press Find.
  function trlGet(c) { var r = load('trl', {})[trlKey(c)] || null; return r && r.ver >= 2 ? r : null; }
  function trlPut(c, rec) {
    var all = load('trl', {}); rec.at = Date.now(); all[trlKey(c)] = rec;
    var ks = Object.keys(all);
    if (ks.length > 400) ks.sort(function (a, b) { return all[a].at - all[b].at; }).slice(0, ks.length - 400).forEach(function (k) { delete all[k]; });
    save('trl', all);
  }
  function trlBest(rec) { var ok = rec ? rec.v.filter(trlOk) : []; return ok.length ? ok[Math.min(rec.i || 0, ok.length - 1)] : null; }
  function trlLabel(x) {
    return { official: 'Official channel', promo: 'Trusted promo channel (not the studio)', mine: 'A channel you trust', tmdbOff: 'Official · from TMDB\'s list', tmdb: 'From TMDB\'s list', unverified: 'Unverified channel' }[x.tr] || '';
  }
  function trlKindLabel(x, c) {
    return x.kind === 'teaser' ? 'Teaser' : x.kind === 'announcement' ? 'Announcement' : x.kind === 'promo' ? (c.e ? 'Episode promo' : 'Promo') :
      c.e ? 'Episode trailer' : c.s ? 'Season ' + c.s + ' trailer' : c.kind === 'movie' ? 'Trailer' : 'Series trailer';
  }
  /* The button on a movie or show page. Shows "Watch Trailer" straight away when one was found before. */
  function trlBase(kind, t, title, year, item) {
    var b = { kind: kind, tmdb: t && t.id ? t.id : 'n:' + normT(title), title: title, year: year, seasons: [], up: null, item: item };
    if (kind === 'tv' && t) {
      var today = new Date().toISOString().slice(0, 10);
      arr(t.seasons).filter(function (s) { return s.season_number > 0; }).forEach(function (s) {
        b.seasons.push({ s: s.season_number, air: s.air_date || '', future: !s.air_date || s.air_date > today });
      });
      if (t.next_episode_to_air && t.next_episode_to_air.season_number) {
        var nx = t.next_episode_to_air;
        b.up = { s: nx.season_number, e: nx.episode_number, n: nx.name || '', t: nx.air_date ? Date.parse(nx.air_date + 'T12:00:00') : 0, dOnly: true };
        if (!b.seasons.some(function (s) { return s.s === nx.season_number; })) b.seasons.push({ s: nx.season_number, air: nx.air_date || '', future: true });
      }
    }
    return b;
  }
  function trlBtnHTML(b) {
    S.trBase = b;
    if (b.kind === 'movie') {
      var x = trlBest(trlGet({ kind: 'movie', tmdb: b.tmdb }));
      return x ? '<button class="f btn" data-act="trlWatchMain">' + ICON.film + 'Watch Trailer</button>' : '<button class="f btn" data-act="trlPanel" data-find="1">' + ICON.film + 'Find Trailer</button>';
    }
    return '<button class="f btn" data-act="trlPanel">' + ICON.film + 'Trailers</button>';
  }
  ACT.trlWatchMain = function () {
    var b = S.trBase; if (!b) return;
    var c = { kind: 'movie', tmdb: b.tmdb, title: b.title, year: b.year, s: 0, e: 0 };
    trlPlay(trlBest(trlGet(c)), c);
  };
  // The Trailers panel (same overlay as Ratings): one tab per scope.
  function trlTabs(b) {
    var tabs = [];
    if (b.kind === 'movie') tabs.push({ id: 'm', label: 'Trailer', c: { s: 0, e: 0 } });
    else {
      tabs.push({ id: '0', label: 'Whole show', c: { s: 0, e: 0 } });
      b.seasons.slice().sort(function (x, y) { return x.s - y.s; }).slice(-8).forEach(function (s) {
        tabs.push({ id: 's' + s.s, label: 'Season ' + s.s + (s.future ? ' · Soon' : ''), c: { s: s.s, e: 0 }, sea: s });
      });
      if (b.up) tabs.push({ id: 'up', label: 'Next episode', c: { s: b.up.s, e: b.up.e } });
    }
    tabs.forEach(function (t) { t.c.kind = b.kind; t.c.tmdb = b.tmdb; t.c.title = b.title; t.c.year = b.year; });
    return tabs;
  }
  ACT.trlPanel = function (el) { trlOpenPanel(null, el && el.getAttribute('data-find') === '1'); };
  function trlOpenPanel(tabId, autoFind) {
    var b = S.trBase; if (!b) return;
    var g = $('#genres'), tabs = trlTabs(b);
    S.tlOpen = true; S.trTabs = tabs; S.tlUnver = false;
    if (!tabId) {
      var rel = tabs.filter(function (t) { return t.sea && !t.sea.future; });
      tabId = b.kind === 'movie' ? 'm' : rel.length ? rel[rel.length - 1].id : tabs[tabs.length - 1].id;
    }
    g.innerHTML = '<div class="gnr-box rt-box trl-box"><div class="gnr-head"><h2>' + esc(b.title) + ' · ' + esc(arOr('Trailers', 'الإعلانات')) + '</h2>' +
      '<button class="f mclose" data-act="trlClosePanel" aria-label="Close" style="position:static;margin-left:auto">' + ICON.close + '</button></div>' +
      (tabs.length > 1 ? '<div class="stabs trl-tabs">' + tabs.map(function (t) { return '<button class="f stab" data-act="trlTab" data-t="' + esc(t.id) + '">' + esc(t.label) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="trl-body" id="trlBody"></div><div class="rt-info" id="trlInfo"></div></div>';
    g.hidden = false;
    trlShowTab(tabId);
    if (autoFind) ACT.trlFind();
  }
  function trlTab() { return (S.trTabs || []).filter(function (t) { return t.id === S.trTabId; })[0]; }
  function trlShowTab(id) {
    S.trTabId = id; S.tlUnver = false;
    $$('#genres .trl-tabs .stab').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-t') === id); });
    trlDraw();
    var f = $('#trlBody .f') || $('#genres .stab.on') || $('#genres .mclose'); if (f) f.focus();
  }
  ACT.trlTab = function (el) { trlShowTab(el.getAttribute('data-t')); };
  function trlScopeLine(t) {
    var b = S.trBase, c = t.c;
    if (c.e && b.up) return arOr('Next episode', 'الحلقة القادمة') + ' ' + c.s + '.' + c.e + (realEpName(b.up.n) ? ' · "' + realEpName(b.up.n) + '"' : '') + ' · ' + (b.up.t ? (b.up.dOnly ? new Date(b.up.t).toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short' }) : fullWhen(b.up.t)) : arOr('Date not announced yet', 'لم يُعلن الموعد بعد'));
    if (t.sea) return 'Season ' + c.s + (t.sea.future ? ' · ' + (t.sea.air ? arOr('starts ', 'يبدأ ') + new Date(t.sea.air + 'T12:00:00').toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }) : arOr('date not announced yet', 'لم يُعلن الموعد بعد')) : t.sea.air ? ' · ' + t.sea.air.slice(0, 4) : '');
    return b.title + (b.year ? ' (' + b.year + ')' : '');
  }
  function trlCard(x, c, i) {
    var meta = [trlKindLabel(x, c), x.ch, x.pub ? new Date(x.pub).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }) : ''].filter(Boolean).join(' · ');
    var notes = [];
    if (x.noSeason) notes.push(arOr('The video doesn\'t say which season', 'لا يذكر الفيديو رقم الموسم'));
    if (x.sNote) notes.push('Season ' + x.sNote);
    if (x.emb === false) notes.push(arOr('Plays on YouTube only', 'يعمل على YouTube فقط'));
    return '<div class="f trl-card' + (x.tr === 'unverified' ? ' unv' : '') + '" tabindex="0" data-act="trlPlayIdx" data-i="' + i + '">' +
      '<img class="trl-th" loading="lazy" alt="" src="https://i.ytimg.com/vi/' + esc(x.id) + '/mqdefault.jpg"><span class="pl">' + ICON.play + '</span>' +
      '<div class="trl-tx"><b>' + esc(x.n || 'Trailer') + '</b><span>' + esc(meta) + '</span><span class="trl-chip ' + esc(x.tr) + '">' + esc(trlLabel(x)) + '</span>' +
      (notes.length ? '<small>' + esc(notes.join(' · ')) + '</small>' : '') + '</div></div>';
  }
  function trlDraw(status) {
    var t = trlTab(), box = $('#trlBody'); if (!t || !box) return;
    var c = t.c, rec = trlGet(c), best = trlBest(rec), ep = !!c.e;
    var h = '<div class="trl-scope">' + esc(trlScopeLine(t)) + '</div>';
    S.trShown = [];
    if (best) {
      S.trShown.push(best);
      h += trlCard(best, c, 0) + '<div class="trl-acts"><button class="f btn white" data-act="trlPlayIdx" data-i="0">' + ICON.play + (ep ? 'Watch Episode Trailer' : 'Watch Trailer') + '</button>' +
        '<button class="f btn" data-act="trlAnother">' + ICON.fwd + 'Find Another Trailer</button><button class="f btn" data-act="trlRefresh">' + ICON.restart + 'Refresh Trailer</button></div>';
    } else if (rec) {
      h += '<div class="trl-none"><b>' + esc(arOr('No verified trailer found', 'لم يُعثر على إعلان موثوق')) + '</b><span>' +
        esc(arOr('Checked ', 'تم البحث ') + new Date(rec.at).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' }) + '. ' +
        (ep || (t.sea && t.sea.future) ? arOr('Promos usually appear a few days before release. Try again later.', 'تظهر الإعلانات عادةً قبل العرض بأيام. حاول لاحقاً.') : arOr('Try again later.', 'حاول لاحقاً.'))) + '</span></div>' +
        '<div class="trl-acts"><button class="f btn white" data-act="trlRefresh">' + ICON.restart + 'Try Again</button></div>';
    } else {
      h += '<div class="trl-acts"><button class="f btn white" data-act="trlFind">' + ICON.search + (ep ? 'Find Episode Trailer' : 'Find Trailer') + '</button></div>';
    }
    var unv = rec ? rec.v.filter(function (x) { return x.tr === 'unverified' && !x.gone; }) : [];
    if (unv.length && !isKids()) {
      if (S.tlUnver) {
        h += '<h4 class="up-head">' + esc(arOr('Unverified results: not from an official or trusted channel. Check before you watch.', 'نتائج غير موثّقة: ليست من قناة رسمية أو موثوقة.')) + '</h4>';
        unv.slice(0, 6).forEach(function (x) { h += trlCard(x, c, S.trShown.push(x) - 1); });
      } else h += '<div class="trl-acts"><button class="f btn" data-act="trlUnver">' + esc(arOr('Show Unverified Results', 'عرض النتائج غير الموثّقة')) + ' (' + unv.length + ')</button></div>';
    }
    h += '<div class="gfoot trl-foot">' + esc(status || trlHint(rec)) + '</div>';
    box.innerHTML = h;
  }
  function trlHint(rec) {
    if (!ytKey()) return arOr('Looks in TMDB\'s trailer list. Add a YouTube key in Developer Options to also search YouTube when TMDB has none.', 'يبحث في قائمة إعلانات TMDB. أضف مفتاح YouTube في خيارات المطوّر للبحث في YouTube أيضاً.');
    var l = ytSearchesLeft();
    return arOr('TMDB\'s list is checked first (free). A YouTube search uses 1 of about ', 'تُفحص قائمة TMDB أولاً (مجاناً). بحث YouTube يستخدم 1 من حوالي ') + l + arOr(' searches left today (estimate).', ' عملية بحث متبقية اليوم (تقديري).');
  }
  ACT.trlUnver = function () { S.tlUnver = true; trlDraw(); var f = $('#trlBody .trl-card.unv'); if (f) f.focus(); };
  // Find / Find Another / Refresh. A newer press or another tab makes an older answer stale (ignored).
  function trlRun(mode) {
    var t = trlTab(); if (!t) return;
    var c = t.c, rec = trlGet(c), gen = S.trGen = (S.trGen || 0) + 1;
    if (mode === 'another' && rec) {
      var ok = rec.v.filter(trlOk);
      if ((rec.i || 0) + 1 < ok.length) { rec.i = (rec.i || 0) + 1; trlPut(c, rec); trlDraw(); focusTrl(); return; }
      if (rec.yt || !ytKey()) { toast(arOr('No other verified trailer found.', 'لا يوجد إعلان موثوق آخر.'), 3500); return; }
    }
    trlDraw(arOr('Looking for trailers…', 'جارٍ البحث عن الإعلانات…'));
    var wantYt = mode === 'another' || (mode === 'refresh' && rec && rec.yt);
    trlDiscover(c, wantYt).then(function (r) {
      if (gen !== S.trGen || !S.tlOpen) return;
      var nrec = { v: r.v.slice(0, 15), yt: r.yt || !!(rec && rec.yt && mode === 'another'), i: 0, chk: Date.now(), ver: 2 };
      // YouTube failed (quota, key, network) and nothing was found: say why, but don't remember it as "no trailer".
      if (r.err && !nrec.v.some(trlOk) && mode !== 'another') { trlDraw(ytErrText(r.err)); focusTrl(); return; }
      if (mode === 'another' && rec) {
        var had = {}; rec.v.forEach(function (x) { had[x.id] = 1; });
        var okN = nrec.v.filter(trlOk), firstNew = -1;
        okN.forEach(function (x, i) { if (firstNew < 0 && !had[x.id]) firstNew = i; });
        if (firstNew < 0) { rec.yt = true; trlPut(c, rec); trlDraw(r.err ? ytErrText(r.err) : arOr('No other verified trailer found.', 'لا يوجد إعلان موثوق آخر.')); focusTrl(); return; }
        nrec.i = firstNew;
      }
      trlPut(c, nrec);
      trlDraw(r.err ? ytErrText(r.err) : '');
      focusTrl();
      var hint = r.yt ? arOr('Used 1 YouTube search · about ', 'استُخدم بحث YouTube واحد · متبقٍ حوالي ') + ytSearchesLeft() + arOr(' left today', ' اليوم') : '';
      if (hint) toast(hint, 3000);
      if (ytKey() && ytLeft() < 1000 && ytLeft() > 0) toast(arOr('YouTube quota is running low for today.', 'حصة YouTube لليوم توشك على النفاد.'), 4000);
    }, function (e) { if (gen === S.trGen && S.tlOpen) { trlDraw(ytErrText(e)); focusTrl(); } });
  }
  function focusTrl() { var f = $('#trlBody .btn.white') || $('#trlBody .f'); if (f) f.focus(); }
  ACT.trlFind = function () { trlRun('find'); };
  ACT.trlAnother = function () { trlRun('another'); };
  ACT.trlRefresh = function () { trlRun('refresh'); };
  ACT.trlPlayIdx = function (el) { var x = (S.trShown || [])[+el.getAttribute('data-i')], t = trlTab(); if (x && t) trlPlay(x, t.c); };
  function trlClosePanel() {
    if (!S.tlOpen) return;
    S.tlOpen = false; S.trGen = (S.trGen || 0) + 1;
    var g = $('#genres'); g.hidden = true; g.innerHTML = '';
    var b = $('#mbox [data-act="trlPanel"]') || $('#mbox [data-act="trlWatchMain"]') || $('#mbox [data-act="trlEp"]'); if (b) b.focus();
    // The movie page's button changes to Watch Trailer once one is found.
    var mb = $('#mbox [data-act="trlPanel"][data-find="1"]');
    if (mb && S.trBase && S.trBase.kind === 'movie' && trlBest(trlGet({ kind: 'movie', tmdb: S.trBase.tmdb }))) { mb.outerHTML = trlBtnHTML(S.trBase); var nb = $('#mbox [data-act="trlWatchMain"]'); if (nb) nb.focus(); }
  }
  ACT.trlClosePanel = function () { trlClosePanel(); };
  // From the "Coming up" list on a show page.
  ACT.trlEp = function (el) {
    var b = S.trBase; if (!b || !b.up) return;
    var c = { kind: 'tv', tmdb: b.tmdb, title: b.title, s: b.up.s, e: b.up.e }, x = trlBest(trlGet(c));
    if (x) { trlPlay(x, c); return; }
    trlOpenPanel('up', true);
  };

  /* The trailer player: YouTube's own embedded player (no downloading, no stream extraction), run from a small page
     (yt.html; on the TV served by the app's own background service so YouTube sees a proper web address).
     Never touches watch history, resume points or SmartSync. Back closes it and returns to where you were. */
  var TRL = { open: false };
  function trlPlay(x, c) {
    if (!x) return;
    TRL.open = true; TRL.x = x; TRL.c = c; TRL.ready = false; TRL.back = document.activeElement; TRL.st = -1;
    var el = $('#trl');
    if (!el) { el = document.createElement('div'); el.id = 'trl'; document.body.appendChild(el); }
    var src = (IS_TV && HAS_LINK ? 'http://127.0.0.1:17862/' : '') + 'yt.html#v=' + enc(x.id) + (window.__trlMute ? '&mute=1' : '');
    el.innerHTML = '<iframe id="trlFrame" src="' + esc(src) + '" allow="autoplay; encrypted-media" tabindex="-1"></iframe>' +
      '<div class="trl-bar"><div class="trl-t"><b>' + esc(x.n || 'Trailer') + '</b><span>' + esc([trlKindLabel(x, c), x.ch, trlLabel(x)].filter(Boolean).join(' · ')) + '</span></div>' +
      '<div class="trl-msg" id="trlMsg" hidden></div>' +
      '<div class="trl-ctl" id="trlCtl"><button class="f btn" data-act="trlSeek" data-d="-10">' + ICON.rew + '10 s</button>' +
      '<button class="f btn white" data-act="trlToggle" id="trlPP">' + ICON.pause + 'Pause</button>' +
      '<button class="f btn" data-act="trlSeek" data-d="10">' + ICON.fwd + '10 s</button>' +
      (x.tr === 'unverified' && x.cid && !isKids() ? '<button class="f btn" data-act="trlTrust">' + ICON.check + 'Trust This Channel</button>' : '') +
      '<button class="f btn" data-act="trlStop">' + ICON.close + 'Close</button></div></div>';
    el.hidden = false; el.classList.remove('idle');
    var pp = $('#trlPP'); if (pp) pp.focus();
    clearTimeout(TRL.wd); TRL.wd = setTimeout(function () { if (TRL.open && !TRL.ready) trlFail('start'); }, 15000);
    trlWake();
  }
  function trlWake() {
    var el = $('#trl'); if (!el) return;
    el.classList.remove('idle'); clearTimeout(TRL.idle);
    TRL.idle = setTimeout(function () { if (TRL.open && TRL.st === 1 && $('#trlMsg').hidden) el.classList.add('idle'); }, 4000);
  }
  function trlCmd(c, d) { var f = $('#trlFrame'); try { if (f && f.contentWindow) f.contentWindow.postMessage({ vt: c, d: d || 0 }, '*'); } catch (e) {} }
  ACT.trlToggle = function () { trlCmd('toggle'); };
  ACT.trlSeek = function (el) { trlCmd('seek', +el.getAttribute('data-d')); };
  ACT.trlStop = function () { trlStop(); };
  ACT.trlTrust = function (el) {
    var x = TRL.x; if (!x || !x.cid) return;
    var m = load('ytTrustMine', {}); m[x.cid] = { n: x.ch || '', at: Date.now() }; save('ytTrustMine', m);
    toast(arOr('Trusted: ', 'موثوقة: ') + (x.ch || 'this channel') + arOr('. Its videos can now be picked automatically.', '. يمكن اختيار فيديوهاتها تلقائياً الآن.'), 4000);
    el.remove(); var pp = $('#trlPP'); if (pp) pp.focus();
  };
  function trlStop() {
    if (!TRL.open) return;
    trlCmd('stop');
    TRL.open = false; clearTimeout(TRL.wd); clearTimeout(TRL.idle);
    var el = $('#trl'), f = $('#trlFrame');
    if (f) f.src = 'about:blank';
    if (el) { el.innerHTML = ''; el.hidden = true; }
    if (S.tlOpen) trlDraw();
    var b = TRL.back && document.body.contains(TRL.back) && TRL.back.offsetParent !== null ? TRL.back : null;
    if (b) b.focus(); else focusFirst(S.tlOpen ? $('#genres') : $('#mbox'));
  }
  function trlFail(code) {
    var x = TRL.x, c = TRL.c, msg = $('#trlMsg'); if (!msg) return;
    var why = code === 100 ? arOr('This video was removed or made private on YouTube.', 'أُزيل هذا الفيديو أو أصبح خاصاً على YouTube.') :
      code === 101 || code === 150 || code === 153 ? arOr('The video\'s owner doesn\'t allow it to play inside other apps, or it isn\'t available in your region.', 'صاحب الفيديو لا يسمح بتشغيله داخل تطبيقات أخرى، أو أنه غير متاح في منطقتك.') :
      code === 2 ? arOr('YouTube didn\'t recognise this video.', 'لم يتعرّف YouTube على هذا الفيديو.') :
      code === 5 ? arOr('This TV couldn\'t play this video.', 'تعذّر على هذا التلفاز تشغيل الفيديو.') :
      arOr('Couldn\'t load YouTube\'s player. Check the internet and try again.', 'تعذّر تحميل مشغّل YouTube. تحقق من الإنترنت.');
    // Remember it, so the same broken video isn't offered first next time.
    if (c && (code === 100 || code === 101 || code === 150 || code === 153 || code === 2)) {
      var rec = trlGet(c);
      if (rec) { rec.v.forEach(function (y) { if (y.id === x.id) { if (code === 100 || code === 2) y.gone = 1; else y.emb = false; } }); trlPut(c, rec); }
    }
    var others = c ? (trlGet(c) || { v: [] }).v.filter(function (y) { return trlOk(y) && y.id !== x.id && y.emb !== false; }) : [];
    msg.hidden = false;
    msg.innerHTML = '<b>' + esc(why) + '</b>';
    $('#trlCtl').innerHTML = (code !== 100 && code !== 2 ? '<button class="f btn white" data-act="trlOpenYt">' + ICON.film + 'Open on YouTube</button>' : '') +
      (others.length ? '<button class="f btn" data-act="trlNext">' + ICON.fwd + 'Try Another Trailer</button>' : '') +
      '<button class="f btn" data-act="trlStop">' + ICON.close + 'Close</button>';
    $('#trl').classList.remove('idle');
    var f = $('#trlCtl .f'); if (f) f.focus();
    TRL.others = others;
  }
  ACT.trlNext = function () { var x = TRL.others && TRL.others[0], c = TRL.c; trlStop(); if (x) trlPlay(x, c); };
  // Opens the video in LG's YouTube app (or a browser on a PC). Nothing is bypassed: YouTube plays it.
  ACT.trlOpenYt = function () {
    var id = TRL.x && TRL.x.id; if (!id) return;
    if (IS_TV && typeof window.PalmServiceBridge !== 'undefined') {
      try {
        var br = new window.PalmServiceBridge(); br.onservicecallback = function (s) { try { if (JSON.parse(s).returnValue === false) toast(arOr('Couldn\'t open the YouTube app on this TV.', 'تعذّر فتح تطبيق YouTube.'), 4000); } catch (e) {} };
        br.call('luna://com.webos.applicationManager/launch', JSON.stringify({ id: 'youtube.leanback.v4', params: { contentTarget: 'https://www.youtube.com/tv?v=' + id } }));
      } catch (e) { toast(arOr('Couldn\'t open the YouTube app on this TV.', 'تعذّر فتح تطبيق YouTube.'), 4000); }
    } else window.open('https://www.youtube.com/watch?v=' + encodeURIComponent(id), '_blank');
    trlStop();
  };
  window.addEventListener('message', function (ev) {
    var f = $('#trlFrame'), d = ev.data;
    if (!TRL.open || !f || ev.source !== f.contentWindow || !d || typeof d !== 'object' || !d.yt) return;
    if (d.yt === 'ready') { TRL.ready = true; return; }
    if (d.yt === 'err') { TRL.ready = true; trlFail(d.code); return; }
    if (d.yt === 'st') {
      TRL.ready = true;
      if (d.s !== TRL.st) {
        TRL.st = d.s;
        var pp = $('#trlPP'); if (pp) pp.innerHTML = d.s === 1 ? ICON.pause + 'Pause' : ICON.play + 'Play';
        if (d.s === 0) setTimeout(function () { if (TRL.open && TRL.st === 0) trlStop(); }, 1200);   // finished: back to the page
        trlWake();
      }
    }
  });
  ACT.favSeries = function (el, list, i) { favToggleAsk('series', list[i], function (on) { el.innerHTML = on ? ICON.check : ICON.plus; }); };
  ACT.playEp = function (el, list, i) {
    var ep = list[i];
    // A USB episode plays only with its stick plugged in.
    if (ep && ep._usbRel) {
      plCanPlay(ep._usbRel).then(function (ok) {
        if (!ok) { toast(arOr('Plug in the USB stick with this episode, then try again.', 'وصّل ذاكرة USB التي فيها هذه الحلقة ثم حاول مجدداً.'), 4500); return; }
        closeModal(true); playEpisode(list, i, true);
      });
      return;
    }
    closeModal(true); playEpisode(list, i, true);
  };
  function playEpisode(list, i, resume) {
    var ep = list[i], r = resume ? resumes()['e:' + ep.id] : null, n = ep.episode_num || i + 1;
    openPlayer({ kind: 'vod', kicker: ep._series + ' · S' + ep._season + ':E' + n, title: ep._name || ep.title || 'Episode ' + n, url: epUrl(ep), key: 'e:' + ep.id,
      startAt: r ? r.t : 0, ref: { type: 'episode', item: ep }, queue: list, qi: i, poster: ep._poster,
      back: epImg(ep, ep._season, ep.episode_num) || ep._back });
  }

  /* My List */
  function viewMyList() {
    main.innerHTML = '<section class="content full scroller"><div class="head"><h1>My List</h1>' +
      '<button class="f btn' + (RM.edit ? ' white' : '') + ' ml-edit" data-act="mlEdit">' + (RM.edit ? ICON.tick + 'Done' : ICON.pencil + 'Edit') + '</button>' +
      (RM.edit ? '<span class="ml-hint">Press OK on a title to remove it</span>' : '<span class="ml-hint">Tip: hold OK on a title to remove it</span>') +
      '</div><div id="ml"' + (RM.edit ? ' class="ml-editing"' : '') + '></div></section>';
    var box = $('#ml'), html = '';
    var rp = recentlyPlayed();
    var f = favs();
    var chans = f.filter(function (x) { return x.kind === 'live'; }).map(function (x) { return x.item; });
    var movies = f.filter(function (x) { return x.kind === 'movie'; }).map(function (x) { return x.item; });
    var series = f.filter(function (x) { return x.kind === 'series'; }).map(function (x) { return x.item; });
    S.lists.rp = rp; S.lists.favLive = chans; S.lists.favMov = movies; S.lists.favSer = series;
    if (rp.length) html += '<h3 class="sec">Recently Played</h3><div class="rpgrid">' + rp.map(function (x, i) { return rpCard(x, i, 'rp'); }).join('') + '</div>';
    if (movies.length) html += '<h3 class="sec">Movies</h3><div class="grid">' + movies.map(function (m, i) { return posterCard(m, i, 'favMov', 'movies'); }).join('') + '</div>';
    if (series.length) html += '<h3 class="sec">TV Shows</h3><div class="grid">' + series.map(function (m, i) { return posterCard(m, i, 'favSer', 'series'); }).join('') + '</div>';
    // Live channels aren't part of My List (they're under "Your Channels" on the Live TV page).
    // Your own lists, each with Rename and Delete.
    S.ulMeta = {};
    ulists().forEach(function (l, n) {
      var ln = 'ul' + n, items = l.items.map(function (x) { return x.item; });
      S.lists[ln] = items; RM_LISTS[ln] = 'fav'; S.ulMeta[ln] = { id: l.id, name: l.name };
      html += '<div class="ul-head"><h3 class="sec">' + esc(l.name) + ' <small class="ml-hint">' + items.length + '</small></h3>' +
        '<button class="f btn" data-act="ulRename" data-id="' + esc(l.id) + '">' + ICON.pencil + esc(arOr('Rename', 'إعادة تسمية')) + '</button>' +
        '<button class="f btn" data-act="ulDelete" data-id="' + esc(l.id) + '">' + ICON.close + esc(arOr('Delete List', 'حذف القائمة')) + '</button></div>' +
        (items.length ? '<div class="grid">' + l.items.map(function (x, i) { return posterCard(x.item, i, ln, x.kind === 'series' ? 'series' : 'movies'); }).join('') + '</div>'
          : '<p class="ml-hint" style="margin:.2rem 0 1rem">' + esc(arOr('Empty. On a movie or show page, press the list button to add it here.', 'فارغة. من صفحة فيلم أو مسلسل، اضغط زر القوائم للإضافة هنا.')) + '</p>');
    });
    html = '<div class="ul-bar"><button class="f btn" data-act="ulNewPage">' + ICON.plus + esc(arOr('New List', 'قائمة جديدة')) + '</button></div>' + html;
    var anyItems = rp.length || movies.length || series.length || ulists().some(function (l) { return l.items.length; });
    box.innerHTML = anyItems || ulists().length ? html : html + '<div class="empty">Your list is empty.<br>Press + on a movie or show to add it here. Anything you start watching shows up here too.</div>';
    if (!anyItems) RM.edit = false;
    // Edit mode: every title removes itself when pressed (instead of playing).
    if (RM.edit) $$('[data-act][data-l]', box).forEach(function (el) {
      if (el.classList.contains('favb')) { el.parentNode.removeChild(el); return; }
      el.setAttribute('data-act', 'rmItem'); el.classList.add('rm-x');
    });
    epgObserve(box); artObserve(box);
  }
  function resumeEntry(c) {
    if (!c || !c.ref) return;
    var url = c.ref.type === 'movie' ? movieUrl(c.ref.item) : epUrl(c.ref.item);
    openPlayer({ kind: 'vod', kicker: c.kicker, title: c.title, url: url, key: c.key, startAt: c.t, ref: c.ref, poster: c.poster, back: c.back, queue: c.queue, qi: c.qi });
  }
  ACT.resume = function (el, list, i) { resumeEntry(list[i]); };

  /* Search */
  function viewSearch() {
    var tok = S.tok;
    main.innerHTML = '<section class="content full scroller"><div class="head"><h1>Search</h1></div>' +
      '<input class="f search-in" id="q" placeholder="Titles, channels, shows…" spellcheck="false" autocomplete="off"><div id="sres"><div class="loading">Loading your library…</div></div></section>';
    var q = $('#q');
    q.value = load('lastSearch.' + acct(), '');
    q.focus();
    Promise.all([
      api('get_live_streams').catch(function () { return []; }),
      api('get_vod_streams').catch(function () { return []; }),
      api('get_series').catch(function () { return []; }),
      isKids() ? Promise.all([allowedCatIds('live'), allowedCatIds('movies'), allowedCatIds('series')]) : null
    ]).then(function (all) {
      if (tok !== S.tok) return;
      var ok = all[3], only = function (list, ids) { return ok ? list.filter(function (x) { return ids[String(x.category_id)]; }) : list; };
      var lib = { live: only(arr(all[0]), ok && ok[0]), mov: only(arr(all[1]), ok && ok[1]), ser: only(arr(all[2]), ok && ok[2]) };
      var timer = 0;
      function run() {
        var term = q.value.trim().toLowerCase(), box = $('#sres');
        save('lastSearch.' + acct(), q.value);
        if (term.length < 2) { box.innerHTML = '<div class="empty">Type at least 2 letters. You have ' + (lib.live.length + lib.mov.length + lib.ser.length).toLocaleString() + ' titles to search.</div>'; return; }
        function match(x) { return String(x.name || '').toLowerCase().indexOf(term) >= 0; }
        var L = lib.live.filter(match).slice(0, 40), M = lib.mov.filter(match).slice(0, 60), Z = lib.ser.filter(match).slice(0, 60);
        S.lists.sLive = L; S.lists.sMov = M; S.lists.sSer = Z;
        var html = '';
        if (M.length) html += '<h3 class="sec">Movies</h3><div class="grid">' + M.map(function (m, i) { return posterCard(m, i, 'sMov', 'movies'); }).join('') + '</div>';
        if (Z.length) html += '<h3 class="sec">TV Shows</h3><div class="grid">' + Z.map(function (m, i) { return posterCard(m, i, 'sSer', 'series'); }).join('') + '</div>';
        if (L.length) html += '<h3 class="sec">Channels</h3>' + L.map(function (c, i) { return chRow(c, i, 'sLive'); }).join('');
        box.innerHTML = html || '<div class="empty">Nothing found for &ldquo;' + esc(q.value.trim()) + '&rdquo;. Try a shorter word or check the spelling.</div>';
        epgObserve(box); artObserve(box);
      }
      q.oninput = function () { clearTimeout(timer); timer = setTimeout(run, 250); };
      run();
    });
  }

  /* ---------- Sports: live scores and match reminders (API-Sports, with the user's own key) ---------- */
  var SP_LEAGUES = [[307, 'Saudi Pro League'], [2, 'UEFA Champions League'], [39, 'Premier League'], [140, 'La Liga'], [135, 'Serie A'],
    [78, 'Bundesliga'], [61, 'Ligue 1'], [17, 'AFC Champions League'], [3, 'UEFA Europa League'], [1, 'World Cup'], [4, 'Euro Championship'],
    [13, 'Copa Libertadores'], [253, 'MLS'], [233, 'Egyptian Premier League'], [200, 'Botola Pro']];
  var SP = { day: 0, filter: 'top', cache: {}, timer: 0 };
  var LIVE_ST = { '1H': 1, '2H': 1, 'HT': 1, 'ET': 1, 'BT': 1, 'P': 1, 'LIVE': 1, 'INT': 1 };
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function spDate(off) { var d = new Date(Date.now() + off * 864e5); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function spTz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } }
  /* Two sources: API-Sports (every league, minute-by-minute) only allows yesterday and today on its free plan,
     so other days (past results and upcoming fixtures) come from ESPN's public scoreboard (no key, big leagues).
     ESPN is also the fallback when API-Sports is out of requests or has no key. */
  // The leagues fetched from ESPN, most important first (one request each per day, so the list is kept short).
  var ESPN_SLUG = [[307, 'ksa.1'], [2, 'uefa.champions'], [39, 'eng.1'], [140, 'esp.1'], [2002, 'ksa.kings.cup'], [17, 'afc.champions'], [135, 'ita.1'],
    [78, 'ger.1'], [61, 'fra.1'], [3, 'uefa.europa'], [848, 'uefa.europa.conf'], [1, 'fifa.world'], [4, 'uefa.euro'], [233, 'egy.1']];
  var ESPN = { blockedUntil: 0 };
  /* ESPN turns away bursts of requests, so: one request at a time with a short gap, each day remembered on this device
     (past results for a week, upcoming fixtures for 3 hours), and a pause if ESPN says no. */
  function espnDay(off, onPart) {
    var target = spDate(off), ck = 'espn.' + target, c = load(ck, null);
    var maxAge = off < 0 ? 7 * 864e5 : off === 0 ? 180000 : 3 * 3600000;
    if (c && c.list && Date.now() - c.at < maxAge) return Promise.resolve(c.list);
    if (Date.now() < ESPN.blockedUntil) return c && c.list ? Promise.resolve(c.list) : Promise.reject(err('espnbusy'));
    var day = target.replace(/-/g, ''), out = [], seen = {}, okCount = 0, fails = 0, i = 0, running = 0, stop = false;
    return new Promise(function (done, fail) {
      function finish() {
        if (!okCount) { if (c && c.list) done(c.list); else fail(err(ESPN.blockedUntil > Date.now() ? 'espnbusy' : 'offline')); return; }
        save(ck, { at: Date.now(), list: out });
        // Keep only the last few weeks of saved days.
        try { Object.keys(localStorage).forEach(function (k) { var m = /^iptv\.espn\.(\d{4}-\d{2}-\d{2})$/.exec(k); if (m && Math.abs(Date.parse(m[1]) - Date.now()) > 20 * 864e5) localStorage.removeItem(k); }); } catch (e) {}
        done(out);
      }
      // Three at a time: fast, but still gentle enough for ESPN.
      function next() {
        if (stop || i >= ESPN_SLUG.length) { if (!running) finish(); return; }
        var lg = ESPN_SLUG[i++]; running++;
        fetchJson(px('https://site.api.espn.com/apis/site/v2/sports/soccer/' + lg[1] + '/scoreboard?dates=' + day), 12000).then(function (j) {
          okCount++; fails = 0;
          var added = false;
          espnMap(j, lg[0]).forEach(function (x) { if (!seen[x.id]) { seen[x.id] = 1; out.push(x); added = true; } });
          if (added && onPart) onPart(out.slice());
        }, function (e) {
          // "Access denied" means slow down. On a TV it arrives as a plain connection error, so two failures in a row
          // count too: stop for 20 minutes and use what we have.
          fails++;
          if (e && (e.parse || e.status === 403 || e.status === 429) || fails >= 2) { ESPN.blockedUntil = Date.now() + 20 * 60000; stop = true; }
        }).then(function () { running--; setTimeout(next, 120); });
      }
      next(); next(); next();
    });
  }
  function espnMap(j, lgId) {
    var lg = (j && j.leagues && j.leagues[0]) || {}, lgl = (lg.logos && lg.logos[0] && lg.logos[0].href) || '';
    var name = (SP_LEAGUES.filter(function (l) { return l[0] === lgId; })[0] || [])[1] || lg.name || '';
    return arr(j && j.events).map(function (ev) {
      var c = (ev.competitions && ev.competitions[0]) || {}, cs = c.competitors || [];
      var home = cs.filter(function (x) { return x.homeAway === 'home'; })[0] || cs[0] || {}, away = cs.filter(function (x) { return x.homeAway === 'away'; })[0] || cs[1] || {};
      var t = (ev.status && ev.status.type) || {}, state = t.state, nm = String(t.name || '');
      var st = /POSTPONED/.test(nm) ? 'PST' : /CANCEL|ABANDON/.test(nm) ? 'CANC' : state === 'pre' ? 'NS' : state === 'in' ? (/HALFTIME|HALF_TIME/.test(nm) ? 'HT' : /FIRST_HALF/.test(nm) ? '1H' : '2H') : 'FT';
      var sc = function (x) { return state === 'pre' || x.score == null || x.score === '' ? null : +x.score; };
      var tm = function (x) { return x.team || {}; };
      return { id: 'e' + ev.id, ts: Math.floor(Date.parse(ev.date) / 1000), st: st, el: state === 'in' ? parseInt(ev.status.displayClock, 10) || null : null,
        lg: lgId, lgn: name, lgc: lgId === 307 || lgId === 2002 ? 'Saudi-Arabia' : '', lgl: lgl, src: 'espn',
        h: tm(home).displayName || '', hl: tm(home).logo || '', a: tm(away).displayName || '', al: tm(away).logo || '', gh: sc(home), ga: sc(away) };
    }).filter(function (x) { return x.ts && x.h; });
  }
  // A reminder set on a match from one source also shows on the same match from the other source.
  function remFor(x, rem) {
    if (rem[x.id]) return x.id;
    var h = String(x.h || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5), found = null;
    Object.keys(rem).forEach(function (id) {
      var r = rem[id];
      if (!found && Math.abs((r.ts || 0) - x.ts) < 1800 && String(r.h || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) === h) found = id;
    });
    return found;
  }
  // One request returns every match of the day; today's refreshes every 3 minutes at most (free plan: 100 a day).
  function spFixtures(off, fresh, onPart) {
    var date = spDate(off), c = SP.cache[date], maxAge = off === 0 ? 180000 : 6 * 3600000;
    if (S.demo) return Promise.resolve(Demo.fixtures(off));
    if (c && Date.now() - c.at < (fresh ? 150000 : maxAge)) return Promise.resolve(c.list);
    var keep = function (list) { SP.cache[date] = { at: Date.now(), list: list }; return list; };
    if (!asKey() || (off !== 0 && off !== -1)) return espnDay(off, onPart).then(keep);
    return asFixtures(date).catch(function (e) {
      // Out of free requests, key refused or date not allowed: ESPN still has the big leagues.
      if (e && (e.kind === 'splimit' || e.kind === 'spkey' || e.kind === 'spplan')) return espnDay(off, onPart).catch(function () { throw e; });
      throw e;
    }).then(keep);
  }
  function asFixtures(date) {
    return fetchJson('https://v3.football.api-sports.io/fixtures?date=' + date + '&timezone=' + enc(spTz()), 20000, { 'x-apisports-key': asKey() }).then(function (d) {
      var errs = d && d.errors && !Array.isArray(d.errors) ? d.errors : null;
      if (errs && Object.keys(errs).length) throw err(errs.requests ? 'splimit' : errs.plan ? 'spplan' : 'spkey');
      var list = ((d && d.response) || []).map(function (f) {
        return { id: f.fixture.id, ts: f.fixture.timestamp, st: f.fixture.status.short, el: f.fixture.status.elapsed, lg: f.league.id, lgn: f.league.name,
          lgc: f.league.country, lgl: f.league.logo, h: f.teams.home.name, hl: f.teams.home.logo, a: f.teams.away.name, al: f.teams.away.logo, gh: f.goals.home, ga: f.goals.away };
      });
      SP.cache[date] = { at: Date.now(), list: list };
      return list;
    });
  }
  function reminders() { return load('reminders', {}); }
  function spStatus(x) {
    if (LIVE_ST[x.st]) return '<span class="sp-live">' + (x.st === 'HT' ? 'HALF-TIME' : 'LIVE' + (x.el ? ' ' + x.el + '\'' : '')) + '</span>';
    if (x.st === 'NS' || x.st === 'TBD') return '<span class="sp-time">' + clock(x.ts) + '</span>';
    if (x.st === 'FT' || x.st === 'AET' || x.st === 'PEN') return '<span class="sp-ft">Full time</span>';
    if (x.st === 'PST') return '<span class="sp-ft">Postponed</span>';
    if (x.st === 'CANC' || x.st === 'ABD') return '<span class="sp-ft">Cancelled</span>';
    return '<span class="sp-ft">' + esc(x.st) + '</span>';
  }
  function viewSports() {
    var tok = S.tok;
    clearInterval(SP.timer);
    // Two weeks back (results) to two weeks ahead (fixtures).
    var names = { '-1': 'Yesterday', '0': 'Today', '1': 'Tomorrow' }, offs = [];
    for (var o = -14; o <= 14; o++) offs.push(o);
    var days = offs.map(function (o) {
      var label = names[o] || new Date(Date.now() + o * 864e5).toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short' });
      return '<button class="f chip' + (o === SP.day ? ' on' : '') + '" data-act="spDay" data-d="' + o + '">' + esc(label) + '</button>';
    }).join('');
    var filters = [['top', 'Top Leagues'], ['live', 'Live Now'], ['rem', 'My Reminders'], ['mine', 'My Teams'], ['all', 'All Leagues']].map(function (f) {
      return '<button class="f chip' + (f[0] === SP.filter ? ' on' : '') + '" data-act="spFilter" data-f="' + f[0] + '">' + f[1] + '</button>';
    }).join('');
    main.innerHTML = '<div class="scroller page flat" id="home"><div class="pagehead"><h1>Sports</h1><div class="chips sp-days hscroll">' + days + '</div></div>' +
      '<div class="sp-filters"><div class="chips">' + filters + '</div><span class="sp-upd" id="spUpd"></span></div><div class="sp-body" id="spBody"><div class="loading">Loading matches…</div></div></div>';
    var draw = function (fresh) {
      // Matches appear as each league arrives instead of waiting for all of them.
      var part = function (list) { if (tok === S.tok) spRender(list, true); };
      spFixtures(SP.day, fresh, part).then(function (list) { if (tok === S.tok) spRender(list); }, function (e) {
        if (tok !== S.tok) return;
        var msg = e.kind === 'splimit' ? 'You\'ve used today\'s 100 free API-Sports requests. Scores come back tomorrow; reminders you\'ve set still work.'
          : e.kind === 'spkey' ? 'API-Sports didn\'t accept your key. Check it in Settings → Developer Options.'
          : e.kind === 'espnbusy' ? 'The match schedule service isn\'t answering right now (it may be busy). Days you\'ve already opened still work; try this day again in about 20 minutes.'
          : SP.day !== 0 && SP.day !== -1 ? 'Couldn\'t reach the match schedule service. Check your internet and try again.' : explain(e).m;
        $('#spBody').innerHTML = '<div class="errbox"><div class="ei">!</div><div><h4>Couldn\'t load matches</h4><p>' + esc(msg) + '</p><button class="f btn white" data-act="spRetry">Try Again</button></div></div>';
      });
    };
    ACT.spRetry = function () { draw(true); };
    draw(false);
    var dc = $('.sp-days .chip.on'); if (dc && dc.scrollIntoView) dc.scrollIntoView({ block: 'nearest', inline: 'center' });
    SP.timer = setInterval(function () {
      if (S.view !== 'sports' || tok !== S.tok) { clearInterval(SP.timer); return; }
      if (SP.day === 0 && !document.hidden) draw(true);
    }, 180000);
  }
  function spRender(list, partial) {
    var body0 = $('#spBody'), ae = document.activeElement, keepFocus = body0 && ae && body0.contains(ae) ? [ae.getAttribute('data-act'), ae.getAttribute('data-i')] : null;
    if (partial && !list.length) return;
    var rem = reminders(), top = {};
    SP_LEAGUES.forEach(function (l, i) { top[l[0]] = i + 1; });
    var f = SP.filter;
    var shown = list.filter(function (x) { return f === 'all' ? true : f === 'live' ? LIVE_ST[x.st] : f === 'rem' ? remFor(x, rem) : f === 'mine' ? teamFollowed(x.h) || teamFollowed(x.a) : top[x.lg]; });
    var dot = $('#sportsDot'); if (dot && SP.day === 0) dot.hidden = !list.some(function (x) { return LIVE_ST[x.st] && top[x.lg]; });
    var espn = list.length && list[0].src === 'espn';
    var upd = $('#spUpd'); if (upd) upd.textContent = (SP.day === 0 ? 'Updated ' + clock(Date.now() / 1000) + ' · refreshes every 3 minutes' : SP.day < 0 ? 'Results' : 'Upcoming matches') + (espn ? ' · big leagues only on this day' : '');
    var groups = {}, order = [];
    shown.forEach(function (x) { if (!groups[x.lg]) { groups[x.lg] = []; order.push(x.lg); } groups[x.lg].push(x); });
    order.sort(function (a, b) { return (top[a] || 999) - (top[b] || 999) || String(groups[a][0].lgn).localeCompare(groups[b][0].lgn); });
    var flat = [];
    var html = order.map(function (lg) {
      var g = groups[lg].sort(function (a, b) { return (LIVE_ST[b.st] ? 1 : 0) - (LIVE_ST[a.st] ? 1 : 0) || a.ts - b.ts; });
      var nets = leagueTV(g[0]);
      return '<section class="sp-group"><h3><img src="' + esc(g[0].lgl) + '" alt="">' + esc(g[0].lgn) + '<span>' + esc(g[0].lgc || '') + '</span>' +
        (nets.length ? '<em class="sp-tv">' + ICON.tv + esc(nets.join(' / ')) + '</em>' : '') + '</h3>' + g.map(function (x) {
        var i = flat.push(x) - 1, hid = shielded(x), ns = (x.st === 'NS' || x.st === 'TBD') && x.ts > Date.now() / 1000 - 600, on = !!remFor(x, rem);
        return '<div class="sp-fx' + (LIVE_ST[x.st] ? ' live' : '') + '"><div class="sp-st">' + spStatus(x) + '</div>' +
          (x.st !== 'PST' && x.st !== 'CANC' ? '<div class="f sp-teams mx-open" tabindex="0" data-act="spOpen" data-l="sp" data-i="' + i + '" title="Match events">' : '<div class="sp-teams">') + '<div><img src="' + esc(x.hl) + '" alt=""><span>' + esc(x.h) + '</span><b' + (hid ? ' class="sp-hid"' : '') + '>' + (hid ? '–' : x.gh == null ? '' : x.gh) + '</b></div>' +
          '<div><img src="' + esc(x.al) + '" alt=""><span>' + esc(x.a) + '</span><b' + (hid ? ' class="sp-hid"' : '') + '>' + (hid ? '–' : x.ga == null ? '' : x.ga) + '</b></div></div>' +
          '<div class="sp-acts">' + (ns ? '<button class="f cbtn' + (on ? ' on' : '') + '" data-act="spBell" data-l="sp" data-i="' + i + '" title="' + (on ? 'Remove reminder' : 'Remind me') + '">' + (on ? ICON.bellOn : ICON.bell) + '</button>' : '') +
          // Finished matches have no channel button (the match is over).
          (x.st === 'FT' || x.st === 'AET' || x.st === 'PEN' ? ''
            : '<button class="f btn" data-act="spWatch" data-l="sp" data-i="' + i + '">' + ICON.tv + (nets.length ? 'Watch on ' + esc(nets[0]) : 'Find Channel') + '</button>') + '</div></div>';
      }).join('') + '</section>';
    }).join('');
    S.lists.sp = flat;
    $('#spBody').innerHTML = (html || (partial ? '' : '<div class="empty">' + (f === 'live' ? 'No matches are live right now.' : f === 'rem' ? 'No reminders yet. Press the bell on a match to get a notification before kick-off.' : f === 'mine' ? 'None of your teams play on this day. To follow a team, open one of its matches and press Goal alerts.' : 'No matches in these leagues on this day. Try "All Leagues".') + '</div>')) +
      (partial ? '<div class="loading" style="padding:1rem 0">Loading more leagues…</div>' : '');
    if (keepFocus) { var b = $('#spBody [data-act="' + keepFocus[0] + '"][data-i="' + keepFocus[1] + '"]'); if (b) b.focus(); }
  }
  ACT.spDay = function (el) { SP.day = +el.getAttribute('data-d'); S.tok++; viewSports(); var c = $('[data-act="spDay"][data-d="' + SP.day + '"]'); if (c) c.focus(); };
  ACT.spFilter = function (el) {
    SP.filter = el.getAttribute('data-f');
    $$('[data-act="spFilter"]').forEach(function (b) { b.classList.toggle('on', b === el); });
    var c = SP.cache[spDate(SP.day)]; if (c) spRender(c.list);
  };
  ACT.spBell = function (el, list, i) {
    var x = list[i], r = reminders(), had = remFor(x, r);
    if (had) { delete r[had]; toast('Reminder removed'); }
    else { r[x.id] = x; toast('We\'ll remind you 10 minutes before kick-off'); }
    save('reminders', r);
    var on = !had; el.classList.toggle('on', on); el.innerHTML = on ? ICON.bellOn : ICON.bell;
  };
  ACT.spWatch = function (el, list, i) { findMatchChannel(list[i]); };

  /* ---------- Match events: goals (with who assisted), cards and substitutions. Just the essentials. ----------
     ESPN matches: the summary's keyEvents (goal participants = scorer, assister; substitution = in, out; own goals are
     listed under the team that gains the goal). API-Sports: /fixtures/events (subst: player = out, assist = in;
     own goals are listed under the scorer's own team, so they're flipped). Finished matches are kept on this device. */
  var MX = { x: null, timer: 0 };
  function mxStarted(x) { return !!x && !(x.st === 'NS' || x.st === 'TBD' || x.st === 'PST' || x.st === 'CANC'); }
  function mxDone(x) { return x.st === 'FT' || x.st === 'AET' || x.st === 'PEN'; }
  function mxLoad(x) {
    var ck = 'mx.' + x.id, c = load(ck, null);
    if (S.demo) return Promise.resolve(Demo.events(x));
    if (c && (c.done || Date.now() - c.at < (x.src === 'espn' ? 50000 : 110000))) return Promise.resolve(c.ev);
    var keep = function (ev) {
      save(ck, { at: Date.now(), done: mxDone(x), ev: ev });
      try { Object.keys(localStorage).forEach(function (k) { if (/^iptv\.mx\./.test(k)) { var v = JSON.parse(localStorage.getItem(k) || 'null'); if (!v || Date.now() - v.at > 30 * 864e5) localStorage.removeItem(k); } }); } catch (e) {}
      return ev;
    };
    if (x.src === 'espn') {
      var slug = (ESPN_SLUG.filter(function (l) { return l[0] === x.lg; })[0] || [])[1];
      if (!slug) return Promise.reject(err('offline'));
      return fetchJson(px('https://site.api.espn.com/apis/site/v2/sports/soccer/' + slug + '/summary?event=' + String(x.id).slice(1)), 12000).then(function (j) {
        var comp = (j && j.header && j.header.competitions && j.header.competitions[0]) || {};
        var home = arr(comp.competitors).filter(function (t) { return t.homeAway === 'home'; })[0] || {}, hid = String((home.team && home.team.id) || home.id || '');
        return keep(arr(j && j.keyEvents).map(function (e) {
          var t = String((e.type && e.type.type) || ''), ps = arr(e.participants).map(function (p) { return (p.athlete && p.athlete.displayName) || ''; });
          var k = /own-goal/.test(t) || /^goal/.test(t) || /penalty.*scored/.test(t) ? 'goal' : /red/.test(t) ? 'rc' : /yellow/.test(t) ? 'yc' : /substitution/.test(t) ? 'sub' : '';
          var d = /own-goal/.test(t) ? 'og' : /penalty/.test(t) ? 'pen' : '';
          return { m: (e.clock && e.clock.displayValue) || '', k: k, side: String((e.team && e.team.id) || '') === hid ? 'h' : 'a', p: ps[0] || '', p2: d === 'og' ? '' : ps[1] || '', d: d };
        }).filter(function (e) { return e.k && e.p; }));
      });
    }
    if (!asKey()) return Promise.reject(err('spkey'));
    return fetchJson('https://v3.football.api-sports.io/fixtures/events?fixture=' + x.id, 15000, { 'x-apisports-key': asKey() }).then(function (d) {
      var errs = d && d.errors && !Array.isArray(d.errors) ? d.errors : null;
      if (errs && Object.keys(errs).length) throw err(errs.requests ? 'splimit' : errs.plan ? 'spplan' : 'spkey');
      return keep(arr(d && d.response).map(function (e) {
        var det = String(e.detail || ''), nm = function (p) { return (p && p.name) || ''; };
        var k = e.type === 'Goal' ? (/Missed/i.test(det) ? '' : 'goal') : e.type === 'Card' ? (/Red|Second/i.test(det) ? 'rc' : 'yc') : e.type === 'subst' ? 'sub' : '';
        var dd = /Own/i.test(det) ? 'og' : /Penalty/i.test(det) ? 'pen' : '';
        var side = (e.team && e.team.name) === x.h ? 'h' : 'a';
        if (dd === 'og') side = side === 'h' ? 'a' : 'h';
        var m = e.time ? (e.time.elapsed || 0) + (e.time.extra ? '+' + e.time.extra : '') + '\'' : '';
        return k === 'sub' ? { m: m, k: k, side: side, p: nm(e.assist), p2: nm(e.player), d: '' }
          : { m: m, k: k, side: side, p: nm(e.player), p2: k === 'goal' && dd !== 'og' ? nm(e.assist) : '', d: dd };
      }).filter(function (e) { return e.k && e.p; }));
    });
  }
  var MX_IC = {
    goal: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5l4 2.9-1.5 4.7h-5L8 10.4z"/><path d="M12 3v4.5M16 10.4l4.4-1.6M14.5 15.1l2.7 3.9M9.5 15.1l-2.7 3.9M8 10.4L3.6 8.8"/></svg>',
    sub: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 20V5M4 9l4-4 4 4" stroke="#3ecf6e"/><path d="M16 4v15M12 15l4 4 4-4" stroke="#ef5350"/></svg>'
  };
  function mxRow(e) {
    var ic = e.k === 'goal' ? MX_IC.goal : e.k === 'sub' ? MX_IC.sub : '<i class="mx-card ' + e.k + '"></i>';
    var main = e.k === 'sub' ? '<b><em class="in">' + arOr('In', 'دخول') + '</em>' + esc(e.p) + '</b><small><em class="out">' + arOr('Out', 'خروج') + '</em>' + esc(e.p2) + '</small>'
      : '<b>' + esc(e.p) + (e.d === 'pen' ? ' <em class="tag">' + arOr('pen', 'ركلة جزاء') + '</em>' : e.d === 'og' ? ' <em class="tag">' + arOr('own goal', 'هدف عكسي') + '</em>' : '') + '</b>' +
        (e.p2 ? '<small>' + arOr('Assist: ', 'صناعة: ') + esc(e.p2) + '</small>' : '');
    var cell = '<div class="mx-ev ' + e.k + '">' + '<span class="mx-ic">' + ic + '</span><div class="mx-tx">' + main + '</div></div>';
    return '<div class="f mx-row" tabindex="0">' + (e.side === 'h' ? cell : '<div></div>') + '<span class="mx-m">' + esc(e.m) + '</span>' + (e.side === 'a' ? cell : '<div></div>') + '</div>';
  }
  function mxOpen(x) {
    MX.x = x; S.mxOpen = true; clearInterval(MX.timer);
    var g = $('#genres');
    var fol = function (s, n) { if (isKids()) return ''; var on = teamFollowed(n); return '<button class="f btn mx-fol' + (on ? ' on' : '') + '" data-act="teamFollow" data-s="' + s + '">' + teamFollowHTML(on) + '</button>'; };
    g.innerHTML = '<div class="gnr-box mx-box"><div class="gnr-head"><h2>' + esc(x.lgn || arOr('Match', 'المباراة')) + '</h2>' +
      '<button class="f mclose" data-act="mxClose" aria-label="Close" style="position:static;margin-left:auto">' + ICON.close + '</button></div>' +
      '<div class="mx-score"><div class="mx-t"><img src="' + esc(x.hl) + '" alt=""><span>' + esc(x.h) + '</span>' + fol('h', x.h) + '</div>' +
      '<div class="mx-n"><b id="mxGoals">' + (shielded(x) ? '? – ?' : (x.gh == null ? 0 : x.gh) + ' – ' + (x.ga == null ? 0 : x.ga)) + '</b>' + spStatus(x) +
        (mxStarted(x) ? '<button class="f btn mx-shield" data-act="shieldToggle">' + SHIELD_IC + (shielded(x) ? arOr('Show score', 'أظهر النتيجة') : arOr('Hide score', 'أخفِ النتيجة')) + '</button>' : '') + '</div>' +
      '<div class="mx-t"><img src="' + esc(x.al) + '" alt=""><span>' + esc(x.a) + '</span>' + fol('a', x.a) + '</div></div>' +
      '<div class="mx-body" id="mxBody"><div class="loading">' + arOr('Loading match events…', 'جاري تحميل أحداث المباراة…') + '</div></div></div>';
    g.hidden = false;
    var cb = $('[data-act="mxClose"]', g); if (cb) cb.focus();
    if (!mxStarted(x)) { $('#mxBody').innerHTML = '<div class="empty">' + arOr('Kick-off at ' + clock(x.ts) + '. Goals, cards and substitutions show here once it starts.', 'تبدأ المباراة الساعة ' + clock(x.ts) + '. تظهر الأهداف والبطاقات والتبديلات هنا عند بدايتها.') + '</div>'; return; }
    var draw = function () {
      if (shielded(x)) { $('#mxBody').innerHTML = '<div class="empty">' + arOr('The score is hidden, so goals and cards are too. Press Show score when you\'re ready.', 'النتيجة مخفية، فالأهداف والبطاقات مخفية أيضاً. اضغط أظهر النتيجة متى ما كنت جاهز.') + '</div>'; return; }
      mxLoad(x).then(function (ev) {
        if (!S.mxOpen || MX.x !== x) return;
        var body = $('#mxBody'); if (!body) return;
        if (LIVE_ST[x.st]) {
          var gh = ev.filter(function (e) { return e.k === 'goal' && e.side === 'h'; }).length, ga = ev.filter(function (e) { return e.k === 'goal' && e.side === 'a'; }).length;
          $('#mxGoals').textContent = Math.max(gh, x.gh || 0) + ' – ' + Math.max(ga, x.ga || 0);
        }
        body.innerHTML = ev.length ? ev.map(mxRow).join('') : '<div class="empty">' + arOr('No goals, cards or substitutions yet.', 'لا توجد أهداف أو بطاقات أو تبديلات حتى الآن.') + '</div>';
      }, function (e) {
        if (!S.mxOpen || MX.x !== x) return;
        var body = $('#mxBody'); if (!body) return;
        body.innerHTML = '<div class="empty">' + (e && e.kind === 'splimit' ? arOr('Today\'s free match data has run out. Try again tomorrow.', 'انتهت بيانات المباريات المجانية لليوم. حاول غداً.')
          : arOr('Couldn\'t load the match events. Try again in a minute.', 'تعذر تحميل أحداث المباراة. حاول بعد دقيقة.')) + '</div>';
      });
    };
    draw();
    // Live matches refresh while the panel is open (ESPN every minute; API-Sports every 2 minutes to save requests).
    if (LIVE_ST[x.st]) MX.timer = setInterval(function () { if (!S.mxOpen || document.hidden) return; draw(); }, x.src === 'espn' ? 60000 : 120000);
  }
  function mxClose(noFocus) {
    if (!S.mxOpen) return;
    S.mxOpen = false; clearInterval(MX.timer);
    var g = $('#genres'); g.hidden = true; g.innerHTML = '';
    if (!noFocus && MX.x) { var i = (S.lists.sp || []).indexOf(MX.x), b = $('#spBody [data-act="spOpen"][data-i="' + i + '"]'); if (b) b.focus(); }
  }
  ACT.spOpen = function (el, list, i) { if (list[i]) mxOpen(list[i]); };
  ACT.mxClose = function () { mxClose(); };


  /* ---------- Spoiler shield: a match's score stays hidden everywhere (Sports page, match panel, goal and full-time
     notes, the goal celebration) until you choose to see it. Per profile:
       shield.<acct>    matches hidden by hand ("Hide score"), or automatically while you watch a replay of them
       shieldOff.<acct> matches you chose to reveal
       spShield (profile setting) = hide every match of your teams until you reveal it.
     A match is known by both teams and the day, so ESPN and API-Sports copies of it count as the same match. */
  function shieldKey(x) { var d = new Date((x.ts || 0) * 1000); return [teamKey(x.h), teamKey(x.a), d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())].join('|'); }
  function shieldTidy(o) { var cut = Date.now() - 4 * 864e5; Object.keys(o).forEach(function (k) { if (o[k] < cut) delete o[k]; }); return o; }
  function shielded(x) {
    if (!x || !mxStarted(x)) return false;
    var k = shieldKey(x);
    if (load('shieldOff.' + acct(), {})[k]) return false;
    if (load('shield.' + acct(), {})[k]) return true;
    return !!setting('spShield') && (teamFollowed(x.h) || teamFollowed(x.a));
  }
  function shieldSet(x, hide) {
    var k = shieldKey(x), on = shieldTidy(load('shield.' + acct(), {})), off = shieldTidy(load('shieldOff.' + acct(), {}));
    if (hide) { on[k] = Date.now(); delete off[k]; } else { delete on[k]; off[k] = Date.now(); }
    save('shield.' + acct(), on); save('shieldOff.' + acct(), off);
  }
  var SHIELD_IC = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12s3.5-6 9-6c1.6 0 3 .5 4.2 1.2M21 12s-3.5 6-9 6c-1.6 0-3-.5-4.2-1.2"/><path d="M4 20L20 4"/></svg>';
  // Hide / Show score, from the match panel.
  ACT.shieldToggle = function () {
    var x = MX.x; if (!x) return;
    var hide = !shielded(x); shieldSet(x, hide);
    toast(hide ? arOr('Score hidden. Goal alerts for this match are off too.', 'النتيجة مخفية. وتنبيهات الأهداف لهذه المباراة متوقفة أيضاً.') : arOr('Score shown', 'النتيجة ظاهرة'), 3500);
    mxOpen(x);
    var b = $('#genres [data-act="shieldToggle"]'); if (b) b.focus();
    var c = SP.cache[spDate(SP.day)]; if (c && S.view === 'sports') spRender(c.list);
  };
  // Watching a replay of a match (a movie or episode whose title names both teams) hides that match's score.
  function shieldReplayCheck() {
    var it = P.cur; if (!it || it.kind !== 'vod' || player.hidden) return;
    var t = teamKey((it.kicker || '') + ' ' + (it.title || '')); if (!t) return;
    var pool = arr(TEAM.list).slice(); Object.keys(SP.cache || {}).forEach(function (d) { pool = pool.concat(arr(SP.cache[d] && SP.cache[d].list)); });
    pool.forEach(function (x) {
      var h = teamKey(x.h).slice(0, 7), a = teamKey(x.a).slice(0, 7);
      if (h && a && t.indexOf(h) >= 0 && t.indexOf(a) >= 0 && mxStarted(x) && !load('shieldOff.' + acct(), {})[shieldKey(x)] && !load('shield.' + acct(), {})[shieldKey(x)]) {
        shieldSet(x, true);
        toast(arOr('Watching a replay: the score of ' + x.h + ' vs ' + x.a + ' is hidden everywhere until you show it', 'تشاهد إعادة: نتيجة ' + x.h + ' و' + x.a + ' مخفية في كل مكان حتى تظهرها'), 6000);
      }
    });
  }
  /* ---------- Match day mode (profile setting matchDay, off by default) ----------
     On a day one of your teams plays, Home opens with that match: countdown, then live minute, and a button for the
     right channel. At kick-off a note says the match is on. */
  function mdMatch() {
    return arr(TEAM.list).filter(function (x) { return x.st !== 'PST' && x.st !== 'CANC' && !(mxDone(x) && Date.now() / 1000 > x.ts + 3 * 3600); })
      .sort(function (a, b) { return a.ts - b.ts; })[0] || null;
  }
  function mdBanner(rows) {
    if (!setting('matchDay') || isKids() || S.demo || !myTeams().length) return;
    var put = function () {
      var x = mdMatch(); if (!x || !document.body.contains(rows) || $('#mdBan')) return;
      S.lists.md = [x];
      var now = Date.now() / 1000, live = LIVE_ST[x.st], done = mxDone(x), hid = shielded(x);
      var when = live ? arOr('Live now', 'مباشر الآن') + (x.el ? ' · ' + x.el + '\'' : '') : done ? arOr('Full time', 'انتهت') : arOr('Today ', 'اليوم ') + clock(x.ts) + ' · ' + arOr('in ', 'بعد ') + hmLeft(x.ts * 1000 - Date.now());
      var score = (live || done) && !hid ? '<b class="md-score">' + (x.gh || 0) + ' – ' + (x.ga || 0) + '</b>' : '<span class="md-vs">' + arOr('vs', 'ضد') + '</span>';
      var nets = leagueTV(x);
      rows.insertAdjacentHTML('afterbegin', '<section class="hrow md-ban" id="mdBan"><div class="md-card"><div class="md-k">' + esc(arOr('Match day', 'يوم المباراة') + ' · ' + (x.lgn || '')) + '</div>' +
        '<div class="md-teams"><span><img src="' + esc(x.hl) + '" alt="">' + esc(x.h) + '</span>' + score + '<span><img src="' + esc(x.al) + '" alt="">' + esc(x.a) + '</span></div>' +
        '<div class="md-when">' + esc(when) + '</div><div class="md-btns">' + (done ? '' : '<button class="f btn white" data-act="spWatch" data-l="md" data-i="0">' + ICON.tv + esc(nets.length ? arOr('Watch on ', 'شاهد على ') + nets[0] : arOr('Find Channel', 'ابحث عن القناة')) + '</button>') +
        '<button class="f btn" data-act="spOpen" data-l="md" data-i="0">' + esc(arOr('Match events', 'أحداث المباراة')) + '</button></div></div></section>');
    };
    if (TEAM.list) { put(); return; }
    spFixtures(0, false).then(function (list) {
      var teams = myTeams();
      TEAM.list = arr(list).filter(function (x) { return teams.some(function (t) { return teamIs(x.h, t) || teamIs(x.a, t); }); });
      TEAM.day = spDate(0); TEAM.at = Date.now(); put();
    }, function () {});
  }
  /* ---------- Goal celebration (profile setting goalParty, off by default) ----------
     When one of your teams scores: a movie or episode pauses, confetti falls in the app's colours and a stadium roar
     plays (goal.aac). Live TV keeps playing underneath. Never for a match behind the spoiler shield. */
  var PARTY = { busy: false };
  function goalParty(x, side, line) {
    if (!setting('goalParty') || PARTY.busy) return;
    PARTY.busy = true;
    var wasPlaying = !player.hidden && P.cur && P.cur.kind === 'vod' && !video.paused;
    if (wasPlaying) { try { video.pause(); } catch (e) {} }
    var team = side === 'h' ? x.h : x.a, logo = side === 'h' ? x.hl : x.al;
    var el = document.createElement('div'); el.id = 'goalParty';
    var cols = ['#22c35e', '#56c96b', '#149447', '#f5f5f5', '#e8c35a'], bits = '';
    for (var i = 0; i < 70; i++) {
      bits += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;background:' + cols[i % cols.length] + ';animation-delay:' + (Math.random() * 1.6).toFixed(2) + 's;animation-duration:' + (2.6 + Math.random() * 2).toFixed(2) + 's;--r:' + Math.round(Math.random() * 720 - 360) + 'deg;--x:' + Math.round(Math.random() * 160 - 80) + 'px;' + (i % 3 ? '' : 'width:.5rem;height:.5rem;border-radius:50%;') + '"></i>';
    }
    el.innerHTML = '<div class="gp-bits">' + bits + '</div><div class="gp-card"><img src="' + esc(logo) + '" alt=""><div class="gp-word">' + esc(arOr('Goal', 'هدف')) + '</div>' +
      '<div class="gp-team">' + esc(team) + '</div><div class="gp-line">' + esc(line) + '</div>' +
      (wasPlaying ? '<div class="gp-note">' + esc(arOr('Paused for the goal. Press OK to keep watching.', 'أوقفنا التشغيل للهدف. اضغط OK لتكمل المشاهدة.')) + '</div>' : '') + '</div>';
    document.body.appendChild(el);
    try { var a = new Audio('goal.aac'); a.volume = .75; var pr = a.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {}
    var end = function () {
      if (!el.parentNode) return;
      el.classList.add('out'); setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); PARTY.busy = false; }, 600);
      document.removeEventListener('keydown', key, true);
    };
    var key = function (e) {
      if (KEYS[e.keyCode] === 'enter' || KEYS[e.keyCode] === 'back') {
        e.preventDefault(); e.stopPropagation();
        if (wasPlaying && KEYS[e.keyCode] === 'enter') { try { var p = video.play(); if (p && p.catch) p.catch(function () {}); } catch (e2) {} }
        end();
      }
    };
    document.addEventListener('keydown', key, true);
    setTimeout(end, wasPlaying ? 12000 : 7000);
  }
  /* ---------- Your Ramadan series: the Ramadan shows this profile follows (in My List, or started), each with where
     you are: "Episode 14 is new tonight" / "Next: Episode 9" / "You're up to date". OK plays your next episode
     (or carries on the one you're in the middle of). Only in Ramadan (iptv.ramTest shows it any time, for testing). */
  function ramadanCat() {
    var yr = new Date().getFullYear();
    return api('get_series_categories').then(function (cs) {
      return arr(cs).filter(function (x) { return /رمضان|ramadan/i.test(x.category_name || ''); })
        .sort(function (a, b) { var ya = +((/(20\d\d)/.exec(a.category_name) || [])[1] || 0), yb = +((/(20\d\d)/.exec(b.category_name) || [])[1] || 0); return Math.abs(yr - ya) - Math.abs(yr - yb); })[0] || null;
    });
  }
  function ramTrack(rows) {
    if (!(isRamadan() || load('ramTest', false)) || isKids()) return;
    var started = {}, rs = resumes();
    Object.keys(rs).forEach(function (k) { var it = rs[k] && rs[k].ref && rs[k].ref.item, sr = it && it._sr; if (sr && sr.series_id != null) started[String(sr.series_id)] = 1; });
    arr(recentlyPlayed()).forEach(function (r) { var it = r && r.ref && r.ref.item, sr = it && it._sr; if (sr && sr.series_id != null) started[String(sr.series_id)] = 1; });
    ramadanCat().then(function (c) {
      if (!c) return;
      return api('get_series', { category_id: c.category_id }).then(function (list) {
        var mine = arr(list).filter(function (m) { return started[String(m.series_id)] || isFav('series', m); }).slice(0, 10);
        if (!mine.length) return;
        return Promise.all(mine.map(function (m) {
          return withTimeout(api('get_series_info', { series_id: m.series_id }), 12000, null).then(function (d) { return ramState(m, d || {}); }, function () { return null; });
        })).then(function (items) {
          items = items.filter(Boolean).sort(function (a, b) { return (b._ram.fresh ? 1 : 0) - (a._ram.fresh ? 1 : 0); });
          if (!items.length || !document.body.contains(rows) || $('#sRamT')) return;
          S.lists.hRamT = items;
          var html = '<section class="hrow" id="sRamT"><h2>' + esc(arOr('Your Ramadan series', 'مسلسلاتك الرمضانية')) + '</h2><div class="hscroll">' + items.map(function (m, i) {
            var r = m._ram;
            return posterCard(m, i, 'hRamT', 'series', r.prog, r.sub).replace('data-act="openSeries"', 'data-act="ramNext"').replace('class="f card"', 'class="f card' + (r.fresh ? ' ram-new' : '') + '"');
          }).join('') + '</div></section>';
          var first = rows.querySelector('.hrow');
          if (first) first.insertAdjacentHTML('afterend', html); else rows.insertAdjacentHTML('afterbegin', html);
          artObserve($('#sRamT'));
        });
      });
    }).catch(function () {});
  }
  // Where this profile is in a show: the latest season's episodes, the last one started, and what plays next.
  function ramState(m, d) {
    var eps = d.episodes || {}, ss = Object.keys(eps).filter(function (s) { return arr(eps[s]).length; }).sort(function (a, b) { return a - b; });
    if (!ss.length) return null;
    var s = ss[ss.length - 1], list = arr(eps[s]).slice().sort(function (a, b) { return (+a.episode_num || 0) - (+b.episode_num || 0); });
    var info = d.info || {}, title = cleanTitle(m.name).title, poster = info.cover || m.cover || m._art || '';
    list.forEach(function (ep, i) { ep._series = title; ep._season = s; ep._poster = poster; ep._back = arr(info.backdrop_path)[0] || ''; ep._sr = m; ep._i = i; });
    var seen = seenEps(), rs = resumes(), last = -1;
    list.forEach(function (ep, i) { if (seen['e:' + ep.id] || rs['e:' + ep.id]) last = i; });
    var next = last >= 0 && rs['e:' + list[last].id] ? last : last + 1;
    var newest = list[list.length - 1], n = function (i) { return list[i].episode_num || i + 1; };
    var fresh = !!(newest && +newest.added && Date.now() / 1000 - +newest.added < 26 * 3600 && next <= list.length - 1);
    var sub = next >= list.length ? arOr('You\'re up to date', 'أنت متابع لآخر حلقة')
      : fresh && next === list.length - 1 ? arOr('Episode ' + n(next) + ' is new tonight', 'الحلقة ' + n(next) + ' جديدة الليلة')
        : arOr('Next: Episode ' + n(next), 'التالية: الحلقة ' + n(next)) + (fresh ? arOr(' · Episode ' + n(list.length - 1) + ' new tonight', ' · الحلقة ' + n(list.length - 1) + ' جديدة الليلة') : '');
    var r = next < list.length ? rs['e:' + list[next].id] : null;
    m._ram = { list: list, i: next, sub: sub, fresh: fresh, prog: r && r.d ? r.t / r.d : 0 };
    return m;
  }
  ACT.ramNext = function (el, list, i) {
    var m = list[i], r = m && m._ram; if (!m) return;
    if (r && r.i < r.list.length) playEpisode(r.list, r.i, true); else openSeries(m);
  };
  ACT.goSettingsSports = function () { S.setSec = CFG.devMode ? 'dev' : 'sports'; go('settings'); };   // the key is in Developer Options
  /* Where each league is shown in the Middle East (rights holders, 2025-26):
   * Saudi football (Pro League, King's Cup, Super Cup, First Division) = Thmanyah, exclusive to 2031;
   * UEFA club competitions, Premier League, La Liga, Ligue 1, Bundesliga = beIN SPORTS.
   * Users can change these in Settings → Sports & Notifications → League channels. */
  var LEAGUE_TV = { 307: ['Thmanyah'], 2: ['beIN'], 3: ['beIN'], 848: ['beIN'], 39: ['beIN'], 140: ['beIN'], 61: ['beIN'], 78: ['beIN'], 135: ['beIN'],
    1: ['beIN'], 4: ['beIN'], 13: ['beIN'], 17: ['beIN', 'SSC', 'Thmanyah'], 233: ['ON Time Sports'], 200: ['Arryadia'], 253: ['Apple TV'] };
  // How each broadcaster usually appears in IPTV channel names (English and Arabic spellings).
  var TV_ALIASES = { 'thmanyah': ['thmanyah', 'thmanya', 'thamanya', 'thamanyah', 'ثمانية', 'ثمانيه'], 'bein': ['bein', 'be in', 'بي ان', 'بي إن', 'بين سبورت'],
    'ssc': ['ssc', 'اس اس سي'], 'on time sports': ['on time', 'ontime', 'on sport', 'أون تايم', 'اون تايم'], 'arryadia': ['arryadia', 'arriadia', 'الرياضية'], 'apple tv': ['apple tv', 'mls season'] };
  function leagueTV(x) {
    var custom = load('leagueTv', {})[x.lg];
    if (custom) return String(custom).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    return LEAGUE_TV[x.lg] || (/saudi/i.test(x.lgc || '') ? ['Thmanyah'] : []);
  }
  function tvKeys(nets) {
    var keys = [];
    nets.forEach(function (n) { (TV_ALIASES[n.toLowerCase()] || [n.toLowerCase()]).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); }); });
    return keys;
  }
  // "Find Channel": show the provider channels that carry this league (best quality first), plus their categories.
  function findMatchChannel(x) {
    var nets = leagueTV(x), keys = tvKeys(nets);
    closePlayer(); closeModal(true);
    var head = '<button class="f mclose" data-act="closeModal" aria-label="Close" style="position:absolute">' + ICON.close + '</button><div class="mbody fc"><div class="fc-head">' +
      '<div class="fc-logos"><img src="' + esc(x.hl) + '" alt=""><span>vs</span><img src="' + esc(x.al) + '" alt=""></div><div><div class="fc-k">' + esc(x.lgn) + '</div>' +
      '<h2>' + esc(x.h) + ' vs ' + esc(x.a) + '</h2><p>' + (nets.length ? 'Shown on <b>' + esc(nets.join(' / ')) + '</b> in the Middle East' : 'Broadcaster not known for this league') + ' · ' + clock(x.ts) + '</p></div></div>';
    openModal(head + '<div class="loading">Looking through your channels…</div></div>');
    Promise.all([api('get_live_streams').catch(function () { return []; }), api('get_live_categories').catch(function () { return []; })]).then(function (r) {
      if ($('#modal').hidden) return;
      var chans = arr(r[0]), cats = arr(r[1]);
      var has = function (s) { s = String(s || '').toLowerCase(); return keys.some(function (k) { return s.indexOf(k) >= 0; }); };
      var score = function (ch) {
        var n = String(ch.name || '').toLowerCase(), s = 0;
        if (/\b(4k|uhd|2160)\b/.test(n)) s += 30; else if (/\bfhd\b|1080/.test(n)) s += 20; else if (/\bhd\b/.test(n)) s += 10;
        keys.forEach(function (k, i) { if (n.indexOf(k) >= 0) s += 50 - i; });
        return s;
      };
      var hits = keys.length ? chans.filter(function (ch) { return has(ch.name); }).sort(function (a, b) { return score(b) - score(a); }).slice(0, 24) : [];
      var catHits = keys.length ? cats.filter(function (c) { return has(c.category_name); }) : [];
      var sportCats = cats.filter(function (c) { return /sport|رياض/i.test(c.category_name || ''); }).filter(function (c) { return catHits.indexOf(c) < 0; }).slice(0, 8);
      S.lists.fc = hits;
      var html = '';
      if (hits.length) {
        html += '<h3 class="fc-sec">Watch it on</h3><div class="fc-best"><button class="f btn white" data-act="playLive" data-l="fc" data-i="0">' + ICON.play + 'Watch on ' + esc(hits[0].name) + '</button></div>' +
          '<h3 class="fc-sec">All ' + esc(nets.join(' / ')) + ' channels (' + hits.length + ')</h3>' + hits.map(function (c, i) { return chRow(c, i, 'fc'); }).join('');
      } else {
        html += '<div class="errbox"><div class="ei">!</div><div><h4>' + (nets.length ? 'No ' + esc(nets.join(' / ')) + ' channels found' : 'We don\'t know this league\'s channel') + '</h4><p>' +
          (nets.length ? 'Your channel list doesn\'t have a channel with "' + esc(nets[0]) + '" in its name. Try the sports categories below, or set the right channel name in Settings → Sports & Notifications → League channels.'
            : 'Try the sports categories below, or tell ' + PROV + ' which channel shows this league in Settings → Sports & Notifications → League channels.') + '</p></div></div>';
      }
      var catBtns = catHits.concat(sportCats);
      if (catBtns.length) html += '<h3 class="fc-sec">' + (catHits.length ? 'Go to the channel list' : 'Sports categories') + '</h3><div class="fc-cats">' + catBtns.map(function (c) {
        return '<button class="f btn" data-act="openCat" data-v="live" data-c="' + esc(c.category_id) + '">' + ICON.tv + esc(c.category_name) + '</button>';
      }).join('') + '</div>';
      $('#mbox').innerHTML = head + html + '</div>';
      epgObserve($('#mbox'));
      focusFirst($('#mbox'));
    });
  }
  // Match notifications: checked every 20 seconds while the app is open, on any screen (even while watching).
  var NOTE = {};
  function noteTick() {
    try { shieldReplayCheck(); } catch (e) {}
    if ($('#app').hidden) return;
    epNoteTick();   // episode reminders the viewer set themselves always fire
    teamTick();     // goals for the teams this profile follows
    prayTick();     // prayer times (when turned on in Settings)
    if (!CFG.notify) return;
    var r = reminders(), now = Date.now() / 1000, changed = false;
    Object.keys(r).forEach(function (id) {
      var x = r[id];
      if (now > x.ts + 3 * 3600) { delete r[id]; changed = true; return; }
      if (!x.n10 && now >= x.ts - 600 && now < x.ts) { x.n10 = 1; changed = true; notify(x, 'Starts in ' + Math.max(1, Math.round((x.ts - now) / 60)) + ' minutes'); }
      else if (!x.n0 && now >= x.ts && now < x.ts + 900) { x.n0 = 1; x.n10 = 1; changed = true; notify(x, 'Kick-off! The match is starting now.'); }
    });
    if (changed) save('reminders', r);
  }
  function notify(x, text) {
    var id = 'n' + Date.now() + Math.floor(Math.random() * 1000);
    NOTE[id] = x;
    $('#notes').insertAdjacentHTML('beforeend', '<div class="note" id="' + id + '"><div class="note-logos"><img src="' + esc(x.hl) + '" alt=""><span>vs</span><img src="' + esc(x.al) + '" alt=""></div>' +
      '<div class="note-text"><div class="note-k">' + ICON.bell + esc(x.lgn) + '</div><b>' + esc(x.h) + ' vs ' + esc(x.a) + '</b><span>' + esc(text) + '</span>' +
      '<div class="note-btns"><button class="f btn white" data-act="noteWatch" data-n="' + id + '">' + (leagueTV(x).length ? 'Watch on ' + esc(leagueTV(x)[0]) : 'Find Channel') + '</button><button class="f btn" data-act="noteClose" data-n="' + id + '">Dismiss</button></div></div></div>');
    var el = $('#' + id);
    requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add('in'); }); });
    setTimeout(function () { closeNote(id); }, 30000);
  }
  function closeNote(id) { var el = $('#' + id); if (!el) return; el.classList.remove('in'); setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 400); delete NOTE[id]; }
  /* ---------- Your teams: a note on any screen (even while watching) when they score, and the full-time result ----------
     Followed per profile (myTeams.<acct>). Today's matches are looked up every 2 hours; while one of your teams is
     playing, only that match is checked: ESPN's match summary every minute, or API-Sports by match id every
     4 minutes (its free plan has 100 requests a day). */
  var TEAM = { day: '', list: null, at: 0, busy: false, live: {} };
  function myTeams() { return arr(load('myTeams.' + acct(), [])); }
  function teamKey(n) { return String(n || '').toLowerCase().replace(/\b(fc|sc|cf|afc|club|saudi)\b/g, '').replace(/[^a-z0-9؀-ۿ]/g, ''); }
  function teamIs(name, t) { var a = teamKey(name), b = teamKey(t.n); return !!a && !!b && (a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0 || a.slice(0, 7) === b.slice(0, 7)); }
  function teamFollowed(name) { return myTeams().some(function (t) { return teamIs(name, t); }); }
  ACT.teamFollow = function (el) {
    var side = el.getAttribute('data-s'), x = MX.x; if (!x) return;
    var n = side === 'h' ? x.h : x.a, l = side === 'h' ? x.hl : x.al, list = myTeams(), had = list.some(function (t) { return teamIs(n, t); });
    list = had ? list.filter(function (t) { return !teamIs(n, t); }) : list.concat([{ n: n, l: l }]);
    save('myTeams.' + acct(), list.slice(-8));
    el.classList.toggle('on', !had); el.innerHTML = teamFollowHTML(!had);
    toast(had ? arOr('You won\'t get goal alerts for ' + n, 'لن تصلك تنبيهات أهداف ' + n) : arOr('Goal alerts on for ' + n + ', on any screen', 'تنبيهات أهداف ' + n + ' مفعلة في كل الشاشات'), 3500);
    TEAM.at = 0;
  };
  function teamFollowHTML(on) { return (on ? ICON.tick : ICON.bell) + '<span>' + (on ? arOr('Following', 'تتابعه') : arOr('Goal alerts', 'تنبيهات الأهداف')) + '</span>'; }
  function teamTick() {
    if (isKids() || S.demo || TEAM.busy) return;
    var teams = myTeams(); if (!teams.length) return;
    var now = Date.now(), day = spDate(0);
    if (TEAM.day !== day || now - TEAM.at > 2 * 3600000) {
      TEAM.busy = true; TEAM.day = day; TEAM.at = now;
      spFixtures(0, false).then(function (list) {
        TEAM.list = arr(list).filter(function (x) { return teams.some(function (t) { return teamIs(x.h, t) || teamIs(x.a, t); }); });
      }, function () {}).then(function () { TEAM.busy = false; });
      return;
    }
    arr(TEAM.list).forEach(function (x) {
      var s = now / 1000, st = TEAM.live[x.id] || (TEAM.live[x.id] = { gh: x.gh || 0, ga: x.ga || 0, next: 0, done: mxDone(x), goals: 0 });
      if (setting('matchDay') && !st.kick && s >= x.ts - 60 && s < x.ts + 900 && !st.done) {
        st.kick = true;
        teamNote(x, arOr('Kick-off', 'بداية المباراة'), x.h + arOr(' vs ', ' ضد ') + x.a, player.hidden ? arOr('It\'s on now', 'المباراة بدأت الآن') : arOr('It\'s on now. Open Sports to watch.', 'المباراة بدأت الآن. افتح الرياضة للمشاهدة.'));
      }
      if (st.done || s < x.ts - 300 || s > x.ts + 3.5 * 3600 || now < st.next || st.busy) return;
      st.busy = true;
      teamPoll(x).then(function (r) {
        if (!st.seen) { st.seen = true; if (now / 1000 > x.ts + 120) { st.gh = r.gh; st.ga = r.ga; st.done = r.done; } }
        var lead = function () { return x.h + ' ' + r.gh + ' – ' + r.ga + ' ' + x.a; };
        var hush = shielded(x);
        ['h', 'a'].forEach(function (side) {
          var was = side === 'h' ? st.gh : st.ga, is = side === 'h' ? r.gh : r.ga;
          if (hush) return;
          if (is > was && teamFollowed(side === 'h' ? x.h : x.a)) {
            var g = r.ev.filter(function (e) { return e.k === 'goal' && e.side === side; }).slice(-1)[0];
            teamNote(x, arOr('Goal', 'هدف') + ' · ' + (side === 'h' ? x.h : x.a), lead(), g ? g.m + ' ' + g.p + (g.p2 ? ' · ' + arOr('assist ', 'صناعة ') + g.p2 : '') : '');
            goalParty(x, side, lead() + (g ? ' · ' + g.m + ' ' + g.p : ''));
          } else if (is > was) {
            teamNote(x, arOr('Goal against', 'هدف ضد') + ' · ' + (side === 'h' ? x.a : x.h), lead(), '');
          }
        });
        st.gh = r.gh; st.ga = r.ga;
        if (r.done && !st.done) {
          st.done = true;
          if (hush) { st.next = Date.now() + 60000; return; }
          var mine = teamFollowed(x.h) ? 'h' : 'a', my = mine === 'h' ? r.gh : r.ga, their = mine === 'h' ? r.ga : r.gh;
          teamNote(x, arOr('Full time', 'نهاية المباراة'), lead(), my > their ? arOr('Three points. Enjoy the evening', 'ثلاث نقاط. استمتع بالسهرة') : my === their ? arOr('Honours even', 'تعادل') : arOr('Not our night', 'مو ليلتنا'));
        }
        st.next = Date.now() + (r.src === 'espn' ? 60000 : 240000);
      }, function () { st.next = Date.now() + 300000; }).then(function () { st.busy = false; });
    });
  }
  // One match: {gh, ga, done, ev, src}. ESPN summary by id (or found on that league's scoreboard), else API-Sports by id.
  function teamPoll(x) {
    var slug = (ESPN_SLUG.filter(function (l) { return l[0] === x.lg; })[0] || [])[1];
    var viaEspn = function (eid) {
      return fetchJson(px('https://site.api.espn.com/apis/site/v2/sports/soccer/' + slug + '/summary?event=' + eid), 12000).then(function (j) {
        var comp = (j && j.header && j.header.competitions && j.header.competitions[0]) || {}, cs = arr(comp.competitors);
        var h = cs.filter(function (c) { return c.homeAway === 'home'; })[0] || {}, a = cs.filter(function (c) { return c.homeAway === 'away'; })[0] || {};
        var t = (comp.status && comp.status.type) || {};
        var ex = { id: 'e' + eid, src: 'espn', lg: x.lg, h: x.h, a: x.a, st: t.state === 'post' ? 'FT' : '1H' };
        return mxLoad(ex).then(function (ev) { return { gh: +h.score || 0, ga: +a.score || 0, done: t.state === 'post', ev: ev, src: 'espn' }; });
      });
    };
    if (x.src === 'espn') return viaEspn(String(x.id).slice(1));
    if (slug) {
      if (x._eid) return viaEspn(x._eid);
      if (!x._eidTried) {
        x._eidTried = true;
        return fetchJson(px('https://site.api.espn.com/apis/site/v2/sports/soccer/' + slug + '/scoreboard?dates=' + spDate(0).replace(/-/g, '')), 12000).then(function (j) {
          var m = espnMap(j, x.lg).filter(function (e) { return Math.abs(e.ts - x.ts) < 2400 && (teamIs(e.h, { n: x.h }) || teamIs(e.a, { n: x.a })); })[0];
          if (!m) throw err('offline');
          x._eid = String(m.id).slice(1);
          return viaEspn(x._eid);
        }).catch(function () { return viaAs(); });
      }
    }
    return viaAs();
    function viaAs() {
      if (!asKey()) return Promise.reject(err('spkey'));
      return fetchJson('https://v3.football.api-sports.io/fixtures?id=' + x.id, 15000, { 'x-apisports-key': asKey() }).then(function (d) {
        var f = arr(d && d.response)[0]; if (!f) throw err('offline');
        var st = f.fixture.status.short, ev = arr(f.events).filter(function (e) { return e.type === 'Goal' && !/Missed/i.test(e.detail); }).map(function (e) {
          var side = (e.team && e.team.name) === x.h ? 'h' : 'a'; if (/Own/i.test(e.detail)) side = side === 'h' ? 'a' : 'h';
          return { k: 'goal', side: side, m: (e.time.elapsed || 0) + (e.time.extra ? '+' + e.time.extra : '') + '\'', p: (e.player && e.player.name) || '', p2: /Own/i.test(e.detail) ? '' : (e.assist && e.assist.name) || '' };
        });
        return { gh: f.goals.home || 0, ga: f.goals.away || 0, done: st === 'FT' || st === 'AET' || st === 'PEN', ev: ev, src: 'as' };
      });
    }
  }
  function teamNote(x, kick, bold, line) {
    var id = 'n' + Date.now() + Math.floor(Math.random() * 1000);
    NOTE[id] = x;
    $('#notes').insertAdjacentHTML('beforeend', '<div class="note goal" id="' + id + '"><div class="note-logos"><img src="' + esc(x.hl) + '" alt=""><span>vs</span><img src="' + esc(x.al) + '" alt=""></div>' +
      '<div class="note-text"><div class="note-k">' + MX_IC.goal + esc(kick) + '</div><b>' + esc(bold) + '</b>' + (line ? '<span>' + esc(line) + '</span>' : '') +
      (player.hidden ? '<div class="note-btns"><button class="f btn white" data-act="noteWatch" data-n="' + id + '">' + (leagueTV(x).length ? 'Watch on ' + esc(leagueTV(x)[0]) : 'Find Channel') + '</button><button class="f btn" data-act="noteClose" data-n="' + id + '">Dismiss</button></div>' : '') + '</div></div>');
    var el = $('#' + id);
    requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add('in'); }); });
    setTimeout(function () { closeNote(id); }, player.hidden ? 20000 : 9000);
  }
  /* ---------- Prayer times and Ramadan ----------
     Times from AlAdhan (free, no key, allows apps to call it), one request per month for the chosen city, using that
     country's own method (Umm al-Qura for Saudi, Kuwait, Qatar, Dubai, Gulf). Device-wide: CFG.prayCity + CFG.prayMode
     ('off' / 'note' / 'pause' = pause what's playing). In Ramadan: iftar / suhoor countdown on Who's watching and next
     to the clock, and a "Ramadan Series" row on Home. */
  var PRAY_CITIES = [['Riyadh', 'SA', 'الرياض'], ['Jeddah', 'SA', 'جدة'], ['Makkah', 'SA', 'مكة المكرمة'], ['Madinah', 'SA', 'المدينة المنورة'], ['Dammam', 'SA', 'الدمام'],
    ['Qassim', 'SA', 'القصيم'], ['Abha', 'SA', 'أبها'], ['Kuwait City', 'KW', 'الكويت'], ['Doha', 'QA', 'الدوحة'], ['Dubai', 'AE', 'دبي'], ['Abu Dhabi', 'AE', 'أبوظبي'],
    ['Sharjah', 'AE', 'الشارقة'], ['Manama', 'BH', 'المنامة'], ['Muscat', 'OM', 'مسقط']];
  var PRAY_METHOD = { SA: 4, KW: 9, QA: 10, AE: 16, BH: 8, OM: 8 };
  // Country names people may type (English + Arabic) → ISO code, so a typed "Khobar, Saudi Arabia" still gets
  // the country's official method. Other countries fall through and AlAdhan picks its own sensible default.
  var PRAY_COUNTRY_ALIAS = { 'saudi arabia': 'SA', 'saudi': 'SA', 'ksa': 'SA', 'السعودية': 'SA', 'المملكة العربية السعودية': 'SA',
    'kuwait': 'KW', 'الكويت': 'KW', 'qatar': 'QA', 'قطر': 'QA', 'uae': 'AE', 'u.a.e': 'AE', 'united arab emirates': 'AE', 'الامارات': 'AE', 'الإمارات': 'AE',
    'bahrain': 'BH', 'البحرين': 'BH', 'oman': 'OM', 'عمان': 'OM', 'سلطنة عمان': 'OM' };
  function prayCountryCode(country) { var k = String(country || '').toLowerCase().trim(); return PRAY_COUNTRY_ALIAS[k] || (country.length === 2 ? country.toUpperCase() : country); }
  var PRAY_NAMES = [['Fajr', 'الفجر'], ['Dhuhr', 'الظهر'], ['Asr', 'العصر'], ['Maghrib', 'المغرب'], ['Isha', 'العشاء']];
  var PRAY = { mem: {}, busy: {}, done: {} };
  function prayPreset() { return PRAY_CITIES.filter(function (c) { return c[0] === CFG.prayCity; })[0] || null; }
  // The chosen city as [city, country, label]. A preset resolves its country and Arabic name; a typed
  // "City, Country" keeps exactly what was saved (CFG.prayCity + CFG.prayCountry).
  function prayCity() {
    if (!CFG.prayCity) return null;
    if (!CFG.prayCountry) { var p = prayPreset(); if (p) return p; }  // a typed country always wins over a same-named preset
    return [CFG.prayCity, CFG.prayCountry || '', CFG.prayCity];
  }
  function prayDayKey(d) { return pad2(d.getDate()) + '-' + pad2(d.getMonth() + 1) + '-' + d.getFullYear(); }
  // The month's days for the city: [{d: 'DD-MM-YYYY', t: {Fajr: ms, …, Imsak}, hm: hijri month, hd: hijri day}], or null while loading.
  function prayMonth(d) {
    var c = prayCity(); if (!c) return null;
    var y = d.getFullYear(), m = d.getMonth() + 1, ck = 'pray.' + c[0] + '|' + (c[1] || '') + '.' + y + '-' + m;
    if (PRAY.mem[ck]) return PRAY.mem[ck];
    var saved = load(ck, null); if (saved) return (PRAY.mem[ck] = saved);
    if (PRAY.busy[ck] && Date.now() - PRAY.busy[ck] < 10 * 60000) return null;
    PRAY.busy[ck] = Date.now();
    var meth = PRAY_METHOD[c[1]] ? '&method=' + PRAY_METHOD[c[1]] : '';
    fetchJson('https://api.aladhan.com/v1/calendarByCity/' + y + '/' + m + '?city=' + enc(c[0]) + '&country=' + enc(c[1] || '') + meth + '&iso8601=true', 15000).then(function (j) {
      var days = arr(j && j.data).map(function (x) {
        var t = {};
        // iso8601=true gives each time as e.g. "2027-01-01T05:14:00+03:00" — a full timestamp with the city's own
        // offset, so Date.parse lands on the exact UTC instant for any city (no fragile offset regex).
        PRAY_NAMES.concat([['Imsak', '']]).forEach(function (p) {
          var ms = Date.parse(String(x.timings[p[0]] || '').replace(/\s*\(.*\)\s*$/, ''));
          if (!isNaN(ms)) t[p[0]] = ms;
        });
        return { d: x.date.gregorian.date, t: t, hm: +x.date.hijri.month.number, hd: +x.date.hijri.day };
      });
      if (!days.length) return;
      save(ck, days); PRAY.mem[ck] = days;
      // Keep only this month and next month on the device.
      try { Object.keys(localStorage).forEach(function (k) { var r = /^iptv\.pray\.(.+)\.(\d{4})-(\d{1,2})$/.exec(k); if (r && (+r[2] * 12 + +r[3]) < (y * 12 + m - 1)) localStorage.removeItem(k); }); } catch (e) {}
      pfClock();
    }, function () {});
    return null;
  }
  function prayDay(off) {
    var d = new Date(Date.now() + (off || 0) * 864e5), list = prayMonth(d);
    return list ? list.filter(function (x) { return x.d === prayDayKey(d); })[0] || null : null;
  }
  function isRamadan() { var t = prayDay(0); return !!t && t.hm === 9; }
  function hmLeft(ms) { var m = Math.max(1, Math.round(ms / 60000)), h = Math.floor(m / 60); return h ? arOr(h + ' h ' + (m % 60) + ' min', h + ' س ' + (m % 60) + ' د') : arOr(m + ' min', m + ' د'); }
  // In Ramadan: "Iftar in 1 h 12 min" during the day, "Suhoor ends in 3 h 5 min" (Imsak) at night.
  function ramadanLine() {
    var t = prayDay(0); if (!t || !prayCity()) return '';
    var now = Date.now(), tm = prayDay(1);
    if (t.hm === 9 && now < t.t.Maghrib && now >= (t.t.Fajr || 0)) return arOr('Iftar in ', 'الإفطار بعد ') + hmLeft(t.t.Maghrib - now);
    var imsak = now < (t.t.Imsak || 0) ? t.t.Imsak : tm && tm.t.Imsak;
    var fastTomorrow = now < (t.t.Imsak || 0) ? t.hm === 9 : tm && tm.hm === 9;
    if (fastTomorrow && imsak && imsak - now < 9 * 3600000) return arOr('Suhoor ends in ', 'ينتهي السحور بعد ') + hmLeft(imsak - now);
    return '';
  }
  function prayTick() {
    if (!CFG.prayMode || CFG.prayMode === 'off' || !prayCity()) return;
    prayMonth(new Date(Date.now() + 864e5));   // tomorrow's month, ready before midnight on the last day
    var t = prayDay(0); if (!t) return;
    var now = Date.now();
    PRAY_NAMES.forEach(function (p) {
      var at = t.t[p[0]], key = t.d + p[0];
      if (!at || PRAY.done[key] || now < at || now > at + 4 * 60000) return;
      PRAY.done[key] = 1;
      var paused = false, it = P.cur;
      if (CFG.prayMode === 'pause' && !player.hidden && it && it.kind === 'vod' && !video.paused) { video.pause(); paused = true; }
      var iftar = p[0] === 'Maghrib' && t.hm === 9;
      prayNote(arOr(p[0] + ' prayer', 'صلاة ' + p[1]) + ' · ' + clock12(new Date(at)),
        iftar ? arOr('It\'s iftar time. Ramadan Kareem', 'حان وقت الإفطار. رمضان كريم') : arOr('It\'s time to pray', 'حان وقت الصلاة'),
        paused ? arOr('Paused for you. Press Play when you\'re back', 'أوقفنا التشغيل. اضغط تشغيل عند عودتك') : '');
    });
  }
  function prayNote(bold, line, sub) {
    var id = 'n' + Date.now();
    $('#notes').insertAdjacentHTML('beforeend', '<div class="note pray" id="' + id + '"><div class="note-text"><div class="note-k">' + ICON.clock + esc(arOr('Prayer time', 'وقت الصلاة')) + '</div><b>' + esc(bold) + '</b><span>' + esc(line) + '</span>' +
      (sub ? '<span>' + esc(sub) + '</span>' : '') + (player.hidden ? '<div class="note-btns"><button class="f btn" data-act="noteClose" data-n="' + id + '">' + arOr('Dismiss', 'إغلاق') + '</button></div>' : '') + '</div></div>');
    var el = $('#' + id);
    requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add('in'); }); });
    setTimeout(function () { closeNote(id); }, 60000);
  }
  ACT.prayCity = function (el) { setCfg('prayCountry', ''); setCfg('prayCity', el.getAttribute('data-v')); setCfg('prayReloc', ''); if (!CFG.prayMode || CFG.prayMode === 'off') setCfg('prayMode', 'note'); drawSettings(); var a = $('[data-act="prayCity"][data-v="' + CFG.prayCity + '"]'); if (a) a.focus(); prayMonth(new Date()); };
  function prayCityErr(msg) { var e = $('#prayCityErr'); if (e) e.textContent = msg || ''; }
  // Edit distance (capped) — how far a typed word is from a city name we know, in English or Arabic.
  function prayEd(a, b) {
    a = String(a); b = String(b); var m = a.length, n = b.length;
    if (!m) return n; if (!n) return m; if (Math.abs(m - n) > 4) return 9;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) {
      cur[0] = i;
      for (j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      for (j = 0; j <= n; j++) prev[j] = cur[j];
    }
    return prev[n];
  }
  // When a typed city isn't recognised, relocate to the nearest city we know in the same country: a near
  // spelling (English or Arabic), or the single city we list for a one-city country. Several cities and no
  // close match → null, so we keep the old city and ask them to pick one from the list.
  function prayNearest(city, cc) {
    var inCc = PRAY_CITIES.filter(function (c) { return c[1] === cc; });
    if (!inCc.length) return null;
    var key = String(city).toLowerCase().trim(), best = null, bd = 99;
    inCc.forEach(function (c) { var d = Math.min(prayEd(key, c[0].toLowerCase()), prayEd(key, c[2])); if (d < bd) { bd = d; best = c; } });
    if (best && bd <= 3) return best;
    if (inCc.length === 1) return inCc[0];
    return null;
  }
  // Save a typed "City, Country", but only after the times actually come back — a wrong spelling keeps the old
  // city. If the service doesn't recognise the city but is reachable (confirmed with a control call to Riyadh),
  // relocate to the nearest city we know in that country instead of failing.
  ACT.prayCitySet = function () {
    var el = $('#prayCityIn'); if (!el) return;
    var raw = String(el.value || '').trim();
    var notFound = arOr('Couldn\'t find that city. Pick the nearest one from the list below.', 'ما حصّلنا هذه المدينة. اختر أقرب مدينة من القائمة بالأسفل.');
    var noReach = arOr('Couldn\'t reach the prayer-time service. Try again in a moment.', 'تعذّر الوصول لخدمة الأوقات. حاول بعد لحظة.');
    // Split on a Western or Arabic comma; the last piece is the country.
    var parts = raw.split(/[,،]/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (parts.length < 2) { prayCityErr(arOr('Add the country after a comma — e.g. Cairo, Egypt.', 'أضف الدولة بعد فاصلة — مثل Cairo, Egypt.')); return; }
    var country = parts.pop(), city = parts.join(', ');
    if (!city) { prayCityErr(arOr('Couldn\'t find that city. Type it as City, Country — e.g. Cairo, Egypt.', 'ما حصّلنا هذه المدينة. اكتبها المدينة، الدولة — مثل Cairo, Egypt.')); return; }
    prayCityErr(arOr('Checking…', 'جاري التحقق…'));
    var cc = prayCountryCode(country), d = new Date(), y = d.getFullYear(), m = d.getMonth() + 1;
    function cal(c, co) {
      var meth = PRAY_METHOD[co] ? '&method=' + PRAY_METHOD[co] : '';
      return fetchJson('https://api.aladhan.com/v1/calendarByCity/' + y + '/' + m + '?city=' + enc(c) + '&country=' + enc(co) + meth + '&iso8601=true', 15000);
    }
    function ok(j) { var days = arr(j && j.data); return !!(days.length && days[0].timings && days[0].timings.Fajr); }
    function saveCity(c, co, reloc) {
      setCfg('prayCountry', co); setCfg('prayCity', c); setCfg('prayReloc', reloc || '');
      if (!CFG.prayMode || CFG.prayMode === 'off') setCfg('prayMode', 'note');
      drawSettings(); prayMonth(new Date());
    }
    cal(city, cc).then(function (j) { if (ok(j)) saveCity(city, cc, ''); else relocate(); }, function () { relocate(); });
    function relocate() {
      // Tell "city not found" apart from an outage with a control call that is known good (Riyadh).
      cal('Riyadh', 'SA').then(function (cj) {
        if (!ok(cj)) { prayCityErr(noReach); return; }   // the service itself is down — keep the old city
        var near = prayNearest(city, cc);
        if (!near) { prayCityErr(notFound); return; }     // several cities, no close match — let them pick
        saveCity(near[0], '', raw);                       // save as a preset (prayCountry='') for method + Arabic label
      }, function () { prayCityErr(noReach); });
    }
  };
  function praySettingsHTML() {
    var c = prayCity(), t = c ? prayDay(0) : null;
    var row = function (v, label, sub) {
      return '<div class="f grow" tabindex="0" data-act="cfgPick" data-k="prayMode" data-v="' + v + '"><span class="k" style="color:inherit"><b>' + esc(label) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>' +
        ((CFG.prayMode || 'off') === v ? '<span class="check">' + ICON.tick + '</span>' : '') + '</div>';
    };
    return '<h2>' + arOr('Prayer Times &amp; Ramadan', 'أوقات الصلاة ورمضان') + '</h2>' +
      '<div class="gtitle">' + arOr('At prayer time', 'عند وقت الصلاة') + '</div><div class="group">' +
      row('off', arOr('Off', 'إيقاف')) + row('note', arOr('Show a quiet note', 'إظهار تنبيه هادئ'), arOr('On any screen, even while watching.', 'في أي شاشة، حتى أثناء المشاهدة.')) +
      row('pause', arOr('Show a note and pause', 'تنبيه مع إيقاف مؤقت'), arOr('Movies and episodes pause; live TV keeps going.', 'تتوقف الأفلام والحلقات مؤقتاً؛ البث المباشر يستمر.')) + '</div>' +
      (t ? '<div class="gtitle">' + arOr('Today in ', 'اليوم في ') + esc(arOr(c[0], c[2])) + '</div><div class="group pray-today">' + PRAY_NAMES.map(function (p) {
        return '<div class="grow"><span class="k">' + esc(arOr(p[0], p[1])) + '</span><span class="v">' + (t.t[p[0]] ? clock12(new Date(t.t[p[0]])) : '—') + '</span></div>';
      }).join('') + '</div>' : c ? '<div class="gfoot">' + arOr('Getting the times…', 'جاري جلب الأوقات…') + '</div>' : '') +
      '<div class="gtitle">' + arOr('Your city', 'مدينتك') + '</div><div class="group">' +
      '<label class="grow inp"><input class="f" id="prayCityIn" spellcheck="false" autocomplete="off"' + (IS_TV ? ' readonly' : '') + ' placeholder="' + esc(arOr('Type a city, then a comma and the country — e.g. Cairo, Egypt', 'اكتب المدينة ثم فاصلة والدولة — مثل Cairo, Egypt')) + '" value="' + esc(c && CFG.prayCountry ? c[0] + ', ' + c[1] : '') + '"></label>' +
      '<div class="f grow act" tabindex="0" data-act="prayCitySet"><span class="k" style="color:inherit"><b>' + arOr('Use this city', 'استخدم هذه المدينة') + '</b></span></div>' +
      '<div class="pf-err" id="prayCityErr"></div></div>' +
      (CFG.prayReloc && c ? '<div class="gfoot">' + esc(arOr('Couldn\u2019t find \u201c' + CFG.prayReloc + '\u201d. Showing ' + c[0] + ', the closest city we have.',
        '\u0645\u0627 \u062d\u0635\u0651\u0644\u0646\u0627 \u00ab' + CFG.prayReloc + '\u00bb. \u0646\u0639\u0631\u0636 ' + (c[2] || c[0]) + '\u060c \u0623\u0642\u0631\u0628 \u0645\u062f\u064a\u0646\u0629 \u0644\u062f\u064a\u0646\u0627.')) + '</div>' : '') +
      '<div class="gtitle">' + arOr('Or pick a city', 'أو اختر مدينة') + '</div><div class="group">' + PRAY_CITIES.map(function (x) {
        return '<div class="f grow" tabindex="0" data-act="prayCity" data-v="' + esc(x[0]) + '"><span class="k" style="color:inherit"><b>' + esc(arOr(x[0], x[2])) + '</b></span>' + (CFG.prayCity === x[0] ? '<span class="check">' + ICON.tick + '</span>' : '') + '</div>';
      }).join('') + '</div>' +
      '<div class="gfoot">' + arOr('Times use your country\'s official method (Umm al-Qura in Saudi Arabia). In Ramadan, Who\'s watching shows the time to iftar and suhoor, and Home gets a Ramadan Series row.',
        'تستخدم الأوقات الطريقة الرسمية في بلدك (أم القرى في السعودية). في رمضان تظهر مدة الإفطار والسحور في شاشة الملفات، ويظهر صف مسلسلات رمضان في الرئيسية.') + '</div>';
  }
  // Home in Ramadan: the provider's own Ramadan category (the newest one, e.g. "مسلسلات رمضان 2027").
  function ramadanRow(rows) {
    if (!isRamadan() || isKids()) return;
    var yr = new Date().getFullYear();
    api('get_series_categories').then(function (cs) {
      var c = arr(cs).filter(function (x) { return /رمضان|ramadan/i.test(x.category_name || ''); })
        .sort(function (a, b) { var ya = +((/(20\d\d)/.exec(a.category_name) || [])[1] || 0), yb = +((/(20\d\d)/.exec(b.category_name) || [])[1] || 0); return Math.abs(yr - ya) - Math.abs(yr - yb); })[0];
      if (!c) return;
      return api('get_series', { category_id: c.category_id }).then(function (list) {
        list = arr(list).slice(0, 30); if (!list.length || !document.body.contains(rows)) return;
        S.lists.hRam = list;
        var html = '<section class="hrow" id="sRam"><h2>' + esc(arOr('Ramadan Series', 'مسلسلات رمضان')) + '</h2><div class="hscroll">' + list.map(function (m, i) { return posterCard(m, i, 'hRam', 'series'); }).join('') + '</div></section>';
        var first = rows.querySelector('.hrow');
        if (first) first.insertAdjacentHTML('afterend', html); else rows.insertAdjacentHTML('afterbegin', html);
        artObserve($('#sRam'));
      });
    }).catch(function () {});
  }
  /* ---------- Copy profiles to another TV (over the home Wi-Fi) ----------
     This TV: its background service holds a copy for 30 minutes and gives it only to someone who types this TV's
     code. The other TV: types this TV's address and code, then MERGES (never deletes): a profile with the same id or
     name gets the copy's settings, and its lists / history are combined. Sign-in details are never part of it
     (only profiles and the data saved under each profile). Caches (artwork, schedules, scores) stay behind. */
  function profExport() {
    var base = acctBase(), out = { v: 1, at: Date.now(), from: APP, profiles: getProfiles(), keys: {} };
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (k.indexOf('iptv.') !== 0 || /^iptv\.(pk|mx|espn|pray|sched|plib)\./.test(k)) return;
        if (k.indexOf(base + '#') < 0) return;
        out.keys[k.slice(5).replace(base + '#', '{A}#')] = localStorage.getItem(k);
      });
    } catch (e) {}
    return JSON.stringify(out);
  }
  function profMergeVal(a, b) {
    var x, y; try { x = JSON.parse(a); y = JSON.parse(b); } catch (e) { return b; }
    if (Array.isArray(x) && Array.isArray(y)) {
      var seen = {}, out = [];
      y.concat(x).forEach(function (v) { var s = JSON.stringify(v); if (!seen[s]) { seen[s] = 1; out.push(v); } });
      return JSON.stringify(out);
    }
    if (x && y && typeof x === 'object' && typeof y === 'object') {
      var o = {};
      Object.keys(x).forEach(function (k) { o[k] = x[k]; });
      // Same entry on both TVs (a place in an episode, say): the newer one wins.
      Object.keys(y).forEach(function (k) { var p = o[k], q = y[k]; o[k] = p && q && typeof p === 'object' && typeof q === 'object' && p.at && q.at && p.at > q.at ? p : q; });
      return JSON.stringify(o);
    }
    return b;
  }
  function profImport(d) {
    var base = acctBase(), mine = getProfiles(), idMap = {}, added = 0, merged = 0;
    arr(d && d.profiles).forEach(function (p) {
      if (!p || !p.id) return;
      var nm = String(p.name || '').trim().toLowerCase();
      var same = mine.filter(function (x) { return x.id === p.id; })[0] || mine.filter(function (x) { return String(x.name || '').trim().toLowerCase() === nm; })[0];
      if (same) { Object.keys(p).forEach(function (k) { if (k !== 'id') same[k] = p[k]; }); idMap[p.id] = same.id; merged++; }
      else if (mine.length < 10) { var c = JSON.parse(JSON.stringify(p)); mine.push(c); idMap[p.id] = c.id; added++; }
    });
    save(pkey(), mine);
    Object.keys((d && d.keys) || {}).forEach(function (k0) {
      var m = /\{A\}#([A-Za-z0-9_-]+)/.exec(k0); if (!m || !idMap[m[1]]) return;
      var k = k0.replace('{A}#' + m[1], base + '#' + idMap[m[1]]), have = null;
      try { have = localStorage.getItem('iptv.' + k); } catch (e) {}
      var v = have ? profMergeVal(have, d.keys[k0]) : d.keys[k0];
      try { save(k, JSON.parse(v)); } catch (e) {}
    });
    return { added: added, merged: merged };
  }
  if (/\/zz-/.test(location.pathname)) window.__sh = { profExport: profExport, profImport: profImport, getProfiles: function () { return getProfiles(); }, goalParty: function (x, s, l) { return goalParty(x, s, l); }, shielded: function (x) { return shielded(x); }, nowItems: function () { return nowItems(); }, api: function (a, e) { return api(a, e); }, ramadanCat: function () { return ramadanCat(); }, ramState: function (m, d) { return ramState(m, d); }, syncImport: function (d) { return syncImport(d); }, gdData: function () { return gdData(); }, setResume: function (k, v) { return setResume(k, v); }, toggleFav: function (k, i) { return toggleFav(k, i); }, resumes: function () { return resumes(); }, favs: function () { return favs(); } };
  ACT.profSend = function () {
    if (!HAS_LINK || IS_PC) { toast(arOr('This works between LG TVs.', 'هذه الميزة تعمل بين أجهزة LG.')); return; }
    var text = profExport(), id = 'x' + Date.now(), size = 120000, n = Math.ceil(text.length / size), i = 0;
    openModal('<button class="f mclose" data-act="closeModal" aria-label="Close" style="position:absolute">' + ICON.close + '</button><div class="mbody move-box" style="padding-top:2.6rem"><h2>' + arOr('Copy profiles to another TV', 'نسخ الملفات إلى تلفزيون آخر') + '</h2><div id="moveInfo" class="loading">' + arOr('Getting them ready…', 'جاري التجهيز…') + '</div></div>');
    var next = function () {
      if (i >= n) { linkInfo().then(showInfo); return; }
      try { lunaCall('setExport', { id: id, n: n, i: i, text: text.slice(i * size, (i + 1) * size) }, function () { i++; next(); }); } catch (e) { $('#moveInfo').textContent = arOr('Couldn\'t get the profiles ready. Close the app and open it again.', 'تعذّر التجهيز. أغلق التطبيق وافتحه مرة أخرى.'); }
    };
    var showInfo = function (info) {
      var box = $('#moveInfo'); if (!box) return;
      var m = /^https?:\/\/([^/:?#]+)/.exec((info && info.urls && info.urls[0]) || ''), code = info && info.code;
      if (!m || !code) { box.textContent = (info && info.error) || arOr('Couldn\'t find this TV on the network.', 'تعذّر العثور على هذا التلفزيون في الشبكة.'); return; }
      box.className = '';
      box.innerHTML = '<p>' + arOr('On the other TV, open ' + APP + ' and go to <b>Settings → Profiles &amp; Kids → Get Profiles from Another TV</b>. Type:', 'في التلفزيون الآخر افتح ' + APP + ' واذهب إلى <b>الإعدادات ← الملفات والأطفال ← جلب الملفات من تلفزيون آخر</b> واكتب:') + '</p>' +
        '<div class="move-code"><div><small>' + arOr('This TV\'s address', 'عنوان هذا التلفزيون') + '</small><b>' + esc(m[1]) + '</b></div><div><small>' + arOr('Code', 'الرمز') + '</small><b>' + esc(String(code).slice(0, 3) + ' ' + String(code).slice(3)) + '</b></div></div>' +
        '<p class="move-note">' + arOr(getProfiles().length + ' profiles are ready, with their lists, history, PINs and looks. Your sign-in isn\'t included: sign in on the other TV first. Ready for 30 minutes.',
          getProfiles().length + ' ملفات جاهزة مع قوائمها وسجلها ورموزها ومظهرها. بيانات الدخول غير مشمولة: سجّل الدخول في التلفزيون الآخر أولاً. متاحة لمدة 30 دقيقة.') + '</p>';
    };
    next();
  };
  ACT.profGet = function () {
    nameDialog(arOr('The other TV\'s address', 'عنوان التلفزيون الآخر'), load('moveFrom', ''), arOr('Next', 'التالي'), function (addr) {
      addr = String(addr || '').trim().replace(/^https?:\/\//, '').replace(/[/:].*$/, '');
      if (!/^[\w.-]+$/.test(addr)) { toast(arOr('Type the address shown on the other TV, like 192.168.1.20', 'اكتب العنوان الظاهر على التلفزيون الآخر مثل 192.168.1.20'), 4000); return; }
      save('moveFrom', addr);
      setTimeout(function () {
        nameDialog(arOr('The code on the other TV', 'الرمز على التلفزيون الآخر'), '', arOr('Get Profiles', 'جلب الملفات'), function (code) {
          code = String(code || '').replace(/\D/g, '');
          toast(arOr('Connecting to the other TV…', 'جاري الاتصال بالتلفزيون الآخر…'), 3000);
          fetchJson('http://' + addr + ':17862/api/export?c=' + code, 25000).then(function (d) {
            if (!d || !d.profiles) throw err('none');
            var names = arr(d.profiles).map(function (p) { return p.name; }).join(', ');
            confirmBox(arOr('Copy ' + d.profiles.length + ' profiles to this TV?', 'نسخ ' + d.profiles.length + ' ملفات إلى هذا التلفزيون؟'),
              names + '. ' + arOr('Profiles with the same name are combined: lists and history from both TVs are kept.', 'الملفات بنفس الاسم تُدمج: تبقى القوائم والسجل من التلفزيونين.'),
              arOr('Copy', 'نسخ'), function () {
                var r = profImport(d);
                toast(arOr('Done: ' + r.added + ' added, ' + r.merged + ' combined', 'تم: أضيف ' + r.added + '، ودُمج ' + r.merged), 5000);
                setTimeout(function () { ACT.switchProfile(); }, 1200);
              });
          }).catch(function (e) {
            var s = e && e.status;
            toast(s === 403 ? arOr('That code isn\'t right. Check the code on the other TV.', 'الرمز غير صحيح. تحقق من الرمز على التلفزيون الآخر.')
              : s === 429 ? arOr('Too many wrong codes. Wait 10 minutes.', 'محاولات خاطئة كثيرة. انتظر 10 دقائق.')
              : s === 404 ? arOr('On the other TV, press Copy Profiles to Another TV first.', 'في التلفزيون الآخر اضغط نسخ الملفات إلى تلفزيون آخر أولاً.')
              : arOr('Couldn\'t reach the other TV. Both TVs must be on the same Wi-Fi with ' + APP + ' open.', 'تعذّر الوصول. يجب أن يكون التلفزيونان على نفس الشبكة و' + APP + ' مفتوح.'), 6000);
          });
        });
      }, 350);
    });
  };
  /* ---------- "Your Year on Vizta": a cheeky look back at the year, per profile ----------
     Counted while something plays (every 30 s, picture on screen, not paused): stats.<acct>.<year> =
     { min, n plays, since, t: { key: [kind, name, min, poster, episodes] }, h: minutes by hour, w: by weekday, d: by day "MM-DD" }. */
  var STAT = { last: null };
  function statKey(it) {
    var r = it.ref || {}, x = r.item || {};
    if (it.kind === 'live') return ['live', it.title || '', 'l:' + normT(it.title || '')];
    if (r.type === 'episode') return ['tv', x._series || (x._sr && x._sr.name) || it.kicker || it.title, 's:' + normT(x._series || (x._sr && x._sr.name) || it.title)];
    return ['movie', cleanTitle(x.name || it.title || '').title, 'm:' + normT(x.name || it.title || '')];
  }
  function statTick() {
    var it = P.cur;
    if (!it || player.hidden || video.paused || document.hidden || S.demo || !S.profile || S.profile.guest) return;
    var y = new Date().getFullYear(), k = 'stats.' + acct(), all = load(k, {}), s = all[y] || (all[y] = { min: 0, n: 0, since: Date.now(), t: {}, h: [], w: [], d: {} });
    var sk = statKey(it), now = new Date(), day = pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
    var t = s.t[sk[2]] || (s.t[sk[2]] = [sk[0], sk[1], 0, '', 0]);
    if (STAT.last !== it) { STAT.last = it; s.n++; if (sk[0] === 'tv') t[4]++; }
    t[2] = Math.round((t[2] + 0.5) * 10) / 10; if (it.poster && !t[3]) t[3] = String(it.poster).slice(0, 300);
    s.min = Math.round((s.min + 0.5) * 10) / 10;
    s.h[now.getHours()] = (s.h[now.getHours()] || 0) + 0.5;
    s.w[now.getDay()] = (s.w[now.getDay()] || 0) + 0.5;
    s.d[day] = (s.d[day] || 0) + 0.5;
    // Only this year and last year are kept.
    Object.keys(all).forEach(function (yy) { if (+yy < y - 1) delete all[yy]; });
    save(k, all);
  }
  setInterval(statTick, 30000);
  var YR = { open: false, i: 0, slides: [] };
  function yrPlural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  // Each joke has a few versions ([English, Arabic for a man, Arabic for a woman]); every profile and year gets its own pick.
  function yrPick(key, opts, y) {
    var seed = String((S.profile && S.profile.id) || '') + '|' + y + '|' + key, h = 0;
    for (var i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    var o = opts[h % opts.length];
    return arG(o[0], o[1], o[2] != null ? o[2] : o[1]);
  }
  function yrSlides(s, y) {
    var name = S.profile ? S.profile.name : '', hrs = Math.round(s.min / 60);
    var P = function (key, opts) { return yrPick(key, opts, y); };
    var list = Object.keys(s.t).map(function (k) { return s.t[k]; });
    var shows = list.filter(function (t) { return t[0] === 'tv'; }).sort(function (a, b) { return b[2] - a[2]; });
    var movies = list.filter(function (t) { return t[0] === 'movie'; }).sort(function (a, b) { return b[2] - a[2]; });
    var chans = list.filter(function (t) { return t[0] === 'live'; }).sort(function (a, b) { return b[2] - a[2]; });
    var SPORT = /ssc|bein|thmanyah|ثمانية|sport|رياض/i;
    var out = [];
    var since = new Date(s.since || Date.now()), sinceTxt = since.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' });
    // Each slide: k = small label, big = headline, line, sub, plus one visual (fig, poster, chart, list, cal, share or mark).
    out.push({ k: arOr('Your year on ' + APP, 'سنتك في ' + APP_AR), fig: String(y), unit: esc(name),
      big: arOr(s.n + ' plays this year', s.n + ' ضغطة تشغيل هالسنة'),
      line: P('intro', [['We kept the receipts.', 'واحنا محتفظين بالفواتير.'],
        ['Grab a coffee. This one is about you.', 'جيب لك قهوة، الكلام عنك.', 'جيبي لك قهوة، الكلام عنك.'],
        ['Some of these choices will be discussed.', 'بعض اختياراتك راح نناقشها.']]),
      sub: since.getFullYear() === y && since.getMonth() > 0 ? arOr('Counted from ' + sinceTxt + ', the day ' + APP + ' started paying attention', 'محسوبة من ' + sinceTxt + '، من يوم صار ' + APP_AR + ' ينتبه') : '' });
    var films = Math.round(hrs / 2), days = Math.round(hrs / 24);
    var hrLine = hrs >= 24 * 7 ? P('hrs', [['A full week, if the week never slept.', 'أسبوع كامل، لو الأسبوع ما ينام.'],
        ['Some people learn a language in that time. You learned every plot twist.', 'فيه ناس يتعلمون لغة بهالوقت. وأنت تعلمت كل الحبكات.', 'فيه ناس يتعلمون لغة بهالوقت. وأنتِ تعلمتي كل الحبكات.']])
      : hrs >= 48 ? P('hrs', [[days + ' days straight, give or take a snack break.', days + ' أيام متواصلة، مع استراحة سناكات.'],
        ['The remote knows your hand better than anyone.', 'الريموت يعرف يدك أكثر من أي أحد.']])
        : hrs >= 10 ? P('hrs', [['Enough for ' + films + ' films. Respectable.', 'يكفي لـ ' + films + ' فيلم. رقم محترم.'],
          ['A steady pace. No marathons, no regrets.', 'إيقاع ثابت. لا ماراثونات ولا ندم.']])
          : P('hrs', [['Barely a weekend. Are you okay?', 'ولا حتى عطلة نهاية أسبوع. أنت بخير؟', 'ولا حتى عطلة نهاية أسبوع. أنتِ بخير؟'],
            ['Proof that there is a life outside the sofa.', 'دليل إن فيه حياة برا الكنبة.']]);
    out.push({ k: arOr('Time spent watching', 'وقت المشاهدة'), fig: String(hrs >= 1 ? hrs : Math.round(s.min)), unit: hrs >= 1 ? arOr(hrs === 1 ? 'hour' : 'hours', 'ساعة') : arOr('minutes', 'دقيقة'), big: hrLine });
    if (shows[0]) {
      var top = shows[0], eps = top[4], th = Math.round(top[2] / 60 * 10) / 10;
      out.push({ k: arOr('Your number one show', 'مسلسلك الأول'), big: esc(top[1]), theme: top[1], kind: 'tv', poster: top[3], fig: top[3] ? '' : String(Math.round(th)), unit: arOr('hours', 'ساعة'),
        line: eps >= 20 ? P('show', [[eps + ' episodes. At some point it stopped being a show and became family.', eps + ' حلقة. بعد فترة صار من أهل البيت.'],
            [eps + ' episodes. The cast owes you a thank-you card.', eps + ' حلقة. الممثلين لازم يرسلون لك بطاقة شكر.']])
          : eps >= 6 ? P('show', [[eps + ' episodes in. You\'re invested now.', eps + ' حلقات وأنت داخل فيه. خلاص تعلقت.', eps + ' حلقات وأنتِ داخلة فيه. خلاص تعلقتي.'],
            [eps + ' episodes. Loyal, not obsessed. Yet.', eps + ' حلقات. وفي، بس مو مدمن. للحين.', eps + ' حلقات. وفية، بس مو مدمنة. للحين.']])
            : P('show', [['It took the top spot without even trying.', 'أخذ المركز الأول بدون ما يتعب.'], ['Short run, big impact.', 'مدة قصيرة، أثر كبير.']]),
        sub: arOr(th + ' hours in its company', th + ' ساعة برفقته') });
    }
    if (shows.length + movies.length > 1) {
      var top5 = shows.concat(movies).sort(function (a, b) { return b[2] - a[2]; }).slice(0, 5);
      out.push({ k: arOr('Your top ' + top5.length, 'الأكثر مشاهدة'), big: P('top', [['Your usual suspects', 'المتهمين المعتادين'], ['The shortlist', 'القائمة القصيرة'], ['Your inner circle', 'شلّتك المقربة']]),
        list: top5.map(function (t) { return [t[1], Math.max(1, Math.round(t[2] / 60)), t[2] / top5[0][2], t[0] === 'movie' ? 'movie' : 'tv']; }) });
    }
    if (movies[0]) out.push({ k: arOr('Favourite film', 'فيلمك المفضل'), big: esc(movies[0][1]), theme: movies[0][1], kind: 'movie', poster: movies[0][3], fig: movies[0][3] ? '' : String(Math.max(1, Math.round(movies[0][2] / 60))), unit: arOr('hours', 'ساعة'),
      line: movies[0][2] > 200 ? P('film', [['That\'s more than one viewing. We counted.', 'هذا أكثر من مشاهدة وحدة. حسبناها.'], ['Rewatch confirmed. No shame in that.', 'إعادة مشاهدة مؤكدة. وما فيها عيب.']])
        : P('film', [['Solid pick. Would recommend.', 'اختيار ثقيل. ننصح فيه.'], ['It earned its spot.', 'يستاهل مكانه.']]) });
    // When: the busiest hour of the day, shown on a 24-hour chart
    var hBest = 0; for (var h = 0; h < 24; h++) if ((s.h[h] || 0) > (s.h[hBest] || 0)) hBest = h;
    out.push({ k: arOr('Prime time', 'وقت الذروة'), big: clock12(new Date(2000, 0, 1, hBest, 0)).replace(':00', ''), chart: s.h, best: hBest,
      line: hBest < 4 ? P('when', [['Mostly after midnight. The night shift suits you.', 'أغلبها بعد نص الليل. الدوام الليلي لايق لك.'],
          ['After midnight, it\'s just you and the screen.', 'بعد نص الليل، بس أنت والشاشة.', 'بعد نص الليل، بس أنتِ والشاشة.']])
        : hBest < 11 ? P('when', [['Morning viewing. Bold strategy.', 'مشاهدة الصبح. خطة جريئة.'], ['TV with breakfast. A rare breed.', 'تلفزيون مع الفطور. فصيلة نادرة.']])
          : hBest < 17 ? P('when', [['Afternoons were for watching. Naps were optional.', 'العصر للمشاهدة، والقيلولة اختيارية.'], ['Peak afternoon energy.', 'طاقة العصاري في أوجها.']])
            : hBest < 21 ? P('when', [['Dinner, then the screen. A classic.', 'العشا وبعدين الشاشة. كلاسيكية.'], ['Prime time, exactly as the schedule intended.', 'وقت الذروة، مثل ما هو مكتوب بالجدول.']])
              : P('when', [['Late night. "Just one more" was said a lot.', 'آخر الليل. "بس حلقة وحدة" انقالت كثير.'], ['Late night is your favourite channel.', 'آخر الليل قناتك المفضلة.']]) });
    // The biggest day, marked on the whole year
    var dBest = '', dMin = 0; Object.keys(s.d).forEach(function (d) { if (s.d[d] > dMin) { dMin = s.d[d]; dBest = d; } });
    if (dBest && dMin >= 90) {
      var dd = new Date(y, +dBest.slice(0, 2) - 1, +dBest.slice(3)), dTxt = dd.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
      var dh = Math.round(dMin / 60), dh1 = Math.round(dMin / 60 * 10) / 10;
      out.push({ k: arOr('Your biggest day', 'أكبر يوم'), big: esc(dTxt), cal: s.d, best: dBest, year: y,
        line: dMin >= 360 ? P('day', [[dh + ' hours. The sofa filed a complaint.', dh + ' ساعات. الكنبة قدّمت شكوى.'], [dh + ' hours in one day. Legendary behaviour.', dh + ' ساعات في يوم واحد. تصرف أسطوري.']])
          : P('day', [[dh1 + ' hours. A proper day off.', dh1 + ' ساعات. إجازة على أصولها.'], [dh1 + ' hours. You earned it.', dh1 + ' ساعات. تستاهل.', dh1 + ' ساعات. تستاهلين.']]) });
    }
    if (chans[0] && chans[0][2] >= 30) out.push({ k: arOr('Most-watched channel', 'القناة الأكثر مشاهدة'), big: esc(chans[0][1]), fig: String(Math.max(1, Math.round(chans[0][2] / 60))), unit: arOr('hours', 'ساعة'),
      line: SPORT.test(chans[0][1]) ? P('chan', [['Basically the stadium, with better seats.', 'يعني الملعب، بس بكراسي أريح.'], ['Whistle to whistle, you were there.', 'من الصافرة للصافرة، كنت حاضر.', 'من الصافرة للصافرة، كنتِ حاضرة.']])
        : P('chan', [['The default setting of your living room.', 'الإعداد الافتراضي لصالتك.'], ['It practically pays rent.', 'تقريباً يدفع إيجار.']]) });
    // A title for the year, with the split that earned it
    var sportMin = chans.filter(function (c) { return SPORT.test(c[1]); }).reduce(function (a, c) { return a + c[2]; }, 0);
    var liveMin = chans.reduce(function (a, c) { return a + c[2]; }, 0) - sportMin;
    var tvMin = shows.reduce(function (a, c) { return a + c[2]; }, 0), mvMin = movies.reduce(function (a, c) { return a + c[2]; }, 0);
    var night = [0, 1, 2, 3].reduce(function (a, h) { return a + (s.h[h] || 0); }, 0);
    var who = sportMin > s.min * 0.35 ? [arG('The Living Room Manager', 'مدرب الصالة', 'مدربة الصالة'), P('who', [['Tactics were shouted. None were heard.', 'تعليمات تكتيكية بالصراخ، وما أحد سمعها.'], ['You saw that foul before the referee did.', 'شفت الخطأ قبل الحكم.', 'شفتي الخطأ قبل الحكم.']])]
      : night > s.min * 0.3 ? [arG('The Night Shift', 'سهران الليل', 'سهرانة الليل'), P('who', [['Quiet house, loud screen.', 'البيت هادي، والشاشة شغالة.'], ['Your best episodes happen at 2 AM.', 'أحلى حلقاتك تصير الساعة 2 الفجر.']])]
        : shows[0] && shows[0][4] >= 15 ? [arG('The Marathoner', 'عدّاء الماراثون', 'عدّاءة الماراثون'), P('who', [['Autoplay never had to ask twice.', 'التشغيل التلقائي ما احتاج يسأل مرتين.'], ['Seasons, not episodes.', 'مواسم، مو حلقات.']])]
          : mvMin > tvMin ? [arG('The Cinephile', 'السينمائي', 'السينمائية'), P('who', [['Opening credits to closing credits.', 'من أول اسم بالشارة لآخر اسم.'], ['Popcorn was involved. Probably.', 'كان فيه فشار. غالباً.']])]
            : list.length >= 15 ? [arG('The Channel Hopper', 'المتنقّل', 'المتنقّلة'), P('who', [['A little of everything, and that was the plan.', 'من كل شي شوي، وهذي كانت الخطة.'], ['Never the same thing twice.', 'ولا مرة نفس الشي.']])]
              : [arG('The Curator', 'المنتقي', 'المنتقية'), P('who', [['Few picks, all of them good.', 'اختيارات قليلة، وكلها زينة.'], ['You don\'t watch everything. You watch the right things.', 'ما تشوف كل شي. تشوف الصح.', 'ما تشوفين كل شي. تشوفين الصح.']])];
    var share = [[arOr('Series', 'مسلسلات'), tvMin], [arOr('Films', 'أفلام'), mvMin], [arOr('Sport', 'رياضة'), sportMin], [arOr('Live TV', 'قنوات'), liveMin]]
      .filter(function (r) { return r[1] > 0; }).sort(function (a, b) { return b[1] - a[1]; });
    out.push({ k: arOr('Your viewing personality', 'شخصيتك في المشاهدة'), big: who[0], line: who[1], share: share.length > 1 ? share : null, mark: share.length < 2 });
    out.push({ k: arOr(y + ', done', 'خلصت ' + y), big: P('end', [['See you next December', 'نشوفك ديسمبر الجاي'], ['Same sofa next year?', 'نفس الكنبة السنة الجاية؟']]),
      line: P('bye', [['Thanks for watching, ' + name + '.', 'شكراً على المشاهدة يا ' + name + '.'], ['Keep the remote warm, ' + name + '.', 'خل الريموت دافي يا ' + name + '.', 'خلي الريموت دافي يا ' + name + '.']]), end: true, mark: true });
    return out;
  }
  function yrOpen(y) {
    var all = load('stats.' + acct(), {}), s = all[y];
    if (!s || s.min < 30) { toast(arG('Not enough watching yet. Come back after a few more shows.', 'المشاهدة للحين قليلة. تعال بعد كم مسلسل.', 'المشاهدة للحين قليلة. تعالي بعد كم مسلسل.'), 4500); return; }
    YR.slides = yrSlides(s, y); YR.i = 0; YR.open = true; YR.th = {}; YR.shown = -1;
    var el = $('#yr'); if (!el) { el = document.createElement('div'); el.id = 'yr'; document.body.appendChild(el); }
    el.hidden = false; yrDraw(); yrThemesFind();
  }
  // The one visual of a slide.
  function yrVisual(s) {
    if (s.poster) return '<div class="yr-art"><img src="' + esc(tmdbSized(s.poster, 'w500')) + '" alt=""></div>';
    if (s.fig) return '<div class="yr-fig"><b>' + esc(s.fig) + '</b>' + (s.unit ? '<span>' + s.unit + '</span>' : '') + '</div>';
    if (s.list) return '<ol class="yr-list">' + s.list.map(function (r, j) {
      return '<li' + (j ? '' : ' class="lead"') + '><i>' + (j + 1) + '</i><span><bdi>' + esc(r[0]) + '</bdi><u style="width:' + Math.max(4, Math.round(r[2] * 100)) + '%"></u></span><em>' + r[1] + arOr(' h', ' س') + '</em></li>';
    }).join('') + '</ol>';
    if (s.chart) {
      var mx = Math.max.apply(null, s.chart.map(function (v) { return v || 0; }).concat([1])), bars = '';
      for (var h = 0; h < 24; h++) bars += '<i' + (h === s.best ? ' class="on"' : '') + ' style="height:' + Math.max(2, Math.round((s.chart[h] || 0) / mx * 100)) + '%"></i>';
      var lab = [0, 6, 12, 18].map(function (h) { return '<span>' + esc(clock12(new Date(2000, 0, 1, h, 0)).replace(':00', '')) + '</span>'; }).join('');
      return '<div class="yr-chart"><div class="yr-bars">' + bars + '</div><div class="yr-axis">' + lab + '</div></div>';
    }
    if (s.cal) {
      var d0 = new Date(s.year, 0, 1), cells = '', vals = Object.keys(s.cal).map(function (k) { return s.cal[k]; }), top = Math.max.apply(null, vals.concat([1]));
      for (var d = new Date(d0); d.getFullYear() === s.year; d.setDate(d.getDate() + 1)) {
        var key = pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()), v = s.cal[key] || 0;
        var lv = key === s.best ? ' class="on"' : v ? ' class="l' + Math.min(3, 1 + Math.floor(v / top * 3)) + '"' : '';
        cells += '<i' + lv + (+d === +d0 ? ' style="grid-row-start:' + (d0.getDay() + 1) + '"' : '') + '></i>';
      }
      var mon = function (m) { return '<span>' + esc(new Date(s.year, m, 1).toLocaleDateString(LOCALE, { month: 'short' })) + '</span>'; };
      return '<div class="yr-cal"><div class="yr-days">' + cells + '</div><div class="yr-axis">' + mon(0) + mon(3) + mon(6) + mon(9) + '</div></div>';
    }
    if (s.share) {
      var tot = s.share.reduce(function (a, r) { return a + r[1]; }, 0);
      return '<div class="yr-share"><div class="yr-stack">' + s.share.map(function (r, j) { return '<i class="c' + j + '" style="flex-grow:' + Math.round(r[1]) + '"></i>'; }).join('') + '</div>' +
        '<ul>' + s.share.map(function (r, j) { return '<li class="c' + j + '"><i></i><span>' + esc(r[0]) + '</span><em>' + Math.round(r[1] / tot * 100) + '%</em></li>'; }).join('') + '</ul></div>';
    }
    if (s.mark) return '<div class="yr-mark"><img src="logo-mark.png" alt=""></div>';
    return '';
  }
  function yrDraw() {
    var s = YR.slides[YR.i], el = $('#yr'); if (!s || !el) return;
    var vis = yrVisual(s);
    el.innerHTML = '<div class="yr-prog">' + YR.slides.map(function (_, j) { return '<i' + (j < YR.i ? ' class="done"' : j === YR.i ? ' class="on"' : '') + '></i>'; }).join('') + '</div>' +
      '<div class="yr-slide' + (s.list ? ' wide' : s.cal ? ' cal' : '') + '"><div class="yr-text"><div class="yr-k">' + esc(s.k) + '</div>' + (s.big ? '<div class="yr-big"><bdi>' + s.big + '</bdi></div>' : '') +
      (s.line ? '<p class="yr-line">' + esc(s.line) + '</p>' : '') + (s.sub ? '<p class="yr-sub">' + esc(s.sub) + '</p>' : '') + '</div>' +
      (vis ? '<div class="yr-vis">' + vis + '</div>' : '') + '</div>' +
      '<div class="yr-nav"><span class="yr-left">' + yrSoundBtn() + '<span class="yr-count">' + arOr((YR.i + 1) + ' / ' + YR.slides.length, (YR.i + 1) + ' من ' + YR.slides.length) + '</span></span><span class="yr-btns"><button class="f btn" data-act="yrPrev"' + (YR.i ? '' : ' disabled') + '>' + ICON.left + arOr('Back', 'رجوع') + '</button>' +
      '<button class="f btn white" data-act="' + (s.end ? 'yrClose' : 'yrNext') + '">' + (s.end ? arOr('Close', 'إغلاق') : arOr('Next', 'التالي') + ICON.right) + '</button></span></div>';
    var b = $('.yr-nav .btn.white', el); if (b) b.focus();
    var changed = YR.shown >= 0 && YR.shown !== YR.i; YR.shown = YR.i; yraSlide(s, changed);
  }
  function yrClose() { yraStop(); YR.open = false; var el = $('#yr'); if (el) { el.hidden = true; el.innerHTML = ''; } }
  function yrQA(sel) { return [].slice.call(document.querySelectorAll(sel)); }
  /* ---------- Sound for "Your Year": the Vizta slides play our own Light Steps sound (yr-bed.aac loops quietly,
     yr-hit.aac on each slide change, yr-end.aac = the brand sting on the last slide). A show's or film's slide plays
     its own theme from YouTube (found once, then remembered in iptv.yrTheme); the top-list slide plays a few seconds
     of each title's theme in turn. Nothing found, no key, no internet: our own sound plays instead.
     Each profile can turn the sound off with the button on the recap (profile setting yrSound). */
  var YRA = { ctx: null, bufs: {}, bed: null, bedG: null, frame: null, ready: false, cur: '', seq: [] };
  var YRA_VOL = { bed: 1.9, hit: 2.4, end: .7 }, YRA_THEME_VOL = 55, YRA_LOOP = 28.8;
  function yrSoundOn() { var p = S.profile; return !(p && p.yrSound === false); }
  function yraInit() {
    if (YRA.ctx || !yrSoundOn()) return;
    var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try { YRA.ctx = new AC(); } catch (e) { YRA.ctx = null; return; }
    var ctx = YRA.ctx; YRA.bedG = ctx.createGain(); YRA.bedG.gain.value = 0; YRA.bedG.connect(ctx.destination);
    ['bed', 'hit', 'end'].forEach(function (n) {
      var x = new XMLHttpRequest();
      try { x.open('GET', 'yr-' + n + '.aac', true); x.responseType = 'arraybuffer'; } catch (e) { return; }
      x.onload = function () {
        if (!x.response || !x.response.byteLength || YRA.ctx !== ctx) return;
        try { ctx.decodeAudioData(x.response, function (b) { YRA.bufs[n] = b; if (n === 'bed') yraBedStart(); }, function () {}); } catch (e) {}
      };
      x.send();
    });
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(function () {});
  }
  function yraBedStart() {
    var ctx = YRA.ctx, b = YRA.bufs.bed; if (!ctx || !b || YRA.bed) return;
    var s = ctx.createBufferSource(); s.buffer = b; s.loop = true;
    // The AAC file starts with a little encoder padding; loop over the music only so the seam can't be heard.
    var pad = b.duration - YRA_LOOP > .015 ? 1024 / b.sampleRate : 0;
    s.loopStart = pad; s.loopEnd = Math.min(b.duration, pad + YRA_LOOP);
    s.connect(YRA.bedG); s.start(0, pad); YRA.bed = s;
    if (YRA.cur === 'own') yraBedTo(1, 1.2);
  }
  function yraBedTo(v, secs) {
    var g = YRA.bedG, ctx = YRA.ctx; if (!g || !ctx) return;
    var t = ctx.currentTime; try { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(v * YRA_VOL.bed, t + secs); } catch (e) { g.gain.value = v * YRA_VOL.bed; }
  }
  function yraOne(n) {
    var ctx = YRA.ctx, b = YRA.bufs[n]; if (!ctx || !b) return;
    var s = ctx.createBufferSource(), g = ctx.createGain(); g.gain.value = YRA_VOL[n]; s.buffer = b; s.connect(g); g.connect(ctx.destination); s.start(0);
  }
  // The hidden theme player: the same yt.html as trailers (on the TV served by the app's service).
  function yraTell(m) { var f = YRA.frame; try { if (f && f.contentWindow) f.contentWindow.postMessage(m, '*'); } catch (e) {} }
  function yraTheme(t) {
    if (!t) { yraThemeOff(); return; }
    if (YRA.frame && YRA.frameReady) { yraTell({ vt: 'load', v: t.id, s: t.s || 0 }); yraTell({ vt: 'fade', to: YRA_THEME_VOL, ms: 1200, from: 0 }); return; }
    yraThemeOff(true);
    var f = document.createElement('iframe'); f.id = 'yrTheme'; f.tabIndex = -1; f.setAttribute('allow', 'autoplay; encrypted-media');
    f.src = (IS_TV && HAS_LINK ? 'http://127.0.0.1:17862/' : '') + 'yt.html#v=' + enc(t.id) + '&start=' + (t.s || 0) + '&vol=0' + (window.__trlMute ? '&mute=1' : '');
    YRA.frame = f; YRA.frameReady = false; document.body.appendChild(f);
  }
  function yraThemeOff(now) {
    var f = YRA.frame; if (!f) return;
    if (now) { yraTell({ vt: 'stop' }); if (f.parentNode) f.parentNode.removeChild(f); YRA.frame = null; YRA.frameReady = false; return; }
    yraTell({ vt: 'fade', to: 0, ms: 700 }); setTimeout(function () { if (YRA.frame === f && YRA.cur !== 'theme') yraTell({ vt: 'pause' }); }, 800);
  }
  window.addEventListener('message', function (ev) {
    var f = YRA.frame, d = ev.data;
    if (!f || ev.source !== f.contentWindow || !d || typeof d !== 'object' || !d.yt) return;
    if (d.yt === 'ready') { YRA.frameReady = true; if (YRA.cur === 'theme') yraTell({ vt: 'fade', to: YRA_THEME_VOL, ms: 1500, from: 0 }); else yraTell({ vt: 'pause' }); }
    if (d.yt === 'err' && YRA.cur === 'theme') { yraThemeOff(true); YRA.cur = 'own'; yraBedTo(1, 1); }
  });
  function yraClearSeq() { YRA.seq.forEach(clearTimeout); YRA.seq = []; yrQA('#yr .yr-list li.playing').forEach(function (li) { li.classList.remove('playing'); }); }
  // What a slide should sound like, called on every slide change (and again when a theme is found).
  function yraSlide(s, changed) {
    if (!YR.open || !yrSoundOn()) return;
    yraInit(); if (!YRA.ctx) return;
    yraClearSeq();
    var th = s.theme ? YR.th[s.theme] : null;
    var rows = s.list ? s.list.map(function (r, j) { return [j, YR.th[r[0]]]; }).filter(function (r) { return r[1]; }) : [];
    if (s.end) { YRA.cur = 'end'; yraThemeOff(); yraBedTo(0, .8); yraOne('end'); return; }
    if (th) { YRA.cur = 'theme'; yraBedTo(0, 1); yraTheme(th); return; }
    if (rows.length) {
      YRA.cur = 'theme'; yraBedTo(0, 1);
      rows.forEach(function (r, k) {
        YRA.seq.push(setTimeout(function () {
          if (!YR.open || YRA.cur !== 'theme') return;
          yrQA('#yr .yr-list li').forEach(function (li, j) { li.classList.toggle('playing', j === r[0]); });
          var t = r[1]; yraTheme({ id: t.id, s: t.d > 60 ? Math.min(40, Math.round(t.d * .25)) : 0 });
        }, k * 3600));
      });
      YRA.seq.push(setTimeout(function () { if (YR.open && YRA.cur === 'theme') { yraClearSeq(); YRA.cur = 'own'; yraThemeOff(); yraBedTo(1, 1.5); } }, rows.length * 3600 + 400));
      return;
    }
    var was = YRA.cur; YRA.cur = 'own'; if (was === 'theme') yraThemeOff();
    yraBedTo(1, was === 'own' ? .3 : 1.2);
    if (changed) yraOne('hit');
  }
  function yraStop() {
    yraClearSeq(); yraThemeOff(true); YRA.cur = '';
    try { if (YRA.bed) YRA.bed.stop(); } catch (e) {}
    try { if (YRA.ctx && YRA.ctx.close) YRA.ctx.close(); } catch (e) {}
    YRA.ctx = null; YRA.bed = null; YRA.bedG = null; YRA.bufs = {};
  }
  ACT.yrSound = function () {
    saveProfile({ yrSound: !yrSoundOn() });
    if (!yrSoundOn()) yraStop(); else { yrThemesFind(); yraSlide(YR.slides[YR.i], false); }
    var b = $('#yr [data-act="yrSound"]'); if (b) { b.outerHTML = yrSoundBtn(); var nb = $('#yr [data-act="yrSound"]'); if (nb) nb.focus(); }
  };
  function yrSoundBtn() {
    var on = yrSoundOn();
    var ic = '<svg class="ic" viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/>' +
      (on ? '<path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>' : '<path d="M16 9.5l5 5M21 9.5l-5 5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>') + '</svg>';
    return '<button class="f btn yr-snd" data-act="yrSound">' + ic + (on ? arOr('Sound on', 'الصوت شغّال') : arOr('Sound off', 'الصوت مطفي')) + '</button>';
  }
  /* Finding a title's theme on YouTube: one search (100 units) and one cheap check (1 unit) per title, then remembered
     for good (a miss is retried after 30 days). Only short, embeddable videos whose title matches and says
     theme / intro / شارة / soundtrack; reactions, covers, episodes and trailers are skipped. */
  var YR_THEME_RX = /شارة|شاره|تتر|مقدمة|مقدمه|البداية|بداية|theme|intro|opening|main title|soundtrack|ost\b|o\.s\.t|موسيقى/i;
  var YR_THEME_BAD = /reaction|ردة فعل|cover|piano|remix|tutorial|\b8d\b|slowed|sped|حلقة|episode|trailer|اعلان|إعلان|teaser|parody|behind|making|interview|مقابلة|shorts?\b|كاريوكي|karaoke|شيلات|شيلة|اكسبلور|explore|edit|ترند|تيك توك|tiktok|#/i;
  YR.th = {};
  function yrThemeFind(title, kind) {
    var key = (kind === 'movie' ? 'm:' : 't:') + normT(title), all = load('yrTheme', {}), c = all[key];
    if (c && (c.id || Date.now() - c.at < 30 * 864e5)) return Promise.resolve(c.id ? c : null);
    if (!ytKey() || ytSearchesLeft() < 4) return Promise.resolve(null);
    // The provider's name is often English while the show's videos are named in Arabic (or the other way round):
    // TMDB gives the original name, and both are searched and matched.
    var names = [title];
    var tmdb = TM.key() ? TM.get('search/' + (kind === 'movie' ? 'movie' : 'tv'), '&query=' + enc(cleanTitle(title).title), 'en-US').then(function (d) {
      var r = arr(d && d.results)[0]; if (r) [r.original_name || r.original_title, r.name || r.title].forEach(function (n) { if (n && names.indexOf(n) < 0) names.push(n); });
    }).catch(function () {}) : Promise.resolve();
    return tmdb.then(function () {
    var ar = names.filter(function (n) { return /[\u0621-\u064A]/.test(n); })[0], base = ar || title;
    var q = kind === 'movie' ? base + (ar ? ' موسيقى' : ' main theme soundtrack') : base + (ar ? ' شارة البداية' : ' theme song intro');
    var miss = function () { var a = load('yrTheme', {}); a[key] = { id: '', at: Date.now() }; save('yrTheme', a); return null; };
    return ytCall('search', 'part=snippet&type=video&videoEmbeddable=true&maxResults=15&q=' + enc(q), 'other', YT_SEARCH_COST).then(function (d) {
      var wordSets = names.map(function (n) { return normT(n).split(' ').filter(function (w) { return w.length > 1; }); }).filter(function (w) { return w.length; });
      var list = arr(d && d.items).filter(function (it) { return it.id && it.id.videoId && it.snippet; }).map(function (it) {
        var t = String(it.snippet.title || '').replace(/&#39;|&quot;|&amp;/g, ' '), nt = normT(t);
        var m = Math.max.apply(null, wordSets.map(function (ws) { return ws.filter(function (w) { return nt.indexOf(w) >= 0; }).length / ws.length; }).concat([0]));
        return { id: it.id.videoId, t: t, sc: m * 6 + (YR_THEME_RX.test(t) ? 4 : 0) - (YR_THEME_BAD.test(t) ? 20 : 0) };
      }).filter(function (x) { return x.sc >= 6; });
      if (!list.length) return miss();
      return ytCall('videos', 'part=contentDetails,status,snippet&id=' + enc(list.map(function (x) { return x.id; }).join(',')), 'other', YT_CHECK_COST).then(function (v) {
        var by = {}; arr(v && v.items).forEach(function (it) { by[it.id] = it; });
        list = list.filter(function (x) {
          var it = by[x.id]; if (!it) return false;
          var st = it.status || {}, cd = it.contentDetails || {}; x.d = isoSecs(cd.duration);
          if (st.embeddable === false || st.privacyStatus === 'private' || (cd.contentRating && cd.contentRating.ytRating === 'ytAgeRestricted')) return false;
          if (/#shorts?\b/i.test((it.snippet && it.snippet.description) || '')) return false;
          return x.d >= 25 && x.d <= 420;
        }).sort(function (a, b) { return b.sc - a.sc; });
        if (!list.length) return miss();
        var r = { id: list[0].id, d: list[0].d, t: list[0].t, at: Date.now() }, a = load('yrTheme', {}); a[key] = r; save('yrTheme', a); return r;
      });
    });
    }).catch(function () { return null; });
  }
  // Looks up every title the recap shows (at most about 5), and refreshes the slide on screen when one arrives.
  function yrThemesFind() {
    if (!yrSoundOn()) return;
    var want = {};
    YR.slides.forEach(function (s) { if (s.theme) want[s.theme] = s.kind; if (s.list) s.list.forEach(function (r) { if (!want[r[0]]) want[r[0]] = r[3]; }); });
    Object.keys(want).forEach(function (t) {
      if (YR.th[t] !== undefined) return; YR.th[t] = null;
      yrThemeFind(t, want[t]).then(function (r) {
        if (!r) return; YR.th[t] = r;
        var s = YR.slides[YR.i]; if (YR.open && s && (s.theme === t || (s.list && YRA.cur !== 'theme'))) yraSlide(s, false);
      });
    });
  }
  ACT.yrNext = function () { if (YR.i < YR.slides.length - 1) { YR.i++; yrDraw(); } };
  ACT.yrPrev = function () { if (YR.i > 0) { YR.i--; yrDraw(); } };
  ACT.yrClose = function () { yrClose(); };
  ACT.yrOpen = function (el) { yrOpen(+(el && el.getAttribute('data-y')) || new Date().getFullYear()); };
  // December and January: Home offers the recap (January shows last year's).
  function yrYear() { var d = new Date(); return d.getMonth() === 11 ? d.getFullYear() : d.getMonth() === 0 ? d.getFullYear() - 1 : 0; }
  function yrBanner(rows) {
    if (isGuest()) return;
    var y = yrYear(); if (!y) return;
    var s = (load('stats.' + acct(), {}) || {})[y]; if (!s || s.min < 30) return;
    rows.insertAdjacentHTML('afterbegin', '<section class="hrow yr-banner"><button class="f yr-card" data-act="yrOpen" data-y="' + y + '"><span class="yr-card-k">' + arOr('Your ' + y + ' on ' + APP, 'سنتك ' + y + ' في ' + APP_AR) + '</span>' +
      '<b>' + arOr(Math.round(s.min / 60) + ' hours, under review', Math.round(s.min / 60) + ' ساعة تحت المراجعة') + '</b><span class="yr-card-go">' + arOr('See it', 'شاهد') + ICON.right + '</span></button></section>');
  }
  ACT.noteClose = function (el) { closeNote(el.getAttribute('data-n')); };
  ACT.noteWatch = function (el) { var id = el.getAttribute('data-n'), x = NOTE[id]; closeNote(id); if (x) findMatchChannel(x); };

  /* Settings */
  // Colour schemes. The ids are stored in saved settings and profiles, so they never change; only the names do.
  var THEMES = [
    // Plain colour schemes in the style of the big streaming apps (no names or logos of theirs).
    // [id, name, description, background, accent, logo colour]. The logo mark and the name's bar follow the accent.
    ['vblue', SHORT + ' Violet', 'The signature violet ' + SHORT + ' look', '#0c0a12', '#7c5cff'],
    ['netflix', 'Crimson Night', 'Bold red on deep black', '#141414', '#e50914', '#e50914'],
    ['shahid', 'Emerald Night', 'Fresh green on midnight blue', '#0c1419', '#1fc979', '#1fc979'],
    ['disney', 'Royal Blue', 'Bright blue on deep navy', '#0d1226', '#2f7bff', '#2f7bff'],
    ['osn', 'Plum Night', 'Magenta and violet on near-black', '#0e0a17', '#c23bff', '#c23bff'],
    ['prime', 'Sky Blue', 'Clear sky blue on dark slate', '#0f171e', '#1fa8e0', '#1fa8e0'],
    ['apple', 'Crystal', 'Frosted glass and white on black', '#000000', '#f5f5f7', '#f5f5f7'],
    ['thmanyah', 'Desert Sand', 'Warm cream on ink black', '#0e0e0e', '#efe3c8', '#efe3c8'],
    ['ember', 'Sunset Orange', 'Warm orange on charcoal', '#140c08', '#ff6a1a', '#ff6a1a']
  ];
  // Looks that were removed (Dec 2026), and the plain look a profile that used one moves to. A function, so it works
  // even before this part of the file has run (profiles can load first).
  function themeMoved(id) {
    var m = { vice: 'osn', cyber: 'prime', aurora: 'shahid', deepsea: 'prime', royal: 'thmanyah', sakura: 'osn', matrix: 'vblue',
      starz: 'osn', synthwave: 'osn', neonrain: 'ember', skyrealm: 'prime', cozyvalley: 'ember', samurai: 'netflix', frostrealm: 'prime',
      dusttrail: 'ember', glowwood: 'prime', deepspace: 'disney', hollow: 'apple',
      ksunny: 'kocean', kbubbles: 'kocean', kdino: 'kjungle', kberry: 'kcandy', kblocks: 'kpink', kunicorn: 'kcandy' };
    return m[id] || id;
  }
  // Bright schemes only kids profiles see.
  var KIDS_THEMES = [
    ['kpink', 'Blue Bubblegum', 'Bubblegum pink on bright blue', '#1d4fb8', '#ff6fb5', '#ff6fb5'],
    ['kocean', 'Ocean Fun', 'Sunny yellow on bright blue', '#0d3b7a', '#ffd23f'],
    ['kcandy', 'Candy Pop', 'Bubblegum pink on grape', '#3b1458', '#ff5fa2'],
    ['kjungle', 'Jungle', 'Orange on leafy green', '#0f3d26', '#ff9f1c'],
    ['kspace', 'Space Trip', 'Neon cyan on deep space', '#150b36', '#2de2e6'],
    ['krainbow', 'Rainbow', 'Every colour on a purple sky', '#2b1a6b', '#ffb703', '#ffb703']
  ];
  // A fixed list (this can be asked before KIDS_THEMES exists, while profiles load). Add new kids looks here too.
  function isKidsTheme(id) { return /^k(pink|ocean|candy|jungle|space|rainbow|sunny|bubbles|dino|berry|blocks|unicorn)$/.test(id || ''); }
  function themeRow(id) { return THEMES.concat(KIDS_THEMES).filter(function (t) { return t[0] === id; })[0] || null; }

  /* ---------- colour helpers (the bird logo follows each scheme's colour) ---------- */
  function hexOk(h) { return /^#[0-9a-f]{6}$/i.test(h || ''); }
  function normHex(h) {
    h = String(h || '').trim().replace(/^#?/, '#');
    if (/^#[0-9a-f]{3}$/i.test(h)) h = '#' + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2) + h.charAt(3) + h.charAt(3);
    return hexOk(h) ? h.toLowerCase() : '';
  }
  function hexRgb(h) { h = normHex(h) || '#000000'; return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)]; }
  function rgbHex(r, g, b) { return '#' + [r, g, b].map(function (v) { v = Math.max(0, Math.min(255, Math.round(v))); return (v < 16 ? '0' : '') + v.toString(16); }).join(''); }
  function hexHsl(h) {
    var c = hexRgb(h), r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, s = 0, hh = 0, d = mx - mn;
    if (d) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      hh *= 60;
    }
    return { h: hh, s: s, l: l };
  }
  function hslHex(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    var f = function (p, q, t) { if (t < 0) t += 1; if (t > 1) t -= 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    if (!s) return rgbHex(l * 255, l * 255, l * 255);
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    return rgbHex(f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255);
  }
  function shade(h, amt) { var c = hexHsl(h); return hslHex(c.h, c.s, Math.max(0, Math.min(1, c.l + amt))); }
  function mixHex(a, b, t) { var x = hexRgb(a), y = hexRgb(b); return rgbHex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t); }
  function rgbaHex(h, a) { var c = hexRgb(h); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function luma(h) { var c = hexRgb(h); return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255; }
  // The bird picture is red, so other colours are made by turning its hue (works for any colour, greys included).
  function birdFilter(hex) {
    var c = hexHsl(hex);
    if (!hexOk(normHex(hex))) return 'none';
    if (c.s < 0.15) return 'grayscale(1) brightness(' + (0.3 + c.l * 1.6).toFixed(2) + ')';
    var dh = ((c.h - 356) % 360 + 360) % 360;
    return 'hue-rotate(' + Math.round(dh) + 'deg) saturate(' + (0.7 + c.s * 0.7).toFixed(2) + ') brightness(' + (0.55 + c.l * 1.5).toFixed(2) + ')';
  }
  var THEME_VARS = ['--bg', '--black', '--card', '--card2', '--line', '--red', '--red-dark', '--on-red', '--logo-red', '--logo-filter', '--mark-filter', '--mark-color', '--glow', '--glow2', '--glow-a', '--glow-b', '--text', '--text2', '--text3'];
  // Everything that changes the look, as CSS variables (also saved so the next start has no colour flash).
  // The bird always follows the look: newer schemes give their bird colour, older ones have it in style.css.
  function lookVars(pr) {
    var v = {}, t = themeRow(pr.theme);
    if (t && t[5]) { v['--logo-filter'] = birdFilter(t[5]); v['--logo-red'] = t[5]; v['--mark-filter'] = markFilter(t[5]); v['--mark-color'] = t[5]; }
    return v;
  }
  // The Vizta logo mark is violet, so other colours are made by turning its hue from violet (greys and cream:
  // grey tones). Used for the logo in the top bar; the bar between the English and Arabic name takes --mark-color.
  function markFilter(hex) {
    if (!hexOk(normHex(hex))) return 'none';
    var c = hexHsl(hex);
    if (c.s < 0.15 || c.l > 0.85) return 'grayscale(1) brightness(' + (0.6 + c.l * 1.2).toFixed(2) + ')';
    var dh = ((c.h - 252) % 360 + 360) % 360;
    return 'hue-rotate(' + Math.round(dh) + 'deg) saturate(' + (0.8 + c.s * 0.4).toFixed(2) + ') brightness(' + (0.6 + c.l * 0.9).toFixed(2) + ')';
  }
  /* The phone page follows the screen: the profile's colours inside the app, Vulture blue and white on
     "Who's watching?" and sign-in. Sent to the phone link (the PC helper or the TV's background service). */
  /* The phone page follows what's on the TV, so one scan is enough: the sign-in screen → its Sign In tab, choosing a
     profile picture → Profile Picture, the player's Audio & Subtitles panel → Video Resolution, anything else → Remote. */
  // Both screens always match: the phone shows only what fits the TV's screen (no tabs to wander off to).
  function phoneScreen() {
    if (!$('#login').hidden) return 'login';
    if (!$('#picker').hidden && PK.phone) return 'avatar';
    if (!player.hidden && P.cur && P.cur.kind === 'vod') return 'watch';
    return 'remote';
  }
  // While something plays: its title and the same choices as the TV's Audio & Subtitles panel.
  function phoneWatch() {
    var it = P.cur; if (!it || player.hidden || it.kind !== 'vod') return null;
    return { title: it.title || '', kicker: it.kicker || '', paused: !!video.paused, skip: !$('#pSkip').hidden, next: !!(it.queue && it.qi + 1 < it.queue.length), cols: asCols(), ss: ssPhoneState() };
  }
  function phoneSync(now) {
    if (!HAS_LINK) return;
    var st = { screen: phoneScreen() }; st.watch = st.screen === 'watch' ? phoneWatch() : null;
    var sig = JSON.stringify(st);
    if (sig === S.phoneSig) return;
    S.phoneSig = sig; S.phoneState = st;
    pushLook(!$('#app').hidden);
  }
  if (HAS_LINK) setInterval(phoneSync, 600);
  function pushLook(inApp) {
    if (!HAS_LINK) return;
    var cs = getComputedStyle(document.documentElement), v = function (n, d) { return (cs.getPropertyValue(n) || '').trim() || d; };
    var look = inApp ? { bg: v('--bg', '#141414'), card: v('--card', '#1f1f1f'), line: v('--line', '#333'), accent: v('--red', '#e50914'), onAccent: v('--on-red', '#fff'),
      logo: v('--logo-red', '#b8121c'), logoFilter: v('--logo-filter', 'none'), text: v('--text', '#fff'), text2: v('--text2', '#b3b3b3'), text3: v('--text3', '#a3a3a3'), bird: 'icon.png' }
      : { bg: '#07170e', card: '#0f2a1b', line: '#1f4a31', accent: '#22c35e', onAccent: '#ffffff', logo: '#ffffff', logoFilter: 'none', text: '#fff', text2: '#d4f2df', text3: '#a9d4bb', bird: 'icon.png' };
    // The look's own background too (Vice City's sunset sky and skyline, kids artwork), so the phone looks the same.
    if (inApp) {
      var ac = getComputedStyle($('#app'));
      look.theme = document.documentElement.getAttribute('data-theme') || '';
      look.sky = ac.backgroundImage && ac.backgroundImage !== 'none' ? ac.backgroundImage : 'none';
      look.skySize = ac.backgroundSize || ''; look.skyPos = ac.backgroundPosition || '';
      look.glow = v('--glow-a', '') || '';
      // The wordmark exactly as the app shows it in this look (Vice City: white with a pink glow, readable on the sky).
      var wm = $('#topbar .wordmark') || $('.wordmark');
      if (wm) { var ws = getComputedStyle(wm); look.logo = ws.color || look.logo; look.logoShadow = ws.textShadow && ws.textShadow !== 'none' ? ws.textShadow : 'none'; }
    } else {
      look.theme = 'vblue'; look.sky = 'none'; look.glow = 'rgba(120,170,255,.35)';
    }
    look.brand = { name: APP, nameAr: APP_AR, wordmark: WORDMARK, provider: PROV };   // the phone page shows the same names (brand.js)
    var ps = S.phoneState || { screen: phoneScreen(), watch: null };
    look.screen = ps.screen; look.watch = ps.watch;
    // Which kind of key each service uses (never the key itself), and the answer to a key sent from the phone.
    look.keys = { yt: keySrc('yt'), tmdb: keySrc('tmdb'), omdb: keySrc('omdb'), as: keySrc('as'), ytLeft: ytKey() ? ytSearchesLeft() : -1 };
    look.keyRes = S.keyRes || null;
    var body = JSON.stringify(look);
    if (S.lastLook === body) return; S.lastLook = body;
    try {
      if (IS_PC) fetch('/pair/look', { method: 'POST', body: body }).catch(function () {});
      else LINK.lookBridge = lunaCall('setLook', { look: look }, function () {});
    } catch (e) {}
  }
  function applyLook(pr) {
    var h = document.documentElement, v = lookVars(pr);
    h.setAttribute('data-theme', pr.theme);
    THEME_VARS.forEach(function (k) { h.style.removeProperty(k); });
    Object.keys(v).forEach(function (k) { h.style.setProperty(k, v[k]); });
    // Remember it for the next start (applied before anything is drawn, see index.html).
    CFG.theme = pr.theme; CFG.themeVars = v; save('cfg', CFG);
    themeIcon();
    if (!$('#app').hidden) pushLook(true);
  }

  /* ---------- per-profile look and language ----------
     Each profile keeps its own theme, custom colours, bird colour and language. Profiles saved by older versions
     don't have these yet, so they get the device's current ones (nothing changes for them on update). */
  function profPrefs(p) {
    p = p || S.profile || {};
    // New kids profiles start blue and pink; kids profiles from before keep the look they had (saved as kocean on update).
    var kids = !!p.kids, theme = themeMoved(p.theme || (kids ? 'kpink' : CFG.theme || 'netflix'));
    // Custom colours were removed in 2.4: those profiles get the default look (their old colours stay saved, unused).
    if (!themeRow(theme)) theme = kids ? 'kpink' : 'netflix';
    if (kids && !isKidsTheme(theme)) theme = 'kpink';
    if (!kids && isKidsTheme(theme)) theme = 'netflix';
    return { theme: theme, lang: p.lang === 'ar' || p.lang === 'en' ? p.lang : (CFG.lang || 'en') };
  }
  function saveProfile(changes) {
    if (!S.profile) return;
    if (S.profile.guest) { Object.keys(changes).forEach(function (k) { S.profile[k] = changes[k]; }); return; }
    var list = getProfiles();
    list.forEach(function (p) { if (p.id === S.profile.id) { Object.keys(changes).forEach(function (k) { p[k] = changes[k]; }); S.profile = p; } });
    save(pkey(), list);
  }
  function langNow() { return document.documentElement.getAttribute('lang') === 'ar' ? 'ar' : 'en'; }
  var WEAK = (/Web0S|webOS/i.test(navigator.userAgent) && !/Chrome\/(8\d|9\d|1\d\d)/.test(navigator.userAgent)) ||
    (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) || (navigator.deviceMemory && navigator.deviceMemory <= 2);
  function applyPerf() {
    var p = CFG.perf || 'auto', h = document.documentElement;
    h.classList.toggle('lite', p === 'lite' || (p === 'auto' && !!WEAK));
    // Newer LG TVs aren't "weak", but their graphics still can't keep up with blur and heavy effects.
    h.classList.toggle('tv', p === 'tv' || (p === 'auto' && !WEAK && IS_TV));
    h.classList.toggle('smooth', p === 'smooth');
  }
  function perfName() {
    var h = document.documentElement.classList;
    return h.contains('lite') ? 'Light' : h.contains('tv') ? 'TV' : CFG.perf === 'smooth' ? 'Smooth' : 'High quality';
  }
  function isLite() { return document.documentElement.classList.contains('lite'); }
  // Smooth cross-fade for theme changes (View Transitions where available, otherwise a quick fade).
  function fadeSwap(fn) {
    if (document.startViewTransition && !isLite()) { document.startViewTransition(fn); return; }
    var f = $('#fader'); f.classList.add('on');
    setTimeout(function () { fn(); f.classList.remove('on'); }, isLite() ? 120 : 280);
  }
  function restartPrompt(what) {
    openModal('<div class="mbody restart"><div class="rs-ic">' + ICON.restart + '</div><h2>Restart to finish</h2>' +
      '<p>' + esc(what) + ' ' + APP + ' needs a quick restart so the logo, icons and every screen pick it up. It only takes a few seconds.</p>' +
      '<div class="bb-btns" style="justify-content:center"><button class="f btn white" data-act="restartNow">' + ICON.restart + 'Restart Now</button><button class="f btn" data-act="closeModal">Later</button></div></div>');
    focusFirst($('#mbox'));
  }
  ACT.logoutAsk = function () {
    openModal('<div class="mbody restart"><div class="rs-ic" style="background:#d93636;color:#fff">' + ICON.logout + '</div><h2>Log out of ' + APP + '?</h2>' +
      '<p>You\'ll need your server, username and password to sign in again. Your profiles, My List, settings and saved keys stay on this device.</p>' +
      '<div class="bb-btns" style="justify-content:center"><button class="f btn white" data-act="logoutYes">Log Out</button><button class="f btn" data-act="closeModal">Cancel</button></div></div>');
    focusFirst($('#mbox'));
  };
  ACT.logoutYes = function () { closeModal(true); signOut(); toast('Logged out'); };
  ACT.restartNow = function () { restartInto(S.profile && !$('#app').hidden ? S.profile : null); };

  /* Settings: this profile's own settings first, then the ones for the whole device. Log Out stays visible at the bottom. */
  var SET_PROFILE = [['look', 'Appearance'], ['language', 'Language'], ['playback', 'Playback'], ['profiles', 'Profiles & Kids']];
  // API keys, artwork and the anime Sub/Dub tools live in Developer Options (below About), which appears after
  // pressing "Version" in About 7 times, like on a phone. It stays on until turned off there.
  var SET_GLOBAL = [['personal', 'Personalize Your Experience'], ['account', 'Account'], ['display', 'Display & Performance'], ['sports', 'Sports & Notifications'],
    ['prayer', 'Prayer Times & Ramadan'], ['phone', 'Phone & Remote'], ['about', 'About']];
  function viewSettings() {
    var groups = [[(S.profile ? S.profile.name : 'Profile') + '\'s Settings', SET_PROFILE]];
    if (!isKids()) groups.push(['Global Settings', CFG.devMode ? SET_GLOBAL.concat([['dev', 'Developer Options']]) : SET_GLOBAL]);
    var all = []; groups.forEach(function (g) { all = all.concat(g[1]); });
    if (!S.setSec || !all.some(function (s) { return s[0] === S.setSec; })) S.setSec = all[0][0];
    main.innerHTML = '<div class="settings"><nav class="set-nav"><h1>Settings</h1><div class="set-list">' + groups.map(function (g) {
      return '<div class="set-grp">' + esc(g[0]) + '</div>' + g[1].map(function (s) {
        return '<button class="f set-item' + (s[0] === S.setSec ? ' on' : '') + '" data-act="setSec" data-s="' + s[0] + '">' + esc(s[1]) + '</button>';
      }).join('');
    }).join('') + '</div>' + (isKids() ? '' : '<button class="f set-logout" data-act="logoutAsk">' + ICON.logout + '<span>Log Out</span></button>') +
      '</nav><section class="set-body scroller" id="setBody"></section></div>';
    drawSettings();
  }
  ACT.setSec = function (el) {
    S.setSec = el.getAttribute('data-s');
    $$('.set-item').forEach(function (b) { b.classList.toggle('on', b === el); });
    drawSettings();
  };
  // Which key is in use: this device's own, the home's built-in one, or none.
  // Keys are never shown in full: your own key as its last 4 characters, a built-in one not at all.
  function keyStatusRow(own, built) {
    var v = own ? 'This device\'s own key' + ' (••••' + String(own).slice(-4) + ')' : built ? 'Built in for your home' : 'Not set';
    return '<div class="grow"><span class="k">Key in use</span><span class="v ' + (own || built ? 'good' : 'warn') + '">' + esc(v) + '</span></div>';
  }
  // A key box that never shows the saved key (type a new one to replace it).
  function keyInput(id, label, own, built) {
    return '<label class="grow inp"><span class="k">' + esc(own ? 'Replace your key' : built ? 'Different key for this device' : label) + '</span><input class="f" id="' + id + '" placeholder="' +
      esc(own ? 'Saved (••••' + String(own).slice(-4) + '). Paste a new key to replace it' : built ? 'Optional' : 'Paste your key here') + '" spellcheck="false" autocomplete="off" value=""></label>';
  }
  function testBtn(p) { return '<div class="f grow act" tabindex="0" data-act="keyTest" data-p="' + p + '">Test Connection</div>'; }
  // Checks the key in use with one small request (it never changes which key is used).
  ACT.keyTest = function (el) {
    var p = el.getAttribute('data-p'), done = function (ok, m) { toast(m, 4500); };
    toast('Testing…', 2000);
    if (p === 'tmdb') { if (!TM.key()) return done(false, 'No TMDB key is set.'); TM.mem = {}; TM.get('configuration').then(function () { done(true, 'TMDB is connected.'); }, function (e) { done(false, e && e.status === 401 ? 'TMDB didn\'t accept the key.' : 'Couldn\'t reach TMDB.'); }); }
    else if (p === 'omdb') { if (!omdbKey()) return done(false, 'No OMDb key is set.'); omdb('i=tt0903747').then(function () { done(true, 'OMDb is connected.'); }, function (e) { done(false, e && e.kind === 'omdbkey' ? 'OMDb didn\'t accept the key.' : e && e.kind === 'omdblimit' ? 'The key works, but today\'s 1,000 lookups are used up.' : 'Couldn\'t reach OMDb.'); }); }
    else if (p === 'as') { if (!asKey()) return done(false, 'No API-Sports key is set.'); fetchJson('https://v3.football.api-sports.io/status', 12000, { 'x-apisports-key': asKey() }).then(function (d) { var e = d && d.errors && !Array.isArray(d.errors) ? d.errors : null; var u = d && d.response && d.response.requests; done(!(e && Object.keys(e).length), e && Object.keys(e).length ? 'API-Sports didn\'t accept the key.' : 'API-Sports is connected' + (u ? ' · ' + u.current + ' of ' + u.limit_day + ' requests used today' : '') + '.'); }, function () { done(false, 'Couldn\'t reach API-Sports.'); }); }
    else if (p === 'al') { var tk = load('anilistToken', ''); fetchJson('https://graphql.anilist.co', 12000, tk ? { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: 'Bearer ' + tk } : { 'Content-Type': 'application/json', Accept: 'application/json' }, JSON.stringify({ query: tk ? '{Viewer{id}}' : '{Media(id:1){id}}' })).then(function (d) { done(!!(d && d.data), d && d.data ? (tk ? 'AniList is connected with your key.' : 'AniList is connected (no key needed).') : 'AniList didn\'t answer properly.'); }, function () { done(false, tk ? 'AniList didn\'t accept your key.' : 'Couldn\'t reach AniList.'); }); }
    else if (p === 'yt') { if (!ytKey()) return done(false, 'No YouTube key is set.'); ytCall('videos', 'part=id&id=jNQXAC9IVRw', 'other', YT_CHECK_COST).then(function () { done(true, 'YouTube is connected (used 1 quota unit).'); drawSettings(); }, function (e) { done(false, ytErrText(e)); }); }
  };
  // The YouTube section: key, and today's usage (an estimate counted on this device).
  function ytUsageHTML() {
    var u = ytUsage(), n = u.n || {}, us = u.u || {}, q = ytQuota(), left = ytLeft(), blocked = u.blocked > Date.now();
    var searches = (n.search || 0) + (n.trailer || 0) + (n.episode || 0);
    var reset = new Date(ptNextReset(Date.now()));
    var when = function (ms) { return ms ? airDay(ms) + ' ' + clock12(new Date(ms)) : 'None yet'; };
    return '<div class="gtitle">YouTube API usage (estimate)</div><div class="group">' +
      kv('Key in use', ytSrc() === 'own' ? 'Your own key (••••' + ytOwnKey().slice(-4) + ')' : ytSrc() === 'built' ? 'Built in for your home' : 'Not set') +
      kv('Searches today', searches + ' (100 units each)') +
      kv('Units used today', u.units.toLocaleString(LOCALE)) +
      kv('Daily quota', q.toLocaleString(LOCALE) + ' units') +
      '<div class="grow"><span class="k">Left today</span><span class="v ' + (left < 1000 ? 'warn' : 'good') + '">' + (blocked ? 'Used up (YouTube said so)' : '≈ ' + left.toLocaleString(LOCALE) + ' units · ≈ ' + Math.floor(left / YT_SEARCH_COST) + ' searches') + '</span></div>' +
      kv('Resets', airDay(+reset) + ' ' + clock12(reset) + ' (midnight Pacific Time)') +
      kv('Last successful request', when(u.last)) +
      kv('Breakdown (units)', 'Trailers ' + (us.trailer || 0) + ' · Episode promos ' + (us.episode || 0) + ' · Other searches ' + (us.search || 0) + ' · Checks ' + (us.other || 0)) +
      '<label class="grow inp"><span class="k">Your project\'s daily quota</span><input class="f" id="ytQuotaIn" inputmode="numeric" placeholder="10000" spellcheck="false" autocomplete="off" value="' + q + '"></label>' +
      '<div class="f grow act" tabindex="0" data-act="ytQuotaSave">Save Quota</div></div>' +
      '<div class="gfoot">Counted on this ' + (IS_TV ? 'TV' : 'device') + ' only, so these are <b>estimates</b>: YouTube doesn\'t tell an app its remaining quota from a key, and anything else using the same Google Cloud project (another TV, a PC, another key in that project) uses the same quota. A search costs 100 units; checking videos or channels costs 1. Google\'s usual default is 10,000 units a day (about 100 searches): change it above if your project has a different quota. Only real requests are counted (retries included); reopening a trailer you already found costs nothing.</div>';
  }
  ACT.ytQuotaSave = function () {
    var v = parseInt(String($('#ytQuotaIn').value).replace(/[^\d]/g, ''), 10);
    if (!(v >= 100)) { toast('Type the daily quota in units (for example 10000).', 3500); return; }
    setCfg('ytQuota', v); toast('Saved'); drawSettings();
  };
  ACT.ytSave = function () {
    var v = $('#ytIn').value.trim();
    if (!v) { toast('Paste your YouTube key first'); $('#ytIn').focus(); return; }
    toast('Checking the key…', 2000);
    // A 1-unit request with the new key; the old key stays in use unless it works.
    ytCall('videos', 'part=id&id=jNQXAC9IVRw', 'other', YT_CHECK_COST, v).then(function () {
      save('ytKey', v); ytCount('other', YT_CHECK_COST);
      toast('YouTube key saved. Trailers can now also be searched on YouTube.', 4000); drawSettings();
    }, function (e) { toast(ytErrText(e) + ' Your previous key is still in use.', 6000); });
  };
  ACT.ytClear = function () {
    confirmBox('Remove your YouTube key?', HOUSE.youtube ? 'The built-in key will be used again.' : 'Trailers will only come from TMDB\'s list.', 'Remove', function () {
      save('ytKey', ''); toast(HOUSE.youtube ? 'Using the built-in key' : 'YouTube key removed'); drawSettings();
    });
  };
  ACT.ytTrustForget = function () { save('ytTrustMine', {}); toast('Channels you trusted are forgotten'); drawSettings(); };
  ACT.trlForget = function () { save('trl', {}); toast('Saved trailers are forgotten. They\'re looked up again when you press Find Trailer.', 4000); drawSettings(); };
  /* Playback settings belong to each profile. A profile that never changed one uses the device's value
     (so nothing changes on update), and changing it only affects that profile. */
  var PLAY_KEYS = { skipIntro: 1, autoNext: 1, introLen: 1, epSpoilers: 1, gender: 1, spShield: 1, matchDay: 1, goalParty: 1, easy: 1 };
  function setting(k) { var p = S.profile; return PLAY_KEYS[k] && p && p[k] !== undefined ? p[k] : CFG[k]; }
  function setSetting(k, v) { if (PLAY_KEYS[k] && S.profile) saveProfile((function () { var o = {}; o[k] = v; return o; })()); else setCfg(k, v); }
  function toggleRow(k, label, sub) {
    return '<div class="f grow tog" tabindex="0" data-act="cfgToggle" data-k="' + k + '"><span class="k" style="color:inherit"><b>' + esc(label) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span><span class="switch' + (setting(k) ? ' on' : '') + '"></span></div>';
  }
  function choiceRow(k, v, label, sub) {
    return '<div class="f grow" tabindex="0" data-act="cfgPick" data-k="' + k + '" data-v="' + esc(v) + '"><span class="k" style="color:inherit"><b>' + esc(label) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>' +
      (String(setting(k) || '') === String(v) ? '<span class="check">' + ICON.tick + '</span>' : '') + '</div>';
  }
  // The update log (Settings > About), newest first. After an update a note points to it once.
  var CHANGES = [
    ['3.37.1', 'Small fixes: prayer times find the nearest city when yours isn\u2019t listed, the violet mark shows on the profiles screen, and the PC app has its own zoom.',
      'إصلاحات صغيرة: مواقيت الصلاة تختار أقرب مدينة إذا ما كانت مدينتك في القائمة، والشعار البنفسجي يظهر في شاشة الملفات، وتكبير خاص بتطبيق الكمبيوتر.', [
        ['Nearest city for prayer times', 'أقرب مدينة لمواقيت الصلاة', 'If the city you type isn\u2019t recognised, Vizta uses the closest city it knows in that country.', 'إذا ما تعرّف على المدينة اللي كتبتها، Vizta يستخدم أقرب مدينة يعرفها في نفس الدولة.'],
        ['Violet mark on profiles', 'الشعار البنفسجي في الملفات', 'The \u201cWho\u2019s watching?\u201d screen shows the violet mark instead of the old one.', 'شاشة \u201cمين يشاهد؟\u201d صارت تعرض الشعار البنفسجي بدل القديم.'],
        ['Zoom on the computer', 'التكبير على الكمبيوتر', 'On a computer, Ctrl with the scroll wheel or the +/- keys zooms the app with its own control, in place of the browser\u2019s.', 'على الكمبيوتر، Ctrl مع عجلة الماوس أو مفتاحي +/- يكبّر التطبيق بأداته الخاصة بدل أداة المتصفح.']
      ]],
    ['3.37.0', 'Polish across the app: the violet look reaches every corner, rows are tidier, and a new tall layout on PC.',
      '\u0644\u0645\u0633\u0627\u062a \u0641\u064a \u0643\u0644 \u0645\u0643\u0627\u0646: \u0627\u0644\u0644\u0648\u0646 \u0627\u0644\u0628\u0646\u0641\u0633\u062c\u064a \u0648\u0635\u0644 \u0644\u0643\u0644 \u0632\u0627\u0648\u064a\u0629\u060c \u0627\u0644\u0635\u0641\u0648\u0641 \u0635\u0627\u0631\u062a \u0623\u0631\u062a\u0628\u060c \u0648\u062a\u062e\u0637\u064a\u0637 \u0637\u0648\u0644\u064a \u062c\u062f\u064a\u062f \u0639\u0644\u0649 \u0627\u0644\u0643\u0645\u0628\u064a\u0648\u062a\u0631.', [
        ['Violet everywhere', '\u0628\u0646\u0641\u0633\u062c\u064a \u0641\u064a \u0643\u0644 \u0645\u0643\u0627\u0646', 'The opening screen and the new-profile picture now match the violet look.', '\u0634\u0627\u0634\u0629 \u0627\u0644\u0628\u062f\u0627\u064a\u0629 \u0648\u0635\u0648\u0631\u0629 \u0627\u0644\u0645\u0644\u0641 \u0627\u0644\u062c\u062f\u064a\u062f \u0635\u0627\u0631\u062a \u0628\u0646\u0641\u0633 \u0627\u0644\u0644\u0648\u0646 \u0627\u0644\u0628\u0646\u0641\u0633\u062c\u064a.'],
        ['Top 10 fits', '\u0627\u0644\u0639\u0634\u0631\u0629 \u0627\u0644\u0623\u0648\u0627\u0626\u0644 \u062a\u0638\u0647\u0631 \u0643\u0627\u0645\u0644\u0629', 'The Top 10 row shows the full posters and numbers without nudging it up.', '\u0635\u0641 \u0627\u0644\u0639\u0634\u0631\u0629 \u0627\u0644\u0623\u0648\u0627\u0626\u0644 \u064a\u0639\u0631\u0636 \u0627\u0644\u0645\u0644\u0635\u0642\u0627\u062a \u0648\u0627\u0644\u0623\u0631\u0642\u0627\u0645 \u0643\u0627\u0645\u0644\u0629 \u0628\u062f\u0648\u0646 \u0645\u0627 \u062a\u062d\u0631\u0643\u0647 \u0644\u0641\u0648\u0642.'],
        ['Type your city', '\u0627\u0643\u062a\u0628 \u0645\u062f\u064a\u0646\u062a\u0643', 'For prayer times you can type your city as \u201cCity, Country\u201d instead of only picking from a list.', '\u0644\u0645\u0648\u0627\u0642\u064a\u062a \u0627\u0644\u0635\u0644\u0627\u0629 \u062a\u0642\u062f\u0631 \u062a\u0643\u062a\u0628 \u0645\u062f\u064a\u0646\u062a\u0643 \u0628\u0635\u064a\u063a\u0629 \u201c\u0627\u0644\u0645\u062f\u064a\u0646\u0629\u060c \u0627\u0644\u062f\u0648\u0644\u0629\u201d \u0628\u062f\u0644 \u0627\u0644\u0627\u062e\u062a\u064a\u0627\u0631 \u0645\u0646 \u0642\u0627\u0626\u0645\u0629 \u0628\u0633.'],
        ['Tall layout on PC', '\u062a\u062e\u0637\u064a\u0637 \u0637\u0648\u0644\u064a \u0639\u0644\u0649 \u0627\u0644\u0643\u0645\u0628\u064a\u0648\u062a\u0631', 'On a computer, make the window tall and the app switches to a phone-shaped layout \u2014 good for a vertical monitor.', '\u0639\u0644\u0649 \u0627\u0644\u0643\u0645\u0628\u064a\u0648\u062a\u0631\u060c \u062e\u0644\u0651\u0650 \u0627\u0644\u0646\u0627\u0641\u0630\u0629 \u0637\u0648\u064a\u0644\u0629 \u0648\u0627\u0644\u062a\u0637\u0628\u064a\u0642 \u064a\u062a\u062d\u0648\u0651\u0644 \u0644\u062a\u062e\u0637\u064a\u0637 \u0639\u0644\u0649 \u0634\u0643\u0644 \u062c\u0648\u0627\u0644 \u2014 \u0645\u0646\u0627\u0633\u0628 \u0644\u0644\u0634\u0627\u0634\u0629 \u0627\u0644\u0639\u0645\u0648\u062f\u064a\u0629.']
      ]],
    ['3.36.0', 'A fresh new look: the app is now called Vizta, with a new violet colour and a new logo.',
      'حلّة جديدة: التطبيق صار اسمه Vizta، بلون بنفسجي جديد وشعار جديد.'],
    ['3.35.0', 'Vizta now opens more kinds of sign-in, not only Xtream \u2014 paste a link, use an M3U playlist, and add a TV guide.', 'Vizta \u0635\u0627\u0631 \u064a\u0641\u062a\u062d \u0623\u0646\u0648\u0627\u0639 \u062f\u062e\u0648\u0644 \u0623\u0643\u062b\u0631 \u0645\u0648 \u0628\u0633 Xtream \u2014 \u0627\u0644\u0635\u0642 \u0631\u0627\u0628\u0637\u060c \u0623\u0648 \u0627\u0633\u062a\u062e\u062f\u0645 \u0642\u0627\u0626\u0645\u0629 M3U\u060c \u0648\u062a\u0642\u062f\u0631 \u062a\u0636\u064a\u0641 \u062f\u0644\u064a\u0644 \u0627\u0644\u0642\u0646\u0648\u0627\u062a.', [
        ['Paste a link', '\u0627\u0644\u0635\u0642 \u0631\u0627\u0628\u0637', 'If your provider gives you a link, paste it on the sign-in screen and Vizta sets it up.', '\u0625\u0630\u0627 \u0639\u0637\u0627\u0643 \u0627\u0644\u0645\u0632\u0648\u0651\u062f \u0631\u0627\u0628\u0637\u060c \u0627\u0644\u0635\u0642\u0647 \u0641\u064a \u0634\u0627\u0634\u0629 \u0627\u0644\u062f\u062e\u0648\u0644 \u0648Vizta \u064a\u0631\u062a\u0651\u0628\u0647 \u0644\u0643.'],
        ['M3U playlists', '\u0642\u0648\u0627\u0626\u0645 M3U', 'Open a standard M3U or M3U8 playlist, with or without a provider account.', '\u0627\u0641\u062a\u062d \u0642\u0627\u0626\u0645\u0629 M3U \u0623\u0648 M3U8 \u0639\u0627\u062f\u064a\u0629\u060c \u0645\u0639 \u062d\u0633\u0627\u0628 \u0645\u0632\u0648\u0651\u062f \u0623\u0648 \u0628\u062f\u0648\u0646\u0647.'],
        ['Add a TV guide', '\u0623\u0636\u0641 \u062f\u0644\u064a\u0644 \u0627\u0644\u0642\u0646\u0648\u0627\u062a', 'Point to an XMLTV guide to see what\'s on now and next.', '\u062d\u0637 \u0631\u0627\u0628\u0637 \u062f\u0644\u064a\u0644 XMLTV \u0639\u0634\u0627\u0646 \u062a\u0634\u0648\u0641 \u0627\u0644\u0644\u064a \u0645\u0639\u0631\u0648\u0636 \u0627\u0644\u062d\u064a\u0646 \u0648\u0627\u0644\u0644\u064a \u0628\u0639\u062f\u0647.']
      ]],
    ['3.34.1', 'Who\'s watching is tidier: Add Profile moved into Manage Profiles, and lots of profiles now sit on one row that scrolls.', 'شاشة مين يشاهد صارت أرتب: إضافة ملف انتقلت لإدارة الملفات، والملفات الكثيرة صارت في صف واحد يتحرك.', [
        ['Add Profile is in Manage Profiles', 'إضافة ملف صارت في إدارة الملفات', 'Press Manage Profiles on Who\'s watching to add a profile.', 'اضغط إدارة الملفات في شاشة مين يشاهد عشان تضيف ملف.'],
        ['One row that scrolls', 'صف واحد يتحرك', 'With many profiles they stay on one line; move left and right to see them all. The edge fades when there are more.', 'إذا كانت الملفات كثيرة تبقى في سطر واحد؛ تحرّك يمين ويسار عشان تشوفها كلها. وتبهت الحافة إذا فيه المزيد.']
      ]],
    ['3.34.0', 'Your Google account keeps a copy of everything and keeps your TVs in sync.', 'حساب Google يحفظ نسخة من كل شي ويزامن بين تلفزيوناتك.', [
        ['Google account backup', 'نسخة في حساب Google', 'Connect a Google account once in Settings > Profiles & Kids (type a short code on your phone). A copy of your profiles, lists and history is then saved by itself. If a TV is reset or replaced, connect the same account and press Restore. Your provider sign-in is never included, and the copy is tiny.', 'اربط حساب Google مرة وحدة من الإعدادات > الملفات والأطفال (تكتب رمز قصير في جوالك). بعدها تنحفظ نسخة من ملفاتك وقوائمك وسجلك تلقائياً. إذا انفرمت التلفزيون أو تغيّر، اربط نفس الحساب واضغط استرجاع. بيانات دخول مزوّد الخدمة ما تنحفظ أبداً، والنسخة صغيرة جداً.'],
        ['Sync between your TVs', 'مزامنة بين تلفزيوناتك', 'With the same Google account connected, watch in the majlis and the living room has it a few minutes later: where you stopped, My List, history and settings. Something removed on one TV is removed on the others too.', 'إذا ربطت نفس حساب Google، شاهد في المجلس والصالة تعرف خلال دقائق: وين وقفت، وقائمتي، والسجل، والإعدادات. واللي تحذفه في تلفزيون ينحذف من الباقي.'],
        ['Choose which profiles sync', 'اختر الملفات اللي تتزامن', 'In Settings > Profiles & Kids, switch off a profile (a friend\'s, say) and it stays on that TV only. Deleting it there doesn\'t delete it anywhere else.', 'من الإعدادات > الملفات والأطفال، اطفِ أي ملف (ملف صديق مثلاً) ويبقى في ذاك التلفزيون فقط. وحذفه هناك ما يحذفه من مكان ثاني.'],
        ['Continue on another TV, without linking', 'أكمل من تلفزيون آخر، بدون ربط', 'TVs signed in to the same account on the same Wi-Fi now find each other by themselves. No codes.', 'التلفزيونات اللي على نفس الحساب والشبكة صارت تلقى بعضها بنفسها. بدون رموز.']
      ]],
    ['3.33.0', 'Spoiler shield, match day mode, goal celebration, your Ramadan series, guest mode, easy view, continue on another TV, and this What\'s new window.',
      'حماية من حرق النتائج، وضع يوم المباراة، احتفال الهدف، مسلسلاتك الرمضانية، وضع الضيف، العرض السهل، أكمل من تلفزيون آخر، ونافذة ما الجديد هذي.', [
        ['Spoiler shield', 'حماية من حرق النتائج', 'Hide any match\'s score from its panel (Hide score), or hide all your teams\' scores in Settings > Sports & Notifications. Watching a replay hides that match\'s score by itself. Goal alerts stay quiet for hidden matches.', 'أخفِ نتيجة أي مباراة من لوحتها (أخفِ النتيجة)، أو أخفِ نتائج كل فرقك من الإعدادات > الرياضة والتنبيهات. ومشاهدة إعادة مباراة تخفي نتيجتها تلقائياً. وتنبيهات الأهداف تسكت للمباريات المخفية.'],
        ['Match day mode (optional)', 'وضع يوم المباراة (اختياري)', 'On days your teams play, Home opens with the match and a button for the right channel, and a note pops up at kick-off. Turn it on in Settings > Sports & Notifications.', 'في أيام مباريات فرقك تبدأ الرئيسية بالمباراة وزر للقناة الصحيحة، ويظهر تنبيه عند البداية. فعّله من الإعدادات > الرياضة والتنبيهات.'],
        ['Goal celebration (optional)', 'احتفال الهدف (اختياري)', 'When your team scores, the movie or episode pauses, confetti falls and the stadium roars. Same settings page.', 'إذا سجل فريقك يتوقف الفيلم أو الحلقة، وتنزل قصاصات الاحتفال ويهتف الملعب. من نفس صفحة الإعدادات.'],
        ['Your Ramadan series', 'مسلسلاتك الرمضانية', 'In Ramadan, Home shows the Ramadan shows you follow with "Episode 14 is new tonight" or "Next: Episode 9". OK plays your next episode.', 'في رمضان تعرض الرئيسية المسلسلات الرمضانية اللي تتابعها مع "الحلقة 14 جديدة الليلة" أو "التالية: الحلقة 9". زر OK يشغّل حلقتك التالية.'],
        ['Guest mode', 'وضع الضيف', 'A Guest tile on Who\'s watching. Visitors can watch anything; nothing is saved, and it all clears when they leave.', 'خانة ضيف في شاشة مين يشاهد. الضيوف يشاهدون أي شيء، ولا يُحفظ شيء، ويُمسح كل شيء عند خروجهم.'],
        ['Easy view', 'العرض السهل', 'Bigger text and fewer buttons, per profile, in Settings > Appearance. It offers Arabic, but only switches if you say yes.', 'خط أكبر وأزرار أقل لكل ملف، من الإعدادات > المظهر. يقترح العربية لكن ما يغيّرها إلا إذا وافقت.'],
        ['Continue on another TV', 'أكمل من تلفزيون آخر', 'What a profile leaves unfinished on one LG TV shows on Home on your other LG TVs (same account, same Wi-Fi).', 'اللي يتركه الملف بدون ما يكمله في تلفزيون LG يظهر في الرئيسية في تلفزيوناتك الثانية (نفس الحساب ونفس الشبكة).'],
        ['What\'s new window', 'نافذة ما الجديد', 'After every update this window explains what changed. Every entry of the update log in Settings > About opens it too.', 'بعد كل تحديث تشرح هذي النافذة اللي تغيّر. وكل سطر في سجل التحديثات في الإعدادات > حول يفتحها.']
      ]],
    ['3.32.0', 'Every show and movie is back on its own page, the way it was before 3.31. Spin-offs and their movies are listed separately again.',
      'كل مسلسل وفيلم رجع لصفحته الخاصة مثل قبل 3.31. الأعمال المتفرعة وأفلامها صارت تظهر منفصلة من جديد.'],
    ['3.30.0', 'Your Year on Vizta has sound: each show\'s and film\'s own theme, and Vizta\'s own music for the rest. A Sound button turns it off.',
      'ملخص سنتك في Vizta صار فيه صوت: شارة كل مسلسل وفيلم، وموسيقى Vizta لبقية الشرائح. زر الصوت يطفيه.'],
    ['3.29.0', 'Arabic can speak to each profile as a man or a woman (Settings > Language). Your Year on Vizta has new lines, different for every profile.',
      'العربية تخاطب كل ملف بصيغة المذكر أو المؤنث (الإعدادات > اللغة). وملخص سنتك فيه عبارات جديدة تختلف من ملف لملف.'],
    ['3.28.0', 'Match events, goal alerts for your teams, sleep timer, Pick for Me, prayer times and Ramadan, copying profiles to another TV, and Your Year on Vizta.',
      'أحداث المباريات، تنبيهات أهداف فرقك، مؤقت النوم، اختر لي، أوقات الصلاة ورمضان، نسخ الملفات لتلفزيون آخر، وملخص سنتك في Vizta.']
  ];
  /* ---------- Guest mode: a profile for visitors. They can watch anything; nothing they do is kept (history, resume
     points, lists, recap, settings), and everything they left behind is cleared when they leave or the app restarts.
     Their data lives under the profile id "guest" and is wiped by guestWipe(). */
  function guestProfile() { return { id: 'guest', name: arOr('Guest', 'ضيف'), guest: true, color: '#3a4046', theme: 'vblue', lang: langNow() }; }
  function isGuest() { return !!(S.profile && S.profile.guest); }
  function guestWipe() {
    try {
      var mark = '#guest';
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf('iptv.') === 0 && k.indexOf(mark) >= 0) localStorage.removeItem(k); });
    } catch (e) {}
  }
  ACT.pfGuest = function () {
    guestWipe();
    pickProfile(guestProfile());
    setTimeout(function () { toast(arOr('Guest mode: nothing watched here is saved, and it all clears when you leave', 'وضع الضيف: لا يُحفظ شيء مما يُشاهد هنا، ويُمسح كل شيء عند الخروج'), 5500); }, 900);
  };
  /* ---------- Easy view (profile setting "easy"): bigger text, fewer buttons, Play first. Turning it on in English
     suggests Arabic, but never switches without asking. */
  function easyOn() { return !!(S.profile && setting('easy')); }
  function easyApply() { document.body.classList.toggle('easy', easyOn()); scale(); }
  function easySuggestArabic() {
    if (!easyOn() || langNow() === 'ar' || isGuest()) return;
    confirmBox('Switch to Arabic?', 'Many people find the app easier in Arabic. You can switch back any time in Settings > Language.', 'Switch to Arabic', function () {
      saveProfile({ lang: 'ar' }); setCfg('lang', 'ar'); restartInto(S.profile);
    }, false, function () {});
  }
  /* ---------- What's new: after an update, a window explains what changed (once per version), and every entry of the
     update log in Settings > About opens the same window. */
  function chgFor(v) { return CHANGES.filter(function (c) { return c[0] === v; })[0] || null; }
  function whatsNew(v, after) {
    var c = chgFor(v); if (!c) return;
    var items = arr(c[3]);
    openModal('<button class="f mclose" data-act="closeModal" aria-label="Close">' + ICON.close + '</button><div class="mbody wn">' +
      '<div class="wn-k">' + esc(after ? arOr('Updated to ' + v, 'تم التحديث إلى ' + v) : arOr('Version ' + v, 'الإصدار ' + v)) + '</div>' +
      '<h1>' + esc(arOr('What\'s new', 'ما الجديد')) + '</h1><p class="wn-sum">' + esc(arOr(c[1], c[2])) + '</p>' +
      (items.length ? '<ul class="wn-list">' + items.map(function (it) { return '<li tabindex="0" class="f"><b>' + esc(arOr(it[0], it[1])) + '</b>' + (it[2] ? '<span>' + esc(arOr(it[2], it[3])) + '</span>' : '') + '</li>'; }).join('') + '</ul>' : '') +
      '<p class="wn-foot">' + esc(arOr('You can always see the update log in Settings > About.', 'تقدر دائماً تشوف سجل التحديثات في الإعدادات > حول.')) + '</p>' +
      '<div class="wn-btns"><button class="f btn white" data-act="closeModal">' + esc(arOr('Got it', 'تمام')) + '</button></div></div>');
  }
  ACT.chgOpen = function (el) { whatsNew(el.getAttribute('data-v'), false); };
  function whatsNewCheck() {
    if (S.demo || load('seenVer', '') === APP_VERSION) return;
    save('seenVer', APP_VERSION);
    if (chgFor(APP_VERSION)) setTimeout(function () { if (!$('#app').hidden && player.hidden && $('#modal').hidden) whatsNew(APP_VERSION, true); }, 1800);
  }
  /* ---------- In-app update (Settings > About) ----------
     The update button lives here in the shared core, so it looks and works the same on LG, Windows and Android.
     All the machinery (download, verify, store, safe rollback) is in update.js and never touches iptv.* user data.
     The user chose "update only when I tap", so nothing is checked until they press the button. */
  var UPDUI = { phase: 'idle', info: null, pct: 0 };
  function updRow(act, title, sub, right, vcls) {
    return '<div class="f grow" tabindex="0"' + (act ? ' data-act="' + act + '"' : '') + '><span class="k" style="color:inherit">' + esc(title) +
      (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>' + (right ? '<span class="v' + (vcls ? ' ' + vcls : '') + '">' + right + '</span>' : '') + '</div>';
  }
  function updInner() {
    if (!window.VT_UPD) return updRow('', arOr('Updates', 'التحديثات'), '', esc(arOr('Not available', 'غير متاح')));
    var p = UPDUI.phase, info = UPDUI.info, out = '';
    if (p === 'checking')         out = updRow('', arOr('Checking for updates…', 'جاري البحث عن تحديثات…'), '', '');
    else if (p === 'downloading') out = updRow('', arOr('Downloading update…', 'جاري تنزيل التحديث…'), '', esc((UPDUI.pct || 0) + '%'));
    else if (p === 'ready')       out = updRow('updApply', arOr('Update ready', 'التحديث جاهز'), arOr('Restart the app to finish.', 'أعد تشغيل التطبيق للإنهاء.'), esc(arOr('Restart Now', 'أعد التشغيل الآن')), 'good');
    else if (p === 'available' && info) out = updRow('updDownload', arOr('Update available', 'يتوفر تحديث'), arOr('Version ', 'الإصدار ') + (info.ver || ''), esc(arOr('Download & Install', 'تنزيل وتثبيت')), 'good');
    else if (p === 'reinstall' && info) out = updRow('', arOr('A newer version is available', 'يتوفر إصدار أحدث') + ' (' + (info.ver || '') + ')', arOr('It needs the latest app. Please reinstall from the newest download.', 'يحتاج أحدث نسخة من التطبيق. الرجاء إعادة التثبيت من آخر تنزيل.'), '');
    else if (p === 'uptodate')    out = updRow('updCheck', arOr('You\u2019re on the latest version', 'أنت على آخر إصدار'), '', esc(arOr('Check Again', 'افحص مجدداً')));
    else if (p === 'error')       out = updRow('updCheck', arOr('Couldn\u2019t check for updates', 'تعذّر البحث عن تحديثات'), arOr('Check your internet and try again.', 'تحقق من اتصالك بالإنترنت وحاول مجدداً.'), esc(arOr('Try Again', 'حاول مجدداً')));
    else                          out = updRow('updCheck', arOr('Check for Updates', 'البحث عن تحديثات'), '', ICON.right);
    if (window.VT_RUNNING_OTA)    out += updRow('updRevert', arOr('Running updated version ', 'يعمل الإصدار المُحدَّث ') + (VT_UPD.running || '') , arOr('Installed with the app: ', 'المثبّت مع التطبيق: ') + APP_VERSION, esc(arOr('Revert', 'استرجاع')));
    return out;
  }
  function updPaint() { var box = $('#updBox'); if (!box) return; box.innerHTML = updInner(); var f = box.querySelector('[data-act]') || box.firstChild; if (f && IS_TV) { try { f.focus(); } catch (e) {} } }
  ACT.updCheck = function () {
    if (!window.VT_UPD) return;
    UPDUI.phase = 'checking'; updPaint();
    VT_UPD.check(function (err, info) {
      if (err) { UPDUI.phase = 'error'; updPaint(); return; }
      UPDUI.info = info;
      UPDUI.phase = (info.available && info.needShell) ? 'reinstall' : info.available ? 'available' : 'uptodate';
      updPaint();
    });
  };
  ACT.updDownload = function () {
    if (!window.VT_UPD || !UPDUI.info) return;
    UPDUI.phase = 'downloading'; UPDUI.pct = 0; updPaint();
    VT_UPD.download(UPDUI.info, function (phase, pct) { UPDUI.pct = pct; updPaint(); }, function (err) {
      if (err) { UPDUI.phase = 'error'; updPaint(); return; }
      UPDUI.phase = 'ready'; updPaint();
    });
  };
  ACT.updApply = function () { try { location.reload(); } catch (e) {} };
  ACT.updRevert = function () { if (window.VT_UPD) VT_UPD.clear(function () { try { location.reload(); } catch (e) {} }); };
  /* Proactive "update available" prompt (shared core, so it looks and works the same on LG, Windows and Android).
     When the app opens, if a newer web core is published, it offers to install right away instead of making the
     user dig into Settings. Stays completely dormant until VT_UPD_BASE is set (hasSource). "Later" is remembered
     per version, so the same update never nags, while a genuinely newer version asks again. The manual check
     always stays in Settings > About. Like all of update.js this never touches iptv.* user data: sign-in,
     profiles, history and reminders are untouched by an update. */
  function updPromptCheck() {
    if (S.demo || !window.VT_UPD || !VT_UPD.hasSource || S.updPrompted) return;
    S.updPrompted = true;   // at most once per launch
    setTimeout(function () {
      if (!$('#app') || $('#app').hidden) return;
      VT_UPD.check(function (err, info) {
        if (err || !info || !info.available || info.needShell) return;
        if (load('updSnoozeVer', '') === (info.ver || '')) return;   // already chose Later for this version
        if ($('#app').hidden || !player.hidden || !$('#modal').hidden || CFM.open) return;   // not over a video or another dialog
        UPDUI.info = info; UPDUI.phase = 'available';
        confirmBox(
          arOr('Update available', 'يتوفر تحديث'),
          arOr('Version ' + (info.ver || '') + ' is ready. Your sign-in, profiles and history stay exactly as they are.',
               'الإصدار ' + (info.ver || '') + ' جاهز. تسجيل دخولك وملفاتك وسجلك يبقى كما هو تماماً.'),
          arOr('Install now', 'ثبّت الآن'),
          function () { updPromptInstall(info); },
          false,
          function () { save('updSnoozeVer', info.ver || ''); },
          arOr('Later', 'لاحقاً')
        );
      });
    }, 3500);
  }
  function updPromptInstall(info) {
    UPDUI.info = info; UPDUI.phase = 'downloading'; UPDUI.pct = 0; updPaint();
    toast(arOr('Downloading update\u2026', '\u062c\u0627\u0631\u064a \u062a\u0646\u0632\u064a\u0644 \u0627\u0644\u062a\u062d\u062f\u064a\u062b\u2026'), 3000);
    VT_UPD.download(info, function (ph, pct) { UPDUI.pct = pct; updPaint(); }, function (err) {
      if (err) { UPDUI.phase = 'error'; updPaint(); toast(arOr('Update failed \u2014 you can try again from Settings', '\u0641\u0634\u0644 \u0627\u0644\u062a\u062d\u062f\u064a\u062b \u2014 \u062d\u0627\u0648\u0644 \u0645\u062c\u062f\u062f\u0627\u064b \u0645\u0646 \u0627\u0644\u0625\u0639\u062f\u0627\u062f\u0627\u062a'), 4500); return; }
      UPDUI.phase = 'ready'; updPaint();
      // If the user has started watching or opened another dialog while it downloaded, don't jump a
      // restart prompt over them. The bundle is already staged, so it simply applies next time the app
      // opens; a quiet toast says so.
      if ($('#app').hidden || !player.hidden || !$('#modal').hidden || CFM.open) {
        toast(arOr('Update ready \u2014 it installs next time you open ' + APP,
                   'التحديث جاهز \u2014 سيُثبَّت عند فتح ' + APP_AR + ' في المرة القادمة'), 5000);
        return;
      }
      confirmBox(
        arOr('Update ready', 'التحديث جاهز'),
        arOr('Restart ' + APP + ' to finish installing. Everything you saved stays as it is.',
             'أعد تشغيل ' + APP_AR + ' لإكمال التثبيت. كل ما حفظته يبقى كما هو.'),
        arOr('Restart now', 'أعد التشغيل الآن'),
        function () { try { location.reload(); } catch (e) {} },
        false,
        null,
        arOr('Not now', 'ليس الآن')
      );
    });
  }
  /* ---------- Continue on another TV (LG TVs on the same home Wi-Fi), nothing to set up ----------
     Every TV signed in to the same provider account works out the same private key from that account, and tells its
     background service what each profile hasn't finished (setNow). Now and then the app looks around the home
     network for other TVs that answer to that key (iptv.peers remembers them), and Home shows
     "Continue from the Majlis" with what the same profile left unfinished there. Never the guest profile. */
  var PEER = { pushT: 0, scanning: false };
  function peerOk() { return IS_TV && HAS_LINK && !IS_PC && !S.demo; }
  // 128-bit key from the account (four FNV-1a passes with different seeds). It never leaves the home network.
  function homeKey() {
    var s = 'shashati|' + acctBase() + '|' + (S.pass || ''), out = '';
    [0x811c9dc5, 0x01000193, 0x9e3779b1, 0x85ebca6b].forEach(function (seed) {
      var h = seed >>> 0;
      for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul ? Math.imul(h, 16777619) >>> 0 : (h * 16777619) >>> 0; }
      out += ('0000000' + h.toString(16)).slice(-8);
    });
    return out;
  }
  function tvName() { return CFG.tvName || arOr('LG TV', 'تلفزيون LG'); }
  function peers() { return arr(load('peers.' + acctBase(), [])); }
  function nowItems() {
    var out = [], base = acctBase();
    getProfiles().forEach(function (p) {
      var r = load('resume.' + base + '#' + p.id, {}) || {};
      Object.keys(r).map(function (k) { return r[k]; }).filter(function (e) { return e && e.ref && e.key; })
        .sort(function (a, b) { return (b.at || 0) - (a.at || 0); }).slice(0, 6).forEach(function (e) {
          out.push({ p: p.id, pn: p.name, e: { key: e.key, t: e.t, d: e.d, title: e.title, kicker: e.kicker, poster: e.poster, back: e.back, ref: e.ref, at: e.at } });
        });
    });
    return out;
  }
  function nowPush(now) {
    if (!peerOk()) return;
    clearTimeout(PEER.pushT);
    PEER.pushT = setTimeout(function () {
      try { lunaCall('setNow', { key: homeKey(), tv: tvName(), items: JSON.stringify(nowItems()).slice(0, 290000) }, function () {}); } catch (e) {}
    }, now ? 0 : 4000);
  }
  // Looks for the other TVs on this home network (every address next to this TV's, a few at a time, quietly).
  function peerScan(force, done) {
    done = done || function () {};
    if (!peerOk() || PEER.scanning) { done(); return; }
    if (!force && Date.now() - (load('peerScanAt.' + acctBase(), 0) || 0) < 6 * 3600000 && peers().length) { done(); return; }
    PEER.scanning = true;
    linkInfo().then(function (info) {
      var m = /^https?:\/\/(\d+\.\d+\.\d+)\.(\d+)/.exec((info && info.urls && info.urls[0]) || '');
      if (!m) { PEER.scanning = false; done(); return; }
      var key = homeKey(), found = [], next = 1, running = 0;
      var step = function () {
        while (running < 24 && next <= 254) {
          var n = next++; if (String(n) === m[2]) continue;
          running++;
          (function (ip) {
            fetchJson('http://' + ip + ':17862/api/now?k=' + key, 1500).then(function (d) { if (d && d.items) found.push({ ip: ip, name: d.tv || '' }); }, function () {})
              .then(function () { running--; if (next > 254 && !running) finish(); else step(); });
          })(m[1] + '.' + n);
        }
      };
      var finish = function () {
        save('peers.' + acctBase(), found.slice(0, 8)); save('peerScanAt.' + acctBase(), Date.now());
        PEER.scanning = false; done(found);
      };
      step();
    });
  }
  function peerRows(rows) {
    if (!peerOk() || !S.profile || isGuest()) return;
    nowPush(true);
    var show = function () {
      var key = homeKey(), mine = resumes(), missed = 0, list = peers();
      list.forEach(function (pr, n) {
        fetchJson('http://' + pr.ip + ':17862/api/now?k=' + key, 4000).then(function (d) {
          var items = arr(d && d.items).filter(function (it) {
            if (!it || !it.e || !(it.p === S.profile.id || it.pn === S.profile.name)) return false;
            var here = mine[it.e.key]; return !here || (here.at || 0) < (it.e.at || 0);
          }).map(function (it) { return it.e; });
          if (!items.length || !document.body.contains(rows) || $('#sPeer' + n)) return;
          var name = (d && d.tv) || pr.name || arOr('the other TV', 'التلفزيون الآخر'), l = 'hPeer' + n;
          S.lists[l] = items;
          var html = '<section class="hrow" id="sPeer' + n + '"><h2>' + esc(arOr('Continue from ', 'أكمل من ') + name) + '</h2><div class="hscroll">' +
            items.map(function (c, i) { return contCard(c, i, l); }).join('') + '</div></section>';
          var first = rows.querySelector('.hrow');
          if (first) first.insertAdjacentHTML('afterend', html); else rows.insertAdjacentHTML('afterbegin', html);
        }, function () { if (++missed === list.length) save('peerScanAt.' + acctBase(), 0); });   // a TV moved: look again next time
      });
    };
    peerScan(false, show);
  }
  ACT.tvName = function () {
    nameDialog(arOr('This TV\'s name', 'اسم هذا التلفزيون'), CFG.tvName || '', arOr('Save', 'حفظ'), function (v) {
      v = String(v || '').trim().slice(0, 30); if (!v) return;
      setCfg('tvName', v); nowPush(true); drawSettings();
      toast(arOr('This TV is now called ' + v, 'اسم هذا التلفزيون الآن ' + v));
    });
  };
  ACT.peerScan = function () {
    toast(arOr('Looking for your other TVs…', 'جاري البحث عن تلفزيوناتك الأخرى…'), 3000);
    nowPush(true);
    peerScan(true, function (found) {
      found = arr(found);
      toast(found.length ? arOr('Found ' + found.map(function (x) { return x.name || x.ip; }).join(', '), 'تم العثور على ' + found.map(function (x) { return x.name || x.ip; }).join('، '))
        : arOr('No other TVs found. They need ' + APP + ' open, the same account and the same Wi-Fi.', 'ما لقينا تلفزيونات ثانية. لازم يكون ' + APP + ' مفتوح عليها وبنفس الحساب والشبكة.'), 5000);
      drawSettings();
    });
  };
  function peerSettingsHTML() {
    if (!peerOk()) return '';
    var list = peers();
    return '<div class="f grow act" tabindex="0" data-act="tvName"><span class="k" style="color:inherit">' + esc(arOr('This TV\'s name', 'اسم هذا التلفزيون')) + '</span><span class="v">' + esc(tvName()) + '</span></div>' +
      '<div class="f grow act" tabindex="0" data-act="peerScan"><span class="k" style="color:inherit">' + esc(arOr('Your other TVs', 'تلفزيوناتك الأخرى')) + '<small>' +
      esc(list.length ? list.map(function (x) { return x.name || x.ip; }).join(arOr(', ', '، ')) : arOr('None found yet. Press to look again.', 'ما لقينا شي للحين. اضغط للبحث مرة ثانية.')) + '</small></span></div>';
  }
  /* ---------- Google account backup ----------
     The TV connects to a Google account once (google.com/device + a short code on a phone). After that a copy of every
     profile (lists, history, Continue Watching, settings; never the provider sign-in) is kept as one small file in the
     app's own hidden folder in that Google Drive (drive.appdata: the app can't see anything else in the Drive, and the
     file isn't shown among the person's files). Saved when the app opens and every 6 hours while it's open. A new or
     reset TV connects the same account and restores with one press (merging, never deleting).
     Needs a Google OAuth client of type "TVs and Limited Input devices": HOUSE.googleClient + HOUSE.googleSecret. */
  var GD = { tok: '', exp: 0, busy: false, poll: 0 };
  var GD_FILE = 'shashati-backup.json', GD_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  function gdOn() { return !!(HOUSE.googleClient && HOUSE.googleSecret); }
  function gdLinked() { var g = load('gdrive', null); return !!(g && g.rt); }
  function gdForm(o) { return Object.keys(o).map(function (k) { return enc(k) + '=' + enc(o[k]); }).join('&'); }
  function gdReq(method, url, body, type, auth) {
    var h = {}; if (type) h['Content-Type'] = type; if (auth) h.Authorization = 'Bearer ' + auth;
    return fetch(url, { method: method, headers: h, body: body }).then(function (r) {
      return r.text().then(function (t) { var j = null; try { j = JSON.parse(t); } catch (e) {} if (!r.ok) { var e2 = err('gd'); e2.status = r.status; e2.j = j; throw e2; } return j; });
    }, function () { throw err(navigator.onLine === false ? 'offline' : 'gdnet'); });
  }
  function gdAccess() {
    if (GD.tok && Date.now() < GD.exp) return Promise.resolve(GD.tok);
    var g = load('gdrive', null); if (!g || !g.rt) return Promise.reject(err('gdoff'));
    return gdReq('POST', 'https://oauth2.googleapis.com/token', gdForm({ client_id: HOUSE.googleClient, client_secret: HOUSE.googleSecret, refresh_token: g.rt, grant_type: 'refresh_token' }), 'application/x-www-form-urlencoded').then(function (j) {
      GD.tok = j.access_token; GD.exp = Date.now() + ((+j.expires_in || 3600) - 120) * 1000; return GD.tok;
    }, function (e) {
      if (e.j && e.j.error === 'invalid_grant') { save('gdrive', null); throw err('gdgone'); }
      throw e;
    });
  }
  function gdFind(tok) {
    return gdReq('GET', 'https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(id,modifiedTime,size)&q=' + enc('name = \'' + GD_FILE + '\''), null, null, tok)
      .then(function (j) { return arr(j && j.files)[0] || null; });
  }
  function gdData() {
    var d = JSON.parse(profExport()); d.tv = tvName ? tvName() : ''; d.ver = APP_VERSION; d.goneP = load('goneP.' + acctBase(), {}) || {};
    var skip = syncSkip();
    d.profiles = arr(d.profiles).filter(function (p) { return !skip[p.id]; });
    Object.keys(d.keys).forEach(function (k) { var m = /\{A\}#([A-Za-z0-9_-]+)/.exec(k); if (m && skip[m[1]]) delete d.keys[k]; });
    Object.keys(d.keys).forEach(function (k) { if (k.indexOf('#guest') >= 0) delete d.keys[k]; });
    return JSON.stringify(d);
  }
  function gdBackup(quiet) {
    if (!gdOn() || !gdLinked() || GD.busy || S.demo) return Promise.resolve(false);
    GD.busy = true;
    var body = gdData();
    return gdAccess().then(function (tok) {
      return gdFind(tok).then(function (f) {
        if (f) return gdReq('PATCH', 'https://www.googleapis.com/upload/drive/v3/files/' + f.id + '?uploadType=media', body, 'application/json', tok);
        var b = 'shashati' + Date.now();
        var multi = '--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify({ name: GD_FILE, parents: ['appDataFolder'] }) +
          '\r\n--' + b + '\r\nContent-Type: application/json\r\n\r\n' + body + '\r\n--' + b + '--';
        return gdReq('POST', 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', multi, 'multipart/related; boundary=' + b, tok);
      });
    }).then(function () {
      save('gdriveLast', { at: Date.now(), size: body.length, err: '' });
      if (!quiet) toast(arOr('Saved to your Google account', 'تم الحفظ في حساب Google'), 3000);
      return true;
    }, function (e) {
      var full = e && e.j && JSON.stringify(e.j).indexOf('storageQuotaExceeded') >= 0;
      var msg = full ? arOr('Your Google storage is full, so this backup wasn\'t saved. Nothing on the TV is affected.', 'مساحة Google ممتلئة، فما انحفظت النسخة. ما تأثر شي في التلفزيون.')
        : e && e.kind === 'gdgone' ? arOr('The Google account was disconnected. Connect it again in Settings > Profiles & Kids.', 'انفصل حساب Google. اربطه مرة ثانية من الإعدادات > الملفات والأطفال.')
          : arOr('Couldn\'t save to Google right now. It tries again later.', 'تعذّر الحفظ في Google الآن. بيحاول مرة ثانية لاحقاً.');
      var last = load('gdriveLast', {}) || {}; last.err = msg; save('gdriveLast', last);
      if (!quiet || full || (e && e.kind === 'gdgone')) toast(msg, 6000);
      return false;
    }).then(function (ok) { GD.busy = false; if (S.view === 'settings' && S.setSec === 'profiles') drawSettings(); return ok; });
  }
  // Saved when the app opens (if the last copy is over an hour old) and every 6 hours while it's open.
  function gdAuto() {
    if (!gdOn() || !gdLinked() || isGuest()) return;
    var last = (load('gdriveLast', {}) || {}).at || 0;
    setTimeout(function () { gdSync(Date.now() - last > 6 * 3600000); }, 4000);
    clearInterval(GD.auto); GD.auto = setInterval(function () { if (!isGuest() && !document.hidden) gdSync(false); }, 3 * 60000);
  }
  function gdRestore(f, tok) {
    return gdReq('GET', 'https://www.googleapis.com/drive/v3/files/' + f.id + '?alt=media', null, null, tok).then(function (d) {
      if (!d || !d.profiles) throw err('none');
      confirmBox(arOr('Restore from your Google account?', 'استرجاع من حساب Google؟'),
        arOr(d.profiles.length + ' profiles saved ' + new Date(Date.parse(f.modifiedTime) || d.at).toLocaleString(LOCALE, { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) + (d.tv ? ' from ' + d.tv : '') + '. Nothing on this TV is deleted: profiles with the same name are combined.',
          d.profiles.length + ' ملفات محفوظة ' + new Date(Date.parse(f.modifiedTime) || d.at).toLocaleString(LOCALE, { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) + (d.tv ? ' من ' + d.tv : '') + '. ما ينحذف شي من هذا التلفزيون: الملفات بنفس الاسم تندمج.'),
        arOr('Restore', 'استرجاع'), function () {
          var r = profImport(d);
          toast(arOr('Restored: ' + r.added + ' added, ' + r.merged + ' combined', 'تم الاسترجاع: أضيف ' + r.added + '، ودُمج ' + r.merged), 5000);
          setTimeout(function () { ACT.switchProfile(); }, 1200);
        });
    });
  }
  ACT.gdRestore = function () {
    toast(arOr('Looking in your Google account…', 'جاري البحث في حساب Google…'), 3000);
    gdAccess().then(function (tok) {
      return gdFind(tok).then(function (f) {
        if (!f) { toast(arOr('There\'s no saved copy in this Google account yet.', 'ما فيه نسخة محفوظة في حساب Google هذا للحين.'), 5000); return; }
        return gdRestore(f, tok);
      });
    }).catch(function () { toast(arOr('Couldn\'t reach your Google account. Check the internet and try again.', 'تعذّر الوصول لحساب Google. تأكد من الإنترنت وحاول مرة ثانية.'), 5000); });
  };
  ACT.gdBackupNow = function () { toast(arOr('Syncing with your Google account…', 'جاري المزامنة مع حساب Google…'), 2500); gdSync(true).then(function () { var l = load('gdriveLast', {}) || {}; if (!l.err) toast(arOr('Up to date', 'كل شي محدّث'), 3000); }); };
  ACT.gdOff = function () {
    confirmBox(arOr('Disconnect your Google account?', 'فصل حساب Google؟'), arOr('This TV stops saving a copy. The copy already in your Google account stays there.', 'هذا التلفزيون يوقف حفظ النسخ. والنسخة الموجودة في حساب Google تبقى.'), arOr('Disconnect', 'فصل'), function () {
      var g = load('gdrive', null);
      if (g && g.rt) { try { fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: gdForm({ token: g.rt }) }).catch(function () {}); } catch (e) {} }
      save('gdrive', null); save('gdriveLast', null); GD.tok = ''; clearInterval(GD.auto); drawSettings();
    }, true);
  };
  // Connecting: Google shows a short code for this TV; the person types it at google.com/device on a phone.
  ACT.gdConnect = function () {
    if (!gdOn()) return;
    clearTimeout(GD.poll);
    openModal('<button class="f mclose" data-act="closeModal" aria-label="Close" style="position:absolute">' + ICON.close + '</button><div class="mbody move-box gd-box" style="padding-top:2.6rem"><h2>' + esc(arOr('Connect your Google account', 'اربط حساب Google')) + '</h2><div id="gdInfo" class="loading">' + esc(arOr('Asking Google for a code…', 'جاري طلب رمز من Google…')) + '</div></div>');
    gdReq('POST', 'https://oauth2.googleapis.com/device/code', gdForm({ client_id: HOUSE.googleClient, scope: GD_SCOPE }), 'application/x-www-form-urlencoded').then(function (j) {
      var box = $('#gdInfo'); if (!box) return;
      box.className = '';
      box.innerHTML = '<p>' + esc(arOr('On your phone or computer, go to', 'من جوالك أو كمبيوترك ادخل على')) + '</p><div class="move-code gd-code"><div><small>' + esc(arOr('Website', 'الموقع')) + '</small><b>' + esc(String(j.verification_url || 'google.com/device').replace(/^https?:\/\/(www\.)?/, '')) + '</b></div>' +
        '<div><small>' + esc(arOr('Code', 'الرمز')) + '</small><b>' + esc(j.user_code) + '</b></div></div>' +
        '<p class="move-note">' + esc(arOr('Sign in, type the code and allow ' + APP + '. It can only use its own hidden folder in your Drive: it can\'t see your files. This page updates by itself.', 'سجّل الدخول واكتب الرمز واسمح لـ' + APP_AR + '. يستخدم مجلده المخفي في Drive فقط، وما يقدر يشوف ملفاتك. هذي الصفحة تتحدث بنفسها.')) + '</p>';
      var wait = Math.max(5, +j.interval || 5) * 1000, until = Date.now() + (+j.expires_in || 1800) * 1000;
      var poll = function () {
        if ($('#modal').hidden || !$('#gdInfo')) return;
        if (Date.now() > until) { $('#gdInfo').innerHTML = '<p>' + esc(arOr('The code ran out. Close this and try again.', 'انتهت صلاحية الرمز. سكّر وحاول مرة ثانية.')) + '</p>'; return; }
        gdReq('POST', 'https://oauth2.googleapis.com/token', gdForm({ client_id: HOUSE.googleClient, client_secret: HOUSE.googleSecret, device_code: j.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }), 'application/x-www-form-urlencoded').then(function (t) {
          save('gdrive', { rt: t.refresh_token, at: Date.now() });
          GD.tok = t.access_token; GD.exp = Date.now() + ((+t.expires_in || 3600) - 120) * 1000;
          closeModal(); drawSettings(); gdAuto();
          // A copy already there (another TV, or this one before a reset): offer it first. Otherwise save one now.
          gdFind(GD.tok).then(function (f) {
            if (f) gdRestore(f, GD.tok); else gdBackup(false);
          }, function () { gdBackup(false); });
          toast(arOr('Google account connected', 'تم ربط حساب Google'), 3000);
        }, function (e) {
          var code = e && e.j && e.j.error;
          if (code === 'authorization_pending' || code === 'slow_down' || (e && e.kind === 'gdnet')) { if (code === 'slow_down') wait += 5000; GD.poll = setTimeout(poll, wait); return; }
          var box2 = $('#gdInfo'); if (box2) box2.innerHTML = '<p>' + esc(code === 'access_denied' ? arOr('Google says access wasn\'t allowed. Close this and try again if that was a mistake.', 'Google يقول إنك ما سمحت. سكّر وحاول مرة ثانية إذا كان بالغلط.') : arOr('Couldn\'t connect. Close this and try again.', 'تعذّر الربط. سكّر وحاول مرة ثانية.')) + '</p>';
        });
      };
      GD.poll = setTimeout(poll, wait);
    }, function () { var box = $('#gdInfo'); if (box) box.textContent = arOr('Couldn\'t reach Google. Check the internet and try again.', 'تعذّر الوصول إلى Google. تأكد من الإنترنت وحاول مرة ثانية.'); });
  };
  /* ---------- Sync between TVs through the Google account ----------
     Every TV connected to the same Google account keeps the one file in step: it downloads it, merges it into its own
     data, and uploads the result when it has changes of its own. Watch in the majlis and the living room has it a few
     minutes later (checks when the app opens and every 3 minutes). Merging, item by item:
       Continue Watching and history: the newer entry wins; something finished or removed on one TV ("gone.<acct>",
       with the time) is removed on the others unless it was watched again later.
       My List: combined; a title removed on one TV is removed everywhere unless it was added again later.
       Profile settings: the TV that changed them last wins (profile._at). */
  function goneMark(kind, key, on) {
    var k = 'gone.' + acct(), g = load(k, {}) || {};
    if (!on && !g[kind + ':' + key]) return;
    if (on) g[kind + ':' + key] = Date.now(); else delete g[kind + ':' + key];
    var ks = Object.keys(g); if (ks.length > 600) ks.sort(function (a, b) { return g[a] - g[b]; }).slice(0, ks.length - 600).forEach(function (x) { delete g[x]; });
    save(k, g); syncDirty();
  }
  // Profiles this TV keeps to itself (a friend's profile in the majlis, say): never sent, and copies from other TVs ignored.
  function syncSkip() { return load('syncSkip.' + acctBase(), {}) || {}; }
  ACT.syncProf = function (el) {
    var id = el.getAttribute('data-id'), s = syncSkip();
    if (s[id]) delete s[id]; else s[id] = 1;
    save('syncSkip.' + acctBase(), s); save('gdDirty', Date.now());
    $('.switch', el).classList.toggle('on', !s[id]); var sm = $('small', el); if (sm) sm.textContent = s[id] ? arOr('This TV only', 'هذا التلفزيون فقط') : arOr('On your other TVs too', 'في تلفزيوناتك الثانية بعد');
    var p = getProfiles().filter(function (x) { return x.id === id; })[0], n = p ? p.name : '';
    toast(s[id] ? arOr(n + ' stays on this TV only', n + ' يبقى في هذا التلفزيون فقط') : arOr(n + ' syncs with your other TVs', n + ' يتزامن مع تلفزيوناتك الثانية'), 3500);
  };
  function syncDirty() { if (gdOn() && gdLinked()) save('gdDirty', Date.now()); }
  // Merge a copy from another TV into this one (see above). Returns true when anything here changed.
  function syncImport(d) {
    SYNC_IN = true;
    try { return syncImport2(d); } finally { SYNC_IN = false; }
  }
  function syncImport2(d) {
    var base = acctBase(), mine = getProfiles(), idMap = {}, changed = false;
    // Profiles deleted on any TV stay deleted (unless edited again afterwards).
    var gp = load('goneP.' + base, {}) || {}, gp0 = JSON.stringify(gp);
    Object.keys((d && d.goneP) || {}).forEach(function (id) { if (!gp[id] || d.goneP[id] > gp[id]) gp[id] = d.goneP[id]; });
    if (JSON.stringify(gp) !== gp0) save('goneP.' + base, gp);
    mine = mine.filter(function (p) { return !(gp[p.id] && gp[p.id] >= (p._at || 0) && !(S.profile && S.profile.id === p.id)); });
    var before = JSON.stringify(getProfiles());
    arr(d && d.profiles).forEach(function (p) {
      if (!p || !p.id || p.guest || (gp[p.id] && gp[p.id] >= (p._at || 0)) || syncSkip()[p.id]) return;
      var nm = String(p.name || '').trim().toLowerCase();
      var same = mine.filter(function (x) { return x.id === p.id; })[0] || mine.filter(function (x) { return String(x.name || '').trim().toLowerCase() === nm; })[0];
      if (same) { if ((p._at || 0) > (same._at || 0)) Object.keys(p).forEach(function (k) { if (k !== 'id') same[k] = p[k]; }); idMap[p.id] = same.id; }
      else if (mine.length < 10) { var c = JSON.parse(JSON.stringify(p)); mine.push(c); idMap[p.id] = c.id; }
    });
    if (JSON.stringify(mine) !== before) { save(pkey(), mine); changed = true; }
    var keys = (d && d.keys) || {}, touched = {};
    // Removals first, so they can be applied to everything else.
    Object.keys(keys).forEach(function (k0) {
      var m = /^gone\.\{A\}#([A-Za-z0-9_-]+)$/.exec(k0); if (!m || !idMap[m[1]]) return;
      var k = 'gone.' + base + '#' + idMap[m[1]], g = load(k, {}) || {}, r = {}; try { r = JSON.parse(keys[k0]) || {}; } catch (e) {}
      var c0 = JSON.stringify(g); Object.keys(r).forEach(function (x) { if (!g[x] || r[x] > g[x]) g[x] = r[x]; });
      if (JSON.stringify(g) !== c0) { save(k, g); changed = true; }
    });
    Object.keys(keys).forEach(function (k0) {
      var m = /\{A\}#([A-Za-z0-9_-]+)/.exec(k0); if (!m || !idMap[m[1]] || /^gone\./.test(k0)) return;
      var k = k0.replace('{A}#' + m[1], base + '#' + idMap[m[1]]), have = null;
      try { have = localStorage.getItem('iptv.' + k); } catch (e) {}
      var v = have ? profMergeVal(have, keys[k0]) : keys[k0];
      if (v !== have) { try { save(k, JSON.parse(v)); changed = true; touched[k] = 1; } catch (e) {} }
    });
    // Apply removals and tidy: Continue Watching (newest 40) and My List (one per title).
    mine.forEach(function (p) {
      var g = load('gone.' + base + '#' + p.id, {}) || {};
      var rk = 'resume.' + base + '#' + p.id, r = load(rk, null);
      if (r) {
        var c1 = JSON.stringify(r);
        Object.keys(r).forEach(function (x) { if (g['r:' + x] && g['r:' + x] >= ((r[x] && r[x].at) || 0)) delete r[x]; });
        Object.keys(r).sort(function (a, b) { return (r[b].at || 0) - (r[a].at || 0); }).slice(40).forEach(function (x) { delete r[x]; });
        if (JSON.stringify(r) !== c1) { save(rk, r); changed = true; }
      }
      var fk = 'fav.' + base + '#' + p.id, f = load(fk, null);
      if (f) {
        var c2 = JSON.stringify(f), by = {};
        f.forEach(function (x) { if (!x || !x.key) return; var o = by[x.key]; if (!o || (x.at || 0) > (o.at || 0)) by[x.key] = x; });
        var out = [], seen = {};
        f.forEach(function (x) { if (!x || !x.key || seen[x.key]) return; seen[x.key] = 1; var y = by[x.key]; if (!(g['f:' + x.key] && g['f:' + x.key] >= (y.at || 0))) out.push(y); });
        if (JSON.stringify(out) !== c2) { save(fk, out); changed = true; }
      }
    });
    return changed;
  }
  // One round: download, merge, upload if this TV has changes of its own (or the file isn't there yet).
  function gdSync(force) {
    if (!gdOn() || !gdLinked() || GD.busy || S.demo || isGuest()) return Promise.resolve(false);
    GD.busy = true;
    var changed = false;
    return gdAccess().then(function (tok) {
      return gdFind(tok).then(function (f) {
        var pull = f && f.modifiedTime !== load('gdSeen', '') ? gdReq('GET', 'https://www.googleapis.com/drive/v3/files/' + f.id + '?alt=media', null, null, tok).then(function (d) { changed = syncImport(d); }) : Promise.resolve();
        return pull.then(function () {
          if (f && !force && !load('gdDirty', 0)) { save('gdSeen', f.modifiedTime); return null; }
          var body = gdData();
          var up = f ? gdReq('PATCH', 'https://www.googleapis.com/upload/drive/v3/files/' + f.id + '?uploadType=media&fields=modifiedTime', body, 'application/json', tok)
            : (function () {
              var b = 'shashati' + Date.now();
              var multi = '--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify({ name: GD_FILE, parents: ['appDataFolder'] }) +
                '\r\n--' + b + '\r\nContent-Type: application/json\r\n\r\n' + body + '\r\n--' + b + '--';
              return gdReq('POST', 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=modifiedTime', multi, 'multipart/related; boundary=' + b, tok);
            })();
          return up.then(function (j) { save('gdDirty', 0); if (j && j.modifiedTime) save('gdSeen', j.modifiedTime); save('gdriveLast', { at: Date.now(), size: body.length, err: '' }); });
        });
      });
    }).then(function () {
      GD.busy = false;
      // Something new from another TV: Home shows it straight away (only if nobody has started moving around yet).
      if (changed && S.view === 'home' && player.hidden && $('#modal').hidden) {
        var ae = document.activeElement; if (!ae || ae === document.body || ae.classList.contains('navb')) go('home');
      }
      if (S.view === 'settings' && S.setSec === 'profiles') drawSettings();
      return changed;
    }, function (e) {
      GD.busy = false;
      var full = e && e.j && JSON.stringify(e.j).indexOf('storageQuotaExceeded') >= 0;
      var msg = full ? arOr('Your Google storage is full, so this copy wasn\'t saved. Nothing on the TV is affected.', 'مساحة Google ممتلئة، فما انحفظت النسخة. ما تأثر شي في التلفزيون.')
        : e && e.kind === 'gdgone' ? arOr('The Google account was disconnected. Connect it again in Settings > Profiles & Kids.', 'انفصل حساب Google. اربطه مرة ثانية من الإعدادات > الملفات والأطفال.')
          : arOr('Couldn\'t reach Google right now. It tries again in a few minutes.', 'تعذّر الوصول إلى Google الآن. بيحاول مرة ثانية بعد دقائق.');
      var last = load('gdriveLast', {}) || {}; last.err = msg; save('gdriveLast', last);
      if (force || full || (e && e.kind === 'gdgone')) toast(msg, 6000);
      return false;
    });
  }
  function gdSettingsHTML() {
    if (!gdOn() || isGuest()) return '';
    var last = load('gdriveLast', null) || {};
    var when = last.at ? new Date(last.at).toLocaleString(LOCALE, { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : '';
    return '<div class="gtitle">' + esc(arOr('Google account backup', 'نسخة في حساب Google')) + '</div><div class="group">' + (gdLinked()
      ? '<div class="f grow act" tabindex="0" data-act="gdBackupNow"><span class="k" style="color:inherit">' + esc(arOr('Sync Now', 'زامن الآن')) + '<small>' + esc(last.err ? last.err : (when ? arOr('Last synced ' + when + ' · ', 'آخر مزامنة ' + when + ' · ') : '') + arOr('Your TVs on this Google account stay in step by themselves, a few minutes apart', 'تلفزيوناتك على حساب Google هذا تتزامن بنفسها، بفارق دقائق')) + '</small></span></div>' +
        '<div class="f grow act" tabindex="0" data-act="gdRestore">' + esc(arOr('Restore from Google', 'استرجاع من Google')) + '</div>' +
        '</div><div class="gtitle">' + esc(arOr('Profiles to sync', 'الملفات اللي تتزامن')) + '</div><div class="group">' + getProfiles().map(function (p) {
          var on = !syncSkip()[p.id];
          return '<div class="f grow tog" tabindex="0" data-act="syncProf" data-id="' + esc(p.id) + '"><span class="k" style="color:inherit"><b>' + esc(p.name) + '</b><small>' + esc(on ? arOr('On your other TVs too', 'في تلفزيوناتك الثانية بعد') : arOr('This TV only', 'هذا التلفزيون فقط')) + '</small></span><span class="switch' + (on ? ' on' : '') + '"></span></div>';
        }).join('') + '</div><div class="group">' +
        '<div class="f grow act" tabindex="0" data-act="gdOff">' + esc(arOr('Disconnect Google Account', 'فصل حساب Google')) + '</div>'
      : '<div class="f grow act" tabindex="0" data-act="gdConnect"><span class="k" style="color:inherit">' + esc(arOr('Connect Google Account', 'اربط حساب Google')) + '<small>' + esc(arOr('Keeps a copy of your profiles, lists and history in your Google account, so a new or reset TV can get them back. Your provider sign-in is never included.', 'يحفظ نسخة من ملفاتك وقوائمك وسجلك في حساب Google، عشان أي تلفزيون جديد أو بعد الفرمتة يرجعها. بيانات دخول مزوّد الخدمة ما تنحفظ أبداً.')) + '</small></span></div>') + '</div>';
  }
  function drawSettings() {
    var b = $('#setBody'); if (!b) return;
    var ui = (S.info && S.info.user_info) || {}, d = daysLeft(), h = '';
    var sec = S.setSec;
    if (sec === 'look') {
      var pr = profPrefs();
      h = '<h2>Appearance</h2><p class="set-sub">Personalize your viewing experience</p><h3 class="set-h3">Interface theme</h3><div class="themes">' + (isKids() ? KIDS_THEMES : THEMES).map(function (t) {
        return '<button class="f theme' + (t[0] === pr.theme ? ' on' : '') + '" data-act="setTheme" data-t="' + t[0] + '"><span class="th-prev th-' + t[0] + '" style="background:' + t[3] + '"><i style="background:' + t[4] + '"></i><i style="background:' + t[4] + ';opacity:.5"></i><i style="background:#ffffff22"></i>' +
          '<img class="th-bird" src="icon.png" alt="" style="filter:' + (t[5] ? markFilter(t[5]) : 'none') + ' !important"></span>' +
          '<b>' + esc(t[1]) + '</b><small>' + esc(t[2]) + '</small></button>';
      }).join('') + '</div>' +
        '<div class="gtitle">' + arOr('Easy view', 'العرض السهل') + '</div><div class="group">' + toggleRow('easy', arOr('Easy view', 'العرض السهل'), arOr('Bigger text and fewer buttons, with Play always first. Made for anyone who wants things simple. Only for this profile.', 'خط أكبر وأزرار أقل، وزر التشغيل دائماً أولاً. لمن يحب البساطة. لهذا الملف فقط.')) + '</div>' +
        '<div class="gfoot">The logo and the bar in the name change colour with the look. Every profile has its own look; this one is <b>' + esc(S.profile.name) + '</b>\'s.</div>';
    } else if (sec === 'language') {
      h = '<h2>Language</h2><div class="group">' + langRow('en', 'English') + langRow('ar', 'العربية', 'Arabic, with the layout flipped right-to-left') + '</div>' +
        '<div class="gtitle">' + arOr('How Arabic speaks to you', 'كيف تخاطبك العربية') + '</div><div class="group">' + choiceRow('gender', 'm', arOr('As a man', 'بصيغة المذكر'), arG('For example: اضغط، اختر، أنت', 'مثل: اضغط، اختر، أنت', 'مثل: اضغط، اختر، أنت')) +
        choiceRow('gender', 'f', arOr('As a woman', 'بصيغة المؤنث'), arOr('For example: اضغطي، اختاري، أنتِ', 'مثل: اضغطي، اختاري، أنتِ')) + '</div>' +
        '<div class="gfoot">' + arOr('Only for <b>' + esc(S.profile.name) + '</b>. Other profiles keep their own settings.', 'لـ<b>' + esc(S.profile.name) + '</b> فقط. كل ملف يحتفظ بإعداداته.') + '</div>';
    } else if (sec === 'display') {
      h = '<h2>Display &amp; Performance</h2><div class="gtitle">Opening</div><div class="group">' + toggleRow('intro', 'Intro animation and sound', 'Plays the ' + APP + ' intro when the app opens (a playful one after a kids profile was used).') + '</div>' +
        '<div class="gtitle">Performance</div><div class="group">' +
        choiceRow('perf', 'auto', 'Automatic (recommended)', 'Picks the best mode for this ' + (IS_TV ? 'TV' : 'device') + (WEAK ? '. This device looks low-powered, so Light mode is being used.' : IS_TV ? '. On LG TVs that\'s TV mode.' : '.')) +
        choiceRow('perf', 'tv', 'TV', 'Quick focus zoom without blur, glass or heavy shadows. Made for smart TVs.') +
        choiceRow('perf', 'high', 'High quality', 'All animations, blur and effects. Best for PCs.') +
        choiceRow('perf', 'smooth', 'Smooth', 'Gentler, shorter animations. Good if movement feels jumpy.') +
        choiceRow('perf', 'lite', 'Light (for budget TVs)', 'Turns off heavy effects and loads less at once, so older or cheaper TVs stay fast.') + '</div>' +
        (IS_PC ? '<div class="gtitle">Window layout</div><div class="group">' +
          choiceRow('pcLayout', 'wide', 'Wide (normal)', 'The usual side-by-side layout, best for a normal monitor.') +
          choiceRow('pcLayout', 'tall', 'Tall (portrait)', 'A phone-shaped layout for a tall, narrow window \u2014 good for a vertical monitor or a window tucked to the side.') +
          '</div><div class="gfoot">The layout follows the window shape, so you can also just drag the window tall and it will switch on its own.</div>' : '') +
        '<div class="gtitle">Controls</div><div class="group"><div class="grow" style="padding:1rem 1.3rem;line-height:1.6;color:var(--text2)">' +
        'Works with any TV remote (arrows, OK, Back, play/pause, channel up/down and number keys), the LG Magic Remote pointer, a mouse, a keyboard, a game controller, or your phone (Phone &amp; Remote). ' +
        'Keyboard: arrows move, Enter selects, Esc or Backspace goes back' + (IS_PC ? ', F is full screen' : '') + '.</div></div>';
    } else if (sec === 'account') {
      var both = S.formats.indexOf('m3u8') >= 0 && S.formats.indexOf('ts') >= 0;
      h = '<h2>Account</h2>' + daysBanner().replace('class="banner', 'style="margin:0 0 1rem" class="banner') +
        '<div class="gtitle">Subscription</div><div class="group">' +
        '<div class="grow"><span class="k">Time left</span><span class="v ' + daysClass(d) + '">' + esc(daysText(d)) + '</span></div>' +
        kv('Ends on', expDate()) + kv('Status', ui.status || '—') +         kv('Username', S.demo ? 'Demo' : S.user) + kv('Server', S.demo ? '—' : S.server) + '</div>' +
        '<div class="gtitle">Live TV Picture</div><div class="group">' +
        (both ? fmtRow('m3u8', 'Standard (recommended)') + fmtRow('ts', 'Alternative (try if channels stutter)') : kv('Format', S.formats.join(', ') || 'm3u8')) + '</div>' +
        '<div class="gfoot">If a channel won\'t start, the player automatically tries the other option first.</div>' +
        '<div class="group" style="margin-top:1.4rem"><div class="f grow act" tabindex="0" data-act="reload">Refresh Channels &amp; Library</div>' +
        '<div class="f grow danger" tabindex="0" data-act="signOut">Sign Out</div></div>';
    } else if (sec === 'profiles') {
      h = '<h2>Profiles &amp; Kids</h2><div class="group"><div class="grow"><span class="k">Watching as</span><span class="v">' + esc(S.profile.name) + (isKids() ? ' (Kids)' : '') + '</span></div>' +
        '<div class="f grow act" tabindex="0" data-act="switchProfile">Switch Profile</div>' +
        (isKids() ? '' : '<div class="f grow act" tabindex="0" data-act="manageProfiles">Manage Profiles</div>') + '</div>' +
        '<div class="group" style="margin-top:1rem"><div class="f grow act" tabindex="0" data-act="yrOpen" data-y="' + (yrYear() || new Date().getFullYear()) + '">' + arOr('Your Year on ' + APP, 'سنتك في ' + APP_AR) + '</div></div>' +
        (isKids() || !(HAS_LINK && !IS_PC) ? '' : '<div class="gtitle">' + arOr('Other TVs', 'أجهزة أخرى') + '</div><div class="group"><div class="f grow act" tabindex="0" data-act="profSend">' + arOr('Copy Profiles to Another TV', 'نسخ الملفات إلى تلفزيون آخر') + '</div>' +
          '<div class="f grow act" tabindex="0" data-act="profGet">' + arOr('Get Profiles from Another TV', 'جلب الملفات من تلفزيون آخر') + '</div>' + peerSettingsHTML() + '</div>') + gdSettingsHTML() +
        '<div class="gfoot">In <b>Manage Profiles</b> you can make any profile a <b>Kids profile</b> (only children\'s categories are shown) and add a <b>4-number PIN</b> so only people who know it can open that profile.</div>';
    } else if (sec === 'playback') {
      h = '<h2>Playback</h2><div class="group">' + toggleRow('skipIntro', 'Skip Intro button', 'Shows "Skip Intro" at the start of episodes.') +
        toggleRow('autoNext', 'Play next episode automatically', 'Counts down from 10 at the end of an episode.') +
        toggleRow('epSpoilers', 'Show pictures of episodes I haven\'t watched', 'Off: those episodes show the show\'s background instead, because episode pictures can give away what happens.') + '</div>' +
        '<div class="gtitle">Intro length</div><div class="group">' + choiceRow('introLen', 60, '1 minute') + choiceRow('introLen', 90, '1½ minutes (most shows)') + choiceRow('introLen', 120, '2 minutes') + '</div>' +
        '<div class="gfoot">"Skip Intro" jumps to this point. TV providers don\'t mark where intros end, so pick what suits the shows you watch.</div>';
    } else if (sec === 'prayer') {
      h = praySettingsHTML();
    } else if (sec === 'sports') {
      var rc = Object.keys(reminders()).length;
      h = '<h2>Sports &amp; Notifications</h2>' +
        '<div class="gtitle">' + arOr('Your teams', 'فرقك') + '</div><div class="group">' + toggleRow('matchDay', arOr('Match day mode', 'وضع يوم المباراة'), arOr('On days your teams play, Home opens with the match: a countdown, then the live minute, and a button for the right channel. A note pops up at kick-off.', 'في أيام مباريات فرقك تبدأ الرئيسية بالمباراة: عد تنازلي ثم الدقيقة المباشرة وزر للقناة الصحيحة. ويظهر تنبيه عند بداية المباراة.')) +
        toggleRow('goalParty', arOr('Goal celebration', 'احتفال الهدف'), arOr('When your team scores: the movie or episode pauses, confetti falls and the stadium roars. Live TV keeps playing. Never for a match whose score is hidden.', 'إذا سجل فريقك: يتوقف الفيلم أو الحلقة، وتنزل قصاصات الاحتفال ويهتف الملعب. البث المباشر يستمر. ولا يحدث لمباراة نتيجتها مخفية.')) + '</div>' +
        '<div class="gtitle">' + arOr('Spoiler shield', 'حماية من حرق النتائج') + '</div><div class="group">' + toggleRow('spShield', arOr('Hide my teams\' scores until I show them', 'أخفِ نتائج فرقي حتى أظهرها'), arOr('Scores of the teams you follow stay hidden on the Sports page, in the match panel and in goal alerts. Any match can also be hidden by itself from its panel (Hide score), and watching a replay hides that match automatically.', 'نتائج الفرق التي تتابعها تبقى مخفية في صفحة الرياضة ولوحة المباراة وتنبيهات الأهداف. ويمكن إخفاء أي مباراة لوحدها من لوحتها (أخفِ النتيجة)، ومشاهدة إعادة مباراة تخفي نتيجتها تلقائياً.')) + '</div>' +
        '<div class="gtitle">Notifications</div><div class="group">' + toggleRow('notify', 'Match reminders', 'A notification pops up 10 minutes before kick-off and at kick-off, even while you\'re watching.') +
        kv('Reminders set', rc ? rc + (rc === 1 ? ' match' : ' matches') : 'None') +
        (rc ? '<div class="f grow danger" tabindex="0" data-act="clearReminders">Clear All Reminders</div>' : '') + '</div>' +
        '<div class="gtitle">League channels</div><div class="group">' + SP_LEAGUES.map(function (l) {
          var custom = load('leagueTv', {})[l[0]];
          return '<label class="grow inp"><span class="k">' + esc(l[1]) + '</span><input class="f lgtv" data-lg="' + l[0] + '" spellcheck="false" autocomplete="off" placeholder="' +
            esc((LEAGUE_TV[l[0]] || ['Unknown']).join(', ')) + '" value="' + esc(custom || '') + '"></label>';
        }).join('') + '</div>' +
        '<div class="gfoot">Which channel each league is on. Leave empty to use the usual broadcaster (shown in grey). If your provider names a channel differently, type part of its name, for example <b>Thmanyah</b>, <b>beIN</b> or <b>SSC</b>. Separate several with commas.</div>';
    } else if (sec === 'personal') {
      // "Change your mind" (spec §2.5): every first-time-setup answer, changeable here; turning a feature off keeps its setup.
      var ap = CFG.audioPref || {}, nm = function (v) { return arOr((AUDIO_CHOICES.filter(function (o) { return o[0] === (v || 'any'); })[0] || AUDIO_CHOICES[3])[1], { original: 'الصوت الأصلي', en: 'الإنجليزية', ar: 'العربية', any: 'لا يهم' }[v || 'any']); };
      var tri = function (k, label, sub) {
        var cur = CFG[k] || (k === 'extAudio' ? 'on' : 'later');
        return '<div class="gtitle">' + esc(label) + '</div><div class="group">' + [['on', arOr('On', 'مفعّل')], ['off', arOr('Off', 'متوقف')], ['later', arOr('Decide later', 'أقرر لاحقاً')]].map(function (o) {
          return '<div class="f grow" tabindex="0" data-act="pzSet" data-k="' + k + '" data-v="' + o[0] + '"><span class="k" style="color:inherit"><b>' + esc(o[1]) + '</b></span>' + (cur === o[0] ? '<span class="check">' + ICON.tick + '</span>' : '') + '</div>';
        }).join('') + '</div>' + (sub ? '<div class="gfoot">' + sub + '</div>' : '');
      };
      h = '<h2>Personalize Your Experience</h2>' +
        '<div class="gtitle">Preferred audio</div><div class="group">' + [['anime', 'Anime'], ['tv', 'TV shows'], ['movies', 'Movies']].map(function (c) {
          return '<div class="f grow" tabindex="0" data-act="pzAudio" data-c="' + c[0] + '"><span class="k" style="color:inherit"><b>' + esc(c[1]) + '</b><small>' + esc(arOr('Press OK to change', 'اضغط OK للتغيير')) + '</small></span><span class="v">' + esc(nm(ap[c[0]])) + '</span></div>';
        }).join('') + '</div>' +
        tri('extAudio', 'Your own dubbed audio (USB)', 'Plays dubbed audio files you\'re entitled to use from a USB stick, kept in step by <b>SmartSync</b>. Off keeps your USB matches and sync points for later.') +
        (extAudioOn() ? '<div class="group">' + kv('USB stick', dubStatus()).replace('class="v"', 'class="v" id="dubStat"') + (HAS_DUB ? '<div class="f grow act" tabindex="0" data-act="dubRescan">Look Again</div>' : '') + '</div>' +
          '<div class="gtitle">When the dub has no audio for a scene</div><div class="group">' +
          [['original', arOr('Play the original voices', 'شغّل الأصوات الأصلية')], ['silence', arOr('Stay silent', 'ابقَ صامتاً')]].map(function (o) {
            return '<div class="f grow" tabindex="0" data-act="pzSet" data-k="ssGap" data-v="' + o[0] + '"><span class="k" style="color:inherit"><b>' + esc(o[1]) + '</b></span>' + ((CFG.ssGap || 'original') === o[0] ? '<span class="check">' + ICON.tick + '</span>' : '') + '</div>';
          }).join('') + '</div>' : '') +
        tri('personal', 'Your own movies and shows (USB)', 'Adds your own authorized movies, shows and anime from a USB stick: <b>VultureMedia/Movies/Interstellar (2014).mp4</b> or <b>VultureMedia/TV Shows/Breaking Bad/Season 1/Episode 01.mkv</b> (also <b>Anime</b>). They appear with the rest of your library, with a small USB label. Nothing on the stick is ever changed or deleted.') +
        (CFG.personal === 'on' ? '<div class="group">' + kv('Your USB titles', PL.built ? PL.movies.length + ' movies · ' + PL.shows.length + ' shows' : 'Not checked yet') +
          (HAS_DUB ? '<div class="f grow act" tabindex="0" data-act="plRescan">Scan Again</div><div class="f grow act" tabindex="0" data-act="usbCheck">Check USB</div><div class="f grow act" tabindex="0" data-act="plManage">Manage Your USB Titles</div>' : '') +
          (Object.keys(load('pmHide', {})).length ? '<div class="f grow act" tabindex="0" data-act="plUnhide">Show Removed Titles Again</div>' : '') + '</div>' : '') +
        '<div class="group" style="margin-top:1.4rem"><div class="f grow act" tabindex="0" data-act="obRerun">Run Setup Again</div></div>';
      if (HAS_DUB && !DUB.lib && extAudioOn()) dubScan().then(dubStatShow);
    } else if (sec === 'dev') {
      // Developer Options: every API key, the artwork tools, and the anime Sub / Dub extras.
      var key = TM.key(), own = load('tmdbKey', ''), asOwn = load('apiSportsKey', ''), alTok = load('anilistToken', '');
      h = '<h2>Developer Options</h2><div class="gfoot" style="margin:0 0 1rem">API keys and tools. Keys typed here are saved on this ' + (IS_TV ? 'TV' : 'device') + ' only and come back after updates.</div>' +
        '<div class="gtitle">Log</div><div class="group">' + toggleRow('logOff', 'Turn off the log', 'Nothing is recorded, and the Log on the phone or laptop remote stays empty. Turn it back on when you need to report a problem.') + '</div>' +
        '<div class="gtitle">Sports (API-Sports key)</div><div class="group">' + keyStatusRow(asOwn, HOUSE.apiSports) +
        keyInput('asIn', 'API-Sports key', asOwn, HOUSE.apiSports) +
        '<div class="f grow act" tabindex="0" data-act="asSave">' + (asOwn || HOUSE.apiSports ? 'Save Key' : 'Turn On Sports') + '</div>' + (asKey() ? testBtn('as') : '') +
        (asOwn ? '<div class="f grow danger" tabindex="0" data-act="asClear">' + (HOUSE.apiSports ? 'Use Built-in Key' : 'Remove Key') + '</div>' : '') + '</div>' +
        '<div class="gfoot">' + (asKey() ? '<b>On.</b> ' : '') + 'Powers the <b>Sports</b> page (live scores), match reminders, and full club squads for profile icons. Free plan: 100 requests a day. Get a key at <b>api-sports.io</b>.</div>' +
        '<div class="gtitle">Anime Sub &amp; Dub</div><div class="group">' + kv('Your dubs on a USB stick', dubStatus()).replace('class="v"', 'class="v" id="dubStat"') +
        (HAS_DUB ? '<div class="f grow act" tabindex="0" data-act="dubRescan">Look Again</div><div class="f grow act" tabindex="0" data-act="usbCheck">Check USB</div>' : '') +
        '<label class="grow inp"><span class="k">' + (alTok ? 'Replace your AniList key' : 'Your AniList key (optional)') + '</span><input class="f" id="alIn" placeholder="' + esc(alTok ? 'Saved (••••' + alTok.slice(-4) + '). Paste a new key to replace it' : 'Not needed: AniList works without one') + '" spellcheck="false" autocomplete="off" value=""></label>' +
        '<div class="f grow act" tabindex="0" data-act="alSave">Save AniList Key</div>' + testBtn('al') +
        (alTok ? '<div class="f grow danger" tabindex="0" data-act="alClear">Remove AniList Key</div>' : '') + '</div>' +
        usbSummaryHTML() +
        '<div class="gfoot"><b>USB layout:</b> <b>VultureAudio/Anime/Death Note/Season 1/Episode 01.m4a</b> (also TV Shows and Movies; language folders such as English or Arabic inside a show work; the older <b>Vulture Dubs</b> folder still works). Then choose <b>Dub (your audio file)</b> in the player\'s Audio &amp; Subtitles panel.<br>' +
        '<b>AniList key:</b> anime names and matching use AniList\'s free public service, so no key is built in or needed. If you have your own AniList access token, it\'s used for your lookups (higher limits). It stays on this device.</div>' +
        '<div class="gtitle">Artwork (TMDB key)</div><div class="group">' + keyStatusRow(own, HOUSE.tmdb) +
        keyInput('tmdbIn', 'TMDB key', own, HOUSE.tmdb) +
        '<div class="f grow act" tabindex="0" data-act="tmdbSave">' + (key ? 'Save Key' : 'Turn On Artwork') + '</div>' + (key ? testBtn('tmdb') : '') +
        (own ? '<div class="f grow danger" tabindex="0" data-act="tmdbClear">' + (HOUSE.tmdb ? 'Use Built-in Key' : 'Turn Off Artwork') + '</div>' : '') + '</div>' +
        '<div class="gfoot">' + (key ? '<b>Artwork is on.</b> ' : '') + 'Adds posters, backgrounds, title logos, descriptions, cast photos and Top 10 trends. Get a free key at <b>themoviedb.org</b> → Settings → API. This product uses the TMDB API but is not endorsed or certified by TMDB.</div>' +
        '<div class="gtitle">IMDb ratings</div><div class="group">' + keyStatusRow(load('omdbKey', ''), HOUSE.omdb) +
        keyInput('omdbIn', 'OMDb key', load('omdbKey', ''), HOUSE.omdb) +
        '<div class="f grow act" tabindex="0" data-act="omdbSave">' + (omdbKey() ? 'Save Key' : 'Turn On IMDb Ratings') + '</div>' + (omdbKey() ? testBtn('omdb') : '') +
        (load('omdbKey', '') ? '<div class="f grow danger" tabindex="0" data-act="omdbClear">' + (HOUSE.omdb ? 'Use Built-in Key' : 'Turn Off IMDb Ratings') + '</div>' : '') + '</div>' +
        '<div class="gfoot">' + (omdbKey() ? '<b>IMDb ratings are on.</b> ' : '') + 'Shows IMDb\'s ratings on show and movie pages and in the Ratings grid, instead of TMDB\'s. IMDb has no free official API, so they come through OMDb: get a free key at <b>omdbapi.com</b> (1,000 lookups a day; each show uses one, plus one per season, once a day).</div>' +
        '<div class="gtitle">Trailers (YouTube key)</div><div class="group">' + keyStatusRow(ytOwnKey(), HOUSE.youtube) +
        keyInput('ytIn', 'YouTube Data API key', ytOwnKey(), HOUSE.youtube) +
        '<div class="f grow act" tabindex="0" data-act="ytSave">Save Key</div>' + (ytKey() ? testBtn('yt') : '') +
        (ytOwnKey() ? '<div class="f grow danger" tabindex="0" data-act="ytClear">' + (HOUSE.youtube ? 'Use Built-in Key' : 'Remove Key') + '</div>' : '') +
        (Object.keys(load('ytTrustMine', {})).length ? '<div class="f grow act" tabindex="0" data-act="ytTrustForget">Forget Channels You Trusted (' + Object.keys(load('ytTrustMine', {})).length + ')</div>' : '') +
        (Object.keys(load('trl', {})).length ? '<div class="f grow act" tabindex="0" data-act="trlForget">Forget Saved Trailers</div>' : '') + '</div>' +
        '<div class="gfoot">Trailers come first from TMDB\'s list (free, no key). With a YouTube key, <b>Find Trailer</b> can also search YouTube when TMDB has none. Nothing is searched until you press it. ' +
        'Get a free key at <b>console.cloud.google.com</b>: create a project, turn on <b>YouTube Data API v3</b>, then Credentials → Create API key, and restrict it to YouTube Data API v3 only. ' +
        'A YouTube Premium subscription doesn\'t give a key or more quota.</div>' +
        (ytKey() ? ytUsageHTML() : '') +
        '<div class="group" style="margin-top:1.4rem"><div class="f grow act" tabindex="0" data-act="clearCaches">Clear Saved Pictures &amp; Icons</div></div>' +
        '<div class="gfoot">Frees space by forgetting saved artwork, cast photos and profile-icon lists. They load again when needed.</div>' +
        '<div class="group" style="margin-top:1.4rem"><div class="f grow danger" tabindex="0" data-act="devOff">Turn Off Developer Options</div></div>' +
        '<div class="gfoot">Hides this section again (your keys stay). To bring it back, press Version in About 7 times.</div>';
      if (HAS_DUB && !DUB.lib) dubScan().then(dubStatShow);
    } else if (sec === 'phone') {
      h = '<h2>Phone &amp; Remote</h2>' + qrHTML('remote', 'Use your phone as a remote', 'Tap "Remote": arrows, OK, Back, play/pause, channel up/down, and typing for search.') +
        '<div class="gfoot" style="margin-top:1rem">The same page also lets you <b>sign in</b> (on the sign-in screen, choose "Sign In with Your Phone") and <b>send a profile picture</b> (Change icon → Your Picture). ' +
        (devNetPrompt() ? 'The first time, Windows may ask whether to allow ' + APP + ' on your network: choose <b>Allow</b> for private networks.' : '') + '</div>' +
        '<div class="gfoot"><b>Recommended:</b> on your phone\'s Remote page, scroll to <b>Your own API keys</b> and add free keys of your own (YouTube, TMDB, OMDb, API-Sports). ' +
        'The built-in keys are shared, with one daily limit for everyone; your own keys give you your own limit. Keys are tested, saved on this ' + (devIsTv() ? 'TV' : 'device') + ' only, and never shown again.</div>';
    } else if (sec === 'about') {
      h = '<h2>About</h2><div class="group">' + kv('App', '' + APP + '') +
        // Pressing Version 7 times turns on Developer Options (like a phone's "build number").
        '<div class="f grow" tabindex="0" data-act="verTap"><span class="k" style="color:inherit">Version</span><span class="v">' + esc(APP_VERSION) + '</span></div>' +
        kv('Device', devName()) +
        (IS_TV ? kv('Backup', backupText()) : '') +
        kv('Performance mode', perfName()) + '</div>' +
        '<div class="gtitle">' + arOr('Updates', 'التحديثات') + '</div><div class="group" id="updBox">' + updInner() + '</div>' +
        '<div class="gfoot">' + arOr('Updates replace only the app\u2019s software \u2014 your sign-in, profiles, history and reminders are never touched. The same update works the same way on every device.', 'التحديثات تستبدل برنامج التطبيق فقط \u2014 تسجيل دخولك وملفاتك وسجلّك وتذكيراتك لا تُمَس أبداً. ونفس التحديث يعمل بنفس الطريقة على كل جهاز.') + '</div>' +
        '<div class="gtitle">' + arOr('What\'s new', 'ما الجديد') + '</div><div class="group">' + CHANGES.map(function (c) {
          return '<div class="f grow chg" tabindex="0" data-act="chgOpen" data-v="' + esc(c[0]) + '"><span class="k" style="color:inherit"><b>' + esc(c[0]) + '</b><small>' + esc(arOr(c[1], c[2])) + '</small></span><span class="v">' + ICON.right + '</span></div>';
        }).join('') + '</div>' +
        '<div class="gfoot">Artwork and details: TMDB (not endorsed or certified by TMDB). TV characters: TVMaze. Anime: AniList. Players and sports: TheSportsDB, API-Sports and ESPN.</div>';
    }
    b.innerHTML = h;
    b.scrollTop = 0;
    if (sec === 'phone') qrFill(b);
    $$('.lgtv', b).forEach(function (inp) {
      var t = 0;
      inp.oninput = function () {
        clearTimeout(t);
        t = setTimeout(function () {
          var m = load('leagueTv', {}), v = inp.value.trim();
          if (v) m[inp.getAttribute('data-lg')] = v; else delete m[inp.getAttribute('data-lg')];
          save('leagueTv', m); toast('Saved');
        }, 600);
      };
    });
  }
  ACT.cfgToggle = function (el) {
    var k = el.getAttribute('data-k'); setSetting(k, !setting(k)); $('.switch', el).classList.toggle('on', !!setting(k));
    // Turning the log off also empties it (here and on the phone / laptop remote page).
    if (k === 'logOff') { if (CFG.logOff) LOG.lines = []; LOG.dirty = true; logPushSoon(); }
    if (k === 'easy') { easyApply(); drawSettings(); var e2 = $('[data-act="cfgToggle"][data-k="easy"]'); if (e2) e2.focus(); if (setting('easy')) setTimeout(easySuggestArabic, 400); }
  };
  ACT.cfgPick = function (el) {
    var k = el.getAttribute('data-k'), v = el.getAttribute('data-v');
    if (k === 'introLen') v = +v;
    if (setting(k) === v) return;
    setSetting(k, v);
    if (k === 'perf') { applyPerf(); toast(v === 'lite' ? 'Light mode is on' : v === 'tv' ? 'TV mode is on' : v === 'smooth' ? 'Smooth mode is on' : v === 'high' ? 'High quality is on' : 'Automatic mode is on'); }
    if (k === 'pcLayout') {
      var wasVert = document.documentElement.classList.contains('vert');
      pcResize(v === 'tall'); scale();
      // If the window couldn't actually change shape, say so instead of leaving the choice looking stuck.
      setTimeout(function () { if (document.documentElement.classList.contains('vert') === wasVert) toast(v === 'tall' ? 'Drag the window\u2019s side to make it tall \u2014 the layout follows.' : 'Drag the window wider \u2014 the layout follows.', 4000); }, 260);
    }
    drawSettings();
    var again = $('[data-act="cfgPick"][data-k="' + k + '"][data-v="' + v + '"]'); if (again) again.focus();
    if (k === 'gender') toast(v === 'f' ? arOr('Arabic will speak to this profile as a woman', 'ستخاطبك العربية بصيغة المؤنث') : arOr('Arabic will speak to this profile as a man', 'ستخاطبك العربية بصيغة المذكر'), 4000);
    if (k === 'lang') restartPrompt(v === 'ar' ? 'The app will switch to Arabic.' : 'The app will switch to English.');
  };
  function langRow(v, label, sub) {
    return '<div class="f grow" tabindex="0" data-act="setLang" data-v="' + v + '"><span class="k" style="color:inherit"><b>' + esc(label) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>' +
      (profPrefs().lang === v ? '<span class="check">' + ICON.tick + '</span>' : '') + '</div>';
  }
  ACT.setLang = function (el) {
    var v = el.getAttribute('data-v');
    if (profPrefs().lang === v) return;
    saveProfile({ lang: v }); setCfg('lang', v);
    drawSettings();
    restartPrompt(v === 'ar' ? 'This profile will switch to Arabic.' : 'This profile will switch to English.');
  };
  ACT.setTheme = function (el) {
    var id = el.getAttribute('data-t'), pr = profPrefs();
    if (pr.theme === id) return;
    // Saved and applied straight away (a fade on top), so the change can never get lost.
    saveProfile({ theme: id });
    var f = $('#fader'); f.classList.add('on');
    applyLook(profPrefs()); drawSettings();
    var b = $('.theme[data-t="' + id + '"]'); if (b) b.focus();
    setTimeout(function () { f.classList.remove('on'); }, 160);
  };
  ACT.clearReminders = function () { save('reminders', {}); toast('Reminders cleared'); drawSettings(); };
  ACT.clearCaches = function () {
    try { Object.keys(localStorage).forEach(function (k) { if (/^iptv\.(pk\.|tmdbArt|castPhotos)/.test(k)) localStorage.removeItem(k); }); } catch (e) {}
    // The kids check list is kept on purpose: clearing pictures shouldn't let grown-up titles back into kids profiles.
    ART.mem = {}; PP.mem = {}; TM.mem = {};
    toast('Saved pictures cleared');
  };
  function kv(k, v) { return '<div class="grow"><span class="k">' + esc(k) + '</span><span class="v">' + esc(v) + '</span></div>'; }
  function fmtRow(f, label) { return '<div class="f grow" tabindex="0" data-act="fmt" data-f="' + f + '"><span class="k" style="color:inherit">' + label + '</span>' + (S.fmt === f ? '<span class="check">' + ICON.tick + '</span>' : '') + '</div>'; }
  ACT.reload = function () { S.cache = {}; EPG.cache = {}; toast('Refreshing your library'); go('home'); };
  ACT.signOut = signOut;
  ACT.manageProfiles = function () { showProfiles('manage'); };
  ACT.fmt = function (el) { S.fmt = el.getAttribute('data-f'); save('fmt', S.fmt); go('settings'); toast('Saved'); };
  // About → Version, pressed 7 times (within a few seconds of each other) turns on Developer Options.
  var VER_TAP = { n: 0, at: 0 };
  ACT.verTap = function () {
    if (CFG.devMode) { toast(arOr('Developer Options are already on (below About)', 'خيارات المطوّر مفعّلة بالفعل (أسفل حول)'), 2500); return; }
    var now = Date.now(); VER_TAP.n = now - VER_TAP.at < 3000 ? VER_TAP.n + 1 : 1; VER_TAP.at = now;
    var left = 7 - VER_TAP.n;
    if (left <= 0) {
      VER_TAP.n = 0; setCfg('devMode', true);
      toast(arOr('Developer Options are on', 'تم تفعيل خيارات المطوّر'), 3000);
      S.setSec = 'dev'; viewSettings();
      var b = $('.set-item[data-s="dev"]'); if (b) b.focus();
      return;
    }
    if (left <= 2) toast(left === 1 ? arOr('Developer Options in 1 more press', 'خيارات المطوّر بعد ضغطة واحدة') : arOr('Developer Options in 2 more presses', 'خيارات المطوّر بعد ضغطتين'), 1500);
  };
  ACT.devOff = function () {
    confirmBox(arOr('Turn off Developer Options?', 'إيقاف خيارات المطوّر؟'), arOr('The section is hidden again. Your keys stay saved.', 'يُخفى القسم مجدداً. تبقى مفاتيحك محفوظة.'), arOr('Turn Off', 'إيقاف'), function () {
      setCfg('devMode', false); S.setSec = 'about'; viewSettings(); toast(arOr('Developer Options are off', 'تم إيقاف خيارات المطوّر'));
    });
  };
  // Your own AniList access token (never built in): sent with AniList lookups when set.
  ACT.alSave = function () {
    var v = $('#alIn').value.trim();
    if (!v) { toast(arOr('Paste your AniList key first', 'الصق مفتاح AniList أولاً')); return; }
    toast('Checking the key…', 2000);
    fetchJson('https://graphql.anilist.co', 12000, { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: 'Bearer ' + v }, JSON.stringify({ query: '{Viewer{id name}}' })).then(function (d) {
      if (!(d && d.data && d.data.Viewer)) throw new Error('no');
      save('anilistToken', v); toast(arOr('AniList key saved', 'تم حفظ مفتاح AniList')); drawSettings();
    }).catch(function () { toast(arOr('AniList didn\'t accept that key. It needs an access token from your AniList developer app.', 'لم يقبل AniList هذا المفتاح.'), 5000); });
  };
  ACT.alClear = function () { save('anilistToken', ''); toast(arOr('AniList key removed', 'أُزيل مفتاح AniList')); drawSettings(); };
  ACT.omdbSave = function () {
    var v = $('#omdbIn').value.trim();
    if (!v) { toast('Paste your OMDb key first'); $('#omdbIn').focus(); return; }
    toast('Checking the key…', 2000);
    // A quick test lookup (Breaking Bad) before saving.
    omdb('i=tt0903747', v).then(function () {
      save('omdbKey', v);
      Object.keys(localStorage).forEach(function (k) { if (/^iptv\.pk\.om\./.test(k)) localStorage.removeItem(k); });
      toast('IMDb ratings are on'); go('settings');
    }, function (e) {
      toast(e && e.kind === 'omdbkey' ? 'OMDb didn\'t accept that key. Check it, and make sure you clicked the link in OMDb\'s email.' :
        e && e.kind === 'omdblimit' ? 'That key has used today\'s 1,000 lookups. Try again tomorrow.' : 'Couldn\'t reach OMDb. Check your internet and try again.', 5000);
    });
  };
  ACT.omdbClear = function () { save('omdbKey', ''); toast(HOUSE.omdb ? 'Using the built-in key' : 'IMDb ratings are off'); go('settings'); };
  ACT.tmdbSave = function () {
    var v = $('#tmdbIn').value.trim();
    if (!v) { toast('Paste your TMDB key first'); $('#tmdbIn').focus(); return; }
    var old = TM.key();
    save('tmdbKey', v); TM.mem = {};
    TM.get('configuration').then(function () {
      ART.mem = {}; saveArt();
      toast('Artwork is on'); go('settings');
    }, function (e) {
      save('tmdbKey', old);
      toast(e && e.status === 401 ? 'TMDB didn\'t accept that key. Copy it again from themoviedb.org.' : 'Couldn\'t reach TMDB. Check your internet and try again.', 4500);
    });
  };
  ACT.asSave = function () {
    var v = $('#asIn').value.trim();
    if (!v) { toast('Paste your API-Sports key first'); $('#asIn').focus(); return; }
    // /status checks the key without using any of the daily requests.
    fetchJson('https://v3.football.api-sports.io/status', 12000, { 'x-apisports-key': v }).then(function (d) {
      var e = d && d.errors && !Array.isArray(d.errors) ? d.errors : null;
      if (e && Object.keys(e).length) { toast('API-Sports didn\'t accept that key. Copy it again from your dashboard.', 4500); return; }
      save('apiSportsKey', v);
      var used = d && d.response && d.response.requests;
      toast('Club squads are on' + (used ? ' · ' + used.current + ' of ' + used.limit_day + ' requests used today' : ''), 4000);
      go('settings');
    }, function () { toast('Couldn\'t reach API-Sports. Check your internet and try again.', 4500); });
  };
  ACT.asClear = function () { save('apiSportsKey', ''); toast(HOUSE.apiSports ? 'Using the built-in key' : 'Key removed'); go('settings'); };
  ACT.tmdbClear = function () { save('tmdbKey', ''); TM.mem = {}; toast(HOUSE.tmdb ? 'Using the built-in key' : 'Artwork is off'); go('settings'); };
  ACT.closeModal = function () { closeModal(); };

  /* ---------- dialog ---------- */
  var modalReturn = null;
  function openModal(html) {
    if ($('#modal').hidden) modalReturn = document.activeElement;
    $('#mbox').innerHTML = html; $('#modal').hidden = false; $('#modal').scrollTop = 0;
    var b = $('.mclose', $('#mbox')); if (b) b.focus();
  }
  // Smooth exits: a copy of the closing layer fades away while the real one is already gone,
  // so the app stays instant underneath.
  function ghostOut(el) {
    if (!el || el.hidden || isLite()) return;
    // The copy keeps its ids for styling; it's added after the real element, so lookups still find the real one.
    var g = el.cloneNode(true);
    g.hidden = false;
    $$('.f', g).forEach(function (n) { n.classList.remove('f'); n.removeAttribute('tabindex'); });
    $$('video', g).forEach(function (v) { v.parentNode.removeChild(v); });
    g.classList.add('ghost-out');
    g.setAttribute('aria-hidden', 'true');
    var keep = el.scrollTop; document.body.appendChild(g); g.scrollTop = keep;
    setTimeout(function () { if (g.parentNode) g.parentNode.removeChild(g); }, 320);
  }
  function closeModal(noRefocus) {
    if (S.mxOpen) mxClose(true);
    if (S.rtOpen || S.tlOpen || S.otOpen) { S.rtOpen = false; S.tlOpen = false; S.otOpen = false; $('#genres').hidden = true; $('#genres').innerHTML = ''; }
    if (TRL.open) trlStop();
    if ($('#modal').hidden) return;
    // Leaving the custom colour editor without saving puts the profile's own colours back.
    ghostOut($('#modal'));
    $('#modal').hidden = true; $('#mbox').innerHTML = '';
    if (!noRefocus && modalReturn && document.body.contains(modalReturn)) modalReturn.focus();
  }
  $('#modal').addEventListener('click', function (e) { if (e.target === this) closeModal(); });

  /* ---------- actions (click / OK) ---------- */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]'); if (!el) return;
    var fn = ACT[el.getAttribute('data-act')];
    if (fn) { e.preventDefault(); fn(el, S.lists[el.getAttribute('data-l')], +el.getAttribute('data-i')); }
  });
  // No browser right-click menu or image drag inside the app (it shouldn't feel like Edge/Bing); the fields you type
  // into keep their menu so you can still paste a login or a link.
  function inField(t) { return !!(t && t.closest && t.closest('input, textarea, [contenteditable="true"]')); }
  document.addEventListener('contextmenu', function (e) { if (!inField(e.target)) e.preventDefault(); });
  document.addEventListener('dragstart', function (e) { if (!inField(e.target)) e.preventDefault(); });
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (!t || t.tagName !== 'IMG') return;
    var pc = t.parentNode && t.parentNode.classList;
    var logo = pc && (pc.contains('chlogo') || pc.contains('osd-logo') || pc.contains('cc-logo') || pc.contains('lh-logo'));
    if (logo) { t.parentNode.innerHTML = '<span>' + esc(t.getAttribute('data-ini') || '') + '</span>'; return; }
    // A profile picture that no longer loads falls back to the smiley face.
    if (t.classList.contains('pav-img') || (t.parentNode && t.parentNode.classList && t.parentNode.classList.contains('pk-img'))) { t.parentNode.innerHTML = FACE; return; }
    if (t.parentNode && t.parentNode.classList && t.parentNode.classList.contains('avatar')) { t.parentNode.innerHTML = '<span>' + esc(t.getAttribute('data-ini') || '') + '</span>'; return; }
    t.classList.add('broken');
    var card = t.closest && t.closest('.card');
    if (card && !card.getAttribute('data-noart')) { card.setAttribute('data-noart', '1'); artObserve(card.parentNode); }
  }, true);

  /* ---------- player ---------- */
  var video = $('#video'), player = $('#player'), osd = $('#osd');
  var P = { cur: null, hls: null, ts: null, gen: 0, uiTimer: 0, zapTimer: 0, epg: null, lastSave: 0 };

  function openPlayer(item) {
    P.cur = item;
    P.returnFocus = document.activeElement;
    player.hidden = false;
    playCurrent();
  }
  function closePlayer() {
    // Just stopped watching: the other TVs hear about it within a minute (Google sync).
    if (gdOn() && gdLinked()) { clearTimeout(GD.after); GD.after = setTimeout(function () { gdSync(false); }, 20000); }
    if (player.hidden) return;
    sleepClear();
    if (P.asOpen) closeAS();
    saveProgress(true);
    stopMedia();
    player.hidden = true;
    P.cur = null;
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {});
    if (S.view === 'mylist' || S.view === 'home') { var keep = S.view; go(keep); }
    else if (P.returnFocus && document.body.contains(P.returnFocus)) P.returnFocus.focus();
  }
  function killEngines() {
    if (P.hls) { try { P.hls.destroy(); } catch (e) {} P.hls = null; }
    if (P.ts) { try { P.ts.destroy(); } catch (e) {} P.ts = null; }
  }
  function stopMedia() {
    P.gen++;
    if (DUB && DUB.on) dubOff('the video stopped or another one started');
    killEngines();
    video.removeAttribute('src');
    try { video.load(); } catch (e) {}
  }

  /* ---------- Files the browser can't play (MKV, Dolby/DTS audio, old codecs) ----------
   * On the PC, FFmpeg repackages them on the fly (video kept as-is, sound converted), and the player
   * switches over at the same moment. "Play in VLC" is always there as a backup. */
  var CAPS = { ffmpeg: false, vlc: false };
  if (IS_PC) fetchJson('/media/caps', 5000).then(function (c) { if (c) CAPS = c; }, function () {});
  // Time and length that also work while a converted stream is playing (it restarts from a point on every seek).
  function curT() { return P.tx ? (P.txPending ? P.tx.off : P.tx.off + (video.currentTime || 0)) : (video.currentTime || 0); }
  function durT() { return P.tx ? P.tx.dur : video.duration; }
  function seekTo(t) {
    P.resumeOk = true;   // you moved yourself: from now on your place is wherever you are
    if (!P.tx) { video.currentTime = t; return; }
    if (P.tx.live) return;
    P.tx.off = Math.max(0, Math.floor(t)); P.txPending = true;
    updateVodBar();
    clearTimeout(P.txSeek);
    P.txSeek = setTimeout(txLoad, 350);
  }
  var PROBES = {};
  function probeMedia(url) {
    if (PROBES[url]) return Promise.resolve(PROBES[url]);
    return fetchJson('/media/probe?url=' + enc(url), 30000).then(function (d) {
      var s = (d && d.streams) || [];
      var v = s.filter(function (x) { return x.codec_type === 'video'; })[0], a = s.filter(function (x) { return x.codec_type === 'audio'; })[0];
      var r = { v: v ? v.codec_name : '', a: a ? a.codec_name : '', dur: parseFloat((d && d.format && d.format.duration) || (v && v.duration) || 0) || 0 };
      PROBES[url] = r; return r;
    });
  }
  function videoMode(codec) {
    if (!codec || codec === 'h264' || codec === 'vp9' || codec === 'av1') return 'copy';
    if (codec === 'hevc') {
      var t = 'video/mp4; codecs="hvc1.1.6.L93.B0"';
      var ok = (window.MediaSource && MediaSource.isTypeSupported && MediaSource.isTypeSupported(t)) || !!video.canPlayType(t);
      return ok ? 'hevc' : 'h264';
    }
    return 'h264';
  }
  function sourceUrl() { var it = P.cur; return !it ? '' : it.kind === 'live' ? liveUrl(curChannel()) : it.url; }
  function startConvert(reason) {
    var it = P.cur;
    if (!it || P.tx || P.triedConvert || !IS_PC || !CAPS.ffmpeg) return false;
    P.triedConvert = true;
    var url = sourceUrl(), live = it.kind === 'live';
    var off = live ? 0 : Math.floor(curT() > 1 ? curT() : (it.startAt || 0));
    var gen = P.gen;
    $('#perr').hidden = true; $('#pspin').hidden = false;
    toast(reason === 'nosound' ? 'Fixing the sound…' : 'This file needs converting. Starting it now…', 3500);
    probeMedia(url).catch(function () { return { v: '', a: '', dur: 0 }; }).then(function (info) {
      if (gen !== P.gen || P.cur !== it) return;
      P.tx = { url: url, off: off, dur: info.dur || (isFinite(video.duration) ? video.duration : NaN), v: videoMode(info.v), live: live };
      if (off) P.resumed = true;
      txLoad();
      updateFixBtn();
    });
    return true;
  }
  function txLoad() {
    var t = P.tx; if (!t) return;
    killEngines();
    P.txPending = false;
    $('#pspin').hidden = false;
    video.src = '/media/convert?url=' + enc(t.url) + '&v=' + t.v + (t.live ? '&live=1' : '&ss=' + t.off);
    tryPlay();
  }
  function fixPlayback() {
    if (!P.cur) return;
    if (P.tx) { toast('Already playing through FFmpeg'); return; }
    if (!CAPS.ffmpeg) { toast('FFmpeg isn\'t installed with ' + APP + '. Reinstall the app to add it.', 4000); return; }
    P.triedConvert = false;
    startConvert('manual');
    updateFixBtn();
  }
  function updateFixBtn() {
    var b = $('#pFix'); if (!b) return;
    b.hidden = !(IS_PC && CAPS.ffmpeg);
    b.classList.toggle('on', !!P.tx);
    b.title = P.tx ? 'Playing through FFmpeg' : 'Fix playback with FFmpeg (for no sound or a file that won\'t play)';
  }
  function openInVlc() {
    var url = sourceUrl(); if (!url) return;
    var at = P.cur && P.cur.kind === 'vod' ? Math.floor(curT()) : 0;
    saveProgress(true);
    fetchJson('/media/vlc?url=' + enc(url) + (at ? '&ss=' + at : ''), 8000).then(function () {
      video.pause(); toast('Opening in VLC…');
    }, function () { toast('Couldn\'t open VLC. Make sure it\'s installed.', 4000); });
  }
  function curChannel() { return P.cur && P.cur.kind === 'live' ? P.cur.list[P.cur.i] : null; }
  function playCurrent() {
    var it = P.cur;
    P.triedAlt = false; P.recovered = false; P.epg = null; P.resumed = false; P.resumeTo = null; P.resumeOk = !it.startAt; P.resumeTries = 0;
    dlog('Play: ' + (it.kicker ? it.kicker + ' · ' : '') + (it.title || '') + (it.startAt ? ' · resume at ' + (+it.startAt).toFixed(0) + ' s' : '') + ' · ' + safeUrl(it.kind === 'live' ? '' : it.url));
    P.skipped = false; P.nextOff = false; P.nextAt = 0; P.noted = false;
    P.tx = null; P.txPending = false; P.triedConvert = false; P.soundChecked = false; clearTimeout(P.txSeek);
    P.audioPicked = false; $('#pAudio').hidden = it.kind !== 'vod';
    if (P.asOpen) closeAS();
    $('#pSkip').hidden = true; $('#pNext').hidden = true;
    $('#pVlc').hidden = !(IS_PC && CAPS.vlc);
    updateFixBtn();
    $('#perr').hidden = true;
    if (it.kind === 'live') {
      var ch = curChannel();
      setSource(liveUrl(ch));
      loadEpg(ch);
    } else {
      setSource(it.url);
      dubAuto();
    }
    fitApply();
    updateFavBtn();
    renderOsd(); wakeUi();
  }
  function setSource(url) {
    stopMedia();
    var gen = P.gen, src = px(url), isLive = P.cur.kind === 'live';
    var isHls = /\.m3u8(\?|$)/i.test(url), isTs = /\.ts(\?|$)/i.test(url);
    $('#pspin').hidden = false;
    P.url = url;
    if (!IS_TV && isHls) {
      loadScript(HLS_JS).then(function () {
        if (gen !== P.gen) return;
        if (!window.Hls || !window.Hls.isSupported()) { video.src = src; tryPlay(); return; }
        var h = P.hls = new window.Hls({ enableWorker: true, backBufferLength: 30, maxBufferLength: isLive ? 20 : 40 });
        h.on(window.Hls.Events.ERROR, function (ev, d) {
          if (!d.fatal || gen !== P.gen) return;
          if (d.type === window.Hls.ErrorTypes.MEDIA_ERROR && !P.recovered) { P.recovered = true; h.recoverMediaError(); return; }
          streamFailed(d.response && d.response.code);
        });
        h.on(window.Hls.Events.MANIFEST_PARSED, tryPlay);
        if (window.Hls.Events.AUDIO_TRACKS_UPDATED) h.on(window.Hls.Events.AUDIO_TRACKS_UPDATED, updateAudioBtn);
        h.loadSource(src);
        h.attachMedia(video);
      }, function () { if (gen === P.gen) streamFailed('script'); });
    } else if (!IS_TV && isTs) {
      loadScript(MPEGTS_JS).then(function () {
        if (gen !== P.gen) return;
        var m = window.mpegts;
        if (!m || !m.getFeatureList().mseLivePlayback) { video.src = src; tryPlay(); return; }
        var pl = P.ts = m.createPlayer({ type: 'mpegts', isLive: isLive, url: new URL(src, location.href).href },
          { enableWorker: true, liveBufferLatencyChasing: true, lazyLoad: false });
        pl.on(m.Events.ERROR, function () { if (gen === P.gen) streamFailed(); });
        pl.attachMediaElement(video);
        pl.load();
        tryPlay();
      }, function () { if (gen === P.gen) streamFailed('script'); });
    } else {
      video.src = src;
      tryPlay();
    }
  }
  function tryPlay() {
    var p = video.play();
    if (p && p.catch) p.catch(function () { /* autoplay blocked or source changed */ });
  }
  function streamFailed(code) {
    var it = P.cur; if (!it) return;
    // Live channel failed in one format: quietly try the other one first.
    if (it.kind === 'live' && !P.triedAlt && !curChannel()._url && code !== 'script') {
      var alt = S.fmt === 'm3u8' ? 'ts' : 'm3u8';
      if (!S.formats.length || S.formats.indexOf(alt) >= 0) { P.triedAlt = true; setSource(liveUrl(curChannel(), alt)); return; }
    }
    // Wrong format for this player (MKV, Dolby/DTS sound…)? Convert it with FFmpeg and keep watching.
    if (code !== 'script' && code !== 401 && code !== 403 && code !== 404 && startConvert('fail')) return;
    $('#pspin').hidden = true;
    var ui = (S.info && S.info.user_info) || {}, max = +ui.max_connections || 0;
    var title, msg;
    if (code === 'script') { title = 'Couldn\'t load the video player'; msg = 'Check your internet connection, then press Try Again.'; }
    else if (code === 401 || code === 403) { title = 'Too many screens at once'; msg = 'Your plan allows ' + (max || 'a limited number of') + ' screen' + (max === 1 ? '' : 's') + ' at a time. Stop watching on another device, then press Try Again.'; }
    else if (code === 404) { title = it.kind === 'live' ? 'This channel was removed' : 'This video was removed'; msg = 'The provider no longer has it. Try another ' + (it.kind === 'live' ? 'channel.' : 'title.'); }
    else if (it.kind === 'live') { title = 'This channel isn\'t working right now'; msg = 'It may be off the air or having problems. Try another channel with Up / Down' + (max ? ', or make sure you aren\'t using more than ' + max + ' screen' + (max === 1 ? '' : 's') + ' at once.' : '.'); }
    else { title = 'This video won\'t play'; msg = 'It may have been removed, or it uses a format this device can\'t play. Try another title.'; }
    var e = $('#perr');
    e.innerHTML = '<div class="ei">!</div><h2>' + esc(title) + '</h2><p>' + esc(msg) + '</p>' +
      '<div class="btns"><button class="btn white" id="pRetry">Try Again</button>' + (IS_PC && CAPS.ffmpeg && !P.tx ? '<button class="btn" id="pErrFix">' + ICON.fix + 'Try FFmpeg</button>' : '') + (IS_PC && CAPS.vlc ? '<button class="btn" id="pErrVlc">' + ICON.vlc + 'Play in VLC</button>' : '') +
      '<button class="btn" id="pBack">Go Back</button></div>';
    e.hidden = false;
    $('#pRetry').onclick = function () { playCurrent(); };
    if ($('#pErrVlc')) $('#pErrVlc').onclick = openInVlc;
    if ($('#pErrFix')) $('#pErrFix').onclick = fixPlayback;
    $('#pBack').onclick = closePlayer;
    wakeUi();
  }
  video.addEventListener('playing', function () {
    $('#pspin').hidden = true; $('#perr').hidden = true;
    if (P.cur && P.cur.kind === 'live' && !P.noted) { P.noted = true; noteLive(curChannel()); }
    // Picture but no sound (usually Dolby AC3/E-AC3 or DTS audio): switch to the converted version.
    if (IS_PC && CAPS.ffmpeg && !P.tx && !P.soundChecked) {
      P.soundChecked = true;
      var gen = P.gen;
      setTimeout(function () {
        if (gen !== P.gen || P.tx || video.paused || typeof video.webkitAudioDecodedByteCount !== 'number') return;
        if (video.webkitAudioDecodedByteCount === 0 && video.currentTime > 1.5) startConvert('nosound');
      }, 4000);
    }
  });
  video.addEventListener('waiting', function () { $('#pspin').hidden = false; });
  video.addEventListener('error', function () {
    dlog('Video error: ' + (video.error ? 'code ' + video.error.code + (video.error.message ? ' ' + video.error.message : '') : 'unknown'));
    if (!P.cur || P.hls || P.ts || !video.getAttribute('src')) return;
    streamFailed();
  });
  /* Picking up where you left off: jumps to 3 s before your saved place as soon as the video allows it (some streams
     only allow it once they start playing), checks it really got there and tries again if the TV ignored the jump.
     Until it has landed, your saved place is never overwritten by the new, earlier position. */
  function tryResume() {
    var it = P.cur;
    if (!it || it.kind !== 'vod' || !it.startAt || P.resumed || P.tx) return;
    var d = video.duration;
    if (isFinite(d) && d > 0 && it.startAt >= d - 30) { P.resumed = true; P.resumeOk = true; return; }   // it was nearly finished
    if (video.readyState < 1) return;
    P.resumed = true; P.resumeTo = Math.max(0, it.startAt - 3); P.resumeTries = 1; P.resumeOk = false;
    dlog('Resume: jumping to ' + P.resumeTo.toFixed(0) + ' s (length ' + (isFinite(d) ? d.toFixed(0) : '?') + ', ready ' + video.readyState + ')');
    try { video.currentTime = P.resumeTo; } catch (e) {}
    toast('Picking up where you left off');
  }
  function checkResume() {
    if (P.resumeOk || P.resumeTo == null || !P.cur || P.cur.kind !== 'vod') return;
    var t = curT();
    if (Math.abs(t - P.resumeTo) < 10) { P.resumeOk = true; dlog('Resume: landed at ' + t.toFixed(0) + ' s'); return; }
    if (P.resumeTries >= 3) { if (P.resumeTries === 3) { P.resumeTries++; dlog('Resume: the TV ignored 3 jumps (at ' + t.toFixed(0) + ' s); your saved place is kept'); } return; }
    P.resumeTries++;
    dlog('Resume: not there yet (at ' + t.toFixed(0) + ' s), jumping again');
    try { video.currentTime = P.resumeTo; } catch (e) {}
  }
  ['loadedmetadata', 'durationchange', 'canplay', 'playing'].forEach(function (ev) { video.addEventListener(ev, tryResume); });
  ['playing', 'seeked'].forEach(function (ev) { video.addEventListener(ev, function () { setTimeout(checkResume, 1200); }); });
  video.addEventListener('timeupdate', function () {
    if (!P.cur || P.cur.kind !== 'vod') return;
    if (!player.classList.contains('hideui')) updateVodBar();
    if (Date.now() - P.lastSave > 5000) saveProgress(false);
    updateSkipNext();
  });
  video.addEventListener('ended', function () {
    var it = P.cur; if (!it || it.kind !== 'vod') return;
    setResume(it.key, null);
    if (SLEEP.mode === 'ep') { sleepStop(); return; }
    if (it.queue && it.qi + 1 < it.queue.length && setting('autoNext') && !P.nextOff) playNext();
    else closePlayer();
  });

  /* Skip Intro and Next Episode (Netflix-style) */
  function updateSkipNext() {
    var it = P.cur; if (!it || it.kind !== 'vod' || !it.queue) return;
    var t = curT(), d = durT(), intro = +setting('introLen') || 90;
    var showSkip = setting('skipIntro') && !P.skipped && t > 3 && t < intro - 4 && (!isFinite(d) || d > intro * 4);
    var sk = $('#pSkip');
    if (showSkip !== !sk.hidden) { sk.hidden = !showSkip; if (showSkip) sk.classList.remove('gone'); }
    var hasNext = it.qi + 1 < it.queue.length;
    var showNext = hasNext && !P.nextOff && SLEEP.mode !== 'ep' && isFinite(d) && d > 180 && d - t <= 32;
    var nx = $('#pNext');
    if (showNext && nx.hidden) {
      var ep = it.queue[it.qi + 1], n = ep.episode_num || it.qi + 2, img = epImg(ep, ep._season, n) || ep._back || ep._poster || '';
      nx.innerHTML = '<div class="pn-art"' + (img ? ' style="background-image:url(\'' + esc(img) + '\')"' : '') + '><span>' + ICON.play + '</span></div>' +
        '<div class="pn-text"><div class="pn-k">Next Episode</div><div class="pn-t">E' + esc(n) + ' · ' + esc(ep._name || ep.title || 'Episode ' + n) + '</div>' +
        '<div class="pn-btns"><button class="btn white" id="pnGo"><span class="pn-ring"><i></i></span>' + (setting('autoNext') ? 'Next Episode in <b id="pnSec">10</b>' : 'Next Episode') + '</button>' +
        '<button class="btn" id="pnNo">Watch Credits</button></div></div>';
      nx.hidden = false;
      P.nextAt = Date.now() + 10000;
      $('#pnGo').onclick = playNext;
      $('#pnNo').onclick = function () { P.nextOff = true; nx.hidden = true; };
    } else if (!showNext && !nx.hidden) nx.hidden = true;
    if (showNext && setting('autoNext')) {
      var left = Math.max(0, Math.ceil((P.nextAt - Date.now()) / 1000)), s = $('#pnSec');
      if (s) s.textContent = left;
      if (left <= 0) playNext();
    }
  }
  function skipIntro() {
    var d = durT(), to = +setting('introLen') || 90;
    seekTo(isFinite(d) ? Math.min(to, d - 5) : to);
    P.skipped = true;
    var sk = $('#pSkip'); sk.classList.add('gone'); setTimeout(function () { sk.hidden = true; }, 250);
    toast('Intro skipped');
  }
  function playNext() {
    var it = P.cur; if (!it || !it.queue || it.qi + 1 >= it.queue.length) return;
    if (SLEEP.mode === 'ep') { sleepStop(); return; }
    saveProgress(true);
    setResume(it.key, null);
    playEpisode(it.queue, it.qi + 1, false);
  }
  $('#pSkip').onclick = skipIntro;
  function saveProgress(force) {
    var it = P.cur; if (!it || it.kind !== 'vod') return;
    P.lastSave = Date.now();
    var t = curT(), d = durT();
    if (!isFinite(d) || d < 60 || t < 20) return;
    // Still getting back to your place (or the TV refused the jump): don't replace it with an earlier one.
    if (it.startAt && !P.resumeOk && t < it.startAt - 30) return;
    if (t > d - 90) { setResume(it.key, null); return; }
    setResume(it.key, { key: it.key, t: t, d: d, title: it.title, kicker: it.kicker || '', poster: it.poster || '', back: it.back || '', ref: it.ref, at: Date.now() });
    if (!isGuest()) nowPush();
    if (force) P.lastSave = 0;
  }

  function loadEpg(ch) {
    if (ch.stream_id == null) return;
    EPG.cache[ch.stream_id] = null;
    epgGet(ch.stream_id).then(function (l) {
      if (curChannel() === ch) { P.epg = l; renderOsd(); }
    }).catch(function () {});
  }
  function renderOsd() {
    var it = P.cur; if (!it) return;
    if (it.kind === 'live') {
      var ch = curChannel(), e = P.epg || [], now = Date.now() / 1000, cur = e[0], nx = e[1];
      var pct = cur && cur.start <= now ? Math.min(100, (now - cur.start) / (cur.end - cur.start) * 100) : 0;
      osd.innerHTML = '<div class="osd-row"><div class="osd-logo">' + logoHTML(ch).replace(' loading="lazy"', '') + '</div>' +
        '<div class="osd-main"><span class="live-pill">LIVE</span><div class="osd-kicker">' + esc(ch.num || it.i + 1) + ' &middot; ' + esc(ch.name) + '</div>' +
        '<div class="osd-title">' + esc(cur ? cur.title : ch.name) + '</div>' +
        (cur ? '<div class="osd-epg">' + clock(cur.start) + ' – ' + clock(cur.end) + (nx ? '<span style="color:var(--text3)"> &nbsp;&middot;&nbsp; Next: ' + esc(nx.title) + ' at ' + clock(nx.start) + '</span>' : '') + '</div>' : '') +
        '</div></div>' + (cur ? '<div class="bar"><i style="width:' + pct + '%"></i></div>' : '') +
        '<div class="osd-hint">Up / Down change channel &nbsp;&middot;&nbsp; Back to exit' + (IS_PC ? ' &nbsp;&middot;&nbsp; F full screen' : '') + '</div>';
    } else {
      osd.innerHTML = (it.kicker ? '<div class="osd-kicker">' + esc(it.kicker) + '</div>' : '') + '<div class="osd-title">' + esc(it.title) + '</div>' +
        '<div class="bar tall" id="vbar"><i id="vfill"></i></div><div class="times"><span id="vt">0:00</span><span id="vd"></span></div>' +
        '<div class="osd-hint">OK play / pause &nbsp;&middot;&nbsp; Left / Right skip 10s &nbsp;&middot;&nbsp; Down: Audio &amp; Subtitles &nbsp;&middot;&nbsp; Back to exit' + (IS_PC ? ' &nbsp;&middot;&nbsp; F full screen' : '') + '</div>';
      $('#vbar').onclick = function (e) {
        var r = this.getBoundingClientRect();
        if (isFinite(durT())) seekTo((e.clientX - r.left) / r.width * durT());
      };
      updateVodBar();
    }
  }
  function updateVodBar() {
    var f = $('#vfill'); if (!f) return;
    var d = durT(), t = curT();
    f.style.width = (isFinite(d) && d ? t / d * 100 : 0) + '%';
    $('#vt').textContent = fmtTime(t) + (video.paused ? '  ·  Paused' : '');
    // "21:00 left · ends 4:12 AM" (12-hour clock).
    $('#vd').textContent = isFinite(d) ? fmtTime(d - t) + ' left · ends ' + clock12(new Date(Date.now() + (d - t) * 1000)) : '';
  }
  function wakeUi(keep) {
    player.classList.remove('hideui', 'idle');
    clearTimeout(P.uiTimer);
    if (!keep) P.uiTimer = setTimeout(function () {
      if (!video.paused && $('#perr').hidden) player.classList.add('hideui', 'idle');
    }, 4500);
  }
  function zap(step) {
    var it = P.cur, n = it.list.length; if (n < 2) return;
    it.i = (it.i + step + n) % n;
    P.epg = null;
    stopMedia(); $('#perr').hidden = true;
    renderOsd(); wakeUi(); updateFavBtn();
    clearTimeout(P.zapTimer);
    P.zapTimer = setTimeout(playCurrent, 450);
  }
  function seek(sec) {
    if (!isFinite(durT())) return;
    seekTo(Math.max(0, Math.min(durT() - 1, curT() + sec)));
    updateVodBar();
  }
  function togglePause() { if (video.paused) tryPlay(); else video.pause(); setTimeout(updateVodBar, 50); wakeUi(true); if (!video.paused) wakeUi(); }
  function toggleFs() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (player.requestFullscreen) player.requestFullscreen().catch(function () {});
  }
  function updateFavBtn() {
    var b = $('#pFav'), it = P.cur; if (!it) return;
    var target = it.kind === 'live' ? ['live', curChannel()] : it.ref.type === 'movie' ? ['movie', it.ref.item] : null;
    b.hidden = !target;
    if (target) { var on = isFav(target[0], target[1]); b.classList.toggle('on', on); b.innerHTML = on ? ICON.heartFill : ICON.heart; }
  }
  /* Audio language: some episodes carry both the original (Japanese, for "Sub") and a dubbed soundtrack in one file. */
  var LANG_NAMES = { ja: 'Japanese', jpn: 'Japanese', en: 'English', eng: 'English', ar: 'Arabic', ara: 'Arabic', fr: 'French', fre: 'French', fra: 'French', es: 'Spanish', spa: 'Spanish', de: 'German', ger: 'German', tr: 'Turkish', tur: 'Turkish' };
  function audioTracks() {
    var out = [];
    if (P.hls && P.hls.audioTracks && P.hls.audioTracks.length > 1) {
      P.hls.audioTracks.forEach(function (t, i) { out.push({ i: i, lang: String(t.lang || '').toLowerCase(), name: t.name || '', on: P.hls.audioTrack === i }); });
    } else if (video.audioTracks && video.audioTracks.length > 1) {
      for (var i = 0; i < video.audioTracks.length; i++) { var t = video.audioTracks[i]; out.push({ i: i, lang: String(t.language || '').toLowerCase(), name: t.label || '', on: t.enabled }); }
    }
    return out;
  }
  function trackLabel(t) {
    var n = LANG_NAMES[t.lang.slice(0, 3)] || LANG_NAMES[t.lang.slice(0, 2)] || t.name || ('Track ' + (t.i + 1));
    return n + (/^(ja|jpn)/.test(t.lang) ? ' (Sub)' : t.lang ? ' (Dub)' : '');
  }
  function setTrack(i) {
    if (P.hls && P.hls.audioTracks && P.hls.audioTracks.length > 1) P.hls.audioTrack = i;
    else if (video.audioTracks) for (var k = 0; k < video.audioTracks.length; k++) video.audioTracks[k].enabled = k === i;
  }
  function updateAudioBtn() {
    var l = audioTracks(), b = $('#pAudio');
    b.hidden = !P.cur || P.cur.kind !== 'vod';
    if (l.length < 2 || P.audioPicked) return;
    // Use this profile's anime choice (Sub = original Japanese, Dub = any other language) when the file has both.
    P.audioPicked = true;
    var pref = load('animePref.' + acct(), ''), ja = l.filter(function (t) { return /^(ja|jpn)/.test(t.lang); })[0], other = l.filter(function (t) { return t.lang && !/^(ja|jpn)/.test(t.lang); })[0];
    var want = pref === 'sub' ? ja : pref === 'dub' ? other : null;
    if (want && !want.on) setTrack(want.i);
  }
  // A clear, labelled button (the remote's Down button opens it too, shown by the little arrow).
  $('#pAudio').innerHTML = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7 13h4M13 13h4M7 16h7"/></svg>' +
    '<span>Audio &amp; Subtitles</span><i class="pa-key">▼</i>';
  $('#pAudio').onclick = function () { openAS(); };

  /* Audio & Subtitles panel (like Netflix): Sub / Dub version, audio language and subtitles in one place.
     Remote: Down (or OK on the button) opens it; arrows + OK choose; Back closes. */
  function subTracks() {
    var out = [];
    if (P.hls && P.hls.subtitleTracks && P.hls.subtitleTracks.length) {
      P.hls.subtitleTracks.forEach(function (t, i) { out.push({ i: i, src: 'hls', lang: String(t.lang || '').toLowerCase(), name: t.name || '', on: P.hls.subtitleTrack === i }); });
    } else if (video.textTracks) {
      for (var i = 0; i < video.textTracks.length; i++) {
        var t = video.textTracks[i];
        if (t.kind === 'subtitles' || t.kind === 'captions') out.push({ i: i, src: 'v', lang: String(t.language || '').toLowerCase(), name: t.label || '', on: t.mode === 'showing' });
      }
    }
    return out;
  }
  function setSub(i) {
    if (P.hls && P.hls.subtitleTracks && P.hls.subtitleTracks.length) { P.hls.subtitleTrack = i; P.hls.subtitleDisplay = i >= 0; return; }
    if (video.textTracks) for (var k = 0; k < video.textTracks.length; k++) video.textTracks[k].mode = k === i ? 'showing' : 'disabled';
  }
  function langName(t) { return LANG_NAMES[t.lang.slice(0, 3)] || LANG_NAMES[t.lang.slice(0, 2)] || t.name || ('Track ' + (t.i + 1)); }
  // The other version (Sub or Dub) of the show this episode belongs to, if the provider has one.
  // The player looks the versions up itself (works however the episode was started, e.g. from Continue Watching).
  // Returns { mine, sd, ep }, { loading: true }, { none: true }, or null for movies.
  function asVersions() {
    var it = P.cur, ep = it && it.ref && it.ref.type === 'episode' ? it.ref.item : null;
    if (!ep || !ep._sr) return null;
    var sid = String(ep._sr.series_id), cache = S.sdCache || {};
    if (!(sid in cache)) {
      findVersions(ep._sr, null).then(function () { if (P.asOpen && P.cur === it) openAS(true); });
      return { loading: true };
    }
    var v = cache[sid];
    if (!v) return S.sdAnime && S.sdAnime[sid] ? { none: true } : null;   // not anime: no Sub / Dub column at all
    var mine = sameShow(v.sub, ep._sr) ? 'sub' : 'dub';
    return { mine: mine, sd: { sub: v.sub, dub: v.dub }, ep: ep };
  }
  /* The panel's choices as data: [{ title, opts: [{ k, v, t, on, off }] }]. The TV draws them (openAS) and the phone
     remote shows the very same list while something is playing (pushed with the look; picked with asChoose). */
  function asCols() {
    var it = P.cur; if (!it || it.kind !== 'vod') return [];
    var cols = [];
    openASData(it, function (title, opts) { cols.push({ title: title, opts: opts }); return ''; });
    return cols;
  }
  function openAS(refresh) {
    var it = P.cur; if (!it || it.kind !== 'vod') return;
    var keepEl = refresh && document.activeElement, keepK = keepEl && keepEl.getAttribute && keepEl.getAttribute('data-as'), keepV = keepEl && keepEl.getAttribute && keepEl.getAttribute('data-v');
    var col = function (title, opts) {
      // SmartSync is a compact row of buttons across the top (it has many choices; as a column it didn't fit a TV screen).
      return '<div class="as-col' + (title === 'SmartSync' ? ' as-strip' : '') + '"><h3>' + esc(title) + '</h3>' + opts.map(function (o) {
        return '<button class="f as-opt' + (o.on ? ' on' : '') + '" data-as="' + o.k + '" data-v="' + o.v + '"' + (o.off ? ' disabled' : '') + '>' + (o.on ? ICON.tick : '<i class="as-sp"></i>') + '<span>' + esc(o.t) + '</span></button>';
      }).join('') + '</div>';
    };
    var html = '<div class="as-box"><div class="as-cols">' + openASData(it, col) + '</div>';
    // While your own dub plays: the phone offers finer sync controls (spec §6). The code only shows with no phone connected.
    if (DUB.on) html += '<div class="as-ss"><p>' + esc(arOr('Having trouble synchronizing your audio? Scan the QR code using your phone or tablet for more precise synchronization controls.',
      'تواجه صعوبة في مزامنة الصوت؟ امسح رمز QR بهاتفك أو جهازك اللوحي للحصول على أدوات مزامنة أدق.')) + '</p>' + (HAS_LINK && !phoneConnected() ? qrHTML('remote', 'Precise sync on your phone', 'It opens the watching controls for this episode.') : '') + '</div>';
    html += '<div class="as-hint">Arrows to move &nbsp;&middot;&nbsp; OK to choose &nbsp;&middot;&nbsp; Back to close &nbsp;&middot;&nbsp; Fine-tune the picture from the phone remote</div></div>';
    var box = $('#pAS'); box.innerHTML = html; box.hidden = false; P.asOpen = true;
    if (DUB.on) qrFill(box);
    wakeUi(true);
    var back = keepK ? $('.as-opt[data-as="' + keepK + '"][data-v="' + keepV + '"]', box) : null;
    var on = back || $('.as-opt[data-as="ver"]:not([disabled])', box) || $('.as-opt.on:not([disabled])', box) || $('.as-opt:not([disabled])', box); if (on) on.focus();
  }
  function openASData(it, col) {
    var v = asVersions(), au = audioTracks(), su = subTracks(), own = asOwnDub();
    var html = '';
    // Version column for every episode: Sub / Dub when both exist, otherwise says why there's no choice.
    // Your own dub file (USB stick) is offered too, next to the provider's versions.
    var ver = null;
    if (v && v.mine) ver = [{ k: 'ver', v: 'sub', t: 'Sub (original voices)', on: v.mine === 'sub' && !DUB.on }, { k: 'ver', v: 'dub', t: 'Dub (your language)', on: v.mine === 'dub' && !DUB.on }];
    else if (own) ver = [{ k: 'own', v: 'off', t: own.movie ? arOr('The movie\'s own audio', 'صوت الفيلم الأصلي') : 'Sub (original voices)', on: !DUB.on }];
    if (own) ver.push({ k: 'own', v: 'on', t: 'Dub (your audio file)' + (own.lang ? ' · ' + own.lang.toUpperCase() : ''), on: DUB.on });
    var mv = it.ref && it.ref.type === 'movie' ? it.ref.item : null;
    if (mv && mv._alt) html += col('Language', ['orig', 'dub'].map(function (x) { return { k: 'mlang', v: x, t: mvLangLabel(mv._alt, x), on: mv._alt[x] === mv }; }));
    if (ver) html += col(own && own.movie && !(v && v.mine) ? arOr('Your dub', 'دبلجتك') : 'Sub / Dub', ver);
    else if (v && v.loading) html += col('Sub / Dub', [{ k: 'ver', v: 'x', t: 'Looking for other versions…', on: false, off: true }]);
    else if (v && v.none) html += col('Sub / Dub', [{ k: 'ver', v: 'x', t: 'Only one version on your provider', on: true, off: true }]);
    // SmartSync (only while your own dub is playing): status, then fine controls. "Earlier" always means the voices
    // come sooner, "later" means they come later (spec §5: consistent direction labels).
    if (DUB.on && DUB.prof) {
      var pr = DUB.prof, np = (pr.pts || []).length;
      html += col('SmartSync', [{ k: 'ss', v: 'x', t: ssStatus(pr), on: false, off: true },
        { k: 'shift', v: '0.1', t: arOr('Voices earlier 0.1 s', 'الأصوات أبكر 0.1 ث') }, { k: 'shift', v: '-0.1', t: arOr('Voices later 0.1 s', 'الأصوات أبطأ 0.1 ث') },
        { k: 'shift', v: '1', t: arOr('Voices earlier 1 s', 'الأصوات أبكر 1 ث') }, { k: 'shift', v: '-1', t: arOr('Voices later 1 s', 'الأصوات أبطأ 1 ث') },
        { k: 'shift', v: '5', t: arOr('Voices earlier 5 s', 'الأصوات أبكر 5 ث') }, { k: 'shift', v: '-5', t: arOr('Voices later 5 s', 'الأصوات أبطأ 5 ث') },
        { k: 'ss', v: 'point', t: arOr('In sync now: save a sync point here', 'متزامنة الآن: احفظ نقطة مزامنة هنا') },
        { k: 'ss', v: 'cut', t: arOr('The release jumps here: mark a cut', 'يوجد قطع هنا: علّم القطع') },
        { k: 'ss', v: 'undo', t: arOr('Remove the nearest sync point', 'احذف أقرب نقطة مزامنة'), off: !np },
        { k: 'ss', v: 'season', t: arOr('Use this sync for the whole season', 'استخدم هذه المزامنة للموسم كاملاً'), off: !np && !pr.off },
        { k: 'ss', v: 'reset', t: arOr('Reset this episode', 'إعادة ضبط هذه الحلقة'), off: !np && !pr.off }]);
    }
    html += col('Audio', DUB.on ? [{ k: 'au', v: -1, t: 'Your dub file', on: true }] : au.length > 1 ? au.map(function (t) { return { k: 'au', v: t.i, t: langName(t) + (/^(ja|jpn)/.test(t.lang) ? ' (original)' : ''), on: t.on }; })
      : [{ k: 'au', v: -1, t: v && v.mine ? (v.mine === 'dub' ? 'Dubbed' : 'Original') : 'Original', on: true }]);
    html += col('Subtitles', [{ k: 'sub', v: -1, t: 'Off', on: !su.some(function (t) { return t.on; }) }].concat(su.length ? su.map(function (t) { return { k: 'sub', v: t.i, t: langName(t), on: t.on }; })
      : [{ k: 'sub', v: -2, t: 'None in this video', on: false, off: true }]));
    html += col(arOr('Sleep timer', 'مؤقت النوم'), sleepOpts(it));
    var fc = fitGet();
    html += col('Video Resolution', FITS.map(function (x) { return { k: 'fit', v: x[0], t: x[1], on: fc.m === x[0] }; })
      .concat(fc.m === 'custom' ? [{ k: 'fit', v: 'custom', t: fitName(fc) + ' (from phone)', on: true }] : []));
    return html;
  }
  /* ---------- Sleep timer: stop after this episode / movie, or after 30, 60 or 90 minutes ----------
     In the last minute the picture and sound fade and a note says so; any button keeps watching. */
  var SLEEP = { mode: 'off', until: 0, timer: 0, warn: false, vol: 1 };
  function sleepOpts(it) {
    var left = SLEEP.mode === 't' ? Math.max(1, Math.round((SLEEP.until - Date.now()) / 60000)) : 0;
    var isMovie = it && it.ref && it.ref.type === 'movie';
    return [{ k: 'sleep', v: 'off', t: arOr('Off', 'إيقاف'), on: SLEEP.mode === 'off' },
      { k: 'sleep', v: 'ep', t: isMovie ? arOr('End of this movie', 'نهاية هذا الفيلم') : arOr('End of this episode', 'نهاية هذه الحلقة'), on: SLEEP.mode === 'ep' }]
      .concat([30, 60, 90].map(function (m) { return { k: 'sleep', v: String(m), t: m + arOr(' minutes', ' دقيقة'), on: false }; }))
      .concat(left ? [{ k: 'sleep', v: 'x', t: arOr('Stops in ' + left + ' min', 'يتوقف بعد ' + left + ' د'), on: true, off: true }] : []);
  }
  function sleepClear() {
    clearInterval(SLEEP.timer);
    if (SLEEP.warn) { try { video.volume = SLEEP.vol; } catch (e) {} player.classList.remove('sleep-fade'); var n = $('#sleepNote'); if (n) n.remove(); }
    SLEEP.mode = 'off'; SLEEP.until = 0; SLEEP.warn = false;
  }
  function sleepSet(v) {
    sleepClear();
    if (v === 'off' || v === 'x') { if (v === 'off') toast(arOr('Sleep timer off', 'تم إيقاف مؤقت النوم')); return; }
    if (v === 'ep') { SLEEP.mode = 'ep'; toast(arOr('Stops at the end of this one', 'سيتوقف في النهاية'), 3000); }
    else { SLEEP.mode = 't'; SLEEP.until = Date.now() + (+v) * 60000; toast(arOr('Stops in ' + v + ' minutes', 'سيتوقف بعد ' + v + ' دقيقة'), 3000); }
    SLEEP.timer = setInterval(sleepTick, 1000);
  }
  function sleepTick() {
    if (player.hidden) { sleepClear(); return; }
    var left;
    if (SLEEP.mode === 't') left = (SLEEP.until - Date.now()) / 1000;
    else { var d = durT(); left = isFinite(d) && d > 0 ? d - curT() : 1e9; if (left > 1e8 || left < 0) return; }
    if (SLEEP.mode === 't' && left <= 0) { sleepStop(); return; }
    if (left <= 60 && !SLEEP.warn) {
      SLEEP.warn = true; try { SLEEP.vol = video.volume; } catch (e) {}
      player.classList.add('sleep-fade');
      var n = document.createElement('div'); n.id = 'sleepNote'; n.className = 'sleep-note';
      n.innerHTML = '<b>' + arOr('Sleep timer', 'مؤقت النوم') + '</b><span id="sleepSec"></span><small>' + arOr('Press any button to keep watching', 'اضغط أي زر لمواصلة المشاهدة') + '</small>';
      player.appendChild(n);
    }
    if (SLEEP.warn) {
      var s = $('#sleepSec'); if (s) s.textContent = arOr('Stopping in ' + Math.max(0, Math.ceil(left)) + ' s', 'يتوقف بعد ' + Math.max(0, Math.ceil(left)) + ' ث');
      // The time-based timer fades the sound over its last minute; "end of this one" lets the credits play normally.
      if (SLEEP.mode === 't') try { if (!DUB.on) video.volume = Math.max(0, SLEEP.vol * left / 60); } catch (e) {}
    }
  }
  function sleepStop() {
    sleepClear();
    closePlayer();
    toast(arOr('Sleep timer: stopped. Good night', 'مؤقت النوم: تم الإيقاف. تصبح على خير'), 6000);
  }
  function closeAS() { var box = $('#pAS'); box.hidden = true; box.innerHTML = ''; P.asOpen = false; wakeUi(); }
  $('#pAS').addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.as-opt'); if (!b || b.disabled) { if (e.target === this) closeAS(); return; }
    asChoose(b.getAttribute('data-as'), b.getAttribute('data-v'), true);
  });
  // One choice from the panel, picked on the TV (refresh = redraw the TV panel) or on the phone.
  function asChoose(k, v, refresh) {
    if (!P.cur || P.cur.kind !== 'vod') return;
    var wasOpen = P.asOpen;
    if (k === 'mlang') { if (wasOpen) closeAS(); movieSwitch(v); return; }
    if (k === 'fit') { if (v !== 'custom') fitSet({ m: v, z: 1, y: 0 }); }
    else if (k === 'own') {
      var d = asOwnDub();
      // (The anime Sub / Dub choice is remembered; a movie's choice isn't, movies follow your movie audio preference.)
      // Also remembered as this title's choice, so the switch on its page matches.
      var cm = curMovie(), ce = curEp(), pk = cm ? ['movie', cm.name] : ce && ce._sr ? ['tv', ce._sr.name] : null;
      if (v === 'on' && d) { delete DUB.bad[d.url]; dubOn(d); if (!d.movie) save('animePref.' + acct(), 'dub'); if (pk) ownPickSet(pk[0], pk[1], 'dub' + (d.lang ? ':' + d.lang : '')); toast('Playing your dubbed soundtrack', 3000); }
      else if (v === 'off') { var wasMovie = DUB.cur && DUB.cur.movie; dubOff('you chose Sub / original in Audio & Subtitles'); if (!wasMovie) save('animePref.' + acct(), 'sub'); if (pk) ownPickSet(pk[0], pk[1], 'orig'); }
    } else if (k === 'shift' && DUB.cur && DUB.prof) {
      // "Earlier" = the voices come sooner = the audio is ahead of where it was = a larger offset.
      var ns = Math.round(((+DUB.prof.off || 0) + +v) * 100) / 100;
      if (Math.abs(ns) > SS_MAX_OFF) { toast(arOr('That\'s the most it can shift (2 minutes). Add sync points instead.', 'هذا أقصى حد (دقيقتان). أضف نقاط مزامنة بدلاً من ذلك.'), 4000); return; }
      DUB.prof.off = ns; ssSave(DUB.cur, DUB.prof); dubSync(true);
      if (DUB.prof.src === 'show') toast(arOr('Dub timing ', 'توقيت الدبلجة ') + (ns > 0 ? '+' : '') + ns.toFixed(1) + arOr(' s · saved for every episode of this show', ' ث · محفوظ لكل حلقات المسلسل'), 2500);
    } else if (k === 'ss' && DUB.cur && DUB.prof) {
      var pr = DUB.prof, t = curT(), pts = (pr.pts || []).slice();
      if (v === 'point' || v === 'cut') {
        // The audio position that sounds right at this moment becomes a fixed point; the offset folds into it.
        var a = ssMap(pr, t).a, np = { v: Math.round(t * 100) / 100, a: Math.round(a * 100) / 100 };
        if (v === 'cut') np.cut = true;
        pts = pts.filter(function (q) { return Math.abs(q.v - np.v) > 1; }); pts.push(np); pts.sort(function (x, y) { return x.v - y.v; });
        if (!ssValid(pts)) { toast(arOr('That point doesn\'t fit with your others (the audio would go backwards). Remove the nearest point first.', 'هذه النقطة لا تتوافق مع النقاط الأخرى.'), 5000); return; }
        pr.pts = pts; pr.off = 0; ssSave(DUB.cur, pr);
        toast(v === 'cut' ? arOr('Cut marked', 'تم تعليم القطع') : arOr('Sync point saved', 'تم حفظ نقطة المزامنة'), 2000);
      } else if (v === 'undo' && pts.length) {
        var near = 0; pts.forEach(function (q, i) { if (Math.abs(q.v - t) < Math.abs(pts[near].v - t)) near = i; });
        pts.splice(near, 1); pr.pts = pts; ssSave(DUB.cur, pr); toast(arOr('Sync point removed', 'أُزيلت نقطة المزامنة'), 2000);
      } else if (v === 'season') {
        ssSave(DUB.cur, pr, true); toast(arOr('Saved for the whole season (episodes with their own sync keep it)', 'حُفظت للموسم كاملاً'), 3500);
      } else if (v === 'reset') {
        try { localStorage.removeItem('iptv.' + ssKey(DUB.cur)); } catch (e) {}
        DUB.prof = ssProfile(DUB.cur); toast(arOr('This episode\'s sync was reset', 'أُعيد ضبط مزامنة الحلقة'), 2500);
      } else return;
      dubSync(true);
    } else if (k === 'ver' && DUB.on) { dubOff('switched to the provider\'s other version'); if (wasOpen) closeAS(); switchVersion(v); return; }
    else if (k === 'sleep') sleepSet(v);
    else if (k === 'au' && +v >= 0) { setTrack(+v); var t = audioTracks().filter(function (x) { return x.i === +v; })[0]; if (t && t.lang) save('animePref.' + acct(), /^(ja|jpn)/.test(t.lang) ? 'sub' : 'dub'); }
    else if (k === 'sub' && +v > -2) setSub(+v);
    else if (k === 'ver') { if (wasOpen) closeAS(); switchVersion(v); return; }
    else return;
    if (wasOpen && refresh !== false) {
      var keep = { k: k, v: v };
      setTimeout(function () { openAS(); var again = $('.as-opt[data-as="' + keep.k + '"][data-v="' + keep.v + '"]'); if (again) again.focus(); }, 60);
    } else if (wasOpen) setTimeout(function () { openAS(true); }, 60);
    phoneSync(true);
  }
  // Sub <-> Dub while watching: the same episode of the other version, from the same point.
  function switchVersion(v) {
    var x = asVersions(); if (!x || !x.mine || x.mine === v) return;
    var other = x.sd[v], ep = x.ep, at = curT(), n = +(ep.episode_num || 0), season = ep._season;
    save('animePref.' + acct(), v);
    toast(v === 'dub' ? 'Switching to the dubbed version…' : 'Switching to the subtitled version…');
    api('get_series_info', { series_id: other.series_id }).then(function (d) {
      var eps = arr(d && d.episodes && d.episodes[season]);
      var idx = -1; eps.forEach(function (e, i) { if (idx < 0 && +(e.episode_num || i + 1) === (n || x.ep._i + 1)) idx = i; });
      if (idx < 0) { toast('This episode isn\'t in the ' + (v === 'dub' ? 'dubbed' : 'subtitled') + ' version yet.', 4500); return; }
      eps.forEach(function (e) { e._series = ep._series; e._season = season; e._poster = ep._poster; e._back = ep._back; e._sr = other; });
      var e2 = eps[idx], n2 = e2.episode_num || idx + 1;
      openPlayer({ kind: 'vod', kicker: ep._series + ' · S' + season + ':E' + n2, title: e2._name || e2.title || 'Episode ' + n2, url: epUrl(e2), key: 'e:' + e2.id,
        startAt: Math.max(0, at - 3), ref: { type: 'episode', item: e2 }, queue: eps, qi: idx, poster: ep._poster, back: ep._back });
    }, function () { toast('Couldn\'t load the other version. Try again.', 4000); });
  }

  /* ---------- Picture size: removing black bars without stretching ----------
     The picture is only ever enlarged evenly (never squashed); the edges that don't fit are cut off.
     "Fill the screen" fits a video whose shape differs from the TV's. The Zoom presets are for videos with black bars
     inside the picture itself (common for films and some series). Fine-tuning (zoom and up/down) comes from the phone
     remote. Remembered per show or movie (fit.<title>). */
  var FITS = [['fit', 'Original (whole picture)', 1], ['fill', 'Fill the screen', 1], ['wide', 'Zoom: wide shows (2:1)', 1.125], ['cinema', 'Zoom: cinema films (2.39:1)', 1.34]];
  function fitKey() {
    var it = P.cur; if (!it || it.kind !== 'vod') return '';
    var ep = curEp(), name = ep ? (ep._sr ? plainAnimeTitle(ep._sr.name) : ep._series) : (it.ref && it.ref.item && it.ref.item.name) || it.title;
    var k = normT(name || ''); return k ? 'fit.' + k : '';
  }
  function fitGet() { var k = fitKey(), f = k ? load(k, null) : null; return f && f.m ? f : { m: 'fit', z: 1, y: 0 }; }
  function fitZoom(f) { if (f.m === 'custom') return f.z || 1; var p = FITS.filter(function (x) { return x[0] === f.m; })[0]; return p ? p[2] : 1; }
  function fitApply() {
    var f = P.cur && P.cur.kind === 'vod' ? fitGet() : { m: 'fit', z: 1, y: 0 }, z = fitZoom(f), y = +f.y || 0;
    video.style.objectFit = f.m === 'fill' ? 'cover' : '';
    video.style.width = video.style.height = (z * 100) + '%';
    video.style.left = ((1 - z) / 2 * 100) + '%';
    video.style.top = ((1 - z) / 2 * 100 + y) + '%';
  }
  function fitSet(f) { var k = fitKey(); if (!k) return; save(k, f); fitApply(); }
  function fitName(f) { if (f.m === 'custom') return 'Custom ' + Math.round((f.z || 1) * 100) + '%'; var p = FITS.filter(function (x) { return x[0] === f.m; })[0]; return p ? p[1] : FITS[0][1]; }
  // From the phone remote's Picture controls.
  function picFromPhone(op) {
    if (player.hidden || !P.cur || P.cur.kind !== 'vod') { toast('Start a movie or episode first, then adjust the picture.', 3500); return; }
    var f = fitGet(), z = f.m === 'fill' ? 1 : fitZoom(f), y = +f.y || 0;
    if (op === 'reset') { fitSet({ m: 'fit', z: 1, y: 0 }); toast('Picture: Original', 1500); return; }
    if (FITS.some(function (x) { return x[0] === op; })) { fitSet({ m: op, z: 1, y: 0 }); toast('Picture: ' + fitName({ m: op }), 1800); return; }
    if (op === 'in') z = Math.min(1.6, z + 0.02); else if (op === 'out') z = Math.max(1, z - 0.02);
    else if (op === 'up') y = Math.max(-20, y - 1); else if (op === 'down') y = Math.min(20, y + 1); else return;
    fitSet({ m: 'custom', z: Math.round(z * 100) / 100, y: y });
    toast('Picture: ' + Math.round(z * 100) + '%' + (y ? (y < 0 ? ' · moved up ' : ' · moved down ') + Math.abs(y) : ''), 1500);
    if (P.asOpen) openAS(true);
  }

  /* ---------- Your own dubbed soundtracks ----------
     LG TV: a "Vulture Dubs" folder on a USB stick, one folder per show, audio files named by episode
     ("Vulture Dubs/Death Note/Episode 01.m4a"; "Season 2" folders for later seasons). The TV's background service
     finds and serves them to this TV only. When Dub is chosen, the video's own sound is muted and the file plays
     in step with the picture. "Dub timing" in the panel shifts it when the provider's copy is cut differently;
     the shift is remembered per show (dubOff.<show>). Nothing is downloaded: the files come only from the stick. */
  /* ---------- Log (for support) ----------
     A short running record of what the dub, the player and resuming did, so a problem on the TV can be read instead of
     guessed. Shown on the phone / laptop remote page (Log → Copy). Kept in memory only (the last 400 lines); sign-in
     details are never written: the provider's address, username and password are cut out of every link. */
  var LOG = { lines: [], dirty: false, pushAt: 0 };
  function safeUrl(u) {
    u = String(u || '');
    if (/^https?:\/\/(127\.0\.0\.1|localhost)/i.test(u)) return u.replace(/^https?:\/\/[^/]+/, '').slice(0, 160);
    return u.replace(/^(https?:\/\/)[^/]+/i, '$1provider').replace(/\/(movie|series|live|timeshift)\/[^/]+\/[^/]+\//i, '/$1/…/…/')
      .replace(/([?&](username|password|user|pass|token)=)[^&]*/gi, '$1…').slice(0, 160);
  }
  function dlog(msg) {
    if (CFG.logOff) return;   // Settings > Developer Options > Turn off the log: nothing is recorded
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    LOG.lines.push(p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + ' ' + String(msg).slice(0, 400));
    if (LOG.lines.length > 400) LOG.lines.splice(0, LOG.lines.length - 400);
    LOG.dirty = true; logPushSoon();
  }
  function logText() {
    if (CFG.logOff) return '';
    var ac = window.AudioContext || window.webkitAudioContext, ctx = DUB && DUB.ctx;
    var head = [APP + ' ' + APP_VERSION + ' · ' + devShort() + ' · ' + new Date().toString(),
      'Browser: ' + navigator.userAgent,
      'Sound engine: ' + (ac ? 'available' : 'missing') + (ctx ? ' · ' + ctx.state + ' · ' + ctx.sampleRate + ' Hz' : ' · not started'),
      'Dub library: ' + (DUB && DUB.lib ? (DUB.lib.found ? DUB.lib.shows.length + ' shows' + (DUB.lib.onTv ? ' (on the TV)' : '') + ' · ' + DUB.lib.shows.slice(0, 12).map(function (s) { return s.name + (s.lang ? '/' + s.lang : '') + '[' + s.files.length + ']'; }).join(', ') : 'nothing found') : 'not checked yet'),
      'Now: ' + (DUB && DUB.on ? 'dub ON · ' + (DUB.el && DUB.el.isWA ? 'app decoder' : 'audio element') + ' · ' + (DUB.cur ? safeUrl(DUB.cur.url) : '') : 'dub off'), '----'];
    return head.concat(LOG.lines).join('\n');
  }
  // The log goes to the TV's background service (the remote page reads it there) a few seconds after it changes.
  function logPushSoon() {
    if (!HAS_SVC || LOG.timer) return;
    LOG.timer = setTimeout(function () {
      LOG.timer = 0; if (!LOG.dirty) return; LOG.dirty = false;
      try { LOG.bridge = lunaCall('setLog', { text: logText().slice(-60000) }, function () {}); } catch (e) {}
    }, 2500);
  }
  var DUB = { lib: null, scanning: null, base: 'http://127.0.0.1:17862/dub/', el: null, on: false, cur: null, fixAt: 0, bad: {} };
  var HAS_DUB = HAS_SVC;
  /* Season and episode from a file name (spec §8): "Episode 01", "Episode 1", "E01", "EP01", "01", "S01E01",
     "E01 - Rebirth", "Death Note 05", "1x05". Years, resolutions, bitrates and audio formats are never taken for an
     episode number. Specials / OVAs go to season 0. f.title (the folder's show name) is removed first, so a number in
     the show's own name ("Mob Psycho 100") isn't read as the episode. */
  function dubEpNum(f) {
    var n = String(f.name || '').replace(/\.[^.]+$/, '');
    var m = n.match(/\bs(\d{1,2})\s*[ex](\d{1,4})/i) || n.match(/\b(\d{1,2})x(\d{1,4})\b/);
    if (m) return { s: +m[1], e: +m[2] };
    var special = /\b(ova|oad|special|sp)\b/i.test(n);
    var c = n;
    if (f.title) { var tt = String(f.title).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s._-]+'); c = c.replace(new RegExp('^\\s*' + tt, 'i'), ' '); }
    c = c.replace(/[\[(][^\])]*[\])]/g, ' ').replace(/\b(19|20)\d{2}\b/g, ' ')
      .replace(/\b\d{3,4}[pi]\b|\b[xh]\.?26[45]\b|\b[57]\.1\b|\b2\.0\b|\baac[\w.]*\b|\bac-?3\b|\be-?ac-?3\b|\bdts\b|\bflac\b|\bopus\b|\b10.?bit\b|\b\d{2,4}\s?kbps\b|\b\d{2}(\.\d)?\s?khz\b/gi, ' ');
    m = c.match(/(?:\bep(?:isode)?|\be|الحلقة|حلقة)\s*[.#-]?\s*0*(\d{1,4})/i) || c.match(/^\D*?0*(\d{1,4})(?:\D|$)/) || c.match(/(?:^|\D)0*(\d{1,4})(?!.*\d)/);
    return { s: special ? 0 : (+f.season || 0), e: m ? +m[1] : 0, special: special };
  }
  // Common short names for shows (spec §8: "AOT", "JJK"…), so folders named that way still match.
  var SHOW_SHORT = { aot: 'attack on titan', snk: 'shingeki no kyojin', jjk: 'jujutsu kaisen', mha: 'my hero academia', bnha: 'boku no hero academia', hxh: 'hunter x hunter',
    fmab: 'fullmetal alchemist brotherhood', op: 'one piece', dbz: 'dragon ball z', kny: 'demon slayer', ds: 'death note', csm: 'chainsaw man', aot2: 'attack on titan', got: 'game of thrones', bb: 'breaking bad', twd: 'the walking dead' };
  // "English.m4a" / "Arabic dub.mp3" / "EN.m4a" → language code ('' when the name isn't a language).
  var LANG_WORDS = { english: 'en', eng: 'en', en: 'en', arabic: 'ar', ara: 'ar', ar: 'ar', 'عربي': 'ar', 'العربية': 'ar', french: 'fr', fra: 'fr', fr: 'fr', spanish: 'es', spa: 'es', es: 'es',
    japanese: 'ja', jpn: 'ja', ja: 'ja', german: 'de', deu: 'de', de: 'de', italian: 'it', ita: 'it', portuguese: 'pt', por: 'pt', turkish: 'tr', tur: 'tr', hindi: 'hi', korean: 'ko' };
  function fileLang(name) {
    var words = String(name || '').replace(/\.[^.]+$/, '').toLowerCase().split(/[^a-z؀-ۿ]+/);
    for (var i = 0; i < words.length; i++) if (LANG_WORDS[words[i]]) return LANG_WORDS[words[i]];
    return '';
  }
  function showKey(name) { var k = normT(plainAnimeTitle(name)); return SHOW_SHORT[k.replace(/\s+/g, '')] ? normT(SHOW_SHORT[k.replace(/\s+/g, '')]) : k; }
  // Resolves to { found, folder, shows: [{ name, key, files: [{ rel, season, ep }] }] }.
  function dubScan(force) {
    if (!HAS_DUB) return Promise.resolve(DUB.lib = DUB.lib || { found: false, shows: [], unsupported: true });
    if (DUB.lib && !force) return Promise.resolve(DUB.lib);
    if (DUB.scanning) return DUB.scanning;
    DUB.scanning = new Promise(function (ok) {
      var done = false, fin = function (r) { if (!done) { done = true; DUB.scanning = null; DUB.lib = r; ok(r); } };
      setTimeout(function () { fin({ found: false, shows: [], media: [], error: true }); }, 40000);
      var use = function (ix) { try { if (plOn()) plFromScan(ix); } catch (e) {} fin(ix); };
      // The service couldn't see a stick (LG Developer Mode can hide USB from it): the app reads the stick itself.
      var fallback = function (svcR) {
        fileScan().then(function (fr) {
          if (fr && fr.found) { var ix = usbIndex(fr, 'file://'); ix.via = 'app'; ix.sticks = fr.mounts.length; use(ix); return; }
          if (svcR) { var ix2 = usbIndex(svcR, 'http://127.0.0.1:' + (svcR.port || 17862) + '/usb/'); ix2.sticks = Math.max(svcR.sticks || 0, fr ? fr.sticks : 0); use(ix2); }
          else fin({ found: false, shows: [], media: [], error: true, sticks: fr ? fr.sticks : 0 });
        });
      };
      try {
        DUB.bridge = lunaCall('usbScan', {}, function (r) {
          if (!r || r.returnValue === false || r.ok === false) { fallback(null); return; }
          if (!r.found) { fallback(r); return; }
          var port = r.port || 17862, ix = usbIndex(r, 'http://127.0.0.1:' + port + '/usb/');
          ix.sticks = r.sticks || 0; ix.via = 'service'; ix.onTv = !!r.onTv;
          use(ix);
        });
      } catch (e) { fallback(null); }
    });
    return DUB.scanning;
  }
  /* Reading the stick from the app itself (file:// paths through the TV's web engine), for when the background service
     is kept away from USB sticks. Same folder rules as the service's scan; nothing is copied or changed. */
  var FILE_ROOTS = ['/tmp/usb', '/media/usb', '/mnt/usb', '/media/external', '/run/media', '/mnt/media', '/media'];
  function fileUrl(dir) { return 'file://' + String(dir).split('/').map(function (s) { return encodeURIComponent(s); }).join('/') + '/'; }
  // A folder's contents as [{ n, dir, size }], or null if the TV won't show it.
  function fileList(dir) {
    return new Promise(function (ok) {
      var done = false, fin = function (v) { if (!done) { done = true; ok(v); } }, x;
      setTimeout(function () { try { x.abort(); } catch (e) {} fin(null); }, 5000);
      try {
        x = new XMLHttpRequest();
        x.open('GET', fileUrl(dir), true);
        x.onload = function () { fin(x.responseText ? parseListing(x.responseText) : null); };
        x.onerror = function () { fin(null); };
        x.send();
      } catch (e) { fin(null); }
    });
  }
  // The web engine's folder page: addRow("name","url",isFolder,size,...) lines, or plain links.
  function parseListing(html) {
    var out = [], m, re = /addRow\("((?:[^"\\]|\\.)*)","(?:[^"\\]|\\.)*",\s*(\d)\s*,\s*(\d+)/g;
    while ((m = re.exec(html))) {
      var n; try { n = JSON.parse('"' + m[1] + '"'); } catch (e) { n = m[1]; }
      if (n && n !== '..' && n !== '.' && n.charAt(0) !== '.') out.push({ n: n, dir: m[2] === '1', size: +m[3] || 0 });
    }
    if (!out.length) {
      var re2 = /<a\s+href="([^"?#]+)"/gi;
      while ((m = re2.exec(html))) {
        var h; try { h = decodeURIComponent(m[1]); } catch (e) { h = m[1]; }
        if (/^(\.\.?\/?|\w+:.*|\/.*)$/.test(h)) continue;
        out.push({ n: h.replace(/\/$/, ''), dir: /\/$/.test(h), size: 0 });
      }
    }
    return out.length || /addRow|<a\s/i.test(html) ? out : null;
  }
  var VF_RX = /^(vulture[\s_-]*(audio|media|data|dubs?))$/i;
  function fileScan() {
    var mounts = [], sticks = 0, items = [], LIMIT = 30000;
    var AUD = /\.(m4a|aac|mp3|wav|flac|ogg|oga|opus|mka)$/i, VID = /\.(mp4|m4v|mkv|mov|ts|m2ts|webm|avi)$/i, SUB = /\.(srt|vtt)$/i;
    var seasonOf = function (n) {
      var m = String(n || '').match(/^(?:season|s|series|الموسم)\s*[-_ ]?\s*0*(\d{1,3})$/i); if (m) return +m[1];
      var w = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
      m = String(n || '').match(/^season\s+(one|two|three|four|five|six|seven|eight|nine|ten)$/i); return m ? w[m[1].toLowerCase()] : 0;
    };
    var LANGS = { english: 'en', eng: 'en', en: 'en', arabic: 'ar', ar: 'ar', 'عربي': 'ar', french: 'fr', fr: 'fr', spanish: 'es', es: 'es', japanese: 'ja', ja: 'ja', german: 'de', italian: 'it', portuguese: 'pt' };
    var catOf = function (n) { n = String(n).toLowerCase().replace(/[^a-z0-9]+/g, ''); return /^anime/.test(n) ? 'anime' : /^(tvshows?|tv|series|shows)$/.test(n) ? 'tv' : /^(movies?|films?)$/.test(n) ? 'movies' : ''; };
    var j = function (a, b) { return a ? a + '/' + b : b; };
    var push = function (m, rel, e, info) {
      if (items.length >= LIMIT) return;
      items.push({ m: mounts[m], rel: rel, name: e.n, size: e.size, mt: 0, kind: AUD.test(e.n) ? 'audio' : VID.test(e.n) ? 'video' : 'sub',
        root: info.root, cat: info.cat || '', title: info.title || '', lang: info.lang || '', season: info.season || 0 });
    };
    var seq = function (list, fn) { return list.reduce(function (p, x) { return p.then(function () { return fn(x); }); }, Promise.resolve()); };
    var title = function (m, relDir, info, depth) {
      return fileList(mounts[m] + '/' + relDir).then(function (l) {
        return seq(l || [], function (e) {
          var rel = j(relDir, e.n);
          if (e.dir) {
            if (depth > 3) return;
            var s = seasonOf(e.n), lg = info.root === 'audio' ? LANGS[e.n.toLowerCase().trim()] || '' : '';
            return title(m, rel, { root: info.root, cat: info.cat, title: info.title, lang: lg || info.lang, season: s || info.season }, depth + 1);
          }
          if ((info.root === 'audio' ? AUD : VID).test(e.n) || SUB.test(e.n)) push(m, rel, e, info);
        });
      });
    };
    var category = function (m, relDir, root, cat) {
      return fileList(mounts[m] + '/' + relDir).then(function (l) {
        return seq(l || [], function (e) {
          var rel = j(relDir, e.n);
          if (e.dir) return title(m, rel, { root: root, cat: cat, title: e.n, lang: '', season: 0 }, 0);
          if (cat === 'movies' && (root === 'audio' ? AUD : VID).test(e.n)) push(m, rel, e, { root: root, cat: cat, title: e.n.replace(/\.[^.]+$/, '') });
        });
      });
    };
    // Find the sticks: folders up to 3 levels under the usual places that hold a Vulture folder.
    var walk = function (d, depth) {
      if (depth > 3 || mounts.length > 8) return Promise.resolve();
      return fileList(d).then(function (l) {
        if (!l) return;
        if (depth >= 1 && l.length && /\/(sd[a-z]\d*|usb\d*)$/i.test(d)) sticks++;
        if (l.some(function (e) { return e.dir && (VF_RX.test(e.n) || / audio$/i.test(e.n)); })) { if (mounts.indexOf(d) < 0) mounts.push(d); return; }
        return seq(l.filter(function (e) { return e.dir && e.n !== 'developer' && e.n !== 'internal'; }), function (e) { return walk(d + '/' + e.n, depth + 1); });
      });
    };
    return seq(FILE_ROOTS, function (r) { return walk(r, 0); }).then(function () {
      return seq(mounts.map(function (d, i) { return i; }), function (m) {
        return fileList(mounts[m]).then(function (l) {
          return seq((l || []).filter(function (e) { return e.dir; }), function (e) {
            var t = e.n.toLowerCase().replace(/[\s_-]+/g, '');
            if (t === 'vultureaudio' || t === 'vulturemedia') {
              var root = t === 'vultureaudio' ? 'audio' : 'media';
              return fileList(mounts[m] + '/' + e.n).then(function (l2) {
                return seq((l2 || []).filter(function (x) { return x.dir; }), function (x) {
                  var c = catOf(x.n);
                  return c ? category(m, e.n + '/' + x.n, root, c) : title(m, e.n + '/' + x.n, { root: root, cat: '', title: x.n, lang: '', season: 0 }, 0);
                });
              });
            }
            if (/^vulture[\s_-]*dubs?$/i.test(e.n)) return category(m, e.n, 'audio', '');
            if (/ audio$/i.test(e.n)) return title(m, e.n, { root: 'audio', cat: '', title: e.n.replace(/ audio$/i, ''), lang: '', season: 0 }, 0);
          });
        });
      });
    }).then(function () {
      return { found: mounts.length > 0, mounts: mounts.map(function (d) { return { name: d.split('/').pop() }; }), items: items, sticks: Math.max(sticks, mounts.length), truncated: items.length >= LIMIT };
    }, function () { return { found: false, mounts: [], items: [], sticks: sticks }; });
  }
  /* The USB library index (spec §9): external audio grouped by show (and language), personal videos kept for the
     personal-media library. Duplicates (same show, language, season, episode) keep the first file and are counted.
     Each file's identity is its path inside the stick + size, so a stick that mounts somewhere else is still recognised. */
  function usbIndex(r, base) {
    var shows = {}, order = [], media = [], dup = 0, unmatched = 0, subs = [];
    arr(r.items).forEach(function (it) {
      var url = base + it.m + '/' + String(it.rel).split('/').map(function (s) { return encodeURIComponent(s); }).join('/');
      if (it.kind === 'sub') { subs.push({ rel: it.rel, url: url }); return; }
      if (it.root === 'media') { media.push({ rel: it.rel, url: url, cat: it.cat, title: it.title, season: it.season, name: it.name, size: it.size, mt: it.mt }); return; }
      var x = dubEpNum({ name: it.name, season: it.season, title: it.title });
      var key = showKey(it.title), lang = it.lang || '';
      if (!key) { unmatched++; return; }
      if (it.cat === 'movies') {
        // Movies: "Interstellar (2014)/English.m4a" — the file name is the language (or a loose "Interstellar (2014).m4a").
        x = { s: 0, e: 0 }; if (!lang) lang = fileLang(it.name);
      } else if (!x.e) { unmatched++; return; }
      // Files with no language folder get the language you set for that folder (or for all untagged files), if any.
      if (!lang) lang = (load('usbLang', {})[key]) || CFG.usbLangDefault || '';
      var sh = shows[key + '|' + lang];
      if (!sh) { sh = shows[key + '|' + lang] = { name: it.title, key: key, cat: it.cat, lang: lang, year: +cleanTitle(it.title).year || 0, files: [], dup: 0 }; order.push(sh); }
      // Season: as found (1 when the name doesn't say), 0 only for specials / OVAs, and 0 for movies.
      var season = it.cat === 'movies' ? 0 : x.special ? 0 : (x.s || 1);
      if (sh.files.some(function (f) { return f.season === season && f.ep === x.e; })) { dup++; sh.dup++; return; }
      sh.files.push({ rel: it.rel, url: url, season: season, ep: x.e, special: !!x.special, size: it.size, mt: it.mt, id: it.rel + '|' + it.size });
    });
    order.forEach(function (sh) { sh.files.sort(function (a, b) { return (a.season - b.season) || (a.ep - b.ep); }); });
    return { found: !!r.found, mounts: arr(r.mounts).map(function (m) { return m.name; }), shows: order, media: media, subs: subs, dup: dup, unmatched: unmatched, truncated: !!r.truncated };
  }
  // Every name a show is known by (its own, its TMDB name, AniList's names, folders you matched to it yourself).
  function showNames(sr, alt) {
    var names = {}; names[showKey(sr.name)] = 1; if (alt) names[showKey(alt)] = 1;
    var c = pkCache('al2.' + plainAnimeTitle(sr.name).toLowerCase() + '|' + (cleanTitle(sr.name).year || ''), 30);
    if (c && c.m) c.m.names.forEach(function (n) { names[n] = 1; });
    var map = load('usbMap', {}); Object.keys(map).forEach(function (k) { if (names[map[k]]) names[k] = 1; });
    return names;
  }
  // The file for this episode, matched by the show's name (also its other names from AniList) and season/episode.
  // lang: a language you picked on the show's page (the Original | Dub switch) goes first.
  function dubFor(ep, lang) {
    var lib = DUB.lib; if (!lib || !lib.shows.length || !ep || !ep._sr) return null;
    var names = showNames(ep._sr, ep._series);
    var season = +ep._season || 1, n = +(ep.episode_num || (ep._i + 1)) || 0;
    // Several languages for the same show: the one you picked (or prefer for anime) first.
    var want = lang || ((CFG.audioPref || {}).anime) || '';
    var cands = lib.shows.filter(function (s) { return names[s.key]; }).sort(function (a, b) { return (b.lang === want ? 1 : 0) - (a.lang === want ? 1 : 0); });
    for (var i = 0; i < cands.length; i++) {
      var f = cands[i].files.filter(function (x) { return x.season === season && x.ep === n; })[0];
      if (f) { dlog('File match: S' + season + 'E' + n + ' → ' + safeUrl(f.url) + (cands[i].lang ? ' [' + cands[i].lang + ']' : '')); return { key: cands[i].key, url: f.url, id: f.id, lang: cands[i].lang, season: season, ep: n, size: f.size }; }
    }
    // Nothing: say what was looked for and what exists, so a naming problem is easy to spot.
    dlog('File match: none for S' + season + 'E' + n + ' · names tried: ' + Object.keys(names).slice(0, 8).join(' | ') + ' · ' +
      (cands.length ? cands.map(function (s) { var by = {}; s.files.forEach(function (x) { by[x.season] = (by[x.season] || []).concat([x.ep]); });
        return s.name + (s.lang ? '/' + s.lang : '') + ' has ' + Object.keys(by).map(function (k) { return 'S' + k + ':E' + by[k].sort(function (a, b) { return a - b; }).slice(0, 30).join(','); }).join(' '); }).join(' ; ')
        : 'no library show matched these names (library: ' + lib.shows.slice(0, 10).map(function (s) { return s.key; }).join(', ') + ')'));
    return null;
  }
  /* ---------- Your own movies, shows and anime from USB (spec §10) ----------
     VultureMedia/Movies/Interstellar (2014).mp4 (or a folder per movie), VultureMedia/TV Shows|Anime/<Show>/Season 1/Episode 01.mkv.
     They join the normal catalogue as cards with a small "USB" label, get their artwork and details from TMDB (the
     key already set up), and use the normal pages, search, genres, My List, Continue Watching and player.
     The last index is remembered (plib), so titles stay listed while the stick is out; they just say the stick is
     needed. A title your subscription also has stays one card, with a choice of copy. Nothing on the stick is ever
     changed or deleted: "Remove" only hides the title here. Only when "Your own movies and shows" is on, never in
     kids profiles (USB files can't be checked for age). */
  var PL = { movies: [], shows: [], by: {}, avail: null, built: 0 };
  function plOn() { return HAS_DUB && CFG.personal === 'on' && !isKids(); }
  function plHash(s) { var h = 5381; s = String(s); for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function plExt(n) { var m = /\.(\w+)$/.exec(n || ''); return m ? m[1].toLowerCase() : 'mp4'; }
  // From the scan (or the remembered index): movies and shows as catalogue items.
  function plBuild(items, availSet) {
    var hide = load('pmHide', {}), fix = load('pmMap', {}), art = load('pmArt', {}), movies = [], shows = {}, order = [];
    PL.by = {}; if (availSet) PL.avail = availSet; else availSet = PL.avail;
    arr(items).forEach(function (it) {
      var ct = cleanTitle(it.title || it.name), isEp = it.cat !== 'movies' && (it.season || dubEpNum({ name: it.name, title: it.title }).e);
      if (!isEp) {
        var mk = 'm:' + normT(ct.title) + '|' + (ct.year || ''); if (hide[mk] || PL.by[mk]) return;
        var m = { stream_id: 'usb' + plHash(mk), name: ct.year ? ct.title + ' (' + ct.year + ')' : ct.title, stream_icon: art[mk] || '', category_id: 'usb-mov', added: String(Math.floor((it.mt || 0) / 1000)),
          container_extension: plExt(it.name), _url: it.url, _personal: { key: mk, rel: it.rel, size: it.size, avail: !availSet || !!availSet[it.rel] } };
        if (fix[mk]) { m.tmdb = fix[mk]; m._tmFixed = true; }
        movies.push(m); PL.by[mk] = m; return;
      }
      var sk = 's:' + normT(ct.title) + '|' + (ct.year || ''); if (hide[sk]) return;
      var sh = shows[sk];
      if (!sh) {
        sh = shows[sk] = { series_id: 'usb' + plHash(sk), name: ct.year ? ct.title + ' (' + ct.year + ')' : ct.title, cover: art[sk] || '', category_id: 'usb-ser', last_modified: '0',
          _personal: { key: sk, cat: it.cat || 'tv', eps: {}, avail: false } };
        if (fix[sk]) { sh.tmdb = fix[sk]; sh._tmFixed = true; }
        order.push(sh); PL.by[sk] = sh;
      }
      var x = dubEpNum({ name: it.name, season: it.season, title: it.title }), s = x.special ? 0 : (x.s || 1);
      if (!x.e) return;
      var list = sh._personal.eps[s] = sh._personal.eps[s] || [];
      if (list.some(function (e) { return +e.episode_num === x.e; })) return;   // duplicates: the first one found
      var ok = !availSet || !!availSet[it.rel];
      list.push({ id: 'usb' + plHash(it.rel + '|' + it.size), episode_num: x.e, title: 'Episode ' + x.e, container_extension: plExt(it.name), _url: it.url, _usbRel: it.rel, _pavail: ok, info: {} });
      if (ok) sh._personal.avail = true;
      sh.last_modified = String(Math.max(+sh.last_modified, Math.floor((it.mt || 0) / 1000)));
    });
    order.forEach(function (sh) { Object.keys(sh._personal.eps).forEach(function (k) { sh._personal.eps[k].sort(function (a, b) { return a.episode_num - b.episode_num; }); }); });
    PL.movies = movies; PL.shows = order; PL.built = Date.now(); S.plCache = {};
  }
  // After a USB scan: remember the index (paths, sizes, names; no media) and rebuild with what's plugged in now.
  function plFromScan(r) {
    if (!r || r.error) return;
    var now = arr(r.media).map(function (m) { return { rel: m.rel, url: m.url, cat: m.cat, title: m.title, season: m.season, name: m.name, size: m.size, mt: m.mt }; });
    var old = load('plib', null), byRel = {}, availSet = {};
    now.forEach(function (m) { byRel[m.rel] = m; availSet[m.rel] = 1; });
    // Titles from a stick that's out right now stay listed (marked unavailable); a stick that's back is recognised by its paths.
    if (old && old.items && r.found) arr(old.items).forEach(function (m) { if (!byRel[m.rel]) byRel[m.rel] = m; });
    else if (old && old.items && !r.found) arr(old.items).forEach(function (m) { byRel[m.rel] = m; });
    var all = Object.keys(byRel).map(function (k) { return byRel[k]; });
    if (all.length) save('plib', { v: 1, at: Date.now(), items: all.slice(0, 20000) });
    plBuild(all, availSet);
    plArtwork();
  }
  function plReady() {
    if (!plOn()) return Promise.resolve(PL);
    if (!PL.built) { var old = load('plib', null); if (old && old.items) plBuild(old.items, {}); }
    if (DUB.lib) return Promise.resolve(PL);
    return dubScan().then(function () { return PL; });
  }
  // Posters for the cards: TMDB's, looked up once per title (remembered), a few at a time.
  function plArtwork() {
    if (!TM.key()) return;
    var art = load('pmArt', {}), todo = PL.movies.concat(PL.shows).filter(function (x) { return !art[x._personal.key] && !x._artTried; }).slice(0, 60);
    var next = function () {
      var x = todo.shift(); if (!x) return;
      x._artTried = true;
      var kind = x.series_id != null ? 'tv' : 'movie';
      var p = x._tmFixed ? TM.details(kind, x, null) : TM.search(kind, x.name);
      p.then(function (t) {
        if (t && t.poster_path) {
          var u = TM.img(t.poster_path, 'w342'); art = load('pmArt', {}); art[x._personal.key] = u; save('pmArt', art);
          if (kind === 'tv') x.cover = u; else x.stream_icon = u;
        }
      }, function () {}).then(function () { setTimeout(next, 250); });
    };
    next(); next();
  }
  // Mixed into the provider's lists: one card per title (a title your subscription also has gets the USB copy attached).
  function plInto(list, kind) {
    if (!plOn() || !(kind === 'tv' ? PL.shows.length : PL.movies.length)) return list;
    var own = kind === 'tv' ? PL.shows : PL.movies, idx = {};
    list.forEach(function (m) { if (m._personal) return; var k = normT(m.name) + '|' + (cleanTitle(m.name).year || ''); idx[k] = idx[k] || m; idx[normT(m.name) + '|'] = idx[normT(m.name) + '|'] || m; });
    var extra = [];
    own.forEach(function (p) {
      var y = cleanTitle(p.name).year || '', hit = idx[normT(p.name) + '|' + y] || (!y ? idx[normT(p.name) + '|'] : null);
      if (hit) { hit._usb = p; p._sub = hit; } else extra.push(p);
    });
    return list.concat(extra);
  }
  function plCats(kind) { return plOn() && (kind === 'tv' ? PL.shows.length : PL.movies.length) ? [{ category_id: kind === 'tv' ? 'usb-ser' : 'usb-mov', category_name: kind === 'tv' ? 'Your USB Shows & Anime' : 'Your USB Movies' }] : []; }
  ACT.plRescan = function () {
    toast(arOr('Looking at your USB sticks…', 'جارٍ فحص ذاكرة USB…'), 2500);
    dubScan(true).then(function () { toast(PL.movies.length + ' movies · ' + PL.shows.length + ' shows', 3500); drawSettings(); S.cache = {}; });
  };
  ACT.plUnhide = function () { save('pmHide', {}); var old = load('plib', null); if (old) plBuild(old.items, PL.avail); S.cache = {}; toast(arOr('Removed titles are back', 'عادت العناوين المحذوفة')); drawSettings(); };
  // Manage: every USB title, with Fix Match (pick the right TMDB title) and Remove from Library (hides it; the file stays).
  ACT.plManage = function () {
    var all = PL.movies.concat(PL.shows);
    var el = $('#cfm'); if (!el) { el = document.createElement('div'); el.id = 'cfm'; document.body.appendChild(el); }
    var prev = document.activeElement;
    el.innerHTML = '<div class="cfm-box pl-box"><h2>' + esc(arOr('Your USB titles', 'عناوينك على USB')) + '</h2><div class="pl-list">' + (all.length ? all.map(function (x, i) {
      return '<div class="pl-row"><span><b>' + esc(cleanTitle(x.name).title) + '</b><small>' + esc((x.series_id != null ? arOr('Show', 'مسلسل') : arOr('Movie', 'فيلم')) + (x._tmFixed ? arOr(' · matched by you', ' · مطابقة يدوية') : '') + (x._sub ? arOr(' · also on your subscription', ' · موجود في اشتراكك') : '')) + '</small></span>' +
        '<button class="f btn" data-pl="fix" data-i="' + i + '">' + esc(arOr('Fix Match', 'تصحيح المطابقة')) + '</button><button class="f btn" data-pl="hide" data-i="' + i + '">' + esc(arOr('Remove', 'إزالة')) + '</button></div>';
    }).join('') : '<p>' + esc(arOr('No titles found yet. Put them in VultureMedia on a USB stick, then Scan Again.', 'لا توجد عناوين بعد.')) + '</p>') + '</div>' +
      '<div class="cfm-btns"><button class="f btn red" data-pl="close">' + esc(arOr('Done', 'تم')) + '</button></div></div>';
    el.hidden = false; CFM.open = true; CFM.prev = prev;
    CFM.close = function () { el.hidden = true; el.innerHTML = ''; CFM.open = false; if (prev && document.body.contains(prev)) prev.focus(); };
    el.onclick = function (e) {
      var b = e.target.closest && e.target.closest('[data-pl]'); if (!b) return;
      var a = b.getAttribute('data-pl'), x = all[+b.getAttribute('data-i')];
      if (a === 'close') { CFM.close(); return; }
      if (a === 'hide' && x) {
        CFM.close();
        confirmBox(arOr('Remove "' + cleanTitle(x.name).title + '" from your library?', 'إزالة "' + cleanTitle(x.name).title + '" من مكتبتك؟'), arOr('It\'s only hidden in ' + APP + '. The file on your USB stick isn\'t touched.', 'يُخفى في ' + APP_AR + ' فقط. لا يُمس الملف على ذاكرة USB.'),
          arOr('Remove', 'إزالة'), function () { var h = load('pmHide', {}); h[x._personal.key] = 1; save('pmHide', h); var old = load('plib', null); if (old) plBuild(old.items, PL.avail); S.cache = {}; toast(arOr('Removed from your library', 'أُزيل من مكتبتك')); });
        return;
      }
      if (a === 'fix' && x) { CFM.close(); plFix(x); }
    };
    var f = $('[data-pl]', el); if (f) f.focus();
  };
  // Fix Match: type the real title, then pick it from TMDB's results (poster, year, description). Remembered.
  function plFix(x) {
    var kind = x.series_id != null ? 'tv' : 'movie';
    nameDialog(arOr('What is it called?', 'ما اسمه؟'), cleanTitle(x.name).title, arOr('Search', 'بحث'), function (q) {
      TM.get('search/' + kind, '&query=' + enc(q)).then(function (d) {
        var res = arr(d && d.results).slice(0, 6), el = $('#cfm'), prev = document.activeElement;
        el.innerHTML = '<div class="cfm-box pl-box"><h2>' + esc(arOr('Which one is it?', 'أيها هو؟')) + '</h2><div class="pl-list">' + (res.length ? res.map(function (r, i) {
          var y = String(r.release_date || r.first_air_date || '').slice(0, 4);
          return '<button class="f pl-pick" data-pk="' + i + '">' + (r.poster_path ? '<img src="' + esc(TM.img(r.poster_path, 'w92')) + '" alt="">' : '<i></i>') +
            '<span><b>' + esc(r.title || r.name) + (y ? ' (' + y + ')' : '') + '</b><small>' + esc(String(r.overview || '').slice(0, 140)) + '</small></span></button>';
        }).join('') : '<p>' + esc(arOr('Nothing found. Try another spelling.', 'لم يُعثر على شيء. جرّب تهجئة أخرى.')) + '</p>') + '</div><div class="cfm-btns"><button class="f btn" data-pk="no">' + esc(arOr('Cancel', 'إلغاء')) + '</button></div></div>';
        el.hidden = false; CFM.open = true; CFM.prev = prev;
        CFM.close = function () { el.hidden = true; el.innerHTML = ''; CFM.open = false; };
        el.onclick = function (e) {
          var b = e.target.closest && e.target.closest('[data-pk]'); if (!b) return;
          var v = b.getAttribute('data-pk'); if (v === 'no') { CFM.close(); return; }
          var r = res[+v]; if (!r) return;
          var fix = load('pmMap', {}); fix[x._personal.key] = r.id; save('pmMap', fix);
          var art = load('pmArt', {}); if (r.poster_path) art[x._personal.key] = TM.img(r.poster_path, 'w342'); save('pmArt', art);
          var old = load('plib', null); if (old) plBuild(old.items, PL.avail); S.cache = {};
          CFM.close(); toast(arOr('Matched to ', 'تمت المطابقة مع ') + (r.title || r.name), 3000);
        };
        var f = $('[data-pk]', el); if (f) f.focus();
      }, function () { toast(arOr('Couldn\'t reach TMDB. Try again.', 'تعذّر الوصول إلى TMDB.'), 3500); });
    });
  }
  // Home: your USB titles get their own rows (even one title is worth a row here), newest additions first.
  function plRows(box) {
    var tok = S.tok, at = box.lastElementChild;
    plReady().then(function () {
      if (tok !== S.tok) return;
      var add = function (title, list, kind, ln) {
        if (!list.length) return;
        S.lists[ln] = list;
        var html = '<section class="hrow"><h2><button class="f rowlink" data-act="openCat" data-v="' + (kind === 'series' ? 'series' : 'movies') + '" data-c="' + (kind === 'series' ? 'usb-ser' : 'usb-mov') + '">' + esc(title) +
          '<span class="explore">Explore all' + ICON.chevron + '</span></button></h2><div class="hscroll">' + list.map(function (m, i) { return posterCard(m, i, ln, kind === 'series' || m.series_id != null ? 'series' : 'movies'); }).join('') + '</div></section>';
        if (at && at.parentNode) at.insertAdjacentHTML('afterend', html); else box.insertAdjacentHTML('beforeend', html);
        at = (at && at.nextElementSibling) || box.lastElementChild;
        artObserve(at);
      };
      var recent = PL.movies.concat(PL.shows).slice().sort(function (a, b) { return (+(b.added || b.last_modified) || 0) - (+(a.added || a.last_modified) || 0); }).slice(0, 20);
      if (PL.movies.length + PL.shows.length > 4) add(arOr('Recently Added to USB', 'أضيف مؤخراً إلى USB'), recent, 'mixed', 'plRecent' + tok);
      add(arOr('Your USB Movies', 'أفلامك على USB'), PL.movies.slice(0, 30), 'movies', 'plMov' + tok);
      add(arOr('Your USB Shows & Anime', 'مسلسلاتك وأنميك على USB'), PL.shows.slice(0, 30), 'series', 'plSer' + tok);
    });
  }
  // The show page's data for a USB show (same shape as the provider's get_series_info).
  function plSeriesInfo(sr) { var eps = {}; Object.keys(sr._personal.eps).forEach(function (k) { eps[k] = sr._personal.eps[k].slice(); }); return { info: { name: sr.name, cover: sr.cover }, episodes: eps }; }
  // Plays only when the stick with that file is plugged in (it checks again if it isn't sure).
  function plCanPlay(rel) {
    if (!rel) return Promise.resolve(true);
    return dubScan(true).then(function (r) { return !!(r && arr(r.media).some(function (m) { return m.rel === rel; })); });
  }
  // A movie's own audio file: same title (and the same year, give or take one, when both are known).
  // Several languages: the one you prefer for movies first. Your own match (usbMap) counts too.
  function dubForMovie(m, lang) {
    var lib = DUB.lib; if (!lib || !lib.shows.length || !m) return null;
    var key = showKey(String(m.name || '').replace(MV_DUB, ' ')), year = +cleanTitle(m.name).year || 0, map = load('usbMap', {});
    var want = lang || ((CFG.audioPref || {}).movies) || '';
    var cands = lib.shows.filter(function (s) {
      if (s.cat && s.cat !== 'movies') return false;
      if (s.key !== key && map[s.key] !== key) return false;
      return !year || !s.year || Math.abs(s.year - year) <= 1;
    }).sort(function (a, b) { return (b.lang === want ? 1 : 0) - (a.lang === want ? 1 : 0); });
    var s = cands[0], f = s && s.files[0];
    return f ? { key: s.key, url: f.url, id: f.id, lang: s.lang, season: 0, ep: 0, size: f.size, movie: true } : null;
  }
  function curMovie() { var it = P.cur; return it && it.kind === 'vod' && it.ref && it.ref.type === 'movie' ? it.ref.item : null; }
  function curEp() { var it = P.cur; return it && it.kind === 'vod' && it.ref && it.ref.type === 'episode' ? it.ref.item : null; }
  // This episode's own dub file, or null. Starts the USB check the first time (the panel refreshes when it's done).
  // External audio is used only when you haven't turned it off (setup / Personalize). Before the setup existed it was
  // always available, so a device that never answered keeps it.
  function extAudioOn() { return CFG.extAudio !== 'off' && CFG.extAudio !== 'later'; }
  function asOwnDub() {
    if (!HAS_DUB || !(curEp() || curMovie()) || !extAudioOn()) return null;
    if (!DUB.lib) { var it = P.cur; dubScan().then(function () { if (P.asOpen && P.cur === it) openAS(true); }); return null; }
    return curEp() ? dubFor(curEp()) : dubForMovie(curMovie());
  }
  /* ---------- Playing your dub without the TV's media player (LG TVs) ----------
     LG TVs can't play an audio file and a video at the same time: the picture goes black. So on the TV an M4A dub is
     read a few seconds at a time (Range requests to the app's own service), its AAC frames are decoded by the app
     itself (Web Audio, in software) and played straight to the speakers on the video's clock. To the rest of the app
     it behaves like an <audio> element (currentTime, play, pause, playbackRate, duration, paused). */
  var WA_CH = 12;   // seconds of audio decoded at a time
  function waOk() { return !!((window.AudioContext || window.webkitAudioContext) && window.fetch && window.DataView && window.Uint8Array); }
  function waRange(url, a, b) {
    return fetch(url, { headers: { Range: 'bytes=' + a + '-' + b } }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.arrayBuffer().then(function (buf) { return r.status === 200 && buf.byteLength > b - a + 1 ? buf.slice(a, b + 1) : buf; });
    });
  }
  // The file's index (the "moov" box), wherever it is in the file.
  function waMoov(url) {
    var pos = 0, steps = 0;
    var next = function () {
      if (++steps > 60) return Promise.reject(new Error('not an MP4/M4A file'));
      return waRange(url, pos, pos + 15).then(function (b) {
        if (b.byteLength < 8) throw new Error('not an MP4/M4A file');
        var dv = new DataView(b), size = dv.getUint32(0), u = new Uint8Array(b), type = String.fromCharCode(u[4], u[5], u[6], u[7]);
        if (size === 1) size = dv.getUint32(8) * 4294967296 + dv.getUint32(12);
        if (size < 8) throw new Error('not an MP4/M4A file');
        if (type === 'moov') return waRange(url, pos, pos + size - 1);
        pos += size; return next();
      });
    };
    return next();
  }
  // From the index: where every AAC frame is, how long it lasts, and the codec settings (for the ADTS headers).
  function waParse(buf) {
    var dv = new DataView(buf), u = new Uint8Array(buf);
    var typeAt = function (p) { return String.fromCharCode(u[p], u[p + 1], u[p + 2], u[p + 3]); };
    var kids = function (s, e) {
      var out = [], p = s;
      while (p + 8 <= e) {
        var sz = dv.getUint32(p), h = 8; if (sz === 1) { sz = dv.getUint32(p + 8) * 4294967296 + dv.getUint32(p + 12); h = 16; }
        if (sz < h || p + sz > e) break;
        out.push({ t: typeAt(p + 4), s: p + h, e: p + sz }); p += sz;
      }
      return out;
    };
    var find = function (l, t) { for (var i = 0; i < l.length; i++) if (l[i].t === t) return l[i]; return null; };
    var h0 = dv.getUint32(0) === 1 ? 16 : 8, traks = kids(h0, buf.byteLength).filter(function (b) { return b.t === 'trak'; });
    for (var ti = 0; ti < traks.length; ti++) {
      var mdia = find(kids(traks[ti].s, traks[ti].e), 'mdia'); if (!mdia) continue;
      var md = kids(mdia.s, mdia.e), hdlr = find(md, 'hdlr'); if (!hdlr || typeAt(hdlr.s + 8) !== 'soun') continue;
      var mdhd = find(md, 'mdhd'), v1 = u[mdhd.s] === 1;
      var ts = v1 ? dv.getUint32(mdhd.s + 20) : dv.getUint32(mdhd.s + 12);
      var minf = find(md, 'minf'), stbl = minf && find(kids(minf.s, minf.e), 'stbl'); if (!stbl) continue;
      var st = kids(stbl.s, stbl.e), stsd = find(st, 'stsd'), stts = find(st, 'stts'), stsc = find(st, 'stsc'), stsz = find(st, 'stsz'), stco = find(st, 'stco'), co64 = find(st, 'co64');
      if (!stsd || !stts || !stsc || !stsz || !(stco || co64)) continue;
      // The codec settings (AudioSpecificConfig) inside stsd → mp4a → esds.
      var es = -1; for (var q = stsd.s; q < stsd.e - 4; q++) if (u[q] === 0x65 && u[q + 1] === 0x73 && u[q + 2] === 0x64 && u[q + 3] === 0x73) { es = q + 4; break; }
      if (es < 0) throw new Error('not AAC audio');
      var dl = function (p) { var len = 0, i = 0, b; do { b = u[p + i]; len = (len << 7) | (b & 0x7f); i++; } while ((b & 0x80) && i < 4); return { len: len, n: i }; };
      var p = es + 4; if (u[p] !== 3) throw new Error('not AAC audio');
      var l = dl(p + 1); p += 1 + l.n; var fl = u[p + 2]; p += 3; if (fl & 0x80) p += 2; if (fl & 0x40) p += 1 + u[p]; if (fl & 0x20) p += 2;
      if (u[p] !== 4) throw new Error('not AAC audio');
      l = dl(p + 1); if (u[p + 1 + l.n] !== 0x40 && u[p + 1 + l.n] !== 0x67) throw new Error('not AAC audio');
      p += 1 + l.n + 13; if (u[p] !== 5) throw new Error('not AAC audio');
      l = dl(p + 1); var asc = u.subarray(p + 1 + l.n, p + 1 + l.n + l.len);
      var ot = asc[0] >> 3, fi = ((asc[0] & 7) << 1) | (asc[1] >> 7), ch = (asc[1] >> 3) & 15;
      if (ot === 5 || ot === 29) ot = 2;   // HE-AAC: sent as AAC-LC, the decoder finds the extra parts itself
      if (fi > 12 || ot < 1 || ot > 4 || !ch) throw new Error('unusual AAC settings');
      // Frame sizes, timing and positions.
      var n = dv.getUint32(stsz.s + 8), fixed = dv.getUint32(stsz.s + 4), size = new Uint32Array(n);
      for (var i = 0; i < n; i++) size[i] = fixed || dv.getUint32(stsz.s + 12 + i * 4);
      var times = new Float64Array(n + 1), tc = dv.getUint32(stts.s + 4), k = 0, acc = 0;
      for (var e = 0; e < tc; e++) { var cnt = dv.getUint32(stts.s + 8 + e * 8), dt = dv.getUint32(stts.s + 12 + e * 8); for (var c = 0; c < cnt && k < n; c++) { times[k++] = acc / ts; acc += dt; } }
      while (k <= n) times[k++] = acc / ts;
      var cb = stco || co64, nc = dv.getUint32(cb.s + 4), chunk = function (j) { return co64 ? dv.getUint32(cb.s + 8 + j * 8) * 4294967296 + dv.getUint32(cb.s + 12 + j * 8) : dv.getUint32(cb.s + 8 + j * 4); };
      var sc = dv.getUint32(stsc.s + 4), runs = [];
      for (var r = 0; r < sc; r++) runs.push([dv.getUint32(stsc.s + 8 + r * 12), dv.getUint32(stsc.s + 12 + r * 12)]);
      var off = new Float64Array(n), si = 0;
      for (var j = 0; j < nc && si < n; j++) {
        var per = 0; for (var rr = 0; rr < runs.length; rr++) if (runs[rr][0] <= j + 1) per = runs[rr][1];
        var o = chunk(j); for (var x = 0; x < per && si < n; x++) { off[si] = o; o += size[si]; si++; }
      }
      return { n: n, size: size, off: off, times: times, dur: times[n], ot: ot, fi: fi, ch: ch, pieces: Math.max(1, Math.ceil(times[n] / WA_CH)) };
    }
    throw new Error('no audio track');
  }
  function waFrameAt(m, t) { var lo = 0, hi = m.n; while (lo < hi) { var mid = (lo + hi) >> 1; if (m.times[mid] < t) lo = mid + 1; else hi = mid; } return lo; }
  // One piece (about 12 s): fetch its frames, give each an ADTS header, decode. Two frames before it are decoded too
  // and skipped, so the start of each piece is clean.
  function waPiece(m, url, ctx, k) {
    var i0 = waFrameAt(m, k * WA_CH), i1 = k + 1 >= m.pieces ? m.n : waFrameAt(m, (k + 1) * WA_CH);
    if (i1 <= i0) return Promise.resolve({ ab: null, t0: m.times[i0], t1: m.times[i1], skip: 0 });
    // Two frames before and after the piece are decoded too (only the piece itself is played), so the joins are clean.
    var j0 = Math.max(0, i0 - 2), j1 = Math.min(m.n, i1 + 2), lo = Infinity, hi = 0, total = 0;
    for (var j = j0; j < j1; j++) { lo = Math.min(lo, m.off[j]); hi = Math.max(hi, m.off[j] + m.size[j]); total += m.size[j] + 7; }
    return waRange(url, lo, hi - 1).then(function (buf) {
      var src = new Uint8Array(buf), out = new Uint8Array(total), p = 0;
      for (var j = j0; j < j1; j++) {
        var len = m.size[j] + 7;
        out[p] = 0xFF; out[p + 1] = 0xF1; out[p + 2] = ((m.ot - 1) << 6) | (m.fi << 2) | (m.ch >> 2);
        out[p + 3] = ((m.ch & 3) << 6) | (len >> 11); out[p + 4] = (len >> 3) & 0xFF; out[p + 5] = ((len & 7) << 5) | 0x1F; out[p + 6] = 0xFC;
        out.set(src.subarray(m.off[j] - lo, m.off[j] - lo + m.size[j]), p + 7); p += len;
      }
      return new Promise(function (ok, bad) {
        var pr = ctx.decodeAudioData(out.buffer, ok, function (e) { bad(e || new Error('decode failed')); });
        if (pr && pr.catch) pr.catch(function () {});
      });
    }).then(function (ab) { return { ab: ab, t0: m.times[i0], t1: m.times[i1], skip: m.times[i0] - m.times[j0] }; });
  }
  function waDubPlayer() {
    var o = { isWA: true, _sched: {} }, url = '', meta = null, ctx = null, gain = null, playing = false, wantPlay = false, pos = 0, aCtx = 0, aPos = 0, rate = 1;
    var cache = {}, srcs = [], gen = 0, timer = 0, ls = {}, vol = 1, mute = false;
    var emit = function (n, x) { (ls[n] || []).forEach(function (f) { try { f(x); } catch (e) {} }); };
    o.addEventListener = function (n, f) { (ls[n] = ls[n] || []).push(f); };
    var getCtx = function () {
      if (!ctx) { var C = window.AudioContext || window.webkitAudioContext; ctx = DUB.ctx || (DUB.ctx = new C()); gain = ctx.createGain(); gain.connect(ctx.destination); gain.gain.value = mute ? 0 : vol; }
      return ctx;
    };
    var now = function () { return ctx ? ctx.currentTime : 0; };
    var cur = function () { var t = playing ? aPos + Math.max(0, now() - aCtx) * rate : pos; return meta ? Math.min(t, meta.dur) : t; };
    var stopAll = function () {
      gen++; o._sched = {}; clearInterval(timer); timer = 0;
      srcs.forEach(function (s) { try { s.onended = null; s.stop(0); } catch (e) {} try { s.disconnect(); } catch (e) {} });
      srcs = [];
    };
    var piece = function (k) {
      if (!cache[k]) {
        var t0 = Date.now();
        cache[k] = waPiece(meta, url, getCtx(), k).then(function (pc) {
          if (o._logged === undefined) o._logged = 0;
          if (o._logged++ < 4) dlog('Decoder: piece ' + k + ' (' + pc.t0.toFixed(1) + '–' + pc.t1.toFixed(1) + ' s) ready in ' + (Date.now() - t0) + ' ms' + (pc.ab ? ' · ' + pc.ab.sampleRate + ' Hz' : ' · empty'));
          return pc;
        }, function (e) { delete cache[k]; dlog('Decoder: piece ' + k + ' FAILED: ' + (e && (e.name || '') + ' ' + (e.message || e))); throw e; });
      }
      return cache[k];
    };
    var schedule = function () {
      if (!playing || !meta) return;
      var g = gen, p = cur(), k0 = Math.max(0, Math.min(meta.pieces - 1, Math.floor(p / WA_CH))), last = Math.min(meta.pieces - 1, Math.floor((p + 2 * WA_CH) / WA_CH));
      Object.keys(cache).forEach(function (x) { if (+x < k0 - 1 || +x > last + 1) delete cache[x]; });
      for (var k = k0; k <= last; k++) (function (k) {
        if (o._sched[k] === g) return; o._sched[k] = g;
        piece(k).then(function (pc) {
          if (g !== gen || !playing || !pc.ab) return;
          var when = aCtx + (pc.t0 - aPos) / rate, off = pc.skip, t = now() + 0.03;
          if (when < t) { off += (t - when) * rate; when = t; }
          var dur = Math.min(pc.ab.duration - off, (pc.t1 - pc.t0) - (off - pc.skip));
          if (dur <= 0.01) return;
          var s = ctx.createBufferSource(); s.buffer = pc.ab; s.playbackRate.value = rate; s.connect(gain);
          s.start(when, off, dur);
          srcs.push(s); s.onended = function () { var i = srcs.indexOf(s); if (i >= 0) srcs.splice(i, 1); };
          if (!o._ready) { o._ready = true; emit('canplay'); }
        }, function (e) { if (g === gen) { o.error = e; emit('error', e); } });
      })(k);
    };
    var start = function () {
      if (playing || !meta) return;
      getCtx();
      if (ctx.state !== 'running' && ctx.resume) {
        var st = ctx.state; dlog('Sound engine was ' + st + ', asking it to start');
        try { var rp = ctx.resume(); if (rp && rp.then) rp.then(function () { dlog('Sound engine now ' + ctx.state); }, function (e) { dlog('Sound engine refused to start: ' + (e && e.message)); }); } catch (e) { dlog('Sound engine resume error: ' + e.message); }
      }
      playing = true; aCtx = now() + 0.06; aPos = Math.min(pos, meta.dur); o._sched = {};
      schedule(); timer = setInterval(schedule, 1000);
    };
    o.play = function () { wantPlay = true; start(); return Promise.resolve(); };
    o.pause = function () { wantPlay = false; if (!playing) return; pos = cur(); playing = false; stopAll(); };
    o.load = function () {};
    o.getAttribute = function (n) { return n === 'src' ? (url || null) : null; };
    o.removeAttribute = function () { stopAll(); playing = false; wantPlay = false; url = ''; meta = null; cache = {}; pos = 0; o._ready = false; };
    Object.defineProperty(o, 'src', {
      get: function () { return url; },
      set: function (v) {
        o.removeAttribute(); url = v; var mine = v;
        var t0 = Date.now();
        waMoov(v).then(waParse).then(function (m) {
          if (url !== mine) return; meta = m;
          dlog('Decoder: file read in ' + (Date.now() - t0) + ' ms · ' + m.dur.toFixed(1) + ' s · ' + m.n + ' AAC frames · ' + (m.ch === 1 ? 'mono' : m.ch + ' ch') + ' · rate index ' + m.fi);
          emit('loadedmetadata'); if (wantPlay) start(); else piece(Math.floor(pos / WA_CH));
        }, function (e) { if (url === mine) { dlog('Decoder: could not read the file: ' + (e && e.message)); o.error = e; emit('error', e); } });
      }
    });
    Object.defineProperty(o, 'currentTime', { get: cur, set: function (x) { var was = playing; if (was) { playing = false; stopAll(); } pos = Math.max(0, +x || 0); if (meta) pos = Math.min(pos, meta.dur); if (was) start(); } });
    Object.defineProperty(o, 'paused', { get: function () { return !playing; } });
    Object.defineProperty(o, 'duration', { get: function () { return meta ? meta.dur : NaN; } });
    Object.defineProperty(o, 'readyState', { get: function () { return o._ready ? 4 : meta ? 1 : 0; } });
    Object.defineProperty(o, 'playbackRate', { get: function () { return rate; }, set: function (x) { x = +x || 1; if (Math.abs(x - rate) < 0.002) return; var was = playing; if (was) { pos = cur(); playing = false; stopAll(); } rate = x; if (was) start(); } });
    Object.defineProperty(o, 'volume', { get: function () { return vol; }, set: function (x) { vol = Math.max(0, Math.min(1, +x)); if (gain) gain.gain.value = mute ? 0 : vol; } });
    Object.defineProperty(o, 'muted', { get: function () { return mute; }, set: function (x) { mute = !!x; if (gain) gain.gain.value = mute ? 0 : vol; } });
    return o;
  }
  // The dub player for this file: on the LG TV an M4A plays through the app's own decoder (above); anything else,
  // and every other device, uses a normal <audio> element.
  function dubEl(url) {
    var path = String(url || '').split('?')[0];
    var wa = !!(url && IS_TV && waOk() && !CFG.dubNative && /\.(m4a|mp4|m4v)$/i.test(decodeURIComponent(path)));
    var hook = function (a) {
      a.addEventListener('error', function (e) { if (DUB.on && DUB.el === a) { dubOff('file error: ' + ((a.error && (a.error.message || ('code ' + a.error.code))) || (e && e.message) || 'unknown')); toast(a.isWA ? arOr('Couldn\'t read your dub file. Try converting it to M4A (AAC) with Make Dub Audio.', 'تعذّرت قراءة ملف الدبلجة.') : 'Couldn\'t play your dub file. MP3 or M4A files work best.', 6000); } });
      a.addEventListener('canplay', function () { if (DUB.el === a) dubSync(true); });
    };
    if (wa) {
      if (!DUB.wa) { DUB.wa = waDubPlayer(); hook(DUB.wa); }
      if (DUB.audio && DUB.el === DUB.audio) { try { DUB.audio.pause(); DUB.audio.removeAttribute('src'); DUB.audio.load(); } catch (e) {} }
      return (DUB.el = DUB.wa);
    }
    if (!DUB.audio) { var a = DUB.audio = document.createElement('audio'); a.preload = 'auto'; a.id = 'dubAudio'; player.appendChild(a); hook(a); }
    if (DUB.wa && DUB.el === DUB.wa) { DUB.wa.pause(); DUB.wa.removeAttribute('src'); }
    return (DUB.el = DUB.audio);
  }
  /* ---------- Vulture SmartSync (spec §4–5) ----------
     The video is the master clock. A profile maps video time → audio time with any number of sync points
     { v, a } (and "cut" points where the release was edited) plus a manual offset layered on top.
     Between two points the gap changes smoothly (gradual drift: the audio plays a touch faster or slower);
     at a cut it jumps (never blended across a known cut). Profiles are saved per audio file (its path + size,
     so a replaced file starts fresh) and survive restarts, USB reconnects and updates. A season-wide profile is
     only made when you ask for it; an episode's own profile always wins. Nothing here claims the content is
     "verified" in sync: it's your points and offset, applied. */
  var SS_SCHEMA = 1, SS_MAX_OFF = 120;
  function ssKey(d) { return 'ss.' + d.id; }
  function ssSeasonKey(d) { return 'ss.season.' + d.key + '.' + (d.lang || '') + '.' + d.season; }
  /* Dub timing for a whole show (every season, every episode) in one language: one offset (and speed correction) that
     you set once, on the show's page or while watching. Order used: an episode's own sync points, a season's sync
     points, the show's timing, then older episode / season offsets (from before 3.14) so nothing set earlier is lost. */
  function ssShowKey(d) { return 'ss.show.' + d.key + '.' + (d.lang || ''); }
  function ssProfile(d) {
    var p = load(ssKey(d), null), s = load(ssSeasonKey(d), null), sh = load(ssShowKey(d), null);
    var has = function (x) { return x && x.pts && x.pts.length; };
    if (p && p.v === SS_SCHEMA && has(p)) { p.src = 'episode'; return p; }
    if (has(s)) return { v: SS_SCHEMA, pts: s.pts.slice(), off: +s.off || 0, rate: +s.rate || 1, src: 'season', mod: 0 };
    if (sh) return { v: SS_SCHEMA, pts: [], off: +sh.off || 0, rate: +sh.rate || 1, src: 'show', mod: 0 };
    if (p && p.v === SS_SCHEMA) { p.src = 'episode'; return p; }
    var legacy = +load('dubOff.' + d.key, 0) || 0;   // the per-show shift from versions 2.8–3.6 keeps working
    return { v: SS_SCHEMA, pts: [], off: s ? (+s.off || 0) : legacy, rate: s ? (+s.rate || 1) : 1, src: s ? 'season' : legacy ? 'legacy' : 'new', mod: 0 };
  }
  function ssShowSave(d, off, rate) {
    save(ssShowKey(d), { v: SS_SCHEMA, off: Math.max(-SS_MAX_OFF, Math.min(SS_MAX_OFF, Math.round((+off || 0) * 1000) / 1000)), rate: +rate || 1, mod: Date.now(), show: d.key, lang: d.lang || '' });
  }
  // An offset or speed change with no sync points is the show's timing; with sync points it belongs to this episode.
  function ssSave(d, p, toSeason) {
    if (!toSeason && !(p.pts && p.pts.length)) {
      ssShowSave(d, p.off, p.rate); p.src = 'show';
      try { localStorage.removeItem('iptv.' + ssKey(d)); } catch (e) {}   // an older offset-only save here would otherwise hide it
      return;
    }
    var o = { v: SS_SCHEMA, pts: p.pts, off: Math.max(-SS_MAX_OFF, Math.min(SS_MAX_OFF, +p.off || 0)), rate: +p.rate || 1, mod: Date.now(), file: { id: d.id, size: d.size, show: d.key, s: d.season, e: d.ep, lang: d.lang || '' } };
    save(toSeason ? ssSeasonKey(d) : ssKey(d), o);
    if (!toSeason) p.src = 'episode';
  }
  function ssMap(p, t) {
    var pts = p.pts || [], off = +p.off || 0, o = function (q) { return q.a - q.v; };
    // No points: an optional speed correction (e.g. a 25 fps release against a 23.976 fps video) plus the offset.
    var r = +p.rate > 0.8 && +p.rate < 1.25 ? +p.rate : 1;
    if (!pts.length) return { a: t * r + off, rate: r };
    if (t <= pts[0].v) return { a: t + o(pts[0]) + off, rate: 1 };
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[i], p1 = pts[i + 1];
      if (t >= p0.v && t < p1.v) {
        if (p1.cut) return { a: t + o(p0) + off, rate: 1 };                 // an editing cut ahead: keep this piece's gap
        var k = (o(p1) - o(p0)) / (p1.v - p0.v);                            // gradual drift between the two points
        return { a: t + o(p0) + k * (t - p0.v) + off, rate: 1 + k };
      }
    }
    return { a: t + o(pts[pts.length - 1]) + off, rate: 1 };
  }
  // Points must go forward in both timelines (except across a cut, where the audio may jump either way).
  function ssValid(pts) {
    for (var i = 1; i < pts.length; i++) { if (pts[i].v <= pts[i - 1].v + 0.5) return false; if (!pts[i].cut && pts[i].a <= pts[i - 1].a) return false; }
    return true;
  }
  function ssStatus(p) {
    var n = (p.pts || []).length, off = +p.off || 0, fmt = function (x) { return (x > 0 ? '+' : '') + x.toFixed(1) + ' s'; };
    if (p.src === 'season' && !n && !off) return arOr('Using this season\'s sync', 'يستخدم مزامنة الموسم');
    if (p.src === 'show' && !n) return arOr('Dub timing for the whole show: ', 'توقيت الدبلجة للمسلسل كاملاً: ') + (off ? fmt(off) : '0.0 s');
    if (!n && !off) return arOr('Not adjusted yet', 'لم تُضبط بعد');
    return (n ? n + arOr(n === 1 ? ' sync point' : ' sync points', ' نقطة مزامنة') : '') + (n && off ? ' · ' : '') + (off ? arOr('offset ', 'إزاحة ') + fmt(off) : '') +
      (p.src === 'season' ? arOr(' (season)', ' (الموسم)') : '');
  }
  function dubShift() { return DUB.prof ? +DUB.prof.off || 0 : 0; }
  /* Your dub file is opened only once the video is actually playing: some LG TVs can't set up the video while another
     sound file is being opened, and the episode then stays black with the spinner. If the picture still stops moving
     after the dub starts, the dub is switched off by itself (the video keeps playing) and you're told why. */
  function dubOn(d) {
    var a = dubEl(d.url); DUB.cur = d; DUB.on = true; DUB.prof = ssProfile(d);
    dlog('Dub ON: ' + safeUrl(d.url) + ' · player: ' + (a.isWA ? 'app decoder' : 'audio element') + ' · timing: ' + ssStatus(DUB.prof) + ' (' + DUB.prof.src + ', off ' + (+DUB.prof.off || 0) + ', ' + (DUB.prof.pts || []).length + ' pts)' +
      ' · video ready ' + video.readyState + (video.paused ? ' paused' : ' playing') + ' at ' + curT().toFixed(1));
    video.muted = true;
    if (DUB.waitFn) { video.removeEventListener('playing', DUB.waitFn); DUB.waitFn = null; }
    var start = function () {
      if (DUB.waitFn) { video.removeEventListener('playing', DUB.waitFn); DUB.waitFn = null; }
      if (!DUB.on || DUB.cur !== d) return;
      if (a.getAttribute('src') !== d.url) a.src = d.url;
      dlog('Dub file opened (video at ' + curT().toFixed(1) + ')');
      dubSync(true);
      // Only a normal <audio> element can fight the video for the TV's media player. The TV's own decoder (isWA)
      // can't, and LG's frame counter isn't reliable enough to judge it (it switched working dubs off).
      if (!a.isWA) dubGuard(d);
    };
    if (video.readyState >= 3 && !video.paused) start();
    else { DUB.waitFn = start; video.addEventListener('playing', start); }
  }
  // How many frames the TV has drawn so far (null when the browser doesn't say).
  function framesDrawn() {
    try { if (video.getVideoPlaybackQuality) { var q = video.getVideoPlaybackQuality(); if (q && q.totalVideoFrames != null) return q.totalVideoFrames; } } catch (e) {}
    return typeof video.webkitDecodedFrameCount === 'number' ? video.webkitDecodedFrameCount : null;
  }
  /* Watches the first ~40 s after your dub starts. Two ways it can go wrong on some LG TVs: the video stops moving, or it
     keeps playing but the TV stops drawing the picture (black screen, no spinner). Either way the dub is switched off,
     the picture comes back, and you're told; the dub isn't started automatically again for that file this session. */
  function dubGuard(d) {
    clearTimeout(DUB.guard);
    var t0 = curT(), f0 = framesDrawn(), checks = 0;
    var fail = function (why) {
      DUB.bad[d.url] = 1; DUB.lastFail = { why: why, at: Date.now(), url: d.url };
      dubOff('safety check: ' + why);
      try { var p = video.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
      toast(why === 'black'
        ? arOr('Your TV stopped showing the picture while the dub file played, so the dub was switched off. This TV can\'t play the dub alongside the video yet.', 'توقف التلفاز عن عرض الصورة أثناء تشغيل الدبلجة، فتم إيقافها.')
        : arOr('Your TV couldn\'t play this dub file together with the video, so it was switched off.', 'لم يستطع التلفاز تشغيل ملف الدبلجة مع الفيديو، فتم إيقافه.'), 9000);
    };
    var look = function () {
      if (!DUB.on || DUB.cur !== d || player.hidden) return;
      checks++;
      // Paused by you or buffering: look again later.
      if (video.paused || video.seeking || video.readyState < 3) { if (checks < 12) DUB.guard = setTimeout(look, 3000); return; }
      var moved = curT() - t0, f = framesDrawn();
      if (moved < 1) { if (checks >= 4) return fail('stuck'); DUB.guard = setTimeout(look, 4000); return; }
      // Time moves; is the picture being drawn? (about 24+ frames a second normally)
      // Only trusted when the counter works on this TV (some draw video outside the browser and always report 0).
      if (f0 != null && f != null && f > 0 && f - f0 < Math.max(5, moved * 3)) return fail('black');
      t0 = curT(); f0 = f;
      if (checks < 10) DUB.guard = setTimeout(look, 4000);
    };
    DUB.guard = setTimeout(look, 4000);
  }
  // Outside the dub file (a scene it doesn't have, or before it starts): the original voices or silence (your choice).
  function ssGap(gap) {
    var orig = gap && (CFG.ssGap || 'original') === 'original';
    if (gap !== DUB.inGap) { DUB.inGap = gap; dlog(gap ? 'Outside the dub file here (video ' + curT().toFixed(1) + '): ' + (orig ? 'original sound plays' : 'silence') : 'Inside the dub file again (video ' + curT().toFixed(1) + '): dub sound'); }
    if (video.muted === orig) video.muted = !orig;
  }
  function dubOff(why) {
    if (DUB.on) dlog('Dub OFF: ' + (why || 'switched off') + ' (video at ' + curT().toFixed(1) + ')');
    var was = DUB.on; DUB.on = false; DUB.prof = null; clearTimeout(DUB.guard); DUB.inGap = undefined;
    if (DUB.waitFn) { video.removeEventListener('playing', DUB.waitFn); DUB.waitFn = null; }
    if (DUB.el) { try { DUB.el.pause(); } catch (e) {} DUB.el.removeAttribute('src'); try { DUB.el.load(); } catch (e) {} }
    if (was) video.muted = false;
  }
  /* Keeps the audio on the profile's mapping (spec §4.4). Big errors (seek, skip intro, resume, buffering) jump
     straight to the right place, but never more than once every 0.7 s; small errors are nudged away by playing the
     audio up to 4% faster or slower with the pitch kept, so there's no audible skip. Between drift points the
     audio's base speed follows the mapping. Clock alignment only: it can't know whether the scenes match. */
  function dubSync(force) {
    if (!DUB.on || !DUB.el) return;
    // Align mode (from the phone): the audio is moved on its own to find the matching moment, so no correcting.
    if (DUB.free) { video.muted = true; return; }
    var a = DUB.el, prof = DUB.prof || (DUB.prof = ssProfile(DUB.cur)), m = ssMap(prof, curT()), want = m.a, vr = video.playbackRate || 1;
    var dur = isFinite(a.duration) ? a.duration : 0, inRange = want >= 0 && (!dur || want <= dur - 0.05);
    ssGap(!inRange);
    var run = !video.paused && !video.seeking && !video.ended && video.readyState >= 3 && inRange;
    if (inRange) {
      // The TV's own decoder (a.isWA) can't keep the pitch when the speed changes, so it isn't nudged: it jumps back
      // into place when it's 0.2 s out (at most every 1.5 s). A normal <audio> element is nudged as before.
      var wa = !!a.isWA, jump = wa ? 0.2 : 0.75;
      var err = (a.currentTime || 0) - want, abs = Math.abs(err), now = Date.now();
      if ((force || abs > jump) && now - DUB.fixAt > (force ? 0 : wa ? 1500 : 700)) { DUB.fixAt = now; try { a.currentTime = Math.max(0, want); } catch (e) {} }
      var base = Math.max(0.9, Math.min(1.1, m.rate)) * vr;
      var target = !wa && abs > 0.06 && abs <= 0.75 ? base * (1 - Math.max(-0.04, Math.min(0.04, err * 0.25))) : base;
      if (Math.abs((a.playbackRate || 1) - target) > 0.002) {
        try { a.preservesPitch = true; a.webkitPreservesPitch = true; a.playbackRate = target; } catch (e) {}
      }
      DUB.err = err;
    }
    if (run && a.paused) { var p = a.play(); if (p && p.catch) p.catch(function (e) { dlog('Dub play() refused: ' + (e && (e.name + ' ' + e.message))); }); }
    else if (!run && !a.paused) a.pause();
    // Every 5 s: where the video and the dub are, so drift, silence or a stuck sound engine shows in the log.
    var nowS = Date.now();
    if (!DUB.snapAt || nowS - DUB.snapAt > 5000) {
      DUB.snapAt = nowS;
      dlog('Sync: video ' + curT().toFixed(1) + (video.paused ? ' paused' : '') + ' · dub ' + (+a.currentTime || 0).toFixed(1) + (a.paused ? ' paused' : '') + ' / ' + (dur ? dur.toFixed(0) : '?') +
        ' · wanted ' + want.toFixed(1) + ' · gap ' + (inRange ? (DUB.err || 0).toFixed(2) + ' s' : 'outside file') + ' · video sound ' + (video.muted ? 'muted' : 'ON') +
        (a.isWA ? ' · engine ' + (DUB.ctx ? DUB.ctx.state : 'none') + ' · ready ' + a.readyState : ' · ready ' + a.readyState));
    }
  }
  /* ---------- SmartSync from the phone (spec §6) ----------
     The phone sends { type: 'ss', op, … }. Every command is checked: known op, finite numbers in range, a dub that's
     actually playing. Nothing reaches files, keys or sign-in details. Changes save straight away and show on the TV. */
  function ssNum(x, lo, hi) { x = +x; return isFinite(x) && x >= lo && x <= hi ? x : null; }
  function ssPts(pts) { return pts.slice().sort(function (x, y) { return x.v - y.v; }); }
  function ssCmd(m) {
    if (!DUB.on || !DUB.cur || !DUB.prof || player.hidden) { toast(arOr('Play your own dub first (Audio & Subtitles → Dub)', 'شغّل الدبلجة الخاصة بك أولاً'), 3000); return; }
    var pr = DUB.prof, op = String(m.op || ''), pts = (pr.pts || []).slice(), a = DUB.el, saveIt = true, msg = '';
    var vdur = isFinite(durT()) ? durT() : 6 * 3600, adur = isFinite(a.duration) ? a.duration : 6 * 3600;
    if (op === 'nudge') { var d = ssNum(m.d, -10, 10); if (d === null) return; pr.off = Math.max(-SS_MAX_OFF, Math.min(SS_MAX_OFF, Math.round(((+pr.off || 0) + d) * 1000) / 1000)); }
    else if (op === 'setOff') { var o = ssNum(m.v, -SS_MAX_OFF, SS_MAX_OFF); if (o === null) return; pr.off = Math.round(o * 1000) / 1000; }
    else if (op === 'rate') { var r = ssNum(m.v, 0.9, 1.1); if (r === null) return; pr.rate = r; msg = arOr('Speed correction set', 'تم ضبط تصحيح السرعة'); }
    else if (op === 'point' || op === 'cut') {
      // At this moment, either as SmartSync plays it now, or (align mode) exactly where you put the audio.
      var t = curT(), np = { v: Math.round(t * 100) / 100, a: Math.round((DUB.free ? a.currentTime : ssMap(pr, t).a) * 100) / 100 };
      if (op === 'cut') np.cut = true;
      pts = ssPts(pts.filter(function (q) { return Math.abs(q.v - np.v) > 1; }).concat([np]));
      if (!ssValid(pts)) { toast(arOr('That point doesn\'t fit with your others (the audio would go backwards).', 'هذه النقطة لا تتوافق مع النقاط الأخرى.'), 4500); return; }
      pr.pts = pts; pr.off = 0; msg = op === 'cut' ? arOr('Cut marked', 'تم تعليم القطع') : arOr('Sync point saved', 'تم حفظ نقطة المزامنة');
      if (DUB.free) { DUB.free = false; }
    } else if (op === 'addAt' || op === 'edit') {
      // Exact times typed on the phone.
      var v = ssNum(m.v, 0, vdur), aa = ssNum(m.a, 0, adur); if (v === null || aa === null) { toast(arOr('Those times are outside the episode', 'هذه الأوقات خارج الحلقة'), 3000); return; }
      var q = { v: Math.round(v * 100) / 100, a: Math.round(aa * 100) / 100 }; if (m.cut) q.cut = true;
      if (op === 'edit') { var i = ssNum(m.i, 0, pts.length - 1); if (i === null) return; pts.splice(i, 1); }
      pts = ssPts(pts.filter(function (x) { return Math.abs(x.v - q.v) > 0.5; }).concat([q]));
      if (!ssValid(pts)) { toast(arOr('Those times don\'t fit with your other points (the audio would go backwards).', 'هذه الأوقات لا تتوافق مع النقاط الأخرى.'), 4500); return; }
      pr.pts = pts; msg = arOr('Sync point saved', 'تم حفظ نقطة المزامنة');
    } else if (op === 'del') { var j = ssNum(m.i, 0, pts.length - 1); if (j === null) return; pts.splice(j, 1); pr.pts = pts; msg = arOr('Sync point removed', 'أُزيلت نقطة المزامنة'); }
    else if (op === 'cutToggle') { var k = ssNum(m.i, 1, pts.length - 1); if (k === null) return; pts[k].cut = !pts[k].cut; if (!ssValid(pts)) { pts[k].cut = !pts[k].cut; toast(arOr('That would make the audio go backwards', 'سيجعل ذلك الصوت يعود للخلف'), 3500); return; } pr.pts = pts; }
    else if (op === 'season') { ssSave(DUB.cur, pr, true); toast(arOr('Saved for the whole season (episodes with their own sync keep it)', 'حُفظت للموسم كاملاً'), 3500); saveIt = false; }
    else if (op === 'reset') { try { localStorage.removeItem('iptv.' + ssKey(DUB.cur)); } catch (e) {} DUB.prof = ssProfile(DUB.cur); DUB.free = false; saveIt = false; msg = arOr('This episode\'s sync was reset', 'أُعيد ضبط مزامنة الحلقة'); }
    // Align mode: pause, move the video and the audio separately until they match, then save that pair.
    else if (op === 'free') { DUB.free = !!m.on; if (DUB.free) { video.pause(); a.pause(); } else dubSync(true); saveIt = false; }
    else if (op === 'seekV') { var sv = ssNum(m.t, 0, vdur); if (sv === null) return; seekTo(sv); saveIt = false; }
    else if (op === 'seekA') { if (!DUB.free) return; var sa = ssNum(m.t, 0, adur); if (sa === null) return; try { a.currentTime = sa; } catch (e) {} saveIt = false; }
    else if (op === 'playA') { if (!DUB.free) return; if (a.paused) { var pp = a.play(); if (pp && pp.catch) pp.catch(function () {}); } else a.pause(); saveIt = false; }
    else if (op === 'preview') {
      // Jump to 4 seconds before a point and play, to hear whether it lines up.
      var pi = ssNum(m.i, 0, pts.length - 1); if (pi === null) return; DUB.free = false; seekTo(Math.max(0, pts[pi].v - 4)); if (video.paused) togglePause(); saveIt = false;
    } else return;
    if (saveIt) ssSave(DUB.cur, pr);
    if (msg) toast(msg, 2000);
    if (!DUB.free) dubSync(true);
    if (P.asOpen) openAS(true);
    phoneSync(true);
  }
  // What the phone shows while your own dub plays: times, offset, points, status (spec §6). Times in seconds.
  function ssPhoneState() {
    if (!DUB.on || !DUB.prof || !DUB.el) return null;
    var pr = DUB.prof, a = DUB.el;
    return { on: 1, status: ssStatus(pr), free: !!DUB.free, off: +pr.off || 0, rate: +pr.rate || 1, src: pr.src || '', pts: (pr.pts || []).map(function (q) { return [q.v, q.a, q.cut ? 1 : 0]; }),
      vt: Math.round(curT() * 10) / 10, at: Math.round((a.currentTime || 0) * 10) / 10, vd: isFinite(durT()) ? Math.round(durT()) : 0, ad: isFinite(a.duration) ? Math.round(a.duration) : 0,
      err: DUB.free ? null : Math.round((DUB.err || 0) * 100) / 100, paused: !!video.paused, apaused: !!a.paused, lang: DUB.cur.lang || '' };
  }
  ['play', 'playing', 'pause', 'waiting', 'ratechange', 'timeupdate', 'ended'].forEach(function (ev) { video.addEventListener(ev, function () { dubSync(false); }); });
  video.addEventListener('seeked', function () { dubSync(true); });
  // Each episode: use the dub file automatically when this profile prefers Dub (and the provider's copy isn't the dub already).
  /* The Original | Dub switch on a show's or movie's page: remembered per title and profile, and the player follows it
     (no trip to Settings). 'orig' = the video's own audio; 'dub' or 'dub:<lang>' = your file in that language. */
  function ownPickKey(kind, name) { return (S.profile ? S.profile.id : '') + '|' + kind + ':' + showKey(String(name || '').replace(MV_DUB, ' ')); }
  function ownPick(kind, name) { return load('ownDub', {})[ownPickKey(kind, name)] || ''; }
  function ownPickSet(kind, name, v) { var m = load('ownDub', {}); m[ownPickKey(kind, name)] = v; save('ownDub', m); }
  // Which languages of your own audio exist for this show (any season) or movie.
  function ownLangs(kind, item) {
    var lib = DUB.lib; if (!lib || !lib.shows || !lib.shows.length || !item) return [];
    var out = [];
    if (kind === 'movie') {
      var key = showKey(String(item.name || '').replace(MV_DUB, ' ')), map = load('usbMap', {});
      lib.shows.forEach(function (s) { if ((!s.cat || s.cat === 'movies') && (s.key === key || map[s.key] === key) && out.indexOf(s.lang || '') < 0) out.push(s.lang || ''); });
    } else {
      var names = showNames(item);
      lib.shows.forEach(function (s) { if (names[s.key] && s.cat !== 'movies' && out.indexOf(s.lang || '') < 0) out.push(s.lang || ''); });
    }
    return out;
  }
  function ownLangName(l) { return { en: 'English', ar: 'Arabic', fr: 'French', es: 'Spanish', ja: 'Japanese', de: 'German', it: 'Italian', pt: 'Portuguese', tr: 'Turkish' }[l] || ''; }
  // Adds the switch to the open page (after the USB check, so it only shows when you have files for this title).
  function ownDubAttach(kind, item) {
    if (!HAS_DUB || !extAudioOn() || isKids()) return;
    dubScan().then(function () {
      if ($('#modal').hidden || S.lists.modal[0] !== item) return;
      var langs = ownLangs(kind, item); if (!langs.length) return;
      var box = $('#mbox .bb-btns'); if (!box || $('.owndub', box)) return;
      var pick = ownPick(kind, item.name) || 'orig';
      var btn = function (v, label, on) { return '<button class="f sd' + (on ? ' on' : '') + '" data-act="ownDub" data-k="' + kind + '" data-v="' + esc(v) + '">' + esc(label) + '</button>'; };
      box.insertAdjacentHTML('beforeend', '<div class="subdub owndub" role="group" aria-label="Your audio">' + btn('orig', arOr('Original', 'الأصلي'), pick === 'orig') +
        langs.map(function (l) { var v = 'dub' + (l ? ':' + l : ''); return btn(v, arOr('Dub', 'دبلجة') + (l ? ' · ' + ownLangName(l) : ''), pick === v || (pick === 'dub' && langs.length === 1)); }).join('') + '</div>');
      // Dub timing for this whole show, set right here (no need to start an episode).
      S.ownTiming = { kind: kind, item: item, shows: ownShows(kind, item) };
      if (S.ownTiming.shows.length) box.insertAdjacentHTML('beforeend', '<button class="f btn owntime" data-act="otOpen">' + ICON.clock + esc(otLabel()) + '</button>');
    });
  }
  // The library entries (show key + language) for this title, used as the key for its dub timing.
  function ownShows(kind, item) {
    var lib = DUB.lib; if (!lib || !lib.shows) return [];
    var seen = {}, out = [], map = load('usbMap', {});
    var names = kind === 'movie' ? null : showNames(item), mk = kind === 'movie' ? showKey(String(item.name || '').replace(MV_DUB, ' ')) : '';
    lib.shows.forEach(function (s) {
      var hit = kind === 'movie' ? (!s.cat || s.cat === 'movies') && (s.key === mk || map[s.key] === mk) : names[s.key] && s.cat !== 'movies';
      var id = s.key + '|' + (s.lang || ''); if (hit && !seen[id]) { seen[id] = 1; out.push({ key: s.key, lang: s.lang || '' }); }
    });
    return out;
  }
  function otCur() { var o = S.ownTiming; if (!o || !o.shows.length) return null; var i = Math.min(o.i || 0, o.shows.length - 1); return o.shows[i]; }
  function otFmt(x) { x = +x || 0; return (x > 0 ? '+' : '') + x.toFixed(1) + ' s'; }
  function otLabel() { var d = otCur(); if (!d) return ''; var s = load(ssShowKey(d), null); return arOr('Dub timing: ', 'توقيت الدبلجة: ') + (s ? otFmt(s.off) : arOr('not set', 'غير مضبوط')); }
  ACT.otOpen = function () {
    var o = S.ownTiming; if (!o) return;
    var g = $('#genres'); S.otOpen = true;
    g.innerHTML = '<div class="gnr-box rt-box ot-box"><div class="gnr-head"><h2>' + esc(arOr('Dub timing', 'توقيت الدبلجة')) + ' · ' + esc(cleanTitle(o.item.name).title) + '</h2>' +
      '<button class="f mclose" data-act="otClose" aria-label="Close" style="position:static;margin-left:auto">' + ICON.close + '</button></div><div class="ot-body" id="otBody"></div></div>';
    g.hidden = false; otDraw(); var f = $('#otBody [data-d="0.1"]'); if (f) f.focus();
  };
  function otDraw() {
    var o = S.ownTiming, d = otCur(), b = $('#otBody'); if (!b || !d) return;
    var s = load(ssShowKey(d), null), off = s ? +s.off || 0 : 0;
    var step = function (v, t) { return '<button class="f btn" data-act="otStep" data-d="' + v + '">' + esc(t) + '</button>'; };
    b.innerHTML = (o.shows.length > 1 ? '<div class="stabs">' + o.shows.map(function (x, i) { return '<button class="f stab' + (x === d ? ' on' : '') + '" data-act="otLang" data-i="' + i + '">' + esc(ownLangName(x.lang) || arOr('No language set', 'بدون لغة')) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="ot-val">' + esc(s ? otFmt(off) : arOr('Not set (0.0 s)', 'غير مضبوط (0.0 ث)')) + '</div>' +
      '<p class="ot-help">' + esc(arOr('+ means the dubbed voices come earlier, − means later. It\'s used for every episode of every season of this show. Episodes where you added sync points keep their own.',
        '+ تعني أن الأصوات المدبلجة تأتي أبكر، و− أبطأ. يُستخدم لكل حلقات كل المواسم. الحلقات التي أضفت لها نقاط مزامنة تحتفظ بإعداداتها.')) + '</p>' +
      '<div class="ot-btns">' + step(-1, arOr('Later 1 s', 'أبطأ 1 ث')) + step(-0.1, arOr('Later 0.1 s', 'أبطأ 0.1 ث')) + step(0.1, arOr('Earlier 0.1 s', 'أبكر 0.1 ث')) + step(1, arOr('Earlier 1 s', 'أبكر 1 ث')) + '</div>' +
      '<label class="grow inp ot-inp"><span class="k">' + esc(arOr('Or type it (e.g. 7.5 or -2.3)', 'أو اكتبه (مثال 7.5 أو -2.3)')) + '</span><input class="f" id="otIn" inputmode="decimal" spellcheck="false" autocomplete="off" value="' + (s ? off : '') + '"></label>' +
      '<div class="ot-btns"><button class="f btn white" data-act="otSave">' + esc(arOr('Save', 'حفظ')) + '</button>' +
      (s ? '<button class="f btn" data-act="otReset">' + esc(arOr('Reset to 0', 'إعادة إلى 0')) + '</button>' : '') + '<button class="f btn" data-act="otClose">' + esc(arOr('Done', 'تم')) + '</button></div>';
  }
  function otSet(v) {
    var d = otCur(); if (!d) return;
    var s = load(ssShowKey(d), null);
    v = Math.max(-SS_MAX_OFF, Math.min(SS_MAX_OFF, Math.round(v * 100) / 100));
    ssShowSave(d, v, s ? s.rate : 1);
    // A dub of this show playing right now follows straight away.
    if (DUB.on && DUB.cur && DUB.cur.key === d.key && (DUB.cur.lang || '') === d.lang) { DUB.prof = ssProfile(DUB.cur); dubSync(true); }
    var keep = document.activeElement && document.activeElement.getAttribute('data-d');
    otDraw(); var f = keep ? $('#otBody [data-d="' + keep + '"]') : null; if (f) f.focus();
    var lb = $('#mbox .owntime'); if (lb) lb.innerHTML = ICON.clock + esc(otLabel());
  }
  ACT.otStep = function (el) { var d = otCur(); if (!d) return; var s = load(ssShowKey(d), null); otSet((s ? +s.off || 0 : 0) + +el.getAttribute('data-d')); };
  ACT.otSave = function () {
    var raw = String(($('#otIn') || {}).value || '').replace(',', '.').replace(/[^\d.\-+]/g, ''), v = parseFloat(raw);
    if (!isFinite(v)) { toast(arOr('Type a number of seconds, like 7.5 or -2.3', 'اكتب عدد الثواني، مثل 7.5 أو -2.3'), 3500); return; }
    otSet(v); toast(arOr('Saved for every episode of this show', 'حُفظ لكل حلقات المسلسل'), 2500);
  };
  ACT.otReset = function () { otSet(0); };
  ACT.otLang = function (el) { S.ownTiming.i = +el.getAttribute('data-i'); otDraw(); var lb = $('#mbox .owntime'); if (lb) lb.innerHTML = ICON.clock + esc(otLabel()); };
  function otClose() {
    if (!S.otOpen) return; S.otOpen = false;
    var g = $('#genres'); g.hidden = true; g.innerHTML = '';
    var b = $('#mbox .owntime'); if (b) { b.innerHTML = ICON.clock + esc(otLabel()); b.focus(); }
  }
  ACT.otClose = function () { otClose(); };
  ACT.ownDub = function (el) {
    var item = S.lists.modal[0]; if (!item) return;
    var kind = el.getAttribute('data-k'), v = el.getAttribute('data-v');
    ownPickSet(kind, item.name, v);
    $$('#mbox .owndub .sd').forEach(function (b) { b.classList.toggle('on', b === el); });
    toast(v === 'orig' ? arOr('Plays with the original audio', 'يُشغَّل بالصوت الأصلي') : arOr('Plays with your dub', 'يُشغَّل بدبلجتك') + (v.indexOf(':') > 0 ? ' (' + ownLangName(v.split(':')[1]) + ')' : ''), 2500);
  };
  function dubAuto() {
    var it = P.cur, ep = curEp(), mv = curMovie(); if (!HAS_DUB || !(ep || mv) || !extAudioOn()) return;
    // Your choice on the title's page comes first.
    var pick = ep ? (ep._sr ? ownPick('tv', ep._sr.name) : '') : ownPick('movie', mv.name);
    dlog('Auto dub: ' + (ep ? 'episode "' + (ep._sr && ep._sr.name) + '" S' + (ep._season || '?') + 'E' + (ep.episode_num || (ep._i + 1)) : 'movie "' + mv.name + '"') + ' · page choice: ' + (pick || 'none') +
      ' · anime pref: ' + load('animePref.' + acct(), '') + ' · movie pref: ' + ((CFG.audioPref || {}).movies || ''));
    if (pick) {
      if (pick === 'orig') { dlog('Auto dub: page says Original, so no dub'); return; }
      var lang = pick.indexOf(':') > 0 ? pick.split(':')[1] : '';
      dubScan().then(function () {
        if (P.cur !== it || DUB.on) { dlog('Auto dub: skipped (' + (DUB.on ? 'dub already on' : 'another video started') + ')'); return; }
        var d = ep ? dubFor(ep, lang) : dubForMovie(mv, lang);
        if (d && DUB.bad[d.url]) { dlog('Auto dub: file was switched off earlier this session, not retried: ' + safeUrl(d.url)); return; }
        if (d) { dubOn(d); toast(arOr('Playing your dubbed soundtrack', 'تشغيل دبلجتك'), 3000); }
        else { dlog('Auto dub: NO FILE for this ' + (ep ? 'episode' : 'movie') + ' (language "' + lang + '")'); if (ep) toast(arOr('No dub file for this episode, so it plays with the original audio.', 'لا يوجد ملف دبلجة لهذه الحلقة.'), 3500); }
      });
      return;
    }
    if (mv) {
      // Movies: only when you chose a language for movies, the file is in it (or untagged), and the provider's own
      // dubbed copy isn't already playing (spec §11: the native dub comes first).
      var want = (CFG.audioPref || {}).movies;
      if (!want || want === 'original' || want === 'any' || (mv._alt && mv._alt.dub === mv)) return;
      dubScan().then(function () {
        if (P.cur !== it || DUB.on) return;
        var dm = dubForMovie(mv); if (dm && !DUB.bad[dm.url] && (!dm.lang || dm.lang === want)) { dubOn(dm); toast('Playing your dubbed soundtrack', 3000); }
      });
      return;
    }
    dubScan().then(function () {
      if (P.cur !== it || DUB.on || load('animePref.' + acct(), '') !== 'dub' || sdKind(ep._sr && ep._sr.name, '') === 'dub') return;
      var d = dubFor(ep); if (d && !DUB.bad[d.url]) { dubOn(d); toast('Playing your dubbed soundtrack', 3000); }
    });
  }
  ACT.dubRescan = function () {
    toast(arOr('Looking at your USB sticks…', 'جارٍ فحص ذاكرة USB…'), 2500);
    dubScan(true).then(function (r) { toast(dubStatus(), 6000); dubStatShow(); if (S.setSec === 'dev' && S.view === 'settings') drawSettings(); });
  };
  // Updates the status line in Settings in place (a redraw would move the remote's focus).
  function dubStatShow() { var el = $('#dubStat'); if (el) el.textContent = dubStatus(); }
  function dubStatus() {
    var r = DUB.lib;
    if (!HAS_DUB) return 'On the LG TV for now';
    if (!r) return 'Not checked yet';
    if (r.error) return 'Couldn\'t check. Close ' + APP + ' and open it again.';
    if (!r.found) return r.sticks ? arOr('A USB stick is connected, but there\'s no VultureAudio, VultureMedia or Vulture Dubs folder on it', 'ذاكرة USB متصلة، لكن لا يوجد عليها مجلد VultureAudio أو VultureMedia')
      : arOr('No files yet. Send them to the TV from your phone: Remote page → Send files to TV.', 'لا توجد ملفات بعد. أرسلها إلى التلفاز من هاتفك: صفحة جهاز التحكم ← إرسال ملفات إلى التلفاز.');
    var eps = r.shows.reduce(function (n, s) { return n + s.files.length; }, 0);
    return (r.onTv ? arOr('On the TV: ', 'على التلفاز: ') : '') + r.shows.length + (r.shows.length === 1 ? ' show' : ' shows') + ' · ' + eps + ' audio files' + (r.media.length ? ' · ' + r.media.length + ' video files' : '') +
      (r.dup ? ' · ' + r.dup + ' duplicates skipped' : '') + (r.unmatched ? ' · ' + r.unmatched + ' not understood' : '');
  }
  // Developer Options: what the scan found, show by show (spec §9 summary). Counts are what's on the stick; it never
  // claims a season is complete, because it doesn't know how many episodes the release really has.
  function usbSummaryHTML() {
    var r = DUB.lib; if (!r || !r.found) return '';
    var langs = [['', arOr('Not set', 'غير محدد')], ['en', 'English'], ['ar', 'Arabic'], ['fr', 'French'], ['es', 'Spanish'], ['ja', 'Japanese'], ['de', 'German'], ['it', 'Italian'], ['pt', 'Portuguese'], ['tr', 'Turkish']];
    var cur = CFG.usbLangDefault || '';
    return '<div class="group">' + r.shows.map(function (s, i) {
      var seasons = {}; s.files.forEach(function (f) { seasons[f.season] = (seasons[f.season] || 0) + 1; });
      return '<div class="f grow" tabindex="0" data-act="usbShow" data-i="' + i + '"><span class="k" style="color:inherit"><b>' + esc(s.name) + (s.lang ? ' · ' + s.lang.toUpperCase() : '') + '</b><small>' +
        esc(Object.keys(seasons).map(function (k) { return (k === '0' ? (s.cat === 'movies' ? 'Movie' : 'Specials') : 'Season ' + k) + ': ' + seasons[k]; }).join(' · ')) + (s.dup ? esc(' · ' + s.dup + ' duplicate(s) skipped') : '') + '</small></span><span class="v">' + ICON.chevron + '</span></div>';
    }).join('') + (r.media.length ? kv('Your own videos', r.media.length + ' files (see Personalize → Your own movies and shows)') : '') + '</div>' +
      '<div class="group" style="margin-top:.8rem"><div class="f grow" tabindex="0" data-act="usbLangAll"><span class="k" style="color:inherit"><b>Language of files with no language folder</b><small>Press OK to change. Untagged files are never assumed to be English.</small></span><span class="v">' +
      esc((langs.filter(function (l) { return l[0] === cur; })[0] || langs[0])[1]) + '</span></div></div>';
  }
  /* "Check USB": what the TV's background service can see (mounted drives, LG's storage list, the usual USB folders and
     what's at the top of each stick). Shown on screen so a photo of it tells exactly why a stick isn't found. */
  ACT.usbCheck = function (el) {
    if (!HAS_DUB) { toast('Only on the LG TV'); return; }
    var box = $('#usbDiagOut');
    if (!box) { box = document.createElement('div'); box.id = 'usbDiagOut'; box.className = 'usb-diag'; el.parentNode.parentNode.insertBefore(box, el.parentNode.nextSibling); }
    box.textContent = 'Checking…';
    var done = false;
    setTimeout(function () { if (!done) box.textContent = 'The background service didn\'t answer. Close ' + APP + ' and open it again, then try Check USB.'; }, 12000);
    lunaCall('usbDiag', {}, function (r) {
      if (done) return; done = true;
      if (!r || r.ok === false || r.returnValue === false) { box.textContent = 'The check failed: ' + ((r && (r.error || r.errorText)) || 'no answer') + '. This version\'s service may not be installed yet.'; return; }
      var line = function (x) { return x.path + ' → ' + (x.ok ? (x.names.length ? x.names.join(', ') : '(empty)') : 'can\'t open (' + x.err + ')'); };
      var lines = [];
      lines.push('Media folders found in: ' + (r.found && r.found.length ? r.found.join(' | ') : 'none'));
      lines.push('Drives the TV mounted: ' + (r.mounts && r.mounts.length ? '' : 'none seen'));
      (r.mounts || []).forEach(function (x) { lines.push('  ' + line(x)); });
      lines.push('LG storage service: ' + (r.pdmInfo || '?') + (r.pdm && r.pdm.length ? ' · ' + r.pdm.join(' | ') : ''));
      lines.push('Usual USB folders:');
      (r.roots || []).forEach(function (x) { lines.push('  ' + line(x)); });
      lines.push('Service user: ' + (r.user || '?') + ' · ' + APP + ' ' + APP_VERSION);
      lines.push('');
      lines.push('What the app itself can see:');
      box.textContent = lines.join('\n') + '\n  checking…';
      // The app's own view (file:// through the TV's web engine), plus LG's storage list asked by the app.
      var probe = FILE_ROOTS.slice(0, 4).reduce(function (p, d) {
        return p.then(function () { return fileList(d).then(function (l) { lines.push('  ' + d + ' → ' + (l ? (l.length ? l.slice(0, 15).map(function (e) { return e.n + (e.dir ? '/' : ''); }).join(', ') : '(empty)') : 'not readable')); }); });
      }, Promise.resolve());
      probe.then(function () {
        return new Promise(function (ok) {
          var t = setTimeout(function () { lines.push('  LG storage list: no answer'); ok(); }, 4000);
          try {
            var b = new window.PalmServiceBridge();
            b.onservicecallback = function (s) {
              clearTimeout(t); var p = {}; try { p = JSON.parse(s); } catch (e) {}
              var paths = []; arr(p.storageDeviceList).forEach(function (d) { if (d.mountPath) paths.push(d.mountPath); arr(d.storageDriveList).forEach(function (v) { if (v.mountPath) paths.push(v.mountPath); }); });
              lines.push('  LG storage list: ' + (p.returnValue === false ? 'refused (' + (p.errorText || p.errorCode || '?') + ')' : paths.length ? paths.join(' | ') : 'no sticks'));
              ok();
            };
            b.call('luna://com.webos.service.pdm/getAttachedStorageDeviceList', '{}');
          } catch (e) { clearTimeout(t); lines.push('  LG storage list: error'); ok(); }
        });
      }).then(function () {
        DUB.lib = null;
        return dubScan(true).then(function (lib) {
          lines.push('Result: ' + dubStatus() + (lib && lib.via ? ' (read by the ' + (lib.via === 'app' ? 'app' : 'background service') + ')' : ''));
          if (lib && !lib.found) lines.push('If every line above says "can\'t open", "not readable" or "refused", this TV doesn\'t let apps installed through Developer Mode read USB sticks. ' +
            'A rooted TV (Homebrew Channel) can, or the files can be shared from your PC over Wi-Fi.');
          box.textContent = lines.join('\n'); dubStatShow();
        });
      });
    });
  };
  var USB_LANGS = ['', 'en', 'ar', 'fr', 'es', 'ja', 'de', 'it', 'pt', 'tr'];
  ACT.usbLangAll = function () {
    var i = USB_LANGS.indexOf(CFG.usbLangDefault || ''); setCfg('usbLangDefault', USB_LANGS[(i + 1) % USB_LANGS.length]);
    dubScan(true).then(function () { drawSettings(); var b = $('[data-act="usbLangAll"]'); if (b) b.focus(); });
  };
  // One show (or movie) on the stick: seasons, missing episode numbers, duplicates, whether your provider has it,
  // and the fixes: match it to a show yourself, or set the language of its untagged files (spec §8–9, §11).
  ACT.usbShow = function (el) {
    var r = DUB.lib, s = r && r.shows[+el.getAttribute('data-i')]; if (!s) return;
    var by = {}; s.files.forEach(function (f) { (by[f.season] = by[f.season] || []).push(f.ep); });
    var lines = Object.keys(by).map(function (k) {
      var eps = by[k].sort(function (a, b) { return a - b; }), max = eps[eps.length - 1], miss = [];
      for (var n = 1; n <= max && s.cat !== 'movies'; n++) if (eps.indexOf(n) < 0) miss.push(n);
      return (k === '0' ? (s.cat === 'movies' ? 'Movie' : 'Specials') : 'Season ' + k) + ': ' + eps.length + ' file' + (eps.length === 1 ? '' : 's') +
        (s.cat !== 'movies' && k !== '0' ? ' (episodes ' + eps[0] + '–' + max + ')' : '') + (miss.length ? '. Missing: ' + miss.slice(0, 20).join(', ') + (miss.length > 20 ? '…' : '') : '');
    });
    var map = load('usbMap', {}), mine = map[s.key];
    var el2 = $('#cfm'); if (!el2) { el2 = document.createElement('div'); el2.id = 'cfm'; document.body.appendChild(el2); }
    var prev = document.activeElement;
    el2.innerHTML = '<div class="cfm-box"><h2>' + esc(s.name) + '</h2><p>' + esc((s.cat || 'audio') + (s.lang ? ' · ' + s.lang.toUpperCase() : ' · no language set') + (s.dup ? ' · ' + s.dup + ' duplicate(s) skipped' : '')) + '</p>' +
      '<p>' + lines.map(esc).join('<br>') + '</p><p id="usbMatch">' + esc(arOr('Checking your provider…', 'جارٍ التحقق من مزوّدك…')) + '</p>' +
      '<div class="cfm-btns"><button class="f btn" data-u="match">' + esc(mine ? arOr('Change My Match', 'تغيير المطابقة') : arOr('Fix Match', 'تصحيح المطابقة')) + '</button>' +
      (mine ? '<button class="f btn" data-u="unmatch">' + esc(arOr('Clear My Match', 'إزالة المطابقة')) + '</button>' : '') +
      (!s.lang || load('usbLang', {})[s.key] ? '<button class="f btn" data-u="lang">' + esc(arOr('Language: ', 'اللغة: ') + (s.lang ? s.lang.toUpperCase() : arOr('not set', 'غير محدد'))) + '</button>' : '') +
      '<button class="f btn red" data-u="close">' + esc(arOr('Done', 'تم')) + '</button></div></div>';
    el2.hidden = false; CFM.open = true; CFM.prev = prev;
    CFM.close = function () { el2.hidden = true; el2.innerHTML = ''; CFM.open = false; if (prev && document.body.contains(prev)) prev.focus(); };
    // Is it on your provider? (by its name, your own match, or for anime its other names from AniList)
    libIndex(s.cat === 'movies' ? 'movie' : 'tv').then(function (ix) {
      var want = mine || s.key, hits = (ix.idx[want] || []).map(function (m) { return m.name; });
      var t = $('#usbMatch'); if (!t) return;
      t.textContent = hits.length ? arOr('On your provider: ', 'على مزوّدك: ') + hits.slice(0, 3).join(' · ') + (mine ? arOr(' (your match)', ' (مطابقتك)') : '')
        : arOr('Not found on your provider under this name. If it\'s there under another name, use Fix Match.', 'غير موجود على مزوّدك بهذا الاسم. إذا كان باسم آخر استخدم تصحيح المطابقة.');
    }, function () { var t = $('#usbMatch'); if (t) t.textContent = ''; });
    el2.onclick = function (e) {
      var b = e.target.closest && e.target.closest('[data-u]'); if (!b) return;
      var u = b.getAttribute('data-u');
      if (u === 'close') { CFM.close(); return; }
      if (u === 'unmatch') { var m2 = load('usbMap', {}); delete m2[s.key]; save('usbMap', m2); CFM.close(); toast(arOr('Match cleared', 'أُزيلت المطابقة')); drawSettings(); return; }
      if (u === 'lang') {
        var ul = load('usbLang', {}), i = USB_LANGS.indexOf(ul[s.key] || ''); ul[s.key] = USB_LANGS[(i + 1) % USB_LANGS.length]; if (!ul[s.key]) delete ul[s.key]; save('usbLang', ul);
        CFM.close(); dubScan(true).then(function () { drawSettings(); }); return;
      }
      if (u === 'match') {
        CFM.close();
        nameDialog(arOr('The show\'s name in your library', 'اسم المسلسل في مكتبتك'), mine || '', arOr('Save Match', 'حفظ المطابقة'), function (v) {
          var m3 = load('usbMap', {}); m3[s.key] = showKey(v); save('usbMap', m3);
          toast(arOr('Matched: ', 'تمت المطابقة: ') + s.name + ' → ' + v, 3500); setTimeout(drawSettings, 0);
        });
      }
    };
    var f = $('[data-u="close"]', el2); if (f) f.focus();
  };
  video.addEventListener('loadedmetadata', updateAudioBtn);
  if (video.audioTracks && video.audioTracks.addEventListener) video.audioTracks.addEventListener('addtrack', updateAudioBtn);

  $('#pFav').onclick = function () {
    var it = P.cur; if (!it) return;
    if (it.kind === 'live') toggleFav('live', curChannel()); else if (it.ref.type === 'movie') toggleFav('movie', it.ref.item);
    updateFavBtn();
  };
  $('#pClose').onclick = closePlayer;
  $('#pVlc').innerHTML = ICON.vlc;
  $('#pVlc').onclick = openInVlc;
  // FFmpeg button: switch to the converted version by hand (for no sound, stutter, or a file that won't start).
  $('#pFix').innerHTML = ICON.fix + '<span>FFmpeg</span>';
  $('#pFix').onclick = fixPlayback;
  $('#pFs').onclick = toggleFs;
  $('#pFs').hidden = IS_TV;
  player.addEventListener('mousemove', function () { wakeUi(); });
  video.addEventListener('click', function () { if (P.cur && P.cur.kind === 'vod' && !player.classList.contains('hideui')) togglePause(); else wakeUi(); });
  video.addEventListener('dblclick', toggleFs);
  player.addEventListener('wheel', function (e) { if (P.cur && P.cur.kind === 'live') zap(e.deltaY > 0 ? 1 : -1); }, { passive: true });

  function playerKey(k) {
    var it = P.cur; if (!it) return;
    if (P.asOpen) {
      if (k === 'back' || k === 'stop') { closeAS(); return; }
      if (k === 'enter') { var a = document.activeElement; if (a && a.classList.contains('as-opt')) a.click(); return; }
      if (k === 'up' || k === 'down' || k === 'left' || k === 'right') move(k);
      return;
    }
    if (k === 'back' || k === 'stop') { closePlayer(); return; }
    if (!$('#perr').hidden && k === 'enter') { playCurrent(); return; }
    // When Skip Intro or Next Episode is showing, OK presses it (like Netflix).
    if (k === 'enter' && !$('#pNext').hidden) { playNext(); return; }
    if (k === 'enter' && !$('#pSkip').hidden) { skipIntro(); return; }
    if (it.kind === 'live') {
      if (k === 'up' || k === 'chdown') zap(-1);
      else if (k === 'down' || k === 'chup') zap(1);
      else { wakeUi(); }
    } else {
      if (k === 'down') { openAS(); return; }
      if (k === 'left' || k === 'rew') seek(-10);
      else if (k === 'right' || k === 'ff') seek(10);
      else if (k === 'enter' || k === 'play' || k === 'pause' || k === 'playpause') togglePause();
      wakeUi();
    }
  }

  /* ---------- remote / keyboard navigation ---------- */
  var KEYS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'enter', 461: 'back', 27: 'back', 8: 'back', 10009: 'back',
    33: 'chup', 34: 'chdown', 427: 'chup', 428: 'chdown', 415: 'play', 19: 'pause', 179: 'playpause', 413: 'stop', 412: 'rew', 417: 'ff' };
  function scopeEl() {
    if (TRL.open) return $('#trl');
    if (YR.open) return $('#yr');
    if (CFM.open) return $('#cfm');
    if (P.asOpen) return $('#pAS');
    if (!$('#picker').hidden) return $('#picker');
    if (!$('#genres').hidden) return $('#genres');
    if (!$('#modal').hidden) return $('#modal');
    if (!$('#login').hidden) return $('#login');
    if (!$('#profiles').hidden) return $('#profiles');
    return $('#app');
  }
  // Notification buttons are always reachable, whatever screen is showing.
  function focusables() { return $$('.f', scopeEl()).concat($$('#notes .note.in .f')).filter(function (el) { return el.offsetParent !== null && !el.disabled; }); }
  function focusFirst(scope) {
    var el = $('.f.white', scope) || $('.f', scope);
    if (el) el.focus();
  }
  /* Settings: Up / Down only move inside the panel you're in (the settings themselves, or the list of sections on the left),
     never out to the section list or the top bar. At the top of the panel Up just scrolls it to the top
     (Back still goes to the top bar; Left / Right move between the two panels). */
  function settingsVertical(cur, dir) {
    var panel = cur && cur.closest && cur.closest('#setBody, .set-nav');
    if (!panel || !$('#modal').hidden || !$('#genres').hidden) return false;
    var c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, up = dir === 'up', best = null, bestD = Infinity;
    $$('.f', panel).forEach(function (el) {
      if (el === cur || el.disabled || el.offsetParent === null) return;
      var r = el.getBoundingClientRect();
      if (up ? r.bottom > c.top + 2 : r.top < c.bottom - 2) return;
      var dy = up ? c.top - r.bottom : r.top - c.bottom;
      var dx = Math.max(0, Math.max(r.left - c.right, c.left - r.right));
      var d = Math.max(0, dy) + dx * 0.6 + Math.abs(r.left + r.width / 2 - cx) * 0.05;
      if (d < bestD) { bestD = d; best = el; }
    });
    if (best) {
      focusMoved(best);
      // Keep a little of what's above / below in view, so the panel scrolls smoothly as you go.
      if (panel.id === 'setBody' && best.scrollIntoView) best.scrollIntoView({ block: 'nearest' });
    } else if (up && panel.id === 'setBody') panel.scrollTop = 0;
    else if (!up && panel.id === 'setBody') panel.scrollTop = panel.scrollHeight;
    return true;
  }
  // Speed check for the Log: presses that take long, and stutters while the page scrolls after a press.
  var PERF = { slow: 0, worst: 0, at: 0, n: 0, gapAt: 0 };
  function perfKey(dir, t0) {
    var ms = performance.now() - t0; PERF.n++;
    if (ms > 40) { PERF.slow++; PERF.worst = Math.max(PERF.worst, ms); }
    if (PERF.slow && Date.now() - PERF.at > 15000) {
      PERF.at = Date.now();
      dlog('Speed: ' + PERF.slow + ' of the last ' + PERF.n + ' presses took over 40 ms (worst ' + Math.round(PERF.worst) + ' ms, ' + $$('.f', scopeEl()).length + ' buttons on screen, ' + (document.documentElement.className || 'normal mode') + ')');
      PERF.slow = 0; PERF.worst = 0; PERF.n = 0;
    }
    // Watch the next second of frames: a frame over 100 ms is a visible stutter.
    if (Date.now() - PERF.gapAt > 10000 && window.requestAnimationFrame) {
      var last = performance.now(), worst = 0, until = last + 1000;
      var tick = function (t) { worst = Math.max(worst, t - last); last = t; if (t < until) requestAnimationFrame(tick); else if (worst > 100) { PERF.gapAt = Date.now(); dlog('Speed: a ' + Math.round(worst) + ' ms stutter while moving ' + dir); } };
      requestAnimationFrame(tick);
    }
  }
  function move(dir) {
    var t0 = performance.now();
    try { moveInner(dir); } finally { perfKey(dir, t0); }
  }
  function moveInner(dir) {
    var cur = document.activeElement;
    if ((dir === 'up' || dir === 'down') && settingsVertical(cur, dir)) return;
    // Fast path for left/right along a row or grid line: try the next card in the same list first,
    // so most presses don't have to measure every item on screen (slow on TV processors).
    if ((dir === 'left' || dir === 'right') && cur && cur.classList && cur.classList.contains('f') && scopeEl().contains(cur)) {
      var c0 = cur.getBoundingClientRect(), sib = cur;
      for (var i = 0; i < 4; i++) {
        sib = dir === 'left' ? sib.previousElementSibling : sib.nextElementSibling;
        if (!sib) break;
        if (!sib.classList.contains('f') || sib.disabled || sib.offsetParent === null) continue;
        var r0 = sib.getBoundingClientRect(), my = r0.top + r0.height / 2;
        if (my > c0.top && my < c0.bottom && (dir === 'left' ? r0.right <= c0.left + 2 : r0.left >= c0.right - 2)) { focusMoved(sib); return; }
        break;
      }
    }
    // Fast path for up/down: measure whole rows first (one box per row), then only the cards in the nearest rows,
    // instead of every card on the page.
    if ((dir === 'up' || dir === 'down') && cur && cur.classList && cur.classList.contains('f') && scopeEl().contains(cur)) {
      var pick = nearVertical(cur, dir);
      if (pick) { focusMoved(pick); return; }
    }
    var els = focusables();
    if (els.indexOf(cur) < 0) { if (els[0]) els[0].focus(); return; }
    var c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
    var best = null, bestD = Infinity, horiz = dir === 'left' || dir === 'right';
    els.forEach(function (el) {
      if (el === cur) return;
      var r = el.getBoundingClientRect();
      var ok = dir === 'left' ? r.right <= c.left + 2 : dir === 'right' ? r.left >= c.right - 2 : dir === 'up' ? r.bottom <= c.top + 2 : r.top >= c.bottom - 2;
      if (!ok) return;
      var ex = r.left + r.width / 2, ey = r.top + r.height / 2;
      var along = horiz ? Math.abs(ex - cx) : Math.abs(ey - cy);
      var across = horiz ? Math.max(0, Math.max(r.top - c.bottom, c.top - r.bottom)) : Math.max(0, Math.max(r.left - c.right, c.left - r.right));
      var d = along + across * 3;
      if (d < bestD) { bestD = d; best = el; }
    });
    if (best) focusMoved(best);
  }
  function rowOf(el) { return el.closest('.hscroll, .grid, .cgrid, .group, .chips, .pf-list, .themes, .swatches, .stabs, .bb-btns, nav, .set-list, .art-tabs, .art-grid') || el.parentElement; }
  function nearVertical(cur, dir) {
    var c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, down = dir === 'down';
    // Rows of titles (Home, Movies, TV Shows…): only the next row is looked at, not every title on the page
    // (a big catalogue has thousands, and measuring them all on each press is what made scrolling lag on TVs).
    var hr = cur.closest && cur.closest('.hrow');
    if (hr) {
      var sib = hr;
      for (var tries = 0; tries < 6 && (sib = down ? sib.nextElementSibling : sib.previousElementSibling); tries++) {
        if (!sib.classList || !sib.classList.contains('hrow')) continue;
        var best0 = null, bd = Infinity;
        $$('.f', sib).forEach(function (el) {
          if (el.disabled || el.offsetParent === null) return;
          var r = el.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - cx);
          if (d < bd) { bd = d; best0 = el; }
        });
        if (best0) return best0;
      }
      // No more rows that way: the general search below finds the billboard / top bar (or nothing at the bottom).
      if (down) return null;
    }
    var groups = [], seen = [];
    $$('.f', scopeEl()).forEach(function (el) {
      if (el === cur || el.disabled) return;
      var g = rowOf(el), i = seen.indexOf(g);
      if (i < 0) { seen.push(g); groups.push({ g: g, els: [el] }); } else groups[i].els.push(el);
    });
    var cand = [];
    groups.forEach(function (x) {
      // Measure the whole row section: rows off screen aren't drawn (content-visibility) and stay that way.
      var r = (x.g.closest('.hrow') || x.g).getBoundingClientRect();
      if (!r.width && !r.height) return;
      var gap = down ? r.top - c.bottom : c.top - r.bottom;
      var reach = down ? r.bottom > c.bottom + 2 : r.top < c.top - 2;
      if (reach) cand.push({ x: x, d: Math.max(0, gap) });
    });
    cand.sort(function (a, b) { return a.d - b.d; });
    var best = null, bestD = Infinity;
    cand.slice(0, 3).forEach(function (k) {
      k.x.els.forEach(function (el) {
        if (el.offsetParent === null) return;
        var r = el.getBoundingClientRect();
        if (down ? r.top < c.bottom - 2 : r.bottom > c.top + 2) return;
        var ex = r.left + r.width / 2, ey = r.top + r.height / 2;
        var d = Math.abs(ey - (c.top + c.height / 2)) + Math.max(0, Math.max(r.left - c.right, c.left - r.right)) * 3 + Math.abs(ex - cx) * 0.1;
        if (d < bestD) { bestD = d; best = el; }
      });
    });
    return best;
  }
  function focusMoved(best) {
    var prev = document.activeElement;
    best.focus();
    // Leaving a text box with the remote locks it again (no keyboard next time you pass it).
    if (prev && prev !== best && prev.tagName === 'INPUT' && prev._typing) { prev._typing = false; lockInput(prev); }
    if (best.scrollIntoView) best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    // Back at the top bar or billboard: scroll Home back to the top like Netflix.
    if (best.closest('#topbar') || best.closest('#bb') || best.closest('.pagehead') || best.closest('#lhero')) { var h = $('#home'); if (h) h.scrollTop = 0; }
    if (!$('#modal').hidden && best.closest('.mhero')) $('#modal').scrollTop = 0;
  }
  function goBack() {
    if (YR.open) { yrClose(); return; }
    if (TRL.open) { trlStop(); return; }
    if (CFM.open) { CFM.close(false); return; }
    if (!$('#picker').hidden) { closePicker(null); return; }
    if (!$('#genres').hidden) { if (S.mxOpen) mxClose(); else if (S.rtOpen) closeRatings(); else if (S.tlOpen) trlClosePanel(); else if (S.otOpen) otClose(); else closeGenres(); return; }
    if (!$('#modal').hidden) { closeModal(); return; }
    if (!$('#profiles').hidden) {
      if (PF.mode === 'edit') ACT.pfCancel(); else if (PF.mode === 'order') { if (PF.grab >= 0) { PF.grab = -1; renderProfiles(); } else ACT.pfOrderDone(); } else if (PF.mode === 'manage' || PF.mode === 'pin') ACT.pfManageBack();
      return;
    }
    var ae = document.activeElement;
    if (S.guide && S.view === 'live' && ae && !ae.closest('#topbar') && !ae.closest('.pagehead')) { ACT.openGuide(); return; }
    if (!$('#app').hidden && ae && !ae.closest('#topbar')) {
      var nb = $('.navb.on'); if (nb) nb.focus();
    }
  }
  // Typing a channel number while watching live TV jumps straight to it.
  var CHNUM = { s: '', t: 0 };
  function channelDigit(d) {
    var it = P.cur; if (!it || it.kind !== 'live') return;
    CHNUM.s = (CHNUM.s + d).slice(-4);
    clearTimeout(CHNUM.t);
    toast('Channel ' + CHNUM.s, 1600);
    CHNUM.t = setTimeout(function () {
      var n = CHNUM.s; CHNUM.s = '';
      var idx = -1;
      it.list.forEach(function (c, i) { if (idx < 0 && String(c.num) === n) idx = i; });
      if (idx < 0 && +n >= 1 && +n <= it.list.length && !it.list.some(function (c) { return c.num; })) idx = +n - 1;
      if (idx < 0) { toast('There\'s no channel ' + n + ' in this list'); return; }
      zap(idx - it.i);
    }, 1400);
  }
  // Extra TV remote buttons (LG and others): colour keys and dedicated buttons.
  var EXTRA_KEYS = { 403: 'live', 404: 'movies', 405: 'series', 406: 'mylist', 457: 'info', 458: 'guide', 172: 'home', 36: 'home' };
  /* TV keyboard: on a TV, landing on a text box must not pop up the on-screen keyboard. Text boxes are "locked"
     (read-only) until you press OK on one (or point at it with the Magic Remote); leaving it locks it again. */
  function lockInput(el) {
    if (!IS_TV || !el || el.tagName !== 'INPUT' || el._typing) return;
    if (/^(text|password|search|url|email|number|tel)$/i.test(el.getAttribute('type') || 'text')) el.readOnly = true;
  }
  function unlockInput(el) {
    el._typing = true; el.readOnly = false;
    // Re-focus so the TV opens its keyboard now.
    el.blur(); setTimeout(function () { el.focus(); try { var n = el.value.length; el.setSelectionRange(n, n); } catch (x) {} }, 30);
  }
  if (IS_TV) {
    var lockAll = function (root) { if (root.tagName === 'INPUT') lockInput(root); else if (root.querySelectorAll) $$('input', root).forEach(lockInput); };
    lockAll(document.body);
    new MutationObserver(function (ms) { ms.forEach(function (m) { for (var i = 0; i < m.addedNodes.length; i++) if (m.addedNodes[i].nodeType === 1) lockAll(m.addedNodes[i]); }); })
      .observe(document.body, { childList: true, subtree: true });
    document.addEventListener('focusout', function (e) { var t = e.target; if (t && t.tagName === 'INPUT' && t._typing) setTimeout(function () { if (document.activeElement !== t) { t._typing = false; lockInput(t); } }, 60); }, true);
    // The Magic Remote pointer: a click on a text box means "I want to type".
    document.addEventListener('mousedown', function (e) { var t = e.target; if (t && t.tagName === 'INPUT' && t.readOnly && t._typing !== true) { t._typing = true; t.readOnly = false; } }, true);
  }
  // Letting go of OK: if it wasn't held long enough for the Remove menu, it's a normal press.
  // LG remotes repeat a held OK as quick "pressed, let go, pressed…" pairs, so a let-go only counts once no new
  // press follows within a quarter of a second; until then the hold keeps counting towards the Remove menu.
  document.addEventListener('keyup', function (e) {
    if (KEYS[e.keyCode] !== 'enter' || !RM.hold) return;
    var h = RM.hold; clearTimeout(h.up);
    h.up = setTimeout(function () {
      if (RM.hold !== h) return;
      RM.hold = null; clearTimeout(h.t);
      if (!h.fired && document.body.contains(h.el)) h.el.click();
    }, 250);
  });
  // Magic Remote pointer / mouse / touch: holding down on a title opens the menu too.
  var PHOLD = null;
  document.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;   // right-click has its own menu (below)
    var el = e.target.closest && e.target.closest('.f[data-l]');
    if (!el || !RM_LISTS[el.getAttribute('data-l')] || el.getAttribute('data-act') === 'rmItem') return;
    PHOLD = { el: el, fired: false, t: setTimeout(function () { if (PHOLD && PHOLD.el === el) PHOLD.fired = !!openRemoveMenu(el); }, 600) };
  }, true);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
    document.addEventListener(ev, function () { if (PHOLD) clearTimeout(PHOLD.t); }, true);
  });
  // After a hold opened the menu, the click that follows letting go must not also open the title.
  document.addEventListener('click', function (e) {
    if (PHOLD && PHOLD.fired && e.target.closest && e.target.closest('.f[data-l]') === PHOLD.el) { e.preventDefault(); e.stopPropagation(); }
    if (PHOLD && e.type === 'click') setTimeout(function () { PHOLD = null; }, 0);
  }, true);
  // Magic Remote / mouse: right-click (or a long press) on a title opens the same menu.
  document.addEventListener('contextmenu', function (e) {
    var el = e.target.closest && e.target.closest('.f[data-l]');
    if (el && RM_LISTS[el.getAttribute('data-l')] && openRemoveMenu(el)) e.preventDefault();
  });
  var MOVE_AT = 0;
  document.addEventListener('keydown', function (e) {
    if (pinButtonKey(e) || profileOrderKey(e)) return;
    if (YR.open && (KEYS[e.keyCode] === 'up' || KEYS[e.keyCode] === 'down')) { var yb = $(KEYS[e.keyCode] === 'up' ? '#yr [data-act="yrSound"]' : '#yr .yr-nav .btn.white'); if (yb) { e.preventDefault(); yb.focus(); return; } }
    if (YR.open && (KEYS[e.keyCode] === 'right' || KEYS[e.keyCode] === 'left')) { e.preventDefault(); var rtl = document.documentElement.getAttribute('dir') === 'rtl', fwd = (KEYS[e.keyCode] === 'right') !== rtl; if (fwd) { if (YR.i < YR.slides.length - 1) ACT.yrNext(); } else ACT.yrPrev(); return; }
    if (SLEEP.warn && !player.hidden) { e.preventDefault(); sleepClear(); toast(arOr('Sleep timer off', 'تم إيقاف مؤقت النوم')); return; }
    var k = KEYS[e.keyCode];
    var ae0 = document.activeElement;
    // OK on a locked text box opens the keyboard.
    if (IS_TV && ae0 && ae0.tagName === 'INPUT' && ae0.readOnly) {
      if (k === 'enter') { e.preventDefault(); unlockInput(ae0); return; }
      // Number keys on the remote (a PIN, a channel number) or a real keyboard type straight in.
      if (e.key && e.key.length === 1 && !e.ctrlKey && !e.altKey) {
        e.preventDefault(); ae0._typing = true; ae0.readOnly = false;
        if (!ae0.maxLength || ae0.maxLength < 0 || ae0.value.length < ae0.maxLength) ae0.value += e.key;
        ae0.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
    }
    var ae = document.activeElement, inInput = ae && ae.tagName === 'INPUT' && !ae.readOnly;
    var digit = e.keyCode >= 48 && e.keyCode <= 57 ? String(e.keyCode - 48) : e.keyCode >= 96 && e.keyCode <= 105 ? String(e.keyCode - 96) : null;
    if (digit !== null && !inInput) {
      if (!$('#profiles').hidden && PF.mode === 'pin') { e.preventDefault(); pinPress(digit); return; }
      if (!player.hidden) { e.preventDefault(); channelDigit(digit); return; }
    }
    // A trailer is playing: play/pause, rewind/forward and stop work; arrows and OK use its on-screen buttons.
    if (TRL.open) {
      trlWake();
      if (k === 'stop') { e.preventDefault(); trlStop(); return; }
      if (k === 'play' || k === 'pause' || k === 'playpause') { e.preventDefault(); trlCmd(k === 'playpause' ? 'toggle' : k); return; }
      if (k === 'rew' || k === 'ff') { e.preventDefault(); trlCmd('seek', k === 'ff' ? 10 : -10); return; }
      if (e.key === ' ') { e.preventDefault(); trlCmd('toggle'); return; }
    }
    if (!player.hidden) {
      if (e.key === 'f' || e.key === 'F') { if (IS_PC) toggleFs(); return; }
      if (e.key === ' ') { e.preventDefault(); playerKey('enter'); return; }
      if (k) { e.preventDefault(); playerKey(k); }
      return;
    }
    if (!k && EXTRA_KEYS[e.keyCode] && !$('#app').hidden && !inInput) {
      var x = EXTRA_KEYS[e.keyCode];
      e.preventDefault();
      if (x === 'guide') { go('live'); setTimeout(showGuide, 400); }
      else if (x !== 'info') go(x);
      return;
    }
    if (!k) return;
    if (inInput) {
      if (k === 'left' || k === 'right' || (k === 'back' && e.keyCode === 8)) return;
      if (k === 'enter') {
        if (ae.id === 'tmdbIn') { e.preventDefault(); ACT.tmdbSave(); }
        if (ae.id === 'omdbIn') { e.preventDefault(); ACT.omdbSave(); }
        if (ae.id === 'alIn') { e.preventDefault(); ACT.alSave(); }
        if (ae.id === 'ulName') { e.preventDefault(); if (CFM.nameOk && $('[data-nm]')) CFM.nameOk(); else { var mk = $('[data-ul="new"]'); if (mk) mk.click(); } }
        if (ae.id === 'pfName') { e.preventDefault(); ACT.pfSave(); }
        if (ae.id === 'asIn') { e.preventDefault(); ACT.asSave(); }
        if (ae.id === 'ytIn') { e.preventDefault(); ACT.ytSave(); }
        if (ae.id === 'ytQuotaIn') { e.preventDefault(); ACT.ytQuotaSave(); }
        if (ae.id === 'otIn') { e.preventDefault(); ACT.otSave(); }
        if (ae.id === 'cuUrl') { e.preventDefault(); ACT.cuUrlGo(); }
        return;
      }
      if (k === 'back') { e.preventDefault(); ae.blur(); goBack(); return; }
    }
    if (k === 'back') { e.preventDefault(); goBack(); return; }
    if (k === 'up' || k === 'down' || k === 'left' || k === 'right') {
      e.preventDefault();
      // Holding an arrow: move at most once every 90 ms, so the TV can keep up instead of queueing presses.
      var now = Date.now();
      if (e.repeat && now - MOVE_AT < 90) return;
      MOVE_AT = now; move(k); return;
    }
    // Recently Watched and My List titles: a short press plays/opens, holding OK opens the Remove menu.
    if (k === 'enter' && ae && ae.classList.contains('f') && RM_LISTS[ae.getAttribute('data-l')] && ae.getAttribute('data-act') !== 'rmItem') {
      e.preventDefault();
      // A new press within the let-go window is the same hold continuing (LG's key repeat).
      if (RM.hold) { clearTimeout(RM.hold.up); return; }
      if (e.repeat) return;
      var held = ae;
      RM.hold = { el: held, fired: false, t: setTimeout(function () { if (RM.hold) RM.hold.fired = openRemoveMenu(held) || 'none'; }, 600) };
      return;
    }
    if (k === 'enter' && ae && ae.classList.contains('f') && ae.tagName !== 'BUTTON' && ae.tagName !== 'INPUT') { e.preventDefault(); ae.click(); }
  });

  // Game controllers (Xbox, PlayStation and most USB/Bluetooth pads): D-pad or left stick to move,
  // A/Cross = OK, B/Circle = Back, X/Square = play/pause, bumpers = channel down/up.
  var PAD = { held: {}, last: {}, on: false };
  function padLoop() {
    var pads = navigator.getGamepads ? navigator.getGamepads() : [], any = false;
    for (var p = 0; p < pads.length; p++) {
      var g = pads[p]; if (!g) continue;
      any = true;
      var b = function (i) { return g.buttons[i] && g.buttons[i].pressed; };
      var ax = g.axes || [];
      var state = {
        up: b(12) || ax[1] < -0.6, down: b(13) || ax[1] > 0.6, left: b(14) || ax[0] < -0.6, right: b(15) || ax[0] > 0.6,
        enter: b(0), back: b(1), playpause: b(2), chdown: b(4), chup: b(5), home: b(16) || b(9)
      };
      Object.keys(state).forEach(function (k) {
        var now = Date.now();
        if (state[k]) {
          // First press acts at once; holding repeats (good for scrolling long lists).
          if (!PAD.held[k] || now - PAD.last[k] > (now - PAD.held[k] > 450 ? 110 : 9e9)) { PAD.last[k] = now; if (!PAD.held[k]) PAD.held[k] = now; padPress(k); }
        } else PAD.held[k] = 0;
      });
    }
    if (any) requestAnimationFrame(padLoop); else PAD.on = false;
  }
  function padPress(k) {
    if (!$('#profiles').hidden && PF.mode === 'pin' && k === 'back') { goBack(); return; }
    if (k === 'home') { remoteKey('home'); return; }
    remoteKey(k);
  }
  window.addEventListener('gamepadconnected', function () { if (!PAD.on) { PAD.on = true; requestAnimationFrame(padLoop); } toast('Controller connected'); });

  // Mouse and LG Magic Remote pointer: hovering a card or button highlights it, just like arrow keys.
  document.addEventListener('mouseover', function (e) {
    var el = e.target.closest && e.target.closest('.f');
    if (!el || el === document.activeElement || el.tagName === 'INPUT' || !player.hidden) return;
    var ae = document.activeElement; if (ae && ae.tagName === 'INPUT') return;
    if (el.closest('#app') || el.closest('#modal') || el.closest('#profiles') || el.closest('#picker') || el.closest('#genres') || el.closest('#notes')) el.focus({ preventScroll: true });
  });

  /* ---------- Arabic interface ---------- */
  // Translates the app's own words as screens appear (titles and channel names from the provider stay as they are).
  var AR = {
    'Home': 'الرئيسية', 'Live TV': 'البث المباشر', 'Movies': 'الأفلام', 'TV Shows': 'المسلسلات', 'Sports': 'الرياضة', 'My List': 'قائمتي', 'Search': 'بحث', 'Settings': 'الإعدادات',
    'Sign In': 'تسجيل الدخول', 'Sign In with Your Phone': 'سجّل الدخول بهاتفك', 'Try the Demo': 'جرّب العرض التجريبي', 'Signing In…': 'جارٍ تسجيل الدخول…',
    'What you type here is remembered on this device only, so you won\'t have to type it again.': 'يُحفظ ما تكتبه هنا على هذا الجهاز فقط، فلن تحتاج إلى كتابته مرة أخرى.',
    'Server URL (e.g. http://example.com:8080)': 'رابط الخادم (مثال: http://example.com:8080)', 'Username': 'اسم المستخدم', 'Password': 'كلمة المرور',
    'Type them here instead': 'اكتبها هنا بدلاً من ذلك', 'Sign in with your phone': 'سجّل الدخول بهاتفك', 'Use your phone as a remote': 'استخدم هاتفك كجهاز تحكم',
    'Connect your phone to the same Wi-Fi as this PC.': 'وصّل هاتفك بنفس شبكة الواي فاي المتصل بها هذا الجهاز.',
    'Point your phone\'s camera at this code and open the link.': 'وجّه كاميرا هاتفك إلى هذا الرمز وافتح الرابط.',
    'The code changes every time {APP} starts, so only someone in front of this screen can use it.': 'يتغيّر الرمز في كل مرة يبدأ فيها التطبيق، لذا لا يستخدمه إلا من هو أمام هذه الشاشة.',
    'Who\'s watching?': 'من يشاهد؟', 'Manage Profiles': 'إدارة الملفات الشخصية', 'Add Profile': 'إضافة ملف شخصي', 'Edit Profile': 'تعديل الملف الشخصي', 'Done': 'تم',
    'Subscription:': 'الاشتراك:', 'Change icon': 'تغيير الصورة', 'Name': 'الاسم', 'Background colour': 'لون الخلفية', 'Kids profile': 'ملف للأطفال',
    'Only shows children\'s movies, shows and channels.': 'يعرض أفلام ومسلسلات وقنوات الأطفال فقط.', 'Profile lock (PIN)': 'قفل الملف (رمز PIN)',
    'Save': 'حفظ', 'Cancel': 'إلغاء', 'Delete Profile': 'حذف الملف', 'Press again to delete': 'اضغط مرة أخرى للحذف', 'Give this profile a name.': 'اكتب اسماً لهذا الملف.',
    'Profile lock is on.': 'قفل الملف مفعّل.', 'Enter your PIN to access this profile.': 'أدخل رمز PIN للدخول إلى هذا الملف.', 'Wrong PIN. Try again.': 'رمز خاطئ. حاول مرة أخرى.',
    'Choose a profile icon': 'اختر صورة للملف', 'Your Picture': 'صورتك', 'Classic': 'كلاسيكي', 'Anime': 'أنمي', 'Football': 'كرة القدم', 'Basketball': 'كرة السلة', 'Volleyball': 'الكرة الطائرة',
    'Search characters, players or shows': 'ابحث عن شخصيات أو لاعبين أو مسلسلات', 'Stars': 'النجوم', 'Top Clubs': 'أفضل الأندية', 'Men': 'رجال', 'Women': 'سيدات', 'All': 'الكل',
    'Most Popular Characters': 'الشخصيات الأكثر شعبية', 'Football Stars': 'نجوم كرة القدم', 'Basketball Stars': 'نجوم كرة السلة', 'Characters': 'الشخصيات', 'Players': 'اللاعبون',
    'Use your own picture': 'استخدم صورتك الخاصة', 'Choose a picture': 'اختر صورة', 'Load': 'تحميل', 'Zoom': 'تكبير', 'Position': 'الموضع', 'Rotate': 'تدوير',
    'Show whole picture': 'إظهار الصورة كاملة', 'Fill the square': 'ملء المربع', 'Reset': 'إعادة ضبط', 'Use This Picture': 'استخدم هذه الصورة',
    'Formats': 'الصيغ', 'Best size': 'أفضل حجم', 'Largest file': 'أكبر حجم', 'Saved as': 'تُحفظ بصيغة',
    'Play': 'تشغيل', 'More Info': 'مزيد من المعلومات', 'Resume': 'استئناف', 'Start Over': 'من البداية', 'Watch Live': 'شاهد مباشرة', 'LIVE': 'مباشر',
    'Recently Played': 'شوهد مؤخراً', 'Your Channels': 'قنواتك', 'Continue Watching': 'تابع المشاهدة', 'Your Top 10 Channels': 'أفضل 10 قنوات لديك',
    'Top 10 Movies Today': 'أفضل 10 أفلام اليوم', 'Top 10 TV Shows Today': 'أفضل 10 مسلسلات اليوم', 'Live channel': 'قناة مباشرة', 'Explore all': 'استكشف الكل',
    'Genres': 'التصنيفات', 'Categories': 'الفئات', 'TV Guide': 'دليل البرامج', 'Movie Genres': 'تصنيفات الأفلام', 'TV Show Genres': 'تصنيفات المسلسلات', 'Channel Categories': 'فئات القنوات',
    'All Movies': 'كل الأفلام', 'All TV Shows': 'كل المسلسلات', 'All Channels': 'كل القنوات', 'Suggested': 'مقترح', 'A–Z': 'أ–ي', 'Newest': 'الأحدث', 'Top Rated': 'الأعلى تقييماً',
    'Loading…': 'جارٍ التحميل…', 'Loading channels…': 'جارٍ تحميل القنوات…', 'Loading matches…': 'جارٍ تحميل المباريات…', 'Loading your library…': 'جارٍ تحميل مكتبتك…',
    'Nothing here yet.': 'لا يوجد شيء هنا بعد.', 'Episodes': 'الحلقات', 'Cast': 'طاقم التمثيل', 'Cast:': 'التمثيل:', 'Genres:': 'التصنيف:', 'Director:': 'الإخراج:', 'Created by:': 'من تأليف:',
    'No description available yet.': 'لا يوجد وصف بعد.', 'Movies & TV': 'أفلام ومسلسلات',
    'Skip Intro': 'تخطي المقدمة', 'Next Episode': 'الحلقة التالية', 'Watch Credits': 'شاهد التترات', 'Intro skipped': 'تم تخطي المقدمة', 'Picking up where you left off': 'نكمل من حيث توقفت',
    'Try Again': 'حاول مرة أخرى', 'Go Back': 'رجوع', 'Something went wrong': 'حدث خطأ ما', 'Added to My List': 'أُضيف إلى قائمتي', 'Removed from My List': 'أُزيل من قائمتي',
    'Yesterday': 'أمس', 'Today': 'اليوم', 'Tomorrow': 'غداً', 'Top Leagues': 'أهم الدوريات', 'Live Now': 'مباشر الآن', 'My Reminders': 'تذكيراتي', 'All Leagues': 'كل الدوريات',
    'Find Channel': 'ابحث عن القناة', 'Dismiss': 'إغلاق', 'Full time': 'انتهت', 'HALF-TIME': 'استراحة', 'Postponed': 'مؤجلة', 'Cancelled': 'ملغاة',
    'Kick-off! The match is starting now.': 'انطلقت المباراة الآن!', 'Reminder removed': 'تم حذف التذكير', 'We\'ll remind you 10 minutes before kick-off': 'سنذكّرك قبل انطلاق المباراة بعشر دقائق',
    'General': 'عام', 'Account': 'الحساب', 'Profiles & Kids': 'الملفات والأطفال', 'Playback': 'التشغيل', 'Sports & Notifications': 'الرياضة والتنبيهات', 'Prayer Times & Ramadan': 'أوقات الصلاة ورمضان', 'Pick for Me': 'اختر لي', 'Pick something for me': 'اختر لي شيئاً', 'My Teams': 'فرقي', 'Match events': 'أحداث المباراة', 'Artwork': 'الصور', 'Phone & Remote': 'الهاتف والتحكم', 'About': 'حول',
    'Look & Feel': 'المظهر', 'Language': 'اللغة', 'Performance': 'الأداء', 'Controls': 'التحكم', 'Automatic (recommended)': 'تلقائي (موصى به)', 'High quality': 'جودة عالية', 'Smooth': 'سلس', 'Light (for budget TVs)': 'خفيف (للشاشات الاقتصادية)',
    'Subscription': 'الاشتراك', 'Time left': 'المدة المتبقية', 'Ends on': 'ينتهي في', 'Status': 'الحالة', 'Screens': 'الشاشات', 'Server': 'الخادم', 'Live TV Picture': 'صورة البث المباشر',
    'Standard (recommended)': 'قياسي (موصى به)', 'Alternative (try if channels stutter)': 'بديل (جرّبه إذا تقطّعت القنوات)', 'Refresh Channels & Library': 'تحديث القنوات والمكتبة', 'Sign Out': 'تسجيل الخروج',
    'Watching as': 'تشاهد باسم', 'Switch Profile': 'تبديل الملف', 'Skip Intro button': 'زر تخطي المقدمة', 'Play next episode automatically': 'تشغيل الحلقة التالية تلقائياً', 'Intro length': 'مدة المقدمة',
    '1 minute': 'دقيقة واحدة', '1½ minutes (most shows)': 'دقيقة ونصف (لمعظم المسلسلات)', '2 minutes': 'دقيقتان', 'Notifications': 'التنبيهات', 'Match reminders': 'تذكير بالمباريات',
    'Reminders set': 'التذكيرات المضبوطة', 'None': 'لا يوجد', 'Clear All Reminders': 'حذف كل التذكيرات', 'Save Key': 'حفظ المفتاح', 'Remove Key': 'إزالة المفتاح', 'Turn On Sports': 'تفعيل الرياضة',
    'Turn On Artwork': 'تفعيل الصور', 'Turn Off Artwork': 'إيقاف الصور', 'Clear Saved Pictures & Icons': 'مسح الصور والأيقونات المحفوظة', 'Paste your key here': 'الصق المفتاح هنا',
    'Restart to finish': 'أعد التشغيل للإنهاء', 'Restart Now': 'أعد التشغيل الآن', 'Later': 'لاحقاً', 'Version': 'الإصدار', 'Device': 'الجهاز', 'App': 'التطبيق', 'Performance mode': 'وضع الأداء',
    'Close': 'إغلاق', 'Back': 'رجوع', 'Full screen (F)': 'ملء الشاشة (F)', 'Switch profile': 'تبديل الملف', 'Titles, channels, shows…': 'أفلام، قنوات، مسلسلات…',
    'Up / Down change channel': 'أعلى / أسفل لتغيير القناة', 'Back to exit': 'رجوع للخروج', 'OK play / pause': 'موافق للتشغيل / الإيقاف', 'Left / Right skip 10s': 'يمين / يسار لتخطي 10 ثوانٍ',
    'Profile added': 'تمت إضافة الملف', 'Profile saved': 'تم حفظ الملف', 'Saved': 'تم الحفظ', 'Artwork is on': 'الصور مفعّلة', 'Artwork is off': 'الصور متوقفة', 'Controller connected': 'تم توصيل وحدة التحكم',
    'Light mode is on': 'الوضع الخفيف مفعّل', 'Smooth mode is on': 'الوضع السلس مفعّل', 'High quality is on': 'الجودة العالية مفعّلة', 'Automatic mode is on': 'الوضع التلقائي مفعّل',
    'Details received from your phone': 'تم استلام البيانات من هاتفك', 'Photo received from your phone': 'تم استلام الصورة من هاتفك', 'Couldn\'t load matches': 'تعذّر تحميل المباريات',
    'Live scores need your API-Sports key': 'النتائج المباشرة تحتاج مفتاح API-Sports', 'Open Settings': 'افتح الإعدادات', 'Wrong username or password': 'اسم المستخدم أو كلمة المرور غير صحيحة',
    'Can\'t connect to the TV server': 'تعذّر الاتصال بخادم البث', 'Your subscription has ended': 'انتهى اشتراكك', 'No connection': 'لا يوجد اتصال', 'KIDS': 'أطفال',
    'F I L M': 'فيلم', 'S E R I E S': 'مسلسل', 'Featured film': 'فيلم مميز', 'Featured series': 'مسلسل مميز',
    'Show pictures of episodes I haven\'t watched': 'اعرض صور الحلقات التي لم أشاهدها', 'Off: those episodes show the show\'s background instead, because episode pictures can give away what happens.': 'عند الإيقاف تظهر خلفية المسلسل بدلاً منها، لأن صور الحلقات قد تكشف الأحداث.',
    'Turn off the log': 'إيقاف السجل', 'Log': 'السجل', 'Change Order': 'تغيير الترتيب',
    'Nothing is recorded, and the Log on the phone or laptop remote stays empty. Turn it back on when you need to report a problem.': 'لا يُسجَّل شيء، ويبقى السجل في ريموت الجوال أو اللابتوب فارغاً. أعد تشغيله عند الحاجة للإبلاغ عن مشكلة.',
    'Appearance': 'المظهر', 'Personalize your viewing experience': 'خصّص تجربة المشاهدة', 'Interface theme': 'سمة الواجهة', 'ON NOW': 'يُعرض الآن', 'The classic {APP} look': 'مظهر {APP_AR} الكلاسيكي', 'Bold red on deep black': 'أحمر جريء على أسود عميق',
    'Fresh green on midnight blue': 'أخضر منعش على أزرق ليلي', 'Electric violet on charcoal': 'بنفسجي كهربائي على رمادي داكن', 'Warm cream on ink black': 'كريمي دافئ على أسود حبري',
    'Frosted glass and white on black': 'زجاج مصنفر وأبيض على أسود', 'Changes the colours and style of the whole app. {APP} restarts once to update the logo and icons.': 'يغيّر ألوان التطبيق ومظهره بالكامل. يُعاد تشغيل التطبيق مرة واحدة لتحديث الشعار والأيقونات.',
    'Arabic, with the layout flipped right-to-left': 'العربية، مع قلب الاتجاه من اليمين إلى اليسار', 'All animations, blur and effects. Best for PCs and newer TVs.': 'كل الحركات والمؤثرات. الأفضل للحواسيب والشاشات الحديثة.',
    'Gentler, shorter animations. Good if movement feels jumpy.': 'حركات أهدأ وأقصر. مناسب إذا بدت الحركة متقطعة.', 'Turns off heavy effects and loads less at once, so older or cheaper TVs stay fast.': 'يوقف المؤثرات الثقيلة ويحمّل أقل في كل مرة، لتبقى الشاشات القديمة أو الاقتصادية سريعة.',
    'Shows "Skip Intro" at the start of episodes.': 'يُظهر زر "تخطي المقدمة" في بداية الحلقات.', 'Counts down from 10 at the end of an episode.': 'عدّ تنازلي من 10 في نهاية الحلقة.',
    'Your new look is on.': 'تم تطبيق المظهر الجديد.', 'Phone link works in the {APP} app for Windows.': 'ربط الهاتف يعمل في تطبيق {APP_AR} لنظام ويندوز.',
    'Search': 'بحث', 'Watch Credits': 'شاهد التترات', 'Next Episode': 'الحلقة التالية', 'Episode': 'الحلقة',
    '{SHORT} Red': '{APP_AR} الأحمر', '{SHORT} Blue': '{APP_AR} الأزرق', 'The original blue {SHORT} logo': 'شعار {APP_AR} الأزرق الأصلي', 'Active': 'نشط', 'Demo': 'تجريبي',
    'Channels': 'القنوات', 'TMDB key': 'مفتاح TMDB', 'API-Sports key': 'مفتاح API-Sports', 'Windows PC': 'حاسوب ويندوز', 'LG TV': 'تلفاز LG', 'Web': 'متصفح', 'Light': 'خفيف',
    'Log Out': 'تسجيل الخروج', 'Play in VLC': 'شغّل في VLC', 'Try FFmpeg': 'جرّب FFmpeg', 'Already playing through FFmpeg': 'يعمل بالفعل عبر FFmpeg', 'Opening in VLC…': 'جارٍ الفتح في VLC…', 'Fixing the sound…': 'جارٍ إصلاح الصوت…', 'This file needs converting. Starting it now…': 'هذا الملف يحتاج إلى تحويل. يبدأ الآن…', 'Key in use': 'المفتاح المستخدم', 'This device\'s own key': 'مفتاح خاص بهذا الجهاز', 'Built in for your home': 'مدمج لمنزلك', 'Not set': 'غير مضبوط', 'Different key for this device': 'مفتاح مختلف لهذا الجهاز', 'Optional': 'اختياري', 'Use Built-in Key': 'استخدم المفتاح المدمج', 'Using the built-in key': 'يُستخدم المفتاح المدمج', 'Key removed': 'تمت إزالة المفتاح', 'Logged out': 'تم تسجيل الخروج', 'Log out of {APP}?': 'تسجيل الخروج من {APP_AR}؟', 'Expires': 'ينتهي', 'Never': 'أبداً'
  };
  // Whole notes (which mix plain and bold text) are translated as one piece so they never come out half-English.
  var AR_BLOCK = {
    'If a channel won\'t start, the player automatically tries the other option first.': 'إذا لم تعمل قناة، يجرّب المشغّل الخيار الآخر تلقائياً.',
    'Changes the colours and style of the whole app. {APP} restarts once to update the logo and icons.': 'يغيّر ألوان التطبيق ومظهره بالكامل. يُعاد تشغيل التطبيق مرة واحدة لتحديث الشعار والأيقونات.',
    '"Skip Intro" jumps to this point. TV providers don\'t mark where intros end, so pick what suits the shows you watch.': 'زر "تخطي المقدمة" ينقلك إلى هذه النقطة. مزودو البث لا يحددون نهاية المقدمة، فاختر ما يناسب المسلسلات التي تشاهدها.',
    'Frees space by forgetting saved artwork, cast photos and profile-icon lists. They load again when needed.': 'يوفّر المساحة بنسيان الصور المحفوظة وصور الممثلين وقوائم صور الملفات. ستُحمّل مجدداً عند الحاجة.',
    'Tap "Remote": arrows, OK, Back, play/pause, channel up/down, and typing for search.': 'اضغط "Remote": الأسهم، موافق، رجوع، تشغيل/إيقاف، تغيير القناة، والكتابة للبحث.',
    'On your phone, type your details and press "Send to Screen".': 'على هاتفك، اكتب بياناتك ثم اضغط "Send to Screen".',
    'Pick a photo, frame it, press Send to Screen.': 'اختر صورة، اضبطها، ثم اضغط "Send to Screen".',
    'Add your free key in Settings → Sports to see today\'s matches, live scores, and reminders that pop up before kick-off.': 'أضف مفتاحك المجاني في الإعدادات ← الرياضة لترى مباريات اليوم والنتائج المباشرة وتذكيرات قبل انطلاق المباريات.',
    'Your provider doesn\'t have categories marked for kids (like "Kids" or "Cartoons"), so there\'s nothing to show in a kids profile yet.': 'لا يوجد لدى مزوّدك فئات مخصّصة للأطفال (مثل "أطفال" أو "كرتون")، لذا لا يوجد ما يُعرض في ملف الأطفال حالياً.',
    'Your provider doesn\'t have any categories marked for kids here.': 'لا يوجد لدى مزوّدك فئات للأطفال هنا.',
    'Works with any TV remote (arrows, OK, Back, play/pause, channel up/down and number keys), the LG Magic Remote pointer, a mouse, a keyboard, a game controller, or your phone (Phone & Remote). Keyboard: arrows move, Enter selects, Esc or Backspace goes back, F is full screen.':
      'يعمل مع أي جهاز تحكم تلفاز (الأسهم، موافق، رجوع، تشغيل/إيقاف، تغيير القناة والأرقام)، ومؤشر LG Magic Remote، والفأرة، ولوحة المفاتيح، وأذرع الألعاب، أو هاتفك (الهاتف والتحكم). لوحة المفاتيح: الأسهم للتنقل، Enter للاختيار، Esc أو Backspace للرجوع، F لملء الشاشة.',
    'Works with any TV remote (arrows, OK, Back, play/pause, channel up/down and number keys), the LG Magic Remote pointer, a mouse, a keyboard, a game controller, or your phone (Phone & Remote). Keyboard: arrows move, Enter selects, Esc or Backspace goes back.':
      'يعمل مع أي جهاز تحكم تلفاز (الأسهم، موافق، رجوع، تشغيل/إيقاف، تغيير القناة والأرقام)، ومؤشر LG Magic Remote، والفأرة، ولوحة المفاتيح، وأذرع الألعاب، أو هاتفك. لوحة المفاتيح: الأسهم للتنقل، Enter للاختيار، Esc أو Backspace للرجوع.',
    'In Manage Profiles you can make any profile a Kids profile (only children\'s categories are shown) and add a 4-number PIN so only people who know it can open that profile.':
      'من إدارة الملفات الشخصية يمكنك جعل أي ملف "ملف أطفال" (تظهر فئات الأطفال فقط)، وإضافة رمز PIN من 4 أرقام حتى لا يفتح الملف إلا من يعرفه.',
    'The same page also lets you sign in (on the sign-in screen, choose "Sign In with Your Phone") and send a profile picture (Change icon → Your Picture). The first time, Windows may ask whether to allow {APP} on your network: choose Allow for private networks.':
      'تتيح لك الصفحة نفسها أيضاً تسجيل الدخول (من شاشة تسجيل الدخول اختر "سجّل الدخول بهاتفك") وإرسال صورة للملف (تغيير الصورة ← صورتك). في المرة الأولى قد يسألك ويندوز عن السماح لـ {APP_AR} على شبكتك: اختر "السماح" للشبكات الخاصة.',
    'Adds posters, backgrounds, title logos, descriptions, cast photos and Top 10 trends. Get a free key at themoviedb.org → Settings → API. This product uses the TMDB API but is not endorsed or certified by TMDB.':
      'يضيف الملصقات والخلفيات وشعارات العناوين والأوصاف وصور الممثلين وقوائم أفضل 10. احصل على مفتاح مجاني من themoviedb.org ← الإعدادات ← API. يستخدم هذا المنتج واجهة TMDB لكنه غير معتمد منها.',
    'Artwork is on. Adds posters, backgrounds, title logos, descriptions, cast photos and Top 10 trends. Get a free key at themoviedb.org → Settings → API. This product uses the TMDB API but is not endorsed or certified by TMDB.':
      'الصور مفعّلة. يضيف الملصقات والخلفيات وشعارات العناوين والأوصاف وصور الممثلين وقوائم أفضل 10. يستخدم هذا المنتج واجهة TMDB لكنه غير معتمد منها.',
    'Powers the Sports page (live scores), match reminders, and full club squads for profile icons. Free plan: 100 requests a day. Today\'s scores refresh every 3 minutes at most while you\'re on the Sports page, so a normal day uses well under that. Get a key at api-sports.io.':
      'يشغّل صفحة الرياضة (النتائج المباشرة) وتذكيرات المباريات وتشكيلات الأندية لصور الملفات. الخطة المجانية: 100 طلب يومياً. تتحدث نتائج اليوم كل 3 دقائق كحد أقصى أثناء وجودك في صفحة الرياضة، لذا يبقى الاستخدام العادي أقل من ذلك بكثير. احصل على مفتاح من api-sports.io.',
    'On. Powers the Sports page (live scores), match reminders, and full club squads for profile icons. Free plan: 100 requests a day. Today\'s scores refresh every 3 minutes at most while you\'re on the Sports page, so a normal day uses well under that. Get a key at api-sports.io.':
      'مفعّل. يشغّل صفحة الرياضة والنتائج المباشرة وتذكيرات المباريات وتشكيلات الأندية. الخطة المجانية: 100 طلب يومياً، ويبقى الاستخدام العادي أقل من ذلك بكثير.',
    'Artwork and details: TMDB (not endorsed or certified by TMDB). TV characters: TVMaze. Anime: AniList. Players and sports: TheSportsDB and API-Sports. Themes are colour schemes inspired by other apps and aren\'t affiliated with them.':
      'الصور والتفاصيل: TMDB (غير معتمد منها). شخصيات المسلسلات: TVMaze. الأنمي: AniList. اللاعبون والرياضة: TheSportsDB و API-Sports. الأنماط ألوان مستوحاة من تطبيقات أخرى ولا ترتبط بها.',
    'A notification pops up 10 minutes before kick-off and at kick-off, even while you\'re watching.': 'يظهر تنبيه قبل انطلاق المباراة بعشر دقائق وعند انطلاقها، حتى أثناء المشاهدة.',
    'You\'ll need your server, username and password to sign in again. Your profiles, My List, settings and saved keys stay on this device.': 'ستحتاج إلى الخادم واسم المستخدم وكلمة المرور لتسجيل الدخول مجدداً. تبقى ملفاتك وقائمتك وإعداداتك ومفاتيحك المحفوظة على هذا الجهاز.',
    'Your new look is on. {APP} needs a quick restart so the logo, icons and every screen pick it up. It only takes a few seconds.': 'تم تطبيق المظهر الجديد. يحتاج {APP_AR} إلى إعادة تشغيل سريعة ليظهر الشعار والأيقونات وكل الشاشات بالمظهر الجديد. يستغرق ذلك ثوانٍ فقط.',
    'The app will switch to Arabic. {APP} needs a quick restart so the logo, icons and every screen pick it up. It only takes a few seconds.': 'سيتحول التطبيق إلى العربية. يحتاج إلى إعادة تشغيل سريعة، تستغرق ثوانٍ فقط.',
    'The app will switch to English. {APP} needs a quick restart so the logo, icons and every screen pick it up. It only takes a few seconds.': 'سيتحول التطبيق إلى الإنجليزية. يحتاج إلى إعادة تشغيل سريعة، تستغرق ثوانٍ فقط.'
  };
  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  var AR_RX = [
    [/^(\d+) days left$/, 'متبقٍ $1 يوم'], [/^1 day left$/, 'متبقٍ يوم واحد'], [/^Ends today$/, 'ينتهي اليوم'], [/^Expired$/, 'منتهٍ'], [/^No end date$/, 'بلا تاريخ انتهاء'],
    [/^(\d+) channels?$/, '$1 قناة'], [/^(\d+) movies?$/, '$1 فيلم'], [/^(\d+) shows?$/, '$1 مسلسل'], [/^(\d+)h (\d+)m left$/, 'متبقٍ $1 س $2 د'], [/^(\d+)m left$/, 'متبقٍ $1 د'],
    [/^Search in (.+)$/, 'ابحث في $1'], [/^Search (\d+) categories$/, 'ابحث في $1 فئة'], [/^Starts in (\d+) minutes$/, 'تبدأ خلال $1 دقيقة'], [/^Channel (\d+)$/, 'القناة $1'],
    [/^Season (\d+)$/, 'الموسم $1'], [/^(\d+) Seasons?$/, '$1 مواسم'], [/^Resume S(\d+):E(\d+)$/, 'استئناف م$1:ح$2'], [/^Episode (\d+)$/, 'الحلقة $1'],
    [/^(Netflix|Shahid|StarzPlay|Thmanyah|Apple TV) Style$/, 'نمط $1'], [/^(\d+) in use of (\d+|\?) allowed$/, '$1 قيد الاستخدام من أصل $2'],
    [/^(\d+) match(es)?$/, '$1 مباراة'], [/^Picks the best mode for this (device|TV)\.$/, 'يختار أفضل وضع لهذا الجهاز.'],
    [/^Picks the best mode for this (device|TV)\. This device looks low-powered, so Light mode is being used\.$/, 'يختار أفضل وضع لهذا الجهاز. يبدو هذا الجهاز محدود القدرات، لذا يُستخدم الوضع الخفيف.'],
    [/^Updated (.+) · refreshes every 3 minutes$/, 'آخر تحديث $1 · يتحدّث كل 3 دقائق'], [/^· ends (.+)$/, '· ينتهي $1'], [/^Next: (.+) at (.+)$/, 'التالي: $1 الساعة $2'],
    [/^Sort: (.+)$/, function (m, a) { return 'الترتيب: ' + (AR[a] || a); }], [/^Next Episode in$/, 'الحلقة التالية خلال'], [/^LIVE (\d+)'$/, "مباشر $1'"]
  ];
  // Words added with per-profile themes, kids mode, Sub/Dub and the longer sports calendar.
  (function () {
    var more = {
      'Royal Blue': 'الأزرق الملكي', 'Bright blue on deep navy': 'أزرق ساطع على كحلي داكن', 'Plum Night': 'ليل البرقوق',
      'Magenta and violet on near-black': 'أرجواني وبنفسجي على أسود', 'Sky Blue': 'أزرق سماوي', 'Clear sky blue on dark slate': 'أزرق سماوي صافٍ على رمادي داكن',
      'Sunset Orange': 'برتقالي الغروب', 'Warm orange on charcoal': 'برتقالي دافئ على فحمي',
      'Crimson Night': 'الليل القرمزي', 'Emerald Night': 'الليل الزمردي', 'Violet Night': 'الليل البنفسجي', 'Desert Sand': 'رمال الصحراء', 'Crystal': 'كريستال', 'Custom': 'مخصّص',
      'Bold red on deep black': 'أحمر جريء على أسود داكن', 'Fresh green on midnight blue': 'أخضر منعش على أزرق ليلي', 'Electric violet on charcoal': 'بنفسجي لامع على رمادي فحمي',
      'Warm cream on ink black': 'كريمي دافئ على أسود حبري', 'Frosted glass and white on black': 'زجاج مصنفر وأبيض على أسود', 'Pick your own colours': 'اختر ألوانك بنفسك',
      'Ocean Fun': 'مرح المحيط', 'Candy Pop': 'حلوى ملوّنة', 'Jungle': 'الغابة', 'Space Trip': 'رحلة فضائية',
      'Sunny yellow on bright blue': 'أصفر مشمس على أزرق زاهٍ', 'Bubblegum pink on grape': 'وردي على بنفسجي', 'Orange on leafy green': 'برتقالي على أخضر', 'Neon cyan on deep space': 'سماوي مضيء على فضاء داكن',
      'Edit Custom Colours': 'تعديل الألوان المخصّصة', 'Custom Colours': 'الألوان المخصّصة', 'Bird Logo Colour': 'لون شعار الطائر', 'Any colour (hex code)': 'أي لون (رمز hex)',
      'Use This Colour': 'استخدم هذا اللون', 'Theme colour': 'لون المظهر', 'Primary': 'الأساسي', 'Secondary': 'الثانوي', 'Tertiary': 'الثالث',
      'Buttons and highlights': 'الأزرار والتمييز', 'Background': 'الخلفية', 'Cards and panels': 'البطاقات واللوحات', 'Greys': 'رماديات', 'Lighter or darker': 'أفتح أو أغمق',
      'Darker': 'أغمق', 'Lighter': 'أفتح', 'Hex code': 'رمز hex', 'Use': 'استخدم', 'Save Colours': 'حفظ الألوان', 'Custom colours saved': 'حُفظت الألوان المخصّصة',
      'Bird colour changed': 'تغيّر لون الطائر', 'Colours received from your phone': 'وصلت الألوان من هاتفك', 'Kids Channels': 'قنوات الأطفال', 'Cartoons': 'كرتون', 'Kids Anime': 'أنمي للأطفال',
      'No background only': 'بدون خلفية فقط', 'This title isn\'t for kids': 'هذا العنوان ليس للأطفال', 'Back': 'رجوع', 'Sub': 'مترجم', 'Dub': 'مدبلج',
      'Showing the dubbed version': 'يُعرض الإصدار المدبلج', 'Showing the subtitled version': 'يُعرض الإصدار المترجم', 'Results': 'النتائج', 'Upcoming matches': 'المباريات القادمة',
      'This profile will switch to Arabic.': 'سيتحوّل هذا الملف إلى العربية.', 'This profile will switch to English.': 'سيتحوّل هذا الملف إلى الإنجليزية.',
      'Red': 'أحمر', 'Blue': 'أزرق', 'Green': 'أخضر', 'Gold': 'ذهبي', 'Purple': 'بنفسجي', 'Pink': 'وردي', 'Orange': 'برتقالي', 'Teal': 'فيروزي', 'White': 'أبيض', 'Black': 'أسود',
      'Vice Sunset': 'غروب فايس', 'Neon City': 'مدينة النيون', 'Aurora': 'الشفق القطبي', 'Ember': 'الجمر', 'Deep Sea': 'أعماق البحر', 'Royal Gold': 'الذهب الملكي',
      'Sakura': 'ساكورا', 'Code Green': 'الكود الأخضر', 'Rainbow': 'قوس قزح',
      'Neon pink and sunset orange over palm-tree nights': 'وردي نيون وبرتقالي الغروب في ليالي النخيل', 'Electric violet with magenta glow': 'سماوي كهربائي مع توهج أرجواني',
      'Electric cyan with magenta glow': 'سماوي كهربائي مع توهج أرجواني', 'Northern-lights mint and violet': 'نعناعي وبنفسجي كالشفق القطبي', 'Fiery orange on charcoal': 'برتقالي ناري على فحمي',
      'Glowing aqua on ocean navy': 'أزرق مائي متوهج على كحلي المحيط', 'Gold on deep indigo': 'ذهبي على نيلي داكن', 'Cherry-blossom pink on plum': 'وردي أزهار الكرز على البرقوقي',
      'Neon green on black, hacker style': 'أخضر نيون على أسود بأسلوب الهاكر', 'Every colour on a purple sky': 'كل الألوان على سماء بنفسجية',
      'Global Settings': 'الإعدادات العامة', 'Display & Performance': 'العرض والأداء', 'Opening': 'الافتتاح', 'Intro animation and sound': 'حركة وصوت المقدمة',
      'Audio & Subtitles': 'الصوت والترجمة', 'Version': 'الإصدار', 'Audio': 'الصوت', 'Subtitles': 'الترجمة', 'Off': 'إيقاف', 'Original': 'الأصلي', 'Dubbed': 'مدبلج',
      'Sub (original voices)': 'مترجم (الأصوات الأصلية)', 'Dub (your language)': 'مدبلج (بلغتك)', 'None in this video': 'لا يوجد في هذا الفيديو',
      'Phone': 'الهاتف', 'Profiles': 'الملفات', 'Blue Bubblegum': 'العلكة الزرقاء', 'Bubblegum pink on bright blue': 'وردي على أزرق زاهٍ',
      'Pastel sunset, palm trees and city lights': 'غروب هادئ ونخيل وأضواء المدينة',
      'Remove from Recently Watched': 'إزالة من المشاهدة مؤخراً', 'Remove from My List': 'إزالة من قائمتي', 'Removed from Recently Watched': 'أُزيل من المشاهدة مؤخراً',
      'Edit': 'تعديل', 'Press OK on a title to remove it': 'اضغط OK على عنوان لإزالته', 'Tip: hold OK on a title to remove it': 'نصيحة: اضغط مطوّلاً على OK لإزالة عنوان',
      'Hold OK to remove': 'اضغط مطوّلاً على OK للإزالة',
      'Action & Adventure': 'أكشن ومغامرة', 'Action Comedies': 'أكشن كوميدي', 'Action Thrillers': 'أكشن وإثارة', 'Martial Arts Movies': 'أفلام فنون قتالية',
      'Spy Action & Adventure': 'أكشن تجسس', 'Comedies': 'أفلام كوميدية', 'Romantic Comedies': 'كوميديا رومانسية', 'Dark Comedies': 'كوميديا سوداء', 'Stand-up Comedy': 'ستاند أب كوميدي',
      'Dramas': 'دراما', 'Crime Dramas': 'دراما الجريمة', 'Dramas based on Real Life': 'دراما من قصص حقيقية', 'Romantic Dramas': 'دراما رومانسية', 'Sports Dramas': 'دراما رياضية',
      'Period Pieces': 'أعمال تاريخية', 'Thrillers & Crime': 'إثارة وجريمة', 'Psychological Thrillers': 'إثارة نفسية', 'Gangster Movies': 'أفلام عصابات', 'Sci-Fi Thrillers': 'إثارة خيال علمي',
      'Supernatural Horror Movies': 'رعب خارق للطبيعة', 'Zombie Horror Movies': 'رعب الزومبي', 'Slasher and Serial Killer Movies': 'رعب القتلة', 'Monster Movies': 'أفلام الوحوش',
      'Sci-Fi & Fantasy': 'خيال علمي وفانتازيا', 'Alien Sci-Fi': 'خيال علمي فضائي', 'Fantasy Movies': 'أفلام فانتازيا', 'Sci-Fi Adventure': 'مغامرات خيال علمي',
      'Anime & Animation': 'أنمي ورسوم متحركة', 'Anime Features': 'أفلام أنمي', 'Animal Tales': 'حكايات الحيوانات', 'Crime Documentaries': 'وثائقيات الجريمة',
      'Music & Concert Documentaries': 'وثائقيات موسيقية', 'Historical Documentaries': 'وثائقيات تاريخية', 'Kids & Family': 'أطفال وعائلة', 'Musicals': 'أفلام استعراضية',
      'Westerns': 'أفلام الغرب', 'Sports Movies': 'أفلام رياضية', 'Military & War': 'أفلام حربية', 'TV Dramas': 'مسلسلات دراما', 'Crime TV Shows': 'مسلسلات جريمة',
      'TV Comedies': 'مسلسلات كوميدية', 'Action & Adventure Shows': 'مسلسلات أكشن ومغامرة', 'Sci-Fi & Fantasy Shows': 'مسلسلات خيال علمي وفانتازيا', 'Mystery Shows': 'مسلسلات غموض',
      'Teen TV Shows': 'مسلسلات المراهقين', 'Anime Series': 'مسلسلات أنمي', 'Adult Animation': 'رسوم متحركة للكبار', 'True Crime': 'جرائم حقيقية',
      'Children & Family Movies': 'أفلام الأطفال والعائلة', 'Family Features': 'أفلام عائلية', 'Movies for ages 2 to 4': 'أفلام لأعمار ٢ إلى ٤', 'Movies for ages 5 to 7': 'أفلام لأعمار ٥ إلى ٧',
      'Movies for ages 8 to 10': 'أفلام لأعمار ٨ إلى ١٠', 'Movies for ages 11 to 12': 'أفلام لأعمار ١١ إلى ١٢', 'Family Adventures': 'مغامرات عائلية', 'Family Animation': 'رسوم متحركة عائلية',
      'Family Comedies': 'كوميديا عائلية', 'Family Sci-Fi & Fantasy': 'خيال علمي وفانتازيا للعائلة', 'Kids Music': 'موسيقى الأطفال', 'Movies based on children\'s books': 'أفلام من كتب الأطفال',
      'Education for Kids': 'تعليم الأطفال', 'Disney': 'ديزني', 'Disney & Pixar Animation': 'رسوم ديزني وبيكسار', 'Disney Musicals': 'استعراضات ديزني', 'Kids\' TV': 'تلفزيون الأطفال',
      'TV Cartoons': 'كرتون تلفزيوني', 'Family TV': 'برامج عائلية',
      'New on {PROV}': 'جديد على {PROV_AR}', 'New on {APP}': 'جديد على {APP_AR}', 'Action': 'أكشن', 'Comedy': 'كوميديا', 'Drama': 'دراما', 'Thrillers': 'إثارة', 'Sci-Fi': 'خيال علمي', 'Horror': 'رعب',
      'Romance': 'رومانسية', 'Adventure': 'مغامرة', 'Crime': 'جريمة', 'Arabic Movies': 'أفلام عربية', 'Animation': 'رسوم متحركة', 'Family': 'عائلي', 'Fantasy': 'فانتازيا',
      'Mystery': 'غموض', 'Turkish Movies': 'أفلام تركية', 'Bollywood': 'بوليوود', 'Korean Movies': 'أفلام كورية', 'Documentaries': 'وثائقيات', 'History': 'تاريخ', 'War': 'حرب',
      'Drama Series': 'مسلسلات دراما', 'Comedy Series': 'مسلسلات كوميدية', 'Crime Series': 'مسلسلات جريمة', 'Action & Adventure Series': 'مسلسلات أكشن ومغامرة',
      'Sci-Fi & Fantasy Series': 'مسلسلات خيال علمي وفانتازيا', 'Anime': 'أنمي', 'Arabic Series': 'مسلسلات عربية', 'Turkish Series': 'مسلسلات تركية', 'Mystery Series': 'مسلسلات غموض',
      'K-Dramas': 'دراما كورية', 'Animated Series': 'مسلسلات رسوم متحركة', 'Docuseries': 'سلاسل وثائقية', 'Reality TV': 'تلفزيون الواقع', 'War & Politics': 'حرب وسياسة',
      'New for Kids': 'جديد للأطفال', 'Animated Movies': 'أفلام رسوم متحركة', 'Family Movies': 'أفلام عائلية', 'Adventures': 'مغامرات', 'Funny Movies': 'أفلام مضحكة',
      'Magic & Fantasy': 'سحر وخيال', 'Songs & Musicals': 'أغانٍ واستعراضات', 'Kids Shows': 'برامج أطفال', 'Cartoons': 'كرتون', 'Anime for Kids': 'أنمي للأطفال',
      'Family Shows': 'برامج عائلية', 'Funny Shows': 'برامج مضحكة', 'Devices watching at once': 'الأجهزة التي تشاهد في نفس الوقت', 'Playback': 'التشغيل',
      'Voices available': 'الأصوات المتوفرة', 'From AniList. Arabic dubs aren\'t tracked there.': 'من AniList. الدبلجة العربية غير مسجّلة هناك.',
      'Sub / Dub': 'مترجم / مدبلج', 'Looking for other versions…': 'جارٍ البحث عن إصدارات أخرى…', 'Only one version on your provider': 'يوجد إصدار واحد فقط لدى مزوّدك',
      'Switching to the dubbed version…': 'جارٍ التبديل إلى الإصدار المدبلج…', 'Switching to the subtitled version…': 'جارٍ التبديل إلى الإصدار المترجم…',
      'All Channels': 'كل القنوات', 'All TV Shows': 'كل المسلسلات', 'All Movies': 'كل الأفلام', 'Loading more leagues…': 'جارٍ تحميل المزيد من الدوريات…',
      'Highlights': 'الملخص', 'Looking for official highlights…': 'جارٍ البحث عن الملخص الرسمي…', 'No highlights available for this match yet.': 'لا يوجد ملخص متاح لهذه المباراة بعد.',
      'Match highlights': 'ملخصات المباريات', 'YouTube key': 'مفتاح YouTube', 'Turn On Highlights': 'تشغيل الملخصات', 'Turn Off Highlights': 'إيقاف الملخصات', 'Highlights are on': 'الملخصات مفعّلة',
      'Highlights are off': 'الملخصات متوقفة', 'Paste your YouTube key first': 'الصق مفتاح YouTube أولاً', 'Choose from my phone': 'اختر من هاتفي', 'Remove Background': 'إزالة الخلفية',
      'Your phone is connected: you can type your details on it.': 'هاتفك متصل: يمكنك كتابة بياناتك عليه.', 'Use your phone as a remote': 'استخدم هاتفك كجهاز تحكم',
      'Phone not connected yet?': 'الهاتف غير متصل بعد؟', 'Removed from Recently Watched': 'أُزيل من المشاهدة مؤخراً',
      'Highlights need a free YouTube key: Settings → Sports & Notifications.': 'الملخصات تحتاج مفتاح YouTube مجاني: الإعدادات ← الرياضة والتنبيهات.',
      'Original': 'الأصلي', 'Arabic dub': 'مدبلج عربي', 'Dub': 'مدبلج', 'Original language': 'اللغة الأصلية', 'Arabic (dubbed)': 'العربية (مدبلج)', 'Dubbed': 'مدبلج',
      'Switching to the original version…': 'جارٍ التبديل إلى النسخة الأصلية…', 'Video Resolution': 'دقة الفيديو',
      'Personalize Your Experience': 'خصّص تجربتك', 'Preferred audio': 'الصوت المفضّل', 'Your own dubbed audio (USB)': 'الدبلجة الخاصة بك (USB)',
      'When the dub has no audio for a scene': 'عندما لا يوجد صوت مدبلج لمشهد', 'Your own movies and shows (USB)': 'أفلامك ومسلسلاتك (USB)', 'Run Setup Again': 'أعد الإعداد',
      'Anime': 'الأنمي', 'TV shows': 'المسلسلات', 'Movies': 'الأفلام', 'SmartSync': 'SmartSync', 'Precise sync on your phone': 'مزامنة دقيقة على هاتفك',
      'Developer Options': 'خيارات المطوّر', 'Sports (API-Sports key)': 'الرياضة (مفتاح API-Sports)', 'Anime Sub & Dub': 'الأنمي مترجم ومدبلج', 'Artwork (TMDB key)': 'الصور (مفتاح TMDB)',
      'Your dubs on a USB stick': 'دبلجتك على ذاكرة USB', 'Your AniList key (optional)': 'مفتاح AniList الخاص بك (اختياري)', 'Save AniList Key': 'حفظ مفتاح AniList', 'Remove AniList Key': 'إزالة مفتاح AniList',
      'Turn Off Developer Options': 'إيقاف خيارات المطوّر', 'Not needed: AniList works without one': 'غير ضروري: AniList يعمل بدونه',
      'Ratings from IMDb (through OMDb)': 'التقييمات من IMDb (عبر OMDb)', 'Ratings from TMDB viewers': 'تقييمات مشاهدي TMDB', 'IMDb ratings': 'تقييمات IMDb',
      'OMDb key': 'مفتاح OMDb', 'Turn On IMDb Ratings': 'تشغيل تقييمات IMDb', 'Turn Off IMDb Ratings': 'إيقاف تقييمات IMDb', 'IMDb ratings are on': 'تقييمات IMDb مفعّلة',
      'IMDb ratings are off': 'تقييمات IMDb متوقفة', 'Paste your OMDb key first': 'الصق مفتاح OMDb أولاً', 'Checking the key…': 'جارٍ التحقق من المفتاح…',
      'Ratings from TMDB viewers · add a free OMDb key in Developer Options for IMDb ratings': 'تقييمات مشاهدي TMDB · أضف مفتاح OMDb مجانياً في خيارات المطوّر لتقييمات IMDb',
      'Ratings': 'التقييمات', 'Loading ratings…': 'جارٍ تحميل التقييمات…', 'No episode ratings yet.': 'لا توجد تقييمات للحلقات بعد.', 'Best:': 'الأفضل:', 'Lowest:': 'الأقل:',
      'Under 5': 'أقل من 5', 'Coming up': 'قريباً', 'Episodes announced so far': 'الحلقات المعلنة حتى الآن', 'Remind me': 'ذكّرني', 'Reminder set': 'تم ضبط التذكير',
      'Description unavailable': 'الوصف غير متوفر', 'Date not announced yet': 'لم يُعلن الموعد بعد', 'Out now · not on {PROV} yet': 'متاحة الآن · ليست على {PROV_AR} بعد', 'Out now · not on {APP} yet': 'متاحة الآن · ليست على {APP_AR} بعد',
      'New episode out now': 'حلقة جديدة متاحة الآن', 'Open Show': 'افتح المسلسل', 'Picture': 'الصورة', 'Original (whole picture)': 'الأصلي (الصورة كاملة)',
      'Fill the screen': 'ملء الشاشة', 'Zoom: wide shows (2:1)': 'تكبير: مسلسلات عريضة (2:1)', 'Zoom: cinema films (2.39:1)': 'تكبير: أفلام سينمائية (2.39:1)',
      'There\'s no air date for this episode yet.': 'لا يوجد موعد عرض لهذه الحلقة بعد.', 'It\'s out. Your provider usually adds new episodes within a day.': 'الحلقة متاحة. عادةً يضيف مزوّدك الحلقات الجديدة خلال يوم.',
      'Start a movie or episode first.': 'شغّل فيلماً أو حلقة أولاً.', 'Start an episode first.': 'شغّل حلقة أولاً.', 'This is the last episode available.': 'هذه آخر حلقة متوفرة.',
      'Start a movie or episode first, then adjust the picture.': 'شغّل فيلماً أو حلقة أولاً، ثم اضبط الصورة.', 'Picture: Original': 'الصورة: الأصلي',
      'New Episodes This Week': 'حلقات جديدة هذا الأسبوع', 'Loading the schedule…': 'جارٍ تحميل جدول العرض…',
      'None of your provider\'s shows have new episodes this week.': 'لا توجد حلقات جديدة هذا الأسبوع لمسلسلات مزوّدك.',
      'Dub (your audio file)': 'مدبلج (ملفك الصوتي)', 'Your dub file': 'ملف الدبلجة الخاص بك', 'Voices earlier ½ s': 'الأصوات أبكر ½ ث', 'Voices later ½ s': 'الأصوات أبطأ ½ ث',
      'Voices earlier 5 s': 'الأصوات أبكر 5 ث', 'Voices later 5 s': 'الأصوات أبطأ 5 ث', 'Playing your dubbed soundtrack': 'يتم تشغيل الدبلجة الخاصة بك',
      'Couldn\'t play your dub file. MP3 or M4A files work best.': 'تعذّر تشغيل ملف الدبلجة. ملفات MP3 أو M4A هي الأفضل.',
      'Your dubbed soundtracks': 'ملفات الدبلجة الخاصة بك', 'USB stick': 'ذاكرة USB', 'Look Again': 'البحث مرة أخرى', 'Not checked yet': 'لم يتم الفحص بعد',
      'No Vulture Dubs folder found': 'لم يُعثر على مجلد Vulture Dubs', 'No Vulture Dubs folder found on a USB stick': 'لم يُعثر على مجلد Vulture Dubs في ذاكرة USB',
      'Looking for the Vulture Dubs folder…': 'جارٍ البحث عن مجلد Vulture Dubs…', 'On the LG TV for now': 'متوفر على تلفاز LG حالياً',
      'Couldn\'t check. Close {APP} and open it again.': 'تعذّر الفحص. أغلق {APP_AR} وافتحه مرة أخرى.'
    };
    Object.keys(more).forEach(function (k) { if (!AR[k]) AR[k] = more[k]; });
    AR_BLOCK[norm('Put a folder called Vulture Dubs on a USB stick, with one folder per show named like the show (for example Death Note), and the audio files inside named by episode (Episode 01.mp3, or S02E05.m4a; Season 2 folders work too). MP3 or M4A files work best. Plug it into the TV, then choose Dub (your audio file) in the player\'s Audio & Subtitles panel (press Down). Use Dub timing there if the voices don\'t line up.')] =
      'ضع مجلداً باسم Vulture Dubs في ذاكرة USB، وبداخله مجلد لكل مسلسل باسم المسلسل (مثل Death Note)، والملفات الصوتية بداخله مسمّاة حسب الحلقة (Episode 01.mp3 أو S02E05.m4a، ومجلدات Season 2 تعمل أيضاً). ملفات MP3 أو M4A هي الأفضل. وصّلها بالتلفاز، ثم اختر "مدبلج (ملفك الصوتي)" في لوحة الصوت والترجمة في المشغّل (اضغط للأسفل). استخدم "توقيت الدبلجة" هناك إذا لم تتطابق الأصوات.';
    AR_RX.push([/^Dub timing \(([+-]?[\d.]+) s\)$/, 'توقيت الدبلجة ($1 ث)']);
    AR_RX.push([/^Season (\d+) · Soon$/, 'الموسم $1 · قريباً']);
    AR_RX.push([/^Custom (\d+)% \(from phone\)$/, 'مخصص $1% (من الهاتف)']);
    AR_RX.push([/^(.+) · Ratings$/, '$1 · التقييمات']);
    AR_RX.push([/^Episode (\d+)$/, 'الحلقة $1']);
    AR_RX.push([/^Found (\d+) shows?$/, 'تم العثور على $1 مسلسل']);
    AR_RX.push([/^(\d+) shows? · (\d+) episodes$/, '$1 مسلسل · $2 حلقة']);
    AR_RX.push([/^(.+)'s Settings$/, 'إعدادات $1']);
    AR_RX.push([/^Because you watched (.+)$/, 'لأنك شاهدت $1']);
    AR_RX.push([/^Similar to (.+)$/, 'مشابه لـ $1']);
  })();
  // The translations name the app and the provider with {APP} / {PROV} (English) and {APP_AR} / {PROV_AR} (Arabic);
  // here they become the names from brand.js, so a rebrand needs no translation edits.
  (function () {
    var fill = function (s) { return String(s).split('{APP_AR}').join(APP_AR).split('{PROV_AR}').join(PROV_AR).split('{APP}').join(APP).split('{PROV}').join(PROV).split('{SHORT}').join(SHORT); };
    [AR, AR_BLOCK].forEach(function (T) {
      Object.keys(T).forEach(function (k) { if (/\{(APP|PROV|SHORT)/.test(k + T[k])) { var v = fill(T[k]); delete T[k]; T[fill(k)] = v; } });
    });
  })();
  // Trailers (added without touching the table above).
  [['Find Trailer', 'ابحث عن الإعلان'], ['Watch Trailer', 'شاهد الإعلان'], ['Trailers', 'الإعلانات'], ['Trailer', 'الإعلان'], ['Find Another Trailer', 'إعلان آخر'],
    ['Refresh Trailer', 'تحديث الإعلان'], ['Find Episode Trailer', 'ابحث عن إعلان الحلقة'], ['Watch Episode Trailer', 'شاهد إعلان الحلقة'], ['Whole show', 'المسلسل كاملاً'],
    ['Next episode', 'الحلقة القادمة'], ['Open on YouTube', 'افتح في YouTube'], ['Try Another Trailer', 'جرّب إعلاناً آخر'], ['Trust This Channel', 'وثّق هذه القناة'],
    ['Official channel', 'قناة رسمية'], ['Trusted promo channel (not the studio)', 'قناة إعلانات موثوقة (ليست الاستوديو)'], ['A channel you trust', 'قناة وثّقتها'],
    ['Official · from TMDB\'s list', 'رسمي · من قائمة TMDB'], ['From TMDB\'s list', 'من قائمة TMDB'], ['Unverified channel', 'قناة غير موثّقة'], ['Test Connection', 'اختبار الاتصال'],
    ['Teaser', 'إعلان تشويقي'], ['Episode promo', 'إعلان الحلقة'], ['Series trailer', 'إعلان المسلسل'], ['Episode trailer', 'إعلان الحلقة'], ['Announcement', 'إعلان رسمي']
  ].forEach(function (p) { if (!AR[p[0]]) AR[p[0]] = p[1]; });
  // Themes, round 2.
  [[SHORT + ' Green', APP_AR + ' الأخضر'], ['The original green ' + SHORT + ' look', 'المظهر الأخضر الأصلي لـ' + APP_AR], ['Synthwave', 'سينث ويف'], ['A banded sun over a glowing neon grid', 'شمس مخططة فوق شبكة نيون متوهجة'], ['Neon Rain', 'مطر النيون'],
    ['Rainy megacity nights, electric yellow and magenta', 'ليالي مدينة ممطرة، أصفر كهربائي وأرجواني'], ['Sky Realm', 'مملكة السماء'],
    ['Floating islands above the clouds, sky blue and gold', 'جزر عائمة فوق الغيوم، أزرق سماوي وذهبي'], ['Cozy Valley', 'الوادي الدافئ'],
    ['A farm at golden hour, harvest gold on green', 'مزرعة وقت الغروب، ذهبي الحصاد على الأخضر'], ['Samurai Dusk', 'غسق الساموراي'],
    ['Crimson leaves and gold on ink black', 'أوراق قرمزية وذهب على الأسود'], ['Frost Realm', 'مملكة الصقيع'], ['Glacier blue and silver with rune gold', 'أزرق جليدي وفضي مع لمسة ذهبية'],
    ['Dust Trail', 'درب الغبار'], ['Sun-baked frontier orange on saddle brown', 'برتقالي صحراوي على البني'], ['Glowwood', 'الغابة المضيئة'],
    ['Glowing spirit light in a midnight forest', 'نور متوهج في غابة منتصف الليل'], ['Deep Space', 'الفضاء العميق'], ['Stars, a violet nebula and a distant planet', 'نجوم وسديم بنفسجي وكوكب بعيد'],
    ['Moonlit Hollow', 'الوادي المقمر'], ['Pale moonlight on cold blue-grey shadows', 'ضوء قمر شاحب على ظلال زرقاء رمادية'],
    ['Hot pink sunset over the bay, palms and city lights', 'غروب وردي فوق الخليج، نخيل وأضواء المدينة'],
    ['Sunny Farm', 'المزرعة المشمسة'], ['Blue sky, a big sun and green hills', 'سماء زرقاء وشمس كبيرة وتلال خضراء'], ['Bubble Bath', 'حمام الفقاعات'],
    ['Bubbly aqua with sunny yellow', 'فيروزي بالفقاعات مع الأصفر المشمس'], ['Dino Park', 'حديقة الديناصورات'], ['Lime green and orange, roar!', 'أخضر ليموني وبرتقالي، رااار!'],
    ['Berry Smoothie', 'عصير التوت'], ['Berry pink and purple, yum', 'وردي التوت والبنفسجي، لذيذ'], ['Toy Blocks', 'مكعبات الألعاب'],
    ['Red, yellow, green and blue blocks', 'مكعبات حمراء وصفراء وخضراء وزرقاء'], ['Unicorn Dream', 'حلم اليونيكورن'], ['Pastel rainbow and sparkles', 'قوس قزح هادئ ولمعان']
  ].forEach(function (p) { if (!AR[p[0]]) AR[p[0]] = p[1]; });
  // Let a named host (e.g. Android) localise its own device name in the Arabic interface.
  if (HOST.name && HOST.nameAr && !AR[HOST.name]) AR[HOST.name] = HOST.nameAr;
  function trText(s) {
    var t = s.trim(); if (!t || t.length > 400) return null;
    if (AR[t]) return s.replace(t, gFem(AR[t]));
    if (AR_BLOCK[norm(t)]) return gFem(AR_BLOCK[norm(t)]);
    for (var i = 0; i < AR_RX.length; i++) if (AR_RX[i][0].test(t)) return s.replace(t, gFem(t.replace(AR_RX[i][0], AR_RX[i][1])));
    return null;
  }
  function trEl(el) {
    ['placeholder', 'title', 'aria-label', 'data-label'].forEach(function (a) { var v = el.getAttribute && el.getAttribute(a); if (v) { var r = trText(v); if (r) el.setAttribute(a, r); } });
    // A note made of several pieces (plain + bold): translate the whole thing at once.
    if (el.children && el.children.length && el.children.length < 12 && !el.querySelector('.f,img,svg,input')) {
      var whole = AR_BLOCK[norm(el.textContent)];
      if (whole) el.textContent = gFem(whole);
    }
  }
  function trTree(root) {
    if (root.nodeType === 3) { var r0 = trText(root.nodeValue); if (r0 !== null && r0 !== root.nodeValue) root.nodeValue = r0; return; }
    if (root.nodeType !== 1 || root.tagName === 'SCRIPT' || root.tagName === 'STYLE') return;
    trEl(root);
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, null, false), n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 1) { trEl(n); continue; }
      var r = trText(n.nodeValue); if (r !== null && r !== n.nodeValue) n.nodeValue = r;
    }
  }
  function startArabic() {
    if (CFG.lang !== 'ar') return;
    trTree(document.body);
    new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        if (m.type === 'characterData') trTree(m.target);
        else { for (var i = 0; i < m.addedNodes.length; i++) trTree(m.addedNodes[i]); if (m.type === 'attributes') trEl(m.target); }
      });
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title'] });
  }

  /* ---------- scale UI to the screen ---------- */
  function scale() {
    // PC vertical (portrait) mode: when the window is taller than wide, reflow to a phone-shaped layout
    // and base the text on a smaller divisor so it stays readable in a narrow window. TVs never go vertical.
    var vert = IS_PC && window.innerHeight > window.innerWidth * 1.02;
    document.documentElement.classList.toggle('vert', vert);
    var base = vert ? Math.max(13, Math.min(22, window.innerWidth / 55)) : Math.max(12, Math.min(24, window.innerWidth / 100));
    document.documentElement.style.fontSize = base * (document.body && document.body.classList.contains('easy') ? 1.18 : 1) + 'px';
  }
  window.addEventListener('resize', scale); scale();
  // "Tall (portrait)" layout preference (device-wide, PC only): best-effort resize the app window.
  // The .vert layout always follows the real window shape, so if the window can't be resized the user
  // can still just drag it tall. Runs once on boot when the saved preference is "tall".
  function pcResize(tall) {
    if (!IS_PC) return;
    try {
      if (tall) window.resizeTo(Math.max(420, Math.round(screen.availHeight * 0.58)), Math.max(640, screen.availHeight - 40));
      else window.resizeTo(1600, 900);
    } catch (e) {}
    setTimeout(scale, 60);
  }
  if (IS_PC && !CFG.pcLayout) CFG.pcLayout = 'wide';
  if (IS_PC && CFG.pcLayout === 'tall') setTimeout(function () { pcResize(true); }, 300);

  /* ---------- demo data (free test streams) ---------- */
  var Demo = (function () {
    var HLS = ['https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8'];
    var live = [];
    for (var i = 0; i < 14; i++) live.push({ num: i + 1, name: (i % 2 ? 'Demo Test Pattern ' : 'Demo Movie Channel ') + (i + 1), stream_id: 9000 + i, stream_icon: '', category_id: String(i % 2 + 1), _url: HLS[i % 2] });
    // Demo sports channels, named the way IPTV providers usually name them.
    ['Thmanyah Sports 1 4K', 'Thmanyah Sports 1 HD', 'Thmanyah Sports 2 FHD', 'beIN SPORTS 1 4K', 'beIN SPORTS 2 HD', 'SSC 1 HD'].forEach(function (n, j) {
      live.push({ num: 101 + j, name: n, stream_id: 9100 + j, stream_icon: '', category_id: '3', _url: HLS[j % 2] });
    });
    var nowS = Math.floor(Date.now() / 1000), T = 'https://media.api-sports.io/football/teams/', L = 'https://media.api-sports.io/football/leagues/';
    var fx = [
      [307, 'Pro League', 'Saudi-Arabia', 2932, 'Al-Hilal Saudi FC', 2939, 'Al-Nassr', 'NS', null, 1, null, null],
      [307, 'Pro League', 'Saudi-Arabia', 2938, 'Al-Ittihad FC', 2929, 'Al-Ahli Jeddah', '2H', 67, -1.2, 2, 1],
      [2, 'UEFA Champions League', 'World', 541, 'Real Madrid', 50, 'Manchester City', '1H', 34, -0.6, 1, 0],
      [39, 'Premier League', 'England', 40, 'Liverpool', 42, 'Arsenal', 'NS', null, 3, null, null],
      [140, 'La Liga', 'Spain', 529, 'Barcelona', 530, 'Atletico Madrid', 'FT', null, -5, 3, 2]
    ];
    var films = [['Big Buck Bunny (2008)', 'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4', 2008, 'A giant rabbit takes revenge on three bullying rodents.', 'Sacha Goedegebure', ''],
      ['Sintel (2010)', 'https://media.w3.org/2010/05/sintel/trailer.mp4', 2010, 'A young woman searches for the baby dragon she once rescued.', 'Colin Levy', 'Halina Reijn, Thom Hoffman'],
      ['EN - Elephants Dream (2006) [HD]', 'https://media.w3.org/2010/05/bunny/movie.mp4', 2006, 'Two men explore a strange, ever-changing machine world.', 'Bassam Kurdali', 'Tygo Gernandt, Cas Jansen']];
    var vod = films.map(function (f, i) {
      return { name: f[0], stream_id: 8000 + i, stream_icon: '', rating: (7 + i * 0.4).toFixed(1), category_id: '1', added: 1600000000 + i, container_extension: 'mp4', _url: f[1], _year: f[2], _plot: f[3], _dir: f[4], _cast: f[5] };
    });
    var shorts = [['Big Buck Bunny', 'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4'], ['Sintel Trailer', 'https://media.w3.org/2010/05/sintel/trailer.mp4'], ['Flower', 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'], ['Bunny', 'https://media.w3.org/2010/05/bunny/movie.mp4']];
    var series = [{ name: 'Demo Shorts', series_id: 7000, cover: '', category_id: '1', rating: '7.5' }];
    var now = Math.floor(Date.now() / 1000), slot = now - (now % 1800);
    return {
      events: function (x) {
        if (!x || x.gh == null) return [];
        var ev = [], n = 0, names = ['Salem Al-Dawsari', 'Malcom', 'Ruben Neves', 'Aleksandar Mitrovic', 'Firas Al-Buraikan', 'Sergej Milinkovic-Savic'];
        for (var g = 0; g < x.gh; g++) ev.push({ m: (12 + g * 23) + '\x27', k: 'goal', side: 'h', p: names[n++ % 6], p2: g ? '' : names[(n + 2) % 6], d: g === 2 ? 'pen' : '' });
        for (var a = 0; a < x.ga; a++) ev.push({ m: (30 + a * 19) + '\x27', k: 'goal', side: 'a', p: names[n++ % 6], p2: names[(n + 1) % 6], d: '' });
        ev.push({ m: '38\x27', k: 'yc', side: 'a', p: 'Kalidou Koulibaly', p2: '', d: '' }, { m: '61\x27', k: 'sub', side: 'h', p: 'Mohamed Kanno', p2: 'Malcom', d: '' }, { m: '77\x27', k: 'rc', side: 'h', p: 'Ali Al-Bulaihi', p2: '', d: '' });
        return ev.sort(function (p, q) { return parseInt(p.m, 10) - parseInt(q.m, 10); });
      },
      fixtures: function (off) {
        if (off !== 0) return [];
        return fx.map(function (f, k) {
          return { id: 70000 + k, ts: nowS + Math.round(f[9] * 3600) + (f[7] === 'NS' && f[9] < 2 ? -3000 : 0), st: f[7], el: f[8], lg: f[0], lgn: f[1], lgc: f[2], lgl: L + f[0] + '.png',
            h: f[4], hl: T + f[3] + '.png', a: f[6], al: T + f[5] + '.png', gh: f[10], ga: f[11] };
        });
      },
      api: function (action, x) {
        switch (action) {
          case '': return { user_info: { auth: 1, status: 'Active', username: 'demo', exp_date: String(now + 23 * 86400), max_connections: '1', active_cons: '0', allowed_output_formats: ['m3u8', 'ts'] }, server_info: {} };
          case 'get_live_categories': return [{ category_id: '1', category_name: 'Demo · Movie Channels' }, { category_id: '2', category_name: 'Demo · Test Patterns' }, { category_id: '3', category_name: 'Demo · Sports (Thmanyah, beIN, SSC)' }];
          case 'get_live_streams': return x.category_id ? live.filter(function (c) { return c.category_id === x.category_id; }) : live;
          case 'get_vod_categories': return [{ category_id: '1', category_name: 'Open Movies' }];
          case 'get_vod_streams': return vod;
          case 'get_vod_info':
            var m = vod.filter(function (v) { return String(v.stream_id) === String(x.vod_id); })[0] || {};
            return { info: { plot: m._plot, releasedate: String(m._year), genre: 'Animation, Short', duration: '', rating: m.rating, director: m._dir, cast: m._cast }, movie_data: { container_extension: 'mp4' } };
          case 'get_series_categories': return [{ category_id: '1', category_name: 'Short Series' }];
          case 'get_series': return series;
          case 'get_series_info':
            return { info: { plot: 'Short demo clips, one per episode, to try out the player.', genre: 'Demo' }, episodes: { 1: shorts.map(function (s, i) {
              return { id: 7100 + i, episode_num: i + 1, title: s[0], container_extension: 'mp4', _url: s[1], info: { movie_image: '', plot: 'Demo episode ' + (i + 1) + '.' } };
            }) } };
          case 'get_short_epg':
            return { epg_listings: [0, 1, 2].map(function (n) {
              return { title: btoa(['Morning Show', 'Open Movie Hour', 'Late News'][(n + (x.stream_id % 3)) % 3]), start_timestamp: slot + n * 1800, stop_timestamp: slot + (n + 1) * 1800 };
            }) };
        }
        return [];
      }
    };
  })();

  // The window/tab icon follows the theme (drawn once at start, which is why a theme change asks for a restart).
  function themeIcon() {
    var t = CFG.theme;
    var f = getComputedStyle(document.documentElement).getPropertyValue('--logo-filter').trim();
    if (!f || f === 'none') return;
    var im = new Image();
    im.onload = function () {
      try {
        var c = document.createElement('canvas'); c.width = c.height = 80;
        var g = c.getContext('2d'); g.filter = f; g.drawImage(im, 0, 0, 80, 80);
        var link = $('link[rel="icon"]'); if (link) link.href = c.toDataURL('image/png');
      } catch (e) {}
    };
    im.src = 'icon.png';
  }

  // Older installed shells packaged a green brand mark (brand-blue.png) on the "Who's watching?" bar. The
  // current build ships the violet logo-mark.png, so point that image at it from here too — this reaches
  // apps updated over the air, where the packaged index.html (the shell) is not replaced by an update.
  function fixBrandAssets() {
    try { var im = document.querySelector('#profiles .pf-top img'); if (im && /brand-blue\.png/.test(im.getAttribute('src') || '')) im.src = 'logo-mark.png'; } catch (e) {}
  }

  /* ---------- Page zoom (Windows): a small Vizta zoom control in place of the browser's own grey one.
     Ctrl + wheel, Ctrl +/- and Ctrl+0 change it; the level is remembered per device. We cancel the browser's
     own zoom (preventDefault on a non-passive wheel listener and on the Ctrl +/-/0 keydown) and apply our own
     CSS zoom instead, so only our themed control ever shows and the page never zooms twice. ---------- */
  function pcZoomInit() {
    if (!IS_PC) return;
    var bar, valEl, hideT, f = Math.max(0.5, Math.min(2, +CFG.pcZoom || 1));
    function render() { document.body.style.zoom = f === 1 ? '' : String(f); if (valEl) valEl.textContent = Math.round(f * 100) + '%'; }
    function build() {
      bar = document.createElement('div'); bar.id = 'zoombar';
      bar.innerHTML = '<button type="button" data-z="out" aria-label="' + esc(arOr('Zoom out', 'تصغير')) + '">\u2212</button>' +
        '<span id="zoomVal">100%</span>' +
        '<button type="button" data-z="in" aria-label="' + esc(arOr('Zoom in', 'تكبير')) + '">+</button>' +
        '<button type="button" data-z="reset" class="z-reset">' + esc(arOr('Reset', 'إعادة')) + '</button>';
      document.documentElement.appendChild(bar);   // outside <body> so the control itself stays unscaled
      valEl = bar.querySelector('#zoomVal');
      bar.addEventListener('click', function (e) { var b = e.target.closest ? e.target.closest('button') : null; if (!b) return; var z = b.getAttribute('data-z'); set(z === 'in' ? f + 0.1 : z === 'out' ? f - 0.1 : 1); });
      bar.addEventListener('mouseenter', function () { clearTimeout(hideT); });
      bar.addEventListener('mouseleave', function () { clearTimeout(hideT); hideT = setTimeout(function () { bar.classList.remove('show'); }, 1200); });
    }
    function show() { if (!bar) build(); render(); bar.classList.add('show'); clearTimeout(hideT); hideT = setTimeout(function () { bar.classList.remove('show'); }, 2200); }
    function set(nf) { f = Math.max(0.5, Math.min(2, Math.round(nf * 10) / 10)); setCfg('pcZoom', f); show(); }
    window.addEventListener('wheel', function (e) { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); set(f + (e.deltaY < 0 ? 0.1 : -0.1)); }, { passive: false });
    window.addEventListener('keydown', function (e) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key === '+' || e.key === '=' || e.keyCode === 187) { e.preventDefault(); set(f + 0.1); }
      else if (e.key === '-' || e.key === '_' || e.keyCode === 189) { e.preventDefault(); set(f - 0.1); }
      else if (e.key === '0' || e.keyCode === 48) { e.preventDefault(); set(1); }
    }, true);
    if (f !== 1) render();
  }

  /* ---------- start ---------- */
  applyPerf();
  // A look that no longer exists (custom colours, removed in 2.4) falls back to the default before anything shows.
  if (!themeRow(document.documentElement.getAttribute('data-theme'))) {
    var movedTo = themeMoved(document.documentElement.getAttribute('data-theme'));
    applyLook({ theme: themeRow(movedTo) ? movedTo : isKidsTheme(CFG.theme) ? 'kocean' : 'netflix' });
  }
  themeIcon();
  fixBrandAssets();
  pcZoomInit();
  startArabic();
  linkStart();
  backupStart(function () {
    var saved = load('login', null);
    if (saved && saved.demo) signIn('', '', '', true);
    else if (saved && saved.src === 'm3u' && saved.url) signInM3U(saved.url, saved.epg).catch(function (e) { showLogin(e); });
    else if (saved && saved.server) signIn(saved.server, saved.user, saved.pass, false).catch(function (e) { showLogin(e); });
    else showLogin(null);
  });
  // Confirm a downloaded web core actually started (clears the updater's rollback counter). If app.js had
  // crashed on load this code would never run, so the loader would fall back to the installed version.
  setTimeout(function () {
    try { if (window.VT_UPD && ['#login', '#profiles', '#app'].some(function (id) { var e = $(id); return e && !e.hidden; })) VT_UPD.markGood(); } catch (e) {}
  }, 6000);
})();
