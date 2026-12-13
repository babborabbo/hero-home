/*
 * Hero Home — console-style home layer for Steam's gamepad UI (Decky plugin)
 *
 * Hand-written ES module: no build step. It relies on the globals Decky
 * exposes (SP_REACT for React, DFL for @decky/ui) and on Steam's own
 * SteamClient / appStore objects.
 *
 * What it does on the Home screen:
 *   - shrinks the recent-games carousel into a compact icon row
 *   - adds a panel under it for the focused game: logo, Play button,
 *     achievement progress and the most recently unlocked achievements
 *
 * It never uses Steam's hashed class names. It finds the carousel by
 * looking for game artwork, tags the elements it needs with its own
 * data-psh attributes, and styles those.
 */

const React = window.SP_REACT;
const DFL = window.DFL || {};
const h = React.createElement;

const VERSION = "0.15.0";
const PLUGIN_NAME = "Hero Home";
const REPO_RAW = "https://raw.githubusercontent.com/babborabbo/hero-home/main/";
const SETTINGS_KEY = "herohome-settings";
const DEFAULTS = {
  enabled: true,
  scale: 70, // carousel size, percent of stock
  panelScale: 100, // logo / achievements size, percent
  showLogo: true,
  logoPos: "flow", // flow = bottom left, above the achievements
  logoX: 0, // fine offset, percent of screen width
  logoY: 0, // fine offset, percent of screen height
  logoScale: 100, // percent
  showAchievements: true,
  launchBtn: "x", // x = X launches | a = A launches, X opens details | off
  stayHome: true, // return to Home if launching opens the game's page
  bigArt: "auto", // auto | on | off: work on top of Steam's Big Art Mode
  bigArtBottom: 45, // percent of screen height kept clear for Big Art's carousel
  bigArtX: 50, // focal point of Steam's Big Art, percent from left
  bigArtY: 50, // focal point, percent from top
  bigArtZoom: 100, // percent
  bigArtDX: 0, // shift, percent of screen width
  bigArtDY: 0, // shift, percent of screen height
  bigRowDX: 0, // Big Art carousel shift, percent of screen width
  bigRowDY: 0, // Big Art carousel shift, percent of screen height
  bigRowScale: 100, // Big Art carousel size, percent
  bigArtFade: 25, // bottom fade length, percent of the picture's height
  bigArtFadePos: 0, // how far above the picture's bottom edge the fade ends, percent
  showHint: true, // button hint in Steam's footer
  achPosition: "below", // below | bottom-right | right | bottom-center
  achLayout: "row", // row | column | icons
  achCount: 3, // recent unlocks shown
  achProgress: true, // show the "12 of 40" card
  achScale: 100, // percent
  showArt: true,
  artSize: 175, // percent of screen width; 100 = whole banner visible
  artX: 50, // focal point, percent from left
  artY: 25, // focal point, percent from top
  artOpacity: 85,
  artBlend: "normal",
  artBlur: 0, // px
  artDim: 20, // overall darkening, percent
  artShade: 55, // left-side shade behind the logo, percent
  artFadeTop: 0, // top fade-in, percent of the banner's height
  artFade: 45, // bottom fade-out, percent of the banner's height
  artFadeSides: 0, // left and right fade, percent of the banner's width
  artRound: 0, // rounded vignette: 0 = off, 100 = full oval
  artSoft: 60, // how gradual the rounded vignette's edge is
  artFx: "crossfade", // crossfade | dip | zoom | slide | none
  artDur: 450, // transition length, ms
  artDelay: 100, // wait this long on a game before switching, ms
  logoFade: true, // fade the logo in with the banner
  settingsVersion: 2,
  debug: false,
};

const ART_KEYS = [
  "showArt", "artSize", "artX", "artY", "artOpacity",
  "artBlend", "artBlur", "artDim", "artShade", "artFadeTop", "artFade",
  "artFadeSides", "artRound", "artSoft",
  "artFx", "artDur", "artDelay",
];
const LOGO_POSITIONS = [
  ["flow", "Bottom left (above achievements)"],
  ["left", "Left, centered"],
  ["top-left", "Top left"],
  ["center", "Center"],
  ["bottom-center", "Bottom center"],
  ["right", "Right, centered"],
  ["bottom-right", "Bottom right"],
];
const BIG_ART_MODES = [
  ["auto", "Auto-detect"],
  ["on", "On: use Steam's Big Art"],
  ["off", "Off: use the plugin's banner"],
];
const BIG_ART_KEYS = [
  "bigArtX", "bigArtY", "bigArtZoom", "bigArtDX", "bigArtDY", "bigArtFade", "bigArtFadePos",
  "bigRowDX", "bigRowDY", "bigRowScale",
];
const LAUNCH_MODES = [
  ["x", "X launches, A opens details"],
  ["a", "A launches, X opens details"],
  ["off", "Off (Steam default)"],
];
const ACH_POSITIONS = [
  ["below", "Under the logo"],
  ["bottom-right", "Bottom right"],
  ["right", "Right side, centered"],
  ["bottom-center", "Bottom center"],
];
const ACH_LAYOUTS = [
  ["row", "Cards in a row"],
  ["column", "Stacked list"],
  ["icons", "Icons only"],
];
const ART_FX = [
  ["crossfade", "Crossfade"],
  ["dip", "Fade through backdrop"],
  ["zoom", "Zoom in"],
  ["slide", "Slide"],
  ["none", "Instant"],
];
const BLEND_MODES = [
  ["normal", "Normal"],
  ["soft-light", "Soft light"],
  ["overlay", "Overlay"],
  ["screen", "Screen"],
  ["luminosity", "Luminosity"],
  ["multiply", "Multiply"],
  ["color-dodge", "Glow"],
];

const ASSET_RE = /\/(?:assets|customimages|apps)\/(\d+)[\/_p.]/;
const ACH_CACHE_MS = 5 * 60 * 1000;
const NON_STEAM_APP_TYPE = 1073741824;

let settings = loadSettings();
let timer = null;
let boundDoc = null;
let currentAppId = null;
let renderToken = 0;
const achCache = new Map();
const ART_CACHE_MS = 2 * 60 * 1000;
const logoCache = new Map(); // appId -> { at, url }
const heroCache = new Map(); // appId -> { at, url }
const detailsCache = new Map(); // appId -> { at, assets }
const logoPending = new Map(); // appId -> Promise
let heroToken = 0;
let artTimer = null;
let artGen = 0; // bumped whenever artwork is refreshed
let artBust = 0; // cache-buster for Steam's local artwork URLs
let wasAway = false;
let lastLaunchAt = 0;
let lastTickAt = 0;
let boundWin = null;
let resizeTimer = null;
let needsReset = false;
let bigArtProbe = { at: 0, value: null };
let bigArtScanAt = 0;
let observer = null;
let unlisten = null;
let mutTimer = null;
const status = { carousel: "not looked for yet", mode: "", game: "", info: "", dim: "" };
let holdTimer = null;
let kickTimer = null;
let hintTriedAt = 0;

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

function loadSettings() {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    const saved = raw ? JSON.parse(raw) : {};
    /* Before 0.5, banner size 100 meant "fill the screen". It now means
       "whole banner visible", so carry old values over to the same look. */
    if (saved.settingsVersion == null && typeof saved.artSize === "number") {
      saved.artSize = Math.min(300, Math.round((saved.artSize * 1.75) / 5) * 5);
    }
    /* Before 0.10 there was only an "X for Quick Play" switch. */
    if (saved.launchBtn == null) saved.launchBtn = saved.xToPlay === false ? "off" : "x";
    delete saved.xToPlay;
    saved.settingsVersion = DEFAULTS.settingsVersion;
    return Object.assign({}, DEFAULTS, saved);
  } catch (e) {
    return Object.assign({}, DEFAULTS);
  }
}

function saveSettings(patch, redraw) {
  settings = Object.assign({}, settings, patch);
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (e) {
    /* storage unavailable: settings last until restart */
  }
  if (redraw) currentAppId = null; // rebuild the panel
  tick();
}

function log() {
  if (settings.debug) {
    console.log.apply(console, ["[HeroHome]"].concat([].slice.call(arguments)));
  }
}

/* ------------------------------------------------------------------ */
/* Finding Steam's window, route and carousel                          */
/* ------------------------------------------------------------------ */

function mainInstance() {
  try {
    return window.SteamUIStore.WindowStore.GamepadUIMainWindowInstance;
  } catch (e) {
    return null;
  }
}

function getWindow() {
  try {
    if (typeof DFL.findSP === "function") {
      const w = DFL.findSP();
      if (w && w.document) return w;
    }
  } catch (e) {
    /* fall through */
  }
  const inst = mainInstance();
  if (inst && inst.BrowserWindow && inst.BrowserWindow.document) {
    return inst.BrowserWindow;
  }
  return null;
}

/* true = on Home, false = elsewhere, null = could not tell */
/* Looks through Steam's settings for the Big Art Mode switch.
   Returns true / false, or null when it cannot be found. */
function probeBigArt() {
  if (Date.now() - bigArtProbe.at < 2000) return bigArtProbe.value;
  let value = null;
  const seen = [];
  const scan = function (obj, depth) {
    if (!obj || typeof obj !== "object" || value !== null) return;
    if (seen.length > 400 || seen.indexOf(obj) >= 0) return;
    seen.push(obj);
    let keys;
    try {
      keys = Object.keys(obj);
    } catch (e) {
      return;
    }
    if (keys.length > 500) return;
    keys.forEach(function (k) {
      if (value !== null) return;
      let v;
      try {
        v = obj[k];
      } catch (e) {
        return;
      }
      if (/big_?art/i.test(k) && (typeof v === "boolean" || v === 0 || v === 1)) value = !!v;
      else if (depth > 0 && v && typeof v === "object") scan(v, depth - 1);
    });
  };
  try {
    scan(window.settingsStore, 3);
  } catch (e) {
    /* leave as unknown */
  }
  if (value !== bigArtProbe.value) log("Big Art Mode detected as", value);
  bigArtProbe = { at: Date.now(), value: value };
  return value;
}

function bigArtActive() {
  if (settings.bigArt === "on") return true;
  if (settings.bigArt === "off") return false;
  return probeBigArt() === true;
}

function currentPath(win) {
  let path = null;
  try {
    const inst = mainInstance();
    path = inst && inst.m_history && inst.m_history.location.pathname;
  } catch (e) {
    /* ignore */
  }
  if (!path) {
    try {
      path = win.location.pathname + win.location.hash;
    } catch (e) {
      /* ignore */
    }
  }
  return path || null;
}

function onHome(win) {
  const path = currentPath(win);
  if (!path) return null;
  if (/\/library\/home/.test(path)) return true;
  if (/\/(library|steamweb|settings|store|media|downloads|friends|zoo|apprunning|app\/|search|controller|externalweb)/.test(path)) {
    return false;
  }
  return null;
}

function appIdFromImg(img) {
  const m = ASSET_RE.exec(img.currentSrc || img.src || "");
  return m ? Number(m[1]) : null;
}

/* Wide background art (Steam's own Home backdrop), as opposed to the
   carousel's capsule images. */
function isBackdropImg(img) {
  if (/hero/i.test(img.currentSrc || img.src || "")) return true;
  const win = img.ownerDocument.defaultView;
  if (!win || win.innerWidth < 200) return false;
  /* Capsules are upright or mildly wide; backdrops are very wide. */
  if (img.naturalWidth > 0 && img.naturalHeight > 0 && img.naturalWidth / img.naturalHeight < 2.2) {
    return false;
  }
  return img.getBoundingClientRect().width >= win.innerWidth * 0.5;
}

function appImgs(root) {
  return [].filter.call(root.querySelectorAll("img"), function (img) {
    return appIdFromImg(img) !== null && !img.closest("[data-psh='panel']");
  });
}

/* Carousel capsules only. */
function gameImgs(root) {
  return appImgs(root).filter(function (img) {
    return !isBackdropImg(img);
  });
}

/* Steam's own backdrop images for Home. Their src is whatever Steam is
   currently using, custom artwork included. */
function nativeBackdrops(doc, row) {
  return appImgs(doc.body).filter(function (img) {
    return !row.contains(img) && isBackdropImg(img);
  });
}

/* A game row is a strip, never most of the screen. This keeps the
   plugin from ever treating a whole page as the carousel. */
function rowOk(node, win) {
  return (
    !!node &&
    node.isConnected &&
    node.offsetWidth > 0 &&
    node.offsetHeight > 0 &&
    node.offsetHeight <= win.innerHeight * 0.85
  );
}

/* The carousel is the closest ancestor of the first game image that
   holds at least three game images. */
function findRow(doc) {
  const win = doc.defaultView;
  const tagged = doc.querySelector("[data-psh='row']");
  if (tagged && rowOk(tagged, win) && gameImgs(tagged).length >= 2) return tagged;
  if (tagged) {
    tagged.removeAttribute("data-psh");
    log("carousel tag dropped: element no longer looks like a game row");
  }

  const imgs = gameImgs(doc.body);
  if (!imgs.length) return null;
  let el = imgs[0].parentElement;
  while (el && el !== doc.body) {
    if (gameImgs(el).length >= 3) {
      if (!rowOk(el, win)) return null;
      el.setAttribute("data-psh", "row");
      log("carousel found", el);
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

/* Climb from the carousel to the block that wraps only the carousel,
   so the panel can sit directly beneath it. The result is tagged and
   reused: recomputing it every tick made the panel jump around once
   the panel itself changed the page's height. */
function findAnchor(row, win) {
  const doc = row.ownerDocument;
  const tagged = doc.querySelector("[data-psh-anchor]");
  if (tagged && tagged.isConnected && tagged.contains(row)) return tagged;
  if (tagged) tagged.removeAttribute("data-psh-anchor");

  /* A stale anchor means Home was rebuilt: drop our old nodes first so
     they do not skew the measurements below. */
  [].forEach.call(doc.querySelectorAll("[data-psh='panel'], [data-psh='hero']"), function (n) {
    n.remove();
  });

  const count = gameImgs(row).length;
  let el = row;
  while (
    el.parentElement &&
    el.parentElement !== doc.body &&
    gameImgs(el.parentElement).length === count &&
    el.parentElement.clientHeight < win.innerHeight * 0.9
  ) {
    el = el.parentElement;
  }
  el.setAttribute("data-psh-anchor", "");
  log("anchor chosen", el);
  return el;
}

function focusedAppId(row) {
  const focus = row.querySelector(".gpfocus") || row.querySelector(".gpfocuswithin");
  if (!focus) return null;
  let img = focus.matches("img") ? focus : focus.querySelector("img");
  let el = focus;
  while (!(img && appIdFromImg(img) !== null) && el && el !== row) {
    el = el.parentElement;
    if (el) {
      const found = gameImgs(el);
      if (found.length === 1) img = found[0];
      else if (found.length > 1) break;
    }
  }
  return img ? appIdFromImg(img) : null;
}

/* ------------------------------------------------------------------ */
/* Game data                                                           */
/* ------------------------------------------------------------------ */

function overview(appId) {
  try {
    return window.appStore.GetAppOverviewByAppID(appId) || null;
  } catch (e) {
    return null;
  }
}

function isSteamGame(appId) {
  const ov = overview(appId);
  if (ov && ov.app_type === NON_STEAM_APP_TYPE) return false;
  return appId > 0 && appId < 2000000000;
}

function assetOrigin(win) {
  try {
    if (/^https?:/.test(win.location.origin)) return win.location.origin;
  } catch (e) {
    /* fall through */
  }
  return "https://steamloopback.host";
}

/* Steam's library asset record for an app (logo, hero, ...). Asked for
   once per app and refreshed every couple of minutes. */
function requestAssets(appId) {
  const hit = detailsCache.get(appId);
  if (hit && Date.now() - hit.at < ART_CACHE_MS) return;
  detailsCache.set(appId, { at: Date.now(), assets: (hit && hit.assets) || null });
  const keep = function (d) {
    if (d && d.libraryAssets) {
      const before = detailsCache.get(appId);
      const first = !(before && before.assets);
      detailsCache.set(appId, { at: Date.now(), assets: d.libraryAssets });
      /* First time Steam's record arrives for a game we found no logo
         for: look again, now that we know where its logo lives. */
      const known = logoCache.get(appId);
      if (first && known && !known.url) {
        logoCache.delete(appId);
        if (currentAppId === appId) currentAppId = null;
      }
    }
  };
  try {
    const store = window.appDetailsStore;
    if (store && typeof store.GetAppDetails === "function") keep(store.GetAppDetails(appId));
  } catch (e) {
    /* ignore */
  }
  try {
    const reg = window.SteamClient.Apps.RegisterForAppDetails(appId, function (d) {
      keep(d);
      try {
        reg && reg.unregister && reg.unregister();
      } catch (e) {
        /* ignore */
      }
    });
  } catch (e) {
    /* ignore */
  }
}

function assetUrl(appId, value, win) {
  if (!value || typeof value !== "string") return null;
  if (/^(https?:|data:|\/)/.test(value)) return value;
  return assetOrigin(win) + "/assets/" + appId + "/" + value;
}

/* Every appStore method that hands out URLs for this kind of art. */
function storeUrls(appId, kind) {
  const out = [];
  const ov = overview(appId);
  const store = window.appStore;
  if (!ov || !store) return out;
  const names = [];
  let proto = store;
  while (proto && proto !== Object.prototype) {
    Object.getOwnPropertyNames(proto).forEach(function (n) {
      if (names.indexOf(n) < 0) names.push(n);
    });
    proto = Object.getPrototypeOf(proto);
  }
  names
    .filter(function (n) {
      return /^Get/.test(n) && kind.test(n) && /URL/i.test(n);
    })
    .sort(function (a, b) {
      return (/Custom/.test(b) ? 1 : 0) - (/Custom/.test(a) ? 1 : 0);
    })
    .forEach(function (n) {
      try {
        if (typeof store[n] !== "function") return;
        [].concat(store[n](ov) || []).forEach(function (u) {
          if (typeof u === "string" && u && out.indexOf(u) < 0) out.push(u);
        });
      } catch (e) {
        /* not callable this way: skip */
      }
    });
  return out;
}

/* Where Steam keeps artwork, most specific first:
   your custom image, Steam's library record, then the stock files. */
function artCandidates(appId, win, kind) {
  const origin = assetOrigin(win);
  const isLogo = kind === "logo";
  const urls = [];
  /* Steam's local artwork keeps the same address when you replace the
     image, so tag those addresses: the tag changes every couple of
     minutes and whenever artwork is refreshed, forcing a fresh read. */
  const tag = "psh=" + (artBust || Math.floor(Date.now() / ART_CACHE_MS));
  const add = function (u) {
    if (!u) return;
    if (u.indexOf(origin) === 0 || u.charAt(0) === "/") {
      u += (u.indexOf("?") < 0 ? "?" : "&") + tag;
    }
    if (urls.indexOf(u) < 0) urls.push(u);
  };
  ["png", "jpg"].forEach(function (ext) {
    add(origin + "/customimages/" + appId + "_" + (isLogo ? "logo" : "hero") + "." + ext);
  });
  const rec = detailsCache.get(appId);
  if (rec && rec.assets) {
    add(assetUrl(appId, isLogo ? rec.assets.strLogoImage : rec.assets.strHeroImage, win));
  }
  storeUrls(appId, isLogo ? /Logo/i : /Hero/i).forEach(add);
  const file = isLogo ? "logo.png" : "library_hero.jpg";
  add(origin + "/assets/" + appId + "/" + file);
  add("https://shared.steamstatic.com/store_item_assets/steam/apps/" + appId + "/" + file);
  add("https://cdn.cloudflare.steamstatic.com/steam/apps/" + appId + "/" + file);
  return urls;
}

/* Forget everything we know about artwork and look it all up again.
   Runs when you come back to Home and from the settings button, so a
   logo or banner you just changed shows up. */
/* Quiet version, used on every return to Home: what is on screen stays
   on screen while the artwork is checked again in the background. */
function softRefreshArtwork() {
  artBust = Date.now();
  [logoCache, heroCache, detailsCache].forEach(function (map) {
    map.forEach(function (entry) {
      entry.at = 0;
    });
  });
}

function refreshArtwork() {
  artGen += 1;
  artBust = Date.now();
  logoCache.clear();
  heroCache.clear();
  detailsCache.clear();
  logoPending.clear();
  currentAppId = null;
  if (boundDoc) {
    const hero = boundDoc.querySelector("[data-psh='hero']");
    if (hero) hero.dataset.key = "";
  }
  log("artwork refreshed");
}

function cached(map, appId) {
  const hit = map.get(appId);
  return hit && Date.now() - hit.at < ART_CACHE_MS ? hit : null;
}

/* Resolves to the first logo URL that loads, or "" when the game has
   none. Results are remembered, so a game you have already passed shows
   its logo at once. */
function findLogo(appId, win) {
  const hit = cached(logoCache, appId);
  if (hit) return Promise.resolve(hit.url);
  if (logoPending.has(appId)) return logoPending.get(appId);
  const gen = artGen;
  const p = new Promise(function (resolve) {
    const urls = artCandidates(appId, win, "logo");
    let i = 0;
    const probe = new win.Image();
    const done = function (url) {
      if (gen === artGen) {
        logoCache.set(appId, { at: Date.now(), url: url });
        logoPending.delete(appId);
      }
      log(url ? "logo" : "no logo found for", appId, url);
      resolve(url);
    };
    probe.onload = function () {
      done(urls[i]);
    };
    probe.onerror = function () {
      i += 1;
      if (i < urls.length) probe.src = urls[i];
      else done("");
    };
    if (urls.length) probe.src = urls[0];
    else done("");
  });
  logoPending.set(appId, p);
  return p;
}

/* Look up logos for the other games in the carousel ahead of time,
   a couple per tick, so they are ready before you scroll to them. */
function prefetchLogos(row, win) {
  let started = 0;
  gameImgs(row).some(function (img) {
    const id = appIdFromImg(img);
    if (id === null || cached(logoCache, id) || logoPending.has(id)) return false;
    requestAssets(id);
    findLogo(id, win);
    started += 1;
    return started >= 4;
  });
}

/* The banner has two stacked layers. A new image goes on the idle one,
   which then fades in while the other fades out. */
function switchArt(hero, url, w, h) {
  const layers = hero.querySelectorAll(".psh-art");
  if (layers.length < 2) return;
  const cur = hero.querySelector(".psh-art[data-on]");
  if (cur && cur.dataset.url === url) {
    if (w > 0 && h > 0) cur.style.aspectRatio = w + " / " + h;
    return;
  }
  if (!url) {
    if (cur) cur.removeAttribute("data-on");
    return;
  }
  const next = cur === layers[0] ? layers[1] : layers[0];
  next.dataset.url = url;
  next.style.backgroundImage = 'url("' + url.replace(/"/g, "%22") + '")';
  if (w > 0 && h > 0) next.style.aspectRatio = w + " / " + h;
  void next.offsetWidth; // start the transition from the idle state
  next.setAttribute("data-on", "");
  if (cur) cur.removeAttribute("data-on");
}

/* Decode the image first, so the fade never starts on a blank layer. */
function present(hero, win, url, token) {
  if (!url) {
    if (token === heroToken) switchArt(hero, "", 0, 0);
    return;
  }
  const im = new win.Image();
  const go = function () {
    if (token === heroToken) switchArt(hero, url, im.naturalWidth, im.naturalHeight);
  };
  im.onload = function () {
    if (typeof im.decode === "function") im.decode().then(go, go);
    else go();
  };
  im.onerror = function () {
    if (token === heroToken) switchArt(hero, "", 0, 0);
  };
  im.src = url;
}

/* Fallback when Steam's own backdrop is not on the page: walk the
   candidate URLs until one loads. */
function loadHero(appId, win, hero, token) {
  const hit = cached(heroCache, appId);
  if (hit) return present(hero, win, hit.url, token);
  const urls = artCandidates(appId, win, "hero");
  let i = 0;
  const probe = new win.Image();
  probe.onload = function () {
    heroCache.set(appId, { at: Date.now(), url: urls[i] });
    log("banner", appId, urls[i]);
    present(hero, win, urls[i], token);
  };
  probe.onerror = function () {
    i += 1;
    if (i < urls.length) probe.src = urls[i];
    else {
      heroCache.set(appId, { at: Date.now(), url: "" });
      present(hero, win, "", token);
    }
  };
  if (urls.length) probe.src = urls[0];
  else present(hero, win, "", token);
}

/* Schedule a banner change. Waiting a moment first means scrolling
   quickly past several games does not start a fade for each one. */
function queueArt(hero, win, appId, nativeSrc) {
  const token = ++heroToken;
  if (artTimer) win.clearTimeout(artTimer);
  artTimer = win.setTimeout(function () {
    artTimer = null;
    if (token !== heroToken || !hero.isConnected) return;
    if (nativeSrc) present(hero, win, nativeSrc, token);
    else loadHero(appId, win, hero, token);
  }, Math.max(0, settings.artDelay));
}

function getAchievements(appId) {
  const hit = achCache.get(appId);
  if (hit && Date.now() - hit.at < ACH_CACHE_MS) return Promise.resolve(hit.data);
  if (!isSteamGame(appId)) return Promise.resolve(null);
  let p;
  try {
    p = window.SteamClient.Apps.GetMyAchievementsForApp(String(appId));
  } catch (e) {
    return Promise.resolve(null);
  }
  return Promise.resolve(p)
    .then(function (res) {
      const list = (res && res.data && res.data.rgAchievements) || [];
      if (!list.length) return null;
      const unlocked = list
        .filter(function (a) {
          return a.bAchieved;
        })
        .sort(function (a, b) {
          return (b.rtUnlocked || 0) - (a.rtUnlocked || 0);
        });
      const data = { total: list.length, done: unlocked.length, recent: unlocked.slice(0, 6) };
      achCache.set(appId, { at: Date.now(), data: data });
      return data;
    })
    .catch(function (e) {
      log("achievements failed", e);
      return null;
    });
}

function achievementIcon(appId, a) {
  const img = a.strImage || "";
  if (/^https?:/.test(img)) return img;
  if (!img) return "";
  return (
    "https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/" +
    appId +
    "/" +
    img
  );
}

function launch(appId) {
  const ov = overview(appId);
  const gameId = (ov && ov.gameid) || String(appId);
  log("launch", gameId);
  lastLaunchAt = Date.now();
  try {
    window.SteamClient.Apps.RunGame(String(gameId), "", -1, 100);
  } catch (e) {
    console.error("[HeroHome] could not launch", e);
    return;
  }
  if (settings.stayHome) holdHome(appId);
}

/* Steam likes to open the game's page while it launches. Watch for
   that for a few seconds and step straight back to Home, so the game
   starts from Home and you land on Home when you quit. */
function holdHome(appId) {
  const win = getWindow();
  if (!win) return;
  if (holdTimer) win.clearInterval(holdTimer);
  const until = Date.now() + 8000;
  const page = new RegExp("/library/app/" + appId + "(/|$)");
  holdTimer = win.setInterval(function () {
    const path = currentPath(win) || "";
    if (page.test(path)) {
      win.clearInterval(holdTimer);
      holdTimer = null;
      log("game page opened on launch: returning to Home");
      try {
        DFL.Navigation.NavigateBack();
      } catch (e) {
        try {
          DFL.Navigation.Navigate("/library/home");
        } catch (e2) {
          /* nothing more we can do */
        }
      }
    } else if (Date.now() > until) {
      win.clearInterval(holdTimer);
      holdTimer = null;
    }
  }, 60);
}

function openDetails(appId) {
  const path = "/library/app/" + appId;
  log("details", path);
  try {
    DFL.Navigation.Navigate(path);
  } catch (e) {
    try {
      DFL.Router.Navigate(path);
    } catch (e2) {
      console.error("[HeroHome] could not open the game page", e2);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */

const CSS = `
html.psh-on:not(.psh-native) [data-psh="row"] {
  zoom: var(--psh-scale, 0.55);
}

[data-psh="stage"] {
  isolation: isolate;
}

/* Steam's own Home backdrop: hidden while ours is showing, so the two
   never stack. */
html.psh-on.psh-art-on img[data-psh-native] {
  opacity: 0 !important;
  visibility: hidden !important;
}

[data-psh="hint"] {
  pointer-events: none;
}

.psh-glyph {
  display: inline-grid;
  place-items: center;
  flex: none;
  box-sizing: border-box;
  border-radius: 50%;
  background: currentColor;
  font-weight: 800;
  line-height: 1;
}

.psh-glyph > span {
  color: #0b1018;
  font-size: 0.62em;
}

[data-psh="hero"] {
  position: absolute;
  z-index: -1;
  overflow: hidden;
  pointer-events: none;
  background: var(--cw-base, #0b1018);
}

[data-psh="hero"][hidden] {
  display: none;
}

/* The banner keeps its own shape. Size is a share of the screen width:
   100% shows the whole banner edge to edge, larger values crop the
   sides. Position slides it within whatever room is left. */
.psh-art {
  --sz: var(--psh-art-size, 175);
  --x: var(--psh-art-x, 50);
  --y: var(--psh-art-y, 25);
  position: absolute;
  width: calc(var(--sz) * 1%);
  aspect-ratio: 1920 / 620;
  left: calc(var(--x) * 1%);
  top: calc(var(--y) * 1%);
  transform: translate(calc(var(--x) * -1%), calc(var(--y) * -1%));
  background-repeat: no-repeat;
  background-size: 100% 100%;
  opacity: 0;
  mix-blend-mode: var(--psh-art-blend, normal);
  filter: blur(calc(var(--psh-art-blur, 0) * 1px));
  /* Built by the plugin from the fade and vignette settings: several
     gradients, kept only where all of them overlap. */
  -webkit-mask-image: var(--psh-art-mask, none);
  mask-image: var(--psh-art-mask, none);
  -webkit-mask-size: 100% 100%;
  mask-size: 100% 100%;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-composite: source-in;
  mask-composite: intersect;
  transition: opacity var(--psh-art-dur, 450ms) ease-in-out,
    scale var(--psh-art-dur, 450ms) ease-out,
    translate var(--psh-art-dur, 450ms) ease-out;
}

.psh-art[data-on] {
  opacity: calc(var(--psh-art-opacity, 85) / 100);
}

/* Fade through backdrop: old banner out first, then the new one in */
[data-psh="hero"][data-fx="dip"] .psh-art {
  transition-duration: calc(var(--psh-art-dur, 450ms) / 2);
}

[data-psh="hero"][data-fx="dip"] .psh-art[data-on] {
  transition-delay: calc(var(--psh-art-dur, 450ms) / 2);
}

/* Zoom in: the new banner settles from slightly enlarged */
[data-psh="hero"][data-fx="zoom"] .psh-art {
  scale: 1.07;
}

[data-psh="hero"][data-fx="zoom"] .psh-art[data-on] {
  scale: 1;
}

/* Slide: the new banner drifts in from the right */
[data-psh="hero"][data-fx="slide"] .psh-art {
  translate: 2.5vw 0;
}

[data-psh="hero"][data-fx="slide"] .psh-art[data-on] {
  translate: 0 0;
}

[data-psh="hero"][data-fx="none"] .psh-art {
  transition: none;
}

/* Logo and achievements: new content animates in while the previous
   game's content fades out underneath it. */
@keyframes psh-in {
  from {
    opacity: 0;
    scale: var(--psh-in-scale, 1);
    translate: var(--psh-in-shift, 0) 0;
  }
  to {
    opacity: 1;
    scale: 1;
    translate: 0 0;
  }
}

@keyframes psh-out {
  to {
    opacity: 0;
  }
}

[data-psh="panel"][data-fx="zoom"] {
  --psh-in-scale: 1.05;
}

[data-psh="panel"][data-fx="slide"] {
  --psh-in-shift: 1.5vw;
}

.psh-head > *,
.psh-ach > * {
  animation: psh-in var(--psh-ui-dur, 0ms) ease-out var(--psh-ui-delay, 0ms) both;
}

.psh-leaving {
  animation: psh-out var(--psh-ui-out, 0ms) ease-in both;
  pointer-events: none;
}

/* The outgoing block steps out of the layout so the incoming one can
   take the same spot. */
.psh-inner.psh-leaving {
  position: absolute;
  left: 2.8vw;
  right: 2.8vw;
  bottom: var(--psh-bottom, 10vh);
}

.psh-card img {
  opacity: 0;
  transition: opacity 220ms ease-out;
}

.psh-card img[data-ready] {
  opacity: 1;
}

.psh-shade {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(90deg, rgba(0, 0, 0, calc(var(--psh-art-shade, 55) / 100)) 0%, rgba(0, 0, 0, 0) 62%),
    rgba(0, 0, 0, calc(var(--psh-art-dim, 20) / 100));
}

[data-psh="panel"] {
  --psh-accent: var(--cw-accent, #6cc4ff);
  --psh-glass: var(--cw-glass-3, rgba(160, 185, 215, 0.22));
  --psh-rim: var(--cw-rim, inset 0 1px 0 rgba(255, 255, 255, 0.35));
  --psh-sheen: var(--cw-sheen, linear-gradient(135deg, rgba(255,255,255,.18), rgba(255,255,255,0) 60%));
  --psh-blur: var(--cw-backdrop, blur(22px) saturate(170%));
  box-sizing: border-box;
  /* min-height is set by the plugin so the panel always ends at the
     bottom of the screen, whatever the carousel size */
  min-height: 46vh;
  padding: 3vh 2.8vw var(--psh-bottom, 10vh);
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  color: #f4f8fc;
  font-family: inherit;
  position: relative;
}

/* Big Art Mode: Steam draws the art and the carousel. The panel only
   floats the logo and achievements over the first screen. */
[data-psh="panel"][data-overlay] {
  position: fixed;
  inset: 0;
  /* Above Steam's Home, which stacks its own layers. The plugin hides
     the overlay whenever focus leaves the carousel, so it never sits
     on top of a menu. */
  z-index: 9000;
  min-height: 0;
  pointer-events: none;
  transition: filter 220ms ease-out, opacity 220ms ease-out;
}

/* Steam's own Big Art image, repositioned by the Big Art settings.
   Focus picks which part of the picture stays in view when it is
   cropped or zoomed; shift slides the whole picture. */
html.psh-native [data-psh-bigart] {
  object-fit: cover !important;
  object-position: calc(var(--psh-ba-x, 50) * 1%) calc(var(--psh-ba-y, 50) * 1%) !important;
  background-position: calc(var(--psh-ba-x, 50) * 1%) calc(var(--psh-ba-y, 50) * 1%) !important;
  transform-origin: calc(var(--psh-ba-x, 50) * 1%) calc(var(--psh-ba-y, 50) * 1%) !important;
  scale: calc(var(--psh-ba-zoom, 100) / 100) !important;
  translate: calc(var(--psh-ba-dx, 0) * 1vw) calc(var(--psh-ba-dy, 0) * 1vh) !important;
}

/* Big Art's own carousel, moved and resized by the Big Art settings.
   These are visual only: the row keeps its place in Steam's layout, so
   controller navigation is unaffected. */
html.psh-native [data-psh="row"] {
  transform-origin: left bottom !important;
  translate: calc(var(--psh-row-dx, 0) * 1vw) calc(var(--psh-row-dy, 0) * 1vh) !important;
  scale: calc(var(--psh-row-scale, 100) / 100) !important;
}

/* Bottom fade on Steam's Big Art. It belongs to the picture, so it
   moves and zooms with it. */
html.psh-native [data-psh-bigart] {
  -webkit-mask-image: var(--psh-ba-mask, none) !important;
  mask-image: var(--psh-ba-mask, none) !important;
  -webkit-mask-size: 100% 100% !important;
  mask-size: 100% 100% !important;
  -webkit-mask-repeat: no-repeat !important;
  mask-repeat: no-repeat !important;
}

/* Zoomed out: show the picture uncropped and scale from there, so
   lower values reveal the parts Steam normally crops away. --psh-ba-fit
   is how much larger Steam's cropped size is than the uncropped one. */
html.psh-native.psh-ba-out img[data-psh-bigart] {
  object-fit: contain !important;
  scale: calc(var(--psh-ba-fit, 1) * var(--psh-ba-zoom, 100) / 100) !important;
}

[data-psh="panel"][hidden] {
  display: none;
}

/* The Big Art overlay fades out and in; it does not blink. */
[data-psh="panel"][data-overlay][hidden] {
  display: flex;
  opacity: 0 !important;
  visibility: hidden;
  transition: opacity 220ms ease-out, visibility 0s linear 220ms;
}

.psh-inner {
  display: flex;
  flex-direction: column;
  gap: 2.2vh;
  zoom: var(--psh-panel-scale, 1);
}

.psh-head {
  min-height: 6vh;
  display: flex;
  align-items: flex-end;
  zoom: var(--psh-logo-scale, 1);
  /* fine offset, independent of the preset's own centering */
  translate: calc(var(--psh-logo-x, 0) * 1vw) calc(var(--psh-logo-y, 0) * 1vh);
}

.psh-head:not([data-pos="flow"]) {
  position: absolute;
  min-height: 0;
}

.psh-head[data-pos="left"] {
  left: 2.8vw;
  top: 50%;
  transform: translateY(-50%);
}

.psh-head[data-pos="top-left"] {
  left: 2.8vw;
  top: 4vh;
}

.psh-head[data-pos="center"] {
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
}

.psh-head[data-pos="bottom-center"] {
  left: 50%;
  bottom: var(--psh-bottom, 10vh);
  transform: translateX(-50%);
}

.psh-head[data-pos="right"] {
  right: 2.8vw;
  top: 50%;
  transform: translateY(-50%);
}

.psh-head[data-pos="bottom-right"] {
  right: 2.8vw;
  bottom: var(--psh-bottom, 10vh);
}

.psh-head[data-pos="center"] .psh-logo,
.psh-head[data-pos="bottom-center"] .psh-logo {
  object-position: center bottom;
}

.psh-head[data-pos="right"] .psh-logo,
.psh-head[data-pos="bottom-right"] .psh-logo {
  object-position: right bottom;
}

.psh-head[data-pos="center"] .psh-title,
.psh-head[data-pos="bottom-center"] .psh-title {
  text-align: center;
}

.psh-head[data-pos="right"] .psh-title,
.psh-head[data-pos="bottom-right"] .psh-title {
  text-align: right;
}

.psh-logo {
  max-width: 34vw;
  max-height: 20vh;
  object-fit: contain;
  object-position: left bottom;
  align-self: flex-start;
  filter: drop-shadow(0 6px 18px rgba(0, 0, 0, 0.55));
}

.psh-title {
  margin: 0;
  font-size: 4.4vh;
  line-height: 1.1;
  font-weight: 700;
  text-shadow: 0 4px 18px rgba(0, 0, 0, 0.6);
}

.psh-ach {
  display: flex;
  align-items: stretch;
  gap: 1vw;
  flex-wrap: wrap;
  zoom: var(--psh-ach-scale, 1);
}

.psh-ach[data-pos="bottom-right"] {
  position: absolute;
  right: 2.8vw;
  bottom: var(--psh-bottom, 10vh);
  max-width: 60vw;
  justify-content: flex-end;
}

.psh-ach[data-pos="right"] {
  position: absolute;
  right: 2.8vw;
  top: 50%;
  transform: translateY(-50%);
  max-width: 45vw;
  justify-content: flex-end;
}

.psh-ach[data-pos="bottom-center"] {
  position: absolute;
  left: 50%;
  bottom: var(--psh-bottom, 10vh);
  transform: translateX(-50%);
  max-width: 70vw;
  justify-content: center;
}

.psh-ach[data-layout="column"] {
  flex-direction: column;
  flex-wrap: nowrap;
  gap: 1vh;
}

.psh-ach[data-layout="column"] .psh-card {
  max-width: 30vw;
}

.psh-ach[data-layout="icons"] {
  gap: 0.6vw;
  align-items: center;
}

.psh-ach[data-layout="icons"] .psh-card:not(.psh-progress) {
  padding: 0.8vh;
  border-radius: 16px;
}

.psh-ach[data-layout="icons"] .psh-card:not(.psh-progress) .psh-card-text {
  display: none;
}

.psh-card {
  display: flex;
  align-items: center;
  gap: 0.9vw;
  padding: 1.2vh 1.2vw;
  border-radius: 20px;
  max-width: 24vw;
  background: var(--psh-sheen), var(--psh-glass);
  -webkit-backdrop-filter: var(--psh-blur);
  backdrop-filter: var(--psh-blur);
  box-shadow: var(--psh-rim), 0 8px 24px rgba(0, 0, 0, 0.28);
}

.psh-card img {
  width: 5.2vh;
  height: 5.2vh;
  border-radius: 12px;
  flex: none;
}

.psh-card-text {
  min-width: 0;
}

.psh-card-name {
  font-size: 1.9vh;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.psh-card-sub {
  font-size: 1.6vh;
  opacity: 0.7;
}

.psh-progress {
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 0.8vh;
  min-width: 12vw;
}

.psh-bar {
  width: 100%;
  height: 0.8vh;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  overflow: hidden;
}

.psh-bar > span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--psh-accent);
}

@media (prefers-reduced-motion: reduce) {
  .psh-art {
    transition: none !important;
    scale: 1 !important;
    translate: 0 0 !important;
  }

  .psh-head > *,
  .psh-ach > *,
  .psh-leaving {
    animation-duration: 1ms !important;
    animation-delay: 0ms !important;
    scale: 1 !important;
    translate: 0 0 !important;
  }

  .psh-card img {
    transition: none;
  }
}
`;

function ensureStyle(doc) {
  if (!doc.getElementById("psh-style")) {
    const s = doc.createElement("style");
    s.id = "psh-style";
    s.textContent = CSS;
    doc.head.appendChild(s);
  }
}

function el(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function ensurePanel(doc, anchor, overlay) {
  let panel = doc.querySelector("[data-psh='panel']");
  const parent = overlay ? doc.body : anchor.parentElement;
  if (panel && panel.parentElement !== parent) {
    panel.remove();
    panel = null;
  }
  if (!panel) {
    panel = el(doc, "div");
    panel.setAttribute("data-psh", "panel");
    if (overlay) {
      panel.setAttribute("data-overlay", "");
      doc.body.appendChild(panel);
    } else {
      anchor.after(panel);
    }
    currentAppId = null;
    log(overlay ? "panel added as an overlay" : "panel inserted after", anchor || "");
  }
  return panel;
}

/* Length of the logo / achievement animation, in ms (0 = off). */
function uiDur() {
  if (!settings.logoFade || settings.artFx === "none") return 0;
  return Math.min(settings.artDur, 900);
}

/* Fade out what the panel is showing, then remove it. */
function retire(win, panel) {
  [].forEach.call(panel.querySelectorAll(".psh-leaving"), function (n) {
    n.remove();
  });
  const old = [].slice.call(panel.children);
  const dur = uiDur();
  if (!dur) {
    old.forEach(function (n) {
      n.remove();
    });
    return;
  }
  old.forEach(function (n) {
    n.classList.add("psh-leaving");
  });
  win.setTimeout(function () {
    old.forEach(function (n) {
      n.remove();
    });
  }, dur + 80);
}

function renderPanel(doc, win, panel, appId) {
  const token = ++renderToken;
  const ov = overview(appId);
  const name = (ov && ov.display_name) || "";
  retire(win, panel);
  const inner = el(doc, "div", "psh-inner");
  panel.appendChild(inner);

  /* Logo. The game's name appears only once we know there is no logo,
     so it never flashes up ahead of one. */
  const head = el(doc, "div", "psh-head");
  head.setAttribute("data-pos", settings.logoPos);
  /* "flow" sits above the achievements; other positions pin to the panel */
  (settings.logoPos === "flow" ? inner : panel).appendChild(head);
  const showName = function () {
    head.textContent = "";
    head.appendChild(el(doc, "h2", "psh-title", name));
  };
  const showLogo = function (url) {
    const img = el(doc, "img", "psh-logo");
    img.alt = name;
    img.onerror = showName;
    img.src = url;
    head.textContent = "";
    head.appendChild(img);
  };
  if (!settings.showLogo) {
    showName();
  } else {
    const hit = logoCache.get(appId);
    if (hit) {
      if (hit.url) showLogo(hit.url);
      else showName();
    } else {
      findLogo(appId, win).then(function (url) {
        if (token !== renderToken) return;
        if (url) showLogo(url);
        else showName();
      });
    }
  }

  /* Achievements */
  if (settings.showAchievements) {
    const strip = el(doc, "div", "psh-ach");
    strip.setAttribute("data-pos", settings.achPosition);
    strip.setAttribute("data-layout", settings.achLayout);
    /* "below" flows under the logo; other positions pin to the panel */
    (settings.achPosition === "below" ? inner : panel).appendChild(strip);
    getAchievements(appId).then(function (data) {
      if (token !== renderToken || !data) return;
      const prog = el(doc, "div", "psh-card psh-progress");
      prog.appendChild(el(doc, "div", "psh-card-name", data.done + " of " + data.total));
      prog.appendChild(el(doc, "div", "psh-card-sub", "Achievements"));
      const bar = el(doc, "div", "psh-bar");
      const fill = el(doc, "span");
      fill.style.width = Math.round((data.done / data.total) * 100) + "%";
      bar.appendChild(fill);
      prog.appendChild(bar);
      if (settings.achProgress) strip.appendChild(prog);

      data.recent.slice(0, settings.achCount).forEach(function (a) {
        const card = el(doc, "div", "psh-card");
        card.title = a.strName || "";
        const src = achievementIcon(appId, a);
        if (src) {
          const icon = el(doc, "img");
          icon.alt = "";
          icon.src = src;
          icon.onload = function () {
            icon.setAttribute("data-ready", "");
          };
          icon.onerror = function () {
            icon.remove();
          };
          card.appendChild(icon);
        }
        const text = el(doc, "div", "psh-card-text");
        text.appendChild(el(doc, "div", "psh-card-name", a.strName || a.strID));
        const when = a.rtUnlocked
          ? "Unlocked " + new Date(a.rtUnlocked * 1000).toLocaleDateString()
          : "Unlocked";
        text.appendChild(el(doc, "div", "psh-card-sub", when));
        card.appendChild(text);
        strip.appendChild(card);
      });
    });
  }
}

/* ------------------------------------------------------------------ */
/* Banner art and first-screen geometry                                */
/* ------------------------------------------------------------------ */

function findScroller(node, win) {
  let p = node.parentElement;
  while (p && p !== node.ownerDocument.body) {
    const oy = win.getComputedStyle(p).overflowY;
    if (oy === "auto" || oy === "scroll") return p;
    p = p.parentElement;
  }
  return null;
}

function ensureHero(doc, win, stage) {
  let hero = doc.querySelector("[data-psh='hero']");
  if (hero && hero.parentElement !== stage) {
    hero.remove();
    hero = null;
  }
  if (!hero) {
    [].forEach.call(doc.querySelectorAll("[data-psh='stage']"), function (n) {
      n.removeAttribute("data-psh");
      if (n.dataset.pshPos) {
        n.style.position = "";
        delete n.dataset.pshPos;
      }
    });
    stage.setAttribute("data-psh", "stage");
    if (win.getComputedStyle(stage).position === "static") {
      stage.style.position = "relative";
      stage.dataset.pshPos = "1";
    }
    hero = el(doc, "div");
    hero.setAttribute("data-psh", "hero");
    hero.setAttribute("aria-hidden", "true");
    hero.appendChild(el(doc, "div", "psh-art"));
    hero.appendChild(el(doc, "div", "psh-art"));
    hero.appendChild(el(doc, "div", "psh-shade"));
    stage.prepend(hero);
    heroToken += 1;
    log("banner layer added to", stage);
  }
  return hero;
}

/* Steam's own backdrop image for this app, if it is on the page. */
function nativeArtFor(doc, row, appId, hide) {
  let found = null;
  const backdrops = nativeBackdrops(doc, row);
  /* Tags are re-decided every time: an image that no longer counts as a
     backdrop must not stay hidden. */
  [].forEach.call(doc.querySelectorAll("img[data-psh-native]"), function (img) {
    if (!hide || backdrops.indexOf(img) < 0) img.removeAttribute("data-psh-native");
  });
  backdrops.forEach(function (img) {
    if (hide) img.setAttribute("data-psh-native", "");
    if (!found && appIdFromImg(img) === appId && (img.currentSrc || img.src)) found = img;
  });
  return found;
}

/* Tag whatever Steam is using as the Big Art picture so the settings
   can move it: wide game images outside the carousel, or elements that
   carry the game art as a background. */
function tagBigArt(doc, row, win) {
  const wide = function (node) {
    const r = node.getBoundingClientRect();
    return r.width >= win.innerWidth * 0.5 && r.height >= win.innerHeight * 0.3;
  };
  const found = nativeBackdrops(doc, row).filter(wide);
  if (Date.now() - bigArtScanAt > 1500) {
    bigArtScanAt = Date.now();
    [].forEach.call(doc.querySelectorAll("[style*='background-image']"), function (node) {
      if (node.closest("[data-psh]") || row.contains(node)) return;
      if (ASSET_RE.test(node.style.backgroundImage || "") && wide(node)) {
        node.setAttribute("data-psh-bigart", "");
      }
    });
  }
  found.forEach(function (img) {
    const bw = img.offsetWidth;
    const bh = img.offsetHeight;
    if (bw > 0 && bh > 0 && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const fx = bw / img.naturalWidth;
      const fy = bh / img.naturalHeight;
      const fit = (Math.max(fx, fy) / Math.min(fx, fy)).toFixed(4);
      if (img.style.getPropertyValue("--psh-ba-fit") !== fit) {
        img.style.setProperty("--psh-ba-fit", fit);
      }
    }
    if (!img.hasAttribute("data-psh-bigart")) {
      img.setAttribute("data-psh-bigart", "");
      log("Big Art image found", img);
    }
  });
  [].forEach.call(doc.querySelectorAll("[data-psh-bigart]"), function (node) {
    if (!node.isConnected || (node.tagName === "IMG" && found.indexOf(node) < 0)) {
      node.removeAttribute("data-psh-bigart");
    }
  });
}

function untagBigArt(doc) {
  [].forEach.call(doc.querySelectorAll("[data-psh-bigart]"), function (n) {
    n.style.removeProperty("--psh-ba-fit");
    n.removeAttribute("data-psh-bigart");
  });
}

/* ------------------------------------------------------------------ */
/* Footer hint: "X  Quick Play" beside Steam's own control hints        */
/* ------------------------------------------------------------------ */

function ownText(node) {
  let t = "";
  for (let n = node.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 3) t += n.nodeValue;
  }
  return t.trim();
}

/* Finds the right-most hint in the bar along the bottom edge
   (for example "B  BACK") by probing the screen, so no Steam class
   names are needed. */
function findFooterHint(doc, win) {
  const vw = win.innerWidth;
  const vh = win.innerHeight;
  for (let y = vh - 6; y > vh * 0.9; y -= 6) {
    for (let x = vw - 10; x > vw * 0.5; x -= 14) {
      const node = doc.elementFromPoint(x, y);
      if (!node || node.closest("[data-psh]")) continue;
      const text = ownText(node);
      if (!text || text.length > 24) continue;
      let item = node;
      while (item.parentElement && item.parentElement !== doc.body) {
        const parent = item.parentElement;
        const r = parent.getBoundingClientRect();
        if (r.height > vh * 0.14) break;
        const withText = [].filter.call(parent.children, function (c) {
          return c.textContent.trim() && !c.hasAttribute("data-psh");
        });
        if (withText.length >= 2) return { item: item, label: node };
        item = parent;
      }
    }
  }
  return null;
}

function removeHint(doc) {
  const n = doc.querySelector("[data-psh='hint']");
  if (n) n.remove();
}

function ensureFooterHint(doc, win, active) {
  let existing = doc.querySelector("[data-psh='hint']");
  const text = settings.launchBtn === "a" ? "Details" : "Quick Play";
  if (existing && (!active || existing.dataset.text !== text)) {
    existing.remove();
    existing = null;
  }
  if (!active || existing) return;
  if (Date.now() - hintTriedAt < 1200) return;
  hintTriedAt = Date.now();

  const found = findFooterHint(doc, win);
  if (!found) {
    log("footer hints not found");
    return;
  }
  const labelText = ownText(found.label);
  const clone = found.item.cloneNode(true);
  clone.setAttribute("data-psh", "hint");
  clone.dataset.text = text;
  clone.removeAttribute("id");
  [].forEach.call(clone.querySelectorAll("[id]"), function (n) {
    n.removeAttribute("id");
  });

  /* Relabel the copy */
  let relabelled = false;
  [clone].concat([].slice.call(clone.querySelectorAll("*"))).forEach(function (n) {
    if (relabelled || ownText(n) !== labelText) return;
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3 && c.nodeValue.trim()) {
        c.nodeValue = text;
        relabelled = true;
        break;
      }
    }
  });
  if (!relabelled) return;

  /* Swap its button glyph for an X */
  const srcGlyph = found.item.querySelector("svg, img");
  const glyph = clone.querySelector("svg, img");
  if (glyph) {
    const size = srcGlyph ? Math.round(srcGlyph.getBoundingClientRect().height) : 0;
    const x = el(doc, "span", "psh-glyph");
    x.appendChild(el(doc, "span", null, "X"));
    if (size > 0) {
      x.style.width = size + "px";
      x.style.height = size + "px";
      x.style.fontSize = size + "px";
    }
    x.style.cssText += ";" + (glyph.getAttribute("style") || "").replace(/(^|;)\s*(width|height)[^;]*/g, "");
    glyph.replaceWith(x);
  }

  found.item.parentElement.insertBefore(clone, found.item);
  log("footer hint added beside", found.item);
}

function px(node, prop, value) {
  const v = Math.round(value) + "px";
  if (node.style[prop] !== v) node.style[prop] = v;
}

/* Make the panel end exactly at the bottom of the first screen, so the
   tabs below never show until you scroll, and stretch the banner over
   that same first screen. */
function layout(win, panel, hero, stage) {
  const scroller = findScroller(panel, win);
  const view = scroller
    ? scroller.getBoundingClientRect()
    : { top: 0, left: 0 };
  const viewH = scroller ? scroller.clientHeight : win.innerHeight;
  const viewW = scroller ? scroller.clientWidth : win.innerWidth;
  const scrollTop = scroller ? scroller.scrollTop : win.scrollY || 0;

  const pr = panel.getBoundingClientRect();
  const panelTop = pr.top - view.top + scrollTop;
  px(panel, "minHeight", Math.max(0, viewH - panelTop));

  if (hero) {
    const sr = stage.getBoundingClientRect();
    px(hero, "top", -(sr.top - view.top + scrollTop));
    px(hero, "left", -(sr.left - view.left));
    px(hero, "width", viewW);
    px(hero, "height", viewH);
  }
}

/* ------------------------------------------------------------------ */
/* Banner mask: eased edge fades plus an optional rounded vignette     */
/* ------------------------------------------------------------------ */

const EASE_STEPS = 8;

function ease(t) {
  return t * t * (3 - 2 * t); // smoothstep: no visible band where a fade starts or ends
}

function maskStop(alpha, pos) {
  return "rgba(0,0,0," + alpha.toFixed(3) + ") " + pos.toFixed(2) + "%";
}

/* A fade in over [0, a] and out over [100 - b, 100], eased at both ends. */
function edgeStops(a, b) {
  if (a + b > 100) {
    const k = 100 / (a + b);
    a *= k;
    b *= k;
  }
  const out = [];
  if (a > 0) {
    for (let i = 0; i <= EASE_STEPS; i += 1) out.push(maskStop(ease(i / EASE_STEPS), (a * i) / EASE_STEPS));
  } else {
    out.push(maskStop(1, 0));
  }
  if (b > 0) {
    for (let i = 0; i <= EASE_STEPS; i += 1) {
      out.push(maskStop(1 - ease(i / EASE_STEPS), 100 - b + (b * i) / EASE_STEPS));
    }
  } else {
    out.push(maskStop(1, 100));
  }
  return out.join(", ");
}

function buildMask() {
  const layers = [
    "linear-gradient(to bottom, " + edgeStops(settings.artFadeTop, settings.artFade) + ")",
  ];
  if (settings.artFadeSides > 0) {
    layers.push(
      "linear-gradient(to right, " + edgeStops(settings.artFadeSides, settings.artFadeSides) + ")"
    );
  }
  if (settings.artRound > 0) {
    /* Oval that shrinks from well outside the banner (corners barely
       touched) down to one that just fits inside it. */
    const radius = 50 + (100 - settings.artRound) * 1.1;
    const inner = 100 - Math.max(1, settings.artSoft);
    const stops = [];
    for (let i = 0; i <= EASE_STEPS; i += 1) {
      stops.push(maskStop(1 - ease(i / EASE_STEPS), inner + ((100 - inner) * i) / EASE_STEPS));
    }
    layers.push(
      "radial-gradient(ellipse " + radius.toFixed(1) + "% " + radius.toFixed(1) + "% at 50% 50%, " +
        stops.join(", ") + ")"
    );
  }
  return layers.join(", ");
}

/* Fade for Steam's Big Art: solid down to where the fade starts, then
   eased out, then clear below the point where it ends. */
function buildBigArtMask() {
  const end = 100 - Math.max(0, settings.bigArtFadePos);
  const len = Math.min(Math.max(0, settings.bigArtFade), end);
  if (len <= 0 && end >= 100) return "none";
  const start = end - len;
  const stops = [maskStop(1, 0)];
  for (let i = 0; i <= EASE_STEPS; i += 1) {
    stops.push(maskStop(1 - ease(i / EASE_STEPS), start + (len * i) / EASE_STEPS));
  }
  stops.push(maskStop(0, 100));
  return "linear-gradient(to bottom, " + stops.join(", ") + ")";
}

/* Whether Steam's side menu or Quick Access menu is open, as far as
   Steam's own state says. Returns null when that state is not found. */
function sideMenuOpen() {
  try {
    const inst = mainInstance();
    const stores = [inst && inst.MenuStore, inst && inst.m_MenuStore, inst];
    for (let i = 0; i < stores.length; i += 1) {
      const st = stores[i];
      if (!st) continue;
      const keys = ["m_eOpenSideMenu", "OpenSideMenu", "m_eSideMenuOpen"];
      for (let k = 0; k < keys.length; k += 1) {
        const v = st[keys[k]];
        if (typeof v === "number") return v !== 0;
        if (typeof v === "boolean") return v;
      }
    }
  } catch (e) {
    /* unknown */
  }
  return null;
}

/* The overlay lives outside Steam's Home, so Steam's own dim and blur
   do not reach it. Copy whatever Steam has applied to the Home content
   around the game row; if nothing is found there but a menu is open,
   use a matching stand-in. */
function followDim(win, row, panel) {
  const filters = [];
  let opacity = 1;
  let node = row;
  let hops = 0;
  while (node && node !== row.ownerDocument.documentElement && hops < 40) {
    const cs = win.getComputedStyle(node);
    if (cs.filter && cs.filter !== "none") filters.push(cs.filter);
    const o = parseFloat(cs.opacity);
    if (!isNaN(o)) opacity *= o;
    node = node.parentElement;
    hops += 1;
  }
  let filter = filters.join(" ");
  const menu = sideMenuOpen();
  if (filter || opacity < 0.99) status.dim = "copying Steam's dim";
  else if (menu) {
    filter = "blur(8px) brightness(0.45)";
    status.dim = "menu open: using stand-in dim";
  } else {
    status.dim = menu === null ? "none (menu state not found)" : "none";
  }
  const op = opacity < 0.99 ? opacity.toFixed(3) : "";
  if (panel.style.filter !== filter) panel.style.filter = filter;
  if (panel.style.opacity !== op) panel.style.opacity = op;
}

function applyVars(doc, native) {
  const st = doc.documentElement.style;
  const set = function (name, value) {
    if (st.getPropertyValue(name) !== String(value)) st.setProperty(name, String(value));
  };
  set("--psh-scale", settings.scale / 100);
  set("--psh-bottom", native ? settings.bigArtBottom + "vh" : "10vh");
  set("--psh-ba-x", settings.bigArtX);
  set("--psh-ba-y", settings.bigArtY);
  set("--psh-ba-zoom", settings.bigArtZoom);
  set("--psh-ba-dx", settings.bigArtDX);
  set("--psh-ba-dy", settings.bigArtDY);
  set("--psh-ba-mask", buildBigArtMask());
  set("--psh-row-dx", settings.bigRowDX);
  set("--psh-row-dy", settings.bigRowDY);
  set("--psh-row-scale", settings.bigRowScale);
  set("--psh-panel-scale", settings.panelScale / 100);
  set("--psh-ach-scale", settings.achScale / 100);
  set("--psh-logo-scale", settings.logoScale / 100);
  set("--psh-logo-x", settings.logoX);
  set("--psh-logo-y", settings.logoY);
  set("--psh-art-size", settings.artSize);
  set("--psh-art-x", settings.artX);
  set("--psh-art-y", settings.artY);
  set("--psh-art-opacity", settings.artOpacity);
  set("--psh-art-blend", settings.artBlend);
  set("--psh-art-blur", settings.artBlur);
  set("--psh-art-dim", settings.artDim);
  set("--psh-art-shade", settings.artShade);
  set("--psh-art-mask", buildMask());
  set("--psh-art-dur", settings.artDur + "ms");
  const ui = uiDur();
  const dip = settings.artFx === "dip";
  set("--psh-ui-dur", (dip ? ui / 2 : ui) + "ms");
  set("--psh-ui-out", (dip ? ui / 2 : ui) + "ms");
  set("--psh-ui-delay", (dip ? ui / 2 : 0) + "ms");
}

/* ------------------------------------------------------------------ */
/* Controller: X launches the focused game                             */
/* ------------------------------------------------------------------ */

function buttonCode(name, fallback) {
  return DFL.GamepadButton && typeof DFL.GamepadButton[name] === "number"
    ? DFL.GamepadButton[name]
    : fallback;
}

/* The app under the controller's focus, if focus is in the carousel. */
function pressedApp(ev) {
  const row = ev.target && ev.target.closest && ev.target.closest("[data-psh='row']");
  if (!row) return null;
  return focusedAppId(row) || currentAppId;
}

function swallow(ev) {
  ev.stopPropagation();
  ev.preventDefault();
}

function onGamepadButton(ev) {
  if (!settings.enabled || settings.launchBtn === "off" || !ev.detail) return;
  const button = ev.detail.button;
  const isA = button === buttonCode("OK", 1);
  const isX = button === buttonCode("SECONDARY", 3);
  if (!isA && !isX) return;
  const aLaunches = settings.launchBtn === "a";
  if (isA && !aLaunches) return; // A keeps Steam's own behavior
  const appId = pressedApp(ev);
  if (!appId) return;
  swallow(ev);
  if (isX && aLaunches) openDetails(appId);
  else launch(appId);
}

/* Steam's own "A pressed" event. In A-launches mode it must not reach
   Steam, or the game's page would open as well. */
function onOk(ev) {
  if (!settings.enabled || settings.launchBtn !== "a") return;
  const appId = pressedApp(ev);
  if (!appId) return;
  swallow(ev);
  if (Date.now() - lastLaunchAt > 800) launch(appId);
}

/* ------------------------------------------------------------------ */
/* Main loop                                                           */
/* ------------------------------------------------------------------ */

/* Stand down while Home is not showing. The plugin's own pieces are
   hidden, but its styling on Steam's elements is left in place: taking
   it away here made the carousel and art snap back to Steam's defaults
   in the middle of every page change. Tags are still re-checked, so
   styling can never stay on an element that has become something else. */
function teardown(doc) {
  if (!doc) return;
  const win = doc.defaultView;
  const panel = doc.querySelector("[data-psh='panel']");
  if (panel) panel.hidden = true;
  const hero = doc.querySelector("[data-psh='hero']");
  if (hero) hero.hidden = true;
  removeHint(doc);
  let rows = 0;
  [].forEach.call(doc.querySelectorAll("[data-psh='row']"), function (n) {
    if (win && rowOk(n, win) && gameImgs(n).length >= 2) rows += 1;
    else n.removeAttribute("data-psh");
  });
  [].forEach.call(doc.querySelectorAll("[data-psh-bigart]"), function (n) {
    if (!win || !n.isConnected || n.offsetWidth < win.innerWidth * 0.5) {
      n.style.removeProperty("--psh-ba-fit");
      n.removeAttribute("data-psh-bigart");
    }
  });
  if (!rows) {
    doc.documentElement.classList.remove("psh-on", "psh-art-on", "psh-native", "psh-ba-out");
    untagBigArt(doc);
    [].forEach.call(doc.querySelectorAll("[data-psh-native]"), function (n) {
      n.removeAttribute("data-psh-native");
    });
  }
}

/* The page changed. React promptly, but not more than about eight
   times a second: Steam changes the page constantly while you scroll. */
function onMutation() {
  if (mutTimer) return;
  const wait = Math.max(0, 120 - (Date.now() - lastTickAt));
  mutTimer = window.setTimeout(function () {
    mutTimer = null;
    tick();
  }, wait);
}

function watch(doc, win) {
  unwatch();
  try {
    observer = new win.MutationObserver(onMutation);
    observer.observe(doc.body, { childList: true, subtree: true });
  } catch (e) {
    observer = null;
  }
  try {
    const hist = mainInstance().m_history;
    if (hist && typeof hist.listen === "function") unlisten = hist.listen(kick);
  } catch (e) {
    unlisten = null;
  }
}

function unwatch() {
  try {
    if (observer) observer.disconnect();
  } catch (e) {
    /* ignore */
  }
  observer = null;
  try {
    if (typeof unlisten === "function") unlisten();
  } catch (e) {
    /* ignore */
  }
  unlisten = null;
}

/* Focus moved: update now, without waiting for the next timer tick. */
function kick() {
  if (kickTimer) return;
  kickTimer = window.setTimeout(function () {
    kickTimer = null;
    tick();
  }, 30);
}

function tick() {
  let win;
  try {
    win = getWindow();
    if (!win) return;
    const doc = win.document;

    if (boundDoc !== doc) {
      if (boundDoc) {
        boundDoc.removeEventListener("vgp_onbuttondown", onGamepadButton, true);
        boundDoc.removeEventListener("vgp_onok", onOk, true);
        boundDoc.removeEventListener("focusin", kick, true);
      }
      doc.addEventListener("vgp_onbuttondown", onGamepadButton, true);
      doc.addEventListener("vgp_onok", onOk, true);
      doc.addEventListener("focusin", kick, true);
      boundDoc = doc;
      watch(doc, win);
    }
    if (boundWin !== win) {
      if (boundWin) {
        try {
          boundWin.removeEventListener("resize", onResize);
        } catch (e) {
          /* window already gone */
        }
      }
      win.addEventListener("resize", onResize);
      boundWin = win;
    }

    /* Timers stop while the machine sleeps, so a long gap means we just
       woke up. */
    const now = Date.now();
    if (lastTickAt && now - lastTickAt > 5000) needsReset = true;
    lastTickAt = now;

    /* A window that is still coming up reports no usable size. Wait. */
    if (win.innerWidth < 200 || win.innerHeight < 200) {
      needsReset = true;
      return;
    }
    if (needsReset) {
      needsReset = false;
      resetLayout(doc, "screen changed or machine woke");
    }

    const home = onHome(win);
    if (!settings.enabled || home === false) {
      if (home === false) wasAway = true;
      teardown(doc);
      return;
    }

    let row = findRow(doc);
    if (!row) {
      status.carousel = "not found";
      status.info = "hidden: no game row on this page";
      teardown(doc);
      return;
    }
    status.carousel = "found (" + gameImgs(row).length + " games)";

    ensureStyle(doc);
    const native = bigArtActive();
    doc.documentElement.classList.add("psh-on");
    status.mode = native ? "Big Art" : "plugin banner";
    doc.documentElement.classList.toggle("psh-native", native);
    doc.documentElement.classList.toggle("psh-ba-out", native && settings.bigArtZoom < 100);
    applyVars(doc, native);

    if (wasAway) {
      /* Back on Home after visiting another page: artwork may have been
         changed there, so look it up again. */
      wasAway = false;
      softRefreshArtwork();
    }

    /* A reset just above clears the carousel's tag: find it again. */
    if (!row.hasAttribute("data-psh")) row = findRow(doc);
    if (!row) {
      teardown(doc);
      return;
    }
    /* In Big Art Mode Steam owns the art and the carousel: the plugin
       adds no banner, hides nothing and leaves the page's layout alone. */
    if (native) tagBigArt(doc, row, win);
    else untagBigArt(doc);
    const anchor = native ? null : findAnchor(row, win);
    const panel = ensurePanel(doc, anchor, native);
    if (panel.dataset.fx !== settings.artFx) panel.dataset.fx = settings.artFx;
    const stage = anchor ? anchor.parentElement : null;
    let hero = null;
    if (!native && settings.showArt && stage) {
      hero = ensureHero(doc, win, stage);
    } else {
      const old = doc.querySelector("[data-psh='hero']");
      if (old) old.remove();
    }
    doc.documentElement.classList.toggle("psh-art-on", !!hero);

    const focused = focusedAppId(row);
    const appId = focused || currentAppId || appIdFromImg(gameImgs(row)[0]);
    ensureFooterHint(doc, win, !!focused && settings.launchBtn !== "off" && settings.showHint);
    status.game = appId ? String(appId) + (focused ? "" : " (not focused)") : "none";
    if (!appId) {
      status.info = "hidden: no game identified";
      panel.hidden = true;
      if (hero) hero.hidden = true;
      return;
    }
    if (native) {
      /* Hide the overlay once the carousel is scrolled off screen, or
         while focus is somewhere else (a menu, the header, a dialog). */
      const rr = row.getBoundingClientRect();
      const elsewhere = [].some.call(doc.querySelectorAll(".gpfocus"), function (n) {
        return !row.contains(n) && !n.closest("[data-psh]");
      });
      if (rr.bottom < 0 || rr.top > win.innerHeight || elsewhere) {
        status.info = elsewhere ? "hidden: focus is outside the game row" : "hidden: game row is off screen";
        panel.hidden = true;
        return;
      }
    }
    status.info = "shown";
    panel.hidden = false;
    if (native) followDim(win, row, panel);
    requestAssets(appId);
    if (settings.showLogo) prefetchLogos(row, win);

    /* Banner: reuse the image Steam itself is showing for this game
       (custom artwork included) and hide Steam's copy. */
    const nativeImg = nativeArtFor(doc, row, appId, !!hero);
    const nativeSrc = nativeImg ? nativeImg.currentSrc || nativeImg.src : "";
    if (hero) {
      hero.hidden = false;
      if (hero.dataset.fx !== settings.artFx) hero.dataset.fx = settings.artFx;
      const key = appId + "|" + nativeSrc;
      if (hero.dataset.key !== key) {
        hero.dataset.key = key;
        queueArt(hero, win, appId, nativeSrc);
      }
    }
    if (appId !== currentAppId) {
      currentAppId = appId;
      renderPanel(doc, win, panel, appId);
    } else if (settings.showLogo && !cached(logoCache, appId) && !logoPending.has(appId)) {
      /* Remembered logo is due a re-check: do it quietly and swap the
         picture in place if it changed. */
      const before = logoCache.get(appId);
      findLogo(appId, win).then(function (url) {
        if (currentAppId !== appId || !before) return;
        const img = panel.querySelector(".psh-head:not(.psh-leaving) .psh-logo");
        if (img && url) {
          if (img.src !== url) img.src = url;
        } else if (!!url !== !!before.url) {
          currentAppId = null; // gained or lost a logo: redraw
        }
      });
    }
    if (!native) layout(win, panel, hero, stage);
  } catch (e) {
    if (settings.debug) console.error("[HeroHome] tick failed", e);
  }
}

function start() {
  stop();
  timer = window.setInterval(tick, 300);
  tick();
}

/* Remove everything the plugin added to the page and every tag it
   placed, leaving Steam's Home as it was. */
function cleanDom(doc) {
  doc.documentElement.classList.remove("psh-on", "psh-art-on", "psh-native", "psh-ba-out");
  [].forEach.call(doc.querySelectorAll("[data-psh-native]"), function (n) {
    n.removeAttribute("data-psh-native");
  });
  [].forEach.call(doc.querySelectorAll("[data-psh-anchor]"), function (n) {
    n.removeAttribute("data-psh-anchor");
  });
  untagBigArt(doc);
  [].forEach.call(
    doc.querySelectorAll("[data-psh='panel'], [data-psh='hero'], [data-psh='hint']"),
    function (n) {
      n.remove();
    }
  );
  [].forEach.call(doc.querySelectorAll("[data-psh='stage']"), function (n) {
    if (n.dataset.pshPos) {
      n.style.position = "";
      delete n.dataset.pshPos;
    }
  });
  [].forEach.call(doc.querySelectorAll("[data-psh]"), function (n) {
    n.removeAttribute("data-psh");
  });
}

/* Start the Home layout over from a clean page. Used after the screen
   changes size, after the machine wakes, and on returning to Home:
   moments when what the plugin worked out earlier may no longer fit. */
function resetLayout(doc, why) {
  log("layout reset:", why);
  heroToken += 1;
  currentAppId = null;
  hintTriedAt = 0;
  cleanDom(doc);
}

function onResize() {
  if (resizeTimer) window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(function () {
    resizeTimer = null;
    needsReset = true;
    tick();
  }, 400);
}

function stop() {
  if (timer) window.clearInterval(timer);
  timer = null;
  if (kickTimer) window.clearTimeout(kickTimer);
  kickTimer = null;
  if (resizeTimer) window.clearTimeout(resizeTimer);
  resizeTimer = null;
  if (mutTimer) window.clearTimeout(mutTimer);
  mutTimer = null;
  unwatch();
  heroToken += 1; // cancels any banner change still waiting
  if (boundWin) {
    try {
      boundWin.removeEventListener("resize", onResize);
    } catch (e) {
      /* window already gone */
    }
  }
  boundWin = null;
  if (boundDoc) {
    boundDoc.removeEventListener("vgp_onbuttondown", onGamepadButton, true);
    boundDoc.removeEventListener("vgp_onok", onOk, true);
    boundDoc.removeEventListener("focusin", kick, true);
    cleanDom(boundDoc);
    const rootStyle = boundDoc.documentElement.style;
    [].slice.call(rootStyle).forEach(function (name) {
      if (name.indexOf("--psh-") === 0) rootStyle.removeProperty(name);
    });
    const style = boundDoc.getElementById("psh-style");
    if (style) style.remove();
  }
  boundDoc = null;
  currentAppId = null;
}

/* ------------------------------------------------------------------ */
/* Updates                                                             */
/* ------------------------------------------------------------------ */

function newer(a, b) {
  const pa = String(a).split(".").map(Number);
  const pb = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

/* Reads the version published in the repo's package.json. */
function latestVersion() {
  return window
    .fetch(REPO_RAW + "package.json?t=" + Date.now(), { cache: "no-store" })
    .then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
    .then(function (pkg) {
      return String(pkg.version || "");
    });
}

/* Hands the zip to Decky's own installer, the same one "Install plugin
   from URL" uses. Decky shows its usual confirmation before installing. */
function installUpdate(version) {
  const url = REPO_RAW + "HeroHome.zip?v=" + encodeURIComponent(version);
  const backend = window.DeckyBackend;
  if (backend && typeof backend.call === "function") {
    return Promise.resolve(backend.call("utilities/install_plugin", url, PLUGIN_NAME, version));
  }
  const loader = window.DeckyPluginLoader;
  if (loader && typeof loader.callServerMethod === "function") {
    return Promise.resolve(
      loader.callServerMethod("install_plugin", { artifact: url, name: PLUGIN_NAME, version: version })
    );
  }
  return Promise.reject(new Error("Decky's installer is not reachable from this plugin."));
}

function Updates() {
  const st = React.useState({ phase: "idle", latest: "", error: "" });
  const u = st[0];
  const setU = st[1];

  const check = function () {
    setU({ phase: "checking", latest: "", error: "" });
    latestVersion()
      .then(function (v) {
        setU({ phase: newer(v, VERSION) ? "available" : "current", latest: v, error: "" });
      })
      .catch(function (e) {
        setU({ phase: "error", latest: "", error: String((e && e.message) || e) });
      });
  };

  React.useEffect(check, []);

  const install = function () {
    const target = u.latest;
    setU({ phase: "installing", latest: target, error: "" });
    installUpdate(target)
      .then(function () {
        setU({ phase: "sent", latest: target, error: "" });
      })
      .catch(function (e) {
        setU({ phase: "error", latest: target, error: String((e && e.message) || e) });
      });
  };

  let status = "Installed: v" + VERSION;
  if (u.phase === "checking") status = "Checking for updates…";
  if (u.phase === "current") status = "v" + VERSION + " is the latest version.";
  if (u.phase === "available") status = "v" + u.latest + " is available (installed: v" + VERSION + ").";
  if (u.phase === "installing") status = "Starting the install of v" + u.latest + "…";
  if (u.phase === "sent") status = "Confirm the install in Decky's prompt to finish updating.";
  if (u.phase === "error") status = "Update check failed: " + u.error;

  const canInstall = u.phase === "available" && DFL.ButtonItem;
  return h(
    DFL.PanelSection,
    { title: "Updates" },
    h(DFL.PanelSectionRow, null, h("div", { style: { fontSize: "0.9em", opacity: 0.85 } }, status)),
    DFL.ButtonItem
      ? h(
          DFL.PanelSectionRow,
          null,
          h(
            DFL.ButtonItem,
            {
              layout: "below",
              disabled: u.phase === "checking" || u.phase === "installing",
              onClick: canInstall ? install : check,
            },
            canInstall ? "Update to v" + u.latest : "Check for updates"
          )
        )
      : null
  );
}

/* ------------------------------------------------------------------ */
/* Quick Access settings                                               */
/* ------------------------------------------------------------------ */

function Settings() {
  const state = React.useState(settings);
  const s = state[0];
  const set = function (patch, redraw) {
    saveSettings(patch, redraw);
    state[1](Object.assign({}, settings));
  };
  const row = function (child) {
    return h(DFL.PanelSectionRow, null, child);
  };
  const toggle = function (key, label, description, redraw) {
    return row(
      h(DFL.ToggleField, {
        label: label,
        description: description,
        checked: !!s[key],
        onChange: function (v) {
          const patch = {};
          patch[key] = v;
          set(patch, redraw);
        },
      })
    );
  };
  const slider = function (key, label, min, max, step, suffix, description) {
    return row(
      h(DFL.SliderField, {
        label: label,
        description: description,
        value: s[key],
        min: min,
        max: max,
        step: step,
        showValue: true,
        valueSuffix: suffix,
        onChange: function (v) {
          const patch = {};
          patch[key] = v;
          set(patch, false);
        },
      })
    );
  };

  const dropdown = function (key, label, options, redraw) {
    if (!DFL.DropdownItem) return null;
    return row(
      h(DFL.DropdownItem, {
        label: label,
        rgOptions: options.map(function (m) {
          return { data: m[0], label: m[1] };
        }),
        selectedOption: s[key],
        onChange: function (opt) {
          const patch = {};
          patch[key] = opt.data;
          set(patch, redraw);
        },
      })
    );
  };

  const blend = DFL.DropdownItem
    ? row(
        h(DFL.DropdownItem, {
          label: "Blend mode",
          description: "How the art mixes with the theme's backdrop color.",
          rgOptions: BLEND_MODES.map(function (m) {
            return { data: m[0], label: m[1] };
          }),
          selectedOption: s.artBlend,
          onChange: function (opt) {
            set({ artBlend: opt.data }, false);
          },
        })
      )
    : null;

  const reset = DFL.ButtonItem
    ? row(
        h(
          DFL.ButtonItem,
          {
            layout: "below",
            onClick: function () {
              const patch = {};
              ART_KEYS.forEach(function (k) {
                patch[k] = DEFAULTS[k];
              });
              set(patch, false);
            },
          },
          "Reset banner art"
        )
      )
    : null;

  return h(
    React.Fragment,
    null,
    h(
      DFL.PanelSection,
      { title: "Home layout" },
      toggle("enabled", "Use console-style Home", undefined, true),
      slider("scale", "Carousel size", 35, 100, 5, "%"),
      slider("panelScale", "Logo and info size", 60, 180, 5, "%"),
      dropdown("launchBtn", "Quick launch", LAUNCH_MODES, false),
      toggle("stayHome", "Stay on Home when launching", "Steps back to Home if Steam opens the game's page during launch.", false),
      toggle("showHint", "Show the X hint in the footer", "Adds it beside Steam's own control hints.", false)
    ),
    h(
      DFL.PanelSection,
      { title: "Steam Big Art Mode" },
      dropdown("bigArt", "Work with Big Art Mode", BIG_ART_MODES, true),
      row(
        h(
          "div",
          { style: { fontSize: "0.9em", opacity: 0.85 } },
          s.bigArt === "auto"
            ? probeBigArt() === null
              ? "Auto-detect could not find Steam's setting. Choose On or Off."
              : "Detected: Big Art Mode is " + (probeBigArt() ? "on" : "off") + "."
            : "With Big Art on, Steam draws the art and carousel; carousel size and banner settings are not used."
        )
      ),
      slider("bigArtBottom", "Space kept for the carousel", 0, 70, 1, "%", "How far up from the bottom the logo and achievements stay in Big Art Mode."),
      slider("bigRowDX", "Carousel shift: horizontal", -50, 50, 1, "%"),
      slider("bigRowDY", "Carousel shift: vertical", -80, 20, 1, "%", "Negative values move the game row up."),
      slider("bigRowScale", "Carousel size", 50, 150, 5, "%", "Grows and shrinks from the row's bottom-left corner."),
      slider("bigArtX", "Art focus: horizontal", 0, 100, 1, "%", "Which part of the picture stays in view when it is cropped or zoomed."),
      slider("bigArtY", "Art focus: vertical", 0, 100, 1, "%"),
      slider("bigArtZoom", "Art zoom", 30, 250, 5, "%", "Below 100% shows more of the picture; the area around it shows Steam's background."),
      slider("bigArtDX", "Art shift: horizontal", -50, 50, 1, "%", "Slides the whole picture. Large shifts can expose its edge."),
      slider("bigArtDY", "Art shift: vertical", -50, 50, 1, "%"),
      slider("bigArtFade", "Bottom fade: length", 0, 100, 1, "%", "How much of the picture's height the fade covers."),
      slider("bigArtFadePos", "Bottom fade: position", 0, 90, 1, "%", "Raises the point where the picture has fully faded out."),
      DFL.ButtonItem
        ? row(
            h(
              DFL.ButtonItem,
              {
                layout: "below",
                onClick: function () {
                  const patch = {};
                  BIG_ART_KEYS.forEach(function (k) {
                    patch[k] = DEFAULTS[k];
                  });
                  set(patch, false);
                },
              },
              "Reset Big Art art and carousel"
            )
          )
        : null
    ),
    h(
      DFL.PanelSection,
      { title: "Logo" },
      toggle("showLogo", "Show game logo", "Falls back to the game's name if no logo is found.", true),
      dropdown("logoPos", "Position", LOGO_POSITIONS, true),
      slider("logoX", "Horizontal offset", -50, 50, 1, "%", "Nudges the logo left or right from its position."),
      slider("logoY", "Vertical offset", -50, 50, 1, "%", "Nudges the logo up or down from its position."),
      slider("logoScale", "Size", 50, 250, 5, "%"),
      DFL.ButtonItem
        ? row(
            h(
              DFL.ButtonItem,
              {
                layout: "below",
                description: "Use after changing a game's logo or banner. Also happens each time you return to Home.",
                onClick: function () {
                  refreshArtwork();
                  tick();
                },
              },
              "Reload artwork"
            )
          )
        : null
    ),
    h(
      DFL.PanelSection,
      { title: "Achievements" },
      toggle("showAchievements", "Show achievements", undefined, true),
      dropdown("achPosition", "Position", ACH_POSITIONS, true),
      dropdown("achLayout", "Layout", ACH_LAYOUTS, true),
      row(
        h(DFL.SliderField, {
          label: "Recent unlocks shown",
          value: s.achCount,
          min: 0,
          max: 6,
          step: 1,
          showValue: true,
          onChange: function (v) {
            set({ achCount: v }, true);
          },
        })
      ),
      toggle("achProgress", "Show progress card", "The \"12 of 40\" summary with a progress bar.", true),
      slider("achScale", "Size", 60, 180, 5, "%")
    ),
    h(
      DFL.PanelSection,
      { title: "Banner art" },
      toggle("showArt", "Show banner art", undefined, false),
      dropdown("artFx", "Transition", ART_FX, false),
      slider("artDur", "Transition length", 0, 2000, 50, " ms"),
      slider("artDelay", "Delay before switching", 0, 600, 50, " ms", "Higher values skip the banners of games you scroll straight past."),
      toggle("logoFade", "Animate logo and achievements too", "Uses the same transition as the banner.", false),
      slider("artSize", "Size", 100, 300, 5, "%", "100% shows the banner's full width. Larger sizes crop the sides."),
      slider("artX", "Horizontal position", 0, 100, 1, "%"),
      slider("artY", "Vertical position", 0, 100, 1, "%"),
      slider("artOpacity", "Opacity", 0, 100, 5, "%"),
      blend,
      slider("artBlur", "Blur", 0, 60, 2, "px"),
      slider("artDim", "Darken", 0, 90, 5, "%"),
      slider("artShade", "Left shade", 0, 100, 5, "%", "Darkens the left side so the logo stays readable."),
      slider("artFadeTop", "Top fade", 0, 100, 5, "%", "Softens the banner's top edge when it sits below the top of the screen."),
      slider("artFade", "Bottom fade", 0, 100, 5, "%"),
      slider("artFadeSides", "Side fade", 0, 50, 5, "%", "Softens the banner's left and right edges."),
      slider("artRound", "Rounded vignette", 0, 100, 5, "%", "Rounds the fade off at the corners. 100% is a full oval."),
      slider("artSoft", "Vignette softness", 0, 100, 5, "%", "How gradual the rounded edge is."),
      reset
    ),
    h(Updates),
    h(
      DFL.PanelSection,
      { title: "Troubleshooting" },
      DFL.ButtonItem
        ? row(
            h(
              DFL.ButtonItem,
              {
                layout: "below",
                description: "Rebuilds the Home layout if it ever ends up in the wrong place.",
                onClick: function () {
                  needsReset = true;
                  refreshArtwork();
                  tick();
                },
              },
              "Reset Home layout"
            )
          )
        : null,
      row(
        h(
          "div",
          { style: { fontSize: "0.85em", opacity: 0.85, lineHeight: 1.5 } },
          h("div", null, "Version: " + VERSION),
          h("div", null, "Game row: " + status.carousel),
          h("div", null, "Mode: " + (status.mode || "not running")),
          h("div", null, "Game: " + (status.game || "none")),
          h("div", null, "Logo and achievements: " + (status.info || "not running")),
          h("div", null, "Menu dim: " + (status.dim || "not checked")),
          h("div", null, "Logo file: " + (function () {
            const hit = logoCache.get(currentAppId);
            return hit ? (hit.url ? "found" : "none found") : "not looked up";
          })())
        )
      ),
      toggle("debug", "Log to console", "For troubleshooting through the CEF debugger.", false)
    )
  );
}

function Icon() {
  return h(
    "svg",
    { viewBox: "0 0 24 24", width: "1em", height: "1em", fill: "currentColor" },
    h("path", { d: "M3 5h18v9H3zM3 16h4v3H3zM9 16h4v3H9zM15 16h4v3h-4z" })
  );
}

export default function definePlugin() {
  start();
  return {
    name: "Hero Home",
    title: h("div", { className: DFL.staticClasses ? DFL.staticClasses.Title : undefined }, "Hero Home"),
    titleView: h("div", null, "Hero Home"),
    content: h(Settings),
    icon: h(Icon),
    onDismount: function () {
      stop();
    },
  };
}
