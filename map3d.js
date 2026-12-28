/* =====================================================================
   PowerPace — Estrada 3D (4 Camadas de Exploração & Imersão)
   1. Biomas temáticos (0-3 Parque/Cidade, 3-7 Serra/Floresta,
      7-10+ Litoral/Mirante) com transição suave nos 300 m finais.
   2. Marcos visíveis à distância, pórticos de km/5km e bifurcações.
   3. FOV dinâmico, banking nas curvas, ciclo solar/postes noturnos
      e fantasmas (PR Ghost + Pacer constante).
   4. Minimapa 2D "Fog of War" persistido em localStorage + streaming
      de cenário (800 m à frente / 200 m atrás).
   Personagem: assets/map3d/Xbot.glb (Three.js r128 · MIT).
   ===================================================================== */
(() => {
  'use strict';

  const $ = id => document.getElementById(id);

  const RENDER_ART_CONFIG = {
    baseFov: 54,
    maxFovBoost: 8,
    camBackRun: 5.2,
    camBackBike: 4.5,
    camHeightRun: 2.35,
    camHeightBike: 1.88,
    camDamping: 5.4,
    shadowMapSize: 4096,
    shadowFrustum: 68,
    shadowNear: 10,
    shadowFar: 380,
    shadowBias: -0.0002,
    shadowNormalBias: 0.04,
    shadowRadius: 1.6,
    bloomEnabled: true,
    bloomThreshold: 0.88,
    bloomStrength: 0.24,
    bloomRadius: 0.42
  };

  const ASSETS = {
    bot: 'assets/map3d/Xbot.glb'
  };

  const TOD_MODES = [
    { id: 'auto', label: 'Ciclo' },
    { id: 'day', label: 'Dia' },
    { id: 'sunset', label: 'Tarde' },
    { id: 'night', label: 'Noite' }
  ];

  const VALID_MODES = ['road3d', 'canvas', 'minimal', 'youtube'];
  const getLS = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } };
  const setLS = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

  let bgMode = (() => {
    const m = getLS('bgMode', 'road3d');
    return VALID_MODES.includes(m) ? m : 'road3d';
  })();
  let tod = (() => {
    const t = getLS('pp3d_tod', 'auto');
    return TOD_MODES.some(x => x.id === t) ? t : 'auto';
  })();
  const VALID_BIOMES = ['park', 'mountain', 'coast'];
  let startBiome = (() => {
    const b = getLS('pp3d_start_biome', 'park');
    return VALID_BIOMES.includes(b) ? b : 'park';
  })();
  let camMode = getLS('pp3d_cam', '3rd') === '1st' ? '1st' : '3rd';
  let showGhosts = getLS('pp3d_ghosts', '1') !== '0';
  let showMinimap = getLS('pp3d_minimap', '1') !== '0';
  let showElev = getLS('pp3d_elev', '0') === '1';

  /* ---------- Persistência de Exploração (Fog of War + PR) ---------- */
  const EXPLORE_KEY = 'pp3d_explore_v1';
  const SEG_BUCKET = 100; // 100 células por volta de 10 km
  let explore = (() => {
    try {
      const raw = JSON.parse(getLS(EXPLORE_KEY, '{}'));
      return {
        segs: raw.segs || {},          // { "0":1, "1":1, ... }
        forks: raw.forks || {},        // { "park_fork:hill":1 }
        totalKm: Number(raw.totalKm) || 0,
        prRunMs: Number(raw.prRunMs) || 3.15,   // ~5:17/km padrão até primeiro treino
        prBikeMs: Number(raw.prBikeMs) || 8.33  // ~30 km/h padrão
      };
    } catch {
      return { segs: {}, forks: {}, totalKm: 0, prRunMs: 3.15, prBikeMs: 8.33 };
    }
  })();

  let exploreDirty = false;
  let minimapBaseDirty = true;
  let lastSaveTime = 0;
  function markExplored(sDist, choices) {
    const B = window.PPWorldBiomes;
    if (!B) return;
    const d = ((sDist % B.LOOP_LEN) + B.LOOP_LEN) % B.LOOP_LEN;
    const idx = Math.floor(d / SEG_BUCKET);
    if (!explore.segs[idx]) {
      explore.segs[idx] = 1;
      exploreDirty = true;
      minimapBaseDirty = true;
    }
    const fk = B.activeForkChoice(sDist, choices);
    if (fk) {
      const fkKey = `${fk.fork.id}:${fk.option.id}`;
      if (!explore.forks[fkKey]) {
        explore.forks[fkKey] = 1;
        exploreDirty = true;
      }
    }
  }
  function saveExplore(force) {
    const now = performance.now();
    if (!exploreDirty && !force) return;
    if (!force && now - lastSaveTime < 4000) return;
    lastSaveTime = now;
    exploreDirty = false;
    setLS(EXPLORE_KEY, JSON.stringify(explore));
  }

  /* ---------- Som ambiente discreto ao cruzar KM (Web Audio API) ---------- */
  let audioCtx = null;
  function playMilestoneChime(isMajor) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      const now = audioCtx.currentTime;
      const notes = isMajor ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880.0];
      notes.forEach((freq, i) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.09);
        gain.gain.setValueAtTime(0.0001, now + i * 0.09);
        gain.gain.exponentialRampToValueAtTime(isMajor ? 0.07 : 0.045, now + i * 0.09 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.55);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + i * 0.09);
        osc.stop(now + i * 0.09 + 0.6);
      });
    } catch {}
  }

  /* ---------- GPX opcional (barra de altimetria) ---------- */
  let gpxData = null;
  function parseGPX(text, fileName) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const trkpts = Array.from(doc.querySelectorAll('trkpt, rtept'));
    if (trkpts.length < 2) return null;
    const pts = [];
    let prevLat = null, prevLon = null, totalD = 0;
    let minE = Infinity, maxE = -Infinity;
    const rad = Math.PI / 180;
    for (const el of trkpts) {
      const lat = parseFloat(el.getAttribute('lat'));
      const lon = parseFloat(el.getAttribute('lon'));
      const eleEl = el.querySelector('ele');
      const ele = eleEl ? parseFloat(eleEl.textContent) : 0;
      if (!isFinite(lat) || !isFinite(lon)) continue;
      if (prevLat !== null) {
        const dLat = (lat - prevLat) * rad;
        const dLon = (lon - prevLon) * rad;
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(prevLat * rad) * Math.cos(lat * rad) * Math.sin(dLon / 2) ** 2;
        totalD += 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      }
      prevLat = lat; prevLon = lon;
      const e = isFinite(ele) ? ele : 0;
      if (e < minE) minE = e;
      if (e > maxE) maxE = e;
      pts.push({ d: totalD, e });
    }
    if (pts.length < 2 || totalD <= 0) return null;
    return { name: fileName || 'GPX', pts, totalD, minE, maxE };
  }
  function sampleGPX(distM) {
    if (!gpxData) return null;
    const d = ((distM % gpxData.totalD) + gpxData.totalD) % gpxData.totalD;
    const pts = gpxData.pts;
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].d <= d) lo = mid; else hi = mid;
    }
    const p0 = pts[lo], p1 = pts[hi];
    const span = Math.max(0.01, p1.d - p0.d);
    const t = Math.max(0, Math.min(1, (d - p0.d) / span));
    return { d, e: p0.e + (p1.e - p0.e) * t, grade: ((p1.e - p0.e) / span) * 100 };
  }
  function drawElevBar(distM) {
    const bar = $('elev-bar');
    if (!bar) return;
    const inTrans = $('trans') && !$('trans').hidden;
    const shouldShow = showElev && !!gpxData && bgMode !== 'youtube' && !$('s3')?.hidden && !inTrans;
    bar.hidden = !shouldShow;
    if (!shouldShow) return;
    const cv = $('elev-cv'), info = $('elev-grade');
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    const range = Math.max(10, gpxData.maxE - gpxData.minE);
    ctx.beginPath();
    ctx.moveTo(0, H);
    gpxData.pts.forEach(p => {
      ctx.lineTo((p.d / gpxData.totalD) * W, H - 4 - ((p.e - gpxData.minE) / range) * (H - 10));
    });
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fillStyle = 'rgba(198,240,43,0.18)';
    ctx.fill();
    ctx.beginPath();
    gpxData.pts.forEach((p, i) => {
      const x = (p.d / gpxData.totalD) * W;
      const y = H - 4 - ((p.e - gpxData.minE) / range) * (H - 10);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#c6f02b'; ctx.lineWidth = 2; ctx.stroke();
    const sm = sampleGPX(distM);
    if (sm) {
      const mx = (sm.d / gpxData.totalD) * W;
      const my = H - 4 - ((sm.e - gpxData.minE) / range) * (H - 10);
      ctx.beginPath(); ctx.arc(mx, my, 4, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
      if (info) info.textContent = `${sm.grade >= 0 ? '+' : ''}${sm.grade.toFixed(1)}% · ${Math.round(sm.e)} m`;
    }
  }

  /* ---------- UI da Etapa 2 (Percursos) ---------- */
  function renderMapCard() {
    const grid = $('map-grid');
    if (!grid) return;
    const pct = Math.min(100, Math.round((Object.keys(explore.segs).length / 100) * 100));
    grid.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'map-card active';
    card.setAttribute('role', 'radio');
    card.setAttribute('aria-checked', 'true');
    card.style.gridColumn = '1 / -1';
    card.style.cursor = 'default';
    card.innerHTML =
      '<div class="map-card-body">' +
        '<div class="map-card-top">' +
          '<strong>Rota Progressiva 10K+ · Streaming</strong>' +
          `<span class="map-card-meta">${pct}% descoberto</span>` +
        '</div>' +
        '<p><strong>0–3 km</strong> Parque / Cidade · <strong>3–7 km</strong> Serra / Floresta · <strong>7–10+ km</strong> Litoral / Mirante. Texturas PBR procedurais, marcos à distância, bifurcações, fantasmas (PR / Pacer) e Fog of War salvo neste aparelho.</p>' +
      '</div>';
    grid.appendChild(card);
  }

  function renderTodButtons() {
    const grp = $('s2-tod-group');
    if (!grp) return;
    grp.innerHTML = '';
    TOD_MODES.forEach(m => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 's2-tod-btn' + (m.id === tod ? ' active' : '');
      b.textContent = m.label;
      b.onclick = () => {
        tod = m.id;
        setLS('pp3d_tod', tod);
        renderTodButtons();
        syncHudButtons();
      };
      grp.appendChild(b);
    });
  }

  function renderBiomeButtons() {
    const grp = $('s2-biome-group');
    if (!grp) return;
    const biomes = window.PPWorldBiomes?.BIOMES || [
      { id: 'park', name: 'Parque / Cidade', start: 0, end: 3000, accent: '#c6f02b' },
      { id: 'mountain', name: 'Serra / Floresta', start: 3000, end: 7000, accent: '#34d399' },
      { id: 'coast', name: 'Litoral / Mirante', start: 7000, end: 10000, accent: '#38bdf8' }
    ];
    const subs = {
      park: 'Km 0 · Urbano',
      mountain: 'Km 3 · Montanha',
      coast: 'Km 7 · Oceano'
    };
    grp.innerHTML = '';
    biomes.forEach(item => {
      const active = item.id === startBiome;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 's2-biome-btn' + (active ? ' active' : '');
      b.dataset.biome = item.id;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', active ? 'true' : 'false');
      b.style.setProperty('--biome-accent', item.accent || '#c6f02b');
      b.innerHTML = `<strong>${item.name}</strong><span>${subs[item.id] || `Km ${Math.round(item.start / 1000)}`}</span>`;
      b.onclick = () => {
        startBiome = item.id;
        setLS('pp3d_start_biome', startBiome);
        renderBiomeButtons();
      };
      grp.appendChild(b);
    });
  }

  function updateGpxUI() {
    const st = $('s2-gpx-status');
    const clr = $('s2-gpx-clear');
    const chk = $('elev-toggle');
    if (chk) chk.checked = showElev;
    if (gpxData) {
      if (st) st.textContent = `GPX carregado: ${gpxData.name} (${(gpxData.totalD / 1000).toFixed(2)} km · ${Math.round(gpxData.minE)}–${Math.round(gpxData.maxE)} m).`;
      if (clr) clr.hidden = false;
    } else {
      if (st) st.textContent = 'Padrão ativo: elevação dinâmica dos biomas e bifurcações (sem arquivo GPX).';
      if (clr) clr.hidden = true;
    }
  }

  function syncModeUI() {
    const sel = $('bg-mode');
    if (sel && sel.value !== bgMode) sel.value = bgMode;
    document.querySelectorAll('#bg-picker .bg-opt').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.bg === bgMode);
    });
    const r3dBox = $('s2-road3d-box');
    const ytBox = $('s2-yt-box');
    const ytOpts = $('yt-opts');
    if (r3dBox) r3dBox.hidden = bgMode !== 'road3d';
    if (ytBox) ytBox.hidden = bgMode !== 'youtube';
    if (ytOpts) ytOpts.style.opacity = bgMode === 'youtube' ? '1' : '0.45';
    document.body.classList.toggle('r3d', bgMode === 'road3d');
    applyStageLayers();
  }

  function setMode(next) {
    if (!VALID_MODES.includes(next)) return;
    bgMode = next;
    setLS('bgMode', bgMode);
    syncModeUI();
  }

  /* ---------- Overlays da Prova (Toast KM, Bifurcação, Minimapa) ---------- */
  let minimapEl = null, minimapCv = null, minimapMeta = null;
  let toastEl = null, toastTimer = 0;
  let forkEl = null, activePromptFork = null;

  function ensureOverlays() {
    const stage = $('stage');
    if (!stage) return;

    if (!minimapEl) {
      minimapEl = document.createElement('div');
      minimapEl.id = 'map3d-minimap';
      minimapEl.innerHTML =
        '<div class="mm-head"><span id="mm-biome">Parque / Cidade</span><b id="mm-pct">0%</b></div>' +
        '<canvas id="mm-cv" width="200" height="120"></canvas>' +
        '<div class="mm-foot"><span id="mm-grade">0.0%</span><span id="mm-next">Marco: 1.5 km</span></div>';
      stage.appendChild(minimapEl);
      minimapCv = minimapEl.querySelector('#mm-cv');
      minimapMeta = {
        biome: minimapEl.querySelector('#mm-biome'),
        pct: minimapEl.querySelector('#mm-pct'),
        grade: minimapEl.querySelector('#mm-grade'),
        next: minimapEl.querySelector('#mm-next')
      };
    }

    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'map3d-toast';
      toastEl.hidden = true;
      stage.appendChild(toastEl);
    }

    if (!forkEl) {
      forkEl = document.createElement('div');
      forkEl.id = 'map3d-fork';
      forkEl.hidden = true;
      stage.appendChild(forkEl);
    }
  }

  function showToast(title, sub, accent) {
    ensureOverlays();
    if (!toastEl) return;
    toastEl.innerHTML = `<strong style="color:${accent || '#c6f02b'}">${title}</strong><span>${sub || ''}</span>`;
    toastEl.hidden = false;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('show');
      setTimeout(() => { if (toastEl && !toastEl.classList.contains('show')) toastEl.hidden = true; }, 320);
    }, 3400);
  }

  function hideForkPrompt() {
    activePromptFork = null;
    if (forkEl) forkEl.hidden = true;
  }

  function chooseFork(forkId, branchId) {
    state.choices[forkId] = branchId;
    const B = window.PPWorldBiomes;
    const fk = B.FORKS.find(x => x.id === forkId);
    const opt = fk && fk.options[branchId];
    if (opt) showToast(`ROTA ESCOLHIDA · ${opt.label.toUpperCase()}`, opt.desc, '#38bdf8');
    hideForkPrompt();
  }

  function maybeShowForkPrompt(sDist) {
    const B = window.PPWorldBiomes;
    if (!B || !forkEl) return;
    if ($('trans') && !$('trans').hidden) { hideForkPrompt(); return; }
    const d = ((sDist % B.LOOP_LEN) + B.LOOP_LEN) % B.LOOP_LEN;
    const loopIdx = Math.floor(sDist / B.LOOP_LEN);
    const match = B.FORKS.find(f => d >= f.triggerDist && d < f.startDist && !state.choices[`${loopIdx}:${f.id}:done`]);
    if (!match) {
      if (activePromptFork && (d >= activePromptFork.startDist || d < activePromptFork.triggerDist)) hideForkPrompt();
      return;
    }
    if (activePromptFork && activePromptFork.id === match.id) return;
    activePromptFork = match;
    const keys = Object.keys(match.options);
    const rem = Math.max(0, Math.round(match.startDist - d));
    forkEl.innerHTML =
      `<div class="fk-title">Bifurcação em ${rem} m — escolha sua rota</div>` +
      '<div class="fk-btns">' +
      keys.map((k, i) => {
        const o = match.options[k];
        return `<button type="button" data-fk="${match.id}" data-br="${k}"><em>${i + 1}</em><strong>${o.label}</strong><small>${o.desc}</small></button>`;
      }).join('') +
      '</div>';
    forkEl.querySelectorAll('button').forEach(btn => {
      btn.onclick = () => {
        state.choices[`${loopIdx}:${match.id}:done`] = 1;
        chooseFork(btn.dataset.fk, btn.dataset.br);
      };
    });
    forkEl.hidden = false;
  }

  /* ---------- Minimapa 2D "Fog of War" (pré-renderizado em offscreen) ---------- */
  let minimapBaseCv = null;
  function mmPointAt(distM, W, H, B) {
    const cx = W / 2, cy = H / 2 + 2;
    const rx = W * 0.40, ry = H * 0.35;
    const a = (((distM % B.LOOP_LEN) + B.LOOP_LEN) % B.LOOP_LEN) / B.LOOP_LEN * Math.PI * 2 - Math.PI * 0.5;
    const wobble = 1 + 0.14 * Math.sin(a * 3) + 0.08 * Math.cos(a * 2);
    return [cx + Math.cos(a) * rx * wobble, cy + Math.sin(a) * ry * (1 + 0.08 * Math.sin(a * 2))];
  }

  function ensureMinimapBase(W, H, B) {
    if (!minimapBaseCv) {
      minimapBaseCv = document.createElement('canvas');
      minimapBaseCv.width = W;
      minimapBaseCv.height = H;
      minimapBaseDirty = true;
    } else if (minimapBaseCv.width !== W || minimapBaseCv.height !== H) {
      minimapBaseCv.width = W;
      minimapBaseCv.height = H;
      minimapBaseDirty = true;
    }
    if (!minimapBaseDirty) return minimapBaseCv;
    minimapBaseDirty = false;
    const bctx = minimapBaseCv.getContext('2d');
    bctx.clearRect(0, 0, W, H);
    bctx.fillStyle = 'rgba(10,12,15,0.22)';
    bctx.fillRect(0, 0, W, H);
    bctx.lineCap = 'round';
    for (let i = 0; i < 100; i++) {
      const p0 = mmPointAt(i * 100, W, H, B);
      const p1 = mmPointAt((i + 1) * 100, W, H, B);
      const lit = !!explore.segs[i];
      bctx.beginPath();
      bctx.moveTo(p0[0], p0[1]);
      bctx.lineTo(p1[0], p1[1]);
      if (lit) {
        bctx.strokeStyle = B.getBiomeBlend(i * 100).primary.accent;
        bctx.lineWidth = 4.2;
      } else {
        bctx.strokeStyle = 'rgba(148,163,184,0.35)';
        bctx.lineWidth = 2.6;
      }
      bctx.stroke();
    }
    B.LANDMARKS.forEach(lm => {
      const [lx, ly] = mmPointAt(lm.dist, W, H, B);
      bctx.beginPath();
      bctx.arc(lx, ly, 3.0, 0, Math.PI * 2);
      bctx.fillStyle = '#e2e8f0';
      bctx.fill();
    });
    return minimapBaseCv;
  }

  function drawMinimap(sDist, grade, ghostState) {
    if (!minimapEl || !minimapCv) return;
    const inTrans = $('trans') && !$('trans').hidden;
    const visible = showMinimap && bgMode === 'road3d' && !$('s3')?.hidden && !inTrans;
    minimapEl.hidden = !visible;
    if (!visible) return;
    const B = window.PPWorldBiomes;
    const ctx = minimapCv.getContext('2d');
    const W = minimapCv.width, H = minimapCv.height;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(ensureMinimapBase(W, H, B), 0, 0);

    // Fantasmas
    if (ghostState?.pr?.enabled) {
      const [gx, gy] = mmPointAt(ghostState.pr.s, W, H, B);
      ctx.beginPath(); ctx.arc(gx, gy, 3.2, 0, Math.PI * 2); ctx.fillStyle = '#38bdf8'; ctx.fill();
    }
    if (ghostState?.pacer?.enabled) {
      const [px, py] = mmPointAt(ghostState.pacer.s, W, H, B);
      ctx.beginPath(); ctx.arc(px, py, 3.2, 0, Math.PI * 2); ctx.fillStyle = '#f59e0b'; ctx.fill();
    }

    // Atleta atual
    const [ax, ay] = mmPointAt(sDist, W, H, B);
    ctx.beginPath(); ctx.arc(ax, ay, 5.2, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.beginPath(); ctx.arc(ax, ay, 3.2, 0, Math.PI * 2); ctx.fillStyle = '#c6f02b'; ctx.fill();

    // Textos do cabeçalho / rodapé
    const blend = B.getBiomeBlend(sDist);
    const pct = Math.min(100, Math.round((Object.keys(explore.segs).length / 100) * 100));
    minimapMeta.biome.textContent = blend.primary.name;
    minimapMeta.biome.style.color = blend.primary.accent;
    minimapMeta.pct.textContent = `${pct}%`;
    minimapMeta.grade.textContent = `${grade >= 0 ? '+' : ''}${(grade * 100).toFixed(1)}%`;

    const d = blend.d;
    const nextLm = B.LANDMARKS.find(l => l.dist > d) || { dist: B.LOOP_LEN + B.LANDMARKS[0].dist, name: B.LANDMARKS[0].name };
    const distToLm = Math.max(0, nextLm.dist - d);
    minimapMeta.next.textContent = `${nextLm.name.split(' ')[0]} · ${(distToLm / 1000).toFixed(2)} km`;
  }

  /* ---------- Botões do HUD ---------- */
  let camBtn = null, todBtn = null, ghostBtn = null;
  function ensureHudButtons() {
    const wrap = document.querySelector('.hud-btns');
    if (!wrap) return;
    if (!camBtn) {
      camBtn = document.createElement('button');
      camBtn.id = 'cam-btn'; camBtn.type = 'button';
      camBtn.onclick = () => { camMode = camMode === '3rd' ? '1st' : '3rd'; setLS('pp3d_cam', camMode); syncHudButtons(); };
      wrap.insertBefore(camBtn, wrap.firstChild);
    }
    if (!todBtn) {
      todBtn = document.createElement('button');
      todBtn.id = 'tod-btn'; todBtn.type = 'button';
      todBtn.onclick = () => {
        const i = TOD_MODES.findIndex(x => x.id === tod);
        tod = TOD_MODES[(i + 1) % TOD_MODES.length].id;
        setLS('pp3d_tod', tod);
        renderTodButtons();
        syncHudButtons();
      };
      wrap.insertBefore(todBtn, camBtn.nextSibling);
    }
    if (!ghostBtn) {
      ghostBtn = document.createElement('button');
      ghostBtn.id = 'ghost-btn'; ghostBtn.type = 'button';
      ghostBtn.onclick = () => { showGhosts = !showGhosts; setLS('pp3d_ghosts', showGhosts ? '1' : '0'); syncHudButtons(); };
      wrap.insertBefore(ghostBtn, todBtn.nextSibling);
    }
    syncHudButtons();
  }

  function syncHudButtons() {
    const active = bgMode === 'road3d';
    if (camBtn) { camBtn.hidden = !active; camBtn.textContent = camMode === '1st' ? '1ª pessoa' : '3ª pessoa'; }
    if (todBtn) { todBtn.hidden = !active; todBtn.textContent = (TOD_MODES.find(x => x.id === tod) || TOD_MODES[0]).label; }
    if (ghostBtn) { ghostBtn.hidden = !active; ghostBtn.textContent = showGhosts ? 'Pacers ON' : 'Pacers OFF'; }
  }

  /* ---------- Camada "Foco no Treino" (canvas leve 2D) ---------- */
  let cvRaf = 0, cvLast = 0, cvOffset = 0;
  function stopCanvas() { if (cvRaf) { cancelAnimationFrame(cvRaf); cvRaf = 0; } }
  function startCanvas() {
    const cv = $('bg-canvas');
    if (!cv || cvRaf) return;
    cvLast = performance.now();
    const loop = now => {
      cvRaf = requestAnimationFrame(loop);
      if (bgMode !== 'canvas' || $('s3')?.hidden) { stopCanvas(); return; }
      const dt = Math.min(0.1, (now - cvLast) / 1000);
      cvLast = now;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = cv.clientWidth || window.innerWidth;
      const h = cv.clientHeight || window.innerHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      }
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!document.body.classList.contains('paused')) cvOffset += (readSpeedKmh() / 3.6) * dt * 0.6;
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#0f1318'); grad.addColorStop(0.45, '#182026'); grad.addColorStop(1, '#0b0d0f');
      ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);
      const hor = h * 0.42;
      ctx.strokeStyle = 'rgba(198,240,43,0.12)'; ctx.lineWidth = 1;
      for (let i = 0; i < 12; i++) {
        const p = ((i / 12) + (cvOffset * 0.18) % 1 + 1) % 1;
        const y = hor + (p * p) * (h - hor);
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
      [-1.4, -0.5, 0.5, 1.4].forEach((lx, idx) => {
        ctx.beginPath(); ctx.moveTo(w / 2 + lx * 14, hor); ctx.lineTo(w / 2 + lx * w * 0.38, h);
        ctx.strokeStyle = (idx === 1 || idx === 2) ? 'rgba(198,240,43,0.45)' : 'rgba(255,255,255,0.12)';
        ctx.lineWidth = (idx === 1 || idx === 2) ? 2 : 1; ctx.stroke();
      });
      drawElevBar(readDistM());
    };
    cvRaf = requestAnimationFrame(loop);
  }

  /* ---------- Leitura de telemetria ---------- */
  function readSpeedKmh() { const n = parseFloat($('v')?.textContent || '0'); return isFinite(n) && n >= 0 ? n : 0; }
  function readCadence() { const n = parseFloat($('c')?.textContent || '0'); return isFinite(n) && n >= 0 ? n : 0; }
  function readDistM() { const km = parseFloat($('d')?.textContent || '0'); return isFinite(km) && km >= 0 ? km * 1000 : 0; }
  function readIsBike() { return ($('cu')?.textContent || '').toLowerCase().includes('rpm'); }
  function readDemoMult() {
    const demo = $('demo'), sx = $('sx');
    if (demo && demo.checked && sx) { const m = parseFloat(sx.value); return isFinite(m) && m > 0 ? m : 1; }
    return 1;
  }

  function detectSoftwareGl() {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return false;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const str = (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '') || gl.getParameter(gl.RENDERER) || '';
      const isSw = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(str);
      gl.getExtension('WEBGL_lose_context')?.loseContext?.();
      return isSw;
    } catch {
      return false;
    }
  }

  /* ---------- Estado da Cena 3D ---------- */
  let state = {
    active: false,
    loading: false,
    raf: 0,
    swTimer: 0,
    isSoftwareGl: false,
    lastTime: 0,
    elapsed: 0,
    renderer: null,
    composer: null,
    bloomPass: null,
    tonePass: null,
    scene: null,
    camera: null,
    hemi: null,
    sun: null,
    texLib: null,
    world: null,
    envMaps: null,
    activeEnvPreset: '',
    botRoot: null,
    avatarLook: null,
    bike: null,
    cyclist: null,
    wasBike: false,
    mixer: null,
    actions: {},
    activeAction: null,
    sDist: 0,
    lastKmCrossed: 0,
    lastBiomeId: 'park',
    lastMilestonePulse: -99,
    choices: {},
    prS: 8,
    pacerS: 18,
    fovCur: RENDER_ART_CONFIG.baseFov,
    rollCur: 0,
    pitchCur: 0,
    camOffsetCur: null,
    resizeHandler: null,
    loadToken: 0,
    sessionTime: 0,
    sessionStartDist: 0
  };

  const PP_ACES_OUTPUT_SHADER = {
    uniforms: {
      tDiffuse: { value: null },
      uExposure: { value: 1.04 }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float uExposure;
      varying vec2 vUv;
      vec3 acesFilm(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }
      vec3 linearToSRGBExact(vec3 lin) {
        vec3 lo = lin * 12.92;
        vec3 hi = 1.055 * pow(max(lin, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
        return mix(lo, hi, step(vec3(0.0031308), lin));
      }
      void main() {
        vec4 texel = texture2D(tDiffuse, vUv);
        vec3 mapped = acesFilm(max(texel.rgb, vec3(0.0)) * uExposure);
        gl_FragColor = vec4(linearToSRGBExact(mapped), texel.a);
      }
    `
  };

  function renderFrame() {
    if (!state.renderer || !state.scene || !state.camera) return;
    if (state.composer) {
      if (state.tonePass && state.tonePass.uniforms?.uExposure) {
        const exp = state.renderer.toneMappingExposure || 1.04;
        state.tonePass.uniforms.uExposure.value = Math.min(1.10, Math.max(1.04, exp));
      }
      state.composer.render();
    } else {
      state.renderer.render(state.scene, state.camera);
    }
  }

  function buildPrebakedEnvironments(renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileCubemapShader?.();
    const presets = {
      day: {
        zenith: [0.10, 0.36, 0.78],
        horizon: [0.72, 0.84, 0.95],
        ground: [0.16, 0.24, 0.10],
        sun: [6.2, 5.8, 4.9],
        sunDir: [0.78, 0.53, 0.35],
        sunRadius: 4.2
      },
      sunset: {
        zenith: [0.18, 0.22, 0.48],
        horizon: [0.95, 0.50, 0.22],
        ground: [0.18, 0.14, 0.11],
        sun: [6.8, 3.8, 1.4],
        sunDir: [0.72, 0.35, -0.45],
        sunRadius: 5.8
      },
      night: {
        zenith: [0.02, 0.04, 0.10],
        horizon: [0.07, 0.11, 0.22],
        ground: [0.03, 0.04, 0.05],
        sun: [2.4, 2.9, 4.4],
        sunDir: [-0.36, 0.52, 0.40],
        sunRadius: 3.4
      }
    };

    const out = { _targets: [] };
    const skyGeo = new THREE.SphereGeometry(42, 24, 16);
    const sunGeo = new THREE.SphereGeometry(1, 14, 10);
    const tmpCol = new THREE.Color();

    Object.keys(presets).forEach(key => {
      const cfg = presets[key];
      const envScene = new THREE.Scene();

      const pos = skyGeo.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const ny = pos.getY(i) / 42;
        if (ny >= 0) {
          const t = Math.pow(ny, 0.65);
          tmpCol.setRGB(
            cfg.horizon[0] * (1 - t) + cfg.zenith[0] * t,
            cfg.horizon[1] * (1 - t) + cfg.zenith[1] * t,
            cfg.horizon[2] * (1 - t) + cfg.zenith[2] * t
          ).convertSRGBToLinear();
        } else {
          const t = Math.min(1, -ny * 2.2);
          tmpCol.setRGB(
            cfg.horizon[0] * (1 - t) + cfg.ground[0] * t,
            cfg.horizon[1] * (1 - t) + cfg.ground[1] * t,
            cfg.horizon[2] * (1 - t) + cfg.ground[2] * t
          ).convertSRGBToLinear();
        }
        cols[i * 3] = tmpCol.r;
        cols[i * 3 + 1] = tmpCol.g;
        cols[i * 3 + 2] = tmpCol.b;
      }
      skyGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));

      const skyMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
      const skyMesh = new THREE.Mesh(skyGeo, skyMat);
      envScene.add(skyMesh);

      const sunMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      sunMat.color.setRGB(cfg.sun[0], cfg.sun[1], cfg.sun[2]);
      const sunMesh = new THREE.Mesh(sunGeo, sunMat);
      const sd = cfg.sunDir;
      const len = Math.hypot(sd[0], sd[1], sd[2]) || 1;
      sunMesh.position.set((sd[0] / len) * 32, (sd[1] / len) * 32, (sd[2] / len) * 32);
      sunMesh.scale.setScalar(cfg.sunRadius);
      envScene.add(sunMesh);

      const rt = pmrem.fromScene(envScene, 0.04);
      out[key] = rt.texture;
      out._targets.push(rt);

      skyMat.dispose();
      sunMat.dispose();
    });

    skyGeo.dispose();
    sunGeo.dispose();
    pmrem.dispose();
    return out;
  }

  // Atmosfera pré-alocada (zero GC)
  let _atmos = null;
  function getAtmosObj() {
    if (!_atmos) {
      _atmos = {
        sky: new THREE.Color(),
        fog: new THREE.Color(),
        sunColor: new THREE.Color(),
        hemiSky: new THREE.Color(),
        hemiGround: new THREE.Color(),
        sunPos: new THREE.Vector3(),
        fogDensity: 0.0012,
        sunInt: 1.35,
        hemiInt: 0.95,
        lampGlow: 0,
        exposure: 1.08,
        nightFactor: 0,
        sunsetFactor: 0,
        cloudCover: 0.42,
        envPreset: 'day',
        phase: 0.3
      };
    }
    return _atmos;
  }

  function setPreload(visible, pct, text) {
    const el = $('r3d-preload');
    if (!el) return;
    el.hidden = !visible;
    const fill = $('r3d-pfill'), txt = $('r3d-ptxt');
    if (fill && typeof pct === 'number') fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    if (txt && text) txt.textContent = text;
  }

  function switchAction(name, speedKmh) {
    const next = state.actions[name];
    if (!next) return;
    if (state.activeAction !== next) {
      next.reset().setEffectiveWeight(1).fadeIn(0.22).play();
      if (state.activeAction) state.activeAction.fadeOut(0.22);
      state.activeAction = next;
    }
    if (name === 'run') {
      const cad = readCadence();
      const base = cad > 40 ? cad / 165 : speedKmh / 12;
      next.timeScale = Math.max(0.7, Math.min(1.65, base || 1));
    } else if (name === 'walk') {
      next.timeScale = Math.max(0.65, Math.min(1.5, speedKmh / 5 || 1));
    } else {
      next.timeScale = 1;
    }
  }

  function disposeMap3d() {
    state.loadToken++;
    saveExplore(true);
    if (state.raf) { cancelAnimationFrame(state.raf); state.raf = 0; }
    if (state.swTimer) { clearTimeout(state.swTimer); state.swTimer = 0; }
    if (state.resizeHandler) { window.removeEventListener('resize', state.resizeHandler); state.resizeHandler = null; }
    if (state.mixer) { state.mixer.stopAllAction(); state.mixer = null; }
    if (state.avatarLook) { state.avatarLook.dispose(); state.avatarLook = null; }
    if (state.bike) { state.bike.dispose(); state.bike = null; }
    state.cyclist = null;
    state.wasBike = false;
    if (state.world) { state.world.dispose(); state.world = null; }
    if (state.envMaps) {
      (state.envMaps._targets || []).forEach(rt => rt && rt.dispose && rt.dispose());
      state.envMaps = null;
      state.activeEnvPreset = '';
    }
    if (state.texLib) { state.texLib.dispose(); state.texLib = null; }
    if (state.botRoot) {
      state.botRoot.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          ms.forEach(m => m && m.dispose && m.dispose());
        }
      });
      state.botRoot = null;
    }
    if (state.composer) {
      try {
        state.bloomPass?.dispose?.();
        state.composer.renderTarget1?.dispose?.();
        state.composer.renderTarget2?.dispose?.();
      } catch {}
      state.composer = null;
      state.bloomPass = null;
      state.tonePass = null;
    }
    if (state.renderer) {
      try {
        state.renderer.renderLists?.dispose?.();
        state.renderer.dispose();
        state.renderer.getContext?.()?.getExtension?.('WEBGL_lose_context')?.loseContext?.();
      } catch {}
      state.renderer = null;
    }
    const host = $('bg-road3d');
    if (host) host.innerHTML = '';
    state.active = false;
    state.loading = false;
    state.scene = null;
    state.camera = null;
    state.hemi = null;
    state.sun = null;
    state.actions = {};
    state.activeAction = null;
    state.camOffsetCur = null;
    hideForkPrompt();
    setPreload(false);
    if (minimapEl) minimapEl.hidden = true;
  }

  async function initMap3d() {
    if (state.active || state.loading) return;
    if (typeof THREE === 'undefined' || !THREE.GLTFLoader || !window.PPWorldTextures || !window.PPWorldBiomes || !window.PPWorldStreaming) {
      setPreload(true, 0, 'Erro: módulos 3D não carregados.');
      return;
    }
    const host = $('bg-road3d');
    if (!host) return;

    const myToken = ++state.loadToken;
    state.loading = true;
    ensureOverlays();
    setPreload(true, 15, 'Gerando texturas PBR procedurais…');

    try {
      const isSw = detectSoftwareGl();
      state.isSoftwareGl = isSw;
      const wInit = host.clientWidth || window.innerWidth;
      const hInit = Math.max(1, host.clientHeight || window.innerHeight);
      const pr = isSw ? 1 : Math.min(2, window.devicePixelRatio || 1);
      const renderer = new THREE.WebGLRenderer({ antialias: !isSw, powerPreference: 'high-performance' });
      renderer.setPixelRatio(pr);
      renderer.setSize(wInit, hInit);
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.shadowMap.enabled = !isSw;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      host.innerHTML = '';
      host.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(
        RENDER_ART_CONFIG.baseFov,
        wInit / hInit,
        0.15,
        640
      );

      const hemi = new THREE.HemisphereLight(0x7abaff, 0x455430, 0.78);
      scene.add(hemi);

      const fr = RENDER_ART_CONFIG.shadowFrustum;
      const sun = new THREE.DirectionalLight(0xfff2d9, 3.05);
      sun.castShadow = !isSw;
      sun.shadow.mapSize.set(RENDER_ART_CONFIG.shadowMapSize, RENDER_ART_CONFIG.shadowMapSize);
      sun.shadow.camera.near = RENDER_ART_CONFIG.shadowNear;
      sun.shadow.camera.far = RENDER_ART_CONFIG.shadowFar;
      sun.shadow.camera.left = -fr;
      sun.shadow.camera.right = fr;
      sun.shadow.camera.top = fr;
      sun.shadow.camera.bottom = -fr;
      sun.shadow.bias = RENDER_ART_CONFIG.shadowBias;
      sun.shadow.normalBias = RENDER_ART_CONFIG.shadowNormalBias;
      sun.shadow.radius = RENDER_ART_CONFIG.shadowRadius;
      scene.add(sun);
      scene.add(sun.target);

      // Pós-processamento opcional (EffectComposer + RenderPass + UnrealBloomPass + saída ACES/sRGB)
      let composer = null;
      let bloomPass = null;
      let tonePass = null;
      const canBloom = RENDER_ART_CONFIG.bloomEnabled && !isSw &&
        typeof THREE.EffectComposer === 'function' &&
        typeof THREE.RenderPass === 'function' &&
        typeof THREE.UnrealBloomPass === 'function' &&
        typeof THREE.ShaderPass === 'function';
      if (canBloom) {
        try {
          const isWebGL2 = renderer.capabilities && renderer.capabilities.isWebGL2;
          const rtParams = {
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            format: THREE.RGBAFormat,
            type: isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType
          };
          const rt = new THREE.WebGLRenderTarget(Math.max(1, Math.floor(wInit * pr)), Math.max(1, Math.floor(hInit * pr)), rtParams);
          composer = new THREE.EffectComposer(renderer, rt);
          if (composer.setPixelRatio) composer.setPixelRatio(pr);
          composer.setSize(wInit, hInit);
          composer.addPass(new THREE.RenderPass(scene, camera));
          bloomPass = new THREE.UnrealBloomPass(
            new THREE.Vector2(wInit, hInit),
            RENDER_ART_CONFIG.bloomStrength,
            RENDER_ART_CONFIG.bloomRadius,
            RENDER_ART_CONFIG.bloomThreshold
          );
          composer.addPass(bloomPass);
          tonePass = new THREE.ShaderPass(PP_ACES_OUTPUT_SHADER);
          tonePass.renderToScreen = true;
          composer.addPass(tonePass);
        } catch (ppErr) {
          console.warn('Pós-processamento indisponível, usando fallback direto:', ppErr);
          composer = null;
          bloomPass = null;
          tonePass = null;
        }
      }

      setPreload(true, 26, 'Pré-renderizando iluminação global (IBL)…');
      const envMaps = buildPrebakedEnvironments(renderer);
      scene.environment = envMaps.day;

      const texLib = window.PPWorldTextures.createLibrary(renderer);
      setPreload(true, 38, 'Pré-renderizando mapa 10 km (terreno e vegetação)…');
      await new Promise(r => requestAnimationFrame(r));
      if (myToken !== state.loadToken) {
        (envMaps._targets || []).forEach(rt => rt && rt.dispose && rt.dispose());
        texLib.dispose(); renderer.dispose(); return;
      }
      const world = window.PPWorldStreaming.createWorld(scene, texLib);

      setPreload(true, 58, 'Carregando personagem Xbot (MIT)…');
      const botGltf = await new Promise((resolve, reject) => {
        const loader = new THREE.GLTFLoader();
        loader.load(
          ASSETS.bot,
          resolve,
          xhr => { if (xhr.total && myToken === state.loadToken) setPreload(true, 58 + (xhr.loaded / xhr.total) * 30, 'Carregando personagem Xbot (MIT)…'); },
          reject
        );
      });
      if (myToken !== state.loadToken) {
        (envMaps._targets || []).forEach(rt => rt && rt.dispose && rt.dispose());
        world.dispose(); texLib.dispose(); renderer.dispose(); return;
      }

      const botRoot = botGltf.scene;
      botRoot.rotation.order = 'YXZ';
      botRoot.traverse(o => {
        if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
      scene.add(botRoot);

      const avatarLook = window.PPWorldAvatarLook ? window.PPWorldAvatarLook.enhanceCharacter(botRoot, renderer) : null;
      const bike = window.PPWorldCyclist ? window.PPWorldCyclist.createRoadBike() : null;
      if (bike) botRoot.add(bike.group);
      const cyclist = window.PPWorldCyclist ? window.PPWorldCyclist.createCyclistController(botRoot) : null;

      const mixer = new THREE.AnimationMixer(botRoot);
      const actions = {};
      (botGltf.animations || []).forEach(clip => { actions[clip.name] = mixer.clipAction(clip); });
      if (actions.idle) actions.idle.play();

      state.renderer = renderer;
      state.composer = composer;
      state.bloomPass = bloomPass;
      state.tonePass = tonePass;
      state.scene = scene;
      state.camera = camera;
      state.hemi = hemi;
      state.sun = sun;
      state.texLib = texLib;
      state.world = world;
      state.envMaps = envMaps;
      state.activeEnvPreset = 'day';
      state.botRoot = botRoot;
      state.avatarLook = avatarLook;
      state.bike = bike;
      state.cyclist = cyclist;
      state.wasBike = false;
      state.mixer = mixer;
      state.actions = actions;
      state.activeAction = actions.idle || null;
      const B = window.PPWorldBiomes;
      const startOffset = B.getBiomeStartOffset ? B.getBiomeStartOffset(startBiome) : 0;
      state.sDist = Math.max(0, startOffset + readDistM());
      state.sessionStartDist = state.sDist;
      state.sessionTime = 0;
      state.lastKmCrossed = Math.floor(state.sDist / 1000);
      const startBiomeObj = B.getBiomeBlend(state.sDist).primary;
      state.lastBiomeId = startBiomeObj.id;
      state.prS = state.sDist + 14;
      state.pacerS = state.sDist + 24;
      state.fovCur = RENDER_ART_CONFIG.baseFov;
      state.rollCur = 0;
      state.pitchCur = 0;
      state.camOffsetCur = new THREE.Vector3();

      setPreload(true, 92, 'Pré-compilando shaders, sombras e oceano…');
      await new Promise(r => requestAnimationFrame(r));
      if (myToken !== state.loadToken) {
        (envMaps._targets || []).forEach(rt => rt && rt.dispose && rt.dispose());
        world.dispose(); texLib.dispose(); renderer.dispose(); return;
      }
      stepWorld(0);
      if (world.prewarm) world.prewarm(renderer, camera);
      else renderer.compile(scene, camera);
      renderFrame();

      const onResize = () => {
        if (!state.renderer || !state.camera) return;
        const w = host.clientWidth || window.innerWidth;
        const h = Math.max(1, host.clientHeight || window.innerHeight);
        state.camera.aspect = w / h;
        state.camera.updateProjectionMatrix();
        state.renderer.setSize(w, h);
        if (state.composer) state.composer.setSize(w, h);
        if (state.bloomPass && state.bloomPass.setSize) state.bloomPass.setSize(w, h);
      };
      state.resizeHandler = onResize;
      window.addEventListener('resize', onResize);

      state.loading = false;
      state.active = true;
      state.lastTime = performance.now();
      setPreload(false);
      ensureHudButtons();
      syncHudButtons();
      const startKm = Math.round(state.sDist / 1000);
      showToast(`${startBiomeObj.name.toUpperCase()} · KM ${startKm}`, 'Explore os 10 km com transição de biomas', startBiomeObj.accent);
      afterDraw(tickLoop);
    } catch (err) {
      if (myToken !== state.loadToken) return;
      console.error('Erro ao inicializar Estrada 3D:', err);
      state.loading = false;
      setPreload(true, 0, 'Não foi possível inicializar a cena 3D.');
    }
  }

  function stepWorld(dt) {
    const B = window.PPWorldBiomes;
    const paused = document.body.classList.contains('paused');
    const speedKmh = readSpeedKmh();
    const speedMs = speedKmh / 3.6;
    const mult = readDemoMult();
    const isBike = readIsBike();

    if (!paused && dt > 0) {
      const ds = speedMs * dt * mult;
      state.sDist += ds;
      state.elapsed += dt;
      state.sessionTime += dt * mult;

      // Atualiza PR e Pacer
      const prSpeed = isBike ? explore.prBikeMs : explore.prRunMs;
      const pacerSpeed = isBike ? 8.33 : 3.33; // 30 km/h bike / 5:00/km corrida
      state.prS += prSpeed * dt * mult;
      state.pacerS += pacerSpeed * dt * mult;

      // Mantém fantasmas numa faixa motivadora de ±160m para sempre aparecerem no percurso
      if (state.prS - state.sDist > 160) state.prS = state.sDist + 160;
      if (state.sDist - state.prS > 120) state.prS = state.sDist - 120;
      if (state.pacerS - state.sDist > 150) state.pacerS = state.sDist + 150;
      if (state.sDist - state.pacerS > 120) state.pacerS = state.sDist - 120;

      // Salva recorde pessoal se mantiver média maior após 500m
      const distSess = state.sDist - state.sessionStartDist;
      if (distSess > 500 && state.sessionTime > 30) {
        const avgMs = distSess / state.sessionTime;
        if (isBike && avgMs > explore.prBikeMs) { explore.prBikeMs = avgMs; exploreDirty = true; }
        if (!isBike && avgMs > explore.prRunMs) { explore.prRunMs = avgMs; exploreDirty = true; }
      }
      explore.totalKm += ds / 1000;
      markExplored(state.sDist, state.choices);
      saveExplore(false);
    }

    // Marcos de KM / transição de bioma
    const kmNow = Math.floor(state.sDist / 1000);
    if (kmNow > state.lastKmCrossed && kmNow > 0) {
      state.lastKmCrossed = kmNow;
      state.lastMilestonePulse = state.elapsed;
      const isMajor = (kmNow % 5 === 0);
      const b = B.getBiomeBlend(state.sDist).primary;
      showToast(`MARCO · KM ${kmNow}`, isMajor ? `Grande portal de ${kmNow} km · ${b.name}` : b.name, isMajor ? '#c6f02b' : b.accent);
      playMilestoneChime(isMajor);
    }

    const curBiome = B.getBiomeBlend(state.sDist).primary;
    if (curBiome.id !== state.lastBiomeId) {
      state.lastBiomeId = curBiome.id;
      showToast(`NOVO SETOR · ${curBiome.name.toUpperCase()}`, 'Transição atmosférica e vegetação ativa', curBiome.accent);
    }

    // Atmosfera e ciclo solar (SkyDome + FogExp2 + IBL pré-renderizado alinhados em espaço linear)
    const atmos = B.getAtmosphere(state.sDist, tod, getAtmosObj());
    if (state.envMaps) {
      const envKey = atmos.envPreset || 'day';
      if (state.activeEnvPreset !== envKey) {
        state.scene.environment = state.envMaps[envKey] || state.envMaps.day;
        state.activeEnvPreset = envKey;
      }
    }
    if (!state.scene.fog) state.scene.fog = new THREE.FogExp2(atmos.fog.getHex(), atmos.fogDensity);
    state.scene.fog.color.copy(atmos.fog);
    state.scene.fog.density = atmos.fogDensity;
    state.hemi.color.copy(atmos.hemiSky);
    state.hemi.groundColor.copy(atmos.hemiGround);
    state.hemi.intensity = atmos.hemiInt;
    state.sun.color.copy(atmos.sunColor);
    state.sun.intensity = atmos.sunInt;
    state.renderer.toneMappingExposure = Math.min(1.10, Math.max(1.04, atmos.exposure));

    const ghostState = {
      isBike,
      pr: { enabled: showGhosts, s: state.prS, lane: -1.65, speedMs: isBike ? explore.prBikeMs : explore.prRunMs },
      pacer: { enabled: showGhosts, s: state.pacerS, lane: 1.65, speedMs: isBike ? 8.33 : 3.33 }
    };

    const pose = state.world.updateStreaming(
      state.sDist,
      state.choices,
      state.elapsed,
      atmos,
      ghostState,
      state.elapsed - state.lastMilestonePulse
    );
    if (!pose) return;

    // Ancoragem dinâmica da fonte de luz solar e do target da câmera de sombras ao longo de toda a pista
    state.sun.target.position.set(pose.x, pose.y, pose.z - 18);
    state.sun.target.updateMatrixWorld();
    state.sun.position.set(pose.x + atmos.sunPos.x, pose.y + atmos.sunPos.y, pose.z + atmos.sunPos.z);

    // Posiciona o atleta Xbot (e bike, quando etapa = bike) exatamente no eixo da pista
    state.botRoot.position.set(pose.x, pose.y, pose.z);
    state.botRoot.rotation.y = Math.PI - pose.yaw;
    state.world.setShadowPosition(pose.x, pose.y, pose.z);

    if (state.avatarLook) state.avatarLook.setBikeMode(isBike);

    if (isBike && state.bike && state.cyclist) {
      if (!state.wasBike) {
        Object.values(state.actions).forEach(a => a && a.stop && a.stop());
        state.activeAction = null;
        state.bike.group.visible = true;
      }
      state.botRoot.rotation.z = Math.max(-0.14, Math.min(0.14, -pose.curv * speedMs * 2.2));
      const crankAngle = state.bike.update(dt, speedMs, readCadence(), paused);
      state.cyclist.applyCyclingPose(state.bike, crankAngle);
    } else {
      if (state.wasBike) {
        if (state.bike) state.bike.group.visible = false;
        if (state.cyclist) state.cyclist.restoreRest();
        state.botRoot.rotation.z = 0;
      }
      if (state.mixer) {
        const curAnim = state.activeAction === state.actions.run ? 'run' : (state.activeAction === state.actions.walk ? 'walk' : 'idle');
        const anim = (paused || speedKmh < 0.5)
          ? 'idle'
          : (curAnim === 'run' ? (speedKmh < 6.8 ? 'walk' : 'run') : (speedKmh >= 7.5 ? 'run' : 'walk'));
        switchAction(anim, speedKmh);
        if (!paused) state.mixer.update(dt);
      }
    }
    state.wasBike = isBike;

    // Imersão sensorial: FOV dinâmico (sprints), banking nas curvas e pitch nas rampas
    const fwdX = Math.sin(pose.yaw), fwdZ = -Math.cos(pose.yaw);
    const boostFrac = Math.min(1, Math.max(0, (speedKmh - 10) / 28));
    const targetFov = RENDER_ART_CONFIG.baseFov + RENDER_ART_CONFIG.maxFovBoost * boostFrac;
    const targetRoll = Math.max(-0.085, Math.min(0.085, -pose.curv * speedMs * 2.1));
    const targetPitch = Math.max(-0.12, Math.min(0.16, pose.grade * 1.4));
    const kCam = dt > 0 ? (1 - Math.exp(-RENDER_ART_CONFIG.camDamping * dt)) : 1;

    state.fovCur += (targetFov - state.fovCur) * kCam;
    state.rollCur += (targetRoll - state.rollCur) * kCam;
    state.pitchCur += (targetPitch - state.pitchCur) * kCam;
    if (Math.abs(state.camera.fov - state.fovCur) > 0.02) {
      state.camera.fov = state.fovCur;
      state.camera.updateProjectionMatrix();
    }

    if (camMode === '1st') {
      state.botRoot.visible = false;
      state.camera.position.set(pose.x, pose.y + 1.62, pose.z);
      state.camera.lookAt(pose.x + fwdX * 26, pose.y + 1.48 + state.pitchCur * 18, pose.z + fwdZ * 26);
      state.camera.rotateZ(state.rollCur * 0.7);
    } else {
      state.botRoot.visible = true;
      const backDist = isBike ? RENDER_ART_CONFIG.camBackBike : RENDER_ART_CONFIG.camBackRun;
      const offX = -fwdX * backDist;
      const offY = (isBike ? RENDER_ART_CONFIG.camHeightBike : RENDER_ART_CONFIG.camHeightRun) - state.pitchCur * 0.4;
      const offZ = -fwdZ * backDist;
      if (!state.camOffsetCur || dt <= 0) {
        if (!state.camOffsetCur) state.camOffsetCur = new THREE.Vector3();
        state.camOffsetCur.set(offX, offY, offZ);
      } else {
        state.camOffsetCur.set(
          state.camOffsetCur.x + (offX - state.camOffsetCur.x) * kCam,
          state.camOffsetCur.y + (offY - state.camOffsetCur.y) * kCam,
          state.camOffsetCur.z + (offZ - state.camOffsetCur.z) * kCam
        );
      }
      state.camera.position.set(
        pose.x + state.camOffsetCur.x,
        pose.y + state.camOffsetCur.y,
        pose.z + state.camOffsetCur.z
      );
      state.camera.lookAt(pose.x + fwdX * 12, pose.y + (isBike ? 1.15 : 1.35) + state.pitchCur * 8, pose.z + fwdZ * 12);
      state.camera.rotateZ(state.rollCur);
    }

    state.world.setSkyCenter(state.camera.position.x, state.camera.position.y, state.camera.position.z);

    maybeShowForkPrompt(state.sDist);
    drawMinimap(state.sDist, pose.grade, ghostState);
    drawElevBar(readDistM());
  }

  function afterDraw(fn) {
    if (!state.active) return;
    if (!state.isSoftwareGl) {
      state.raf = requestAnimationFrame(fn);
      return;
    }
    const gl = state.renderer?.getContext?.();
    if (gl) gl.finish();
    state.swTimer = setTimeout(() => {
      if (state.active) state.raf = requestAnimationFrame(fn);
    }, 34);
  }

  function tickLoop(now) {
    if (!state.active || !state.renderer || !state.scene || !state.camera) return;
    if (bgMode !== 'road3d' || $('s3')?.hidden) return;
    const dt = Math.min(0.08, Math.max(0, (now - state.lastTime) / 1000));
    state.lastTime = now;
    stepWorld(dt);
    renderFrame();
    afterDraw(tickLoop);
  }

  /* ---------- Orquestração de camadas no palco (#s3) ---------- */
  function applyStageLayers() {
    const s3 = $('s3');
    const inRace = s3 && !s3.hidden;
    const bgR3d = $('bg-road3d'), bgCv = $('bg-canvas'), bgMin = $('bg-minimal'), yt = $('yt');

    if (bgR3d) bgR3d.hidden = bgMode !== 'road3d';
    if (bgCv) bgCv.hidden = bgMode !== 'canvas';
    if (bgMin) bgMin.hidden = bgMode !== 'minimal';
    if (yt) yt.style.display = bgMode === 'youtube' ? '' : 'none';

    syncHudButtons();

    if (!inRace) {
      stopCanvas();
      if (state.active || state.loading) disposeMap3d();
      renderMapCard();
      drawElevBar(0);
      return;
    }

    ensureHudButtons();
    ensureOverlays();

    if (bgMode === 'road3d') {
      stopCanvas();
      initMap3d();
    } else if (bgMode === 'canvas') {
      if (state.active || state.loading) disposeMap3d();
      startCanvas();
    } else if (bgMode === 'minimal') {
      stopCanvas();
      if (state.active || state.loading) disposeMap3d();
      drawElevBar(readDistM());
    } else {
      stopCanvas();
      if (state.active || state.loading) disposeMap3d();
      drawElevBar(0);
    }
  }

  /* ---------- Boot ---------- */
  function boot() {
    renderMapCard();
    renderBiomeButtons();
    renderTodButtons();
    updateGpxUI();

    const sel = $('bg-mode');
    if (sel) sel.addEventListener('change', () => setMode(sel.value));
    document.querySelectorAll('#bg-picker .bg-opt').forEach(btn => {
      btn.addEventListener('click', () => setMode(btn.dataset.bg));
    });

    const gpxPick = $('s2-gpx-pick'), gpxFile = $('gpx-file'), gpxClear = $('s2-gpx-clear'), elevChk = $('elev-toggle');
    if (gpxPick && gpxFile) gpxPick.addEventListener('click', () => gpxFile.click());
    if (gpxFile) {
      gpxFile.addEventListener('change', () => {
        const file = gpxFile.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          const parsed = parseGPX(String(reader.result || ''), file.name);
          gpxData = parsed || null;
          if (parsed) { showElev = true; setLS('pp3d_elev', '1'); }
          updateGpxUI();
          drawElevBar(readDistM());
        };
        reader.readAsText(file);
        gpxFile.value = '';
      });
    }
    if (gpxClear) gpxClear.addEventListener('click', () => { gpxData = null; updateGpxUI(); drawElevBar(readDistM()); });
    if (elevChk) elevChk.addEventListener('change', () => { showElev = !!elevChk.checked; setLS('pp3d_elev', showElev ? '1' : '0'); drawElevBar(readDistM()); });

    document.addEventListener('keydown', e => {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (bgMode !== 'road3d' || $('s3')?.hidden) return;
      if (e.key === 'c' || e.key === 'C') {
        camMode = camMode === '3rd' ? '1st' : '3rd';
        setLS('pp3d_cam', camMode);
        syncHudButtons();
      } else if (activePromptFork && (e.key === '1' || e.key === '2')) {
        const keys = Object.keys(activePromptFork.options);
        const br = keys[Number(e.key) - 1];
        if (br) {
          const loopIdx = Math.floor(state.sDist / window.PPWorldBiomes.LOOP_LEN);
          state.choices[`${loopIdx}:${activePromptFork.id}:done`] = 1;
          chooseFork(activePromptFork.id, br);
        }
      }
    });

    const s3 = $('s3');
    if (s3) {
      new MutationObserver(() => applyStageLayers()).observe(s3, { attributes: true, attributeFilter: ['hidden'] });
    }
    const transEl = $('trans');
    if (transEl) {
      new MutationObserver(() => {
        const inTrans = !transEl.hidden;
        if (inTrans) {
          if (minimapEl) minimapEl.hidden = true;
          hideForkPrompt();
        } else if (state.active) {
          drawMinimap(state.sDist, 0, null);
        }
        drawElevBar(readDistM());
      }).observe(transEl, { attributes: true, attributeFilter: ['hidden'] });
    }
    syncModeUI();
  }

  window.ppMap3d = {
    RENDER_ART_CONFIG,
    getMode: () => bgMode,
    setMode,
    getStartBiome: () => startBiome,
    setStartBiome: id => {
      if (!VALID_BIOMES.includes(id)) return;
      startBiome = id;
      setLS('pp3d_start_biome', startBiome);
      renderBiomeButtons();
    },
    dispose: disposeMap3d,
    setDist: m => {
      if (!state.active) return;
      state.sDist = Math.max(0, Number(m) || 0);
      state.prS = state.sDist + 14;
      state.pacerS = state.sDist + 24;
      stepWorld(0);
      renderFrame();
    },
    setTod: m => {
      if (!TOD_MODES.some(x => x.id === m)) return;
      tod = m; setLS('pp3d_tod', tod); renderTodButtons(); syncHudButtons();
      if (state.active) { stepWorld(0); renderFrame(); }
    },
    getState: () => ({
      active: state.active,
      dist: state.sDist,
      startBiome,
      biome: window.PPWorldBiomes?.getBiomeBlend(state.sDist).primary.id || '',
      tod,
      camMode,
      isBike: state.wasBike,
      isSoftwareGl: state.isSoftwareGl,
      bloomActive: !!state.composer,
      botPos: state.botRoot ? [state.botRoot.position.x, state.botRoot.position.y, state.botRoot.position.z] : null,
      camPos: state.camera ? [state.camera.position.x, state.camera.position.y, state.camera.position.z] : null
    })
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
