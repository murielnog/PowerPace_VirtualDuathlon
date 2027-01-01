/* PowerPace Training Metrics — pure calculations for power, calories, goals, TCX and persistence migrations.
 * Compatible with classic browser <script> (window.PPTraining) and Node.js CommonJS tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.PPTraining = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const CONSTANTS = Object.freeze({
    ETA_DRIVE: 0.97,              // Drivetrain efficiency (chain + bearings)
    CRR: 0.004,                   // Road cycling rolling resistance coefficient
    CDA: 0.36,                    // Effective frontal area (m^2) for upright/hoods position
    BIKE_MASS_KG: 8.0,            // Typical road bike mass (kg)
    RHO: 1.226,                   // Air density at sea level (kg/m^3)
    G: 9.81,                      // Gravity (m/s^2)
    MAX_GRADE: 0.15,              // Clamped fractional grade [-0.15, 0.15]
    MAX_WATTS: 1200,              // Peak clamp (W)
    OPT_CADENCE: 88,              // Target optimal cycling cadence (rpm)
    CYCLING_GROSS_EFFICIENCY: 0.239, // ~23.9% gross efficiency (~1 kcal per kJ mechanical work)
    ACSM_REST_VO2: 3.5,           // Resting oxygen uptake (ml/kg/min)
    WALK_SPEED_KMH: 6.5,          // Walk-to-run transition threshold (km/h)
    POWER_EMA_TAU: 2.0,           // EMA time constant (s)
    FTP_TEST_FACTOR: 0.95,        // FTP = 95% of 20-minute average power
    FTP_MAIN_SEC: 1200,           // 20-minute main effort
    FTP_LTHR_WINDOW_SEC: 900      // LTHR from the last 15 minutes of the 20-minute effort
  });

  const DEFAULT_PROFILE = Object.freeze({
    weightKg: 70,
    heightCm: 175,
    age: 35,
    sex: 'neutral',
    wheelCircM: 1.2,
    ftpWatts: 250,
    lthrBpm: 170,
    ftpUpdatedAt: 0
  });

  // 7 zonas Coggan de potência (% do FTP)
  const POWER_ZONES = Object.freeze([
    { index: 1, code: 'Z1', name: 'Recuperação', color: '#94a3b8', minPct: 0, maxPct: 0.55, rangeText: '<55%' },
    { index: 2, code: 'Z2', name: 'Resistência', color: '#38bdf8', minPct: 0.55, maxPct: 0.75, rangeText: '56–75%' },
    { index: 3, code: 'Z3', name: 'Tempo', color: '#34d399', minPct: 0.75, maxPct: 0.90, rangeText: '76–90%' },
    { index: 4, code: 'Z4', name: 'Limiar', color: '#facc15', minPct: 0.90, maxPct: 1.05, rangeText: '91–105%' },
    { index: 5, code: 'Z5', name: 'VO2 Máx', color: '#fb923c', minPct: 1.05, maxPct: 1.20, rangeText: '106–120%' },
    { index: 6, code: 'Z6', name: 'Anaeróbico', color: '#f87171', minPct: 1.20, maxPct: 1.50, rangeText: '121–150%' },
    { index: 7, code: 'Z7', name: 'Neuromuscular', color: '#e879f9', minPct: 1.50, maxPct: Infinity, rangeText: '>150%' }
  ]);

  // 5 zonas de FC ancoradas no LTHR (% do LTHR)
  const HR_ZONES = Object.freeze([
    { index: 1, code: 'Z1', name: 'Recuperação', color: '#94a3b8', minPct: 0, maxPct: 0.81, rangeText: '<81%' },
    { index: 2, code: 'Z2', name: 'Base Aeróbica', color: '#38bdf8', minPct: 0.81, maxPct: 0.90, rangeText: '81–89%' },
    { index: 3, code: 'Z3', name: 'Tempo', color: '#34d399', minPct: 0.90, maxPct: 0.94, rangeText: '90–93%' },
    { index: 4, code: 'Z4', name: 'Limiar', color: '#facc15', minPct: 0.94, maxPct: 1.00, rangeText: '94–99%' },
    { index: 5, code: 'Z5', name: 'VO2 / Anaeróbico', color: '#f87171', minPct: 1.00, maxPct: Infinity, rangeText: '≥100%' }
  ]);

  // Protocolo guiado de Teste de FTP de 20 minutos (em segundos)
  const FTP_TEST_PHASES = Object.freeze([
    { id: 'warmup', label: 'Aquecimento leve', durSec: 600, strong: false, desc: 'Pedalada confortável para preparar as pernas' },
    { id: 'activation', label: '3 tiros de ativação', durSec: 360, strong: true, desc: '3 × (1 min forte / 1 min recuperação)' },
    { id: 'blowout', label: 'Esforço forte de 5 min', durSec: 300, strong: true, desc: 'Esvazie a reserva anaeróbica em ritmo forte sustentado' },
    { id: 'recovery', label: 'Recuperação de 5 min', durSec: 300, strong: false, desc: 'Girado leve antes do bloco principal' },
    { id: 'main', label: 'Bloco principal — 20 min', durSec: 1200, strong: true, desc: 'Máximo sustentável constante; registra potência 20 min e FC dos últimos 15 min' },
    { id: 'cooldown', label: 'Volta à calma', durSec: 300, strong: false, desc: 'Pedalada leve para encerrar' }
  ]);
  const FTP_TEST_TOTAL_SEC = FTP_TEST_PHASES.reduce((a, p) => a + p.durSec, 0);

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function finite(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }

  function migrateProfile(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const w = Number(src.weightKg);
    const h = Number(src.heightCm);
    const a = Number(src.age);
    const wc = Number(src.wheelCircM);
    const ftp = Number(src.ftpWatts);
    const lthr = Number(src.lthrBpm);
    const upd = Number(src.ftpUpdatedAt);
    const sex = src.sex === 'male' || src.sex === 'female' ? src.sex : 'neutral';
    return {
      weightKg: Number.isFinite(w) && w > 0 ? Math.round(clamp(w, 30, 200) * 10) / 10 : DEFAULT_PROFILE.weightKg,
      heightCm: Number.isFinite(h) && h > 0 ? Math.round(clamp(h, 120, 220)) : DEFAULT_PROFILE.heightCm,
      age: Number.isFinite(a) && a > 0 ? Math.round(clamp(a, 10, 100)) : DEFAULT_PROFILE.age,
      sex,
      wheelCircM: Number.isFinite(wc) && wc > 0 ? Math.round(clamp(wc, 0.5, 3.0) * 1000) / 1000 : DEFAULT_PROFILE.wheelCircM,
      ftpWatts: Number.isFinite(ftp) && ftp > 0 ? Math.round(clamp(ftp, 50, 600)) : DEFAULT_PROFILE.ftpWatts,
      lthrBpm: Number.isFinite(lthr) && lthr > 0 ? Math.round(clamp(lthr, 80, 220)) : DEFAULT_PROFILE.lthrBpm,
      ftpUpdatedAt: Number.isFinite(upd) && upd > 0 ? Math.round(upd) : 0
    };
  }

  /**
   * Tabela das 7 zonas de potência (Coggan) para um FTP em watts.
   * Faixas em watts usam percentuais inteiros (55/75/90/105/120/150%).
   */
  function powerZoneTable(ftpWatts) {
    const ftp = clamp(Number(ftpWatts) || DEFAULT_PROFILE.ftpWatts, 50, 600);
    const maxWatts = [0.55, 0.75, 0.90, 1.05, 1.20, 1.50];
    return POWER_ZONES.map((z, i) => {
      const minW = i === 0 ? 0 : Math.round(ftp * maxWatts[i - 1]) + 1;
      const maxW = i < maxWatts.length ? Math.floor(ftp * maxWatts[i]) : null;
      return {
        ...z,
        minW,
        maxW,
        rangeText: z.rangeText,
        wattsText: maxW == null ? `${minW}+ W` : `${minW}–${maxW} W`
      };
    });
  }

  function classifyPowerZone(watts, ftpWatts) {
    const w = Number(watts);
    const ftp = Number(ftpWatts);
    if (!Number.isFinite(w) || w < 0 || !Number.isFinite(ftp) || ftp <= 0) return null;
    const ratio = w / ftp;
    for (let i = 0; i < POWER_ZONES.length; i++) {
      const z = POWER_ZONES[i];
      if (z.maxPct === Infinity || ratio <= z.maxPct + 1e-9) return { ...z, ratio };
    }
    return { ...POWER_ZONES[POWER_ZONES.length - 1], ratio };
  }

  function hrZoneTable(lthrBpm) {
    const lthr = clamp(Number(lthrBpm) || DEFAULT_PROFILE.lthrBpm, 80, 220);
    const maxPcts = [0.81, 0.90, 0.94, 1.00];
    return HR_ZONES.map((z, i) => {
      const minBpm = i === 0 ? 0 : Math.round(lthr * maxPcts[i - 1]) + 1;
      const maxBpm = i < maxPcts.length ? Math.floor(lthr * maxPcts[i]) : null;
      return {
        ...z,
        minBpm,
        maxBpm,
        bpmText: maxBpm == null ? `${minBpm}+ bpm` : `${minBpm}–${maxBpm} bpm`
      };
    });
  }

  function classifyHrZone(bpm, lthrBpm) {
    const v = Number(bpm);
    const lthr = Number(lthrBpm);
    if (!Number.isFinite(v) || v <= 0 || !Number.isFinite(lthr) || lthr <= 0) return null;
    const ratio = v / lthr;
    for (let i = 0; i < HR_ZONES.length; i++) {
      const z = HR_ZONES[i];
      if (z.maxPct === Infinity || ratio <= z.maxPct + 1e-9) return { ...z, ratio };
    }
    return { ...HR_ZONES[HR_ZONES.length - 1], ratio };
  }

  /**
   * Resultado do Teste de FTP de 20 minutos:
   * FTP = 95% da potência média dos 20 min; LTHR = FC média dos últimos 15 min.
   */
  function computeFtpTest(opts) {
    const o = opts || {};
    const avg20 = Number(o.avg20mW);
    const avg15Hr = Number(o.avg15mHr);
    const hasW = Number.isFinite(avg20) && avg20 > 0;
    const hasHr = Number.isFinite(avg15Hr) && avg15Hr > 0;
    const ftpWatts = hasW ? Math.round(clamp(avg20 * CONSTANTS.FTP_TEST_FACTOR, 50, 600)) : 0;
    const lthrBpm = hasHr ? Math.round(clamp(avg15Hr, 80, 220)) : 0;
    return {
      avg20mW: hasW ? Math.round(avg20) : 0,
      ftpWatts,
      avg15mHr: hasHr ? Math.round(avg15Hr) : 0,
      lthrBpm,
      estimatedPower: !!o.estimatedPower
    };
  }

  /**
   * Fase atual do protocolo guiado de FTP para um tempo decorrido (segundos).
   * Retorna { phase, index, phaseElapsed, phaseRemaining, totalElapsed, totalRemaining, done }.
   */
  function ftpTestPhaseAt(elapsedSec) {
    const t = Math.max(0, Number(elapsedSec) || 0);
    let acc = 0;
    for (let i = 0; i < FTP_TEST_PHASES.length; i++) {
      const p = FTP_TEST_PHASES[i];
      if (t < acc + p.durSec) {
        const phaseElapsed = t - acc;
        return {
          phase: p,
          index: i,
          phaseElapsed,
          phaseRemaining: p.durSec - phaseElapsed,
          totalElapsed: t,
          totalRemaining: Math.max(0, FTP_TEST_TOTAL_SEC - t),
          done: false
        };
      }
      acc += p.durSec;
    }
    const last = FTP_TEST_PHASES[FTP_TEST_PHASES.length - 1];
    return {
      phase: last,
      index: FTP_TEST_PHASES.length - 1,
      phaseElapsed: last.durSec,
      phaseRemaining: 0,
      totalElapsed: t,
      totalRemaining: 0,
      done: true
    };
  }

  /**
   * Estimate cycling power (W) from speed, cadence, optional fractional grade and rider weight.
   * Applies a bell-shaped cadence efficiency factor centered at 88 rpm and optional EMA smoothing.
   */
  function estimateBikePower(opts) {
    const o = opts || {};
    const speedKmh = Number(o.speedKmh);
    const cadenceRpm = Number(o.cadenceRpm);
    if (!Number.isFinite(speedKmh) || speedKmh < 0.5 || !Number.isFinite(cadenceRpm) || cadenceRpm < 5) {
      return 0;
    }

    const v = speedKmh / 3.6;
    const gradeRaw = Number(o.grade);
    const grade = Number.isFinite(gradeRaw) ? clamp(gradeRaw, -CONSTANTS.MAX_GRADE, CONSTANTS.MAX_GRADE) : 0;
    const riderW = Number(o.weightKg);
    const mass = (Number.isFinite(riderW) && riderW > 0 ? clamp(riderW, 30, 200) : DEFAULT_PROFILE.weightKg) + CONSTANTS.BIKE_MASS_KG;

    const fRoll = CONSTANTS.CRR * mass * CONSTANTS.G * v;
    const fAero = 0.5 * CONSTANTS.RHO * CONSTANTS.CDA * v * v * v;
    const fGrav = mass * CONSTANTS.G * grade * v;
    const pRoad = Math.max(0, (fRoll + fAero + fGrav) / CONSTANTS.ETA_DRIVE);

    const cadDiff = (cadenceRpm - CONSTANTS.OPT_CADENCE) / 60;
    const fCad = clamp(0.62 + 0.38 * Math.exp(-(cadDiff * cadDiff)), 0.55, 1.10);
    const rawWatts = clamp(pRoad * fCad, 0, CONSTANTS.MAX_WATTS);

    const prev = o.prevWatts;
    const dt = Number(o.dt);
    if (finite(prev) && Number.isFinite(dt) && dt > 0) {
      const alpha = clamp(1 - Math.exp(-dt / CONSTANTS.POWER_EMA_TAU), 0, 1);
      return clamp(prev + (rawWatts - prev) * alpha, 0, CONSTANTS.MAX_WATTS);
    }
    return rawWatts;
  }

  /**
   * Compute Mifflin-St Jeor BMR (kcal/day).
   */
  function computeBmr(profile) {
    const p = migrateProfile(profile);
    const sexConst = p.sex === 'male' ? 5 : p.sex === 'female' ? -161 : -78;
    return 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + sexConst;
  }

  /**
   * Estimate energy expenditure for an elapsed interval.
   * Returns { kcal, kcalActive, kcalRest, workKj } in floating-point kcal/kJ.
   */
  function estimateCalories(opts) {
    const o = opts || {};
    const seconds = Number(o.seconds);
    if (!Number.isFinite(seconds) || seconds <= 0) {
      return { kcal: 0, kcalActive: 0, kcalRest: 0, workKj: 0 };
    }
    const p = migrateProfile(o.profile);
    // Energia ativa = trabalho líquido realizado. TMB/repouso só entra se explicitamente solicitado.
    const bmr = o.includeRest ? computeBmr(p) : 0;
    const kcalRest = o.includeRest ? (bmr / 1440 / 60) * seconds : 0;
    let kcalActive = 0;
    let workKj = 0;

    if (o.sport === 'bike') {
      const watts = Number(o.watts);
      let effWatts = Number.isFinite(watts) && watts > 0 ? watts : 0;
      // Fallback mecânico apenas quando NÃO há sensor de potência ao vivo (um medidor real reportando 0 W indica roda livre/pausa).
      if (effWatts <= 0 && !o.wattsFromSensor) {
        const speedKmh = Number(o.speedKmh);
        if (Number.isFinite(speedKmh) && speedKmh >= 0.5) {
          const v = speedKmh / 3.6;
          const gradeRaw = Number(o.grade);
          const grade = Number.isFinite(gradeRaw) ? clamp(gradeRaw, -CONSTANTS.MAX_GRADE, CONSTANTS.MAX_GRADE) : 0;
          const mass = p.weightKg + CONSTANTS.BIKE_MASS_KG;
          const fRoll = CONSTANTS.CRR * mass * CONSTANTS.G * v;
          const fAero = 0.5 * CONSTANTS.RHO * CONSTANTS.CDA * v * v * v;
          const fGrav = mass * CONSTANTS.G * grade * v;
          effWatts = clamp(Math.max(0, (fRoll + fAero + fGrav) / CONSTANTS.ETA_DRIVE), 0, CONSTANTS.MAX_WATTS);
        }
      }
      workKj = (effWatts * seconds) / 1000;
      // Regra do produto: na bike, kcal ativa é estritamente igual ao trabalho mecânico (1 kcal = 1 kJ).
      kcalActive = workKj;
    } else {
      const speedKmh = Number(o.speedKmh);
      if (Number.isFinite(speedKmh) && speedKmh >= 0.3) {
        const gradeRaw = Number(o.grade);
        const grade = Number.isFinite(gradeRaw) ? clamp(gradeRaw, -CONSTANTS.MAX_GRADE, CONSTANTS.MAX_GRADE) : 0;
        const vMMin = (speedKmh * 1000) / 60;
        const vo2Total = speedKmh < CONSTANTS.WALK_SPEED_KMH
          ? CONSTANTS.ACSM_REST_VO2 + 0.1 * vMMin + 1.8 * vMMin * grade
          : CONSTANTS.ACSM_REST_VO2 + 0.2 * vMMin + 0.9 * vMMin * grade;
        // Apenas trabalho líquido realizado (sem TMB/repouso)
        const vo2Active = Math.max(0, vo2Total - CONSTANTS.ACSM_REST_VO2);
        const kcalPerMin = (vo2Active * p.weightKg / 1000) * 5.0;
        kcalActive = kcalPerMin * (seconds / 60);
      }
    }

    return {
      kcal: kcalActive + kcalRest,
      kcalActive,
      kcalRest,
      workKj
    };
  }

  /**
   * Parse a user-entered duration into seconds.
   * Accepts numeric minutes ('30', '12.5', '12,5'), mm:ss ('30:00'), or hh:mm:ss ('1:05:30').
   */
  function parseDuration(str) {
    if (typeof str === 'number') {
      return Number.isFinite(str) && str > 0 ? Math.round(str * 60) : 0;
    }
    const raw = String(str == null ? '' : str).trim().replace(/,/g, '.');
    if (!raw) return 0;
    if (raw.includes(':')) {
      const parts = raw.split(':').map(x => Number(x.trim()));
      if (parts.some(n => !Number.isFinite(n) || n < 0)) return 0;
      if (parts.length === 2) {
        return Math.round(parts[0] * 60 + parts[1]);
      }
      if (parts.length === 3) {
        return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
      }
      return 0;
    }
    const mins = Number(raw);
    return Number.isFinite(mins) && mins > 0 ? Math.round(mins * 60) : 0;
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) {
      return h + ':' + String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
    }
    return m + ':' + String(r).padStart(2, '0');
  }

  function parseGoal(opts) {
    const o = opts || {};
    const mode = o.mode === 'distance' ? 'distance' : 'time';
    if (mode === 'time') {
      const target = parseDuration(o.value);
      return { mode: 'time', target };
    }
    const num = Number(String(o.value == null ? '' : o.value).trim().replace(/,/g, '.'));
    return { mode: 'distance', target: Number.isFinite(num) && num > 0 ? num : 0 };
  }

  function goalProgress(opts) {
    const o = opts || {};
    const mode = o.goalMode === 'distance' ? 'distance' : 'time';
    const target = Number(o.target) > 0 ? Number(o.target) : 0;
    const current = mode === 'time' ? Math.max(0, Number(o.t) || 0) : Math.max(0, Number(o.d) || 0);
    if (!target) {
      return { mode, target: 0, current, remaining: 0, pct: 0, done: false };
    }
    const remaining = Math.max(0, target - current);
    const pct = clamp(current / target, 0, 1);
    return { mode, target, current, remaining, pct, done: current >= target };
  }

  /**
   * Migrate saved HUD order arrays, appending 'k' (kcal) to valid legacy 6-item layouts
   * instead of discarding the user's customization.
   */
  function migrateHudOrder(saved, defaults) {
    const def = Array.isArray(defaults) ? defaults.slice() : [];
    if (!Array.isArray(saved) || !def.length) return def;
    const validSet = new Set(def);
    const unique = new Set(saved);
    if (saved.length === def.length && unique.size === def.length && saved.every(k => validSet.has(k))) {
      return saved.slice();
    }
    if (
      saved.length === def.length - 1 &&
      unique.size === saved.length &&
      saved.every(k => validSet.has(k))
    ) {
      const missing = def.filter(k => !unique.has(k));
      if (missing.length === 1) return saved.concat(missing);
    }
    return def;
  }

  function escapeXml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function formatIso(ms) {
    const d = new Date(Number.isFinite(ms) ? ms : Date.now());
    return d.toISOString();
  }

  /**
   * Build a complete TCX XML payload for a duathlon leg.
   * leg.pts entries: [elapsedSec, distMeters, hrBpm, cadence, watts?]
   */
  function buildTcx(leg, meta) {
    const l = leg || {};
    const m = meta || {};
    const sport = l.k === 'bike' ? 'Biking' : 'Running';
    const startMs = Number.isFinite(l.t0) ? l.t0 : Date.now() - Math.round((l.t || 0) * 1000);
    const idIso = formatIso(startMs);
    const totalSec = Math.max(0, Number(l.t) || 0);
    const totalDistM = Math.max(0, (Number(l.d) || 0) * 1000);
    const avgHr = Number(l.h) > 0 ? Math.round(l.h) : 0;
    const avgW = Number(l.w) > 0 ? Math.round(l.w) : 0;
    const kcal = Math.max(0, Math.round(Number(l.kcal) || 0));
    const pts = Array.isArray(l.pts) ? l.pts : [];

    const notesParts = [
      'PowerPace Virtual Duathlon',
      (l.k === 'bike' ? 'Ciclismo' : 'Corrida'),
      'Dist ' + (Number(l.d) || 0).toFixed(2) + ' km',
      'Tempo ' + formatDuration(totalSec)
    ];
    if (avgHr > 0) notesParts.push('FC media ' + avgHr + ' bpm');
    if (l.k === 'bike' && avgW > 0) {
      notesParts.push('Potencia media ' + avgW + ' W' + (l.wEst ? ' (estimada por cadencia/velocidade)' : ' (sensor)'));
    }
    if (kcal > 0) notesParts.push('Calorias ' + kcal + ' kcal');
    if (l.goalMode === 'time' && Number(l.goalSec) > 0) {
      notesParts.push('Meta tempo ' + formatDuration(l.goalSec));
    } else if (Number(l.goalKm || l.goal) > 0) {
      notesParts.push('Meta dist ' + Number(l.goalKm || l.goal).toFixed(2) + ' km');
    }
    if (m.biome) notesParts.push('Bioma ' + m.biome);
    if (m.isTest || l.test) notesParts.push('TESTE');
    const notes = escapeXml(notesParts.join(' | '));

    let maxHr = 0;
    let maxSpeed = 0;
    let trackXml = '';

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!Array.isArray(p) || p.length < 2) continue;
      const tSec = Math.max(0, Number(p[0]) || 0);
      const distM = Math.max(0, Number(p[1]) || 0);
      const hr = Number(p[2]) > 0 ? Math.round(p[2]) : 0;
      const cad = Number(p[3]) > 0 ? Math.round(p[3]) : 0;
      const watts = p.length >= 5 && Number(p[4]) > 0 ? Math.round(p[4]) : 0;

      if (hr > maxHr) maxHr = hr;

      // Instantaneous speed from delta distance / delta time
      let spdMs = 0;
      if (i > 0 && Array.isArray(pts[i - 1])) {
        const dtPt = tSec - (Number(pts[i - 1][0]) || 0);
        const ddPt = distM - (Number(pts[i - 1][1]) || 0);
        if (dtPt > 0.05 && ddPt >= 0) {
          spdMs = clamp(ddPt / dtPt, 0, 35);
        }
      } else if (pts.length > 1 && Array.isArray(pts[1])) {
        const dtPt = (Number(pts[1][0]) || 0) - tSec;
        const ddPt = (Number(pts[1][1]) || 0) - distM;
        if (dtPt > 0.05 && ddPt >= 0) {
          spdMs = clamp(ddPt / dtPt, 0, 35);
        }
      } else if (totalSec > 0) {
        spdMs = clamp(totalDistM / totalSec, 0, 35);
      }
      if (spdMs > maxSpeed) maxSpeed = spdMs;

      const tIso = formatIso(startMs + Math.round(tSec * 1000));
      trackXml += '<Trackpoint>';
      trackXml += '<Time>' + tIso + '</Time>';
      trackXml += '<DistanceMeters>' + distM.toFixed(1) + '</DistanceMeters>';
      if (hr > 0) {
        trackXml += '<HeartRateBpm><Value>' + hr + '</Value></HeartRateBpm>';
      }
      if (l.k === 'bike' && cad > 0) {
        trackXml += '<Cadence>' + Math.min(254, cad) + '</Cadence>';
      }
      trackXml += '<Extensions><TPX xmlns="http://www.garmin.com/xmlschemas/ActivityExtension/v2">';
      trackXml += '<Speed>' + spdMs.toFixed(2) + '</Speed>';
      if (l.k === 'run' && cad > 0) {
        // Garmin RunCadence stores strides/min (half of steps/min)
        trackXml += '<RunCadence>' + Math.min(254, Math.round(cad / 2)) + '</RunCadence>';
      }
      if (l.k === 'bike' && watts > 0) {
        trackXml += '<Watts>' + Math.min(2000, watts) + '</Watts>';
      }
      trackXml += '</TPX></Extensions>';
      trackXml += '</Trackpoint>\n';
    }

    const raceId = m.raceId != null ? String(m.raceId) : String(startMs);
    const legIdx = m.legIndex != null ? Number(m.legIndex) + 1 : 1;
    const externalId = 'powerpace-' + raceId + '-' + legIdx + '-' + (l.k === 'bike' ? 'bike' : 'run');
    const fileName = externalId + '.tcx';

    const xml =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n' +
      '<Activities><Activity Sport="' + sport + '">\n' +
      '<Id>' + idIso + '</Id>\n' +
      '<Lap StartTime="' + idIso + '">\n' +
      '<TotalTimeSeconds>' + totalSec.toFixed(1) + '</TotalTimeSeconds>\n' +
      '<DistanceMeters>' + totalDistM.toFixed(1) + '</DistanceMeters>\n' +
      (maxSpeed > 0 ? '<MaximumSpeed>' + maxSpeed.toFixed(2) + '</MaximumSpeed>\n' : '') +
      '<Calories>' + kcal + '</Calories>\n' +
      (avgHr > 0 ? '<AverageHeartRateBpm><Value>' + avgHr + '</Value></AverageHeartRateBpm>\n' : '') +
      (maxHr > 0 ? '<MaximumHeartRateBpm><Value>' + maxHr + '</Value></MaximumHeartRateBpm>\n' : '') +
      '<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod>\n' +
      '<Track>\n' + trackXml + '</Track>\n' +
      '<Extensions><LX xmlns="http://www.garmin.com/xmlschemas/ActivityExtension/v2">' +
      (avgW > 0 ? '<AvgWatts>' + avgW + '</AvgWatts>' : '') +
      '</LX></Extensions>\n' +
      '</Lap>\n' +
      '<Notes>' + notes + '</Notes>\n' +
      '</Activity></Activities>\n' +
      '<Author xsi:type="Application_t"><Name>PowerPace Virtual Duathlon</Name></Author>\n' +
      '</TrainingCenterDatabase>\n';

    return { xml, externalId, fileName, notes: notesParts.join(' | ') };
  }

  return {
    CONSTANTS,
    DEFAULT_PROFILE,
    POWER_ZONES,
    HR_ZONES,
    FTP_TEST_PHASES,
    FTP_TEST_TOTAL_SEC,
    estimateBikePower,
    computeBmr,
    estimateCalories,
    powerZoneTable,
    classifyPowerZone,
    hrZoneTable,
    classifyHrZone,
    computeFtpTest,
    ftpTestPhaseAt,
    parseGoal,
    goalProgress,
    formatDuration,
    parseDuration,
    migrateProfile,
    migrateHudOrder,
    escapeXml,
    buildTcx
  };
});
