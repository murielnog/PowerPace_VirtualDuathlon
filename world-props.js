/* =====================================================================
   PowerPace — Kits Modulares Procedurais / Low-Poly de Silhueta Forte
   Factories puras otimizadas para InstancedMesh e materiais compartilhados
   (Three.js r128). Escala real ancorada no atleta (~1.75 m):
   - Postes: 6.4 – 7.2 m
   - Árvores: 8.5 – 16 m
   - Bancos: assento a 0.45 m
   - Guarda-corpos / muretas / mourões: 1.05 m
   Todos os props estáticos incluem ancoragem negativa em Y (-0.08 a -0.25 m).
   ===================================================================== */
(() => {
  'use strict';

  const PROPS_CONFIG = {
    lampHeight: 7.1,
    coastLampHeight: 6.2,
    benchSeatHeight: 0.45,
    guardrailHeight: 1.05,
    delineatorHeight: 1.05,

    // Ancoragem negativa no solo para evitar props flutuando em encostas
    anchorStatic: -0.14,
    anchorTree: -0.20,
    anchorRock: -0.24,
    anchorBench: -0.10,
    anchorPost: -0.14,

    // Faixas de LOD por distância lateral da pista (m)
    lodNearMax: 22.0,
    lodMidMax: 80.0,
    lodFarMax: 195.0
  };

  /* ---------- Utilitários Geométricos e de Materiais (r128) ---------- */
  function hash3(x, y, z, seed) {
    const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.31) * 43758.5453123;
    return n - Math.floor(n);
  }

  function srgbMat(opts) {
    const m = new THREE.MeshStandardMaterial(opts);
    if (opts.color !== undefined && opts.color !== 0xffffff) m.color.convertSRGBToLinear();
    if (opts.emissive !== undefined && opts.emissive !== 0x000000) m.emissive.convertSRGBToLinear();
    return m;
  }

  function paintVerts(geo, fn) {
    const pos = geo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const c = fn(pos.getX(i), pos.getY(i), pos.getZ(i));
      cols[i * 3] = c[0];
      cols[i * 3 + 1] = c[1];
      cols[i * 3 + 2] = c[2];
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return geo;
  }

  function mergeGeos(geos) {
    let anyColor = false;
    const nonIdx = geos.map(src => {
      const g = src.index ? src.toNonIndexed() : src.clone();
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) {
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      }
      if (g.attributes.color) anyColor = true;
      return g;
    });
    let total = 0;
    for (let i = 0; i < nonIdx.length; i++) total += nonIdx[i].attributes.position.count;
    const pos = new Float32Array(total * 3);
    const nrm = new Float32Array(total * 3);
    const uv = new Float32Array(total * 2);
    const col = anyColor ? new Float32Array(total * 3) : null;
    if (col) col.fill(1);
    let off = 0;
    for (let i = 0; i < nonIdx.length; i++) {
      const g = nonIdx[i];
      pos.set(g.attributes.position.array, off * 3);
      nrm.set(g.attributes.normal.array, off * 3);
      uv.set(g.attributes.uv.array, off * 2);
      if (col && g.attributes.color) col.set(g.attributes.color.array, off * 3);
      off += g.attributes.position.count;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return out;
  }

  function displaceOrganic(geo, seed, amp, flatBaseY) {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let vx = pos.getX(i);
      let vy = pos.getY(i);
      let vz = pos.getZ(i);
      const n1 = Math.sin(vx * 2.1 + seed * 1.7) * Math.cos(vy * 2.3 - vz * 1.9 + seed);
      const n2 = Math.sin(vz * 3.7 + vx * 1.8 - seed * 0.9) * 0.45;
      const n = 1.0 + amp * (n1 + n2);
      vx *= n;
      vz *= n;
      vy *= 1.0 + amp * 0.65 * n1;
      if (flatBaseY !== null && vy < flatBaseY) {
        vy = flatBaseY + (vy - flatBaseY) * 0.22;
      }
      pos.setXYZ(i, vx, vy, vz);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /* ---------- Texturas Procedurais (Janelas Skyline & Placas) ---------- */
  function createWindowTexture(style) {
    const W = 512, H = 1024;
    const cMap = document.createElement('canvas'); cMap.width = W; cMap.height = H;
    const cEm = document.createElement('canvas');  cEm.width = W; cEm.height = H;
    const cRgh = document.createElement('canvas'); cRgh.width = W; cRgh.height = H;
    const ctxM = cMap.getContext('2d');
    const ctxE = cEm.getContext('2d');
    const ctxR = cRgh.getContext('2d');

    const isModern = style === 'modern';
    ctxM.fillStyle = isModern ? '#6f8194' : '#c6b59f';
    ctxM.fillRect(0, 0, W, H);
    ctxE.fillStyle = '#000000';
    ctxE.fillRect(0, 0, W, H);
    ctxR.fillStyle = isModern ? '#646464' : '#e6e6e6';
    ctxR.fillRect(0, 0, W, H);

    // Textura sutil de pedra calcária / blocos nos edifícios clássicos
    if (!isModern) {
      for (let y = 0; y < H; y += 20) {
        ctxM.fillStyle = y % 40 === 0 ? 'rgba(98,82,64,0.12)' : 'rgba(248,238,220,0.08)';
        ctxM.fillRect(0, y, W, 3);
      }
      for (let x = 0; x < W; x += 48) {
        ctxM.fillStyle = 'rgba(78,66,52,0.08)';
        ctxM.fillRect(x, 0, 2, H);
      }
    } else {
      // Pilastras metálicas verticais discretas no moderno
      for (let c = 0; c <= 8; c++) {
        ctxM.fillStyle = '#404c59';
        ctxM.fillRect(c * (W / 8) - 2, 0, 4, H);
      }
    }

    // Bandas horizontais de laje/cornija pronunciadas
    const rows = isModern ? 18 : 12;
    const cols = isModern ? 8 : 6;
    const cellW = W / cols;
    const cellH = (H * 0.90) / rows;
    const topOff = 24;

    // Cornija superior clássica
    if (!isModern) {
      ctxM.fillStyle = '#8b7b66';
      ctxM.fillRect(0, 0, W, 22);
      ctxM.fillStyle = '#4b4034';
      ctxM.fillRect(0, 18, W, 6);
    }

    for (let r = 0; r < rows; r++) {
      const y = topOff + r * cellH;
      // Friso da laje + sombra projetada sob a cornija
      ctxM.fillStyle = isModern ? '#293440' : '#7c6d59';
      ctxM.fillRect(0, y + cellH - (isModern ? 6 : 11), W, isModern ? 6 : 11);
      ctxM.fillStyle = isModern ? 'rgba(12,18,24,0.45)' : 'rgba(42,34,26,0.38)';
      ctxM.fillRect(0, y + cellH - (isModern ? 2 : 4), W, isModern ? 2 : 4);
      if (!isModern && (r === 2 || r === 6 || r === 9)) {
        // Molduras decorativas de transição de andar
        ctxM.fillStyle = '#dfd0ba';
        ctxM.fillRect(0, y + cellH - 14, W, 5);
      }

      for (let col = 0; col < cols; col++) {
        const x = col * cellW;
        const padX = isModern ? 6 : 14;
        const padY = isModern ? 8 : 16;
        const w = cellW - padX * 2;
        const h = cellH - padY * 2;
        const seed = hash3(col, r, isModern ? 1 : 2, 7.3);
        const lit = seed > (isModern ? 0.54 : 0.62);

        // Recuo / sombra escura da esquadria
        ctxM.fillStyle = isModern ? '#1b242d' : '#4a3f34';
        ctxM.fillRect(x + padX - 4, y + padY - 4, w + 8, h + 8);

        if (isModern) {
          const g = ctxM.createLinearGradient(x, y + padY, x, y + padY + h);
          g.addColorStop(0, seed > 0.35 ? '#8bb6d6' : '#678aa6');
          g.addColorStop(0.55, '#3b5870');
          g.addColorStop(1, '#1e2e3d');
          ctxM.fillStyle = g;
        } else {
          const g = ctxM.createLinearGradient(x, y + padY, x, y + padY + h);
          g.addColorStop(0, seed > 0.45 ? '#6d8aa2' : '#4c6275');
          g.addColorStop(0.5, '#2b3945');
          g.addColorStop(1, '#1b232b');
          ctxM.fillStyle = g;
        }
        ctxM.fillRect(x + padX, y + padY, w, h);

        // Montantes internos da janela (divisão realista)
        ctxM.fillStyle = isModern ? 'rgba(22,30,38,0.62)' : 'rgba(218,206,188,0.58)';
        ctxM.fillRect(x + padX + w * 0.48, y + padY, isModern ? 2.5 : 3.5, h);
        ctxM.fillRect(x + padX, y + padY + h * 0.48, w, isModern ? 2 : 3);

        // Verga superior e peitoril de pedra
        if (!isModern) {
          ctxM.fillStyle = '#dfd1bc';
          ctxM.fillRect(x + padX - 6, y + padY - 8, w + 12, 6);
          ctxM.fillRect(x + padX - 5, y + padY + h + 2, w + 10, 6);
        }

        // Rugosidade menor nos vidros para reflexo real do céu/IBL
        ctxR.fillStyle = isModern ? '#121212' : '#242424';
        ctxR.fillRect(x + padX, y + padY, w, h);

        if (lit) {
          const warm = seed > 0.80 ? '#fff0c4' : (seed > 0.66 ? '#ffd089' : '#c9e4ff');
          ctxE.fillStyle = warm;
          ctxE.fillRect(x + padX + 2, y + padY + 2, w - 4, h - 4);
        }
      }
    }

    // Embasamento térreo com vitrines em arco discreto / pilastras
    ctxM.fillStyle = isModern ? '#232a32' : '#564a3e';
    ctxM.fillRect(0, H - 72, W, 72);
    for (let i = 0; i < 4; i++) {
      ctxM.fillStyle = '#1d2b38';
      ctxM.fillRect(i * 128 + 20, H - 56, 88, 56);
      ctxM.fillStyle = 'rgba(130,175,212,0.22)';
      ctxM.fillRect(i * 128 + 24, H - 52, 80, 22);
      if (hash3(i, 99, 1, 3.1) > 0.42) {
        ctxE.fillStyle = '#ffd99e';
        ctxE.fillRect(i * 128 + 24, H - 52, 80, 44);
      }
    }

    const map = new THREE.CanvasTexture(cMap);
    const emissiveMap = new THREE.CanvasTexture(cEm);
    const roughnessMap = new THREE.CanvasTexture(cRgh);
    map.encoding = THREE.sRGBEncoding;
    emissiveMap.encoding = THREE.sRGBEncoding;
    map.anisotropy = 4;
    emissiveMap.anisotropy = 4;
    return { map, emissiveMap, roughnessMap };
  }

  function createBannerTexture(title, sub, accentHex, darkBg) {
    const W = 1024, H = 256;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const accent = '#' + (accentHex >>> 0).toString(16).padStart(6, '0');

    ctx.fillStyle = darkBg || '#0f141b';
    ctx.fillRect(0, 0, W, H);

    // Gradiente diagonal discreto
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, 'rgba(255,255,255,0.06)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Faixas laterais de destaque
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 26, H);
    ctx.fillRect(W - 26, 0, 26, H);
    ctx.fillRect(26, 0, W - 52, 8);
    ctx.fillRect(26, H - 8, W - 52, 8);

    // Chevron esportivo discreto
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(80 + i * 160, 0);
      ctx.lineTo(130 + i * 160, 0);
      ctx.lineTo(75 + i * 160, H);
      ctx.lineTo(25 + i * 160, H);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 84px Barlow Condensed, Inter, system-ui, sans-serif';
    ctx.fillText(title, W * 0.5, sub ? H * 0.41 : H * 0.52);

    if (sub) {
      ctx.fillStyle = accent;
      ctx.font = '700 38px Barlow Condensed, Inter, system-ui, sans-serif';
      ctx.fillText(sub, W * 0.5, H * 0.74);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 4;
    return tex;
  }

  /* ---------- Kits: Parque / Cidade (0m – 3000m) ---------- */
  function createUrbanTreeKit() {
    // Tronco alto orgânico (9 lados) com sapata alargada natural e 4 galhos primários abrindo para a copa
    const trunkParts = [];
    const flare = new THREE.CylinderGeometry(0.32, 0.56, 1.35, 9);
    flare.translate(0, 0.42, 0); // desce até -0.25m sem raízes espetadas
    trunkParts.push(flare);

    const lower = new THREE.CylinderGeometry(0.24, 0.33, 2.7, 8);
    lower.rotateZ(0.035);
    lower.translate(0.04, 2.25, 0.02);
    trunkParts.push(lower);

    const mid = new THREE.CylinderGeometry(0.16, 0.25, 2.8, 8);
    mid.rotateZ(-0.06);
    mid.rotateY(0.5);
    mid.translate(0.06, 4.75, -0.02);
    trunkParts.push(mid);

    const upper = new THREE.CylinderGeometry(0.09, 0.16, 2.4, 7);
    upper.rotateZ(0.07);
    upper.translate(-0.04, 6.85, 0.04);
    trunkParts.push(upper);

    // 4 galhos primários mais curtos e afunilados que mergulham organicamente na copa
    [
      [ 0.56,  0.15, -0.68, 5.55,  0.16, 2.7],
      [-0.52,  1.65,  0.54, 5.82,  0.46, 2.5],
      [ 0.48, -2.05,  0.42, 6.12, -0.60, 2.4],
      [-0.44, -0.65, -0.46, 6.45, -0.38, 2.2]
    ].forEach(([rz, ry, tx, ty, tz, len]) => {
      const b = new THREE.CylinderGeometry(0.04, 0.115, len, 6);
      b.rotateZ(rz); b.rotateY(ry); b.translate(tx, ty, tz);
      trunkParts.push(b);
    });

    const trunkGeo = paintVerts(mergeGeos(trunkParts), (_, y) => {
      const ao = Math.min(1.0, 0.54 + Math.max(0, y) * 0.08);
      return [ao, ao, ao];
    });

    // Copa ampla e exuberante: 8 agrupamentos x 3 planos cruzados = 24 cards/árvore
    const clusters = [
      { x:  0.00, y: 7.35, z:  0.00, s: 5.5, ry: 0.2 },
      { x: -1.95, y: 6.75, z:  1.10, s: 4.5, ry: 1.1 },
      { x:  1.92, y: 6.82, z: -0.92, s: 4.4, ry: 2.3 },
      { x:  0.96, y: 6.20, z:  1.78, s: 4.2, ry: 0.7 },
      { x: -1.12, y: 6.40, z: -1.68, s: 4.3, ry: 1.9 },
      { x:  1.38, y: 8.40, z:  0.62, s: 4.0, ry: 2.9 },
      { x: -1.20, y: 8.55, z: -0.42, s: 3.9, ry: 0.45 },
      { x:  0.08, y: 9.45, z:  0.10, s: 4.1, ry: 1.65 }
    ];
    const canopyParts = [];
    clusters.forEach((cl, ci) => {
      for (let k = 0; k < 3; k++) {
        const card = new THREE.PlaneGeometry(cl.s, cl.s);
        card.rotateX((k === 2 ? 0.62 : -0.16 + (k - 0.5) * 0.26));
        card.rotateY(cl.ry + (k * Math.PI) / 3);
        card.rotateZ(((ci + k) % 2 === 0 ? 1 : -1) * 0.16);
        card.translate(cl.x, cl.y, cl.z);
        const shade = Math.max(0.68, Math.min(1.12, 0.72 + (cl.y - 6.0) * 0.095 + (k === 2 ? 0.07 : 0)));
        canopyParts.push(paintVerts(card, (_, py) => {
          const ao = Math.max(0.64, Math.min(1.14, shade * (0.82 + Math.max(0, py - 5.2) * 0.055)));
          return [ao, ao, ao];
        }));
      }
    });
    const canopyGeo = mergeGeos(canopyParts);

    return { trunkGeo, canopyGeo };
  }

  function createStreetLampKit() {
    // Escala real: ~7.1 m de altura com braço curvado via TubeGeometry
    const parts = [];
    const plinth = new THREE.CylinderGeometry(0.22, 0.30, 0.80, 8);
    plinth.translate(0, 0.26, 0); // ancorado até -0.14m
    parts.push(plinth);

    const ring = new THREE.CylinderGeometry(0.25, 0.25, 0.12, 8);
    ring.translate(0, 0.70, 0);
    parts.push(ring);

    const shaft = new THREE.CylinderGeometry(0.075, 0.13, 5.65, 8);
    shaft.translate(0, 3.55, 0);
    parts.push(shaft);

    const collar = new THREE.CylinderGeometry(0.115, 0.115, 0.18, 8);
    collar.translate(0, 6.18, 0);
    parts.push(collar);

    // Braço curvado orgânico usando CatmullRomCurve3 + TubeGeometry
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 5.95, 0),
      new THREE.Vector3(0.18, 6.65, 0),
      new THREE.Vector3(0.88, 7.08, 0),
      new THREE.Vector3(1.68, 6.96, 0)
    ]);
    const arm = new THREE.TubeGeometry(armCurve, 12, 0.052, 6, false);
    parts.push(arm);

    // Cúpula superior metálica da luminária
    const hood = new THREE.ConeGeometry(0.36, 0.26, 8);
    hood.translate(1.68, 6.94, 0);
    parts.push(hood);

    const poleGeo = mergeGeos(parts);

    // Cúpula emissiva (pronta para UnrealBloomPass no pôr do sol e à noite)
    const glowParts = [];
    const globe = new THREE.CylinderGeometry(0.20, 0.14, 0.24, 8);
    globe.translate(1.68, 6.72, 0);
    glowParts.push(globe);
    const lens = new THREE.SphereGeometry(0.14, 8, 6);
    lens.scale(1.0, 0.55, 1.0);
    lens.translate(1.68, 6.60, 0);
    glowParts.push(lens);
    const glowGeo = mergeGeos(glowParts);

    return { poleGeo, glowGeo };
  }

  function createBenchKit() {
    // Escala real: assento exatamente a 0.45 m do solo
    const metalParts = [];
    [-0.86, 0.86].forEach(lx => {
      const fLeg = new THREE.BoxGeometry(0.07, 0.56, 0.08);
      fLeg.translate(lx, 0.17, 0.20); // ancora -0.11m
      metalParts.push(fLeg);

      const bLeg = new THREE.BoxGeometry(0.07, 0.94, 0.08);
      bLeg.rotateX(-0.14);
      bLeg.translate(lx, 0.36, -0.22);
      metalParts.push(bLeg);

      const bar = new THREE.BoxGeometry(0.07, 0.06, 0.50);
      bar.translate(lx, 0.41, 0.0);
      metalParts.push(bar);

      const arm = new THREE.BoxGeometry(0.065, 0.05, 0.46);
      arm.translate(lx, 0.64, -0.02);
      metalParts.push(arm);
    });
    const metalGeo = mergeGeos(metalParts);

    // Ripas de madeira (3 no assento a y = 0.45 m + 2 no encosto)
    const woodParts = [];
    [-0.14, 0.02, 0.18].forEach(sz => {
      const slat = new THREE.BoxGeometry(1.96, 0.045, 0.125);
      slat.translate(0, 0.45, sz);
      woodParts.push(slat);
    });
    [0.64, 0.80].forEach((by, i) => {
      const back = new THREE.BoxGeometry(1.96, 0.12, 0.042);
      back.rotateX(-0.18);
      back.translate(0, by, -0.22 - i * 0.028);
      woodParts.push(back);
    });
    const woodGeo = mergeGeos(woodParts);

    return { woodGeo, metalGeo };
  }

  function createDelineatorGeo() {
    // Balizador lateral 1.05 m com base ancorada (-0.38 m) e topo refletivo
    const base = new THREE.BoxGeometry(0.16, 0.56, 0.11);
    base.translate(0, -0.10, 0);
    const post = new THREE.BoxGeometry(0.10, 0.96, 0.06);
    post.translate(0, 0.54, 0);
    const cap = new THREE.BoxGeometry(0.11, 0.12, 0.07);
    cap.rotateX(0.30);
    cap.translate(0, 1.02, 0);
    return mergeGeos([base, post, cap]);
  }

  function createSkylineBuildingKit() {
    // Bloco modular escalonado (pódio + cornija + torre + recuo superior) com UV limpo
    const bodyParts = [
      [1.10, 0.18, 1.10, 0.09, 0.00, 0.18],
      [1.00, 0.62, 1.00, 0.49, 0.18, 0.62],
      [1.05, 0.03, 1.05, 0.80, 0.78, 0.03], // cornija saliente
      [0.82, 0.19, 0.82, 0.905, 0.81, 0.19]
    ].map(([w, h, d, cy, v0, vh]) => {
      const b = new THREE.BoxGeometry(w, h, d);
      b.translate(0, cy, 0);
      const uv = b.attributes.uv;
      const nrm = b.attributes.normal;
      for (let i = 0; i < uv.count; i++) {
        if (Math.abs(nrm.getY(i)) > 0.5) {
          uv.setXY(i, 0.1 + uv.getX(i) * 0.2, 0.01 + uv.getY(i) * 0.04);
        } else {
          uv.setY(i, 0.09 + (v0 + uv.getY(i) * vh) * 0.91);
        }
      }
      uv.needsUpdate = true;
      return b;
    });
    const bodyGeo = paintVerts(mergeGeos(bodyParts), (_, y) => {
      const ao = y < 0.06 ? 0.58 : (y < 0.20 ? 0.86 : 1.0);
      return [ao, ao, ao];
    });

    const parapet = new THREE.BoxGeometry(0.86, 0.045, 0.86); parapet.translate(0, 0.022, 0);
    const mech = new THREE.BoxGeometry(0.36, 0.14, 0.34); mech.translate(-0.14, 0.09, -0.06);
    const hvac = new THREE.BoxGeometry(0.22, 0.08, 0.22); hvac.translate(0.18, 0.06, 0.14);
    const tank = new THREE.CylinderGeometry(0.08, 0.08, 0.12, 8); tank.translate(0.16, 0.10, -0.18);
    const mast = new THREE.CylinderGeometry(0.010, 0.022, 0.28, 6); mast.translate(-0.14, 0.28, -0.06);
    const roofGeo = mergeGeos([parapet, mech, hvac, tank, mast]);

    return { bodyGeo, roofGeo };
  }

  /* ---------- Kits: Serra / Floresta (3000m – 7000m) ---------- */
  function createPineTreeKit() {
    // Tronco afinado alto com ancoragem profunda (-1.85m abaixo da origem) para nunca flutuar em encostas íngremes
    const trunkParts = [];
    const flare = new THREE.CylinderGeometry(0.32, 0.54, 2.6, 8);
    flare.translate(0, -0.55, 0); // desce até -1.85m
    trunkParts.push(flare);
    const main = new THREE.CylinderGeometry(0.06, 0.33, 11.4, 8);
    main.translate(0, 6.2, 0);
    trunkParts.push(main);

    const trunkGeo = paintVerts(mergeGeos(trunkParts), (_, y) => {
      const ao = Math.min(1.0, 0.54 + Math.max(0, y) * 0.055);
      return [ao, ao, ao];
    });

    // 18 camadas densas de galhos plumosos inclinados com folhas cruzadas (sem cones lisos)
    const canopyParts = [];
    const totalRings = 18;
    for (let ri = 0; ri < totalRings; ri++) {
      const frac = ri / (totalRings - 1);
      const y = 1.60 + frac * 9.20;
      const taper = Math.pow(1 - frac, 0.84);
      const len = 0.78 + taper * 3.15;
      const width = 0.74 + taper * 2.38;
      const count = ri < 6 ? 6 : (ri < 13 ? 5 : 4);
      const rotOff = ri * 0.82;
      const droopBase = 1.24 - frac * 0.44;
      for (let i = 0; i < count; i++) {
        const jitterLen = 0.86 + hash3(i, ri, 3, 4.1) * 0.28;
        const bLen = len * jitterLen;
        const az = rotOff + (i / count) * Math.PI * 2 + (hash3(i, ri, 1, 2.3) - 0.5) * 0.38;
        const rxBranch = droopBase + (hash3(i, ri, 2, 5.7) - 0.5) * 0.22;
        const rzBranch = (hash3(i, ri, 5, 3.1) - 0.5) * 0.42;
        const ty = y + (hash3(i, ri, 4, 1.9) - 0.5) * 0.22;
        const sh = 0.84 + frac * 0.30;

        const makeCard = (rollExtra, scaleW) => {
          const bough = new THREE.PlaneGeometry(width * scaleW, bLen, 2, 1);
          const pos = bough.attributes.position;
          for (let vi = 0; vi < pos.count; vi++) {
            const px = pos.getX(vi);
            const py = pos.getY(vi) + bLen * 0.5;
            const t = py / bLen;
            const archZ = 0.14 * t * bLen - Math.abs(px) * 0.22;
            pos.setXYZ(vi, px, py, archZ);
          }
          bough.computeVertexNormals();
          bough.rotateZ(rzBranch + rollExtra);
          bough.rotateX(rxBranch);
          bough.rotateY(az);
          bough.translate(0, ty, 0);
          return paintVerts(bough, (px, _, pz) => {
            const rad = Math.min(1, Math.hypot(px, pz) / Math.max(0.5, len));
            const v = sh * (0.82 + rad * 0.32);
            return [v, v, v];
          });
        };

        canopyParts.push(makeCard(0, 1.0));
        if ((i + ri) % 2 === 0) {
          canopyParts.push(makeCard(0.72, 0.78));
        }
      }
    }

    // Ponteiro apical plumoso e irregular (10.6 m .. 12.8 m)
    for (let k = 0; k < 5; k++) {
      const tip = new THREE.PlaneGeometry(1.12, 2.70);
      tip.rotateX(0.14 + (k % 2) * 0.08);
      tip.rotateY((k * Math.PI) / 5 + 0.35);
      tip.translate(0, 11.45, 0);
      canopyParts.push(paintVerts(tip, () => [1.08, 1.12, 1.02]));
    }

    const canopyGeo = mergeGeos(canopyParts);

    return { trunkGeo, canopyGeo };
  }

  function createFernGeo() {
    // Tufos arqueados de samambaias florestais (ancorados -0.10m para cobrir encostas sob pinheiros)
    const parts = [];
    for (let k = 0; k < 6; k++) {
      const az = (k / 6) * Math.PI * 2 + (k % 2) * 0.25;
      const w = 1.05 + (k % 2) * 0.18;
      const h = 0.88 + (k % 3) * 0.12;
      const card = new THREE.PlaneGeometry(w, h, 2, 3);
      const pos = card.attributes.position;
      for (let vi = 0; vi < pos.count; vi++) {
        const px = pos.getX(vi);
        const py = pos.getY(vi) + h * 0.5 - 0.10;
        const t = Math.max(0, Math.min(1, (py + 0.10) / h));
        const leanZ = t * t * 0.34;
        const droopY = py - t * t * 0.14;
        pos.setXYZ(vi, px, droopY, leanZ);
      }
      card.computeVertexNormals();
      card.rotateX(0.28 + (k % 2) * 0.14);
      card.rotateY(az);
      parts.push(paintVerts(card, (_, py) => {
        const t = Math.max(0, Math.min(1, (py + 0.10) / h));
        const ao = 0.72 + t * 0.36;
        return [ao, ao, ao];
      }));
    }
    return mergeGeos(parts);
  }

  function createParkLawnGeo() {
    // Bloco modular de grama alta 3D (~2.40 m x 2.40 m) com 12 faixas cruzadas, AO vertical e ancoragem profunda para encostas
    const strips = [
      { x:  0.00, z: -0.82, ry:  0.04,               rx:  0.26, w: 2.38, h: 0.50 },
      { x:  0.00, z: -0.26, ry: -0.05,               rx: -0.22, w: 2.42, h: 0.58 },
      { x:  0.00, z:  0.28, ry:  0.06,               rx:  0.24, w: 2.42, h: 0.55 },
      { x:  0.00, z:  0.82, ry: -0.04,               rx: -0.26, w: 2.38, h: 0.51 },
      { x: -0.82, z:  0.00, ry:  Math.PI * 0.5 + 0.05, rx:  0.24, w: 2.38, h: 0.52 },
      { x: -0.26, z:  0.00, ry:  Math.PI * 0.5 - 0.04, rx: -0.22, w: 2.42, h: 0.57 },
      { x:  0.28, z:  0.00, ry:  Math.PI * 0.5 + 0.05, rx:  0.22, w: 2.42, h: 0.56 },
      { x:  0.82, z:  0.00, ry:  Math.PI * 0.5 - 0.06, rx: -0.26, w: 2.38, h: 0.50 },
      { x: -0.32, z: -0.32, ry:  Math.PI * 0.25,     rx:  0.28, w: 2.34, h: 0.54 },
      { x:  0.32, z:  0.32, ry:  Math.PI * 0.25,     rx: -0.28, w: 2.34, h: 0.54 },
      { x: -0.32, z:  0.32, ry: -Math.PI * 0.25,     rx:  0.26, w: 2.34, h: 0.53 },
      { x:  0.32, z: -0.32, ry: -Math.PI * 0.25,     rx: -0.26, w: 2.34, h: 0.53 }
    ];
    const parts = strips.map(s => {
      const p = new THREE.PlaneGeometry(s.w, s.h);
      p.translate(0, s.h * 0.5 - 0.08, 0);
      p.rotateX(s.rx);
      p.rotateY(s.ry);
      p.translate(s.x, 0, s.z);
      // Normais curvadas para cima eliminam faixas escuras/listras em encostas inclinadas
      const pos = p.attributes.position;
      const norm = p.attributes.normal;
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i), pz = pos.getZ(i);
        const nx = px * 0.10, ny = 1.0, nz = pz * 0.10;
        const len = Math.hypot(nx, ny, nz) || 1;
        norm.setXYZ(i, nx / len, ny / len, nz / len);
      }
      norm.needsUpdate = true;
      // AO suave da raiz escura (-0.08m) até pontas iluminadas
      return paintVerts(p, (_, py) => {
        const t = Math.max(0, Math.min(1, (py + 0.08) / s.h));
        const ao = 0.80 + t * 0.24;
        return [ao, ao, ao];
      });
    });
    return mergeGeos(parts);
  }

  function createShrubGeo() {
    // Arbusto encorpado em 6 planos cruzados orgânicos (mais cheio e baixo atrás dos bancos e muros)
    const parts = [];
    const cards = [
      { w: 2.35, h: 1.48, y: 0.54, rx: -0.14, ry: 0.0, tx: 0.0, tz: 0.0 },
      { w: 2.25, h: 1.40, y: 0.52, rx:  0.14, ry: Math.PI * 0.5, tx: 0.08, tz: -0.05 },
      { w: 2.02, h: 1.32, y: 0.48, rx: -0.22, ry: Math.PI * 0.26, tx: -0.26, tz: 0.18 },
      { w: 1.90, h: 1.26, y: 0.66, rx: -0.66, ry: Math.PI * 0.74, tx: 0.22, tz: -0.16 },
      { w: 1.78, h: 1.15, y: 0.42, rx:  0.20, ry: Math.PI * 0.85, tx: -0.45, tz: -0.24 },
      { w: 1.72, h: 1.10, y: 0.44, rx: -0.28, ry: Math.PI * 0.14, tx: 0.46, tz: 0.22 }
    ];
    cards.forEach((c, idx) => {
      const p = new THREE.PlaneGeometry(c.w, c.h);
      p.rotateX(c.rx);
      p.rotateY(c.ry);
      p.translate(c.tx, c.y, c.tz);
      const ao = idx === 3 ? 1.08 : (idx >= 4 ? 0.84 : 0.90);
      parts.push(paintVerts(p, (_, py) => {
        const v = Math.max(0.66, Math.min(1.10, ao * (0.78 + py * 0.30)));
        return [v, v, v];
      }));
    });
    return mergeGeos(parts);
  }

  function createIronFenceGeo() {
    // Cerca metálica baixa de parque (1.05 m altura, 5.0 m largura) com base de pedra
    const parts = [];
    const topRail = new THREE.BoxGeometry(0.06, 0.055, 5.0); topRail.translate(0, 0.98, 0);
    const botRail = new THREE.BoxGeometry(0.06, 0.055, 5.0); botRail.translate(0, 0.26, 0);
    parts.push(topRail, botRail);
    [-2.46, 0.0, 2.46].forEach(z => {
      const post = new THREE.BoxGeometry(0.11, 1.24, 0.11); post.translate(0, 0.48, z);
      const cap = new THREE.BoxGeometry(0.15, 0.06, 0.15); cap.translate(0, 1.12, z);
      parts.push(post, cap);
    });
    for (let z = -2.20; z <= 2.20; z += 0.275) {
      if (Math.abs(z) < 0.08) continue;
      const picket = new THREE.BoxGeometry(0.032, 0.84, 0.032);
      picket.translate(0, 0.64, z);
      parts.push(picket);
    }
    return mergeGeos(parts);
  }

  function createRockVariations() {
    // 6 variações de rochas: 3 de montanha/parque (fraturadas e graníticas) + 3 blocos de arenito/terracota costeira desgastados pelo mar
    const defs = [
      // Inland / Parque / Serra (0, 1, 2): granito/gnaisse fraturado, lajes estratificadas e quinas lascadas
      { type: 'dodeca', r: 1.0, detail: 3, seed: 1.3, sx: 1.32, sy: 0.96, sz: 1.10, coast: false, tiltX: 0.09, tiltZ: -0.08 },
      { type: 'icosa',  r: 1.0, detail: 3, seed: 4.7, sx: 1.42, sy: 0.98, sz: 1.04, coast: false, tiltX: -0.13, tiltZ: 0.11 },
      { type: 'icosa',  r: 1.0, detail: 3, seed: 8.2, sx: 1.14, sy: 1.06, sz: 1.22, coast: false, tiltX: 0.06, tiltZ: 0.15 },
      // Litoral / Mirante (3, 4, 5): blocos de arenito/terracota esculpidos pelo mar com normal suave e ancoragem profunda
      { type: 'icosa',  r: 1.0, detail: 2, seed: 12.6, sx: 1.65, sy: 0.82, sz: 1.38, coast: true, subSeed: 1 },
      { type: 'dodeca', r: 1.0, detail: 2, seed: 16.4, sx: 2.15, sy: 0.72, sz: 1.48, coast: true, subSeed: 2 },
      { type: 'icosa',  r: 1.0, detail: 2, seed: 21.8, sx: 1.42, sy: 1.08, sz: 1.55, coast: true, subSeed: 3 }
    ];
    const colTmp = new THREE.Color();
    return defs.map(d => {
      const raw = d.type === 'dodeca'
        ? new THREE.DodecahedronGeometry(d.r, d.detail)
        : new THREE.IcosahedronGeometry(d.r, d.detail);
      const g = raw.index ? raw.toNonIndexed() : raw;

      if (d.coast) {
        // Arenito costeiro desgastado pelas ondas: estratos horizontais suaves e quinas arredondadas
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          let vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
          const strata = Math.sin(vy * 4.8 + d.seed) * 0.16 + Math.cos(vx * 3.4 + vz * 2.8 + d.seed) * 0.11;
          const erosion = Math.sin(vx * 7.2 + vy * 5.4 + d.subSeed) * 0.045;
          vx *= (1.0 + strata * 0.85 + erosion);
          vz *= (1.0 - strata * 0.65 + erosion);
          // Ancoragem profunda: base mergulha de -0.6m a -1.2m
          vy = vy < -0.1 ? vy * 1.6 - 0.55 : vy * (0.92 + Math.sin(vx * 4.5) * 0.12);
          pos.setXYZ(i, vx, vy, vz);
        }
      } else {
        // Rocha granítica/gnaisse: lajes horizontais, fraturas oblíquas angulares e base ancorada
        const pos = g.attributes.position;
        const ca = Math.cos(d.seed * 1.7), sa = Math.sin(d.seed * 1.7);
        const cuts = [
          [ 0.82,  0.30,  0.48, 0.56, 0.30],
          [-0.78,  0.16,  0.56, 0.60, 0.32],
          [ 0.24,  0.88, -0.42, 0.58, 0.38],
          [-0.38,  0.42, -0.82, 0.58, 0.36],
          [ 0.05,  0.99,  0.10, 0.66, 0.46]
        ];
        for (let i = 0; i < pos.count; i++) {
          let vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
          const n1 = Math.sin(vx * 2.1 + d.seed * 1.7) * Math.cos(vy * 2.3 - vz * 1.9 + d.seed);
          const n2 = Math.sin(vz * 3.7 + vx * 1.8 - d.seed * 0.9) * 0.45;
          const strata = Math.sin(vy * 6.6 + d.seed * 0.8) * 0.075 + Math.cos(vx * 3.1 + vz * 2.6 + d.seed) * 0.055;
          const fracture = Math.sin(vx * 5.6 - vz * 4.8 + vy * 2.2 + d.seed) * 0.045;
          const n = 1.0 + 0.14 * (n1 + n2) + strata + fracture;
          vx *= n;
          vz *= n;
          vy *= 1.0 + 0.10 * n1 + strata * 0.30;
          // Planos de fratura oblíquos: lascas angulares em vez de superfície arredondada
          for (let ci = 0; ci < cuts.length; ci++) {
            const cs = cuts[ci];
            const nx = cs[0] * ca - cs[2] * sa;
            const nz = cs[0] * sa + cs[2] * ca;
            const p = vx * nx + vy * cs[1] + vz * nz;
            if (p > cs[3]) {
              const k = (p - cs[3]) * (1 - cs[4]);
              vx -= nx * k; vy -= cs[1] * k; vz -= nz * k;
            }
          }
          // Base profundamente ancorada (achatada por compressão, mantendo a silhueta irregular)
          if (vy < -0.18) vy = -0.18 + (vy + 0.18) * 0.42;
          pos.setXYZ(i, vx, vy, vz);
        }
        g.rotateX(d.tiltX || 0);
        g.rotateZ(d.tiltZ || 0);
      }

      g.scale(d.sx, d.sy, d.sz);
      g.translate(0, (d.coast ? 0.04 : 0.08) * d.sy, 0);
      g.computeVertexNormals();

      const pos = g.attributes.position;
      const nrm = g.attributes.normal;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const ny = nrm.getY(i);
        const vy = pos.getY(i);
        const vx = pos.getX(i);
        const vz = pos.getZ(i);
        if (d.coast) {
          // Terracota / arenito ocre com veios e poeira de areia dourada na face superior
          const topSand = Math.max(0, Math.min(1, (ny - 0.42) / 0.38));
          const strataGrain = 0.88 + Math.sin(vy * 4.2 + vx * 2.2 + d.seed) * 0.14 + Math.cos(vz * 3.1) * 0.08;
          const rBase = 0.72 * strataGrain;
          const gBase = 0.48 * strataGrain;
          const bBase = 0.32 * strataGrain;
          // Areia dourada acumulada no topo
          const r = rBase * (1.0 - topSand) + 0.78 * topSand;
          const gr = gBase * (1.0 - topSand) + 0.68 * topSand;
          const bl = bBase * (1.0 - topSand) + 0.45 * topSand;
          colTmp.setRGB(r, gr, bl).convertSRGBToLinear();
        } else {
          const mossRaw = Math.max(0, Math.min(1, (ny - 0.62) / 0.28));
          const patch = Math.max(0, Math.min(1, (Math.sin(vx * 2.4 + vy * 2.8 + d.seed * 1.3) * Math.cos(vz * 2.1 - d.seed) + 0.25) / 0.85));
          const mossT = Math.min(0.32, mossRaw * (0.14 + 0.86 * patch));
          const strataTone = 0.93 + Math.sin(vy * 5.2 + d.seed) * 0.065 + Math.cos(vx * 2.9 + vz * 2.3 + d.seed) * 0.045;
          const lichen = Math.max(0, Math.min(1, (Math.sin(vx * 4.3 + vy * 4.9 - vz * 3.7 + d.seed * 2.1) * Math.cos(vy * 2.7 + vx * 1.3) - 0.25) / 0.45)) * 0.48;
          const crevice = Math.max(0.74, Math.min(1.04, 0.80 + ny * 0.12 + (vy + 0.30) * 0.10));
          const grain = strataTone * crevice;
          // Granito claro cinza-quente com líquen pálido discreto e musgo oliva contido nos topos
          let r = (0.68 * (1 - mossT) + 0.33 * mossT) * grain;
          let gr = (0.67 * (1 - mossT) + 0.38 * mossT) * grain;
          let b = (0.63 * (1 - mossT) + 0.25 * mossT) * grain;
          r = r * (1 - lichen * 0.24) + 0.78 * lichen * 0.24;
          gr = gr * (1 - lichen * 0.24) + 0.77 * lichen * 0.24;
          b = b * (1 - lichen * 0.24) + 0.70 * lichen * 0.24;
          colTmp.setRGB(r, gr, b).convertSRGBToLinear();
        }
        cols[i * 3] = colTmp.r;
        cols[i * 3 + 1] = colTmp.g;
        cols[i * 3 + 2] = colTmp.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      return g;
    });
  }

  function createCliffFormations() {
    // 2 estruturas rochosas estratificadas de encosta (degraus graníticos angulares, fendas escuras e musgo nos topos)
    const configs = [
      [
        { x:  0.00, y:  0.45, z:  0.00, sx: 2.35, sy: 1.55, sz: 1.70, ry:  0.12, seed: 2.1 },
        { x: -1.45, y:  0.95, z:  0.25, sx: 1.60, sy: 1.90, sz: 1.45, ry: -0.35, seed: 5.4 },
        { x:  1.35, y:  0.25, z: -0.20, sx: 1.75, sy: 1.25, sz: 1.50, ry:  0.42, seed: 8.7 },
        { x: -0.25, y:  1.85, z:  0.45, sx: 1.40, sy: 1.35, sz: 1.25, ry:  0.28, seed: 11.3 },
        { x:  0.85, y:  1.35, z:  0.30, sx: 1.15, sy: 1.05, sz: 1.10, ry: -0.22, seed: 14.9 }
      ],
      [
        { x:  0.00, y:  0.70, z:  0.00, sx: 2.05, sy: 2.10, sz: 1.60, ry: -0.18, seed: 3.6 },
        { x:  1.35, y:  0.35, z:  0.18, sx: 1.65, sy: 1.30, sz: 1.40, ry:  0.52, seed: 6.8 },
        { x: -1.25, y:  0.15, z: -0.18, sx: 1.55, sy: 1.15, sz: 1.35, ry: -0.44, seed: 9.2 },
        { x:  0.35, y:  2.20, z:  0.28, sx: 1.22, sy: 1.45, sz: 1.10, ry:  0.16, seed: 13.5 },
        { x: -0.75, y:  1.35, z:  0.36, sx: 1.18, sy: 1.18, sz: 1.05, ry: -0.30, seed: 17.1 }
      ]
    ];
    const colTmp = new THREE.Color();
    return configs.map((blocks, idx) => {
      const parts = blocks.map(b => {
        const raw = new THREE.DodecahedronGeometry(1.0, 2);
        const g = raw.index ? raw.toNonIndexed() : raw;
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          let vx = pos.getX(i);
          let vy = pos.getY(i);
          let vz = pos.getZ(i);
          // Lajes horizontais estratificadas + quinas fraturadas finas (sem aspecto de blocos lisos)
          const strata = Math.sin(vy * 6.5 + b.seed) * 0.14 + Math.cos(vx * 3.8 - vz * 3.2 + b.seed) * 0.16;
          const micro = Math.sin(vx * 9.5 + vy * 7.2 + b.seed) * 0.055;
          const crack = Math.sin(vx * 4.4 - vz * 4.9 + vy * 2.6 + b.seed * 1.6) * 0.08;
          vx *= (1.0 + strata + micro + crack);
          vz *= (1.0 - strata * 0.65 + micro + crack * 0.8);
          vy = vy < -0.15 ? vy * 1.35 - 0.55 : vy * (0.94 + Math.sin(vx * 5.4 + b.seed) * 0.11);
          // Fratura oblíqua + planos axiais: silhueta de lajes graníticas angulares
          const cb = Math.cos(b.seed * 1.4), sb = Math.sin(b.seed * 1.4);
          const cutN = [0.80 * cb - 0.45 * sb, 0.34, 0.80 * sb + 0.45 * cb];
          const cutP = vx * cutN[0] + vy * cutN[1] + vz * cutN[2];
          if (cutP > 0.62) {
            const k = (cutP - 0.62) * 0.62;
            vx -= cutN[0] * k; vy -= cutN[1] * k; vz -= cutN[2] * k;
          }
          if (vx > 0.48) vx = 0.48 + (vx - 0.48) * 0.60;
          if (vz > 0.44) vz = 0.44 + (vz - 0.44) * 0.62;
          if (vy > 0.52) vy = 0.52 + (vy - 0.52) * 0.62;
          pos.setXYZ(i, vx, vy, vz);
        }
        g.scale(b.sx, b.sy, b.sz);
        g.rotateY(b.ry);
        g.translate(b.x, b.y, b.z);
        g.computeVertexNormals();
        return g;
      });
      const merged = mergeGeos(parts);
      const pos = merged.attributes.position;
      const nrm = merged.attributes.normal;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const ny = nrm.getY(i);
        const vy = pos.getY(i);
        const vx = pos.getX(i);
        const vz = pos.getZ(i);
        const mossRaw = Math.max(0, Math.min(1, (ny - 0.62) / 0.28));
        const patch = Math.max(0, Math.min(1, (Math.sin(vx * 1.9 + vy * 2.2 + vz * 1.6 + idx * 1.7) + 1) * 0.5));
        const mossT = Math.min(0.45, mossRaw * (0.16 + 0.84 * patch));
        const strataGrain = 0.92 + Math.sin(vy * 3.8 + vx * 1.6 + idx) * 0.085 + Math.cos(vz * 2.9 - vy * 2.2) * 0.045;
        const strataVein = Math.max(0, Math.min(1, (Math.sin(vy * 8.2 + vx * 1.9 + idx * 2.3) - 0.45) / 0.5)) * 0.26;
        const lichen = Math.max(0, Math.min(1, (Math.sin(vx * 3.6 + vy * 4.8 + vz * 2.7 + idx) - 0.50) / 0.45)) * 0.50;
        const creviceAO = Math.max(0.68, Math.min(1.04, 0.70 + (vy + 0.6) * 0.14 + ny * 0.05));
        // Granito claro cinza-quente com veios neutralizados, líquen acinzentado e musgo oliva claro contido
        let r = (0.62 * (1 - mossT) + 0.40 * mossT) * strataGrain * creviceAO;
        let gr = (0.60 * (1 - mossT) + 0.43 * mossT) * strataGrain * creviceAO;
        let bl = (0.56 * (1 - mossT) + 0.29 * mossT) * strataGrain * creviceAO;
        r = r * (1 - strataVein * 0.16) + 0.74 * strataVein * 0.16;
        gr = gr * (1 - strataVein * 0.16) + 0.72 * strataVein * 0.16;
        bl = bl * (1 - strataVein * 0.16) + 0.66 * strataVein * 0.16;
        r = r * (1 - lichen * 0.24) + 0.72 * lichen * 0.24;
        gr = gr * (1 - lichen * 0.24) + 0.72 * lichen * 0.24;
        bl = bl * (1 - lichen * 0.24) + 0.62 * lichen * 0.24;
        colTmp.setRGB(r, gr, bl).convertSRGBToLinear();
        cols[i * 3] = colTmp.r;
        cols[i * 3 + 1] = colTmp.g;
        cols[i * 3 + 2] = colTmp.b;
      }
      merged.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      return merged;
    });
  }

  function createForestSoilGeo() {
    // Bloco 3D de terra orgânica (montículos de solo, torrões, pedriscos e liteira de pinheiro) com âncora -0.14m
    const parts = [];
    const colTmp = new THREE.Color();
    const mounds = [
      { x:  0.00, z:  0.00, sx: 1.38, sy: 0.22, sz: 1.32, seed: 1.7 },
      { x: -0.62, z:  0.42, sx: 0.78, sy: 0.20, sz: 0.72, seed: 4.3 },
      { x:  0.58, z: -0.38, sx: 0.82, sy: 0.21, sz: 0.76, seed: 7.9 },
      { x:  0.42, z:  0.54, sx: 0.66, sy: 0.17, sz: 0.62, seed: 11.2 },
      { x: -0.48, z: -0.52, sx: 0.70, sy: 0.18, sz: 0.64, seed: 14.6 }
    ];
    mounds.forEach(m => {
      const raw = new THREE.IcosahedronGeometry(1.0, 1);
      const g = raw.index ? raw.toNonIndexed() : raw;
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
        const lump = 0.88 + Math.sin(vx * 5.2 + m.seed) * 0.16 + Math.cos(vz * 4.8 - m.seed) * 0.14;
        pos.setXYZ(i, vx * lump, vy < 0 ? vy * 0.72 : vy * (0.85 + Math.sin(vx * 7 + vz * 6) * 0.25), vz * lump);
      }
      g.scale(m.sx, m.sy, m.sz);
      g.translate(m.x, 0.01, m.z);
      g.computeVertexNormals();
      parts.push(g);
    });
    // Torrões de terra e pedriscos em relevo 3D espalhados sobre o monte
    const clods = [
      { x: -0.28, z:  0.14, r: 0.16, ry: 0.4 },
      { x:  0.34, z: -0.12, r: 0.14, ry: 1.2 },
      { x: -0.10, z: -0.34, r: 0.13, ry: 2.1 },
      { x:  0.18, z:  0.38, r: 0.15, ry: 0.8 },
      { x: -0.56, z: -0.18, r: 0.12, ry: 1.9 },
      { x:  0.54, z:  0.22, r: 0.12, ry: 2.7 }
    ];
    clods.forEach((c, idx) => {
      const raw = new THREE.DodecahedronGeometry(c.r, 0);
      const g = raw.index ? raw.toNonIndexed() : raw;
      g.scale(1.25, 0.58, 1.0);
      g.rotateY(c.ry);
      g.translate(c.x, 0.08 + (idx % 2) * 0.03, c.z);
      g.computeVertexNormals();
      parts.push(g);
    });

    const merged = mergeGeos(parts);
    const pos = merged.attributes.position;
    const nrm = merged.attributes.normal;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const py = pos.getY(i);
      const ny = nrm.getY(i);
      const ao = Math.max(0.68, Math.min(1.08, 0.78 + py * 1.15 + ny * 0.14));
      colTmp.setRGB(ao, ao * 0.96, ao * 0.90).convertSRGBToLinear();
      cols[i * 3] = colTmp.r;
      cols[i * 3 + 1] = colTmp.g;
      cols[i * 3 + 2] = colTmp.b;
    }
    merged.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return merged;
  }

  function createBrokenBranchGeo() {
    // Galho caído / tronco quebrado com tocos lascados e graveto solto ao lado (como na referência da Serra)
    const parts = [];
    const colTmp = new THREE.Color();

    // Tronco principal ligeiramente arqueado apoiado no chão
    const segA = new THREE.CylinderGeometry(0.11, 0.145, 1.38, 7);
    segA.rotateZ(Math.PI * 0.5);
    segA.rotateY(0.08);
    segA.translate(-0.56, 0.085, 0.02);
    parts.push(segA);

    const segB = new THREE.CylinderGeometry(0.075, 0.112, 1.25, 7);
    segB.rotateZ(Math.PI * 0.5 - 0.05);
    segB.rotateY(-0.14);
    segB.translate(0.62, 0.095, -0.04);
    parts.push(segB);

    // Pontas quebradas / lascas nas extremidades
    const tipL = new THREE.ConeGeometry(0.11, 0.34, 5);
    tipL.rotateZ(Math.PI * 0.5 + 0.12);
    tipL.translate(-1.32, 0.10, 0.05);
    parts.push(tipL);

    const tipR = new THREE.ConeGeometry(0.075, 0.32, 5);
    tipR.rotateZ(-Math.PI * 0.5 + 0.10);
    tipR.translate(1.28, 0.13, -0.08);
    parts.push(tipR);

    // 3 galhos laterais quebrados curtos acompanhando o tronco caído (sem pontas verticais)
    const forks = [
      { x: -0.35, y: 0.11, z:  0.04, r1: 0.032, r2: 0.056, len: 0.44, rx:  0.26, rz: -1.08 },
      { x:  0.24, y: 0.10, z: -0.04, r1: 0.028, r2: 0.050, len: 0.40, rx: -0.30, rz:  1.04 },
      { x:  0.72, y: 0.09, z: -0.06, r1: 0.022, r2: 0.040, len: 0.34, rx:  0.22, rz:  1.16 }
    ];
    forks.forEach(f => {
      const fg = new THREE.CylinderGeometry(f.r1, f.r2, f.len, 6);
      fg.translate(0, f.len * 0.5, 0);
      fg.rotateX(f.rx);
      fg.rotateZ(f.rz);
      fg.translate(f.x, f.y, f.z);
      parts.push(fg);
    });

    // Segundo graveto quebrado caído próximo ao principal
    const twig = new THREE.CylinderGeometry(0.038, 0.058, 1.12, 6);
    twig.rotateZ(Math.PI * 0.5);
    twig.rotateY(0.38);
    twig.translate(0.18, 0.045, 0.52);
    parts.push(twig);

    const merged = mergeGeos(parts);
    const pos = merged.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const py = pos.getY(i);
      const px = pos.getX(i);
      const splitTip = Math.abs(px) > 1.12 ? 1.18 : 1.0;
      const shade = Math.max(0.76, Math.min(1.16, (0.82 + py * 0.90) * splitTip));
      colTmp.setRGB(shade * 1.04, shade * 0.96, shade * 0.86).convertSRGBToLinear();
      cols[i * 3] = colTmp.r;
      cols[i * 3 + 1] = colTmp.g;
      cols[i * 3 + 2] = colTmp.b;
    }
    merged.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return merged;
  }

  function createGuardrailGeo() {
    // Módulo de guard-rail rodoviário: feixe W-beam galvanizado (5.32 m) + postes de madeira envelhecida ancorados (-0.71 m)
    const beamParts = [];
    const beamMain = new THREE.BoxGeometry(0.075, 0.30, 5.32);
    beamMain.translate(-0.04, 0.72, 0);
    // Ressalto central do perfil W (dupla ondulação horizontal)
    const ridge = new THREE.BoxGeometry(0.05, 0.105, 5.32);
    ridge.translate(-0.09, 0.72, 0);
    const lipTop = new THREE.BoxGeometry(0.115, 0.048, 5.32);
    lipTop.translate(-0.02, 0.875, 0);
    const lipBot = new THREE.BoxGeometry(0.115, 0.048, 5.32);
    lipBot.translate(-0.02, 0.565, 0);
    beamParts.push(beamMain, ridge, lipTop, lipBot);
    // Parafusos de fixação do feixe
    [-1.72, 0.0, 1.72].forEach(bz => {
      const bolt = new THREE.CylinderGeometry(0.034, 0.034, 0.03, 6);
      bolt.rotateZ(Math.PI * 0.5);
      bolt.translate(-0.12, 0.72, bz);
      beamParts.push(bolt);
    });
    const beamGeo = mergeGeos(beamParts);

    const postParts = [];
    [-1.72, 0.0, 1.72].forEach(pz => {
      const post = new THREE.BoxGeometry(0.15, 1.62, 0.16);
      post.translate(0.08, 0.10, pz); // ancorado até -0.71m
      const cap = new THREE.BoxGeometry(0.19, 0.045, 0.20);
      cap.translate(0.08, 0.935, pz);
      const spacer = new THREE.BoxGeometry(0.15, 0.22, 0.13);
      spacer.translate(0.02, 0.72, pz);
      postParts.push(post, cap, spacer);
    });
    const postGeo = mergeGeos(postParts);

    return { beamGeo, postGeo };
  }

  function createStoneWallGeo() {
    // Mureta de pedra rústica (1.05 m altura, 5.2 m comprimento) para trechos de serra
    const base = new THREE.BoxGeometry(0.56, 1.12, 5.2);
    base.translate(0, 0.34, 0); // ancorada até -0.22m
    const cap = new THREE.BoxGeometry(0.68, 0.16, 5.24);
    cap.translate(0, 0.97, 0); // topo a 1.05 m
    const parts = [base, cap];
    [-2.5, 0, 2.5].forEach(z => {
      const pier = new THREE.BoxGeometry(0.72, 1.24, 0.46);
      pier.translate(0, 0.40, z);
      parts.push(pier);
    });
    return paintVerts(mergeGeos(parts), (_, y) => {
      const ao = y < 0.08 ? 0.62 : Math.min(1.02, 0.72 + y * 0.28);
      return [ao, ao, ao];
    });
  }

  /* ---------- Kits: Litoral / Mirante (7000m – 10000m) ---------- */
  function createPalmTreeKit() {
    // Palmeira/coqueiro costeiro: raiz profunda (-1.8m) ancorada no talude/duna, estipe curvado e coroa em 3 camadas
    const trunkParts = [];
    const rootDeep = new THREE.CylinderGeometry(0.38, 0.52, 2.2, 8);
    rootDeep.translate(0, -0.90, 0); // ancorado profundamente até -2.0m abaixo da origem
    trunkParts.push(rootDeep);

    const rootFlare = new THREE.CylinderGeometry(0.34, 0.44, 0.95, 8);
    rootFlare.translate(0, 0.35, 0);
    trunkParts.push(rootFlare);

    const segCount = 10;
    const totalH = 8.8;
    const leanMax = 2.15;
    let prevX = 0, prevY = 0;

    for (let i = 1; i <= segCount; i++) {
      const t = i / segCount;
      const nx = leanMax * t * t;
      const ny = totalH * t - 0.34 * t * t;
      const dx = nx - prevX, dy = ny - prevY;
      const len = Math.hypot(dx, dy);
      const ang = Math.atan2(dx, dy);
      const rB = 0.30 - (i - 1) * 0.016;
      const rT = 0.28 - i * 0.015;

      const seg = new THREE.CylinderGeometry(rT, rB, len + 0.08, 8);
      seg.rotateZ(-ang);
      seg.translate((prevX + nx) * 0.5, (prevY + ny) * 0.5, 0);
      trunkParts.push(seg);

      // Anéis cicatriciais volumétricos destacados ao longo do tronco
      const collar = new THREE.TorusGeometry(rT * 1.04, 0.038, 4, 8);
      collar.rotateX(Math.PI * 0.5);
      collar.rotateZ(-ang);
      collar.translate(nx, ny, 0);
      trunkParts.push(collar);

      prevX = nx;
      prevY = ny;
    }

    // Cacho de 7 cocos em tons âmbar-esverdeados na base da copa
    for (let c = 0; c < 7; c++) {
      const a = (c / 7) * Math.PI * 2 + 0.35;
      const nut = new THREE.IcosahedronGeometry(0.20, 1);
      nut.scale(1.0, 1.25, 0.95);
      nut.translate(prevX + Math.cos(a) * 0.32, prevY - 0.24, Math.sin(a) * 0.32);
      trunkParts.push(paintVerts(nut, () => {
        const nutHue = (c % 2 === 0) ? [0.72, 0.68, 0.32] : [0.58, 0.64, 0.28];
        return nutHue;
      }));
    }

    // O estipe é mantido claro e quente para brilhar ao sol do litoral sem virar silhueta preta,
    // preservando os tons âmbar-esverdeados dos cocos já pintados antes do merge.
    const trunkMerged = mergeGeos(trunkParts);
    const tPos = trunkMerged.attributes.position;
    const tCol = trunkMerged.attributes.color;
    const trunkCols = new Float32Array(tPos.count * 3);
    for (let i = 0; i < tPos.count; i++) {
      const y = tPos.getY(i);
      const ao = y < 0 ? Math.max(0.68, 0.88 + y * 0.12) : (y > totalH - 1.2 ? 0.82 : Math.min(1.08, 0.86 + y * 0.03));
      const er = tCol ? tCol.getX(i) : 1;
      const eg = tCol ? tCol.getY(i) : 1;
      const eb = tCol ? tCol.getZ(i) : 1;
      const isNut = !!tCol && (er < 0.98 || eg < 0.98 || eb < 0.98);
      if (isNut) {
        trunkCols[i * 3] = er * 0.96;
        trunkCols[i * 3 + 1] = eg * 0.96;
        trunkCols[i * 3 + 2] = eb * 0.96;
      } else {
        trunkCols[i * 3] = ao;
        trunkCols[i * 3 + 1] = ao * 0.96;
        trunkCols[i * 3 + 2] = ao * 0.90;
      }
    }
    trunkMerged.setAttribute('color', new THREE.BufferAttribute(trunkCols, 3));
    const trunkGeo = trunkMerged;

    // Coroa exuberante de 18 frondas arqueadas em 3 camadas (eretas, abertas e pendentes)
    const frondParts = [];
    const fronds = 18;
    for (let f = 0; f < fronds; f++) {
      const az = (f / fronds) * Math.PI * 2 + (f % 2) * 0.11;
      const tier = f % 3; // 0 = ereta, 1 = aberta/média, 2 = pendente
      const reach = tier === 0 ? 3.55 : (tier === 1 ? 4.35 : 3.85);
      const lift = tier === 0 ? 1.05 : (tier === 1 ? 0.56 : 0.20);
      const droop = tier === 0 ? 1.08 : (tier === 1 ? 1.50 : 1.82);

      const plane = new THREE.PlaneGeometry(1.28, reach, 2, 7);
      const pos = plane.attributes.position;
      for (let vi = 0; vi < pos.count; vi++) {
        const px = pos.getX(vi);
        const py = pos.getY(vi) + reach * 0.5; // 0 .. reach ao longo de +Y
        const t = py / reach;
        const archY = lift * Math.sin(t * Math.PI * 0.82) - droop * t * t;
        const widthTaper = 1.0 - 0.42 * t * t;
        const vFold = -Math.abs(px) * 0.34 - t * 0.12;
        pos.setXYZ(vi, px * widthTaper, archY + vFold, py);
      }
      plane.computeVertexNormals();
      plane.rotateY(az);
      plane.translate(prevX, prevY + 0.08, 0);

      // Frondas com matizes verde-tropical vivos e solares (camada interna mais clara)
      frondParts.push(paintVerts(plane, () => {
        const sh = tier === 0 ? 1.16 : (tier === 1 ? 1.07 : 0.97);
        return [sh * 0.98, sh * 1.08, sh * 0.90];
      }));
    }
    const canopyGeo = mergeGeos(frondParts);

    return { trunkGeo, canopyGeo };
  }

  function createCoastalLampKit() {
    // Poste clássico de orla costeira (6.4 m) em ferro fundido escuro com braço curvo e cúpula de lanterna
    const poleParts = [];
    const baseFlare = new THREE.CylinderGeometry(0.26, 0.38, 1.4, 8);
    baseFlare.translate(0, -0.15, 0); // ancorado até -0.85m no talude
    const postCol = new THREE.CylinderGeometry(0.10, 0.13, 5.8, 8);
    postCol.translate(0, 3.10, 0);
    const ringA = new THREE.TorusGeometry(0.15, 0.03, 4, 8);
    ringA.rotateX(Math.PI * 0.5); ringA.translate(0, 0.65, 0);
    const ringB = new THREE.TorusGeometry(0.12, 0.025, 4, 8);
    ringB.rotateX(Math.PI * 0.5); ringB.translate(0, 5.20, 0);

    // Braço arqueado em pescoço de ganso: nasce exatamente no eixo do fuste (x=0, ~5.5m),
    // arqueia acima e conecta ao topo do chapéu da lanterna (x≈1.36) sem atravessar o domo
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 5.50, 0.0),
      new THREE.Vector3(0.10, 5.90, 0.0),
      new THREE.Vector3(0.46, 6.19, 0.0),
      new THREE.Vector3(0.92, 6.22, 0.0),
      new THREE.Vector3(1.24, 6.10, 0.0),
      new THREE.Vector3(1.36, 5.99, 0.0)
    ]);
    const armArch = new THREE.TubeGeometry(armCurve, 20, 0.045, 6, false);

    const hoodCap = new THREE.ConeGeometry(0.32, 0.22, 6);
    hoodCap.translate(1.36, 5.86, 0);
    const finial = new THREE.SphereGeometry(0.06, 6, 4);
    finial.translate(1.36, 6.00, 0);

    poleParts.push(baseFlare, postCol, ringA, ringB, armArch, hoodCap, finial);

    // Armação vazada da lanterna (4 hastes finas + aro inferior) para deixar o domo emissivo visível
    [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]].forEach(([bx, bz]) => {
      const bar = new THREE.BoxGeometry(0.024, 0.36, 0.024);
      bar.translate(1.36 + bx, 5.55, bz);
      poleParts.push(bar);
    });
    const lanternRing = new THREE.TorusGeometry(0.17, 0.02, 4, 8);
    lanternRing.rotateX(Math.PI * 0.5);
    lanternRing.translate(1.36, 5.38, 0);
    poleParts.push(lanternRing);

    // Domo emissivo da lanterna (visível sob o chapéu cônico)
    const glow = new THREE.SphereGeometry(0.145, 10, 8);
    glow.scale(1.0, 1.16, 1.0);
    glow.translate(1.36, 5.55, 0);

    return { poleGeo: mergeGeos(poleParts), glowGeo: glow };
  }

  function createBoardwalkDeckKit() {
    // Mourões de madeira da orla (1.05 m) ligados por barra horizontal
    const parts = [];
    [-1.8, 0.0, 1.8].forEach(z => {
      const p = new THREE.CylinderGeometry(0.11, 0.13, 1.28, 6);
      p.translate(0, 0.42, z); // ancorado até -0.22m, topo em 1.06 m
      parts.push(p);
    });
    const topRail = new THREE.CylinderGeometry(0.055, 0.055, 4.1, 6);
    topRail.rotateX(Math.PI * 0.5);
    topRail.translate(0, 0.90, 0);
    parts.push(topRail);
    const lowRail = new THREE.CylinderGeometry(0.045, 0.045, 4.1, 6);
    lowRail.rotateX(Math.PI * 0.5);
    lowRail.translate(0, 0.54, 0);
    parts.push(lowRail);
    return { woodGeo: mergeGeos(parts) };
  }

  /* ---------- Biblioteca Compartilhada de Materiais ---------- */
  function createMaterialLibrary(texLib, applyFoliageShader) {
    const winModern = createWindowTexture('modern');
    const winClassic = createWindowTexture('classic');
    const sway = (mat, amp, ao) => (typeof applyFoliageShader === 'function' ? applyFoliageShader(mat, amp, ao) : mat);

    const mats = {
      bark: new THREE.MeshStandardMaterial({
        map: texLib.bark,
        bumpMap: texLib.barkBump,
        bumpScale: 0.12,
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.14
      }),
      palmBark: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xd2c2ae).convertSRGBToLinear(),
        map: texLib.palmBark.map,
        bumpMap: texLib.palmBark.bumpMap,
        bumpScale: 0.18,
        vertexColors: true,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.16
      }),
      urbanCanopy: sway(new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: texLib.foliage.map,
        bumpMap: texLib.foliage.bumpMap,
        bumpScale: 0.04,
        alphaTest: 0.45,
        side: THREE.DoubleSide,
        vertexColors: true,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.22
      }), 0.048, false),
      pineCanopy: sway(new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: texLib.pine.map,
        bumpMap: texLib.pine.bumpMap,
        bumpScale: 0.04,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        vertexColors: true,
        roughness: 0.85,
        metalness: 0.0,
        envMapIntensity: 0.24
      }), 0.030, 0.42),
      palmCanopy: sway(new THREE.MeshStandardMaterial({
        map: texLib.palmFrond.map,
        bumpMap: texLib.palmFrond.bumpMap,
        bumpScale: 0.04,
        alphaTest: 0.45,
        side: THREE.DoubleSide,
        vertexColors: true,
        emissive: new THREE.Color(0x18240a),
        emissiveIntensity: 0.22,
        roughness: 0.68,
        metalness: 0.0,
        envMapIntensity: 0.20
      }), 0.085, false),
      shrub: sway(new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: texLib.foliage.map,
        bumpMap: texLib.foliage.bumpMap,
        bumpScale: 0.04,
        alphaTest: 0.45,
        side: THREE.DoubleSide,
        vertexColors: true,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.20
      }), 0.022, false),
      grass: sway(new THREE.MeshStandardMaterial({
        map: texLib.grass,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.0,
        envMapIntensity: 0.18
      }), 0.045, true),
      parkLawn: sway(new THREE.MeshStandardMaterial({
        map: texLib.parkLawn,
        alphaTest: 0.34,
        side: THREE.DoubleSide,
        vertexColors: true,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.16
      }), 0.036, true),
      groundFlora: sway(new THREE.MeshStandardMaterial({
        map: texLib.groundFlora,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.0,
        envMapIntensity: 0.18
      }), 0.032, true),
      fern: sway(new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: texLib.fern,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.0,
        envMapIntensity: 0.18
      }), 0.030, true),
      hedge: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: texLib.foliage.map,
        bumpMap: texLib.foliage.bumpMap,
        bumpScale: 0.06,
        vertexColors: true,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.20
      }),
      rock: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xc6d2e2).convertSRGBToLinear(),
        map: texLib.rock,
        bumpMap: texLib.rockBump,
        bumpScale: 0.22,
        normalMap: texLib.rockNormal,
        normalScale: new THREE.Vector2(1.12, 1.12),
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.12
      }),
      forestSoil: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xcfd4cc).convertSRGBToLinear(),
        map: texLib.forestSoil.map,
        bumpMap: texLib.forestSoil.bumpMap,
        bumpScale: 0.26,
        normalMap: texLib.forestSoil.normalMap,
        normalScale: new THREE.Vector2(1.25, 1.25),
        vertexColors: true,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.10
      }),
      brokenBranch: srgbMat({
        color: 0xc2a68a,
        map: texLib.bark,
        bumpMap: texLib.barkBump,
        bumpScale: 0.12,
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.18
      }),
      coastalRock: new THREE.MeshStandardMaterial({
        color: 0xfff2e2,
        map: texLib.rock,
        bumpMap: texLib.rockBump,
        bumpScale: 0.16,
        normalMap: texLib.rockNormal,
        normalScale: new THREE.Vector2(0.95, 0.95),
        vertexColors: true,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.20
      }),
      buildingModern: new THREE.MeshStandardMaterial({
        map: winModern.map,
        emissiveMap: winModern.emissiveMap,
        roughnessMap: winModern.roughnessMap,
        emissive: new THREE.Color(0xffd79e).convertSRGBToLinear(),
        emissiveIntensity: 0.0,
        vertexColors: true,
        roughness: 0.62,
        metalness: 0.22,
        envMapIntensity: 0.85
      }),
      buildingClassic: new THREE.MeshStandardMaterial({
        map: winClassic.map,
        emissiveMap: winClassic.emissiveMap,
        roughnessMap: winClassic.roughnessMap,
        emissive: new THREE.Color(0xffcf8e).convertSRGBToLinear(),
        emissiveIntensity: 0.0,
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.05,
        envMapIntensity: 0.45
      }),
      buildingDistant: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0x9bb0c4).convertSRGBToLinear(),
        map: winModern.map,
        emissiveMap: winModern.emissiveMap,
        roughnessMap: winModern.roughnessMap,
        emissive: new THREE.Color(0xffd79e).convertSRGBToLinear(),
        emissiveIntensity: 0.0,
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.04,
        envMapIntensity: 0.25
      }),
      roof: srgbMat({ color: 0x5c6066, roughness: 0.86, metalness: 0.12, envMapIntensity: 0.35 }),
      metalDark: srgbMat({ color: 0x2a313a, roughness: 0.34, metalness: 0.86, envMapIntensity: 1.1 }),
      coastIron: srgbMat({ color: 0x23292c, roughness: 0.60, metalness: 0.38, envMapIntensity: 0.42 }),
      steelGalv: srgbMat({ color: 0xc2c3c1, map: texLib.guardrail.map, bumpMap: texLib.guardrail.bumpMap, bumpScale: 0.045, roughness: 0.66, metalness: 0.18, envMapIntensity: 0.14 }),
      guardrailPost: srgbMat({ color: 0x8a7b68, bumpMap: texLib.barkBump, bumpScale: 0.08, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.12 }),
      concrete: srgbMat({ color: 0xa29d94, map: texLib.rock, bumpMap: texLib.rockBump, bumpScale: 0.05, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.18 }),
      sidewalk: srgbMat({ color: 0xbcb7ad, map: texLib.sidewalk.map, bumpMap: texLib.sidewalk.bumpMap, bumpScale: 0.06, roughness: 0.90, metalness: 0.0, envMapIntensity: 0.16 }),
      stoneWall: srgbMat({ color: 0xd4cec2, map: texLib.stoneWall.map, bumpMap: texLib.stoneWall.bumpMap, bumpScale: 0.12, vertexColors: true, roughness: 0.90, metalness: 0.0, envMapIntensity: 0.28 }),
      ironFence: srgbMat({ color: 0x22262b, roughness: 0.42, metalness: 0.78, envMapIntensity: 0.9 }),
      wood: srgbMat({ color: 0x7f5534, map: texLib.bark, roughness: 0.84, envMapIntensity: 0.20 }),
      woodWeathered: srgbMat({ color: 0x6b5a47, map: texLib.bark, roughness: 0.88, envMapIntensity: 0.18 }),
      lampGlow: srgbMat({ color: 0xfff5cc, emissive: 0xffcf70, emissiveIntensity: 0.20, roughness: 0.20 }),
      coastLampGlow: srgbMat({ color: 0xfff1c4, emissive: 0xffb85c, emissiveIntensity: 0.20, roughness: 0.22 }),
      delineator: srgbMat({ color: 0xf4f5f7, emissive: 0xf59e0b, emissiveIntensity: 0.25, roughness: 0.35 }),
      drain: new THREE.MeshStandardMaterial({ map: texLib.drain.map, bumpMap: texLib.drain.bumpMap, bumpScale: 0.04, roughness: 0.44, metalness: 0.72, envMapIntensity: 1.2 }),
      roadSign: new THREE.MeshStandardMaterial({ map: texLib.roadSign, roughness: 0.36, metalness: 0.22, envMapIntensity: 1.1 }),
      sideStreet: new THREE.MeshStandardMaterial({ map: texLib.asphalt.map, roughness: 0.78, metalness: 0.04, envMapIntensity: 0.35 }),
      _ownedTextures: [
        winModern.map, winModern.emissiveMap, winModern.roughnessMap,
        winClassic.map, winClassic.emissiveMap, winClassic.roughnessMap
      ]
    };

    return mats;
  }

  /* ---------- Marcos Visuais (Landmarks de world-biomes.js) ---------- */
  function createTowerLandmark(mats) {
    // Torre do Parque (1.56 km, recuada no horizonte) — proporção esbelta e pedra/vidro refinados
    const g = new THREE.Group();
    const limestone = mats.concrete;
    const steel = mats.metalDark;
    const glass = srgbMat({ color: 0x457ea8, roughness: 0.12, metalness: 0.68, transparent: true, opacity: 0.88, envMapIntensity: 1.1 });
    const beacon = srgbMat({ color: 0xc6f02b, emissive: 0xc6f02b, emissiveIntensity: 0.9, roughness: 0.25 });

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 7.2, 8.0, 12), limestone);
    plinth.position.y = 1.0; plinth.castShadow = true; plinth.receiveShadow = true; g.add(plinth);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 3.6, 48, 12), limestone);
    shaft.position.y = 28; shaft.castShadow = true; g.add(shaft);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.68, 45, 2.8), steel);
      fin.position.set(Math.cos(a) * 2.5, 26, Math.sin(a) * 2.5);
      fin.rotation.y = -a;
      fin.castShadow = true;
      g.add(fin);
    }
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(7.8, 5.2, 3.4, 16), steel);
    deck.position.y = 51; g.add(deck);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(7.8, 0.24, 8, 28), beacon);
    ring.rotation.x = Math.PI * 0.5; ring.position.y = 52.6; g.add(ring);
    const cabin = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.4, 4.4, 16), glass);
    cabin.position.y = 54.8; g.add(cabin);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(7.4, 4.2, 16), steel);
    roof.position.y = 59.0; g.add(roof);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.36, 14, 8), steel);
    spire.position.y = 67.2; g.add(spire);
    const topLight = new THREE.Mesh(new THREE.SphereGeometry(0.85, 12, 10), beacon);
    topLight.position.y = 74.2; g.add(topLight);
    g.userData.beaconMat = beacon;
    return g;
  }

  function createPortalLandmark(mats, title, sub, accentHex) {
    // Portal da Serra (3 km) — concreto chanfrado + treliças metálicas + placa nítida
    const g = new THREE.Group();
    const stone = srgbMat({ color: 0x73706a, roughness: 0.90, metalness: 0.04 });
    const steel = mats.metalDark;
    const timber = mats.wood;
    const trim = srgbMat({ color: accentHex, emissive: accentHex, emissiveIntensity: 0.55, roughness: 0.28 });

    [-7.8, 7.8].forEach(x => {
      const ped = new THREE.Mesh(new THREE.BoxGeometry(3.4, 4.2, 3.8), stone);
      ped.position.set(x, 1.3, 0); ped.castShadow = true; ped.receiveShadow = true; g.add(ped);
      const col = new THREE.Mesh(new THREE.BoxGeometry(2.1, 11.8, 2.3), stone);
      col.position.set(x, 8.8, 0); col.castShadow = true; g.add(col);
      // Chanfro / capitel
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.35, 1.3, 4), timber);
      cap.rotation.y = Math.PI * 0.25; cap.position.set(x, 15.2, 0); g.add(cap);
    });

    // Treliça superior metálica
    const topChord = new THREE.Mesh(new THREE.BoxGeometry(21.4, 0.65, 2.6), steel);
    topChord.position.y = 15.4; topChord.castShadow = true; g.add(topChord);
    const botChord = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.65, 2.6), steel);
    botChord.position.y = 13.0; g.add(botChord);
    for (let i = -8; i <= 8; i += 2) {
      const diag = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.9, 0.28), steel);
      diag.position.set(i, 14.2, 1.05);
      diag.rotation.z = (i % 4 === 0) ? 0.56 : -0.56;
      g.add(diag);
      const diagB = diag.clone();
      diagB.position.z = -1.05;
      g.add(diagB);
    }

    const fascia = new THREE.Mesh(new THREE.BoxGeometry(19.0, 2.2, 2.1), timber);
    fascia.position.y = 14.2; g.add(fascia);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(17.8, 0.34, 2.75), trim);
    strip.position.y = 12.65; g.add(strip);

    const signTex = createBannerTexture(title, sub, accentHex, '#111816');
    const signMat = new THREE.MeshBasicMaterial({ map: signTex });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(11.4, 2.85), signMat);
    sign.position.set(0, 14.2, 1.38); g.add(sign);
    const signBack = sign.clone();
    signBack.position.z = -1.38; signBack.rotation.y = Math.PI; g.add(signBack);

    g.userData.beaconMat = trim;
    g.userData._ownedTextures = [signTex];
    return g;
  }

  function createViaductLandmark(mats) {
    // Viaduto da Neblina (5 km) — pilares descendo até o vale real (dropDepth ~15-24m)
    const g = new THREE.Group();
    const concrete = mats.concrete;
    const steel = mats.metalDark;
    const glow = srgbMat({ color: 0x34d399, emissive: 0x34d399, emissiveIntensity: 0.5 });
    const lampGlow = srgbMat({ color: 0xfff5cc, emissive: 0xffd07a, emissiveIntensity: 0.25 });

    // Pilares robustos descendo abaixo da pista até -26m com sapata no vale
    [-8.6, 8.6].forEach(x => {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(2.6, 46, 3.6), concrete);
      pylon.position.set(x, -2.5, 0); pylon.castShadow = true; pylon.receiveShadow = true; g.add(pylon);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.4, 4.2), steel);
      cap.position.set(x, 11.4, 0); g.add(cap);
      const footing = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.2, 5.0), concrete);
      footing.position.set(x, -24.0, 0); g.add(footing);

      // Postes duplos sobre o tabuleiro
      const lp = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.14, 7.0, 6), steel);
      lp.position.set(x * 0.65, 3.5, 0); g.add(lp);
      const lArm = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.12), steel);
      lArm.position.set(x * 0.65, 6.95, 0); g.add(lArm);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), lampGlow);
      bulb.position.set(x * 0.65 + (x > 0 ? -1.1 : 1.1), 6.80, 0); g.add(bulb);
    });

    // Vigas longitudinais bem abaixo do asfalto (evita corte na pista)
    [-3.8, 3.8].forEach(gx => {
      const girder = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.4, 44), concrete);
      girder.position.set(gx, -1.35, 0); g.add(girder);
    });

    // Arco metálico conectado exatamente aos dois pilares (±8.6m)
    const arch = new THREE.Mesh(new THREE.TorusGeometry(8.6, 0.72, 8, 32, Math.PI), steel);
    arch.position.set(0, 11.4, 0); arch.castShadow = true; g.add(arch);
    // Tirantes verticais ligando arco à travessa superior
    [-5.6, -2.8, 0, 2.8, 5.6].forEach(tx => {
      const archY = 11.4 + Math.sqrt(Math.max(0, 8.6 * 8.6 - tx * tx));
      const hTie = Math.max(0.4, 20.0 - archY);
      const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, hTie, 6), steel);
      tie.position.set(tx, archY + hTie * 0.5, 0);
      g.add(tie);
    });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(20.6, 1.6, 3.8), concrete);
    deck.position.set(0, 20.0, 0); g.add(deck);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.36, 4.0), glow);
    rail.position.set(0, 20.95, 0); g.add(rail);

    g.userData.beaconMat = glow;
    g.userData.lampGlowMat = lampGlow;
    return g;
  }

  function createCoastArchLandmark(mats) {
    // Mirante do Atlântico (7 km) — arcos duplos chanfrados e cabos tensionados
    const g = new THREE.Group();
    const white = srgbMat({ color: 0xeef3f7, roughness: 0.36, metalness: 0.20 });
    const steel = srgbMat({ color: 0x264866, roughness: 0.32, metalness: 0.78 });
    const glow = srgbMat({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 0.68 });

    // Fundações profundas abrangendo ambos os arcos (interno r=9.0 e externo r=11.2)
    [-10.1, 10.1].forEach(x => {
      const base = new THREE.Mesh(new THREE.BoxGeometry(5.2, 13.8, 4.2), white);
      base.position.set(x, -5.1, 0); base.receiveShadow = true; base.castShadow = true; g.add(base);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.9, 4.6), steel);
      cap.position.set(x, 1.85, 0); g.add(cap);
    });

    const archOuter = new THREE.Mesh(new THREE.TorusGeometry(11.2, 0.95, 8, 36, Math.PI), white);
    archOuter.position.y = 1.6;
    archOuter.castShadow = true; g.add(archOuter);
    const archInner = new THREE.Mesh(new THREE.TorusGeometry(9.0, 0.48, 8, 32, Math.PI), steel);
    archInner.position.y = 1.6;
    g.add(archInner);

    for (let i = -3; i <= 3; i++) {
      const x = i * 2.55;
      const hOuter = 1.6 + Math.sqrt(Math.max(0, 11.2 * 11.2 - x * x));
      const hBeam = 9.0;
      if (hOuter > hBeam + 0.3) {
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, hOuter - hBeam, 6), steel);
        cable.position.set(x, hBeam + (hOuter - hBeam) * 0.5, 0);
        g.add(cable);
      }
    }

    const signTex = createBannerTexture('LITORAL', 'MIRANTE DO ATLÂNTICO · ORLA', 0x38bdf8, '#0c1a27');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 2.65), new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide }));
    sign.position.set(0, 10.6, 1.25); g.add(sign);
    const signBack = sign.clone();
    signBack.position.z = -1.25; signBack.rotation.y = Math.PI; g.add(signBack);
    const beacon = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.32, 0.85), glow);
    beacon.position.set(0, 9.05, 0); g.add(beacon);

    g.userData.beaconMat = glow;
    g.userData._ownedTextures = [signTex];
    return g;
  }

  function createFinishLighthouseLandmark(mats) {
    // Farol & Chegada (9.8 km) — pórtico com bandeiras animadas e farol com cúpula rotativa
    const g = new THREE.Group();
    const white = srgbMat({ color: 0xf1f3f5, roughness: 0.54 });
    const red = srgbMat({ color: 0xc93b32, roughness: 0.52 });
    const dark = mats.metalDark;
    const glow = srgbMat({ color: 0xc6f02b, emissive: 0xc6f02b, emissiveIntensity: 1.0 });

    [-7.6, 7.6].forEach(x => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(1.5, 11.4, 2.2), dark);
      p.position.set(x, 5.4, 0); p.castShadow = true; g.add(p);
    });
    const crossbar = new THREE.Mesh(new THREE.BoxGeometry(17.8, 2.7, 2.6), dark);
    crossbar.position.set(0, 11.2, 0); g.add(crossbar);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.44, 2.8), glow);
    strip.position.set(0, 9.85, 0); g.add(strip);

    const signTex = createBannerTexture('FAROL DO MIRANTE', 'COSTA ATLÂNTICA · POWERPACE', 0x38bdf8, '#0e161d');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(11.8, 2.95), new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide }));
    sign.position.set(0, 11.2, 1.38); g.add(sign);
    const signBack = sign.clone();
    signBack.position.z = -1.38; signBack.rotation.y = Math.PI; g.add(signBack);

    // Banners animados pendurados nos pilares laterais
    const flags = [];
    const flagMat = srgbMat({ color: 0xc6f02b, emissive: 0x4b5e08, emissiveIntensity: 0.25, side: THREE.DoubleSide, roughness: 0.55 });
    [-6.2, 6.2].forEach((fx, i) => {
      const fMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 3.6, 2, 4), flagMat);
      fMesh.position.set(fx, 7.3, 0.4);
      fMesh.userData.phase = i * 1.7;
      g.add(fMesh);
      flags.push(fMesh);
    });

    // Farol icônico com cúpula emissiva rotativa
    const lx = 21.5;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 6.2, 11.5, 12), white);
    base.position.set(lx, 0.0, -6); base.castShadow = true; base.receiveShadow = true; g.add(base);
    for (let i = 0; i < 4; i++) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(3.8 - i * 0.4, 4.2 - i * 0.4, 7, 12), i % 2 === 0 ? red : white);
      band.position.set(lx, 9.2 + i * 7, -6); band.castShadow = true; g.add(band);
    }
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 2.6, 1.2, 12), dark);
    gallery.position.set(lx, 34.0, -6); g.add(gallery);

    const rotatingHead = new THREE.Group();
    rotatingHead.position.set(lx, 36.6, -6);
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 4.0, 12), glow);
    rotatingHead.add(lantern);

    // Feixes volumétricos discretos do farol rotativo
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff6be, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
    const beamGeo = new THREE.ConeGeometry(4.2, 26, 12, 1, true);
    beamGeo.rotateZ(Math.PI * 0.5);
    const beamA = new THREE.Mesh(beamGeo, beamMat);
    beamA.position.x = 14.5;
    rotatingHead.add(beamA);
    const beamB = new THREE.Mesh(beamGeo, beamMat);
    beamB.rotation.y = Math.PI;
    beamB.position.x = -14.5;
    rotatingHead.add(beamB);
    g.add(rotatingHead);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.85, 3.8, 12), red);
    cap.position.set(lx, 40.4, -6); g.add(cap);

    g.userData.beaconMat = glow;
    g.userData.rotatingHead = rotatingHead;
    g.userData.flags = flags;
    g.userData._ownedTextures = [signTex];
    return g;
  }

  function createCheckerStrip(width) {
    const W = 512, H = 96;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const cols = 16, rows = 3;
    const cw = W / cols, ch = H / rows;
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        ctx.fillStyle = (r + col) % 2 === 0 ? '#f8fafc' : '#111518';
        ctx.fillRect(col * cw, r * ch, cw, ch);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 4;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.72,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width || 8.8, 1.35), mat);
    mesh.rotation.x = -Math.PI * 0.5;
    mesh.position.y = 0.024;
    mesh.receiveShadow = true;
    mesh.userData._ownedTextures = [tex];
    return mesh;
  }

  function createTransitionPortal(mats, fromLabel, toLabel, accentHex, theme) {
    // Portal leve de transição de bioma nos pontos reais de blend (2850 / 6850 / 9850)
    const g = new THREE.Group();
    const isCoast = theme === 'coast';
    const isPark = theme === 'park';
    const primaryMat = isCoast
      ? srgbMat({ color: 0xecf2f7, roughness: 0.36, metalness: 0.18 })
      : isPark
        ? mats.metalDark
        : srgbMat({ color: 0x6f6a61, roughness: 0.88, metalness: 0.04 });
    const secondaryMat = isCoast
      ? srgbMat({ color: 0x1e4a6d, roughness: 0.34, metalness: 0.72 })
      : isPark
        ? srgbMat({ color: 0x3b424c, roughness: 0.38, metalness: 0.65 })
        : mats.wood;
    const glow = srgbMat({ color: accentHex, emissive: accentHex, emissiveIntensity: 0.65, roughness: 0.25 });
    const planterMat = srgbMat({ color: isCoast ? 0xd9cfc0 : 0x5d5a53, roughness: 0.90 });
    const bushMat = srgbMat({ color: isCoast ? 0x3c7d55 : isPark ? 0x457c32 : 0x2f6840, roughness: 0.85 });

    [-7.1, 7.1].forEach((x, idx) => {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.2, 2.3), primaryMat);
      foot.position.set(x, 0.35, 0); foot.castShadow = true; foot.receiveShadow = true; g.add(foot);
      const col = new THREE.Mesh(new THREE.BoxGeometry(1.15, 8.6, 1.25), primaryMat);
      col.position.set(x, 4.9, 0); col.castShadow = true; g.add(col);
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.32, 8.2, 0.32), secondaryMat);
      brace.position.set(x + (idx === 0 ? 0.62 : -0.62), 4.9, 0.56); g.add(brace);

      // Floreira lateral leve com vegetação temática
      const px = x + (idx === 0 ? -1.45 : 1.45);
      const pot = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.7, 1.4), planterMat);
      pot.position.set(px, 0.35, 0.6); pot.receiveShadow = true; g.add(pot);
      const foliage = new THREE.Mesh(new THREE.DodecahedronGeometry(0.68, 0), bushMat);
      foliage.scale.set(1.0, 0.78, 1.0);
      foliage.position.set(px, 1.02, 0.6); g.add(foliage);

      // Luminária temática no topo lateral
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), glow);
      bulb.position.set(x, 9.6, 0); g.add(bulb);
    });

    if (isCoast) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(7.6, 0.42, 8, 28, Math.PI), primaryMat);
      arch.position.set(0, 7.6, 0); g.add(arch);
      [-3.5, 0, 3.5].forEach(cx => {
        const hTop = 7.6 + Math.sqrt(Math.max(0, 7.6 * 7.6 - cx * cx));
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, Math.max(0.3, hTop - 8.6), 6), secondaryMat);
        cable.position.set(cx, 8.6 + (hTop - 8.6) * 0.5, 0); g.add(cable);
      });
    } else if (!isPark) {
      // Treliça rústica serra
      const beamTop = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.52, 1.8), secondaryMat);
      beamTop.position.set(0, 9.6, 0); g.add(beamTop);
      for (let i = -5; i <= 5; i += 2.5) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.5, 0.22), primaryMat);
        strut.position.set(i, 8.8, 0.55); strut.rotation.z = (i % 5 === 0) ? 0.5 : -0.5; g.add(strut);
      }
    }

    const beam = new THREE.Mesh(new THREE.BoxGeometry(15.6, 1.55, 1.45), secondaryMat);
    beam.position.set(0, 8.4, 0); beam.castShadow = true; g.add(beam);
    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.24, 1.62), glow);
    ledStrip.position.set(0, 7.55, 0); g.add(ledStrip);

    const signTex = createBannerTexture(fromLabel + ' → ' + toLabel, 'TRANSIÇÃO DE SETOR · POWERPACE', accentHex, isCoast ? '#0d1a26' : '#111614');
    const signMat = new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide });
    const signFront = new THREE.Mesh(new THREE.PlaneGeometry(10.8, 2.55), signMat);
    signFront.position.set(0, 8.5, 0.84); g.add(signFront);
    const signBack = signFront.clone();
    signBack.position.z = -0.84; signBack.rotation.y = Math.PI; g.add(signBack);

    // Faixa sutil de aviso no asfalto antes do portal
    const stripeMat = srgbMat({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.2,
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
    const roadStripe = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 0.45), stripeMat);
    roadStripe.rotation.x = -Math.PI * 0.5;
    roadStripe.position.set(0, 0.022, 6.0);
    g.add(roadStripe);

    // Bandeiras animadas laterais
    const flags = [];
    const flagMat = srgbMat({ color: accentHex, emissive: accentHex, emissiveIntensity: 0.18, side: THREE.DoubleSide, roughness: 0.55 });
    [-5.95, 5.95].forEach((fx, i) => {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 2.5, 2, 4), flagMat);
      f.position.set(fx, 5.6, 0.35);
      f.userData.phase = i * 1.9 + 0.4;
      g.add(f);
      flags.push(f);
    });

    g.userData.beaconMat = glow;
    g.userData.flags = flags;
    g.userData._ownedTextures = [signTex];
    return g;
  }

  function createStartFinishGate(kind, accentHex) {
    // Pórtico dinâmico de Largada / Chegada (altura >= 6.8 m)
    const isStart = kind === 'start';
    const g = new THREE.Group();
    const steel = srgbMat({ color: 0x1a1f25, roughness: 0.34, metalness: 0.82 });
    const concrete = srgbMat({ color: 0x8f9499, roughness: 0.88, metalness: 0.04 });
    const accent = accentHex || (isStart ? 0xc6f02b : 0xfacc15);
    const glowMat = srgbMat({ color: accent, emissive: accent, emissiveIntensity: 0.85, roughness: 0.22 });

    // Sapatas de concreto + pilares em treliça
    [-6.6, 6.6].forEach(x => {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 1.8), concrete);
      foot.position.set(x, 0.45, 0); foot.castShadow = true; foot.receiveShadow = true; g.add(foot);
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.75, 7.2, 0.85), steel);
      col.position.set(x, 4.0, 0); col.castShadow = true; g.add(col);
      // Detalhes checkered nos pilares
      for (let r = 0; r < 6; r++) {
        const sq = new THREE.Mesh(
          new THREE.BoxGeometry(0.80, 0.55, 0.90),
          srgbMat({ color: r % 2 === 0 ? 0xf8fafc : 0x111518, roughness: 0.6 })
        );
        sq.position.set(x, 1.2 + r * 0.65, 0);
        g.add(sq);
      }
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 6.6, 0.92), glowMat);
      strip.position.set(x + (x < 0 ? 0.36 : -0.36), 4.0, 0);
      g.add(strip);
    });

    // Trave superior + contraventamento diagonal
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(14.6, 0.42, 1.1), steel);
    topBar.position.set(0, 7.95, 0); g.add(topBar);
    const botBar = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.42, 1.1), steel);
    botBar.position.set(0, 6.35, 0); g.add(botBar);
    for (let i = -5; i <= 5; i += 2) {
      const diag = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.85, 0.16), steel);
      diag.position.set(i, 7.15, 0.45);
      diag.rotation.z = (i % 4 === 0) ? 0.62 : -0.62;
      g.add(diag);
    }

    const ledTop = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.20, 1.18), glowMat);
    ledTop.position.set(0, 8.20, 0); g.add(ledTop);
    const ledBot = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.20, 1.18), glowMat);
    ledBot.position.set(0, 6.12, 0); g.add(ledBot);

    const backing = new THREE.Mesh(new THREE.BoxGeometry(7.8, 2.05, 0.32), steel);
    backing.position.set(0, 7.18, 0); g.add(backing);

    const initTex = createBannerTexture(isStart ? 'LARGADA' : 'CHEGADA', isStart ? 'PREPARE-SE' : 'META DA ETAPA', accent, '#0d1115');
    const signMat = new THREE.MeshBasicMaterial({ map: initTex, side: THREE.DoubleSide });
    const signFront = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 1.86), signMat);
    signFront.position.set(0, 7.18, 0.24); g.add(signFront);
    const signBack = signFront.clone();
    signBack.position.z = -0.24; signBack.rotation.y = Math.PI; g.add(signBack);

    // 5 pares de luzes de largada (acendem/apagam em contagem)
    const startLights = [];
    if (isStart) {
      const lampGeo = new THREE.SphereGeometry(0.22, 10, 8);
      for (let i = 0; i < 5; i++) {
        const lx = -2.4 + i * 1.2;
        const lm = srgbMat({ color: 0x331111, emissive: 0xef4444, emissiveIntensity: 0.05, roughness: 0.25 });
        const sFront = new THREE.Mesh(lampGeo, lm);
        sFront.position.set(lx, 5.75, 0.32);
        const sBack = new THREE.Mesh(lampGeo, lm);
        sBack.position.set(lx, 5.75, -0.32);
        g.add(sFront, sBack);
        startLights.push(lm);
      }
    }

    g.userData = {
      kind,
      signMat,
      glowMat,
      startLights,
      lastBannerKey: '',
      _ownedTextures: [initTex]
    };
    return g;
  }

  function createParkHorizonBackdrop() {
    // Anel panorâmico 360° (colinas arborizadas + skyline distante em perspectiva aérea) exclusivo para o Parque / Cidade
    const geo = new THREE.CylinderGeometry(435, 435, 140, 72, 1, true);
    const uniforms = {
      uFogColor: { value: new THREE.Color(0xb8d7f2).convertSRGBToLinear() },
      uSunDir: { value: new THREE.Vector3(115, 78, 52).normalize() },
      uSunColor: { value: new THREE.Color(0xfff2d9).convertSRGBToLinear() },
      uNightFactor: { value: 0 },
      uParkWeight: { value: 1.0 }
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: true,
      fog: false,
      vertexShader: `
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uFogColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uNightFactor;
        uniform float uParkWeight;
        varying vec3 vLocalPos;
        float hHash(float n) {
          return fract(sin(n * 127.1 + 31.7) * 43758.5453123);
        }
        void main() {
          float az = atan(vLocalPos.z, vLocalPos.x);
          float h = vLocalPos.y;

          // Colinas arborizadas contínuas (harmônicos inteiros de az -> costura zero em +/-PI)
          float hillH = 12.5
            + sin(az * 3.0 + 0.4) * 4.6
            + cos(az * 7.0 - 1.1) * 3.1
            + sin(az * 13.0 + 2.3) * 1.8
            + cos(az * 23.0 + 0.7) * 0.9;

          // Blocos de skyline urbano distante entre as colinas
          float az01 = (az + 3.14159265) / 6.28318530;
          float slot = az01 * 56.0;
          float cid = floor(slot);
          float cf = fract(slot);
          float r1 = hHash(cid + 3.0);
          float r2 = hHash(cid + 19.0);
          float inBlock = step(0.16, cf) * step(cf, 0.84) * step(0.32, r1);
          float cityH = inBlock * (18.0 + r2 * 34.0);

          float crest = max(hillH, cityH);
          if (h > crest || uParkWeight <= 0.01) discard;

          vec3 radialDir = normalize(vec3(cos(az), 0.12, sin(az)));
          float sunAlign = clamp(dot(radialDir, normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0);

          // Camada de vegetação das colinas vs blocos urbanos distantes
          bool isCity = (cityH > hillH) && (h > hillH - 1.5);
          vec3 hillBase = mix(vec3(0.06, 0.11, 0.05), vec3(0.12, 0.19, 0.08), sunAlign * 0.65);
          hillBase += uSunColor * (0.04 * sunAlign * (1.0 - uNightFactor));
          float hillTreeTex = sin(az * 84.0) * sin(h * 1.3 + az * 19.0) * 0.02;
          hillBase += vec3(hillTreeTex * 0.5, hillTreeTex, hillTreeTex * 0.3);

          vec3 cityBase = mix(vec3(0.15, 0.19, 0.24), vec3(0.24, 0.28, 0.34), sunAlign * 0.7);
          if (uNightFactor > 0.15 && isCity) {
            float wx = fract(cf * 5.0);
            float wy = fract(h * 0.35);
            float win = step(0.32, wx) * step(wx, 0.68) * step(0.30, wy) * step(wy, 0.70);
            float lit = step(0.62, hHash(cid * 13.0 + floor(h * 0.35)));
            cityBase += vec3(1.0, 0.82, 0.48) * (win * lit * uNightFactor * 0.55);
          }

          vec3 surfCol = isCity ? cityBase : hillBase;
          float hazeMix = isCity ? 0.78 : 0.68;
          // Parte inferior abaixo do horizonte dissolve totalmente na névoa para emendar no terreno
          float lowFade = smoothstep(-6.0, 10.0, h);
          vec3 col = mix(uFogColor, mix(surfCol, uFogColor, hazeMix), lowFade);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <encodings_fragment>
        }
      `
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -5;
    mesh.frustumCulled = false;
    return mesh;
  }

  window.PPWorldProps = {
    PROPS_CONFIG,
    mergeGeos,
    paintVerts,
    srgbMat,
    createMaterialLibrary,
    createUrbanTreeKit,
    createStreetLampKit,
    createBenchKit,
    createDelineatorGeo,
    createSkylineBuildingKit,
    createPineTreeKit,
    createFernGeo,
    createParkLawnGeo,
    createShrubGeo,
    createRockVariations,
    createCliffFormations,
    createForestSoilGeo,
    createBrokenBranchGeo,
    createGuardrailGeo,
    createStoneWallGeo,
    createIronFenceGeo,
    createPalmTreeKit,
    createCoastalLampKit,
    createBoardwalkDeckKit,
    createParkHorizonBackdrop,
    createTowerLandmark,
    createPortalLandmark,
    createViaductLandmark,
    createCoastArchLandmark,
    createFinishLighthouseLandmark,
    createTransitionPortal,
    createStartFinishGate,
    createCheckerStrip
  };
})();
