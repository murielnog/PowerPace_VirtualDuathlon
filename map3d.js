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
    camBackRun: 6.2,
    camBackBike: 5.4,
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

  /* ---------- Helpers puros (telemetria suave / modo de reprodução) ---------- */
  /* PURE_HELPERS_START */
  const PLAYBACK_MODES = ['auto', 'realtime', 'prerendered'];
  function ppDetectModestDevice(info) {
    const i = info || {};
    if (i.softwareGl) return true;
    if (i.mobile === true) return true;
    const ua = String(i.ua || '');
    if (/Mobi|Android|iPhone|iPad|iPod|Windows Phone|Opera Mini|IEMobile|Tablet|Silk/i.test(ua)) return true;
    // iPadOS recente usa UA de Macintosh, mas com múltiplos toques.
    if (Number(i.maxTouchPoints) > 1 && /Macintosh/.test(ua)) return true;
    const mem = Number(i.deviceMemory);
    if (Number.isFinite(mem) && mem > 0 && mem <= 4) return true;
    return false;
  }
  function ppResolvePlaybackMode(pref, info) {
    if (pref === 'realtime' || pref === 'prerendered') return pref;
    return ppDetectModestDevice(info) ? 'prerendered' : 'realtime';
  }
  function ppSmoothExponential(current, target, dt, tau) {
    if (!(dt > 0)) return target;
    const t = tau > 0 ? tau : 0.25;
    const k = 1 - Math.exp(-dt / t);
    return current + (target - current) * k;
  }
  function ppReconcileDistance(current, target, dt, opts) {
    const o = opts || {};
    const snap = Number.isFinite(o.snap) ? o.snap : 150;
    const gain = Number.isFinite(o.gain) ? o.gain : 2.2;
    const maxSpeed = Number.isFinite(o.maxSpeed) ? o.maxSpeed : 3;
    const err = target - current;
    if (!Number.isFinite(err)) return current;
    if (!(dt > 0)) return Math.abs(err) >= snap ? target : current;
    if (Math.abs(err) >= snap) return target;
    const desired = err * (1 - Math.exp(-gain * dt));
    const maxStep = maxSpeed * dt;
    const corr = desired > maxStep ? maxStep : (desired < -maxStep ? -maxStep : desired);
    return current + corr;
  }
  /* PURE_HELPERS_END */

  const SPEED_SMOOTH_TAU = 0.28;   // s — suaviza alvo de velocidade (sem degraus de 1 s)
  const ACCEL_SMOOTH_TAU = 0.18;   // s — suaviza aceleração exposta
  const RECONCILE_OPTS = { snap: 150, gain: 2.2, maxSpeed: 3 };
  const PLAYBACK_PREF_KEY = 'ppMapPlaybackMode';
  const PLAYBACK_CONFIG = {
    captureFpsHigh: 15,
    captureFpsLow: 12,
    captureMaxWidthHigh: 1280,
    captureMaxWidthLow: 640,
    ringSize: 4
  };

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
  let showRivals = getLS('pp3d_rivals', '1') !== '0';
  let showMinimap = getLS('pp3d_minimap', '1') !== '0';
  let minimapCollapsed = getLS('pp3d_minimap_collapsed', '0') === '1';
  let rankCollapsed = getLS('pp3d_rank_collapsed', '0') === '1';
  let showElev = getLS('pp3d_elev', '0') === '1';
  let playbackPref = (() => {
    const p = getLS(PLAYBACK_PREF_KEY, 'auto');
    return PLAYBACK_MODES.includes(p) ? p : 'auto';
  })();

  /* ---------- Pelotão de Pacers / Rivais (clones reais do avatar principal) ---------- */
  const RIVAL_ROSTER = [
    { name: 'LUCAS', color: 0xe11d48, number: '107', jersey: 0x9f1239, jerseyDk: 0x6b0b26, shorts: 0x18131a, accent: 0xfb7185, secondary: 0xfda4af, hair: 0x1e1612, skin: 0xd69871 },
    { name: 'MAYA',  color: 0x2563eb, number: '214', jersey: 0x1d4ed8, jerseyDk: 0x172554, shorts: 0x111827, accent: 0x38bdf8, secondary: 0x93c5fd, hair: 0x2c1d16, skin: 0xb87b56 },
    { name: 'RAFA',  color: 0x10b981, number: '088', jersey: 0x047857, jerseyDk: 0x064e3b, shorts: 0x121916, accent: 0x34d399, secondary: 0xa7f3d0, hair: 0x1b1512, skin: 0xc98a63 },
    { name: 'CLARA', color: 0x8b5cf6, number: '312', jersey: 0x6d28d9, jerseyDk: 0x3b0764, shorts: 0x18141f, accent: 0xc084fc, secondary: 0xe9d5ff, hair: 0x3d2418, skin: 0xe0aa87 },
    { name: 'PEDRO', color: 0xf97316, number: '054', jersey: 0xc2410c, jerseyDk: 0x7c2d12, shorts: 0x1b1613, accent: 0xfdba74, secondary: 0xfef08a, hair: 0x1a1512, skin: 0x9c6644 },
    { name: 'SOFIA', color: 0x06b6d4, number: '169', jersey: 0x0e7490, jerseyDk: 0x164e63, shorts: 0x111a1d, accent: 0x22d3ee, secondary: 0xa5f3fc, hair: 0x4a2f1d, skin: 0xdfa884 },
    { name: 'DIEGO', color: 0xec4899, number: '403', jersey: 0xbe185d, jerseyDk: 0x701a45, shorts: 0x1a1318, accent: 0xf472b6, secondary: 0xfbcfe8, hair: 0x1a1412, skin: 0xc6865e },
    { name: 'BIA',   color: 0x84cc16, number: '275', jersey: 0x4d7c0f, jerseyDk: 0x365314, shorts: 0x161913, accent: 0xa3e635, secondary: 0xfef08a, hair: 0x2f1f16, skin: 0xd1946d }
  ];
  const RIVAL_LANES = [-2.3, 2.3, -1.5, 1.5, -1.9, 1.9, -1.05, 1.05];
  const GRID_OFFSETS = [0, 0, -0.85, -0.85, -1.7, -1.7, -2.55, -2.55];
  // Ritmos realistas de pelotão amador/clube: corrida ~4:30..6:00/km, bike ~25..35 km/h
  const RUN_PACES_MS  = [3.70, 3.51, 3.33, 3.17, 3.03, 2.90, 2.78, 3.25];
  const BIKE_PACES_MS = [9.72, 9.17, 8.61, 8.19, 7.78, 7.36, 6.94, 8.47];

  function mulberry32(seed) {
    let a = (Number(seed) || 1) >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashSeed(str) {
    const s = String(str || 'powerpace');
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function buildCompetitors(count, isBike, baseDist, seed) {
    const n = Math.max(0, Math.min(8, Number(count) || 7));
    const rng = mulberry32(hashSeed(seed));
    const arr = [];
    for (let i = 0; i < n; i++) {
      const profile = RIVAL_ROSTER[i % RIVAL_ROSTER.length];
      const baseRef = isBike ? BIKE_PACES_MS[i % BIKE_PACES_MS.length] : RUN_PACES_MS[i % RUN_PACES_MS.length];
      const jitter = (rng() - 0.5) * (isBike ? 0.30 : 0.12);
      const baseMs = Math.max(isBike ? 6.5 : 2.6, baseRef + jitter);
      const gridOff = GRID_OFFSETS[i % GRID_OFFSETS.length];
      arr.push({
        id: 'rv_' + i,
        name: profile.name,
        number: profile.number,
        color: profile.color,
        profile,
        s: Math.max(0, baseDist + gridOff),
        lane: RIVAL_LANES[i % RIVAL_LANES.length],
        baseMs,
        speedMs: baseMs,
        freq: 0.10 + rng() * 0.14,
        phase: rng() * Math.PI * 2,
        isBike: !!isBike,
        enabled: true
      });
    }
    return arr;
  }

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

  function renderRivalsButtons() {
    const grp = $('s2-rivals-group');
    if (!grp) return;
    grp.innerHTML = '';
    [
      { val: true, label: 'Pacers ON' },
      { val: false, label: 'Pacers OFF' }
    ].forEach(opt => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 's2-tod-btn' + (showRivals === opt.val ? ' active' : '');
      b.textContent = opt.label;
      b.onclick = () => {
        showRivals = opt.val;
        setLS('pp3d_rivals', showRivals ? '1' : '0');
        renderRivalsButtons();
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

  function setPlaybackMode(next) {
    if (!PLAYBACK_MODES.includes(next)) return playbackPref;
    playbackPref = next;
    state.playbackPref = playbackPref;
    setLS(PLAYBACK_PREF_KEY, playbackPref);
    const resolved = refreshPlaybackDecision(state.isSoftwareGl);
    if (state.active && state.renderer) {
      if (resolved === 'prerendered') {
        state.prerenderFailed = false;
        state.activePlaybackMode = 'prerendered';
        state.prerenderActive = true;
        state.prerenderReady = false;
        state.prerenderProgress = 0;
        playback.captureInterval = 1 / (state.prerenderLowRes ? PLAYBACK_CONFIG.captureFpsLow : PLAYBACK_CONFIG.captureFpsHigh);
        if (ensurePlaybackOverlay()) {
          syncPlaybackOverlaySize();
          for (let i = 0; i < playback.ring.length; i++) playback.ring[i].valid = false;
          playback.ring = [];
          playback.seq = 0;
          playback.playbackTime = 0;
          playback.lastCaptureT = -1;
          playback.lastInterval = playback.captureInterval;
          playback.overlay.style.display = 'block';
        } else {
          disablePrerenderPlayback('Overlay indisponível');
        }
      } else {
        state.prerenderFailed = false;
        state.activePlaybackMode = 'realtime';
        state.prerenderActive = false;
        state.prerenderReady = false;
        state.prerenderProgress = 0;
        if (playback.overlay) playback.overlay.style.display = 'none';
        for (let i = 0; i < playback.ring.length; i++) playback.ring[i].valid = false;
        playback.ring = [];
        playback.seq = 0;
        playback.playbackTime = 0;
        playback.lastCaptureT = -1;
        renderFrame();
      }
    } else {
      state.activePlaybackMode = resolved;
    }
    return state.activePlaybackMode;
  }

  /* ---------- Overlays da Prova (Toast KM, Bifurcação, Minimapa) ---------- */
  let minimapEl = null, minimapCv = null, minimapMeta = null;
  let rankEl = null, rankHeadEl = null, rankListEl = null, lastRankDraw = 0;
  let toastEl = null, toastTimer = 0;
  let forkEl = null, activePromptFork = null;

  function syncMinimapCollapseUI() {
    if (!minimapEl) return;
    minimapEl.classList.toggle('collapsed', minimapCollapsed);
    document.body.classList.toggle('mm-collapsed', minimapCollapsed);
    const btn = minimapEl.querySelector('#mm-toggle');
    const fold = minimapEl.querySelector('#mm-fold');
    if (btn) {
      btn.setAttribute('aria-expanded', minimapCollapsed ? 'false' : 'true');
      btn.title = minimapCollapsed ? 'Mostrar mapa 2D' : 'Ocultar mapa 2D';
    }
    if (fold) fold.textContent = minimapCollapsed ? '+' : '−';
  }

  function syncRankCollapseUI() {
    if (!rankEl) return;
    rankEl.classList.toggle('collapsed', rankCollapsed);
    const btn = rankEl.querySelector('#rk-toggle');
    const fold = rankEl.querySelector('#rk-fold');
    if (btn) {
      btn.setAttribute('aria-expanded', rankCollapsed ? 'false' : 'true');
      btn.title = rankCollapsed ? 'Mostrar ranking' : 'Ocultar ranking';
    }
    if (fold) fold.textContent = rankCollapsed ? '+' : '−';
  }

  function ensureOverlays() {
    const stage = $('stage');
    if (!stage) return;

    if (!minimapEl) {
      minimapEl = document.createElement('div');
      minimapEl.id = 'map3d-minimap';
      minimapEl.innerHTML =
        '<button type="button" class="mm-head" id="mm-toggle" aria-expanded="true" title="Ocultar mapa 2D">' +
          '<span class="mm-collapsed-label">Mapa 2D</span>' +
          '<span id="mm-biome">Parque / Cidade</span>' +
          '<span class="rk-head-right"><b id="mm-pct">0%</b><span class="hud-fold" id="mm-fold" aria-hidden="true">−</span></span>' +
        '</button>' +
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
      minimapEl.querySelector('#mm-toggle').onclick = () => {
        minimapCollapsed = !minimapCollapsed;
        setLS('pp3d_minimap_collapsed', minimapCollapsed ? '1' : '0');
        syncMinimapCollapseUI();
        if (!minimapCollapsed && state.active) {
          drawMinimap(state.sDist, state.lastGrade || 0, { rivals: showRivals ? state.competitors : [] });
        }
      };
      syncMinimapCollapseUI();
    }

    if (!rankEl) {
      rankEl = document.createElement('div');
      rankEl.id = 'map3d-rank';
      rankEl.hidden = true;
      rankEl.innerHTML =
        '<button type="button" class="rk-head" id="rk-toggle" aria-expanded="true" title="Ocultar ranking">' +
          '<span>Ranking</span>' +
          '<span class="rk-head-right"><b id="rk-pos">P1/1</b><span class="hud-fold" id="rk-fold" aria-hidden="true">−</span></span>' +
        '</button>' +
        '<div class="rk-list" id="rk-list"></div>';
      stage.appendChild(rankEl);
      rankHeadEl = rankEl.querySelector('#rk-pos');
      rankListEl = rankEl.querySelector('#rk-list');
      rankEl.querySelector('#rk-toggle').onclick = () => {
        rankCollapsed = !rankCollapsed;
        setLS('pp3d_rank_collapsed', rankCollapsed ? '1' : '0');
        syncRankCollapseUI();
        if (!rankCollapsed && state.active) {
          drawRanking(state.sDist, state.competitors, true);
        }
      };
      syncRankCollapseUI();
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
    if (!visible || minimapCollapsed) return;
    const B = window.PPWorldBiomes;
    const ctx = minimapCv.getContext('2d');
    const W = minimapCv.width, H = minimapCv.height;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(ensureMinimapBase(W, H, B), 0, 0);

    // Pacers / Rivais (atletas reais no pelotão)
    if (showRivals && Array.isArray(ghostState?.rivals)) {
      ghostState.rivals.forEach(rv => {
        if (!rv || !rv.enabled) return;
        const [rx, ry] = mmPointAt(rv.s, W, H, B);
        ctx.beginPath();
        ctx.arc(rx, ry, 2.9, 0, Math.PI * 2);
        ctx.fillStyle = '#' + (rv.color >>> 0).toString(16).padStart(6, '0');
        ctx.fill();
      });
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

  function fmtGap(diffM) {
    const abs = Math.abs(diffM);
    if (abs < 1) return '0 m';
    const sign = diffM > 0 ? '+' : '-';
    if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(1)} km`;
    return `${sign}${Math.round(abs)} m`;
  }

  function drawRanking(sDist, competitors, force) {
    if (!rankEl || !rankListEl || !rankHeadEl) return;
    const inTrans = $('trans') && !$('trans').hidden;
    const visible = showRivals && Array.isArray(competitors) && competitors.length > 0 && bgMode === 'road3d' && !$('s3')?.hidden && !inTrans;
    rankEl.hidden = !visible;
    if (!visible) return;

    const now = performance.now();
    if (!force && now - lastRankDraw < 250) return;
    lastRankDraw = now;

    const entries = [{ name: 'VOCÊ', s: sDist, color: '#c6f02b', me: true }];
    for (let i = 0; i < competitors.length; i++) {
      const rv = competitors[i];
      if (!rv || !rv.enabled) continue;
      entries.push({
        name: rv.name || ('P' + (i + 1)),
        s: rv.s,
        color: '#' + (rv.color >>> 0).toString(16).padStart(6, '0'),
        me: false
      });
    }
    entries.sort((a, b) => b.s - a.s);

    const meIdx = entries.findIndex(e => e.me);
    rankHeadEl.textContent = `P${meIdx + 1}/${entries.length}`;
    if (rankCollapsed) return;

    let html = '';
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const diff = e.s - sDist;
      const gapCls = e.me ? '' : (diff > 0.5 ? ' ahead' : (diff < -0.5 ? ' behind' : ''));
      const gapTxt = e.me ? '—' : fmtGap(diff);
      html +=
        `<div class="rk-row${e.me ? ' me' : ''}">` +
        `<span class="rk-pos">${i + 1}</span>` +
        `<span class="rk-dot" style="background:${e.color}"></span>` +
        `<span class="rk-name">${e.name}</span>` +
        `<span class="rk-gap${gapCls}">${gapTxt}</span>` +
        `</div>`;
    }
    rankListEl.innerHTML = html;
  }

  /* ---------- Botões do HUD ---------- */
  let camBtn = null;
  function ensureHudButtons() {
    const wrap = document.querySelector('.hud-btns');
    if (!wrap) return;
    if (!camBtn) {
      camBtn = document.createElement('button');
      camBtn.id = 'cam-btn'; camBtn.type = 'button';
      camBtn.onclick = () => { camMode = camMode === '3rd' ? '1st' : '3rd'; setLS('pp3d_cam', camMode); syncHudButtons(); };
      wrap.insertBefore(camBtn, wrap.firstChild);
    }
    syncHudButtons();
  }

  function syncHudButtons() {
    const active = bgMode === 'road3d';
    if (camBtn) { camBtn.hidden = !active; camBtn.textContent = camMode === '1st' ? '1ª pessoa' : '3ª pessoa'; }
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

  /* ---------- Leitura de telemetria (barramento global + fallback DOM) ---------- */
  const busState = {
    hasBus: false,
    hasSpeed: false,
    hasTarget: false,
    hasDist: false,
    hasCadence: false,
    hasBike: false,
    hasPaused: false,
    hasCounting: false,
    hasDemoMult: false,
    speedKmh: 0,
    targetSpeedKmh: 0,
    distM: 0,
    cadenceRpm: 0,
    watts: 0,
    hr: 0,
    isBike: false,
    paused: false,
    counting: false,
    demoMult: 1,
    updatedAt: 0,
    effSpeed: 0,
    effTarget: 0,
    effDist: 0,
    effCadence: 0,
    effIsBike: false,
    effPaused: false,
    effCounting: false,
    effDemoMult: 1
  };

  function readBusIntoState() {
    const b = window.liveTelemetry;
    const s = busState;
    if (!b || typeof b !== 'object') {
      s.hasBus = false;
      s.hasSpeed = false;
      s.hasTarget = false;
      s.hasDist = false;
      s.hasCadence = false;
      s.hasBike = false;
      s.hasPaused = false;
      s.hasCounting = false;
      s.hasDemoMult = false;
      s.speedKmh = 0;
      s.targetSpeedKmh = 0;
      s.distM = 0;
      s.cadenceRpm = 0;
      s.watts = 0;
      s.hr = 0;
      s.isBike = false;
      s.paused = false;
      s.counting = false;
      s.demoMult = 1;
      s.updatedAt = 0;
      return s;
    }
    s.hasBus = true;
    const nSpeed = Number(b.speedKmh);
    s.hasSpeed = Number.isFinite(nSpeed) && nSpeed >= 0;
    s.speedKmh = s.hasSpeed ? nSpeed : 0;
    const nTarget = Number(b.targetSpeedKmh);
    s.hasTarget = Number.isFinite(nTarget) && nTarget >= 0;
    s.targetSpeedKmh = s.hasTarget ? nTarget : s.speedKmh;
    const nDist = Number(b.distM);
    s.hasDist = Number.isFinite(nDist) && nDist >= 0;
    s.distM = s.hasDist ? nDist : 0;
    const nCad = Number(b.cadenceRpm);
    s.hasCadence = Number.isFinite(nCad) && nCad >= 0;
    s.cadenceRpm = s.hasCadence ? nCad : 0;
    const nW = Number(b.watts);
    s.watts = Number.isFinite(nW) && nW >= 0 ? nW : 0;
    const nHr = Number(b.hr);
    s.hr = Number.isFinite(nHr) && nHr >= 0 ? nHr : 0;
    s.hasBike = typeof b.isBike === 'boolean';
    s.isBike = s.hasBike ? b.isBike : false;
    s.hasPaused = typeof b.paused === 'boolean';
    s.paused = s.hasPaused ? b.paused : false;
    s.hasCounting = typeof b.counting === 'boolean';
    s.counting = s.hasCounting ? b.counting : false;
    const nMult = Number(b.demoMult);
    s.hasDemoMult = Number.isFinite(nMult) && nMult > 0;
    s.demoMult = s.hasDemoMult ? nMult : 1;
    const nUpd = Number(b.updatedAt);
    s.updatedAt = Number.isFinite(nUpd) ? nUpd : 0;
    return s;
  }

  function domSpeedKmh() { const n = parseFloat($('v')?.textContent || '0'); return isFinite(n) && n >= 0 ? n : 0; }
  function domCadence() { const n = parseFloat($('c')?.textContent || '0'); return isFinite(n) && n >= 0 ? n : 0; }
  function domDistM() { const km = parseFloat($('d')?.textContent || '0'); return isFinite(km) && km >= 0 ? km * 1000 : 0; }
  function domIsBike() { return ($('cu')?.textContent || '').toLowerCase().includes('rpm'); }
  function domDemoMult() {
    const demo = $('demo'), sx = $('sx');
    if (demo && demo.checked && sx) { const m = parseFloat(sx.value); return isFinite(m) && m > 0 ? m : 1; }
    return 1;
  }

  function readTelemetrySnapshot() {
    const s = readBusIntoState();
    if (s.hasBus && s.hasSpeed) s.effSpeed = s.speedKmh;
    else if (s.hasBus && s.hasTarget) s.effSpeed = s.targetSpeedKmh;
    else s.effSpeed = domSpeedKmh();
    s.effTarget = (s.hasBus && s.hasTarget) ? s.targetSpeedKmh : s.effSpeed;
    s.effCadence = (s.hasBus && s.hasCadence) ? s.cadenceRpm : domCadence();
    s.effDist = (s.hasBus && s.hasDist) ? s.distM : domDistM();
    s.effIsBike = (s.hasBus && s.hasBike) ? s.isBike : domIsBike();
    const body = document.body;
    const bodyPaused = !!(body && body.classList.contains('paused'));
    const bodyCountdown = !!(body && body.classList.contains('countdown'));
    s.effPaused = bodyPaused || (s.hasBus && s.paused);
    s.effCounting = bodyCountdown || (s.hasBus && s.counting);
    s.effDemoMult = (s.hasBus && s.hasDemoMult) ? s.demoMult : domDemoMult();
    return s;
  }

  function readSpeedKmh() {
    const s = readBusIntoState();
    if (s.hasBus && s.hasSpeed) return s.speedKmh;
    if (s.hasBus && s.hasTarget) return s.targetSpeedKmh;
    return domSpeedKmh();
  }
  function readCadence() {
    const s = readBusIntoState();
    return (s.hasBus && s.hasCadence) ? s.cadenceRpm : domCadence();
  }
  function readDistM() {
    const s = readBusIntoState();
    return (s.hasBus && s.hasDist) ? s.distM : domDistM();
  }
  function readIsBike() {
    const s = readBusIntoState();
    return (s.hasBus && s.hasBike) ? s.isBike : domIsBike();
  }
  function readDemoMult() {
    const s = readBusIntoState();
    if (s.hasBus && s.hasDemoMult) return s.demoMult;
    return domDemoMult();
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
    startOffset: 0,
    distSeekOffset: 0,
    offLastDist: null,
    offLastUpdated: null,
    offSampleAt: -1,
    offBaseAbs: 0,
    speedCurKmh: 0,
    targetSpeedKmh: 0,
    accelMs2: 0,
    pausedNow: false,
    playbackPref,
    activePlaybackMode: 'realtime',
    resolvedPlaybackMode: 'realtime',
    prerenderActive: false,
    prerenderReady: false,
    prerenderFailed: false,
    prerenderProgress: 0,
    prerenderLowRes: false,
    deviceInfo: null,
    lastKmCrossed: 0,
    lastBiomeId: 'park',
    lastMilestonePulse: -99,
    choices: {},
    pacerRigs: [],
    sharedWeaveTex: null,
    botGltf: null,
    fovCur: RENDER_ART_CONFIG.baseFov,
    rollCur: 0,
    pitchCur: 0,
    camOffsetCur: null,
    resizeHandler: null,
    loadToken: 0,
    sessionTime: 0,
    sessionStartDist: 0,
    competitors: [],
    rivalSeed: 'powerpace-default',
    rivalCountCfg: 7,
    rivalRank: 1,
    rivalCount: 0,
    lastGrade: 0,
    finishRollUntil: 0,
    stage: {
      active: false,
      phase: 'live',
      startDist: 0,
      finishDist: null,
      remainingSec: null,
      avgSpeedMs: 0,
      countdownSec: 0,
      label: ''
    }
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

  /* ---------- Reprodução pré-renderizada (vídeo leve sincronizado ao percurso) ---------- */
  const playback = {
    overlay: null,
    ctx: null,
    ring: [],
    seq: 0,
    captureW: 0,
    captureH: 0,
    captureInterval: 1 / 15,
    lastInterval: 1 / 15,
    playbackTime: 0,
    lastCaptureT: -1,
    captureCount: 0
  };

  function buildDeviceInfo(softwareGl) {
    const nav = window.navigator || {};
    return {
      softwareGl: !!softwareGl,
      deviceMemory: nav.deviceMemory,
      ua: nav.userAgent || '',
      maxTouchPoints: nav.maxTouchPoints || 0,
      mobile: !!(nav.userAgentData && nav.userAgentData.mobile)
    };
  }

  function refreshPlaybackDecision(softwareGl) {
    const info = buildDeviceInfo(softwareGl !== undefined ? softwareGl : state.isSoftwareGl);
    state.deviceInfo = info;
    state.prerenderLowRes = ppDetectModestDevice(info);
    playback.captureInterval = 1 / (state.prerenderLowRes ? PLAYBACK_CONFIG.captureFpsLow : PLAYBACK_CONFIG.captureFpsHigh);
    const resolved = ppResolvePlaybackMode(playbackPref, info);
    state.resolvedPlaybackMode = resolved;
    if (!state.active) state.activePlaybackMode = resolved;
    return resolved;
  }

  function ensurePlaybackOverlay() {
    if (playback.overlay && playback.overlay.parentNode) return playback.overlay;
    const host = $('bg-road3d');
    if (!host) return null;
    const cvs = document.createElement('canvas');
    cvs.id = 'r3d-playback';
    cvs.setAttribute('aria-hidden', 'true');
    cvs.style.position = 'absolute';
    cvs.style.inset = '0';
    cvs.style.width = '100%';
    cvs.style.height = '100%';
    cvs.style.pointerEvents = 'none';
    cvs.style.display = 'none';
    host.appendChild(cvs);
    const ctx = cvs.getContext('2d');
    if (!ctx) {
      try { cvs.remove(); } catch {}
      return null;
    }
    playback.overlay = cvs;
    playback.ctx = ctx;
    return cvs;
  }

  function syncPlaybackOverlaySize() {
    const ov = playback.overlay;
    if (!ov) return;
    const host = $('bg-road3d');
    if (!host) return;
    const w = Math.max(1, host.clientWidth || window.innerWidth || 1);
    const h = Math.max(1, host.clientHeight || window.innerHeight || 1);
    const pr = state.renderer
      ? Math.max(1, state.renderer.getPixelRatio ? state.renderer.getPixelRatio() : 1)
      : Math.min(2, window.devicePixelRatio || 1);
    const ow = Math.max(1, Math.round(w * pr));
    const oh = Math.max(1, Math.round(h * pr));
    if (ov.width !== ow || ov.height !== oh) {
      ov.width = ow;
      ov.height = oh;
    }
    const maxW = state.prerenderLowRes ? PLAYBACK_CONFIG.captureMaxWidthLow : PLAYBACK_CONFIG.captureMaxWidthHigh;
    const cw = Math.max(1, Math.min(ow, maxW));
    const ch = Math.max(1, Math.round(cw * (oh / ow)));
    if (playback.captureW !== cw || playback.captureH !== ch) {
      playback.captureW = cw;
      playback.captureH = ch;
      for (let i = 0; i < playback.ring.length; i++) {
        const f = playback.ring[i];
        if (f.canvas) { f.canvas.width = cw; f.canvas.height = ch; }
        f.valid = false;
      }
      playback.lastCaptureT = -1;
    }
  }

  function capturePlaybackFrame() {
    const src = state.renderer && state.renderer.domElement;
    if (!src || !src.width || !src.height) throw new Error('Canvas WebGL indisponível');
    if (!(playback.captureW > 0 && playback.captureH > 0)) syncPlaybackOverlaySize();
    const w = playback.captureW, h = playback.captureH;
    if (!(w > 0 && h > 0)) throw new Error('Buffer de reprodução sem dimensões');
    let slot = null;
    if (playback.ring.length < PLAYBACK_CONFIG.ringSize) {
      const cvs = document.createElement('canvas');
      cvs.width = w;
      cvs.height = h;
      const ctx = cvs.getContext('2d');
      if (!ctx) throw new Error('Contexto 2D indisponível');
      slot = { canvas: cvs, ctx, t: -1, sDist: 0, valid: false };
      playback.ring.push(slot);
    } else {
      slot = playback.ring[playback.seq % PLAYBACK_CONFIG.ringSize];
    }
    playback.seq++;
    if (slot.canvas.width !== w) slot.canvas.width = w;
    if (slot.canvas.height !== h) slot.canvas.height = h;
    slot.ctx.globalAlpha = 1;
    slot.ctx.globalCompositeOperation = 'source-over';
    slot.ctx.imageSmoothingEnabled = true;
    slot.ctx.drawImage(src, 0, 0, w, h);
    slot.t = playback.playbackTime;
    slot.sDist = state.sDist;
    slot.valid = true;
    playback.captureCount++;
    state.prerenderReady = true;
    state.prerenderProgress = 1;
  }

  function drawPlaybackFrame() {
    const ov = playback.overlay, ctx = playback.ctx;
    if (!ov || !ctx) return;
    const frames = playback.ring;
    let oldest = null, latest = null, prev = null, next = null;
    const delay = Math.max(playback.captureInterval, Math.min(0.2, playback.lastInterval || playback.captureInterval));
    const tNow = state.pausedNow ? 1e12 : (playback.playbackTime - delay);
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      if (!f || !f.valid) continue;
      if (!oldest || f.t < oldest.t) oldest = f;
      if (!latest || f.t > latest.t) latest = f;
      if (f.t <= tNow) { if (!prev || f.t > prev.t) prev = f; }
      else { if (!next || f.t < next.t) next = f; }
    }
    if (!oldest || !latest) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;
    if (ctx.imageSmoothingQuality) ctx.imageSmoothingQuality = 'high';
    if (tNow <= oldest.t) {
      ctx.clearRect(0, 0, ov.width, ov.height);
      ctx.drawImage(oldest.canvas, 0, 0, ov.width, ov.height);
    } else if (tNow >= latest.t) {
      ctx.clearRect(0, 0, ov.width, ov.height);
      ctx.drawImage(latest.canvas, 0, 0, ov.width, ov.height);
    } else if (prev && next) {
      const span = next.t - prev.t;
      const alpha = span > 1e-5 ? Math.max(0, Math.min(1, (tNow - prev.t) / span)) : 1;
      ctx.clearRect(0, 0, ov.width, ov.height);
      ctx.globalAlpha = 1;
      ctx.drawImage(prev.canvas, 0, 0, ov.width, ov.height);
      ctx.globalAlpha = alpha;
      ctx.drawImage(next.canvas, 0, 0, ov.width, ov.height);
      ctx.globalAlpha = 1;
    } else {
      ctx.clearRect(0, 0, ov.width, ov.height);
      ctx.drawImage(latest.canvas, 0, 0, ov.width, ov.height);
    }
  }

  function resetPlaybackRing() {
    for (let i = 0; i < playback.ring.length; i++) {
      const f = playback.ring[i];
      if (f.canvas) { f.canvas.width = 1; f.canvas.height = 1; }
      f.valid = false;
      f.t = -1;
    }
    playback.ring = [];
    playback.seq = 0;
    playback.lastCaptureT = -1;
    playback.captureCount = 0;
    playback.lastInterval = playback.captureInterval;
  }

  function disablePrerenderPlayback(reason) {
    state.prerenderFailed = true;
    state.prerenderActive = false;
    state.prerenderReady = false;
    state.prerenderProgress = 0;
    state.activePlaybackMode = 'realtime';
    if (playback.overlay) playback.overlay.style.display = 'none';
    for (let i = 0; i < playback.ring.length; i++) playback.ring[i].valid = false;
    resetPlaybackRing();
    try { console.warn('Pré-renderização do mapa indisponível; usando tempo real:', reason); } catch {}
  }

  function refreshPrerenderNow() {
    if (!state.prerenderActive || state.prerenderFailed) return;
    try {
      syncPlaybackOverlaySize();
      for (let i = 0; i < playback.ring.length; i++) playback.ring[i].valid = false;
      playback.seq = 0;
      playback.playbackTime = 0;
      playback.lastCaptureT = -1;
      playback.lastInterval = playback.captureInterval;
      renderFrame();
      capturePlaybackFrame();
      playback.lastCaptureT = playback.playbackTime;
      drawPlaybackFrame();
    } catch (err) {
      disablePrerenderPlayback(err);
      renderFrame();
    }
  }

  function cleanupPlaybackResources() {
    if (playback.overlay) {
      try { playback.overlay.remove(); } catch {
        if (playback.overlay.parentNode) playback.overlay.parentNode.removeChild(playback.overlay);
      }
      playback.overlay = null;
    }
    playback.ctx = null;
    resetPlaybackRing();
    playback.captureW = 0;
    playback.captureH = 0;
    playback.playbackTime = 0;
    state.prerenderActive = false;
    state.prerenderReady = false;
    state.prerenderFailed = false;
    state.prerenderProgress = 0;
    state.pausedNow = false;
  }

  function updateFrameOutput(dt) {
    if (!state.prerenderActive || state.prerenderFailed) {
      renderFrame();
      return;
    }
    if (!state.pausedNow) playback.playbackTime += dt;
    const due = playback.lastCaptureT < 0 || (playback.playbackTime - playback.lastCaptureT) >= playback.captureInterval;
    if (due) {
      try {
        renderFrame();
        capturePlaybackFrame();
        if (playback.lastCaptureT >= 0) {
          const iv = playback.playbackTime - playback.lastCaptureT;
          playback.lastInterval = Math.max(0.016, Math.min(0.25, iv));
        }
        playback.lastCaptureT = playback.playbackTime;
      } catch (err) {
        disablePrerenderPlayback(err);
        renderFrame();
        return;
      }
    }
    drawPlaybackFrame();
  }

  function discardTemporaryPrepResources() {
    // Libera apenas listas temporárias de render (não toca em texturas/geometrias da cena).
    try {
      if (state.renderer && state.renderer.renderLists && state.renderer.renderLists.dispose) {
        state.renderer.renderLists.dispose();
      }
    } catch {}
  }

  function buildPrebakedEnvironments(renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileCubemapShader?.();
    const presets = {
      day: {
        zenith: [0.18, 0.37, 0.70],
        horizon: [0.88, 0.80, 0.64],
        ground: [0.22, 0.18, 0.09],
        sun: [7.4, 6.2, 4.2],
        sunDir: [0.78, 0.53, 0.35],
        sunRadius: 4.2
      },
      sunset: {
        zenith: [0.20, 0.20, 0.40],
        horizon: [0.98, 0.48, 0.18],
        ground: [0.20, 0.14, 0.10],
        sun: [7.6, 3.5, 1.0],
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

  /* ---------- Clonagem e animação de Pacers / Rivais (Xbot.glb real) ---------- */
  function cloneSkinnedGltf(source) {
    const sourceLookup = new Map();
    const cloneLookup = new Map();
    const clone = source.clone(true);
    const parallelTraverse = (a, b, cb) => {
      cb(a, b);
      for (let i = 0; i < a.children.length; i++) {
        parallelTraverse(a.children[i], b.children[i], cb);
      }
    };
    parallelTraverse(source, clone, (srcNode, dstNode) => {
      sourceLookup.set(dstNode, srcNode);
      cloneLookup.set(srcNode, dstNode);
    });
    clone.traverse(node => {
      if (!node.isSkinnedMesh) return;
      const sourceMesh = sourceLookup.get(node);
      if (!sourceMesh || !sourceMesh.skeleton) return;
      node.skeleton = sourceMesh.skeleton.clone();
      node.bindMatrix.copy(sourceMesh.bindMatrix);
      node.skeleton.bones = sourceMesh.skeleton.bones.map(bone => cloneLookup.get(bone));
      node.bind(node.skeleton, node.bindMatrix);
    });
    return clone;
  }

  function createPacerRig(botGltf, renderer, sharedWeaveTex, profile, idx) {
    const root = cloneSkinnedGltf(botGltf.scene);
    root.rotation.order = 'YXZ';
    root.traverse(o => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
    const look = window.PPWorldAvatarLook
      ? window.PPWorldAvatarLook.enhanceCharacter(root, renderer, {
          weaveTex: sharedWeaveTex || undefined,
          jersey: profile.jersey,
          jerseyDk: profile.jerseyDk,
          shorts: profile.shorts,
          accent: profile.accent,
          secondary: profile.secondary,
          hair: profile.hair,
          skin: profile.skin,
          number: profile.number,
          brand: 'PACER'
        })
      : null;
    const bike = window.PPWorldCyclist
      ? window.PPWorldCyclist.createRoadBike({ accent: profile.accent, bottle: profile.secondary })
      : null;
    if (bike) root.add(bike.group);
    const cyclist = window.PPWorldCyclist
      ? window.PPWorldCyclist.createCyclistController(root)
      : null;

    // Evita descarte incorreto de SkinnedMesh/equipamentos/bike pelo frustum culling do Three.js r128
    root.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
      }
    });

    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    (botGltf.animations || []).forEach(clip => { actions[clip.name] = mixer.clipAction(clip); });
    if (actions.idle) actions.idle.play();

    return {
      root,
      look,
      bike,
      cyclist,
      mixer,
      actions,
      activeAction: actions.idle || null,
      wasBike: false,
      phaseOffset: (idx * 0.37) % 1.0
    };
  }

  function switchRigAction(rig, name, speedKmh) {
    const next = rig.actions[name];
    if (!next) return;
    if (rig.activeAction !== next) {
      next.reset().setEffectiveWeight(1).fadeIn(0.22).play();
      if (rig.activeAction) rig.activeAction.fadeOut(0.22);
      if (name === 'run' || name === 'walk') {
        const dur = next.getClip()?.duration || 0;
        if (dur > 0) next.time = dur * rig.phaseOffset;
      }
      rig.activeAction = next;
    }
    if (name === 'run') {
      next.timeScale = Math.max(0.7, Math.min(1.65, speedKmh / 12 || 1));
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
    cleanupPlaybackResources();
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
    const disposedGeos = new Set();
    const disposeRoot = root => {
      if (!root) return;
      root.traverse(o => {
        if (o.geometry && !disposedGeos.has(o.geometry)) {
          disposedGeos.add(o.geometry);
          o.geometry.dispose();
        }
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          ms.forEach(m => m && m.dispose && m.dispose());
        }
      });
    };
    if (state.pacerRigs && state.pacerRigs.length) {
      state.pacerRigs.forEach(rig => {
        rig.mixer?.stopAllAction?.();
        rig.look?.dispose?.();
        rig.bike?.dispose?.();
        if (rig.root?.parent) rig.root.parent.remove(rig.root);
        disposeRoot(rig.root);
      });
      state.pacerRigs = [];
    }
    if (state.sharedWeaveTex) { state.sharedWeaveTex.dispose(); state.sharedWeaveTex = null; }
    state.botGltf = null;
    if (state.botRoot) {
      disposeRoot(state.botRoot);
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
    state.speedCurKmh = 0;
    state.targetSpeedKmh = 0;
    state.accelMs2 = 0;
    state.pausedNow = false;
    state.distSeekOffset = 0;
    state.offLastDist = null;
    state.offLastUpdated = null;
    state.offSampleAt = -1;
    state.offBaseAbs = 0;
    state.activePlaybackMode = ppResolvePlaybackMode(playbackPref, state.deviceInfo || buildDeviceInfo(state.isSoftwareGl));
    hideForkPrompt();
    setPreload(false);
    if (minimapEl) minimapEl.hidden = true;
    if (rankEl) rankEl.hidden = true;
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
      refreshPlaybackDecision(isSw);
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

      const hemi = new THREE.HemisphereLight(0xd4d4c2, 0x6b5a33, 0.76);
      scene.add(hemi);

      const fr = RENDER_ART_CONFIG.shadowFrustum;
      const sun = new THREE.DirectionalLight(0xffdba0, 3.15);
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
      // Clona o corpo Xbot limpo (antes de anexar bike/equipamentos ao personagem principal)
      const sharedWeaveTex = window.PPWorldAvatarLook?.createWeaveTexture
        ? window.PPWorldAvatarLook.createWeaveTexture(renderer)
        : null;
      const pacerRigs = [];
      for (let i = 0; i < RIVAL_ROSTER.length; i++) {
        const rig = createPacerRig(botGltf, renderer, sharedWeaveTex, RIVAL_ROSTER[i], i);
        rig.root.visible = false;
        scene.add(rig.root);
        pacerRigs.push(rig);
      }

      botRoot.rotation.order = 'YXZ';
      botRoot.traverse(o => {
        if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
      scene.add(botRoot);

      const avatarLook = window.PPWorldAvatarLook
        ? window.PPWorldAvatarLook.enhanceCharacter(botRoot, renderer, sharedWeaveTex ? { weaveTex: sharedWeaveTex } : undefined)
        : null;
      const bike = window.PPWorldCyclist ? window.PPWorldCyclist.createRoadBike() : null;
      if (bike) botRoot.add(bike.group);
      const cyclist = window.PPWorldCyclist ? window.PPWorldCyclist.createCyclistController(botRoot) : null;
      botRoot.traverse(o => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          o.frustumCulled = false;
        }
      });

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
      state.pacerRigs = pacerRigs;
      state.sharedWeaveTex = sharedWeaveTex;
      state.botGltf = botGltf;
      const B = window.PPWorldBiomes;
      const startOffset = B.getBiomeStartOffset ? B.getBiomeStartOffset(startBiome) : 0;
      state.startOffset = startOffset;
      state.distSeekOffset = 0;
      state.offLastDist = null;
      state.offLastUpdated = null;
      state.offSampleAt = -1;
      state.offBaseAbs = 0;
      state.speedCurKmh = 0;
      state.targetSpeedKmh = 0;
      state.accelMs2 = 0;
      state.pausedNow = false;
      state.prerenderFailed = false;
      state.prerenderReady = false;
      state.prerenderProgress = 0;
      refreshPlaybackDecision(isSw);
      state.sDist = Math.max(0, startOffset + readDistM());
      state.sessionStartDist = state.sDist;
      state.sessionTime = 0;
      state.lastKmCrossed = Math.floor(state.sDist / 1000);
      const startBiomeObj = B.getBiomeBlend(state.sDist).primary;
      state.lastBiomeId = startBiomeObj.id;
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
      discardTemporaryPrepResources();

      // Preparação do modo pré-renderizado (mesma cena/aparência; apenas buffer de reprodução leve)
      state.activePlaybackMode = state.resolvedPlaybackMode;
      state.prerenderActive = false;
      if (state.activePlaybackMode === 'prerendered') {
        setPreload(true, 95, 'Pré-renderizando quadros do percurso…');
        await new Promise(r => requestAnimationFrame(r));
        if (myToken !== state.loadToken) {
          (envMaps._targets || []).forEach(rt => rt && rt.dispose && rt.dispose());
          world.dispose(); texLib.dispose(); renderer.dispose(); return;
        }
        try {
          playback.captureInterval = 1 / (state.prerenderLowRes ? PLAYBACK_CONFIG.captureFpsLow : PLAYBACK_CONFIG.captureFpsHigh);
          if (!ensurePlaybackOverlay()) throw new Error('Overlay de reprodução indisponível');
          syncPlaybackOverlaySize();
          setPreload(true, 97, 'Capturando quadros em reprodução pré-renderizada…');
          playback.playbackTime = 0;
          playback.lastCaptureT = -1;
          playback.lastInterval = playback.captureInterval;
          renderFrame();
          capturePlaybackFrame();
          playback.lastCaptureT = playback.playbackTime;
          setPreload(true, 99, 'Reprodução pré-renderizada pronta');
        } catch (prepErr) {
          disablePrerenderPlayback(prepErr);
        }
      }

      const onResize = () => {
        if (!state.renderer || !state.camera) return;
        const w = host.clientWidth || window.innerWidth;
        const h = Math.max(1, host.clientHeight || window.innerHeight);
        state.camera.aspect = w / h;
        state.camera.updateProjectionMatrix();
        state.renderer.setSize(w, h);
        if (state.composer) state.composer.setSize(w, h);
        if (state.bloomPass && state.bloomPass.setSize) state.bloomPass.setSize(w, h);
        syncPlaybackOverlaySize();
      };
      state.resizeHandler = onResize;
      window.addEventListener('resize', onResize);

      state.loading = false;
      state.active = true;
      state.lastTime = performance.now();
      if (state.activePlaybackMode === 'prerendered' && !state.prerenderFailed) {
        state.prerenderActive = true;
        if (playback.overlay) playback.overlay.style.display = 'block';
        playback.playbackTime = 0;
        playback.lastCaptureT = 0;
        playback.lastInterval = playback.captureInterval;
      } else {
        state.prerenderActive = false;
        if (playback.overlay) playback.overlay.style.display = 'none';
      }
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
      cleanupPlaybackResources();
      setPreload(true, 0, 'Não foi possível inicializar a cena 3D.');
    }
  }

  function stepWorld(dt) {
    const B = window.PPWorldBiomes;
    const tp = readTelemetrySnapshot();
    const paused = tp.effPaused;
    const counting = tp.effCounting || (state.stage.active && state.stage.phase === 'countdown');
    const inFinish = state.stage.active && state.stage.phase === 'finish';
    const rollingFinish = inFinish && state.elapsed < state.finishRollUntil;
    const frozen = paused || counting || (inFinish && !rollingFinish);
    state.pausedNow = paused;

    const rawTargetKmh = tp.effTarget;
    const mult = rollingFinish ? 1 : (tp.effDemoMult > 0 ? tp.effDemoMult : 1);
    const isBike = tp.effIsBike;

    let desiredKmh = rawTargetKmh;
    if (counting || (frozen && !rollingFinish)) desiredKmh = 0;
    else if (rollingFinish) desiredKmh = Math.max(8, rawTargetKmh);

    const prevSpeedMs = state.speedCurKmh / 3.6;
    state.speedCurKmh = ppSmoothExponential(state.speedCurKmh, desiredKmh, dt, SPEED_SMOOTH_TAU);
    if (Math.abs(state.speedCurKmh) < 0.005) state.speedCurKmh = 0;
    state.targetSpeedKmh = desiredKmh;
    const effSpeedKmh = state.speedCurKmh;
    const speedMs = effSpeedKmh / 3.6;
    if (dt > 0) {
      const rawAcc = Math.max(-12, Math.min(12, (speedMs - prevSpeedMs) / dt));
      state.accelMs2 = ppSmoothExponential(state.accelMs2, rawAcc, dt, ACCEL_SMOOTH_TAU);
      if (!Number.isFinite(state.accelMs2)) state.accelMs2 = 0;
    } else {
      state.accelMs2 = 0;
    }

    // Garante pelotão inicializado e sincronizado com esporte atual
    if (!state.competitors.length && state.rivalCountCfg > 0) {
      state.competitors = buildCompetitors(state.rivalCountCfg, isBike, state.sDist, state.rivalSeed);
    }
    if (state.competitors.length && state.competitors[0].isBike !== isBike) {
      state.competitors = buildCompetitors(state.rivalCountCfg, isBike, state.sDist, state.rivalSeed + (isBike ? '-b' : '-r'));
    }

    if (counting && dt > 0) {
      state.elapsed += dt;
    } else if (!frozen && dt > 0) {
      const ds = speedMs * dt * mult;
      state.sDist += ds;
      // Reconciliação suave com a distância oficial do barramento (evita saltos e deriva)
      if (tp.hasBus && tp.hasDist && !inFinish && mult <= 1.05) {
        const baseDist = (state.stage.active && Number.isFinite(state.stage.startDist)) ? state.stage.startDist : state.startOffset;
        const officialAbs = baseDist + state.distSeekOffset + tp.distM;
        const nowMs = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
        if (tp.distM !== state.offLastDist || tp.updatedAt !== state.offLastUpdated || state.offSampleAt < 0) {
          state.offBaseAbs = officialAbs;
          state.offLastDist = tp.distM;
          state.offLastUpdated = tp.updatedAt;
          state.offSampleAt = nowMs;
        }
        const age = Math.max(0, Math.min(1.5, (nowMs - state.offSampleAt) / 1000));
        const officialPredicted = state.offBaseAbs + speedMs * mult * age;
        state.sDist = ppReconcileDistance(state.sDist, officialPredicted, dt, RECONCILE_OPTS);
      }
      state.elapsed += dt;
      if (!inFinish) state.sessionTime += dt * mult;

      // Atualiza pacers / rivais com ritmos realistas e resposta à inclinação
      if (showRivals && state.competitors.length) {
        let ahead = 0;
        for (let i = 0; i < state.competitors.length; i++) {
          const rv = state.competitors[i];
          const rvSp = state.world?.sampleAtDist ? state.world.sampleAtDist(rv.s) : null;
          const rvGrade = rvSp ? (rvSp.grade || 0) : 0;
          const gradeFactor = isBike
            ? Math.max(0.72, Math.min(1.18, 1 - rvGrade * 2.2))
            : Math.max(0.80, Math.min(1.12, 1 - rvGrade * 1.4));
          const paceVar = 1 + 0.025 * Math.sin(state.elapsed * rv.freq + rv.phase);
          rv.speedMs = rv.baseMs * paceVar * gradeFactor;
          rv.s += rv.speedMs * dt * mult;
          if (rv.s > state.sDist) ahead++;
        }
        state.rivalRank = ahead + 1;
        state.rivalCount = state.competitors.length + 1;
      } else {
        state.rivalRank = 1;
        state.rivalCount = 0;
      }

      // Salva recorde pessoal se mantiver média maior após 500m
      const distSess = state.sDist - state.sessionStartDist;
      if (!inFinish && distSess > 500 && state.sessionTime > 30) {
        const avgMs = distSess / state.sessionTime;
        if (isBike && avgMs > explore.prBikeMs) { explore.prBikeMs = avgMs; exploreDirty = true; }
        if (!isBike && avgMs > explore.prRunMs) { explore.prRunMs = avgMs; exploreDirty = true; }
      }
      if (!inFinish) {
        explore.totalKm += ds / 1000;
        markExplored(state.sDist, state.choices);
        saveExplore(false);
      }
    } else if (showRivals && state.competitors.length) {
      let ahead = 0;
      for (let i = 0; i < state.competitors.length; i++) {
        if (state.competitors[i].s > state.sDist) ahead++;
      }
      state.rivalRank = ahead + 1;
      state.rivalCount = state.competitors.length + 1;
    } else {
      state.rivalRank = 1;
      state.rivalCount = 0;
    }
    if (frozen) state.offSampleAt = -1;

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
      showToast(`TRANSIÇÃO DE SETOR · ${curBiome.name.toUpperCase()}`, 'Novo bioma e atmosfera ativos', curBiome.accent);
      playMilestoneChime(false);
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
      rivals: showRivals ? state.competitors : [],
      stage: state.stage
    };

    const pose = state.world.updateStreaming(
      state.sDist,
      state.choices,
      state.elapsed,
      atmos,
      ghostState,
      state.elapsed - state.lastMilestonePulse,
      state.stage
    );
    if (!pose) return;
    state.lastGrade = pose.grade || 0;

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
      const crankAngle = state.bike.update(dt, speedMs, tp.effCadence, frozen);
      state.cyclist.applyCyclingPose(state.bike, crankAngle);
    } else {
      if (state.wasBike) {
        if (state.bike) state.bike.group.visible = false;
        if (state.cyclist) state.cyclist.restoreRest();
        state.botRoot.rotation.z = 0;
      }
      if (state.mixer) {
        const curAnim = state.activeAction === state.actions.run ? 'run' : (state.activeAction === state.actions.walk ? 'walk' : 'idle');
        const anim = (frozen || effSpeedKmh < 0.5)
          ? 'idle'
          : (curAnim === 'run' ? (effSpeedKmh < 6.8 ? 'walk' : 'run') : (effSpeedKmh >= 7.5 ? 'run' : 'walk'));
        switchAction(anim, effSpeedKmh);
        if (!paused) state.mixer.update(dt);
      }
    }
    state.wasBike = isBike;

    // Atualiza e anima os pacers / rivais reais (sempre carregados em memória e visíveis por toda a janela da pista)
    const rigs = state.pacerRigs || [];
    const streamBehind = window.PPWorldStreaming?.BEHIND || 110;
    const streamAhead = window.PPWorldStreaming?.AHEAD || 450;
    for (let i = 0; i < rigs.length; i++) {
      const rig = rigs[i];
      const rv = showRivals ? state.competitors[i] : null;
      if (!rv || !rv.enabled) { rig.root.visible = false; continue; }
      const rel = rv.s - state.sDist;
      if (rel < -streamBehind || rel > streamAhead) { rig.root.visible = false; continue; }
      const sp = state.world.sampleAtDist ? state.world.sampleAtDist(rv.s) : null;
      if (!sp) { rig.root.visible = false; continue; }

      const rx = Math.cos(sp.yaw), rz = Math.sin(sp.yaw);
      rig.root.position.set(sp.x + rx * rv.lane, sp.y, sp.z + rz * rv.lane);
      rig.root.rotation.y = Math.PI - sp.yaw;
      rig.root.visible = true;

      if (rig.look) rig.look.setBikeMode(isBike);
      const rvSpeed = counting ? 0 : (Number.isFinite(rv.speedMs) ? rv.speedMs : rv.baseMs);
      const rvKmh = rvSpeed * 3.6;

      if (isBike && rig.bike && rig.cyclist) {
        if (!rig.wasBike) {
          Object.values(rig.actions).forEach(a => a && a.stop && a.stop());
          rig.activeAction = null;
          rig.bike.group.visible = true;
        }
        rig.root.rotation.z = counting ? 0 : Math.max(-0.14, Math.min(0.14, -(sp.curv || 0) * rvSpeed * 2.2));
        const rvCad = rvSpeed > 0.2 ? Math.max(60, Math.min(105, rvSpeed * 9.8)) : 0;
        const crankA = rig.bike.update(dt * mult, rvSpeed, rvCad, frozen);
        rig.cyclist.applyCyclingPose(rig.bike, crankA);
      } else {
        if (rig.wasBike) {
          if (rig.bike) rig.bike.group.visible = false;
          if (rig.cyclist) rig.cyclist.restoreRest();
          rig.root.rotation.z = 0;
        }
        const curName = rig.activeAction === rig.actions.run ? 'run' : (rig.activeAction === rig.actions.walk ? 'walk' : 'idle');
        const animName = (frozen || rvKmh < 0.5)
          ? 'idle'
          : (curName === 'run' ? (rvKmh < 6.8 ? 'walk' : 'run') : (rvKmh >= 7.5 ? 'run' : 'walk'));
        switchRigAction(rig, animName, rvKmh);
        if (!paused) rig.mixer.update(dt);
      }
      rig.wasBike = isBike;
    }

    // Imersão sensorial: FOV dinâmico (sprints), banking nas curvas e pitch nas rampas
    const fwdX = Math.sin(pose.yaw), fwdZ = -Math.cos(pose.yaw);
    const boostFrac = Math.min(1, Math.max(0, (effSpeedKmh - 10) / 28));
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
    drawRanking(state.sDist, state.competitors, dt === 0);
    drawElevBar(readDistM());
  }

  function afterDraw(fn) {
    if (!state.active) return;
    if (!state.isSoftwareGl || state.prerenderActive) {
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
    updateFrameOutput(dt);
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
    refreshPlaybackDecision(state.isSoftwareGl);
    renderMapCard();
    renderBiomeButtons();
    renderTodButtons();
    renderRivalsButtons();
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
    getPlaybackMode: () => playbackPref,
    setPlaybackMode,
    getActivePlaybackMode: () => state.activePlaybackMode,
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
      const tp = readTelemetrySnapshot();
      if (tp.hasBus && tp.hasDist) {
        const baseDist = (state.stage.active && Number.isFinite(state.stage.startDist)) ? state.stage.startDist : state.startOffset;
        state.distSeekOffset = state.sDist - (baseDist + tp.distM);
      }
      state.offLastDist = null;
      state.offLastUpdated = null;
      state.offSampleAt = -1;
      if (state.competitors.length) {
        const isBike = readIsBike();
        state.competitors = buildCompetitors(state.rivalCountCfg, isBike, state.sDist, state.rivalSeed);
      }
      stepWorld(0);
      if (state.prerenderActive) refreshPrerenderNow();
      else renderFrame();
    },
    setStage: info => {
      const i = info || {};
      const prevPhase = state.stage.phase;
      const nextStartDist = Number.isFinite(i.startDist) ? i.startDist : (state.stage.startDist || state.sDist);
      if (nextStartDist !== state.stage.startDist) {
        state.distSeekOffset = 0;
        state.offLastDist = null;
        state.offLastUpdated = null;
        state.offSampleAt = -1;
      }
      state.stage = {
        active: !!i.active,
        phase: i.phase === 'countdown' || i.phase === 'finish' ? i.phase : 'live',
        startDist: nextStartDist,
        finishDist: (typeof i.finishDist === 'number' && Number.isFinite(i.finishDist)) ? i.finishDist : null,
        remainingSec: (typeof i.remainingSec === 'number' && Number.isFinite(i.remainingSec)) ? i.remainingSec : null,
        avgSpeedMs: Number.isFinite(i.avgSpeedMs) ? i.avgSpeedMs : 0,
        countdownSec: Number.isFinite(i.countdownSec) ? i.countdownSec : 0,
        label: i.label ? String(i.label) : ''
      };
      if (state.stage.phase === 'finish' && prevPhase !== 'finish') {
        state.finishRollUntil = state.elapsed + 1.5;
      }
      if (state.stage.phase === 'countdown') {
        state.finishRollUntil = 0;
      }
    },
    setCompetitors: opts => {
      const o = opts || {};
      if (typeof o.enabled === 'boolean') {
        showRivals = o.enabled;
        setLS('pp3d_rivals', showRivals ? '1' : '0');
        renderRivalsButtons();
        syncHudButtons();
      }
      if (o.seed != null) state.rivalSeed = String(o.seed);
      if (Number.isFinite(o.count)) state.rivalCountCfg = Math.max(0, Math.min(8, Math.round(o.count)));
      const isBike = o.sport ? (o.sport === 'bike') : readIsBike();
      const baseDist = Number.isFinite(o.startDist) ? Math.max(0, o.startDist) : state.sDist;
      state.competitors = state.rivalCountCfg > 0
        ? buildCompetitors(state.rivalCountCfg, isBike, baseDist, state.rivalSeed + (isBike ? '-b' : '-r'))
        : [];
    },
    getTelemetry: () => ({
      grade: state.lastGrade || 0,
      speedKmh: state.speedCurKmh,
      targetSpeedKmh: state.targetSpeedKmh,
      acceleration: state.accelMs2,
      accelerationKmhS: state.accelMs2 * 3.6,
      cadenceRpm: readCadence(),
      isBike: state.wasBike,
      rivalRank: state.rivalRank || 1,
      rivalCount: state.rivalCount || 0,
      playbackMode: playbackPref,
      activePlaybackMode: state.activePlaybackMode,
      prerenderActive: !!state.prerenderActive,
      prerenderReady: !!state.prerenderReady
    }),
    setTod: m => {
      if (!TOD_MODES.some(x => x.id === m)) return;
      tod = m; setLS('pp3d_tod', tod); renderTodButtons(); syncHudButtons();
      if (state.active) {
        stepWorld(0);
        if (state.prerenderActive) refreshPrerenderNow();
        else renderFrame();
      }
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
      stagePhase: state.stage.phase,
      rivalRank: state.rivalRank,
      rivalCount: state.rivalCount,
      showRivals,
      playbackMode: playbackPref,
      activePlaybackMode: state.activePlaybackMode,
      resolvedPlaybackMode: state.resolvedPlaybackMode,
      prerenderActive: !!state.prerenderActive,
      prerenderReady: !!state.prerenderReady,
      prerenderFailed: !!state.prerenderFailed,
      prerenderProgress: state.prerenderProgress || 0,
      deviceModest: state.deviceInfo ? ppDetectModestDevice(state.deviceInfo) : false,
      botPos: state.botRoot ? [state.botRoot.position.x, state.botRoot.position.y, state.botRoot.position.z] : null,
      camPos: state.camera ? [state.camera.position.x, state.camera.position.y, state.camera.position.z] : null
    })
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
