// YouTube Playlist Sorter v5.2 — Real-time Search, 0-result Fix, CSS-Proof Visibility
(function () {
  "use strict";

  const CONFIG = {
    scrollDelay: 1000,
    maxScrollAttempts: 150,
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
          chrome.storage.local.get(k, cb);
        } catch (e) {
          cb({});
        }
      } else {
        cb({});
      }
    },
    set: (i, cb) => {
      if (typeof chrome !== "undefined" && chrome?.runtime?.id) {
        try {
          chrome.storage.local.set(i, cb || (() => {}));
        } catch (e) {}
      }
    },
    remove: (k, cb) => {
      if (typeof chrome !== "undefined" && chrome?.runtime?.id) {
        try {
          chrome.storage.local.remove(k, cb || (() => {}));
        } catch (e) {}
      }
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
  };

  const SELECTORS = {
    playlist: {
      container: "ytd-playlist-video-list-renderer #contents, ytd-item-section-renderer #contents",
      item: "ytd-playlist-video-renderer, yt-lockup-view-model",
      continuation: "ytd-continuation-item-renderer",
      videoLink: "a#thumbnail, a#video-title, a[href*='/watch?v=']",
      title: "#video-title, span#video-title, a#video-title, yt-formatted-string#video-title, .yt-lockup-view-model__title, .yt-lockup-metadata-view-model-wiz__title, h3 a, h3",
      duration: [
        "ytd-thumbnail-overlay-time-status-renderer span#text",
        "ytd-thumbnail-overlay-time-status-renderer span",
        "span.ytd-thumbnail-overlay-time-status-renderer",
        ".badge-shape-wiz__text",
        "yt-badge-shape span",
        "#text[aria-label]",
        "span#text",
      ],
    },
    watch: {
      container: "ytd-playlist-panel-renderer #items",
      item: "ytd-playlist-panel-video-renderer, yt-lockup-view-model",
      continuation: "ytd-continuation-item-renderer",
      videoLink: "a#wc-endpoint, a#thumbnail, a[href*='/watch?v=']",
      title: "#video-title, span#video-title, a#video-title, yt-formatted-string#video-title, .yt-lockup-view-model__title, .yt-lockup-metadata-view-model-wiz__title, h3 a, h3",
      duration: [
        "ytd-thumbnail-overlay-time-status-renderer span#text",
        "ytd-thumbnail-overlay-time-status-renderer span",
        "span.ytd-thumbnail-overlay-time-status-renderer",
        ".badge-shape-wiz__text",
        "yt-badge-shape span",
        "span#text",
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
    t = t.trim().toLowerCase();

    if (
      t.includes("hour") ||
      t.includes("hora") ||
      t.includes("minute") ||
      t.includes("minuto") ||
      t.includes("second") ||
      t.includes("segundo")
    ) {
      const h = t.match(/(\d+)\s*(?:hour|hora)/)?.[1] || 0;
      const m = t.match(/(\d+)\s*(?:minute|minuto)/)?.[1] || 0;
      const s = t.match(/(\d+)\s*(?:second|segundo)/)?.[1] || 0;
      return parseInt(h, 10) * 3600 + parseInt(m, 10) * 60 + parseInt(s, 10);
    }

    const cleaned = t.replace(/[^\d:]/g, "");
    if (!cleaned) return 0;

    const parts = cleaned
      .split(":")
      .map((n) => parseInt(n, 10))
      .filter((n) => !isNaN(n));
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 1) return parts[0];
    return 0;
  }

  /** Parsea entradas tipo hh:mm:ss, mm:ss, número suelto en minutos */
  function parseTimeInput(input) {
    if (!input) return 0;
    const str = String(input).trim();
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

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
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
      this.themeObs = null;
    }

    // ── Lifecycle ───────────────────────────────────────

    init() {
      console.log("[YT Sorter] v5.2 Initialized");

      window.addEventListener("yt-navigate-finish", () => {
        State.applied = false;
        setTimeout(() => this.tick(), 300);
      });

      this.mutationObs = new MutationObserver(() => {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => this.tick(), 400);
      });
      this.mutationObs.observe(document.body, {
        childList: true,
        subtree: false,
      });

      this.tick();
      setInterval(() => this.ensurePanelVisible(), 5000);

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
      const p = document.getElementById("yt-sorter-panel");
      if (!p) return;
      if (p.style.display === "none") p.style.display = "flex";
      if (p.style.opacity === "0") p.style.opacity = "1";
      const r = p.getBoundingClientRect();
      if (r.top < -50 || r.left < -50 || r.right > window.innerWidth + 50) {
        p.style.top = "auto";
        p.style.left = "auto";
        p.style.bottom = "24px";
        p.style.right = "24px";
        safeStorage.remove(PANEL_POS_KEY);
      }
    }

    tick() {
      const pageType = getPageType();
      const playlistId = detectPlaylistChange();

      if (pageType) {
        State.pageType = pageType;
        this.injectPanel();
      }

      if (!pageType || !playlistId) return;
      if (State.applied) return;

      const items = document.querySelectorAll(SELECTORS[pageType].item);
      if (items.length < 1) return;

      const ready = Array.from(items).some(
        (i) =>
          i.querySelector("#video-title") ||
          i.querySelector("span#video-title") ||
          i.textContent.trim().length > 10,
      );
      if (!ready) return;

      State.applied = true;
      this.checkAndApplySavedOrder(playlistId, pageType);
      this.updateStats(pageType);

      // Si la carga automática está activa, iniciarla de forma segura
      if (State.autoLoadEnabled && !State.autoLoading) {
        setTimeout(() => this.triggerAutoLoad(pageType), 600);
      }
    }

    // ── Continuous Reorder ──────────────────────────────

    startContinuousReorder(type) {
      if (State.reorderTimer) return;
      State.reorderTimer = setInterval(() => {
        if (State.orderMap?.size && !State.sorting) {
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
      const container = document.querySelector(SELECTORS[type].container);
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
        const id = this.extractData(v, type).id;
        if (id && State.orderMap.has(id)) {
          const expected = String(State.orderMap.get(id));
          if (v.style.order !== expected) {
            v.style.setProperty("order", expected, "important");
          }
        } else if (id) {
          const fallback = String(State.orderMap.size + 1000);
          if (v.style.order !== fallback) {
            v.style.setProperty("order", fallback, "important");
          }
        }
      });

      // Asegurar que los filtros de visibilidad permanezcan activos tras reordenar
      if (State.searchQuery || State.timeFilterSeconds > 0) {
        this.reapplyVisibilityFilters(type, true);
      }
    }

    // ── Storage / Restore ───────────────────────────────

    checkAndApplySavedOrder(pid, type) {
      const key = STORAGE_KEY_PREFIX + pid;
      safeStorage.get([key], (r) => {
        if (r[key]) {
          if (r[key].searchQuery) {
            State.searchQuery = r[key].searchQuery;
            const searchInput = document.getElementById("yt-search-input");
            if (searchInput) searchInput.value = State.searchQuery;
          }
          if (r[key].filterSeconds) {
            State.timeFilterSeconds = r[key].filterSeconds;
            const timeInput = document.getElementById("yt-filter-time");
            if (timeInput)
              timeInput.value =
                r[key].filterRaw || this.secondsToClock(r[key].filterSeconds);
          }

          if (State.searchQuery || State.timeFilterSeconds > 0) {
            this.reapplyVisibilityFilters(type, true);
          }

          if (r[key].order) {
            this.applyOrder(r[key].order, type, true);
            State.activeSort = r[key].mode || null;
            this.updateSortButtons();
            this.showToast("✓ Orden y filtros restaurados");
            this.startContinuousReorder(type);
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

      const t = State.pageType;
      if (!t) return;

      const container = document.querySelector(SELECTORS[t].container);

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
      if (document.getElementById("yt-sorter-panel")) return;
      let pos = { top: "auto", left: "auto", bottom: "24px", right: "24px" };
      safeStorage.get(
        [PANEL_POS_KEY, PANEL_THEME_KEY, "yt_collapsed", AUTOLOAD_KEY],
        (r) => {
          if (r[PANEL_POS_KEY]) {
            pos = {
              ...pos,
              ...r[PANEL_POS_KEY],
              bottom: "auto",
              right: "auto",
            };
          }
          this.currentTheme = r[PANEL_THEME_KEY] || this.detectYouTubeTheme();
          this.panelCollapsed = !!r.yt_collapsed;
          State.autoLoadEnabled =
            r[AUTOLOAD_KEY] !== undefined ? !!r[AUTOLOAD_KEY] : true;
          this.renderPanel(pos);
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
      this.updateSortButtons();
      this.updateUndoButton();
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
      const on = (id, fn) => {
        const btn = document.getElementById(id);
        if (btn)
          btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const t = State.pageType;
            if (t) fn(t);
          });
      };

      on("yt-min", () => this.toggleCollapse());

      on("yt-theme", () => {
        const next = this.currentTheme === "dark" ? "light" : "dark";
        this.applyTheme(next, true);
      });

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
      on("yt-undo", () => this.undo());

      // Toggle de Carga Automática
      const autoLoadCheck = document.getElementById("yt-autoload-toggle");
      if (autoLoadCheck) {
        autoLoadCheck.addEventListener("change", () => {
          State.autoLoadEnabled = autoLoadCheck.checked;
          safeStorage.set({ [AUTOLOAD_KEY]: State.autoLoadEnabled });
          const status = State.autoLoadEnabled ? "activada" : "desactivada";
          this.showToast(`Carga automática ${status}`);
          if (State.autoLoadEnabled) {
            const t = State.pageType;
            if (t) this.triggerAutoLoad(t);
          }
        });
      }

      on("yt-reset", () => {
        this.stopContinuousReorder();
        State.activeSort = null;
        State.orderMap = null;
        State.history = [];
        State.searchQuery = "";
        State.timeFilterSeconds = 0;
        this.updateSortButtons();
        this.updateUndoButton();

        const t = State.pageType;
        if (t) {
          const container = document.querySelector(SELECTORS[t].container);
          if (container) {
            container.style.removeProperty("display");
            container.style.removeProperty("flex-direction");
          }
          this.getVideoElements(t).forEach((v) => {
            v.style.removeProperty("order");
            v.style.display = "";
          });
        }

        safeStorage.remove(STORAGE_KEY_PREFIX + State.lastPlaylistId, () => {
          this.showToast("↺ Recargando…");
          setTimeout(() => location.reload(), 400);
        });
      });

      // Eventos de Búsqueda de Texto
      const searchInput = document.getElementById("yt-search-input");
      const searchClear = document.getElementById("yt-search-x");

      if (searchInput) {
        searchInput.addEventListener("input", () => {
          const val = searchInput.value;
          State.searchQuery = val.trim().toLowerCase();
          if (searchClear) searchClear.style.display = val ? "flex" : "none";
          const t = State.pageType;
          if (t) this.reapplyVisibilityFilters(t);
        });

        searchInput.addEventListener("keydown", (e) => {
          if (e.key === "Escape") {
            searchInput.value = "";
            State.searchQuery = "";
            if (searchClear) searchClear.style.display = "none";
            const t = State.pageType;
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
          const t = State.pageType;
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

        timeInput.addEventListener("keypress", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            const t = State.pageType;
            if (t) this.applyTimeFilter(t);
          }
        });
      }

      if (timeGo) {
        timeGo.addEventListener("click", (e) => {
          e.preventDefault();
          const t = State.pageType;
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

    getVideoElements(type) {
      const c = document.querySelector(SELECTORS[type].container);
      return c ? Array.from(c.querySelectorAll(SELECTORS[type].item)) : [];
    }

    extractData(v, type) {
      let dur = 0;
      const sel = SELECTORS[type];

      for (const s of sel.duration) {
        const n = v.querySelector(s);
        if (n) {
          const txt =
            n.textContent?.trim() || n.getAttribute("aria-label")?.trim();
          dur = parseDuration(txt);
          if (dur > 0) break;
        }
      }

      if (dur === 0) {
        const allSpans = v.querySelectorAll(
          "ytd-thumbnail span, span[aria-label], a[aria-label]",
        );
        for (const span of allSpans) {
          const txt = span.getAttribute("aria-label") || span.textContent || "";
          dur = parseDuration(txt);
          if (dur > 0) break;
        }
      }

      let title = "";
      const titleEl =
        v.querySelector(sel.title) ||
        v.querySelector(
          "#video-title, span#video-title, a#video-title, yt-formatted-string#video-title, .yt-lockup-view-model__title, .yt-lockup-metadata-view-model-wiz__title, h3 a, h3",
        );
      if (titleEl) {
        title =
          titleEl.getAttribute("title")?.trim() ||
          titleEl.textContent?.trim() ||
          titleEl.getAttribute("aria-label")?.trim() ||
          "";
      }
      if (!title) {
        const link = v.querySelector("a[href*='watch?v='], a#thumbnail");
        if (link) {
          title =
            link.getAttribute("title")?.trim() ||
            link.getAttribute("aria-label")?.trim() ||
            "";
        }
      }

      let vid = null;
      const link = v.querySelector(sel.videoLink);
      if (link?.href?.includes("v="))
        vid = link.href.split("v=")[1].split("&")[0];
      if (!vid && type === "playlist") vid = v.getAttribute("data-video-id");

      return { el: v, dur, title, id: vid };
    }

    // ── Sort ────────────────────────────────────────────

    sort(mode, type) {
      if (State.sorting) return;
      State.sorting = true;

      const els = this.getVideoElements(type);
      if (!els.length) {
        State.sorting = false;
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
          const res = (a.title || "").localeCompare(b.title || "", undefined, {
            numeric: true,
            sensitivity: "base",
          });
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

      const container = document.querySelector(SELECTORS[type].container);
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
          d.el.style.setProperty("order", String(i), "important");
          if (d.id) State.orderMap.set(d.id, i);
        });
      }

      if (State.lastPlaylistId) {
        const key = STORAGE_KEY_PREFIX + State.lastPlaylistId;
        const ids = data.map((d) => d.id).filter(Boolean);
        safeStorage.get([key], (r) => {
          const prev = r[key] || {};
          safeStorage.set({
            [key]: {
              mode,
              order: ids,
              filterSeconds: prev.filterSeconds,
              filterRaw: prev.filterRaw,
              searchQuery: prev.searchQuery,
              savedAt: Date.now(),
            },
          });
        });
      }

      State.activeSort = mode;
      this.updateSortButtons();

      let msg = "✓ Orden aplicado";
      if (mode === "asc") msg = "✓ Corto → Largo";
      else if (mode === "desc") msg = "✓ Largo → Corto";
      else if (mode === "title-asc") msg = "✓ Título A → Z";
      else if (mode === "title-desc") msg = "✓ Título Z → A";
      else if (mode === "random") msg = "✓ Aleatorio";

      this.showToast(msg);
      this.updateStats(type);

      this.stopContinuousReorder();
      this.startContinuousReorder(type);

      State.sorting = false;
    }

    reverseCurrentOrder(type) {
      const els = this.getVideoElements(type);
      if (!els.length) return;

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

      const container = document.querySelector(SELECTORS[type].container);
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
      this.updateSortButtons();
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

      const container = document.querySelector(SELECTORS[type].container);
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
            vidEl.style.setProperty("order", String(idx++), "important");
            videoMap.delete(id);
          }
        });
        for (const vidEl of videoMap.values()) {
          vidEl.style.setProperty("order", String(idx++), "important");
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
        this.clearTimeFilter();
        return;
      }

      this.recordHistory(`Filtrar duración (< ${formatHumanTime(maxSeconds)})`);
      State.timeFilterSeconds = maxSeconds;

      const clearBtn = document.getElementById("yt-filter-x");
      if (clearBtn) clearBtn.style.display = "flex";

      this.reapplyVisibilityFilters(type);
      if (!silent) this.showToast(`✓ Vídeos < ${formatHumanTime(maxSeconds)}`);

      if (State.lastPlaylistId) {
        const k = STORAGE_KEY_PREFIX + State.lastPlaylistId;
        safeStorage.get([k], (r) => {
          const d = r[k] || {};
          d.filterSeconds = maxSeconds;
          d.filterRaw = raw;
          safeStorage.set({ [k]: d });
        });
      }
    }

    clearTimeFilter() {
      const inp = document.getElementById("yt-filter-time");
      const clearBtn = document.getElementById("yt-filter-x");
      if (inp) inp.value = "00:00:00";
      if (clearBtn) clearBtn.style.display = "none";

      State.timeFilterSeconds = 0;
      const t = State.pageType;
      if (t) this.reapplyVisibilityFilters(t);

      if (State.lastPlaylistId) {
        const k = STORAGE_KEY_PREFIX + State.lastPlaylistId;
        safeStorage.get([k], (r) => {
          if (r[k]) {
            r[k].filterSeconds = null;
            r[k].filterRaw = null;
            safeStorage.set({ [k]: r[k] });
          }
        });
      }
    }

    /**
     * Aplica la visibilidad de los vídeos combinando:
     * 1. Búsqueda por palabra clave/título (State.searchQuery)
     * 2. Filtro de duración máxima (State.timeFilterSeconds)
     */
    reapplyVisibilityFilters(type, silent = false) {
      const els = this.getVideoElements(type);
      const query = (State.searchQuery || "").trim().toLowerCase();
      const maxSeconds = State.timeFilterSeconds || 0;

      let visibleCount = 0;
      els.forEach((v) => {
        const d = this.extractData(v, type);
        let matchSearch = true;
        let matchDuration = true;

        if (query) {
          const itemTitle = (d.title || "").toLowerCase();
          matchSearch = itemTitle.includes(query);
        }

        if (maxSeconds > 0) {
          matchDuration = d.dur > 0 && d.dur <= maxSeconds;
        }

        if (matchSearch && matchDuration) {
          v.style.removeProperty("display");
          v.classList.remove("yts-video-hidden");
          visibleCount++;
        } else {
          v.style.setProperty("display", "none", "important");
          v.classList.add("yts-video-hidden");
        }
      });

      // Manejo de estado vacío / aviso visual en el contenedor
      const container = document.querySelector(SELECTORS[type]?.container);
      let emptyNotice = document.getElementById("yts-no-results");

      if (
        container &&
        (query || maxSeconds > 0) &&
        visibleCount === 0 &&
        els.length > 0
      ) {
        if (!emptyNotice) {
          emptyNotice = document.createElement("div");
          emptyNotice.id = "yts-no-results";
          emptyNotice.className = "yts-empty-state";
          container.appendChild(emptyNotice);
        }
        emptyNotice.innerHTML = `
          <div class="yts-empty-icon">🔍</div>
          <div class="yts-empty-title">No se encontraron vídeos</div>
          <div class="yts-empty-desc">${
            query
              ? `No hay vídeos que coincidan con "${escapeHtml(query)}"`
              : "Ningún vídeo cumple con el filtro de tiempo"
          }</div>
        `;
        emptyNotice.style.setProperty("display", "flex", "important");
      } else if (emptyNotice) {
        emptyNotice.remove();
      }

      this.updateStats(type);

      // Guardar búsqueda activa
      if (State.lastPlaylistId) {
        const k = STORAGE_KEY_PREFIX + State.lastPlaylistId;
        safeStorage.get([k], (r) => {
          const d = r[k] || {};
          d.searchQuery = query || null;
          safeStorage.set({ [k]: d });
        });
      }
    }

    // ── Load All & Auto-Load ───────────────────────────

    async triggerAutoLoad(type) {
      if (State.autoLoading) return;
      const initialCount = this.getVideoElements(type).length;
      // Si ya no hay spinner de continuación, la lista ya está completa
      const container = document.querySelector(SELECTORS[type]?.container);
      const continuation = container?.querySelector(
        SELECTORS[type]?.continuation,
      );
      if (!continuation) return;

      console.log("[YT Sorter] Starting Auto-Load…");
      await this.loadAll(type, true);
    }

    async loadAll(type, isAuto = false) {
      if (State.autoLoading) return;
      State.autoLoading = true;

      const btn = document.getElementById("yt-load");
      if (btn) {
        btn.disabled = true;
        btn.textContent = isAuto ? "Cargando lista…" : "Cargando…";
      }

      let prev = 0,
        stable = 0;
      // Para auto-load usamos un límite seguro de 80 scrolls (~400 vídeos)
      const maxAttempts = isAuto ? 80 : CONFIG.maxScrollAttempts;

      for (let i = 0; i < maxAttempts && stable < 3; i++) {
        const curr = this.getVideoElements(type).length;
        window.scrollTo(0, document.documentElement.scrollHeight);
        await new Promise((r) => setTimeout(r, CONFIG.scrollDelay));
        if (curr === prev) stable++;
        else stable = 0;
        prev = curr;
      }

      State.autoLoading = false;

      if (btn) {
        btn.textContent = "⬇ Cargar todo";
        btn.disabled = false;
      }
      this.updateStats(type);

      // Si teníamos orden activo o filtros activos, reaplicar a los elementos recién descargados
      if (State.orderMap && State.activeSort) {
        this.applyOrderToCurrentElements(type);
      }
      if (State.searchQuery || State.timeFilterSeconds > 0) {
        this.reapplyVisibilityFilters(type, true);
      }

      this.showToast(`✓ ${prev} vídeos listos`);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    // ── Stats ───────────────────────────────────────────

    updateStats(type) {
      const els = this.getVideoElements(type);
      let total = 0,
        visibleCount = 0;
      els.forEach((v) => {
        const isHidden =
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
        sx,
        sy,
        il,
        it;

      header.addEventListener("mousedown", (e) => {
        if (e.target.closest("button")) return;
        e.preventDefault();
        drag = true;
        const r = panel.getBoundingClientRect();
        il = r.left;
        it = r.top;
        sx = e.clientX;
        sy = e.clientY;
        panel.style.bottom = "auto";
        panel.style.right = "auto";
        document.addEventListener("mousemove", mv);
        document.addEventListener("mouseup", up);
      });

      const mv = (e) => {
        if (!drag) return;
        panel.style.left = `${Math.max(0, il + (e.clientX - sx))}px`;
        panel.style.top = `${Math.max(0, it + (e.clientY - sy))}px`;
      };
      const up = () => {
        drag = false;
        document.removeEventListener("mousemove", mv);
        document.removeEventListener("mouseup", up);
        safeStorage.set({
          [PANEL_POS_KEY]: { top: panel.style.top, left: panel.style.left },
        });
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
