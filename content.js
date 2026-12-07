// YouTube Playlist Sorter v5.5 — WeakMap Cache, Fast 2000+ Video Load, Bulletproof SPA & YouTube 2026 DOM
(function () {
  "use strict";

  const CONFIG = {
    scrollDelay: 1000,
    maxScrollAttempts: 400,
    reorderInterval: 2500,
  };

  const STORAGE_KEY_PREFIX = "yt_playlist_sort_";
  const PANEL_POS_KEY = "yt_sorter_pos";
  const PANEL_THEME_KEY = "yt_sorter_theme";
  const AUTOLOAD_KEY = "yt_sorter_autoload";

  const safeStorage = {
    get: (k, cb) => {
      if (typeof chrome !== "undefined" && chrome?.runtime?.id) {
        try {
          chrome.storage.local.get(k, (res) => {
            if (chrome.runtime?.lastError) cb({});
            else cb(res || {});
          });
          return;
        } catch (e) {}
      }
      cb({});
    },
    set: (i, cb) => {
      if (typeof chrome !== "undefined" && chrome?.runtime?.id) {
        try {
          chrome.storage.local.set(i, () => {
            if (cb) cb();
          });
          return;
        } catch (e) {}
      }
      if (cb) cb();
    },
    remove: (k, cb) => {
      if (typeof chrome !== "undefined" && chrome?.runtime?.id) {
        try {
          chrome.storage.local.remove(k, () => {
            if (cb) cb();
          });
          return;
        } catch (e) {}
      }
      if (cb) cb();
    },
  };

  const State = {
    lastPlaylistId: null,
    applied: false,
    sorting: false,
    orderMap: null,
    reorderTimer: null,
    pageType: null,
    activeSort: null, // 'asc' | 'desc' | 'title-asc' | 'title-desc' | 'random' | 'rev' | null
    history: [], // Pila de historial para Undo/Deshacer
    itemCount: 0,
    searchQuery: "",
    timeFilterSeconds: 0,
    autoLoadEnabled: false,
    autoLoading: false,
    cancelLoad: false,
  };

  const SELECTORS = {
    playlist: {
      container:
        "ytd-playlist-video-list-renderer #contents, ytd-two-column-browse-results-renderer #primary yt-item-section-renderer #contents, ytd-two-column-browse-results-renderer #primary ytd-item-section-renderer #contents",
      item: "ytd-playlist-video-renderer, yt-lockup-view-model",
      continuation: "ytd-continuation-item-renderer, yt-continuation-item-renderer",
      videoLink:
        "a#thumbnail, a#video-title, a.ytLockupMetadataViewModelTitle, a.ytLockupViewModelContentImage, a[href*='/watch?v='], a[href*='/shorts/']",
      title:
        "#video-title, span#video-title, a#video-title, yt-formatted-string#video-title, .ytLockupMetadataViewModelTitle, .yt-lockup-view-model__title, .yt-lockup-metadata-view-model-wiz__title, .yt-lockup-metadata-view-model__title, h3 a, h3",
      duration: [
        "ytd-thumbnail-overlay-time-status-renderer #text",
        "ytd-thumbnail-overlay-time-status-renderer span#text",
        "ytd-thumbnail-overlay-time-status-renderer .ytBadgeShapeText",
        "ytd-thumbnail-overlay-time-status-renderer .yt-badge-shape__text",
        "ytd-thumbnail-overlay-time-status-renderer span",
        "span.ytd-thumbnail-overlay-time-status-renderer",
        "yt-thumbnail-badge-view-model .ytBadgeShapeText",
        "yt-thumbnail-overlay-badge-view-model .ytBadgeShapeText",
        "badge-shape .ytBadgeShapeText",
        ".ytBadgeShapeText",
        "ytd-thumbnail .yt-badge-shape__text",
        "ytd-thumbnail .badge-shape-wiz__text",
        "yt-thumbnail-badge-view-model .yt-badge-shape__text",
        "yt-thumbnail-overlay-badge-view-model .yt-badge-shape__text",
        "badge-shape .yt-badge-shape__text",
        ".yt-badge-shape__text",
        ".badge-shape-wiz__text",
      ],
    },
    watch: {
      container: "ytd-playlist-panel-renderer #items",
      item: "ytd-playlist-panel-video-renderer, yt-lockup-view-model",
      continuation: "ytd-continuation-item-renderer, yt-continuation-item-renderer",
      videoLink:
        "a#wc-endpoint, a#thumbnail, a.ytLockupMetadataViewModelTitle, a[href*='/watch?v='], a[href*='/shorts/']",
      title:
        "#video-title, span#video-title, a#video-title, yt-formatted-string#video-title, .ytLockupMetadataViewModelTitle, .yt-lockup-view-model__title, .yt-lockup-metadata-view-model-wiz__title, .yt-lockup-metadata-view-model__title, h3 a, h3",
      duration: [
        "ytd-thumbnail-overlay-time-status-renderer #text",
        "ytd-thumbnail-overlay-time-status-renderer span#text",
        "ytd-thumbnail-overlay-time-status-renderer .ytBadgeShapeText",
        "ytd-thumbnail-overlay-time-status-renderer .yt-badge-shape__text",
        "ytd-thumbnail-overlay-time-status-renderer span",
        "span.ytd-thumbnail-overlay-time-status-renderer",
        "yt-thumbnail-badge-view-model .ytBadgeShapeText",
        "badge-shape .ytBadgeShapeText",
        ".ytBadgeShapeText",
        "ytd-thumbnail .yt-badge-shape__text",
        "ytd-thumbnail .badge-shape-wiz__text",
        "yt-thumbnail-badge-view-model .yt-badge-shape__text",
        "yt-thumbnail-overlay-badge-view-model .yt-badge-shape__text",
        "badge-shape .yt-badge-shape__text",
        ".yt-badge-shape__text",
        ".badge-shape-wiz__text",
      ],
    },
  };

  // ── Helpers ──────────────────────────────────────────────

  function getPageType() {
    if (location.pathname.includes("/playlist")) return "playlist";
    if (location.pathname.includes("/watch")) return "watch";
    return null;
  }

  function detectPlaylistChange() {
    const pid = new URLSearchParams(location.search).get("list");
    if (pid !== State.lastPlaylistId) {
      console.log(
        "[YT Sorter] Playlist changed:",
        State.lastPlaylistId,
        "→",
        pid,
      );
      State.lastPlaylistId = pid;
      State.applied = false;
      State.orderMap = null;
      State.activeSort = null;
      State.history = [];
      State.searchQuery = "";
      State.timeFilterSeconds = 0;
      if (State.reorderTimer) {
        clearInterval(State.reorderTimer);
        State.reorderTimer = null;
      }
    }
    return pid;
  }

  function parseDuration(t) {
    if (!t) return 0;
    const str = String(t).trim().toLowerCase();
    if (!str) return 0;

    // 1. Texto descriptivo ("12 minutes, 34 seconds", "1 hora, 5 minutos")
    if (
      /\b\d+\s*(?:hours?|horas?|minutes?|minutos?|seconds?|segundos?)\b/i.test(
        str,
      )
    ) {
      const h = str.match(/(\d+)\s*(?:hours?|horas?)\b/i)?.[1] || 0;
      const m = str.match(/(\d+)\s*(?:minutes?|minutos?)\b/i)?.[1] || 0;
      const s = str.match(/(\d+)\s*(?:seconds?|segundos?)\b/i)?.[1] || 0;
      return parseInt(h, 10) * 3600 + parseInt(m, 10) * 60 + parseInt(s, 10);
    }

    // 2. Formato reloj hh:mm:ss o mm:ss (requiere ":" para no confundir años, vistas o índices)
    const clockMatch = str.match(/\b(\d{1,3}):(\d{2})(?::(\d{2}))?\b/);
    if (clockMatch) {
      if (clockMatch[3] !== undefined) {
        return (
          parseInt(clockMatch[1], 10) * 3600 +
          parseInt(clockMatch[2], 10) * 60 +
          parseInt(clockMatch[3], 10)
        );
      }
      return parseInt(clockMatch[1], 10) * 60 + parseInt(clockMatch[2], 10);
    }

    return 0;
  }

  /** Parsea entradas tipo hh:mm:ss, mm:ss, "10m", "1h 30m", o número suelto en minutos */
  function parseTimeInput(input) {
    if (!input) return 0;
    const str = String(input).trim().toLowerCase();
    if (
      !str ||
      str === "00:00:00" ||
      str === "0:00:00" ||
      str === "00:00" ||
      str === "0:00"
    )
      return 0;

    if (str.includes(":")) {
      const parts = str.split(":").map((p) => parseInt(p.trim(), 10) || 0);
      if (parts.length === 3) {
        return parts[0] * 3600 + parts[1] * 60 + parts[2];
      } else if (parts.length === 2) {
        return parts[0] * 60 + parts[1];
      } else if (parts.length === 1) {
        return parts[0];
      }
    }

    if (/[hms]/.test(str)) {
      const h = parseInt(str.match(/(\d+)\s*h/)?.[1] || "0", 10);
      const m = parseInt(str.match(/(\d+)\s*m/)?.[1] || "0", 10);
      const s = parseInt(str.match(/(\d+)\s*s/)?.[1] || "0", 10);
      const total = h * 3600 + m * 60 + s;
      if (total > 0) return total;
    }

    const num = parseInt(str, 10);
    if (!isNaN(num) && num > 0) {
      return num * 60;
    }
    return 0;
  }

  function formatDuration(s) {
    if (!s) return "0:00";
    const h = Math.floor(s / 3600),
      m = Math.floor((s % 3600) / 60),
      sec = s % 60;
    if (h > 0) return `${h}h ${m.toString().padStart(2, "0")}m`;
    return `${m}:${sec.toString().padStart(2, "0")}`;
  }

  function formatHumanTime(s) {
    if (!s) return "0s";
    const h = Math.floor(s / 3600),
      m = Math.floor((s % 3600) / 60),
      sec = s % 60;
    if (h > 0) {
      return `${h}h ${m > 0 ? m + "m" : ""} ${sec > 0 ? sec + "s" : ""}`.trim();
    }
    return `${m}m ${sec > 0 ? sec + "s" : ""}`.trim();
  }

  function normalizeText(str) {
    if (!str) return "";
    return String(str)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  /** Safe DOM builder */
  function el(tag, attrs = {}, children = []) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "style" && typeof v === "object") {
        Object.assign(e.style, v);
      } else if (k === "dataset") {
        for (const [dk, dv] of Object.entries(v)) e.dataset[dk] = dv;
      } else {
        e[k] = v;
      }
    }
    if (tag === "button" && !attrs.type) e.type = "button";
    children.forEach((c) => {
      if (typeof c === "string") e.appendChild(document.createTextNode(c));
      else if (c) e.appendChild(c);
    });
    return e;
  }

  // ── Main Class ──────────────────────────────────────────

  class PlaylistSorter {
    constructor() {
      this.currentTheme = "dark";
      this.panelCollapsed = false;
      this.mutationObs = null;
      this.debounceTimer = null;
      this.searchDebounce = null;
      this.themeObs = null;
      this._lastUrl = location.href;
      this.dataCache = new WeakMap();
    }

    // ── Lifecycle ───────────────────────────────────────

    init() {
      console.log("[YT Sorter] v5.5 Initialized");

      const handleStartNav = () => {
        if (State.autoLoading) State.cancelLoad = true;
      };

      const handleNav = () => {
        this._lastUrl = location.href;
        State.applied = false;
        setTimeout(() => this.tick(), 60);
        setTimeout(() => this.tick(), 400);
      };

      window.addEventListener("yt-navigate-start", handleStartNav);
      window.addEventListener("yt-navigate-finish", handleNav);
      window.addEventListener("yt-page-data-updated", handleNav);
      window.addEventListener("popstate", handleNav);

      this.mutationObs = new MutationObserver(() => {
        if (location.href !== this._lastUrl) {
          this._lastUrl = location.href;
          State.applied = false;
        } else if (State.applied && document.getElementById("yt-sorter-panel")) {
          return;
        }
        clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => this.tick(), 300);
      });
      if (document.body) {
        this.mutationObs.observe(document.body, {
          childList: true,
          subtree: true,
        });
      }

      this.tick();
      setInterval(() => this.ensurePanelVisible(), 1500);

      this.setupThemeAutoSync();

      document.addEventListener("keydown", (e) => {
        if (e.altKey && e.key.toLowerCase() === "s") {
          e.preventDefault();
          this.toggleCollapse();
        }
      });
    }

    detectYouTubeTheme() {
      return document.documentElement.hasAttribute("dark") ? "dark" : "light";
    }

    setupThemeAutoSync() {
      this.themeObs = new MutationObserver(() => {
        safeStorage.get([PANEL_THEME_KEY], (r) => {
          if (!r[PANEL_THEME_KEY]) {
            const currentYTTheme = this.detectYouTubeTheme();
            if (this.currentTheme !== currentYTTheme) {
              this.applyTheme(currentYTTheme, false);
            }
          }
        });
      });
      this.themeObs.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["dark", "light"],
      });
    }

    applyTheme(theme, save = true) {
      this.currentTheme = theme;
      const panel = document.getElementById("yt-sorter-panel");
      if (panel) panel.setAttribute("data-theme", theme);
      const btn = document.getElementById("yt-theme");
      if (btn) btn.textContent = theme === "dark" ? "☀" : "🌙";
      if (save) safeStorage.set({ [PANEL_THEME_KEY]: theme });
    }

    ensurePanelVisible() {
      if (location.href !== this._lastUrl) {
        this._lastUrl = location.href;
        State.applied = false;
        this.tick();
        return;
      }
      const p = document.getElementById("yt-sorter-panel");
      const onPlaylist = !!(
        getPageType() && new URLSearchParams(location.search).get("list")
      );
      if (!p) {
        if (onPlaylist) this.tick();
        return;
      }
      if (!onPlaylist) {
        p.classList.add("yts-hidden-outside");
        return;
      }
      p.classList.remove("yts-hidden-outside");
      if (p.style.display === "none") p.style.removeProperty("display");
      if (p.style.opacity === "0") p.style.opacity = "1";
      const r = p.getBoundingClientRect();
      if (
        r.width > 0 &&
        (r.top < -50 ||
          r.left < -50 ||
          r.right > window.innerWidth + 50 ||
          r.bottom > window.innerHeight + 50)
      ) {
        p.style.top = "auto";
        p.style.left = "auto";
        p.style.bottom = "24px";
        p.style.right = "24px";
        safeStorage.remove(PANEL_POS_KEY);
      }

      // Si YouTube terminó de hidratar o cambió los vídeos tras una transición SPA, resincronizar stats/orden
      const t = State.pageType || getPageType();
      if (t && !State.autoLoading && !State.sorting) {
        const curEls = this.getVideoElements(t);
        if (
          curEls.length > 0 &&
          !State.searchQuery &&
          State.timeFilterSeconds === 0 &&
          curEls.length !== State.itemCount
        ) {
          this.updateStats(t);
          if (State.orderMap?.size) this.applyOrderToCurrentElements(t);
        }
      }
    }

    tick() {
      const pageType = getPageType();
      const playlistId = detectPlaylistChange();

      if (pageType && playlistId) {
        State.pageType = pageType;
        this.injectPanel();
      } else {
        State.pageType = pageType;
        const p = document.getElementById("yt-sorter-panel");
        if (p) p.classList.add("yts-hidden-outside");
        return;
      }

      if (State.applied) return;

      const items = this.getVideoElements(pageType);
      if (items.length < 1) return;

      const ready = items.some(
        (i) =>
          i.querySelector("#video-title") ||
          i.querySelector("span#video-title") ||
          i.querySelector(".ytLockupMetadataViewModelTitle") ||
          i.textContent.trim().length > 10,
      );
      if (!ready) return;

      State.applied = true;
      this.checkAndApplySavedOrder(playlistId, pageType);
      this.updateStats(pageType);

      // Esperar a que la página termine de asentarse antes de iniciar auto-load
      if (State.autoLoadEnabled && !State.autoLoading) {
        const expectedPid = playlistId;
        setTimeout(() => {
          if (State.lastPlaylistId === expectedPid && State.autoLoadEnabled) {
            this.triggerAutoLoad(pageType);
          }
        }, 1500);
      }
    }

    // ── Continuous Reorder ──────────────────────────────

    startContinuousReorder(type) {
      if (State.reorderTimer) return;
      State.reorderTimer = setInterval(() => {
        if (State.orderMap?.size && !State.sorting && !State.autoLoading) {
          this.applyOrderToCurrentElements(type);
        }
      }, CONFIG.reorderInterval);
    }

    stopContinuousReorder() {
      if (State.reorderTimer) {
        clearInterval(State.reorderTimer);
        State.reorderTimer = null;
      }
    }

    applyOrderToCurrentElements(type) {
      if (!State.orderMap) return;
      const container = this.getContainer(type);
      if (!container) return;

      if (container.style.display !== "flex") {
        container.style.setProperty("display", "flex", "important");
        container.style.setProperty("flex-direction", "column", "important");
      }

      const continuation = container.querySelector(
        SELECTORS[type].continuation,
      );
      if (continuation && continuation.style.order !== "999999") {
        continuation.style.setProperty("order", "999999", "important");
      }

      const els = this.getVideoElements(type);
      els.forEach((v) => {
        const row = this.getFlexRow(v, container);
        const id = this.extractData(v, type).id;
        if (id && State.orderMap.has(id)) {
          const expected = String(State.orderMap.get(id));
          if (row.style.order !== expected) {
            row.style.setProperty("order", expected, "important");
          }
        } else if (id) {
          const fallback = String(State.orderMap.size + 1000);
          if (row.style.order !== fallback) {
            row.style.setProperty("order", fallback, "important");
          }
        }
      });

      // Asegurar que los filtros de visibilidad permanezcan activos tras reordenar
      if (State.searchQuery || State.timeFilterSeconds > 0) {
        this.reapplyVisibilityFilters(type, true);
      }
    }

    // ── Storage / Restore ───────────────────────────────

    saveStateToStorage(type, customIds = null) {
      if (!State.lastPlaylistId) return;
      const key = STORAGE_KEY_PREFIX + State.lastPlaylistId;

      let ids = customIds;
      if (!ids && State.orderMap && State.orderMap.size) {
        ids = Array.from(State.orderMap.entries())
          .sort((a, b) => a[1] - b[1])
          .map((e) => e[0]);
      }

      const timeRaw =
        document.getElementById("yt-filter-time")?.value?.trim() || null;

      safeStorage.get([key], (r) => {
        const prev = r[key] || {};
        safeStorage.set({
          [key]: {
            mode: State.activeSort,
            order: ids || null,
            filterSeconds:
              State.timeFilterSeconds > 0 ? State.timeFilterSeconds : null,
            filterRaw:
              State.timeFilterSeconds > 0 ? timeRaw || prev.filterRaw : null,
            searchQuery: State.searchQuery || null,
            savedAt: Date.now(),
          },
        });
      });
    }

    syncPanelWithState() {
      const searchInput = document.getElementById("yt-search-input");
      const searchClear = document.getElementById("yt-search-x");
      if (searchInput) searchInput.value = State.searchQuery || "";
      if (searchClear)
        searchClear.style.display = State.searchQuery ? "flex" : "none";

      const timeInput = document.getElementById("yt-filter-time");
      const timeClear = document.getElementById("yt-filter-x");
      if (timeInput) {
        timeInput.value =
          State.timeFilterSeconds > 0
            ? this.secondsToClock(State.timeFilterSeconds)
            : "00:00:00";
      }
      if (timeClear)
        timeClear.style.display = State.timeFilterSeconds > 0 ? "flex" : "none";

      this.updateSortButtons();
      this.updateUndoButton();
      if (State.pageType) this.updateStats(State.pageType);
    }

    checkAndApplySavedOrder(pid, type) {
      const key = STORAGE_KEY_PREFIX + pid;
      safeStorage.get([key], (r) => {
        if (r[key]) {
          if (r[key].searchQuery) {
            State.searchQuery = r[key].searchQuery;
          }
          if (r[key].filterSeconds) {
            State.timeFilterSeconds = r[key].filterSeconds;
          }

          if (r[key].order?.length) {
            State.activeSort = r[key].mode || null;
            this.applyOrder(r[key].order, type, true);
            this.startContinuousReorder(type);
          }

          if (State.searchQuery || State.timeFilterSeconds > 0) {
            this.reapplyVisibilityFilters(type, true);
          }

          this.syncPanelWithState();
          const timeInput = document.getElementById("yt-filter-time");
          if (timeInput && r[key].filterRaw && State.timeFilterSeconds > 0) {
            timeInput.value = r[key].filterRaw;
          }

          if (r[key].order?.length) {
            this.showToast("✓ Orden y filtros restaurados");
          }
        }
      });
    }

    // ── History & Undo ──────────────────────────────────

    recordHistory(description) {
      const snapshot = {
        description,
        orderMap: State.orderMap ? new Map(State.orderMap) : null,
        activeSort: State.activeSort,
        searchQuery: State.searchQuery,
        timeFilterSeconds: State.timeFilterSeconds,
        timeFilterRaw:
          document.getElementById("yt-filter-time")?.value || "00:00:00",
      };

      State.history.push(snapshot);
      if (State.history.length > 10) State.history.shift();
      this.updateUndoButton();
    }

    undo() {
      if (!State.history.length) return;
      const prev = State.history.pop();
      this.updateUndoButton();

      const t = State.pageType || getPageType();
      if (!t) return;

      const container = this.getContainer(t);

      // Restaurar filtros de texto y tiempo
      State.searchQuery = prev.searchQuery || "";
      State.timeFilterSeconds = prev.timeFilterSeconds || 0;

      const searchInput = document.getElementById("yt-search-input");
      const searchClear = document.getElementById("yt-search-x");
      if (searchInput) searchInput.value = State.searchQuery;
      if (searchClear)
        searchClear.style.display = State.searchQuery ? "flex" : "none";

      const timeInput = document.getElementById("yt-filter-time");
      const timeClear = document.getElementById("yt-filter-x");
      if (timeInput) timeInput.value = prev.timeFilterRaw || "00:00:00";
      if (timeClear)
        timeClear.style.display = prev.timeFilterSeconds > 0 ? "flex" : "none";

      if (!prev.orderMap) {
        this.stopContinuousReorder();
        State.orderMap = null;
        State.activeSort = null;
        if (container) {
          container.style.removeProperty("display");
          container.style.removeProperty("flex-direction");
        }
        this.getVideoElements(t).forEach((v) => {
          const row = this.getFlexRow(v, container);
          row.style.removeProperty("order");
          v.style.removeProperty("order");
        });
      } else {
        State.orderMap = new Map(prev.orderMap);
        State.activeSort = prev.activeSort;
        this.applyOrderToCurrentElements(t);
      }

      this.reapplyVisibilityFilters(t, true);
      this.updateSortButtons();
      this.updateStats(t);
      this.saveStateToStorage(t);
      this.showToast(`↶ Deshecho: ${prev.description}`);
    }

    updateUndoButton() {
      const btn = document.getElementById("yt-undo");
      if (btn) {
        btn.disabled = State.history.length === 0;
        btn.title =
          State.history.length > 0
            ? `Deshacer: ${State.history[State.history.length - 1].description}`
            : "Deshacer última acción (vacío)";
      }
    }

    // ── Panel UI ────────────────────────────────────────

    injectPanel() {
      if (!document.body) return;
      const existing = document.getElementById("yt-sorter-panel");
      if (existing) {
        existing.classList.remove("yts-hidden-outside");
        return;
      }
      const defaultPos = {
        top: "auto",
        left: "auto",
        bottom: "24px",
        right: "24px",
      };
      this.currentTheme = this.detectYouTubeTheme();
      State.autoLoadEnabled = true;
      this.renderPanel(defaultPos);

      safeStorage.get(
        [PANEL_POS_KEY, PANEL_THEME_KEY, "yt_collapsed", AUTOLOAD_KEY],
        (r) => {
          const panel = document.getElementById("yt-sorter-panel");
          if (!panel) return;
          const posCfg = r[PANEL_POS_KEY];
          const pxRegex = /^\d+(\.\d+)?px$/;
          if (posCfg && pxRegex.test(posCfg.top) && pxRegex.test(posCfg.left)) {
            panel.style.top = posCfg.top;
            panel.style.left = posCfg.left;
            panel.style.bottom = "auto";
            panel.style.right = "auto";
          }
          if (r[PANEL_THEME_KEY]) {
            this.applyTheme(r[PANEL_THEME_KEY], false);
          }
          if (r.yt_collapsed !== undefined) {
            this.panelCollapsed = !!r.yt_collapsed;
            panel.classList.toggle("collapsed", this.panelCollapsed);
            const minBtn = document.getElementById("yt-min");
            if (minBtn) minBtn.textContent = this.panelCollapsed ? "⇅" : "−";
          }
          if (r[AUTOLOAD_KEY] !== undefined) {
            State.autoLoadEnabled = !!r[AUTOLOAD_KEY];
            const cb = document.getElementById("yt-autoload-toggle");
            if (cb) cb.checked = State.autoLoadEnabled;
          }
          this.ensurePanelVisible();
        },
      );
    }

    renderPanel(pos) {
      const themeIcon = this.currentTheme === "dark" ? "☀" : "🌙";
      const minIcon = this.panelCollapsed ? "⇅" : "−";

      const p = el(
        "div",
        {
          id: "yt-sorter-panel",
          dataset: { theme: this.currentTheme },
          className: this.panelCollapsed ? "collapsed" : "",
          style: pos,
        },
        [
          // ─ Header con Badge de conteo para botón colapsado
          el("div", { className: "yts-header", id: "yt-sorter-header" }, [
            el("span", { className: "yts-title" }, ["Playlist Sorter"]),
            el(
              "span",
              { id: "yt-collapsed-count", className: "yts-collapsed-badge" },
              ["0"],
            ),
            el("div", { className: "yts-controls" }, [
              el(
                "button",
                {
                  id: "yt-theme",
                  className: "yts-icon-btn",
                  title: "Cambiar tema",
                },
                [themeIcon],
              ),
              el(
                "button",
                {
                  id: "yt-min",
                  className: "yts-icon-btn",
                  title: "Minimizar (Alt+S)",
                },
                [minIcon],
              ),
            ]),
          ]),
          // ─ Body
          el("div", { className: "yts-body" }, [
            // Stats
            el("div", { className: "yts-stats" }, [
              el("span", { id: "yt-count" }, ["0 vídeos"]),
              el("span", { className: "yts-dot" }, ["•"]),
              el("span", { id: "yt-dur" }, ["0:00"]),
            ]),

            // Búsqueda por palabra clave o título
            el("div", { className: "yts-filter" }, [
              el("span", { className: "yts-filter-label" }, ["🔍"]),
              el("input", {
                type: "text",
                id: "yt-search-input",
                className: "yts-filter-input",
                placeholder: "Buscar en playlist…",
                title:
                  "Filtra vídeos por palabra clave o título en tiempo real",
              }),
              el(
                "button",
                {
                  id: "yt-search-x",
                  className: "yts-filter-btn yts-clear",
                  title: "Limpiar búsqueda",
                  style: { display: "none" },
                },
                ["✕"],
              ),
            ]),

            // Fila 1 de Sort: Duración y aleatorio
            el("div", { className: "yts-sort-row" }, [
              el(
                "button",
                {
                  id: "yt-asc",
                  className: "yts-sort-btn",
                  dataset: { sort: "asc" },
                  title: "Duración: Corto primero",
                },
                ["▲ Corto"],
              ),
              el(
                "button",
                {
                  id: "yt-desc",
                  className: "yts-sort-btn",
                  dataset: { sort: "desc" },
                  title: "Duración: Largo primero",
                },
                ["▼ Largo"],
              ),
              el(
                "button",
                {
                  id: "yt-rnd",
                  className: "yts-sort-btn",
                  dataset: { sort: "random" },
                  title: "Orden aleatorio",
                },
                ["⟳ Mix"],
              ),
            ]),

            // Fila 2 de Sort: Título (A-Z) e Invertir
            el("div", { className: "yts-sort-row-sub" }, [
              el(
                "button",
                {
                  id: "yt-title-sort",
                  className: "yts-sort-btn",
                  dataset: { sort: "title" },
                  title: "Ordenar alfabéticamente por título (A→Z / Z→A)",
                },
                ["🔤 Título A-Z"],
              ),
              el(
                "button",
                {
                  id: "yt-reverse",
                  className: "yts-sort-btn",
                  dataset: { sort: "rev" },
                  title: "Invertir el orden actual",
                },
                ["⇄ Invertir"],
              ),
            ]),

            // Time Filter: Por defecto con 00:00:00 para facilitar edición
            el("div", { className: "yts-filter" }, [
              el("span", { className: "yts-filter-label" }, ["Máx"]),
              el("input", {
                type: "text",
                id: "yt-filter-time",
                className: "yts-filter-input",
                value: "00:00:00",
                title:
                  "Ejemplo: 01:30:00 (1h 30m), 00:45:00 (45m), o 00:05:00 (5m)",
              }),
              el(
                "button",
                {
                  id: "yt-filter-go",
                  className: "yts-filter-btn",
                  title: "Aplicar filtro por duración máxima",
                },
                ["✓"],
              ),
              el(
                "button",
                {
                  id: "yt-filter-x",
                  className: "yts-filter-btn yts-clear",
                  title: "Quitar filtro de duración",
                  style: { display: "none" },
                },
                ["✕"],
              ),
            ]),

            // Actions: Cargar Todo, Deshacer (Undo) y Reset
            el("div", { className: "yts-actions" }, [
              el("button", { id: "yt-load", className: "yts-action-btn" }, [
                "⬇ Cargar todo",
              ]),
              el(
                "button",
                {
                  id: "yt-undo",
                  className: "yts-action-btn yts-undo",
                  title: "Deshacer última acción",
                  disabled: true,
                },
                ["↶"],
              ),
              el(
                "button",
                {
                  id: "yt-reset",
                  className: "yts-action-btn yts-reset",
                  title: "Restablecer orden original",
                },
                ["↺"],
              ),
            ]),

            // Toggle de Carga Automática al entrar a playlists
            el("div", { className: "yts-autoload-row" }, [
              el(
                "label",
                {
                  className: "yts-autoload-label",
                  title:
                    "Carga todos los vídeos de la lista automáticamente al entrar",
                },
                [
                  el("input", {
                    type: "checkbox",
                    id: "yt-autoload-toggle",
                    className: "yts-autoload-checkbox",
                    checked: State.autoLoadEnabled,
                  }),
                  el("span", { className: "yts-autoload-text" }, [
                    "Carga automática al entrar",
                  ]),
                ],
              ),
            ]),
          ]),
        ],
      );

      document.getElementById("yt-sorter-panel")?.remove();
      document.body.appendChild(p);
      this.bindEvents();
      this.makeDraggable(p);
      this.syncPanelWithState();
    }

    updateSortButtons() {
      document.querySelectorAll(".yts-sort-btn").forEach((b) => {
        b.classList.toggle(
          "active",
          b.dataset.sort === State.activeSort ||
            (b.dataset.sort === "title" &&
              (State.activeSort === "title-asc" ||
                State.activeSort === "title-desc")),
        );
      });
      const titleBtn = document.getElementById("yt-title-sort");
      if (titleBtn) {
        if (State.activeSort === "title-asc")
          titleBtn.textContent = "🔤 Título A→Z";
        else if (State.activeSort === "title-desc")
          titleBtn.textContent = "🔤 Título Z→A";
        else titleBtn.textContent = "🔤 Título A-Z";
      }
    }

    toggleCollapse() {
      this.panelCollapsed = !this.panelCollapsed;
      const p = document.getElementById("yt-sorter-panel");
      if (p) p.classList.toggle("collapsed", this.panelCollapsed);
      const btn = document.getElementById("yt-min");
      if (btn) btn.textContent = this.panelCollapsed ? "⇅" : "−";
      safeStorage.set({ yt_collapsed: this.panelCollapsed });
    }

    secondsToClock(s) {
      if (!s || s <= 0) return "00:00:00";
      const h = Math.floor(s / 3600),
        m = Math.floor((s % 3600) / 60),
        sec = s % 60;
      return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`;
    }

    // ── Events ──────────────────────────────────────────

    bindEvents() {
      const on = (id, fn, requirePlaylist = true) => {
        const btn = document.getElementById(id);
        if (btn)
          btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!requirePlaylist) {
              fn();
              return;
            }
            const t = State.pageType || getPageType();
            if (t) fn(t);
          });
      };

      on("yt-min", () => this.toggleCollapse(), false);

      on(
        "yt-theme",
        () => {
          const next = this.currentTheme === "dark" ? "light" : "dark";
          this.applyTheme(next, true);
        },
        false,
      );

      on("yt-load", (t) => this.loadAll(t));
      on("yt-asc", (t) => this.sort("asc", t));
      on("yt-desc", (t) => this.sort("desc", t));
      on("yt-rnd", (t) => this.sort("random", t));

      on("yt-title-sort", (t) => {
        const mode =
          State.activeSort === "title-asc" ? "title-desc" : "title-asc";
        this.sort(mode, t);
      });

      on("yt-reverse", (t) => this.reverseCurrentOrder(t));
      on("yt-undo", () => this.undo(), false);

      // Toggle de Carga Automática
      const autoLoadCheck = document.getElementById("yt-autoload-toggle");
      if (autoLoadCheck) {
        autoLoadCheck.addEventListener("change", () => {
          State.autoLoadEnabled = autoLoadCheck.checked;
          safeStorage.set({ [AUTOLOAD_KEY]: State.autoLoadEnabled });
          const status = State.autoLoadEnabled ? "activada" : "desactivada";
          this.showToast(`Carga automática ${status}`);
          if (State.autoLoadEnabled) {
            const t = State.pageType || getPageType();
            if (t) this.triggerAutoLoad(t);
          }
        });
      }

      on(
        "yt-reset",
        () => {
          this.stopContinuousReorder();
          State.activeSort = null;
          State.orderMap = null;
          State.history = [];
          State.searchQuery = "";
          State.timeFilterSeconds = 0;

          const searchInput = document.getElementById("yt-search-input");
          const searchClear = document.getElementById("yt-search-x");
          if (searchInput) searchInput.value = "";
          if (searchClear) searchClear.style.display = "none";

          const timeInput = document.getElementById("yt-filter-time");
          const timeClear = document.getElementById("yt-filter-x");
          if (timeInput) timeInput.value = "00:00:00";
          if (timeClear) timeClear.style.display = "none";

          document.getElementById("yts-no-results")?.remove();

          this.updateSortButtons();
          this.updateUndoButton();

          const t = State.pageType || getPageType();
          if (t) {
            const container = this.getContainer(t);
            if (container) {
              container.style.removeProperty("display");
              container.style.removeProperty("flex-direction");
            }
            this.getVideoElements(t).forEach((v) => {
              const row = this.getFlexRow(v, container);
              row.style.removeProperty("order");
              row.style.removeProperty("display");
              row.classList.remove("yts-video-hidden");
              v.style.removeProperty("order");
              v.style.removeProperty("display");
              v.classList.remove("yts-video-hidden");
            });
            this.updateStats(t);
          }

          if (State.lastPlaylistId) {
            safeStorage.remove(STORAGE_KEY_PREFIX + State.lastPlaylistId);
          }
          this.showToast("↺ Orden y filtros restablecidos");
        },
        false,
      );

      // Eventos de Búsqueda de Texto
      const searchInput = document.getElementById("yt-search-input");
      const searchClear = document.getElementById("yt-search-x");

      if (searchInput) {
        searchInput.addEventListener("input", () => {
          const val = searchInput.value;
          State.searchQuery = val.trim().toLowerCase();
          if (searchClear) searchClear.style.display = val ? "flex" : "none";
          clearTimeout(this.searchDebounce);
          const runFilter = () => {
            const t = State.pageType || getPageType();
            if (t) this.reapplyVisibilityFilters(t);
          };
          if (this.getVideoElements(State.pageType || "playlist").length > 250) {
            this.searchDebounce = setTimeout(runFilter, 120);
          } else {
            runFilter();
          }
        });

        searchInput.addEventListener("keydown", (e) => {
          if (e.key === "Escape") {
            searchInput.value = "";
            State.searchQuery = "";
            if (searchClear) searchClear.style.display = "none";
            const t = State.pageType || getPageType();
            if (t) this.reapplyVisibilityFilters(t);
          }
        });
      }

      if (searchClear) {
        searchClear.addEventListener("click", (e) => {
          e.preventDefault();
          if (searchInput) searchInput.value = "";
          State.searchQuery = "";
          searchClear.style.display = "none";
          const t = State.pageType || getPageType();
          if (t) this.reapplyVisibilityFilters(t);
        });
      }

      // Eventos de Filtro de Tiempo
      const timeInput = document.getElementById("yt-filter-time");
      const timeGo = document.getElementById("yt-filter-go");
      const timeClear = document.getElementById("yt-filter-x");

      if (timeInput) {
        // Seleccionar todo al hacer clic para facilitar edición inmediata
        timeInput.addEventListener("focus", () => timeInput.select());

        timeInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            const t = State.pageType || getPageType();
            if (t) this.applyTimeFilter(t);
          } else if (e.key === "Escape") {
            e.preventDefault();
            this.clearTimeFilter();
          }
        });
      }

      if (timeGo) {
        timeGo.addEventListener("click", (e) => {
          e.preventDefault();
          const t = State.pageType || getPageType();
          if (t) this.applyTimeFilter(t);
        });
      }

      if (timeClear) {
        timeClear.addEventListener("click", (e) => {
          e.preventDefault();
          this.clearTimeFilter();
        });
      }
    }

    // ── Video Data ──────────────────────────────────────

    getActiveBrowseRoot() {
      const browses = Array.from(document.querySelectorAll("ytd-browse"));
      if (!browses.length) return document;
      const active =
        browses.find(
          (b) =>
            !b.hasAttribute("hidden") &&
            b.getAttribute("page-subtype") === "playlist",
        ) ||
        browses.find(
          (b) => !b.hasAttribute("hidden") && b.getAttribute("role") === "main",
        ) ||
        browses.find((b) => !b.hasAttribute("hidden"));
      if (!active) return null;
      // Si YouTube sigue mostrando temporalmente el canal/inicio durante la transición SPA, esperar
      const subtype = active.getAttribute("page-subtype");
      if (subtype && subtype !== "playlist") return null;
      return active;
    }

    getContainer(type) {
      if (type === "playlist") {
        const root = this.getActiveBrowseRoot();
        if (!root) return null;

        // 1. Clásico: ytd-playlist-video-list-renderer #contents dentro de la vista activa
        const listRenderers = root.querySelectorAll(
          "ytd-playlist-video-list-renderer #contents",
        );
        for (const c of listRenderers) {
          if (
            c.querySelector("ytd-playlist-video-renderer, yt-lockup-view-model")
          ) {
            return c;
          }
        }
        // 2. Moderno 2026: yt-lockup-view-model dentro de la vista activa (nunca tabs ocultos en caché)
        const firstItem = root.querySelector(
          "ytd-playlist-video-list-renderer ytd-playlist-video-renderer, ytd-two-column-browse-results-renderer #primary yt-lockup-view-model, yt-lockup-view-model",
        );
        if (firstItem) {
          return firstItem.closest("#contents") || firstItem.parentElement;
        }
        return root.querySelector(SELECTORS.playlist.container);
      }

      if (type === "watch") {
        const panels = document.querySelectorAll(SELECTORS.watch.container);
        for (const c of panels) {
          if (
            c.querySelector(
              "ytd-playlist-panel-video-renderer, yt-lockup-view-model",
            ) &&
            c.offsetParent !== null
          ) {
            return c;
          }
        }
        for (const c of panels) {
          if (
            c.querySelector(
              "ytd-playlist-panel-video-renderer, yt-lockup-view-model",
            )
          ) {
            return c;
          }
        }
        return panels[0] || null;
      }

      return null;
    }

    getFlexRow(v, container) {
      if (!v || !container) return v;
      let cur = v;
      while (cur && cur.parentElement && cur.parentElement !== container) {
        cur = cur.parentElement;
      }
      return cur && cur.parentElement === container ? cur : v;
    }

    getVideoElements(type) {
      const c = this.getContainer(type);
      if (!c) return [];
      const items = Array.from(c.querySelectorAll(SELECTORS[type].item));
      return items.filter(
        (item) =>
          item.parentElement === c || item.closest("#contents, #items") === c,
      );
    }

    extractData(v, type) {
      const cached = this.dataCache.get(v);
      if (
        cached &&
        cached.id &&
        cached.title &&
        (cached.dur > 0 || cached.durChecks >= 2)
      ) {
        return { el: v, dur: cached.dur, title: cached.title, id: cached.id };
      }

      let dur = cached?.dur || 0;
      const sel = SELECTORS[type];

      if (dur === 0) {
        for (const s of sel.duration) {
          const n = v.querySelector(s);
          if (n) {
            const txt =
              n.textContent?.trim() || n.getAttribute("aria-label")?.trim();
            dur = parseDuration(txt);
            if (dur > 0) break;
          }
        }
      }

      if (dur === 0 && (!cached || cached.durChecks < 2)) {
        const allSpans = v.querySelectorAll(
          "ytd-thumbnail span, ytd-thumbnail-overlay-time-status-renderer, badge-shape, span[aria-label], a[aria-label]",
        );
        for (const span of allSpans) {
          const txt = span.getAttribute("aria-label") || span.textContent || "";
          dur = parseDuration(txt);
          if (dur > 0) break;
        }
      }

      let title = cached?.title || "";
      if (!title) {
        const titleEl =
          v.querySelector(sel.title) ||
          v.querySelector(
            "#video-title, span#video-title, a#video-title, yt-formatted-string#video-title, .yt-lockup-view-model__title, .yt-lockup-metadata-view-model-wiz__title, .yt-lockup-metadata-view-model__title, h3 a, h3",
          );
        if (titleEl) {
          title =
            titleEl.getAttribute("title")?.trim() ||
            titleEl.textContent?.trim() ||
            titleEl.getAttribute("aria-label")?.trim() ||
            "";
        }
        if (!title) {
          const link = v.querySelector(
            "a[href*='watch?v='], a[href*='/shorts/'], a#thumbnail",
          );
          if (link) {
            title =
              link.getAttribute("title")?.trim() ||
              link.getAttribute("aria-label")?.trim() ||
              "";
          }
        }
      }

      let vid = cached?.id || null;
      if (!vid) {
        const links = v.querySelectorAll("a[href]");
        for (const a of links) {
          const href = a.href || a.getAttribute("href") || "";
          if (href.includes("v=")) {
            vid = href.split("v=")[1].split(/[&#]/)[0];
            break;
          }
          if (href.includes("/shorts/")) {
            vid = href.split("/shorts/")[1].split(/[?#&]/)[0];
            break;
          }
        }
        if (!vid) vid = v.getAttribute("data-video-id");
      }

      const durChecks = dur > 0 ? 2 : (cached?.durChecks || 0) + 1;
      this.dataCache.set(v, { dur, title, id: vid, durChecks });
      return { el: v, dur, title, id: vid };
    }

    // ── Sort ────────────────────────────────────────────

    sort(mode, type) {
      if (State.sorting) return;
      State.sorting = true;

      try {
        const els = this.getVideoElements(type);
        if (!els.length) {
          return this.showToast("⚠ No se encontraron vídeos");
        }

        this.recordHistory(`Ordenar (${mode})`);

        const data = els.map((v) => this.extractData(v, type));

        if (mode === "random") {
          for (let i = data.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [data[i], data[j]] = [data[j], data[i]];
          }
        } else if (mode === "title-asc" || mode === "title-desc") {
          data.sort((a, b) => {
            const res = (a.title || "").localeCompare(
              b.title || "",
              undefined,
              {
                numeric: true,
                sensitivity: "base",
              },
            );
            return mode === "title-asc" ? res : -res;
          });
        } else {
          data.sort((a, b) => {
            if (a.dur === 0 && b.dur === 0) return 0;
            if (a.dur === 0) return 1;
            if (b.dur === 0) return -1;
            return mode === "asc" ? a.dur - b.dur : b.dur - a.dur;
          });
        }

        const container = this.getContainer(type);
        if (container) {
          container.style.setProperty("display", "flex", "important");
          container.style.setProperty("flex-direction", "column", "important");

          const continuation = container.querySelector(
            SELECTORS[type].continuation,
          );
          if (continuation) {
            continuation.style.setProperty("order", "999999", "important");
          }

          State.orderMap = new Map();
          data.forEach((d, i) => {
            const row = this.getFlexRow(d.el, container);
            row.style.setProperty("order", String(i), "important");
            if (d.id) State.orderMap.set(d.id, i);
          });
        }

        State.activeSort = mode;
        this.saveStateToStorage(type, data.map((d) => d.id).filter(Boolean));
        this.updateSortButtons();

        let msg = "✓ Orden aplicado";
        if (mode === "asc") msg = "✓ Corto → Largo";
        else if (mode === "desc") msg = "✓ Largo → Corto";
        else if (mode === "title-asc") msg = "✓ Título A → Z";
        else if (mode === "title-desc") msg = "✓ Título Z → A";
        else if (mode === "random") msg = "✓ Aleatorio";

        this.showToast(msg);
        if (State.searchQuery || State.timeFilterSeconds > 0) {
          this.reapplyVisibilityFilters(type, true);
        } else {
          this.updateStats(type);
        }

        this.stopContinuousReorder();
        this.startContinuousReorder(type);
      } finally {
        State.sorting = false;
      }
    }

    reverseCurrentOrder(type) {
      const els = this.getVideoElements(type);
      if (!els.length) return this.showToast("⚠ No se encontraron vídeos");

      this.recordHistory("Invertir orden");

      const data = els.map((v) => this.extractData(v, type));

      if (State.orderMap && State.orderMap.size) {
        data.sort((a, b) => {
          const oa = State.orderMap.has(a.id)
            ? State.orderMap.get(a.id)
            : 99999;
          const ob = State.orderMap.has(b.id)
            ? State.orderMap.get(b.id)
            : 99999;
          return ob - oa;
        });
      } else {
        data.reverse();
      }

      const container = this.getContainer(type);
      if (container) {
        container.style.setProperty("display", "flex", "important");
        container.style.setProperty("flex-direction", "column", "important");

        const continuation = container.querySelector(
          SELECTORS[type].continuation,
        );
        if (continuation)
          continuation.style.setProperty("order", "999999", "important");

        State.orderMap = new Map();
        data.forEach((d, i) => {
          d.el.style.setProperty("order", String(i), "important");
          if (d.id) State.orderMap.set(d.id, i);
        });
      }

      State.activeSort = "rev";
      this.saveStateToStorage(type, data.map((d) => d.id).filter(Boolean));
      this.updateSortButtons();
      if (State.searchQuery || State.timeFilterSeconds > 0) {
        this.reapplyVisibilityFilters(type, true);
      } else {
        this.updateStats(type);
      }
      this.showToast("✓ Orden invertido");
      this.stopContinuousReorder();
      this.startContinuousReorder(type);
    }

    applyOrder(ids, type, silent = false) {
      if (!ids?.length) return;

      State.orderMap = new Map();
      ids.forEach((id, i) => State.orderMap.set(id, i));

      const els = this.getVideoElements(type);
      const videoMap = new Map();
      els.forEach((v) => {
        const d = this.extractData(v, type);
        if (d.id) videoMap.set(d.id, v);
      });

      const container = this.getContainer(type);
      if (container) {
        container.style.setProperty("display", "flex", "important");
        container.style.setProperty("flex-direction", "column", "important");

        const continuation = container.querySelector(
          SELECTORS[type].continuation,
        );
        if (continuation) {
          continuation.style.setProperty("order", "999999", "important");
        }

        let idx = 0;
        ids.forEach((id) => {
          const vidEl = videoMap.get(id);
          if (vidEl) {
            const row = this.getFlexRow(vidEl, container);
            row.style.setProperty("order", String(idx++), "important");
            videoMap.delete(id);
          }
        });
        for (const vidEl of videoMap.values()) {
          const row = this.getFlexRow(vidEl, container);
          row.style.setProperty("order", String(idx++), "important");
        }
      }

      if (!silent) this.showToast("✓ Orden aplicado");
      this.updateStats(type);
    }

    // ── Filters: Unified Text Search + Time Filter ─────

    applyTimeFilter(type, silent = false) {
      const inp = document.getElementById("yt-filter-time");
      const raw = inp?.value?.trim() || "";
      const maxSeconds = parseTimeInput(raw);

      if (maxSeconds <= 0) {
        if (State.timeFilterSeconds > 0) {
          this.clearTimeFilter();
          if (!silent) this.showToast("✓ Filtro de duración quitado");
        } else if (!silent) {
          this.showToast("ℹ Indica tiempo > 00:00:00 (ej: 00:10:00)");
        }
        return;
      }

      this.recordHistory(`Filtrar duración (< ${formatHumanTime(maxSeconds)})`);
      State.timeFilterSeconds = maxSeconds;

      const clearBtn = document.getElementById("yt-filter-x");
      if (clearBtn) clearBtn.style.display = "flex";

      this.reapplyVisibilityFilters(type);
      if (!silent) this.showToast(`✓ Vídeos < ${formatHumanTime(maxSeconds)}`);
    }

    clearTimeFilter() {
      const inp = document.getElementById("yt-filter-time");
      const clearBtn = document.getElementById("yt-filter-x");
      if (inp) inp.value = "00:00:00";
      if (clearBtn) clearBtn.style.display = "none";

      State.timeFilterSeconds = 0;
      const t = State.pageType || getPageType();
      if (t) this.reapplyVisibilityFilters(t);
    }

    /**
     * Aplica la visibilidad de los vídeos combinando:
     * 1. Búsqueda por palabra clave/título (State.searchQuery)
     * 2. Filtro de duración máxima (State.timeFilterSeconds)
     */
    reapplyVisibilityFilters(type, silent = false) {
      const els = this.getVideoElements(type);
      const rawQuery = (State.searchQuery || "").trim();
      const query = normalizeText(rawQuery);
      const maxSeconds = State.timeFilterSeconds || 0;

      const container = this.getContainer(type);
      let visibleCount = 0;
      els.forEach((v) => {
        const d = this.extractData(v, type);
        const row = this.getFlexRow(v, container);
        let matchSearch = true;
        let matchDuration = true;

        if (query) {
          const itemTitle = normalizeText(d.title || "");
          matchSearch = itemTitle.includes(query);
        }

        if (maxSeconds > 0) {
          matchDuration = d.dur > 0 && d.dur <= maxSeconds;
        }

        if (matchSearch && matchDuration) {
          row.style.removeProperty("display");
          row.classList.remove("yts-video-hidden");
          v.style.removeProperty("display");
          v.classList.remove("yts-video-hidden");
          visibleCount++;
        } else {
          row.style.setProperty("display", "none", "important");
          row.classList.add("yts-video-hidden");
        }
      });

      // Manejo de estado vacío / aviso visual compatible con TrustedHTML (sin innerHTML)
      let emptyNotice = document.getElementById("yts-no-results");

      if (
        container &&
        (query || maxSeconds > 0) &&
        visibleCount === 0 &&
        els.length > 0
      ) {
        if (!emptyNotice) {
          emptyNotice = el("div", {
            id: "yts-no-results",
            className: "yts-empty-state",
          });
          container.appendChild(emptyNotice);
        }
        emptyNotice.textContent = "";
        emptyNotice.appendChild(
          el("div", { className: "yts-empty-icon" }, ["🔍"]),
        );
        emptyNotice.appendChild(
          el("div", { className: "yts-empty-title" }, [
            "No se encontraron vídeos",
          ]),
        );
        emptyNotice.appendChild(
          el("div", { className: "yts-empty-desc" }, [
            rawQuery
              ? `No hay vídeos que coincidan con "${rawQuery}"`
              : "Ningún vídeo cumple con el filtro de tiempo",
          ]),
        );
        emptyNotice.style.setProperty("display", "flex", "important");
      } else if (emptyNotice) {
        emptyNotice.remove();
      }

      this.updateStats(type);

      if (!silent) {
        this.saveStateToStorage(type);
      }
    }

    // ── Load All & Auto-Load ───────────────────────────

    findContinuation(type, container) {
      if (!container) return null;
      return (
        container.querySelector(SELECTORS[type]?.continuation) ||
        container.parentElement?.querySelector(SELECTORS[type]?.continuation) ||
        (type === "playlist"
          ? container
              .closest(
                "ytd-section-list-renderer, yt-section-list-renderer, ytd-two-column-browse-results-renderer",
              )
              ?.querySelector(SELECTORS[type]?.continuation) || null
          : null)
      );
    }

    async triggerAutoLoad(type) {
      if (State.autoLoading) return;
      const container = this.getContainer(type);
      const continuation = this.findContinuation(type, container);
      if (!continuation) return;

      console.log("[YT Sorter] Starting Auto-Load…");
      await this.loadAll(type, true);
    }

    async loadAll(type, isAuto = false) {
      if (State.autoLoading) {
        if (!isAuto) {
          State.cancelLoad = true;
          const btn = document.getElementById("yt-load");
          if (btn) btn.textContent = "Deteniendo…";
        }
        return;
      }
      const startPid = State.lastPlaylistId;
      const container = this.getContainer(type);
      const initialCount = this.getVideoElements(type).length;
      const initialCont = this.findContinuation(type, container);

      if (!initialCont) {
        if (!isAuto) {
          this.updateStats(type);
          this.showToast(`✓ Lista completa (${initialCount} vídeos)`);
        }
        return;
      }

      State.autoLoading = true;
      State.cancelLoad = false;
      const btn = document.getElementById("yt-load");
      if (btn) {
        btn.disabled = false;
        btn.textContent = `⏹ Parar (${initialCount})`;
      }

      let prev = initialCount,
        stable = 0,
        finishedNaturally = false;
      const maxAttempts = isAuto ? 25 : CONFIG.maxScrollAttempts;
      const maxStable = 8;

      try {
        for (let i = 0; i < maxAttempts && stable < maxStable; i++) {
          if (State.cancelLoad || State.lastPlaylistId !== startPid) break;
          const activeContainer = this.getContainer(type);
          const cont = this.findContinuation(type, activeContainer);
          if (cont && cont.style?.order !== "999999") {
            cont.style.setProperty("order", "999999", "important");
          }

          if (type === "watch" && activeContainer) {
            if (stable >= 2) {
              activeContainer.scrollTop = Math.max(
                0,
                activeContainer.scrollTop - 250,
              );
              await new Promise((r) => setTimeout(r, 120));
            }
            activeContainer.scrollTop = activeContainer.scrollHeight;
          } else {
            if (stable >= 2 && typeof window.scrollBy === "function") {
              window.scrollBy(0, -350);
              await new Promise((r) => setTimeout(r, 150));
            }
            if (cont && typeof cont.scrollIntoView === "function") {
              cont.scrollIntoView({ behavior: "instant", block: "center" });
            }
            window.scrollTo(0, document.documentElement.scrollHeight);
          }

          await new Promise((r) => setTimeout(r, CONFIG.scrollDelay));
          if (State.cancelLoad || State.lastPlaylistId !== startPid) break;

          const curr = this.getVideoElements(type).length;
          if (btn) btn.textContent = `⏹ Parar (${curr})`;
          const ec = document.getElementById("yt-count");
          if (ec) ec.textContent = `Cargando: ${curr} vídeos…`;

          const stillHasCont = !!this.findContinuation(
            type,
            this.getContainer(type),
          );
          if (!stillHasCont) {
            prev = curr;
            finishedNaturally = true;
            break;
          }
          if (curr === prev) stable++;
          else stable = 0;
          prev = curr;
        }

        if (State.lastPlaylistId !== startPid) return;
        this.updateStats(type);

        if (State.orderMap && State.activeSort) {
          this.applyOrderToCurrentElements(type);
        }
        if (State.searchQuery || State.timeFilterSeconds > 0) {
          this.reapplyVisibilityFilters(type, true);
        }

        if (State.cancelLoad) {
          this.showToast(`⏹ Carga detenida (${prev} vídeos)`);
        } else if (finishedNaturally) {
          this.showToast(`✓ Lista completa (${prev} vídeos disponibles)`);
        } else if (isAuto) {
          this.showToast(
            `✓ ${prev} vídeos listos (pulsa 'Cargar todo' para más)`,
          );
        } else {
          this.showToast(
            `⚠ Pausado en ${prev} vídeos (pulsa Cargar todo para seguir)`,
          );
        }

        if (type === "watch" && container) {
          container.scrollTop = 0;
        } else {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      } finally {
        State.autoLoading = false;
        State.cancelLoad = false;
        if (btn) {
          btn.textContent = "⬇ Cargar todo";
          btn.disabled = false;
        }
      }
    }

    // ── Stats ───────────────────────────────────────────

    updateStats(type) {
      const container = this.getContainer(type);
      const els = this.getVideoElements(type);
      let total = 0,
        visibleCount = 0;
      els.forEach((v) => {
        const row = this.getFlexRow(v, container);
        const isHidden =
          row.classList.contains("yts-video-hidden") ||
          row.style.display === "none" ||
          v.classList.contains("yts-video-hidden") ||
          v.style.display === "none";
        if (!isHidden) {
          const d = this.extractData(v, type).dur;
          if (d) {
            total += d;
          }
          visibleCount++;
        }
      });
      State.itemCount = visibleCount;

      const ec = document.getElementById("yt-count");
      const ed = document.getElementById("yt-dur");
      if (ec) {
        if (State.searchQuery || State.timeFilterSeconds > 0) {
          ec.textContent = `${visibleCount} de ${els.length} vídeos`;
        } else {
          ec.textContent = `${visibleCount} vídeos`;
        }
      }
      if (ed) ed.textContent = formatDuration(total);

      const collapsedBadge = document.getElementById("yt-collapsed-count");
      if (collapsedBadge) {
        collapsedBadge.textContent =
          visibleCount > 99 ? "99+" : String(visibleCount);
      }
    }

    // ── Drag ────────────────────────────────────────────

    makeDraggable(panel) {
      const header = panel.querySelector(".yts-header");
      if (!header) return;

      let drag = false,
        moved = false,
        sx,
        sy,
        il,
        it;

      header.addEventListener("mousedown", (e) => {
        if (e.target.closest("button") && !panel.classList.contains("collapsed"))
          return;
        e.preventDefault();
        drag = true;
        moved = false;
        const r = panel.getBoundingClientRect();
        il = r.left;
        it = r.top;
        sx = e.clientX;
        sy = e.clientY;
        document.addEventListener("mousemove", mv);
        document.addEventListener("mouseup", up);
      });

      const mv = (e) => {
        if (!drag) return;
        const dx = e.clientX - sx;
        const dy = e.clientY - sy;
        if (!moved && Math.hypot(dx, dy) > 4) {
          moved = true;
          panel.style.bottom = "auto";
          panel.style.right = "auto";
        }
        if (moved) {
          const maxLeft = Math.max(0, window.innerWidth - panel.offsetWidth);
          const maxTop = Math.max(0, window.innerHeight - panel.offsetHeight);
          panel.style.left = `${Math.min(maxLeft, Math.max(0, il + dx))}px`;
          panel.style.top = `${Math.min(maxTop, Math.max(0, it + dy))}px`;
        }
      };
      const up = () => {
        drag = false;
        document.removeEventListener("mousemove", mv);
        document.removeEventListener("mouseup", up);
        if (moved) {
          safeStorage.set({
            [PANEL_POS_KEY]: { top: panel.style.top, left: panel.style.left },
          });
        }
      };
    }

    // ── Toast ───────────────────────────────────────────

    showToast(msg, auto = true) {
      let t = document.getElementById("yts-toast");
      if (!t) {
        t = document.createElement("div");
        t.id = "yts-toast";
        t.className = "yts-toast";
        document.body.appendChild(t);
      }
      t.textContent = msg;
      t.classList.add("visible");
      if (auto) setTimeout(() => t.classList.remove("visible"), 2500);
    }
  }

  // ── Bootstrap ───────────────────────────────────────────

  const sorter = new PlaylistSorter();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => sorter.init());
  } else {
    sorter.init();
  }
})();
