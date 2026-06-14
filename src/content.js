// Reload button for the YouTube player (watch + Shorts) — reloads the player, not the page.
(() => {
  "use strict";

  const LOG = "[yt-player-reset]";
  const BTN_CLASS = "ytpr-reset-button";
  const ICON_WRAP_CLASS = "ytpr-reset-button-icon";
  const ICON_CLASS = "ytpr-icon";
  const SPIN_CLASS = "ytpr-spin";
  const ERROR_CLASS = "ytp-error";
  const SVG_NS = "http://www.w3.org/2000/svg";

  const SYNC_RETRY_MS = 250;  // poll interval while waiting for controls to render
  const SYNC_MAX_TRIES = 20;  // stop retrying ~5s after a navigation
  const SPIN_MAX_MS = 15000;  // safety cap so the icon never spins forever

  // Material "refresh" glyph, drawn in a 24x24 viewBox like YouTube's control icons.
  const RELOAD_PATH =
    "M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 " +
    "6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 " +
    "4.22 1.78L13 11h7V4l-2.35 2.35z";

  const api = globalThis.browser ?? globalThis.chrome ?? null;

  const DEFAULTS = {
    autoReload: true,
    maxRetries: 3,
    retryBaseDelayMs: 1500,
    resumeMode: "resume" // "resume" | "restart"
  };
  // Fixed shape, mutated in place to stay monomorphic.
  const settings = { ...DEFAULTS };

  // Call a page method that may be missing or throw.
  const safeCall = (fn) => {
    try { return fn(); } catch { return undefined; }
  };

  // ------------------------------------------------------------------ settings
  async function loadSettings() {
    if (!api?.storage?.local) return;
    try {
      Object.assign(settings, await api.storage.local.get(DEFAULTS));
    } catch (err) {
      console.warn(LOG, "could not load settings; using defaults", err);
    }
  }

  api?.storage?.onChanged?.addListener((changes, area) => {
    if (area !== "local") return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (Object.hasOwn(DEFAULTS, key)) settings[key] = newValue;
    }
  });

  // -------------------------------------------------------------- icon + button
  // Build the icon via DOM (innerHTML trips the AMO linter).
  function makeIcon() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", ICON_CLASS);
    svg.setAttribute("height", "24");
    svg.setAttribute("width", "24");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");

    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", RELOAD_PATH);
    path.setAttribute("fill", "white");

    svg.append(path);
    return svg;
  }

  // icon -> stop callback for the active spin (lets a re-click restart cleanly).
  const spinStops = new WeakMap();

  // Spin the icon until playback resumes (the video's `playing` event), capped for safety.
  function spinUntilReady(btn, el) {
    const icon = btn?.querySelector(`.${ICON_CLASS}`);
    if (!icon) return;

    spinStops.get(icon)?.(); // cancel any in-progress spin
    icon.classList.add(SPIN_CLASS);

    const video = el?.querySelector("video");
    const stop = () => {
      spinStops.delete(icon);
      clearTimeout(safety);
      video?.removeEventListener("playing", stop);
      icon.classList.remove(SPIN_CLASS);
    };
    const safety = setTimeout(stop, SPIN_MAX_MS);

    if (video) video.addEventListener("playing", stop, { once: true });
    else stop(); // no video element — don't spin with nothing to wait on

    spinStops.set(icon, stop);
  }

  function buildButton(...extraClasses) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.classList.add(BTN_CLASS, ...extraClasses);
    btn.setAttribute("aria-label", "Reload player");
    btn.setAttribute("title", "Reload player");

    const iconWrap = document.createElement("div");
    iconWrap.className = ICON_WRAP_CLASS;
    iconWrap.append(makeIcon());
    btn.append(iconWrap);

    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const el = getPlayerEl();
      if (reloadPlayer(el)) spinUntilReady(btn, el);
    });
    return btn;
  }

  // --------------------------------------------------------------- player core
  // Player methods live on the page object (Firefox Xray boundary).
  const playerApi = (el) => el?.wrappedJSObject ?? el;

  // Prefer the visible player — Shorts keeps a hidden #movie_player around too.
  const isVisible = (el) => el != null && (el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null);
  const getPlayerEl = () => {
    const els = ["movie_player", "shorts-player"]
      .map((id) => document.getElementById(id))
      .filter(Boolean);
    return els.find(isVisible) ?? els[0] ?? null;
  };

  function currentVideoId(p) {
    try {
      return p?.getVideoData?.()?.video_id ?? null;
    } catch {
      return null;
    }
  }

  // Reload only the player, keeping position (unless restart) and rate.
  function reloadPlayer(el = getPlayerEl()) {
    if (!el) return false;

    const p = playerApi(el);
    const id = currentVideoId(p);
    if (!id) {
      console.warn(LOG, "no video id available; cannot reload player");
      return false;
    }

    const duration = safeCall(() => p.getDuration?.()) ?? NaN;
    const live = !Number.isFinite(duration) || duration <= 0;
    const time = (settings.resumeMode === "resume" && !live)
      ? safeCall(() => p.getCurrentTime?.()) ?? 0
      : 0;
    const rate = safeCall(() => p.getPlaybackRate?.()) ?? null;

    try {
      // Primitives only — safe across the Xray membrane.
      if (live) p.loadVideoById(id);
      else p.loadVideoById(id, time);
    } catch (err) {
      console.warn(LOG, "loadVideoById failed", err);
      return false;
    }

    if (rate != null) safeCall(() => p.setPlaybackRate(rate));
    console.info(LOG, "player reloaded", { id, time: live ? "live" : time });
    return true;
  }

  // ----------------------------------------------------------------- injection
  // Each injector returns false while its target control row is missing (still
  // rendering), so sync() keeps retrying; true once the button is in place.

  // Watch: insert into the player chrome, just left of the settings gear.
  function injectWatchButton() {
    const controls = document.getElementById("movie_player")?.querySelector(".ytp-right-controls");
    if (!controls) return false;
    if (!controls.querySelector(`.${BTN_CLASS}`)) {
      const gear = controls.querySelector(".ytp-settings-button");
      const btn = buildButton("ytp-button");
      if (gear?.parentElement) gear.parentElement.insertBefore(btn, gear);
      else controls.append(btn);
    }
    return true;
  }

  // Shorts: insert into the visible short's top control row, left of the CC button.
  function injectShortsButton() {
    const row = [...document.querySelectorAll("ytd-shorts-player-controls #right-controls")].find(isVisible);
    if (!row) return false;
    if (!row.querySelector(`.${BTN_CLASS}`)) {
      const wrap = document.createElement("div");
      wrap.className = "ytpr-shorts-control";
      wrap.append(buildButton());

      const cc = row.querySelector("#closed-captioning-button-container");
      if (cc) row.insertBefore(wrap, cc);
      else row.prepend(wrap);
    }
    return true;
  }

  function ensureButtons() {
    try {
      const { pathname } = location;
      if (pathname.startsWith("/watch")) return injectWatchButton();
      if (pathname.startsWith("/shorts")) return injectShortsButton();
      return true; // not a player page — nothing to wait for
    } catch (err) {
      console.warn(LOG, "ensureButtons error", err);
      return true;
    }
  }

  // ----------------------------------------------------- auto-reload on error
  const retryByVideo = new Map(); // videoId -> attempts used
  let pendingReload = 0;

  const playerErrored = (player) =>
    !!player && (player.classList.contains(ERROR_CLASS) || player.querySelector(`.${ERROR_CLASS}`) != null);

  function handleErrorState(player) {
    if (!settings.autoReload || pendingReload) return;

    const id = currentVideoId(playerApi(player)) ?? "_unknown_";
    const used = retryByVideo.get(id) ?? 0;
    const max = settings.maxRetries || 0;
    if (used >= max) {
      console.info(LOG, `auto-reload gave up after ${used} attempt(s); use the button to retry manually`);
      return;
    }

    const delay = (settings.retryBaseDelayMs || 1500) * 2 ** used;
    retryByVideo.set(id, used + 1);
    console.info(LOG, `auto-reload attempt ${used + 1}/${max} in ${delay}ms`);
    pendingReload = setTimeout(() => {
      pendingReload = 0;
      const el = getPlayerEl();
      if (playerErrored(el)) reloadPlayer(el);
    }, delay);
  }

  // Watch the player root's class for the ytp-error toggle.
  let playerObserver = null;
  let observedPlayer = null;
  let wasErrored = false;

  function watchPlayer() {
    const player = getPlayerEl();
    if (!player || player === observedPlayer) return;

    playerObserver?.disconnect();
    observedPlayer = player;
    wasErrored = playerErrored(player);

    playerObserver = new MutationObserver(() => {
      const errored = playerErrored(player);
      if (errored === wasErrored) return;
      wasErrored = errored;

      if (errored) {
        handleErrorState(player);
      } else {
        // Recovered — reset this video's retry count.
        retryByVideo.delete(currentVideoId(playerApi(player)) ?? "_unknown_");
      }
    });
    playerObserver.observe(player, { attributes: true, attributeFilter: ["class"] });
  }

  // ---------------------------------------------------------------- lifecycle
  // Add the button + (re)attach the error observer. Controls render asynchronously
  // after a navigation, so retry until ensureButtons() reports ready, then stop —
  // no always-on document observer.
  let syncTimer = 0;
  function sync() {
    clearTimeout(syncTimer);
    let tries = 0;
    const tick = () => {
      const ready = ensureButtons();
      watchPlayer();
      if (!ready && tries++ < SYNC_MAX_TRIES) syncTimer = setTimeout(tick, SYNC_RETRY_MS);
    };
    tick();
  }

  function onNavigate() {
    retryByVideo.clear();
    clearTimeout(pendingReload);
    pendingReload = 0;
    sync();
  }

  async function init() {
    await loadSettings();

    // YouTube is a SPA: navigations (switching videos, scrolling Shorts) fire
    // yt-navigate-finish; entering/leaving fullscreen can rebuild the control bar.
    window.addEventListener("yt-navigate-finish", onNavigate, true);
    document.addEventListener("fullscreenchange", sync);

    sync();
  }

  init();
})();
