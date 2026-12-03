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

const SETTINGS_KEY = "herohome-settings";
const DEFAULTS = {
  enabled: true,
  scale: 55, // carousel size, percent of stock
  showLogo: true,
  showAchievements: true,
  xToPlay: true,
  debug: false,
};

const ASSET_RE = /\/(?:assets|customimages|apps)\/(\d+)[\/_p.]/;
const ACH_CACHE_MS = 5 * 60 * 1000;
const NON_STEAM_APP_TYPE = 1073741824;

let settings = loadSettings();
let timer = null;
let boundDoc = null;
let currentAppId = null;
let renderToken = 0;
const achCache = new Map();
const logoCache = new Map();

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

function loadSettings() {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    return Object.assign({}, DEFAULTS, raw ? JSON.parse(raw) : {});
  } catch (e) {
    return Object.assign({}, DEFAULTS);
  }
}

function saveSettings(patch) {
  settings = Object.assign({}, settings, patch);
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (e) {
    /* storage unavailable: settings last until restart */
  }
  currentAppId = null; // force a redraw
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
function onHome(win) {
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
  if (!path) return null;
  if (/\/library\/home/.test(path)) return true;
  if (/\/(library|steamweb|settings|store|media|downloads|friends|zoo)/.test(path)) {
    return false;
  }
  return null;
}

function appIdFromImg(img) {
  const m = ASSET_RE.exec(img.currentSrc || img.src || "");
  return m ? Number(m[1]) : null;
}

function gameImgs(root) {
  return [].filter.call(root.querySelectorAll("img"), function (img) {
    return appIdFromImg(img) !== null && !img.closest("[data-psh='panel']");
  });
}

/* The carousel is the closest ancestor of the first game image that
   holds at least three game images. */
function findRow(doc) {
  const tagged = doc.querySelector("[data-psh='row']");
  if (tagged && tagged.isConnected && gameImgs(tagged).length >= 2) return tagged;
  if (tagged) tagged.removeAttribute("data-psh");

  const imgs = gameImgs(doc.body);
  if (!imgs.length) return null;
  let el = imgs[0].parentElement;
  while (el && el !== doc.body) {
    if (gameImgs(el).length >= 3) {
      el.setAttribute("data-psh", "row");
      log("carousel found", el);
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

/* Climb from the carousel to the block that wraps only the carousel,
   so the panel can sit directly beneath it. */
function findAnchor(row, win) {
  const count = gameImgs(row).length;
  let el = row;
  while (
    el.parentElement &&
    el.parentElement !== row.ownerDocument.body &&
    gameImgs(el.parentElement).length === count &&
    el.parentElement.clientHeight < win.innerHeight * 0.9
  ) {
    el = el.parentElement;
  }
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

function logoCandidates(appId, win) {
  const urls = [];
  const ov = overview(appId);
  const store = window.appStore;
  if (ov && store) {
    ["GetCustomLogoImageURLs", "GetLogoImageURLs", "GetCachedLogoImageURLs"].forEach(
      function (name) {
        try {
          if (typeof store[name] === "function") {
            const out = store[name](ov);
            [].concat(out || []).forEach(function (u) {
              if (typeof u === "string" && u) urls.push(u);
            });
          }
        } catch (e) {
          /* method exists but rejected our call: skip */
        }
      }
    );
  }
  let origin = "https://steamloopback.host";
  try {
    if (/^https?:/.test(win.location.origin)) origin = win.location.origin;
  } catch (e) {
    /* keep default */
  }
  urls.push(origin + "/assets/" + appId + "/logo.png");
  urls.push(
    "https://shared.steamstatic.com/store_item_assets/steam/apps/" + appId + "/logo.png"
  );
  urls.push("https://cdn.cloudflare.steamstatic.com/steam/apps/" + appId + "/logo.png");
  return urls;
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
      const data = { total: list.length, done: unlocked.length, recent: unlocked.slice(0, 3) };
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
  try {
    window.SteamClient.Apps.RunGame(String(gameId), "", -1, 100);
  } catch (e) {
    console.error("[HeroHome] could not launch", e);
  }
}

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */

const CSS = `
html.psh-on [data-psh="row"] {
  zoom: var(--psh-scale, 0.55);
}

[data-psh="panel"] {
  --psh-accent: var(--cw-accent, #6cc4ff);
  --psh-glass: var(--cw-glass-3, rgba(160, 185, 215, 0.22));
  --psh-rim: var(--cw-rim, inset 0 1px 0 rgba(255, 255, 255, 0.35));
  --psh-sheen: var(--cw-sheen, linear-gradient(135deg, rgba(255,255,255,.18), rgba(255,255,255,0) 60%));
  --psh-blur: var(--cw-backdrop, blur(22px) saturate(170%));
  box-sizing: border-box;
  min-height: 46vh;
  padding: 3vh 2.8vw 4vh;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 2.2vh;
  color: #f4f8fc;
  font-family: inherit;
}

[data-psh="panel"][hidden] {
  display: none;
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

.psh-actions {
  display: flex;
  align-items: center;
  gap: 1.4vw;
}

.psh-play {
  appearance: none;
  border: none;
  cursor: pointer;
  min-width: 15vw;
  min-height: 48px;
  padding: 1.5vh 3vw;
  border-radius: 999px;
  font: inherit;
  font-size: 2.5vh;
  font-weight: 700;
  color: #fff;
  background: var(--psh-sheen),
    color-mix(in srgb, var(--psh-accent) 62%, transparent);
  -webkit-backdrop-filter: var(--psh-blur);
  backdrop-filter: var(--psh-blur);
  box-shadow: var(--psh-rim), 0 10px 28px rgba(0, 0, 0, 0.35);
  transition: transform 120ms ease-out;
}

.psh-play:hover {
  transform: scale(1.03);
}

.psh-play:active {
  transform: scale(0.97);
}

.psh-hint {
  font-size: 1.9vh;
  opacity: 0.75;
}

.psh-hint b {
  display: inline-grid;
  place-items: center;
  width: 2.8vh;
  height: 2.8vh;
  margin-right: 0.5vw;
  border-radius: 50%;
  font-size: 1.6vh;
  background: var(--psh-glass);
  box-shadow: var(--psh-rim);
}

.psh-ach {
  display: flex;
  align-items: stretch;
  gap: 1vw;
  flex-wrap: wrap;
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
  .psh-play {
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

function ensurePanel(doc, anchor) {
  let panel = doc.querySelector("[data-psh='panel']");
  if (panel && panel.previousElementSibling !== anchor) {
    panel.remove();
    panel = null;
  }
  if (!panel) {
    panel = el(doc, "div");
    panel.setAttribute("data-psh", "panel");
    anchor.after(panel);
    currentAppId = null;
    log("panel inserted after", anchor);
  }
  return panel;
}

function renderPanel(doc, win, panel, appId) {
  const token = ++renderToken;
  const ov = overview(appId);
  const name = (ov && ov.display_name) || "";
  panel.textContent = "";

  /* Logo, falling back to the game's name */
  const title = el(doc, "h2", "psh-title", name);
  panel.appendChild(title);
  if (settings.showLogo) {
    const urls = logoCache.has(appId) ? [logoCache.get(appId)] : logoCandidates(appId, win);
    const img = el(doc, "img", "psh-logo");
    img.alt = name;
    let i = 0;
    img.onload = function () {
      if (token !== renderToken) return;
      logoCache.set(appId, urls[i]);
      title.replaceWith(img);
    };
    img.onerror = function () {
      i += 1;
      if (i < urls.length) img.src = urls[i];
    };
    if (urls.length) img.src = urls[0];
  }

  /* Play */
  const actions = el(doc, "div", "psh-actions");
  const play = el(doc, "button", "psh-play", "Play");
  play.type = "button";
  play.setAttribute("aria-label", name ? "Play " + name : "Play");
  play.addEventListener("click", function () {
    launch(appId);
  });
  actions.appendChild(play);
  if (settings.xToPlay) {
    const hint = el(doc, "span", "psh-hint");
    hint.appendChild(el(doc, "b", null, "X"));
    hint.appendChild(doc.createTextNode("Play now"));
    actions.appendChild(hint);
  }
  panel.appendChild(actions);

  /* Achievements */
  if (settings.showAchievements) {
    const strip = el(doc, "div", "psh-ach");
    panel.appendChild(strip);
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
      strip.appendChild(prog);

      data.recent.forEach(function (a) {
        const card = el(doc, "div", "psh-card");
        const src = achievementIcon(appId, a);
        if (src) {
          const icon = el(doc, "img");
          icon.alt = "";
          icon.src = src;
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
/* Controller: X launches the focused game                             */
/* ------------------------------------------------------------------ */

function onGamepadButton(ev) {
  if (!settings.enabled || !settings.xToPlay || !currentAppId) return;
  const secondary =
    DFL.GamepadButton && typeof DFL.GamepadButton.SECONDARY === "number"
      ? DFL.GamepadButton.SECONDARY
      : 3;
  if (!ev.detail || ev.detail.button !== secondary) return;
  const row = ev.target && ev.target.closest && ev.target.closest("[data-psh='row']");
  if (!row) return;
  ev.stopPropagation();
  ev.preventDefault();
  launch(currentAppId);
}

/* ------------------------------------------------------------------ */
/* Main loop                                                           */
/* ------------------------------------------------------------------ */

function teardown(doc) {
  if (!doc) return;
  doc.documentElement.classList.remove("psh-on");
  const panel = doc.querySelector("[data-psh='panel']");
  if (panel) panel.hidden = true;
}

function tick() {
  let win;
  try {
    win = getWindow();
    if (!win) return;
    const doc = win.document;

    if (boundDoc !== doc) {
      if (boundDoc) boundDoc.removeEventListener("vgp_onbuttondown", onGamepadButton, true);
      doc.addEventListener("vgp_onbuttondown", onGamepadButton, true);
      boundDoc = doc;
    }

    const home = onHome(win);
    if (!settings.enabled || home === false) {
      teardown(doc);
      return;
    }

    const row = findRow(doc);
    if (!row) {
      teardown(doc);
      return;
    }

    ensureStyle(doc);
    doc.documentElement.classList.add("psh-on");
    doc.documentElement.style.setProperty("--psh-scale", String(settings.scale / 100));

    const panel = ensurePanel(doc, findAnchor(row, win));
    const appId = focusedAppId(row) || currentAppId || appIdFromImg(gameImgs(row)[0]);
    if (!appId) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    if (appId !== currentAppId) {
      currentAppId = appId;
      renderPanel(doc, win, panel, appId);
    }
  } catch (e) {
    if (settings.debug) console.error("[HeroHome] tick failed", e);
  }
}

function start() {
  stop();
  timer = window.setInterval(tick, 300);
  tick();
}

function stop() {
  if (timer) window.clearInterval(timer);
  timer = null;
  if (boundDoc) {
    boundDoc.removeEventListener("vgp_onbuttondown", onGamepadButton, true);
    boundDoc.documentElement.classList.remove("psh-on");
    boundDoc.documentElement.style.removeProperty("--psh-scale");
    [].forEach.call(boundDoc.querySelectorAll("[data-psh='panel'], #psh-style"), function (n) {
      n.remove();
    });
    [].forEach.call(boundDoc.querySelectorAll("[data-psh]"), function (n) {
      n.removeAttribute("data-psh");
    });
  }
  boundDoc = null;
  currentAppId = null;
}

/* ------------------------------------------------------------------ */
/* Quick Access settings                                               */
/* ------------------------------------------------------------------ */

function Settings() {
  const state = React.useState(settings);
  const s = state[0];
  const set = function (patch) {
    saveSettings(patch);
    state[1](Object.assign({}, settings));
  };
  const toggle = function (key, label, description) {
    return h(
      DFL.PanelSectionRow,
      null,
      h(DFL.ToggleField, {
        label: label,
        description: description,
        checked: !!s[key],
        onChange: function (v) {
          const patch = {};
          patch[key] = v;
          set(patch);
        },
      })
    );
  };
  return h(
    DFL.PanelSection,
    { title: "Home layout" },
    toggle("enabled", "Use console-style Home"),
    h(
      DFL.PanelSectionRow,
      null,
      h(DFL.SliderField, {
        label: "Carousel size",
        value: s.scale,
        min: 35,
        max: 100,
        step: 5,
        showValue: true,
        valueSuffix: "%",
        onChange: function (v) {
          set({ scale: v });
        },
      })
    ),
    toggle("showLogo", "Show game logo", "Falls back to the game's name if no logo is found."),
    toggle("showAchievements", "Show recent achievements"),
    toggle("xToPlay", "Press X to play", "Launches the focused game straight from Home."),
    toggle("debug", "Log to console", "For troubleshooting through the CEF debugger.")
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
