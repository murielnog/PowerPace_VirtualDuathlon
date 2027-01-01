/* =====================================================================
   PowerPace — Biomas, Curva do Percurso, Pontes, Marcos e Bifurcações
   Vinculados diretamente à distância acumulada (distanceMeters).
   Ciclo de 10 km repetível continuamente (0-3 Parque/Cidade,
   3-7 Serra/Floresta, 7-10+ Litoral/Mirante) com transição suave
   nos 300 metros finais de cada setor, relevo esculpido com exagero
   controlado fora da pista, paleta natural dessaturada e atmosfera
   cinematográfica centralizada em WORLD_ART_CONFIG.
   ===================================================================== */
(() => {
  'use strict';

  const WORLD_ART_CONFIG = {
    elevationExaggeration: 2.35,
    microNoiseAmp: 0.34,
    shoulderFadeStart: 5.35,
    shoulderFadeEnd: 11.5,
    maxMountainHeight: 46.0,

    // Densidades atmosféricas (FogExp2)
    fogDensityDay: 0.00142,
    fogDensityMountain: 0.00112,
    fogDensityCoast: 0.00046,
    fogDensityNightMult: 1.24,

    // Exposição global para ACESFilmicToneMapping (balanceada para dia claro contrastado)
    exposureDay: 1.08,
    exposureSunset: 1.08,
    exposureNight: 1.08,

    // Iluminação solar cinematográfica (sol dourado quente em todos os biomas; ângulo 3/4 lateral-frontal)
    sun: {
      day:    { pos: [115, 78, 52],   color: [1.00, 0.86, 0.58], intensity: 3.15 },
      sunset: { pos: [-148, 30, -44], color: [1.00, 0.50, 0.16], intensity: 3.25 },
      night:  { pos: [-78, 138, -36], color: [0.62, 0.74, 0.95], intensity: 0.86 }
    },

    // HemisphereLight: céu quente suave / rebote ocre do solo (evita sombras azuladas/pálidas)
    hemi: {
      day:    { sky: [0.68, 0.78, 0.92], ground: [0.42, 0.35, 0.20], intensity: 0.76 },
      sunset: { sky: [0.64, 0.52, 0.58], ground: [0.44, 0.27, 0.14], intensity: 0.72 },
      night:  { sky: [0.14, 0.20, 0.36], ground: [0.06, 0.07, 0.08], intensity: 0.36 }
    },

    // Céu por bioma (sRGB 0-255): azul mais quente no zênite e horizontes claros dourados/creme
    sky: {
      park:     { zenith: [0x1d, 0x5d, 0xb8], horizon: [0xdd, 0xd8, 0xc2] },
      mountain: { zenith: [0x2b, 0x68, 0xb2], horizon: [0xdc, 0xd3, 0xba] },
      coast:    { zenith: [0x15, 0x60, 0xcc], horizon: [0xe4, 0xdc, 0xc4] },
      sunset:   { zenith: [0x3c, 0x44, 0x6e], horizon: [0xf0, 0x9a, 0x58] },
      night:    { zenith: [0x09, 0x10, 0x24], horizon: [0x15, 0x21, 0x3b] }
    }
  };

  const LOOP_LEN = 10000; // 10 km por ciclo temático completo
  const TRANSITION_LEN = 300; // 300 m finais de cada setor

  const BIOMES = [
    {
      id: 'park',
      name: 'Parque / Cidade',
      start: 0,
      end: 3000,
      accent: '#c6f02b',
      skyZenith: WORLD_ART_CONFIG.sky.park.zenith,
      skyHorizon: WORLD_ART_CONFIG.sky.park.horizon,
      fogDensityDay: WORLD_ART_CONFIG.fogDensityDay
    },
    {
      id: 'mountain',
      name: 'Serra / Floresta',
      start: 3000,
      end: 7000,
      accent: '#34d399',
      skyZenith: WORLD_ART_CONFIG.sky.mountain.zenith,
      skyHorizon: WORLD_ART_CONFIG.sky.mountain.horizon,
      fogDensityDay: WORLD_ART_CONFIG.fogDensityMountain
    },
    {
      id: 'coast',
      name: 'Litoral / Mirante',
      start: 7000,
      end: 10000,
      accent: '#38bdf8',
      skyZenith: WORLD_ART_CONFIG.sky.coast.zenith,
      skyHorizon: WORLD_ART_CONFIG.sky.coast.horizon,
      fogDensityDay: WORLD_ART_CONFIG.fogDensityCoast
    }
  ];

  // Zonas de ponte/viaduto com depressão real do terreno sob o tabuleiro
  const BRIDGES = [
    { id: 'viaduct_km5', start: 4920, end: 5080, dropDepth: 15.0, type: 'viaduct' },
    { id: 'creek_km8',   start: 7945, end: 8055, dropDepth: 6.2,  type: 'coast' }
  ];

  // Marcos visuais notáveis (visíveis a 800m–1km de distância)
  const LANDMARKS = [
    { dist: 1560, type: 'tower',      name: 'Torre do Parque',      side: 1, offset: 78 },
    { dist: 2850, type: 'transition', name: 'Transição · Serra',    side: 0, offset: 0, fromLabel: 'PARQUE / CIDADE',  toLabel: 'SERRA / FLORESTA', accent: 0x34d399, theme: 'mountain' },
    { dist: 3000, type: 'portal',     name: 'Portal da Serra',      side: 0, offset: 0  },
    { dist: 5000, type: 'viaduct',    name: 'Viaduto da Neblina',   side: 0, offset: 0  },
    { dist: 6850, type: 'transition', name: 'Transição · Litoral',  side: 0, offset: 0, fromLabel: 'SERRA / FLORESTA', toLabel: 'LITORAL / MIRANTE', accent: 0x38bdf8, theme: 'coast' },
    { dist: 7000, type: 'arch',       name: 'Mirante do Atlântico', side: 0, offset: 0  },
    { dist: 9800, type: 'finish',     name: 'Farol do Mirante',     side: 0, offset: 0  },
    { dist: 9850, type: 'transition', name: 'Transição · Parque',   side: 0, offset: 0, fromLabel: 'LITORAL',          toLabel: 'PARQUE / CIDADE',   accent: 0xc6f02b, theme: 'park' }
  ];

  // Bifurcações / rotas alternativas
  const FORKS = [
    {
      id: 'park_fork',
      triggerDist: 1950,
      startDist: 2150,
      endDist: 2950,
      defaultBranch: 'flat',
      options: {
        flat: { id: 'flat', label: 'Alameda Plana', desc: 'Ritmo constante · +0.2%', gradeAdd: 0.002, curveBias: -0.0008 },
        hill: { id: 'hill', label: 'Subida do Bosque', desc: 'Desafio · +3.8% elevação', gradeAdd: 0.038, curveBias: 0.0014 }
      }
    },
    {
      id: 'mtn_fork',
      triggerDist: 5150,
      startDist: 5350,
      endDist: 6550,
      defaultBranch: 'climb',
      options: {
        climb: { id: 'climb', label: 'Subida do Mirante', desc: '+4.4% elevação panorâmica', gradeAdd: 0.044, curveBias: -0.0012 },
        flat:  { id: 'flat',  label: 'Contorno Plano', desc: 'Estrada rápida · +0.4%', gradeAdd: 0.004, curveBias: 0.0012 }
      }
    },
    {
      id: 'coast_fork',
      triggerDist: 8150,
      startDist: 8350,
      endDist: 9450,
      defaultBranch: 'shore',
      options: {
        shore: { id: 'shore', label: 'Orla da Praia', desc: 'Nível do mar · +0.1%', gradeAdd: 0.001, curveBias: 0.0009 },
        cliff: { id: 'cliff', label: 'Falésia do Farol', desc: 'Mirante alto · +3.2%', gradeAdd: 0.032, curveBias: -0.0013 }
      }
    }
  ];

  function hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  function smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function getBiomeBlend(distanceMeters) {
    const d = ((distanceMeters % LOOP_LEN) + LOOP_LEN) % LOOP_LEN;
    let park = 0, mountain = 0, coast = 0;

    if (d < 3000 - TRANSITION_LEN) {
      park = 1;
    } else if (d < 3000) {
      const t = smoothstep(3000 - TRANSITION_LEN, 3000, d);
      park = 1 - t; mountain = t;
    } else if (d < 7000 - TRANSITION_LEN) {
      mountain = 1;
    } else if (d < 7000) {
      const t = smoothstep(7000 - TRANSITION_LEN, 7000, d);
      mountain = 1 - t; coast = t;
    } else if (d < 10000 - TRANSITION_LEN) {
      coast = 1;
    } else {
      const t = smoothstep(10000 - TRANSITION_LEN, 10000, d);
      coast = 1 - t; park = t;
    }

    const primary = park >= mountain && park >= coast ? BIOMES[0] : (mountain >= coast ? BIOMES[1] : BIOMES[2]);
    return { d, weights: { park, mountain, coast }, primary, loopIndex: Math.floor(distanceMeters / LOOP_LEN) };
  }

  function getBiomeStartOffset(biomeId) {
    const b = BIOMES.find(x => x.id === biomeId);
    return b ? b.start : 0;
  }

  function getBridgeInfo(distanceMeters) {
    const d = ((distanceMeters % LOOP_LEN) + LOOP_LEN) % LOOP_LEN;
    for (const b of BRIDGES) {
      if (d >= b.start && d <= b.end) {
        const edge = 36;
        const factor = smoothstep(b.start, b.start + edge, d) * (1 - smoothstep(b.end - edge, b.end, d));
        return { bridge: b, factor };
      }
    }
    return null;
  }

  function activeForkChoice(distanceMeters, choicesMap) {
    const d = ((distanceMeters % LOOP_LEN) + LOOP_LEN) % LOOP_LEN;
    for (const f of FORKS) {
      if (d >= f.startDist && d <= f.endDist) {
        const picked = (choicesMap && choicesMap[f.id]) || f.defaultBranch;
        const opt = f.options[picked] || f.options[f.defaultBranch];
        const env = smoothstep(f.startDist, f.startDist + 140, d) * (1 - smoothstep(f.endDist - 140, f.endDist, d));
        return { fork: f, option: opt, envelope: env };
      }
    }
    return null;
  }

  function curvatureAt(s, choicesMap) {
    const base =
      Math.sin(s * 0.0041) * 0.0020 +
      Math.sin(s * 0.0097 + 1.3) * 0.0013 +
      Math.cos(s * 0.0022 + 0.7) * 0.0011;
    const fk = activeForkChoice(s, choicesMap);
    return base + (fk ? fk.option.curveBias * fk.envelope : 0);
  }

  function gradeAt(s, choicesMap) {
    const { d, weights } = getBiomeBlend(s);
    const parkG = Math.sin(d * 0.0055) * 0.008;
    const mtnG = Math.sin(d * 0.0034 - 0.5) * 0.032 + 0.018 * Math.sin(d * 0.0082);
    const coastG = Math.sin(d * 0.0042 + 1.1) * 0.006 - 0.004 * smoothstep(7000, 7800, d);
    const base = parkG * weights.park + mtnG * weights.mountain + coastG * weights.coast;
    const fk = activeForkChoice(s, choicesMap);
    return base + (fk ? fk.option.gradeAdd * fk.envelope : 0);
  }

  function sampleWindowCurve(sCenter, sStart, sEnd, step, choicesMap) {
    const count = Math.ceil((sEnd - sStart) / step) + 1;
    const samples = new Array(count);

    // Antiderivada exata da curvatura base (d(refYaw)/ds === baseCurv(s)), sem saltos de rumo
    function refYaw(s) {
      return (
        -Math.cos(s * 0.0041) * (0.0020 / 0.0041) -
        Math.cos(s * 0.0097 + 1.3) * (0.0013 / 0.0097) +
        Math.sin(s * 0.0022 + 0.7) * (0.0011 / 0.0022)
      );
    }

    const yawCenter = refYaw(sCenter);
    const centerPose = {
      s: sCenter,
      x: 0,
      y: 0,
      z: 0,
      yaw: yawCenter,
      curv: curvatureAt(sCenter, choicesMap),
      grade: gradeAt(sCenter, choicesMap)
    };

    const rawPrev = Math.floor((sCenter - sStart) / step);
    const iPrev = Math.max(0, Math.min(count - 2, rawPrev));
    const sPrev = sStart + iPrev * step;
    const sNext = sPrev + step;

    {
      const ds = sNext - sCenter;
      const midS = (sCenter + sNext) * 0.5;
      const curv = curvatureAt(midS, choicesMap);
      const grade = gradeAt(midS, choicesMap);
      const yaw = yawCenter + curv * ds;
      const yawMid = yawCenter + curv * (ds * 0.5);
      samples[iPrev + 1] = {
        s: sNext,
        x: Math.sin(yawMid) * ds,
        y: grade * ds,
        z: -Math.cos(yawMid) * ds,
        yaw,
        curv: curvatureAt(sNext, choicesMap),
        grade: gradeAt(sNext, choicesMap)
      };
    }

    for (let i = iPrev + 2; i < count; i++) {
      const prev = samples[i - 1];
      const s = sStart + i * step;
      const ds = s - prev.s;
      const midS = (prev.s + s) * 0.5;
      const curv = curvatureAt(midS, choicesMap);
      const grade = gradeAt(midS, choicesMap);
      const yaw = prev.yaw + curv * ds;
      const yawMid = prev.yaw + curv * (ds * 0.5);
      samples[i] = {
        s,
        x: prev.x + Math.sin(yawMid) * ds,
        y: prev.y + grade * ds,
        z: prev.z - Math.cos(yawMid) * ds,
        yaw,
        curv: curvatureAt(s, choicesMap),
        grade: gradeAt(s, choicesMap)
      };
    }

    {
      const ds = sCenter - sPrev;
      const midS = (sPrev + sCenter) * 0.5;
      const curv = curvatureAt(midS, choicesMap);
      const grade = gradeAt(midS, choicesMap);
      const yaw = yawCenter - curv * ds;
      const yawMid = yawCenter - curv * (ds * 0.5);
      samples[iPrev] = {
        s: sPrev,
        x: -Math.sin(yawMid) * ds,
        y: -grade * ds,
        z: Math.cos(yawMid) * ds,
        yaw,
        curv: curvatureAt(sPrev, choicesMap),
        grade: gradeAt(sPrev, choicesMap)
      };
    }

    for (let i = iPrev - 1; i >= 0; i--) {
      const next = samples[i + 1];
      const s = sStart + i * step;
      const ds = next.s - s;
      const midS = (next.s + s) * 0.5;
      const curv = curvatureAt(midS, choicesMap);
      const grade = gradeAt(midS, choicesMap);
      const yaw = next.yaw - curv * ds;
      const yawMid = next.yaw - curv * (ds * 0.5);
      samples[i] = {
        s,
        x: next.x - Math.sin(yawMid) * ds,
        y: next.y - grade * ds,
        z: next.z + Math.cos(yawMid) * ds,
        yaw,
        curv: curvatureAt(s, choicesMap),
        grade: gradeAt(s, choicesMap)
      };
    }

    samples.centerPose = centerPose;
    return samples;
  }

  function terrainOffsetY(s, sideDist) {
    const absD = Math.abs(sideDist);
    // Encaixe limpo sob a pista evitando z-fighting
    if (absD <= 5.20) return -0.025;

    const { weights } = getBiomeBlend(s);
    const br = getBridgeInfo(s);
    const bridgeDrop = br ? br.factor * br.bridge.dropDepth : 0;

    // Calçada elevada no parque (+0.12m) com transição suave
    let nearProfile = 0;
    if (weights.park > 0.05 && absD <= 8.2) {
      const sidewalkFactor = weights.park * (1 - (br ? br.factor : 0));
      const curbStep = smoothstep(5.20, 5.38, absD) * (1 - smoothstep(7.45, 8.0, absD));
      nearProfile = sidewalkFactor * 0.12 * curbStep;
    }

    const shoulder = smoothstep(
      WORLD_ART_CONFIG.shoulderFadeStart,
      WORLD_ART_CONFIG.shoulderFadeEnd,
      absD
    );
    const exag = 1.0 + (WORLD_ART_CONFIG.elevationExaggeration - 1.0) * shoulder;

    // Microvariação procedural de baixa amplitude para quebrar aspecto plástico
    const microNoise = (
      Math.sin(s * 0.13 + sideDist * 0.17) * 0.55 +
      Math.cos(s * 0.27 - sideDist * 0.21) * 0.30 +
      Math.sin(s * 0.43 + sideDist * 0.39) * 0.15
    ) * WORLD_ART_CONFIG.microNoiseAmp * shoulder;

    const parkH = (
      Math.sin(s * 0.011 + sideDist * 0.024) * 1.25 +
      Math.cos(s * 0.026 - sideDist * 0.018) * 0.78 +
      Math.sin(s * 0.065 + sideDist * 0.070) * 0.22
    ) * shoulder;

    const mtnBase = Math.pow(Math.max(0, absD - 7.5) * 0.036, 1.15) * 6.4;
    const mtnRidge = (
      Math.sin(s * 0.019 + sideDist * 0.048) * 4.4 +
      Math.cos(s * 0.039) * 2.5 +
      Math.sin(s * 0.078 - sideDist * 0.075) * 1.05
    ) * shoulder;
    const rawMtn = (mtnBase + mtnRidge) * exag;
    // Compressão suave de picos extremos na serra respeitando o teto
    const mtnCap = WORLD_ART_CONFIG.maxMountainHeight;
    const mtnSoft = rawMtn > 0
      ? mtnCap * Math.tanh(rawMtn / mtnCap)
      : Math.max(-mtnCap * 0.25, rawMtn);
    const mtnH = Math.min(mtnSoft, mtnCap);

    let coastH = 0;
    if (sideDist > 0) {
      coastH = -smoothstep(6.8, 24, absD) * 4.2 - Math.max(0, absD - 24) * 0.045;
    } else {
      const cliff = smoothstep(8.5, 36, absD) * 10.6;
      const terrace = Math.sin(absD * 0.28 + Math.sin(s * 0.03) * 1.4) * 0.90 * smoothstep(10, 24, absD);
      const wave = (Math.sin(s * 0.018) * 1.9 + Math.cos(sideDist * 0.065) * 0.95) * shoulder;
      const rawCoast = (cliff + terrace + wave) * (1.0 + (WORLD_ART_CONFIG.elevationExaggeration - 1.0) * 0.55 * shoulder);
      coastH = Math.min(rawCoast, mtnCap * 0.85);
    }

    const parkRim = smoothstep(54, 195, absD) * (
      7.5 +
      Math.sin(s * 0.0075 + sideDist * 0.014) * 3.4 +
      Math.cos(s * 0.016 - sideDist * 0.019) * 1.9
    );
    const sculptedPark = parkH * (1.0 + (WORLD_ART_CONFIG.elevationExaggeration - 1.0) * 0.40 * shoulder) + parkRim;
    const relief = sculptedPark * weights.park + mtnH * weights.mountain + coastH * weights.coast;
    const naturalY = -0.025 * (1 - shoulder) + nearProfile + relief + microNoise * (weights.coast > 0.5 && sideDist > 0 ? 0.35 : 1.0);

    if (bridgeDrop > 0.01) {
      if (br.bridge.type === 'viaduct') {
        // Vale mais profundo e encostas laterais suaves em forma de calha (taludes contínuos)
        const lateralClear = smoothstep(5.20, 8.8, absD);
        const bowl = 1.14 - 0.18 * smoothstep(6.0, 40.0, absD) - 0.58 * smoothstep(40.0, 126.0, absD);
        const floorVar = Math.sin(s * 0.045 + sideDist * 0.08) * 0.55 * lateralClear * smoothstep(14.0, 44.0, absD);
        const valley = -bridgeDrop * bowl * lateralClear + floorVar;
        return Math.min(naturalY, valley) - bridgeDrop * 0.18 * lateralClear;
      }
      // Ponte costeira (km 8): canal/rio mais definido, com taludes de areia suaves
      // (a coluna 7.8m fica acima do nível d'água; a lâmina d'água encontra a margem em ~9m)
      const creekProfile = smoothstep(5.15, 14.5, absD) * (1.0 - smoothstep(16.0, 44.0, absD));
      const bedVar = Math.sin(s * 0.06 + sideDist * 0.12) * 0.30 * creekProfile;
      const channel = -bridgeDrop * creekProfile * 1.08 + bedVar;
      return Math.min(naturalY, channel) - bridgeDrop * 0.16 * creekProfile;
    }
    return naturalY;
  }

  // Paleta natural e dessaturada por bioma (sRGB -> Linear para vertexColors r128)
  function writeTerrainColor(s, sideDist, out) {
    const { weights } = getBiomeBlend(s);
    const absD = Math.abs(sideDist);
    const br = getBridgeInfo(s);

    // Variação sutil de patch para quebrar uniformidade sem efeito "arco-íris"
    const nPatch = Math.sin(s * 0.036 + sideDist * 0.082) * 0.026 + Math.cos(s * 0.079 - sideDist * 0.048) * 0.018;
    const nWarm = Math.sin(s * 0.017 - sideDist * 0.031) * 0.5 + 0.5;

    // Parque: gramado natural rico (manchas douradas ao sol e verde-musgo profundo à sombra; colinas periféricas arborizadas)
    const hillWood = smoothstep(54, 168, absD) * 0.42;
    const pr = lerp(0.22 + nWarm * 0.12 + nPatch * 0.85, 0.14, hillWood);
    const pg = lerp(0.41 + nWarm * 0.09 + nPatch * 0.95, 0.27, hillWood);
    const pb = lerp(0.11 + nWarm * 0.04 + nPatch * 0.32, 0.10, hillWood);

    // Serra: musgo alpino rico, terra marrom orgânica com agulhas secas e granito médio nas encostas
    const mtnVar = Math.sin(s * 0.024 - sideDist * 0.056) * 0.5 + Math.cos(s * 0.054 + sideDist * 0.039) * 0.5;
    const mtnSun = Math.sin(s * 0.019 + sideDist * 0.044) * 0.5 + 0.5;
    const mossMix = Math.max(0, Math.min(1, 0.54 + mtnVar * 0.46));
    const mossR = lerp(0.14, 0.21, mtnSun);
    const mossG = lerp(0.28, 0.36, mtnSun);
    const mossB = lerp(0.09, 0.12, mtnSun);
    const floorR = lerp(0.26, mossR, mossMix); // terra marrom/agulhas secas <-> musgo alpino
    const floorG = lerp(0.18, mossG, mossMix);
    const floorB = lerp(0.10, mossB, mossMix);
    const rockMix = Math.max(0, Math.min(1, smoothstep(20, 58, absD) * (0.45 + 0.26 * mtnVar)));
    const mr = lerp(floorR, 0.36, rockMix) + nPatch * 0.38;
    const mg = lerp(floorG, 0.34, rockMix) + nPatch * 0.40;
    const mb = lerp(floorB, 0.30, rockMix) + nPatch * 0.28;

    // Litoral: areia dourada viva na praia e falésia de arenito ocre/terracota quente estratificado com restinga no topo
    let cr, cg, cb;
    if (sideDist > 0) {
      // Lado da praia: areia seca dourada e quente (linear) -> areia úmida compactada perto da linha d'água
      const wet = smoothstep(14, 30, absD);
      const dryR = 0.58 + nWarm * 0.07 + nPatch * 0.14;
      const dryG = 0.43 + nWarm * 0.06 + nPatch * 0.11;
      const dryB = 0.20 + nWarm * 0.04 + nPatch * 0.07;
      const wetR = 0.23 + nPatch * 0.08;
      const wetG = 0.17 + nPatch * 0.06;
      const wetB = 0.085 + nPatch * 0.04;
      cr = lerp(dryR, wetR, wet);
      cg = lerp(dryG, wetG, wet);
      cb = lerp(dryB, wetB, wet);
    } else {
      // Lado da falésia: areia dourada no sopé -> arenito ocre/terracota estratificado -> restinga verde-oliva no topo
      const cliffVar = Math.sin(s * 0.024 + sideDist * 0.055) * 0.14 + Math.cos(s * 0.058 - sideDist * 0.038) * 0.09;
      const footSand = 1.0 - smoothstep(5.0, 11.5, absD);
      const topScrub = Math.max(0, Math.min(1, smoothstep(24, 50, absD) + cliffVar));
      const strataBand = Math.sin(absD * 0.48 + Math.sin(s * 0.035) * 0.8) * 0.07 + Math.cos(absD * 1.05) * 0.03;

      const rockR = 0.43 + strataBand * 1.25 + nPatch * 0.16;
      const rockG = 0.25 + strataBand * 0.78 + nPatch * 0.11;
      const rockB = 0.12 + strataBand * 0.42 + nPatch * 0.07;

      const scrubR = 0.10 + nPatch * 0.07;
      const scrubG = 0.16 + nPatch * 0.10;
      const scrubB = 0.045 + nPatch * 0.04;

      const sandR = 0.57 + nWarm * 0.06;
      const sandG = 0.42 + nWarm * 0.05;
      const sandB = 0.19 + nWarm * 0.03;

      const faceColR = lerp(rockR, scrubR, topScrub);
      const faceColG = lerp(rockG, scrubG, topScrub);
      const faceColB = lerp(rockB, scrubB, topScrub);

      cr = lerp(faceColR, sandR, footSand);
      cg = lerp(faceColG, sandG, footSand);
      cb = lerp(faceColB, sandB, footSand);
    }

    let r = pr * weights.park + mr * weights.mountain + cr * weights.coast;
    let g = pg * weights.park + mg * weights.mountain + cg * weights.coast;
    let b = pb * weights.park + mb * weights.mountain + cb * weights.coast;

    // Calçada de pedra no Parque vs acostamento de cascalho/terra com AO de contato (curbAO)
    if (absD < 8.2 && !(br && br.factor > 0.35)) {
      const curbAO = absD < 5.55 ? lerp(0.76, 1.0, smoothstep(5.16, 5.55, absD)) : 1.0;
      if (weights.park > 0.30 && absD >= 5.2 && absD <= 7.55) {
        const swMix = smoothstep(5.16, 5.34, absD) * (1 - smoothstep(7.28, 7.55, absD)) * weights.park;
        const slabVar = (Math.floor(s / 2.2) % 2 === 0) ? 0.011 : -0.011;
        r = lerp(r, (0.44 + slabVar) * curbAO, swMix);
        g = lerp(g, (0.42 + slabVar) * curbAO, swMix);
        b = lerp(b, (0.39 + slabVar) * curbAO, swMix);
      } else if (absD < 7.2) {
        const sh = (1 - smoothstep(5.18, 7.2, absD)) * 0.78;
        const shR = lerp(0.25, 0.28, weights.mountain);
        const shG = lerp(0.22, 0.24, weights.mountain);
        const shB = lerp(0.18, 0.19, weights.mountain);
        r = lerp(r, shR * curbAO, sh);
        g = lerp(g, shG * curbAO, sh);
        b = lerp(b, shB * curbAO, sh);
      }
    }

    // Leito do rio/vale sob pontes: musgo escuro no viaduto; areia úmida escura no canal costeiro
    if (br && br.factor > 0.1) {
      if (br.bridge.type === 'coast') {
        const bf = br.factor * 0.80;
        const bank = smoothstep(6.0, 34.0, absD);
        const wr = lerp(0.15, 0.23, bank) + nPatch * 0.25;
        const wg = lerp(0.115, 0.18, bank) + nPatch * 0.20;
        const wb = lerp(0.065, 0.105, bank) + nPatch * 0.12;
        r = lerp(r, wr, bf);
        g = lerp(g, wg, bf);
        b = lerp(b, wb, bf);
      } else {
        const bf = br.factor * 0.72;
        r = lerp(r, 0.12, bf);
        g = lerp(g, 0.19, bf);
        b = lerp(b, 0.09, bf);
      }
    }

    out.setRGB(Math.max(0.01, Math.min(1, r)), Math.max(0.01, Math.min(1, g)), Math.max(0.01, Math.min(1, b)));
    out.convertSRGBToLinear();
    return out;
  }

  // Ciclo solar contínuo sincronizado com WORLD_ART_CONFIG
  function getAtmosphere(distanceMeters, todMode, out) {
    const { weights } = getBiomeBlend(distanceMeters);
    const skyCfg = WORLD_ART_CONFIG.sky;
    const sunCfg = WORLD_ART_CONFIG.sun;
    const hemiCfg = WORLD_ART_CONFIG.hemi;

    const zenR = (skyCfg.park.zenith[0] * weights.park + skyCfg.mountain.zenith[0] * weights.mountain + skyCfg.coast.zenith[0] * weights.coast) / 255;
    const zenG = (skyCfg.park.zenith[1] * weights.park + skyCfg.mountain.zenith[1] * weights.mountain + skyCfg.coast.zenith[1] * weights.coast) / 255;
    const zenB = (skyCfg.park.zenith[2] * weights.park + skyCfg.mountain.zenith[2] * weights.mountain + skyCfg.coast.zenith[2] * weights.coast) / 255;

    const horR = (skyCfg.park.horizon[0] * weights.park + skyCfg.mountain.horizon[0] * weights.mountain + skyCfg.coast.horizon[0] * weights.coast) / 255;
    const horG = (skyCfg.park.horizon[1] * weights.park + skyCfg.mountain.horizon[1] * weights.mountain + skyCfg.coast.horizon[1] * weights.coast) / 255;
    const horB = (skyCfg.park.horizon[2] * weights.park + skyCfg.mountain.horizon[2] * weights.mountain + skyCfg.coast.horizon[2] * weights.coast) / 255;

    const fogDensityBase =
      WORLD_ART_CONFIG.fogDensityDay * weights.park +
      WORLD_ART_CONFIG.fogDensityMountain * weights.mountain +
      WORLD_ART_CONFIG.fogDensityCoast * weights.coast;

    let phase = 0.25;
    if (todMode === 'auto') {
      phase = ((distanceMeters % LOOP_LEN) + LOOP_LEN) % LOOP_LEN / LOOP_LEN;
    } else if (todMode === 'day') {
      phase = 0.25;
    } else if (todMode === 'sunset') {
      phase = 0.72;
    } else if (todMode === 'night') {
      phase = 0.89;
    }

    let sunsetFactor = 0;
    let nightFactor = 0;
    if (phase > 0.63 && phase <= 0.82) {
      sunsetFactor = Math.sin(((phase - 0.63) / 0.19) * Math.PI);
    }
    if (phase > 0.79 && phase < 0.99) {
      nightFactor = smoothstep(0.79, 0.86, phase) * (1 - smoothstep(0.95, 0.99, phase));
    }

    let zR = zenR, zG = zenG, zB = zenB;
    let hR = horR, hG = horG, hB = horB;

    if (sunsetFactor > 0) {
      zR = lerp(zR, skyCfg.sunset.zenith[0] / 255, sunsetFactor * 0.60);
      zG = lerp(zG, skyCfg.sunset.zenith[1] / 255, sunsetFactor * 0.60);
      zB = lerp(zB, skyCfg.sunset.zenith[2] / 255, sunsetFactor * 0.60);

      hR = lerp(hR, skyCfg.sunset.horizon[0] / 255, sunsetFactor * 0.85);
      hG = lerp(hG, skyCfg.sunset.horizon[1] / 255, sunsetFactor * 0.85);
      hB = lerp(hB, skyCfg.sunset.horizon[2] / 255, sunsetFactor * 0.85);
    }
    if (nightFactor > 0) {
      zR = lerp(zR, skyCfg.night.zenith[0] / 255, nightFactor);
      zG = lerp(zG, skyCfg.night.zenith[1] / 255, nightFactor);
      zB = lerp(zB, skyCfg.night.zenith[2] / 255, nightFactor);

      hR = lerp(hR, skyCfg.night.horizon[0] / 255, nightFactor);
      hG = lerp(hG, skyCfg.night.horizon[1] / 255, nightFactor);
      hB = lerp(hB, skyCfg.night.horizon[2] / 255, nightFactor);
    }

    out.sky.setRGB(zR, zG, zB).convertSRGBToLinear();
    out.fog.setRGB(hR, hG, hB).convertSRGBToLinear();
    out.fogDensity = fogDensityBase * lerp(1.0, WORLD_ART_CONFIG.fogDensityNightMult, nightFactor);

    // Posição solar interpolada suavemente entre Dia / Tarde / Noite
    let sx = sunCfg.day.pos[0];
    let sy = sunCfg.day.pos[1];
    let sz = sunCfg.day.pos[2];
    let sr = sunCfg.day.color[0];
    let sg = sunCfg.day.color[1];
    let sb = sunCfg.day.color[2];
    let sunInt = sunCfg.day.intensity;

    if (sunsetFactor > 0) {
      sx = lerp(sx, sunCfg.sunset.pos[0], sunsetFactor);
      sy = lerp(sy, sunCfg.sunset.pos[1], sunsetFactor);
      sz = lerp(sz, sunCfg.sunset.pos[2], sunsetFactor);
      sr = lerp(sr, sunCfg.sunset.color[0], sunsetFactor);
      sg = lerp(sg, sunCfg.sunset.color[1], sunsetFactor);
      sb = lerp(sb, sunCfg.sunset.color[2], sunsetFactor);
      sunInt = lerp(sunInt, sunCfg.sunset.intensity, sunsetFactor);
    }
    if (nightFactor > 0) {
      sx = lerp(sx, sunCfg.night.pos[0], nightFactor);
      sy = lerp(sy, sunCfg.night.pos[1], nightFactor);
      sz = lerp(sz, sunCfg.night.pos[2], nightFactor);
      sr = lerp(sr, sunCfg.night.color[0], nightFactor);
      sg = lerp(sg, sunCfg.night.color[1], nightFactor);
      sb = lerp(sb, sunCfg.night.color[2], nightFactor);
      sunInt = lerp(sunInt, sunCfg.night.intensity, nightFactor);
    }

    out.sunPos.set(sx, sy, sz);
    out.sunColor.setRGB(sr, sg, sb).convertSRGBToLinear();
    out.sunInt = sunInt;

    // HemisphereLight: céu claro + rebote quente do solo (reforçado na Serra e Litoral para iluminar encostas na sombra e copas de palmeiras)
    const dayFactor = 1 - Math.max(sunsetFactor, nightFactor);
    const mtnDay = weights.mountain * dayFactor;
    const coastDay = weights.coast * dayFactor;
    let hSkyR = hemiCfg.day.sky[0], hSkyG = hemiCfg.day.sky[1], hSkyB = hemiCfg.day.sky[2];
    let hGndR = hemiCfg.day.ground[0], hGndG = hemiCfg.day.ground[1], hGndB = hemiCfg.day.ground[2];
    let hemiInt = lerp(hemiCfg.day.intensity, 0.84, Math.max(mtnDay, coastDay * 0.95));

    // Rebote quente florestal na serra
    hGndR = lerp(hGndR, 0.44, mtnDay * 0.65);
    hGndG = lerp(hGndG, 0.38, mtnDay * 0.65);
    hGndB = lerp(hGndB, 0.22, mtnDay * 0.65);

    // Rebote dourado de areia quente no litoral (ilumina copas de palmeiras e falésias por baixo, evitando silhuetas pretas)
    hGndR = lerp(hGndR, 0.54, coastDay * 0.85);
    hGndG = lerp(hGndG, 0.44, coastDay * 0.85);
    hGndB = lerp(hGndB, 0.25, coastDay * 0.85);

    if (sunsetFactor > 0) {
      hSkyR = lerp(hSkyR, hemiCfg.sunset.sky[0], sunsetFactor);
      hSkyG = lerp(hSkyG, hemiCfg.sunset.sky[1], sunsetFactor);
      hSkyB = lerp(hSkyB, hemiCfg.sunset.sky[2], sunsetFactor);
      hGndR = lerp(hGndR, hemiCfg.sunset.ground[0], sunsetFactor);
      hGndG = lerp(hGndG, hemiCfg.sunset.ground[1], sunsetFactor);
      hGndB = lerp(hGndB, hemiCfg.sunset.ground[2], sunsetFactor);
      hemiInt = lerp(hemiInt, hemiCfg.sunset.intensity, sunsetFactor);
    }
    if (nightFactor > 0) {
      hSkyR = lerp(hSkyR, hemiCfg.night.sky[0], nightFactor);
      hSkyG = lerp(hSkyG, hemiCfg.night.sky[1], nightFactor);
      hSkyB = lerp(hSkyB, hemiCfg.night.sky[2], nightFactor);
      hGndR = lerp(hGndR, hemiCfg.night.ground[0], nightFactor);
      hGndG = lerp(hGndG, hemiCfg.night.ground[1], nightFactor);
      hGndB = lerp(hGndB, hemiCfg.night.ground[2], nightFactor);
      hemiInt = lerp(hemiInt, hemiCfg.night.intensity, nightFactor);
    }

    out.hemiSky.setRGB(hSkyR, hSkyG, hSkyB).convertSRGBToLinear();
    out.hemiGround.setRGB(hGndR, hGndG, hGndB).convertSRGBToLinear();
    out.hemiInt = hemiInt;

    out.lampGlow = Math.max(nightFactor, sunsetFactor * 0.72);
    out.exposure = lerp(
      lerp(WORLD_ART_CONFIG.exposureDay, WORLD_ART_CONFIG.exposureSunset, sunsetFactor),
      WORLD_ART_CONFIG.exposureNight,
      nightFactor
    );
    out.nightFactor = nightFactor;
    out.sunsetFactor = sunsetFactor;
    out.cloudCover = 0.38 + weights.mountain * 0.08 + weights.coast * 0.08;
    out.envPreset = nightFactor > 0.45 ? 'night' : (sunsetFactor > 0.38 ? 'sunset' : 'day');
    out.phase = phase;
    return out;
  }

  // Pré-renderização (baking) das tabelas de terreno, curvatura e biomas para 10 km em passo 5m
  const BAKED_STEP = 5;
  const BAKED_STATIONS = LOOP_LEN / BAKED_STEP; // 2000 estações
  let _baked = null;

  function bakeWorldLUT(sideOffsets) {
    const cols = sideOffsets.length;
    if (_baked && _baked.cols === cols && _baked.sideOffsets.every((v, i) => Math.abs(v - sideOffsets[i]) < 1e-4)) {
      return _baked;
    }
    const terY = new Float32Array(BAKED_STATIONS * cols);
    const terRgb = new Float32Array(BAKED_STATIONS * cols * 3);
    const tmpCol = (typeof THREE !== 'undefined' && THREE.Color)
      ? new THREE.Color()
      : { r: 0, g: 0, b: 0, setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; }, convertSRGBToLinear() { return this; } };

    for (let si = 0; si < BAKED_STATIONS; si++) {
      const s = si * BAKED_STEP;
      const rowBase = si * cols;
      for (let j = 0; j < cols; j++) {
        const sd = sideOffsets[j];
        terY[rowBase + j] = terrainOffsetY(s, sd);
        writeTerrainColor(s, sd, tmpCol);
        const cBase = (rowBase + j) * 3;
        terRgb[cBase] = tmpCol.r;
        terRgb[cBase + 1] = tmpCol.g;
        terRgb[cBase + 2] = tmpCol.b;
      }
    }
    _baked = {
      step: BAKED_STEP,
      stations: BAKED_STATIONS,
      cols,
      sideOffsets: sideOffsets.slice(),
      terY,
      terRgb
    };
    return _baked;
  }

  function setBakedLUT(lut) {
    if (!lut || !lut.terY || !lut.terRgb || !Array.isArray(lut.sideOffsets)) return false;
    if (lut.stations !== BAKED_STATIONS || lut.step !== BAKED_STEP) return false;
    if (lut.terY.length !== lut.stations * lut.cols) return false;
    if (lut.terRgb.length !== lut.stations * lut.cols * 3) return false;
    _baked = {
      step: lut.step,
      stations: lut.stations,
      cols: lut.cols,
      sideOffsets: lut.sideOffsets.slice(),
      terY: lut.terY,
      terRgb: lut.terRgb
    };
    return true;
  }

  function getBakedStationIndex(s) {
    const d = ((s % LOOP_LEN) + LOOP_LEN) % LOOP_LEN;
    return Math.round(d / BAKED_STEP) % BAKED_STATIONS;
  }

  window.PPWorldBiomes = {
    WORLD_ART_CONFIG,
    LOOP_LEN,
    TRANSITION_LEN,
    BIOMES,
    BRIDGES,
    LANDMARKS,
    FORKS,
    hash,
    smoothstep,
    getBiomeBlend,
    getBiomeStartOffset,
    getBridgeInfo,
    activeForkChoice,
    curvatureAt,
    gradeAt,
    sampleWindowCurve,
    terrainOffsetY,
    writeTerrainColor,
    getAtmosphere,
    bakeWorldLUT,
    setBakedLUT,
    getBakedStationIndex
  };
})();
