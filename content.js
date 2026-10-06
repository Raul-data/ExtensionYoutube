// YouTube Playlist Sorter v2.2 - DEFINITIVO (Persistent Order)
(function() {
  'use strict';

  const CONFIG = {
    scrollDelay: 1200,
    maxScrollAttempts: 150,
    minItemsForReady: 1,
    reorderInterval: 2000 // Reaplica orden cada 2s
  };
  
  const STORAGE_KEY_PREFIX = 'yt_playlist_sort_';
  const PANEL_POS_KEY = 'yt_sorter_pos';
  const PANEL_THEME_KEY = 'yt_sorter_theme';

  const safeStorage = {
    get: (k, cb) => { if(typeof chrome !== 'undefined' && chrome?.runtime?.id) try{chrome.storage.local.get(k, cb)}catch(e){cb({})} else cb({}); },
    set: (i, cb) => { if(typeof chrome !== 'undefined' && chrome?.runtime?.id) try{chrome.storage.local.set(i, cb||(() => {}))}catch(e){} },
    remove: (k, cb) => { if(typeof chrome !== 'undefined' && chrome?.runtime?.id) try{chrome.storage.local.remove(k, cb||(() => {}))}catch(e){} }
  };

  const State = {
    lastPlaylistId: null,
    applied: false,
    sorting: false,
    currentOrder: null,
    orderMap: null,
    reorderTimer: null, // Intervalo para reaplicar orden
    pageType: null
  };

  const SELECTORS = {
    playlist: {
      container: 'ytd-playlist-video-list-renderer #contents',
      item: 'ytd-playlist-video-renderer',
      videoLink: 'a#thumbnail',
      duration: ['span.ytd-thumbnail-overlay-time-status-renderer', '.badge-shape-wiz__text', '#text[aria-label]']
    },
    watch: {
      container: 'ytd-playlist-panel-renderer #items',
      item: 'ytd-playlist-panel-video-renderer',
      videoLink: 'a#wc-endpoint',
      duration: ['span.ytd-thumbnail-overlay-time-status-renderer', '.badge-shape-wiz__text', 'span#text']
    }
  };

  function getPageType() {
      if (location.pathname.includes('/playlist')) return 'playlist';
      if (location.pathname.includes('/watch')) return 'watch';
      return null;
  }

  function detectPlaylistChange() {
    const params = new URLSearchParams(location.search);
    const pid = params.get('list');
    if (pid !== State.lastPlaylistId) {
      console.log('[YT Sorter] Playlist changed:', State.lastPlaylistId, '→', pid);
      State.lastPlaylistId = pid;
      State.applied = false;
      State.orderMap = null;
      
      // Limpiar intervalo anterior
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
    
    if (t.includes('hour') || t.includes('minute') || t.includes('second')) {
      const h = t.match(/(\d+)\s*hour/)?.[1]||0, m = t.match(/(\d+)\s*minute/)?.[1]||0, s = t.match(/(\d+)\s*second/)?.[1]||0;
      return parseInt(h)*3600 + parseInt(m)*60 + parseInt(s);
    }
    
    const parts = t.split(':').map(p => parseInt(p, 10));
    if (parts.length === 3) return parts[0]*3600 + parts[1]*60 + parts[2];
    if (parts.length === 2) return parts[0]*60 + parts[1];
    if (parts.length === 1) return parts[0];
    
    return 0;
  }

  function formatDuration(s) {
    if (!s) return '0:00';
    const h=Math.floor(s/3600), m=Math.floor((s%3600)/60), sec=s%60;
    return h>0 ? `${h}:${m.toString().padStart(2,'0')}:${sec.toString().padStart(2,'0')}` : `${m}:${sec.toString().padStart(2,'0')}`;
  }

  function el(tag, attrs = {}, children = []) {
      const elem = document.createElement(tag);
      for (const [key, val] of Object.entries(attrs)) {
          if (key === 'style' && typeof val === 'object') {
              Object.assign(elem.style, val);
          } else if (key === 'dataset') {
              for (const [dk, dv] of Object.entries(val)) elem.dataset[dk] = dv;
          } else {
              elem[key] = val;
          }
      }
      if (tag === 'button' && !attrs.type) elem.type = 'button';
      
      children.forEach(c => {
          if (typeof c === 'string') elem.appendChild(document.createTextNode(c));
          else if (c) elem.appendChild(c);
      });
      return elem;
  }

  class PlaylistSorter {
    constructor() {
      this.currentTheme = 'dark';
      this.panelCollapsed = false;
      this.mutationObserver = null;
      this.debounceTimer = null;
      this.persistentObserver = null; // NUEVO: Observer que siempre está activo
    }

    init() {
      console.log('[YT Sorter] v3.0 DEFINITIVO - CSS Pure');
      
      this.mutationObserver = new MutationObserver(() => {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => this.tick(), 300);
      });
      this.mutationObserver.observe(document.body, { childList: true, subtree: false });
      
      this.tick();
      setInterval(() => this.ensurePanelVisible(), 5000);
    }

    ensurePanelVisible() {
      const p = document.getElementById('yt-sorter-panel');
      if (p) {
        if (p.style.display === 'none') p.style.display = 'flex';
        if (p.style.opacity === '0') p.style.opacity = '1';
        
        const rect = p.getBoundingClientRect();
        if (rect.top < -50 || rect.left < -50 || rect.right > window.innerWidth + 50) {
          p.style.top = 'auto'; 
          p.style.left = 'auto'; 
          p.style.bottom = '30px'; 
          p.style.right = '30px'; 
          safeStorage.remove(PANEL_POS_KEY);
        }
      }
    }

    tick() {
      const pageType = getPageType();
      const playlistId = detectPlaylistChange();

      if (pageType) {
        State.pageType = pageType;
        this.injectPanel(pageType);
      }

      if (!pageType || !playlistId) return;
      
      if (State.applied) return;

      const sel = SELECTORS[pageType];
      const items = document.querySelectorAll(sel.item);
      
      if (items.length < 1) return;
      
      const hasContent = Array.from(items).some(item => {
        return item.querySelector('#video-title') || 
               item.querySelector('span#video-title') ||
               item.textContent.trim().length > 10;
      });
      
      if (!hasContent) return;

      console.log('[YT Sorter] Ready, items:', items.length);
      State.applied = true;
      this.checkAndApplySavedOrder(playlistId, pageType);
      this.updateStats(pageType);
    }

    // NUEVO: Reaplica orden continuamente sin observer
    startContinuousReorder(type) {
      if (State.reorderTimer) return; // Ya está activo
      
      console.log('[YT Sorter] Starting continuous reorder');
      
      State.reorderTimer = setInterval(() => {
        if (!State.orderMap || !State.orderMap.size) return;
        
        // Reaplicar orden silenciosamente
        this.applyOrderToCurrentElements(type);
      }, CONFIG.reorderInterval);
    }

    stopContinuousReorder() {
      if (State.reorderTimer) {
        console.log('[YT Sorter] Stopping continuous reorder');
        clearInterval(State.reorderTimer);
        State.reorderTimer = null;
      }
    }

    // NUEVO: Aplica orden a elementos actuales sin recrear mapa
    applyOrderToCurrentElements(type) {
      if (!State.orderMap) return;
      
      const container = document.querySelector(SELECTORS[type].container);
      if (!container) return;
      
      // Asegurar display flex
      if (container.style.display !== 'flex') {
        container.style.display = 'flex';
        container.style.flexDirection = 'column';
      }
      
      const els = this.getVideoElements(type);
      
      els.forEach(el => {
        const id = this.extractData(el, type).id;
        if (id && State.orderMap.has(id)) {
          const expectedOrder = String(State.orderMap.get(id));
          if (el.style.order !== expectedOrder) {
            el.style.order = expectedOrder;
          }
        } else if (id) {
          // Elemento nuevo no en orden guardado
          el.style.order = String(State.orderMap.size + 1000);
        }
      });
    }

    checkAndApplySavedOrder(pid, type) {
        const key = STORAGE_KEY_PREFIX + pid;
        safeStorage.get([key], r => {
            if (r[key]?.order) {
                console.log('[YT Sorter] Auto-applying saved order');
                
                if (r[key].maxDuration) {
                    const inp = document.getElementById('yt-filter-num');
                    if(inp) inp.value = r[key].maxDuration;
                    this.applyFilter(type, true);
                }
                
                this.applyOrder(r[key].order, type, true);
                this.showToast('✓ Orden restaurado');
                
                // Iniciar reaplicación continua
                this.startContinuousReorder(type);
            }
        });
    }

    injectPanel(type) {
        if (document.getElementById('yt-sorter-panel')) return;
        
        let pos = { top: 'auto', left: 'auto', bottom: '30px', right: '30px' };
        safeStorage.get([PANEL_POS_KEY, PANEL_THEME_KEY, 'yt_collapsed'], r => {
            if (r[PANEL_POS_KEY]) { 
                pos = { ...pos, ...r[PANEL_POS_KEY], bottom: 'auto', right: 'auto' };
            }
            if (r[PANEL_THEME_KEY]) this.currentTheme = r[PANEL_THEME_KEY];
            if (r.yt_collapsed) this.panelCollapsed = true;
            
            this.renderPanel(pos);
        });
    }

    renderPanel(pos) {
        const themeIcon = this.currentTheme === 'dark' ? '☀' : '🌙';
        
        const p = el('div', { 
            id: 'yt-sorter-panel', 
            dataset: { theme: this.currentTheme },
            className: this.panelCollapsed ? 'collapsed' : '',
            style: pos
        }, [
            el('div', { id: 'yt-sorter-header', className: 'yt-sorter-header' }, [
                el('h3', {}, ['Playlist Sorter']),
                el('div', { className: 'actions' }, [
                    el('button', { id: 'yt-theme', className: 'icon-btn', title: 'Tema', type: 'button' }, [themeIcon]),
                    el('button', { id: 'yt-min', className: 'icon-btn', title: 'Minimizar', type: 'button' }, ['_'])
                ])
            ]),
            el('div', { className: 'yt-sorter-content' }, [
                el('div', { className: 'stats' }, [
                    el('span', { id: 'yt-count' }, ['0 videos']),
                    el('span', { id: 'yt-dur' }, ['0:00'])
                ]),
                el('div', { className: 'filter-row' }, [
                    el('input', { type: 'number', id: 'yt-filter-num', className: 'filter-input', placeholder: 'Min...', min: '1' }),
                    el('div', { className: 'filter-buttons' }, [
                        el('button', { id: 'yt-filter-go', className: 'yt-btn btn-primary', title: 'Aplicar', type: 'button' }, ['🔎']),
                        el('button', { id: 'yt-filter-x', className: 'yt-btn btn-outline', title: 'Limpiar', type: 'button', style: { display: 'none' } }, ['✕'])
                    ])
                ]),
                el('button', { id: 'yt-load', className: 'yt-btn btn-secondary wide', type: 'button' }, ['⬇ Cargar Todo']),
                el('div', { className: 'grid-2' }, [
                    el('button', { id: 'yt-asc', className: 'yt-btn btn-outline', type: 'button' }, ['⬆ Corto']),
                    el('button', { id: 'yt-desc', className: 'yt-btn btn-outline', type: 'button' }, ['⬇ Largo']),
                    el('button', { id: 'yt-rnd', className: 'yt-btn btn-outline', type: 'button' }, ['🎲 Mix']),
                    el('button', { id: 'yt-reset', className: 'yt-btn btn-warn', title: 'Reset', type: 'button', style: { width: '100%' } }, ['↺'])
                ])
            ])
        ]);

        document.getElementById('yt-sorter-panel')?.remove();
        document.body.appendChild(p);
        
        this.bindEvents();
        this.makeDraggable(p);
    }

    bindEvents() {
        const on = (id, fn) => {
          const btn = document.getElementById(id);
          if (btn) {
            btn.addEventListener('click', (e) => {
              e.preventDefault();
              e.stopPropagation();
              const t = State.pageType;
              if(t) fn(t);
            });
          }
        };

        on('yt-min', () => { 
            this.panelCollapsed = !this.panelCollapsed; 
            const p = document.getElementById('yt-sorter-panel');
            if(this.panelCollapsed) p?.classList.add('collapsed'); 
            else p?.classList.remove('collapsed');
            safeStorage.set({yt_collapsed: this.panelCollapsed});
        });
        
        on('yt-theme', () => {
            this.currentTheme = this.currentTheme==='dark'?'light':'dark';
            document.getElementById('yt-sorter-panel').setAttribute('data-theme', this.currentTheme);
            safeStorage.set({[PANEL_THEME_KEY]: this.currentTheme});
            
            const btn = document.getElementById('yt-theme');
            if(btn) btn.textContent = this.currentTheme === 'dark' ? '☀' : '🌙';
        });

        on('yt-load', t => this.loadAll(t));
        on('yt-asc', t => this.sort('asc', t));
        on('yt-desc', t => this.sort('desc', t));
        on('yt-rnd', t => this.sort('random', t));
        
        on('yt-reset', t => {
             this.stopContinuousReorder();
             safeStorage.remove(STORAGE_KEY_PREFIX + State.lastPlaylistId, () => {
                 this.showToast('Recargando...');
                 setTimeout(() => location.reload(), 500);
             });
        });
        
        on('yt-filter-go', t => this.applyFilter(t));
        on('yt-filter-x', t => this.clearFilter(t));
        
        const filterInput = document.getElementById('yt-filter-num');
        if (filterInput) {
          filterInput.addEventListener('keypress', e => {
            if(e.key==='Enter'){ 
                e.preventDefault(); 
                const t = State.pageType; 
                if(t) this.applyFilter(t); 
            }
          });
        }
    }

    getVideoElements(type) {
        const c = document.querySelector(SELECTORS[type].container);
        return c ? Array.from(c.querySelectorAll(SELECTORS[type].item)) : [];
    }

    extractData(el, type) {
        let dur = 0;
        const sel = SELECTORS[type];
        
        for (const s of sel.duration) {
            const n = el.querySelector(s);
            if (n) {
                const txt = n.textContent?.trim() || n.getAttribute('aria-label')?.trim();
                if (txt) { 
                  dur = parseDuration(txt); 
                  break; 
                }
            }
        }

        let vid = null;
        const link = el.querySelector(sel.videoLink);
        if(link?.href?.includes('v=')) vid = link.href.split('v=')[1].split('&')[0];
        if(!vid && type==='playlist') vid = el.getAttribute('data-video-id');
        
        return { el, dur, id: vid };
    }

    sort(mode, type) {
        if (State.sorting) {
          console.log('[YT Sort] Already sorting');
          return;
        }
        
        State.sorting = true;
        console.log('[YT Sort] Starting:', mode);

        const els = this.getVideoElements(type);
        if (els.length === 0) {
            console.log('[YT Sort] No videos found');
            State.sorting = false;
            return this.showToast('⚠ No se encontraron videos');
        }

        const data = els.map(e => this.extractData(e, type));
        console.log('[YT Sort] Videos:', data.length);

        // Sort logic
        if (mode === 'random') {
            for (let i = data.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [data[i], data[j]] = [data[j], data[i]];
            }
        } else {
            data.sort((a,b) => {
              if (!a.dur && !b.dur) return 0;
              if (!a.dur) return 1;
              if (!b.dur) return -1;
              return mode==='asc' ? a.dur - b.dur : b.dur - a.dur;
            });
        }

        // Apply order + CREAR MAPA
        const container = document.querySelector(SELECTORS[type].container);
        if(container) {
            container.style.display = 'flex';
            container.style.flexDirection = 'column';
            
            // CRÍTICO: Crear mapa de videoId -> orden
            State.orderMap = new Map();
            
            data.forEach((d, index) => {
                d.el.style.order = String(index);
                if (d.id) {
                  State.orderMap.set(d.id, index);
                }
            });
        }
        
        window.scrollTo({top:0, behavior:'smooth'});
        
        // Save
        if(State.lastPlaylistId) {
             const key = STORAGE_KEY_PREFIX + State.lastPlaylistId;
             const ids = data.map(d=>d.id).filter(Boolean);
             
             console.log('[YT Sort] Saving:', ids.length);
             
             safeStorage.get([key], r => {
                 const prev = r[key] || {};
                 safeStorage.set({
                   [key]: { 
                     mode, 
                     order: ids, 
                     maxDuration: prev.maxDuration, 
                     savedAt: Date.now() 
                   }
                 });
             });
        }
        
        const toastMsg = mode==='asc' ? '✓ Corto→Largo' : 
                         mode==='desc' ? '✓ Largo→Corto' : 
                         '✓ Aleatorio';
        this.showToast(toastMsg);
        this.updateStats(type);
        
        // Iniciar reaplicación continua
        this.stopContinuousReorder(); // Para el anterior si existe
        this.startContinuousReorder(type);
        
        State.sorting = false;
        console.log('[YT Sort] Done');
    }

    applyOrder(ids, type, silent = false) {
        if(!ids || !ids.length) return;
        
        console.log('[YT Sort] Applying order:', ids.length);
        
        // Crear mapa
        State.orderMap = new Map();
        ids.forEach((id, index) => {
          State.orderMap.set(id, index);
        });
        
        const videoMap = new Map();
        els.forEach(e => { 
          const d=this.extractData(e, type); 
          if(d.id) videoMap.set(d.id, e); 
        });

        const container = document.querySelector(SELECTORS[type].container);
        if(container) {
            container.style.display = 'flex';
            container.style.flexDirection = 'column';
            
            let index = 0;
            ids.forEach(id => { 
                const el = videoMap.get(id); 
                if(el) { 
                    el.style.order = String(index++);
                    videoMap.delete(id); 
                } 
            });
            
            for(const el of videoMap.values()) {
                el.style.order = String(index++);
            }
        }
        
        
        if (!silent) {
          this.showToast('✓ Aplicado');
        }
        this.updateStats(type);
    }

    applyFilter(type, silent = false) {
        const inp = document.getElementById('yt-filter-num');
        const max = parseInt(inp?.value || 0);
        if(!max) return;

        let c = 0;
        this.getVideoElements(type).forEach(el => {
            const d = this.extractData(el, type).dur;
            if(d > 0 && d > max*60) {
              el.style.display='none';
            } else { 
              el.style.display=''; 
              c++; 
            }
        });
        
        document.getElementById('yt-filter-x').style.display='block';
        if (!silent) {
          this.showToast(`🔍 < ${max} min`);
        }
        this.updateStats(type);
        
        if(State.lastPlaylistId) {
            const k = STORAGE_KEY_PREFIX + State.lastPlaylistId;
            safeStorage.get([k], r => {
                const data = r[k] || {}; 
                data.maxDuration=max;
                safeStorage.set({[k]: data});
            });
        }
    }

    clearFilter(type) {
        document.getElementById('yt-filter-num').value='';
        document.getElementById('yt-filter-x').style.display='none';
        this.getVideoElements(type).forEach(e => e.style.display='');
        this.updateStats(type);
        
        if(State.lastPlaylistId) {
            const k = STORAGE_KEY_PREFIX + State.lastPlaylistId;
            safeStorage.get([k], r => { 
              if(r[k]) { 
                r[k].maxDuration=null; 
                safeStorage.set({[k]: r[k]}); 
              } 
            });
        }
    }

    async loadAll(type) {
        const btn = document.getElementById('yt-load');
        if(btn) {
          btn.disabled = true;
          btn.textContent='Cargando...';
        }
        
        let prev=0, stable=0;
        for(let i=0; i<CONFIG.maxScrollAttempts && stable<3; i++) {
             const curr = this.getVideoElements(type).length;
             window.scrollTo(0, document.documentElement.scrollHeight);
             await new Promise(r=>setTimeout(r, CONFIG.scrollDelay));
             
             if(curr==prev) stable++; 
             else stable=0;
             prev=curr;
        }
        
        if(btn) {
          btn.textContent='✓ Cargado';
          btn.disabled = false;
        }
        
        this.updateStats(type);
        this.showToast(`✓ ${prev} videos cargados`);
        window.scrollTo({top:0, behavior:'smooth'});
    }

    updateStats(type) {
        const els = this.getVideoElements(type);
        let t=0, c=0;
        els.forEach(e => { 
          if(e.style.display!=='none') { 
            const d=this.extractData(e, type).dur; 
            if(d){t+=d; c++;} 
          } 
        });
        
        const ec = document.getElementById('yt-count');
        const ed = document.getElementById('yt-dur');
        if(ec) ec.textContent = `${c} videos`;
        if(ed) ed.textContent = formatDuration(t);
    }

    makeDraggable(el) {
        const h = el.querySelector('#yt-sorter-header');
        if (!h) return;
        
        let drag=false, sx, sy, il, it;
        h.addEventListener('mousedown', e => {
            if(e.target.closest('button')) return;
            e.preventDefault(); 
            drag=true;
            const r=el.getBoundingClientRect(); 
            il=r.left; 
            it=r.top; 
            sx=e.clientX; 
            sy=e.clientY;
            el.style.bottom='auto'; 
            el.style.right='auto';
            document.addEventListener('mousemove', mv); 
            document.addEventListener('mouseup', up);
        });
        
        const mv = e => { 
          if(!drag)return; 
          el.style.left=`${Math.max(0,il+(e.clientX-sx))}px`; 
          el.style.top=`${Math.max(0,it+(e.clientY-sy))}px`; 
        };
        
        const up = () => { 
          drag=false; 
          document.removeEventListener('mousemove', mv); 
          document.removeEventListener('mouseup', up); 
          safeStorage.set({[PANEL_POS_KEY]: {top:el.style.top, left:el.style.left}}); 
        };
    }

    showToast(msg, auto=true) {
        let t = document.getElementById('yt-sorter-toast');
        if(!t) { 
          t=document.createElement('div'); 
          t.id='yt-sorter-toast'; 
          t.className='yt-toast'; 
          document.body.appendChild(t); 
        }
        t.innerText = msg; 
        t.classList.add('visible');
        if(auto) setTimeout(()=>t.classList.remove('visible'), 3000);
    }
  }

  const sorter = new PlaylistSorter();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => sorter.init());
  } else {
    sorter.init();
  }
})();
