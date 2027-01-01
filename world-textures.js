/* =====================================================================
   PowerPace — Texturas PBR Procedurais de Alta Resolução (r128)
   Gera mapas de albedo (sRGB), bump e roughness para asfalto desgastado,
   acostamento/calçada, terreno, fachadas arquitetônicas variadas,
   folhagem/grama 3D com recorte alpha, casca, rocha estratificada,
   grelhas de drenagem e atlas de placas rodoviárias.
   ===================================================================== */
(() => {
  'use strict';

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  function configureTex(canvas, isColor, maxAniso, repeatX, repeatY, wrap) {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = wrap || THREE.RepeatWrapping;
    t.wrapT = wrap || THREE.RepeatWrapping;
    if (repeatX || repeatY) t.repeat.set(repeatX || 1, repeatY || 1);
    if (isColor) t.encoding = THREE.sRGBEncoding;
    t.anisotropy = Math.min(8, maxAniso || 4);
    t.needsUpdate = true;
    return t;
  }

  // Preenche RGB nos pixels transparentes (alpha == 0) para eliminar bordas escuras nos mipmaps WebGL
  function bleedAlphaRGB(canvas, passes = 3) {
    const W = canvas.width, H = canvas.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, W, H);
    const d = img.data;
    const tmp = new Uint8ClampedArray(d);
    for (let p = 0; p < passes; p++) {
      let changed = false;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          if (d[i + 3] > 6) continue;
          let r = 0, g = 0, b = 0, cnt = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= H) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              if (nx < 0 || nx >= W) continue;
              const ni = (ny * W + nx) * 4;
              if (d[ni + 3] > 18) {
                r += d[ni]; g += d[ni + 1]; b += d[ni + 2]; cnt++;
              }
            }
          }
          if (cnt > 0) {
            tmp[i] = Math.round(r / cnt);
            tmp[i + 1] = Math.round(g / cnt);
            tmp[i + 2] = Math.round(b / cnt);
            tmp[i + 3] = 0;
            changed = true;
          }
        }
      }
      d.set(tmp);
      if (!changed) break;
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  // Converte mapa de altura (bump canvas) em Normal Map tangente RGB (estilo Unity Standard)
  function buildNormalFromBump(bumpCanvas, strength, maxAniso, repeatX, repeatY) {
    const W = bumpCanvas.width, H = bumpCanvas.height;
    const src = bumpCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const outC = makeCanvas(W, H), octx = outC.getContext('2d');
    const out = octx.createImageData(W, H);
    const od = out.data;
    const sample = (x, y) => src[(((y + H) % H) * W + ((x + W) % W)) * 4] / 255;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const tl = sample(x - 1, y - 1), t = sample(x, y - 1), tr = sample(x + 1, y - 1);
        const l  = sample(x - 1, y),                           r  = sample(x + 1, y);
        const bl = sample(x - 1, y + 1), b = sample(x, y + 1), br = sample(x + 1, y + 1);
        const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
        const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);
        let nx = -dX * strength;
        let ny = -dY * strength;
        let nz = 1.0;
        const inv = 1 / Math.hypot(nx, ny, nz);
        const i = (y * W + x) * 4;
        od[i]     = Math.round((nx * inv * 0.5 + 0.5) * 255);
        od[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
        od[i + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
        od[i + 3] = 255;
      }
    }
    octx.putImageData(out, 0, 0);
    return configureTex(outC, false, maxAniso, repeatX, repeatY);
  }

  function buildAsphalt(maxAniso) {
    const W = 1024, H = 1024;
    const rng = mulberry32(101);
    const cAlb = makeCanvas(W, H), ctx = cAlb.getContext('2d', { willReadFrequently: true });
    const cBmp = makeCanvas(W, H), bctx = cBmp.getContext('2d', { willReadFrequently: true });
    const cRgh = makeCanvas(W, H), rctx = cRgh.getContext('2d');

    // Asfalto mineral neutro (grafite fosco realista) sem reflexo azulado artificial
    ctx.fillStyle = '#2c2d2f';
    ctx.fillRect(0, 0, W, H);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, W, H);
    // Roughness map calibrado na faixa 0.62–0.94 (evita reflexo azulado artificial)
    rctx.fillStyle = '#e2e2e2';
    rctx.fillRect(0, 0, W, H);

    // Manchas sutis de envelhecimento / desgaste mineral neutro
    for (let i = 0; i < 120; i++) {
      const x = rng() * W, y = rng() * H, r = 24 + rng() * 115;
      const tone = 34 + Math.floor(rng() * 26);
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      g.addColorStop(0, `rgba(${tone},${tone + 1},${tone + 1},0.26)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();

      const rv = 164 + Math.floor(rng() * 68);
      const rg = rctx.createRadialGradient(x, y, 2, x, y, r);
      rg.addColorStop(0, `rgba(${rv},${rv},${rv},0.22)`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      rctx.fillStyle = rg;
      rctx.beginPath(); rctx.arc(x, y, r, 0, Math.PI * 2); rctx.fill();
    }

    // Trilhos de desgaste dos pneus fosco-escuros (roughness 0.62–0.94 evita reflexo azul)
    [W * 0.27, W * 0.73].forEach(cx => {
      const g = ctx.createLinearGradient(cx - 125, 0, cx + 125, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, 'rgba(18,19,20,0.36)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - 125, 0, 250, H);

      const rg = rctx.createLinearGradient(cx - 120, 0, cx + 120, 0);
      rg.addColorStop(0, 'rgba(226,226,226,0)');
      rg.addColorStop(0.5, 'rgba(160,160,160,0.84)');
      rg.addColorStop(1, 'rgba(226,226,226,0)');
      rctx.fillStyle = rg;
      rctx.fillRect(cx - 120, 0, 240, H);
    });

    // Agregado mineral denso para micro-relevo fotográfico sob luz diagonal
    const img = ctx.getImageData(0, 0, W, H);
    const bImg = bctx.getImageData(0, 0, W, H);
    const d = img.data, bd = bImg.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rng() - 0.5) * 34;
      const chip = rng() > 0.968 ? 30 : (rng() < 0.024 ? -24 : 0);
      d[i]     = Math.max(0, Math.min(255, d[i] + n + chip));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n + chip));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n + chip));
      const bv = Math.max(0, Math.min(255, 128 + n * 2.1 + chip * 1.5));
      bd[i] = bd[i + 1] = bd[i + 2] = bv;
    }
    ctx.putImageData(img, 0, 0);
    bctx.putImageData(bImg, 0, 0);

    // Fissuras e remendos finos de selante asfáltico (discretos e sem brilho excessivo)
    ctx.lineCap = 'round';
    bctx.lineCap = 'round';
    rctx.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      let x = 90 + rng() * (W - 180), y = rng() * H;
      ctx.strokeStyle = 'rgba(16,17,18,0.62)';
      bctx.strokeStyle = 'rgba(92,92,92,0.52)';
      rctx.strokeStyle = 'rgba(176,176,176,0.72)';
      ctx.lineWidth = 2.4; bctx.lineWidth = 2.8; rctx.lineWidth = 3.0;
      ctx.beginPath(); bctx.beginPath(); rctx.beginPath();
      ctx.moveTo(x, y); bctx.moveTo(x, y); rctx.moveTo(x, y);
      for (let s = 0; s < 12; s++) {
        x += (rng() - 0.5) * 44;
        y += 16 + rng() * 32;
        ctx.lineTo(x, y); bctx.lineTo(x, y); rctx.lineTo(x, y);
      }
      ctx.stroke(); bctx.stroke(); rctx.stroke();
    }

    // Faixa de sarjeta / sombra e poeira natural junto ao meio-fio 3D
    const gL = ctx.createLinearGradient(0, 0, 56, 0);
    gL.addColorStop(0, 'rgba(15,15,15,0.70)');
    gL.addColorStop(0.55, 'rgba(46,42,36,0.28)');
    gL.addColorStop(1, 'rgba(20,20,20,0)');
    ctx.fillStyle = gL; ctx.fillRect(0, 0, 56, H);
    const gR = ctx.createLinearGradient(W, 0, W - 56, 0);
    gR.addColorStop(0, 'rgba(15,15,15,0.70)');
    gR.addColorStop(0.55, 'rgba(46,42,36,0.28)');
    gR.addColorStop(1, 'rgba(20,20,20,0)');
    ctx.fillStyle = gR; ctx.fillRect(W - 56, 0, 56, H);

    // Faixas brancas laterais texturizadas com desgaste de pneu
    ctx.fillStyle = '#d8dad8';
    ctx.fillRect(36, 0, 15, H);
    ctx.fillRect(W - 51, 0, 15, H);
    for (let i = 0; i < 380; i++) {
      ctx.fillStyle = 'rgba(44,45,47,0.56)';
      ctx.fillRect(36 + rng() * 15, rng() * H, 1.5 + rng() * 4, 2 + rng() * 8);
      ctx.fillRect(W - 51 + rng() * 15, rng() * H, 1.5 + rng() * 4, 2 + rng() * 8);
    }

    // Faixa central dupla amarela desgastada deixando o grão do asfalto aparecer
    ctx.fillStyle = '#dca92a';
    const yl = W / 2 - 16;
    const yr = W / 2 + 6;
    ctx.fillRect(yl, 0, 10, H);
    ctx.fillRect(yr, 0, 10, H);
    for (let i = 0; i < 520; i++) {
      ctx.fillStyle = `rgba(44,45,47,${(0.38 + rng() * 0.42).toFixed(2)})`;
      ctx.fillRect(yl + rng() * 10, rng() * H, 1.5 + rng() * 3.5, 1.5 + rng() * 6);
      ctx.fillRect(yr + rng() * 10, rng() * H, 1.5 + rng() * 3.5, 1.5 + rng() * 6);
    }

    rctx.fillStyle = '#d4d4d4';
    rctx.fillRect(36, 0, 15, H);
    rctx.fillRect(W - 51, 0, 15, H);
    rctx.fillRect(yl, 0, 10, H);
    rctx.fillRect(yr, 0, 10, H);

    return {
      map: configureTex(cAlb, true, maxAniso, 1, 1),
      bumpMap: configureTex(cBmp, false, maxAniso, 1, 1),
      normalMap: buildNormalFromBump(cBmp, 2.35, maxAniso, 1, 1),
      roughnessMap: configureTex(cRgh, false, maxAniso, 1, 1)
    };
  }

  function buildTerrainDetail(maxAniso) {
    const W = 1024, H = 1024;
    const rng = mulberry32(202);
    const cAlb = makeCanvas(W, H), ctx = cAlb.getContext('2d', { willReadFrequently: true });
    const cBmp = makeCanvas(W, H), bctx = cBmp.getContext('2d', { willReadFrequently: true });

    // Base neutra levemente clara para preservar saturação das vertexColors (gramado, terra marrom, areia)
    ctx.fillStyle = '#d4d8cf';
    ctx.fillRect(0, 0, W, H);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, W, H);

    // Manchas orgânicas de tufos, umidade e solo fértil
    for (let i = 0; i < 820; i++) {
      const x = rng() * W, y = rng() * H, r = 10 + rng() * 44;
      const dark = rng() < 0.52;
      const shade = dark ? 148 + Math.floor(rng() * 38) : 210 + Math.floor(rng() * 38);
      const g = ctx.createRadialGradient(x, y, 1, x, y, r);
      g.addColorStop(0, `rgba(${shade},${shade + 2},${shade - 6},0.34)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();

      const bs = dark ? 68 + Math.floor(rng() * 38) : 168 + Math.floor(rng() * 52);
      const bg = bctx.createRadialGradient(x, y, 1, x, y, r);
      bg.addColorStop(0, `rgba(${bs},${bs},${bs},0.48)`);
      bg.addColorStop(1, 'rgba(0,0,0,0)');
      bctx.fillStyle = bg;
      bctx.beginPath(); bctx.arc(x, y, r, 0, Math.PI * 2); bctx.fill();
    }

    // Lâminas curtas e microgrãos orgânicos (aspecto de gramado real + solo florestal)
    for (let i = 0; i < 2400; i++) {
      const x = rng() * W, y = rng() * H;
      const len = 4 + rng() * 10;
      const ang = (rng() - 0.5) * Math.PI * 2;
      const v = 160 + Math.floor(rng() * 85);
      ctx.strokeStyle = `rgba(${v - 4},${v + 4},${v - 10},0.36)`;
      ctx.lineWidth = 1.6 + rng() * 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();

      const bv = 140 + Math.floor(rng() * 90);
      bctx.strokeStyle = `rgba(${bv},${bv},${bv},0.42)`;
      bctx.lineWidth = 1.6;
      bctx.beginPath();
      bctx.moveTo(x, y);
      bctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      bctx.stroke();
    }

    const img = ctx.getImageData(0, 0, W, H);
    const bImg = bctx.getImageData(0, 0, W, H);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rng() - 0.5) * 26;
      img.data[i]     = Math.max(0, Math.min(255, img.data[i] + n));
      img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + n));
      img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + n));
      bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = Math.max(0, Math.min(255, bImg.data[i] + n * 1.9));
    }
    ctx.putImageData(img, 0, 0);
    bctx.putImageData(bImg, 0, 0);

    return {
      map: configureTex(cAlb, true, maxAniso, 1, 1),
      bumpMap: configureTex(cBmp, false, maxAniso, 1, 1),
      normalMap: buildNormalFromBump(cBmp, 2.0, maxAniso, 1, 1)
    };
  }

  function buildBuildingVariant(maxAniso, style) {
    // style: 'modern' (vidro/concreto) ou 'classic' (alvenaria/pedra)
    const W = 512, H = 1024;
    const rng = mulberry32(style === 'modern' ? 303 : 607);
    const cAlb = makeCanvas(W, H), ctx = cAlb.getContext('2d');
    const cEmi = makeCanvas(W, H), ectx = cEmi.getContext('2d');
    const cRgh = makeCanvas(W, H), rctx = cRgh.getContext('2d');
    const cBmp = makeCanvas(W, H), bctx = cBmp.getContext('2d');

    const wallBg = style === 'modern' ? '#cfd5dc' : '#c8b6a3';
    ctx.fillStyle = wallBg;
    ctx.fillRect(0, 0, W, H);
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, W, H);
    rctx.fillStyle = '#d8d8d8';
    rctx.fillRect(0, 0, W, H);
    bctx.fillStyle = '#8a8a8a';
    bctx.fillRect(0, 0, W, H);

    // Topo/laje de cobertura em v < 0.08 (y > roofCut no canvas)
    const roofCut = Math.floor(H * 0.92);
    ctx.fillStyle = '#7b8087';
    ctx.fillRect(0, roofCut, W, H - roofCut);
    for (let i = 0; i < 400; i++) {
      const gx = rng() * W, gy = roofCut + rng() * (H - roofCut);
      const gv = 95 + Math.floor(rng() * 45);
      ctx.fillStyle = `rgb(${gv},${gv},${gv})`;
      ctx.fillRect(gx, gy, 4, 4);
    }

    // Textura sutil de tijolo ou painel pré-moldado
    const facadeH = roofCut;
    if (style === 'classic') {
      for (let y = 0; y < facadeH; y += 10) {
        ctx.fillStyle = y % 20 === 0 ? 'rgba(110,75,52,0.14)' : 'rgba(255,245,230,0.08)';
        ctx.fillRect(0, y, W, 2);
        bctx.fillStyle = '#787878';
        bctx.fillRect(0, y, W, 2);
      }
    }

    // Frisos horizontais de laje/cornija nos andares
    const rows = 14;
    const cols = style === 'modern' ? 7 : 6;
    const floorH = facadeH / rows;
    for (let r = 0; r < rows; r++) {
      const fy = r * floorH;
      ctx.fillStyle = style === 'modern' ? 'rgba(30,38,48,0.16)' : 'rgba(72,58,46,0.18)';
      ctx.fillRect(0, fy, W, 6);
      bctx.fillStyle = '#b8b8b8';
      bctx.fillRect(0, fy, W, 5);
    }

    // Térreo comercial (última linha perto do chão: r === rows - 1)
    const padX = style === 'modern' ? 12 : 16;
    const padY = 14;
    const ww = (W - padX * (cols + 1)) / cols;
    const wh = floorH - padY * 1.4;

    for (let r = 0; r < rows; r++) {
      const isGround = r === rows - 1;
      for (let c = 0; c < cols; c++) {
        const x = padX + c * (ww + padX);
        const y = r * floorH + padY * 0.7;
        const winH = isGround ? floorH * 0.76 : wh;

        // Moldura profunda
        ctx.fillStyle = style === 'modern' ? '#49525d' : '#65594e';
        ctx.fillRect(x - 2, y - 2, ww + 4, winH + 4);
        bctx.fillStyle = '#505050';
        bctx.fillRect(x, y, ww, winH);

        // Vidro com gradiente de reflexão do céu + variação de cortina/interior
        const dark = style === 'modern' ? 36 + Math.floor(rng() * 28) : 30 + Math.floor(rng() * 22);
        ctx.fillStyle = `rgb(${dark},${dark + 16},${dark + 32})`;
        ctx.fillRect(x, y, ww, winH);
        ctx.fillStyle = style === 'modern' ? 'rgba(175,215,248,0.34)' : 'rgba(165,200,232,0.22)';
        ctx.fillRect(x + 2, y + 2, ww - 4, winH * 0.44);

        // Montante central
        ctx.fillStyle = 'rgba(28,32,38,0.55)';
        ctx.fillRect(x + ww * 0.48, y, 2.5, winH);

        // Vidro mais reflexivo no roughnessMap
        rctx.fillStyle = style === 'modern' ? '#3a3a3a' : '#585858';
        rctx.fillRect(x, y, ww, winH);

        // Peitoril / pingadeira
        ctx.fillStyle = 'rgba(240,240,235,0.45)';
        ctx.fillRect(x - 2, y + winH, ww + 4, 3);

        // Iluminação interna noturna
        if (rng() < (isGround ? 0.62 : 0.34)) {
          const warm = rng() < 0.78;
          ectx.fillStyle = warm
            ? `rgb(255,${202 + Math.floor(rng() * 28)},${128 + Math.floor(rng() * 38)})`
            : 'rgb(198,228,255)';
          ectx.fillRect(x + 2, y + 2, ww - 4, winH - 4);
        }
      }
    }

    return {
      map: configureTex(cAlb, true, maxAniso, 1, 1),
      emissiveMap: configureTex(cEmi, true, maxAniso, 1, 1),
      roughnessMap: configureTex(cRgh, false, maxAniso, 1, 1),
      bumpMap: configureTex(cBmp, false, maxAniso, 1, 1)
    };
  }

  function buildFoliageCluster(maxAniso) {
    // Textura RGBA botânica com ramos lenhosos e folhas ovais pontiagudas com nervuras e iluminação volumétrica
    const S = 512;
    const rng = mulberry32(414);
    const c = makeCanvas(S, S), ctx = c.getContext('2d');
    const cb = makeCanvas(S, S), bctx = cb.getContext('2d');

    ctx.clearRect(0, 0, S, S);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, S, S);

    // Sistema de galhos e râmulos lenhosos partindo do interior para as bordas
    ctx.lineCap = 'round';
    bctx.lineCap = 'round';
    const mainBranches = 18;
    for (let b = 0; b < mainBranches; b++) {
      const a = (b / mainBranches) * Math.PI * 2 + (rng() - 0.5) * 0.35;
      const rInner = 20 + rng() * 35;
      const rOuter = 110 + rng() * 115;
      const x0 = S * 0.5 + Math.cos(a) * rInner;
      const y0 = S * 0.5 + Math.sin(a) * rInner;
      const x1 = S * 0.5 + Math.cos(a) * rOuter;
      const y1 = S * 0.5 + Math.sin(a) * rOuter;

      ctx.strokeStyle = '#23180f';
      ctx.lineWidth = 3.6 + rng() * 3.2;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();

      bctx.strokeStyle = '#353535';
      bctx.lineWidth = 3.2;
      bctx.beginPath(); bctx.moveTo(x0, y0); bctx.lineTo(x1, y1); bctx.stroke();

      // Galhos secundários
      for (let s = 0; s < 3; s++) {
        const t = 0.4 + s * 0.22;
        const sx = x0 + (x1 - x0) * t;
        const sy = y0 + (y1 - y0) * t;
        const sa = a + (s % 2 === 0 ? 0.55 : -0.55) + (rng() - 0.5) * 0.25;
        const slen = 28 + rng() * 42;
        ctx.strokeStyle = '#2d2015';
        ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(sa) * slen, sy + Math.sin(sa) * slen); ctx.stroke();
      }
    }

    // Folhagem botânica realista densa: verde-musgo profundo, oliva e pontas quentes ao sol
    for (let i = 0; i < 760; i++) {
      const ang = rng() * Math.PI * 2;
      const normDist = Math.pow(rng(), 0.64);
      const dist = normDist * (S * 0.46);
      const cx = S * 0.5 + Math.cos(ang) * dist;
      const cy = S * 0.5 + Math.sin(ang) * dist;

      const leafAngle = ang + (rng() - 0.5) * 1.45;
      const leafLen = 16 + rng() * 19;
      const leafW = 8 + rng() * 8.5;

      const sunFacing = Math.cos(ang + 0.65);
      const depthFactor = 0.32 + 0.68 * normDist;
      const huePick = rng();
      let red, green, blue;
      if (huePick < 0.34) {
        // Verde-musgo profundo (interior sombreado natural)
        red = Math.round(22 + depthFactor * 24);
        green = Math.round(46 + depthFactor * 44);
        blue = Math.round(14 + depthFactor * 14);
      } else if (huePick < 0.72) {
        // Verde-oliva rico natural
        red = Math.round(48 + depthFactor * 46 + Math.max(0, sunFacing) * 22);
        green = Math.round(80 + depthFactor * 70 + Math.max(0, sunFacing) * 24);
        blue = Math.round(22 + depthFactor * 18);
      } else {
        // Pontas ensolaradas quentes (verde-amarelado translúcido)
        red = Math.round(92 + depthFactor * 56 + Math.max(0, sunFacing) * 28);
        green = Math.round(126 + depthFactor * 68 + Math.max(0, sunFacing) * 22);
        blue = Math.round(30 + depthFactor * 22);
      }

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(leafAngle);

      ctx.fillStyle = `rgb(${Math.min(255, red + 16)},${Math.min(255, green + 18)},${Math.min(255, blue + 8)})`;
      ctx.beginPath();
      ctx.moveTo(-leafLen * 0.5, 0);
      ctx.quadraticCurveTo(0, -leafW * 0.92, leafLen * 0.5, 0);
      ctx.lineTo(-leafLen * 0.5, 0);
      ctx.fill();

      ctx.fillStyle = `rgb(${red},${green},${blue})`;
      ctx.beginPath();
      ctx.moveTo(-leafLen * 0.5, 0);
      ctx.quadraticCurveTo(0, leafW * 0.85, leafLen * 0.5, 0);
      ctx.lineTo(-leafLen * 0.5, 0);
      ctx.fill();

      ctx.strokeStyle = 'rgba(20,38,14,0.36)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(-leafLen * 0.45, 0);
      ctx.lineTo(leafLen * 0.45, 0);
      ctx.stroke();

      ctx.restore();

      const bv = Math.max(60, Math.min(240, Math.floor(100 + depthFactor * 100 + sunFacing * 30)));
      bctx.save();
      bctx.translate(cx, cy);
      bctx.rotate(leafAngle);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.beginPath();
      bctx.ellipse(0, 0, leafLen * 0.48, leafW * 0.75, 0, 0, Math.PI * 2);
      bctx.fill();
      bctx.restore();
    }

    bleedAlphaRGB(c, 4);
    return {
      map: configureTex(c, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping),
      bumpMap: configureTex(cb, false, maxAniso, 1, 1, THREE.ClampToEdgeWrapping)
    };
  }

  function buildGrassTuft(maxAniso) {
    // Tufo botânico de grama silvestre com lâminas curvas, degradê de sombra e pendões florais
    const W = 256, H = 256;
    const rng = mulberry32(515);
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, W, H);

    // Lâminas de capim com curvatura orgânica e espessura afinando até a ponta
    const blades = 28;
    for (let i = 0; i < blades; i++) {
      const bx = 28 + (i / (blades - 1)) * (W - 56) + (rng() - 0.5) * 12;
      const lean = (i / (blades - 1) - 0.5) * 78 + (rng() - 0.5) * 44;
      const tipX = Math.max(10, Math.min(W - 10, bx + lean));
      const tipY = 22 + rng() * 118;
      const baseW = 3.6 + rng() * 3.8;
      const midCtrlX = (bx + tipX) * 0.5 + (rng() - 0.5) * 16;
      const midCtrlY = (H + tipY) * 0.48;

      const grad = ctx.createLinearGradient(bx, H, tipX, tipY);
      const tone = 0.88 + rng() * 0.22;
      // Base verde-bosque escura, meio clorofila natural, ponta banhada de sol
      grad.addColorStop(0, `rgb(${Math.round(26 * tone)},${Math.round(52 * tone)},${Math.round(18 * tone)})`);
      grad.addColorStop(0.48, `rgb(${Math.round(62 * tone)},${Math.round(112 * tone)},${Math.round(38 * tone)})`);
      grad.addColorStop(1, `rgb(${Math.round(135 * tone)},${Math.round(168 * tone)},${Math.round(68 * tone)})`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(bx - baseW * 0.5, H);
      ctx.quadraticCurveTo(midCtrlX - 2.5, midCtrlY, tipX, tipY);
      ctx.quadraticCurveTo(midCtrlX + 2.5, midCtrlY, bx + baseW * 0.5, H);
      ctx.closePath();
      ctx.fill();
    }

    // 4 pendões florais silvestres (sementes de festuca douradas)
    for (let s = 0; s < 4; s++) {
      const sx = 45 + rng() * (W - 90);
      const sLean = (rng() - 0.5) * 35;
      const sTipX = sx + sLean;
      const sTipY = 12 + rng() * 35;

      ctx.strokeStyle = 'rgba(102,125,52,0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(sx, H);
      ctx.quadraticCurveTo((sx + sTipX) * 0.5, (H + sTipY) * 0.5, sTipX, sTipY);
      ctx.stroke();

      // Grãos na espiguilha
      for (let g = 0; g < 7; g++) {
        const gt = g / 6;
        const gx = sTipX - sLean * (1 - gt) * 0.35 + (g % 2 === 0 ? 3 : -3);
        const gy = sTipY + gt * 32;
        ctx.fillStyle = '#d4be52';
        ctx.beginPath();
        ctx.ellipse(gx, gy, 1.8, 3.2, (g % 2 === 0 ? 0.45 : -0.45), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    bleedAlphaRGB(c, 3);
    return configureTex(c, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping);
  }

  function buildParkLawnTex(maxAniso) {
    // Faixa densa e contínua de gramado 3D (512x256) com sub-camada fechada + lâminas altas curvas
    const W = 512, H = 256;
    const rng = mulberry32(552);
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, W, H);

    // 1) Sub-camada fechada de lâminas curtas entrelaçadas para eliminar frestas no pé da grama
    const underCount = 130;
    for (let i = 0; i < underCount; i++) {
      const bx = (i / underCount) * W + (rng() - 0.5) * 8;
      const lean = (rng() - 0.5) * 38;
      const tipX = bx + lean;
      const tipY = H * (0.36 + rng() * 0.26);
      const baseW = 8.0 + rng() * 6.0;
      const midCtrlX = (bx + tipX) * 0.5 + (rng() - 0.5) * 14;
      const midCtrlY = (H + tipY) * 0.52;
      const tone = 0.84 + rng() * 0.22;

      const drawUnder = ox => {
        const grad = ctx.createLinearGradient(bx + ox, H, tipX + ox, tipY);
        grad.addColorStop(0, `rgb(${Math.round(32 * tone)},${Math.round(62 * tone)},${Math.round(18 * tone)})`);
        grad.addColorStop(1, `rgb(${Math.round(74 * tone)},${Math.round(122 * tone)},${Math.round(36 * tone)})`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(bx + ox - baseW * 0.5, H);
        ctx.quadraticCurveTo(midCtrlX + ox - 3.0, midCtrlY, tipX + ox, tipY);
        ctx.quadraticCurveTo(midCtrlX + ox + 3.0, midCtrlY, bx + ox + baseW * 0.5, H);
        ctx.closePath();
        ctx.fill();
      };
      drawUnder(0);
      if (bx < 42) drawUnder(W);
      if (bx > W - 42) drawUnder(-W);
    }

    // 2) Camada principal com 220 lâminas curvas exuberantes em verde vivo + pontas douradas sutis
    const count = 220;
    for (let i = 0; i < count; i++) {
      const bx = (i / count) * W + (rng() - 0.5) * 5;
      const lean = (rng() - 0.5) * 42;
      const tipX = bx + lean;
      const tipY = 8 + rng() * (H * 0.38);
      const baseW = 5.8 + rng() * 4.8;
      const midCtrlX = (bx + tipX) * 0.5 + (rng() - 0.5) * 15;
      const midCtrlY = (H + tipY) * 0.48;
      const dry = rng() < 0.08;
      const tone = 0.88 + rng() * 0.24;

      const drawBlade = ox => {
        const grad = ctx.createLinearGradient(bx + ox, H, tipX + ox, tipY);
        if (dry) {
          grad.addColorStop(0, `rgb(${Math.round(48 * tone)},${Math.round(62 * tone)},${Math.round(22 * tone)})`);
          grad.addColorStop(0.55, `rgb(${Math.round(108 * tone)},${Math.round(122 * tone)},${Math.round(46 * tone)})`);
          grad.addColorStop(1, `rgb(${Math.round(158 * tone)},${Math.round(156 * tone)},${Math.round(72 * tone)})`);
        } else {
          grad.addColorStop(0, `rgb(${Math.round(32 * tone)},${Math.round(66 * tone)},${Math.round(20 * tone)})`);
          grad.addColorStop(0.42, `rgb(${Math.round(74 * tone)},${Math.round(130 * tone)},${Math.round(40 * tone)})`);
          grad.addColorStop(1, `rgb(${Math.round(142 * tone)},${Math.round(188 * tone)},${Math.round(66 * tone)})`);
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(bx + ox - baseW * 0.5, H);
        ctx.quadraticCurveTo(midCtrlX + ox - 2.3, midCtrlY, tipX + ox, tipY);
        ctx.quadraticCurveTo(midCtrlX + ox + 2.3, midCtrlY, bx + ox + baseW * 0.5, H);
        ctx.closePath();
        ctx.fill();
      };

      drawBlade(0);
      if (bx < 44) drawBlade(W);
      if (bx > W - 44) drawBlade(-W);
    }

    bleedAlphaRGB(c, 3);
    const tex = configureTex(c, true, maxAniso, 2, 1, THREE.RepeatWrapping);
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  function buildPineBough(maxAniso) {
    // Ramo de pinheiro/abeto plumoso com agulhas finas (verde-pinheiro profundo no interior -> musgo luminoso nas pontas + galhos marrons)
    const S = 512;
    const rng = mulberry32(626);
    const c = makeCanvas(S, S), ctx = c.getContext('2d');
    const cb = makeCanvas(S, S), bctx = cb.getContext('2d');
    ctx.clearRect(0, 0, S, S);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, S, S);

    ctx.lineCap = 'round';
    // Eixo central lenhoso visível (base y=S -> ponta y=18)
    ctx.strokeStyle = '#4a301a';
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.moveTo(S * 0.5, S);
    ctx.lineTo(S * 0.5, 18);
    ctx.stroke();

    function drawNeedleSpray(x0, y0, x1, y1, sprayWidth, depth) {
      const dx = x1 - x0, dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const count = Math.max(15, Math.floor(len * 0.30));
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const bx = x0 + dx * t;
        const by = y0 + dy * t;
        [-1, 1].forEach(side => {
          for (let sub = 0; sub < 2; sub++) {
            const nLen = sprayWidth * (0.46 + rng() * 0.72) * (1 - 0.34 * t);
            const nAng = ang + side * (0.46 + rng() * 0.64);
            const tx = bx + Math.cos(nAng) * nLen;
            const ty = by + Math.sin(nAng) * nLen;
            const lit = Math.max(0, Math.min(1, depth * 0.42 + t * 0.48 + (sub === 1 ? 0.18 : -0.05) + (rng() - 0.5) * 0.22));
            const r = Math.round(34 + lit * 78);
            const g = Math.round(66 + lit * 102);
            const b = Math.round(26 + lit * 38);
            ctx.strokeStyle = `rgb(${r},${g},${b})`;
            ctx.lineWidth = 2.5 + rng() * 2.1;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(tx, ty);
            ctx.stroke();

            const bv = Math.max(70, Math.min(240, Math.round(110 + lit * 120)));
            bctx.strokeStyle = `rgb(${bv},${bv},${bv})`;
            bctx.lineWidth = 2.5;
            bctx.beginPath();
            bctx.moveTo(bx, by);
            bctx.lineTo(tx, ty);
            ctx.stroke();
          }
        });
      }
    }

    // 14 pares de sub-ramos cônicos com frestas naturais para filtragem de luz
    const pairs = 14;
    for (let p = 0; p < pairs; p++) {
      const t = p / (pairs - 1);
      const yBase = S * 0.95 - t * (S * 0.85);
      const env = Math.pow(1 - t, 0.72) * 0.86 + 0.12 * (1 - t * 0.5);
      const reach = (S * 0.09 + env * S * 0.37) * (0.82 + rng() * 0.32);
      [-1, 1].forEach(side => {
        const yTip = yBase - reach * (0.38 + rng() * 0.22);
        const xTip = S * 0.5 + side * reach;
        ctx.strokeStyle = '#5a3d22';
        ctx.lineWidth = 4.2 * (1 - t * 0.52);
        ctx.beginPath();
        ctx.moveTo(S * 0.5, yBase);
        ctx.lineTo(xTip, yTip);
        ctx.stroke();
        drawNeedleSpray(S * 0.5, yBase, xTip, yTip, 17 + env * 14, t);
      });
    }

    // Eixo central e ponteiro apical cheio
    drawNeedleSpray(S * 0.5, S * 0.97, S * 0.5, S * 0.04, 26, 0.82);

    bleedAlphaRGB(c, 4);
    return {
      map: configureTex(c, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping),
      bumpMap: configureTex(cb, false, maxAniso, 1, 1, THREE.ClampToEdgeWrapping)
    };
  }

  function buildFernTex(maxAniso) {
    // Samambaias silvestres de floresta com frondes pinadas recortadas (alpha-cutout)
    const S = 256;
    const rng = mulberry32(742);
    const c = makeCanvas(S, S), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);

    const fronds = [
      { bx: S * 0.50, tipX: S * 0.14, tipY: S * 0.24, bend: -22 },
      { bx: S * 0.50, tipX: S * 0.33, tipY: S * 0.10, bend: -10 },
      { bx: S * 0.50, tipX: S * 0.50, tipY: S * 0.06, bend: 4 },
      { bx: S * 0.50, tipX: S * 0.69, tipY: S * 0.11, bend: 12 },
      { bx: S * 0.50, tipX: S * 0.87, tipY: S * 0.26, bend: 24 }
    ];

    fronds.forEach((fr, fi) => {
      const ctrlX = (fr.bx + fr.tipX) * 0.5 + fr.bend;
      const ctrlY = (S + fr.tipY) * 0.44;
      ctx.strokeStyle = '#3b5724';
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.moveTo(fr.bx, S);
      ctx.quadraticCurveTo(ctrlX, ctrlY, fr.tipX, fr.tipY);
      ctx.stroke();

      const steps = 20;
      for (let i = 2; i < steps; i++) {
        const t = i / steps;
        const it = 1 - t;
        const px = it * it * fr.bx + 2 * it * t * ctrlX + t * t * fr.tipX;
        const py = it * it * S + 2 * it * t * ctrlY + t * t * fr.tipY;
        const tx = 2 * it * (ctrlX - fr.bx) + 2 * t * (fr.tipX - ctrlX);
        const ty = 2 * it * (ctrlY - S) + 2 * t * (fr.tipY - ctrlY);
        const ang = Math.atan2(ty, tx);
        const env = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.94);
        const pinLen = (14 + env * 22) * (fi === 2 ? 1.08 : 0.96);

        [-1, 1].forEach(side => {
          const pa = ang + side * (1.16 + (rng() - 0.5) * 0.14);
          const lx = px + Math.cos(pa) * pinLen;
          const ly = py + Math.sin(pa) * pinLen;
          const lit = t * 0.65 + (fi % 2) * 0.12 + (rng() - 0.5) * 0.16;
          const r = Math.round(44 + lit * 66);
          const g = Math.round(84 + lit * 88);
          const b = Math.round(24 + lit * 32);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.beginPath();
          ctx.moveTo(px - Math.cos(ang) * 2.5, py - Math.sin(ang) * 2.5);
          ctx.quadraticCurveTo((px + lx) * 0.5 + Math.cos(ang) * 3.8, (py + ly) * 0.5 + Math.sin(ang) * 3.8, lx, ly);
          ctx.quadraticCurveTo((px + lx) * 0.5 - Math.cos(ang) * 2.6, (py + ly) * 0.5 - Math.sin(ang) * 2.6, px + Math.cos(ang) * 2.5, py + Math.sin(ang) * 2.5);
          ctx.fill();
        });
      }
    });

    bleedAlphaRGB(c, 3);
    return configureTex(c, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping);
  }

  function buildGuardrailTex(maxAniso) {
    // Aço galvanizado perfilado W-beam com vinco duplo horizontal
    const W = 256, H = 128;
    const rng = mulberry32(944);
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    const cb = makeCanvas(W, H), bctx = cb.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0.00, '#c6ccd2');
    grad.addColorStop(0.18, '#edf0f4');
    grad.addColorStop(0.35, '#9ea5ad');
    grad.addColorStop(0.50, '#727982');
    grad.addColorStop(0.65, '#a4abb3');
    grad.addColorStop(0.84, '#e6eaee');
    grad.addColorStop(1.00, '#8d949c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const bgrad = bctx.createLinearGradient(0, 0, 0, H);
    bgrad.addColorStop(0.00, '#909090');
    bgrad.addColorStop(0.20, '#e8e8e8');
    bgrad.addColorStop(0.50, '#363636');
    bgrad.addColorStop(0.80, '#e8e8e8');
    bgrad.addColorStop(1.00, '#888888');
    bctx.fillStyle = bgrad;
    bctx.fillRect(0, 0, W, H);

    for (let i = 0; i < 420; i++) {
      const x = rng() * W, y = rng() * H, w = 8 + rng() * 26;
      const v = 135 + Math.floor(rng() * 80);
      ctx.fillStyle = `rgba(${v},${v},${v},0.08)`;
      ctx.fillRect(x, y, w, 1.5);
    }
    ctx.fillStyle = 'rgba(40,44,50,0.42)';
    ctx.fillRect(W - 4, 0, 4, H);
    bctx.fillStyle = '#303030';
    bctx.fillRect(W - 4, 0, 4, H);

    return {
      map: configureTex(c, true, maxAniso, 1, 1),
      bumpMap: configureTex(cb, false, maxAniso, 1, 1)
    };
  }

  function buildPalmFrond(maxAniso) {
    // Fronda tropical de coqueiro/palmeira com ráquis lenhoso e folíolos arqueados verde-vivos banhados de sol
    const W = 256, H = 512;
    const rng = mulberry32(737);
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    const cb = makeCanvas(W, H), bctx = cb.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, W, H);

    // Ráquis central lenhoso-esverdeado (v=0 base da copa em y=H, v=1 ponta em y=0)
    const rg = ctx.createLinearGradient(0, H, 0, 0);
    rg.addColorStop(0, '#5a6b2e');
    rg.addColorStop(0.5, '#7d9e3c');
    rg.addColorStop(1, '#a6c854');
    ctx.strokeStyle = rg;
    ctx.lineWidth = 15;
    ctx.beginPath(); ctx.moveTo(W * 0.5, H); ctx.lineTo(W * 0.5, 10); ctx.stroke();

    const pairs = 25;
    for (let i = 0; i < pairs; i++) {
      const t = i / (pairs - 1); // 0 = base, 1 = ponta
      const y = H - 18 - t * (H - 36);
      const env = Math.sin(Math.pow(t, 0.68) * Math.PI * 0.95);
      const span = 30 + env * (W * 0.43);
      [-1, 1].forEach(side => {
        const tipX = W * 0.5 + side * span;
        const tipY = y - 15 - (1 - t) * 18 + (rng() - 0.5) * 5;
        const tone = 0.92 + rng() * 0.22;
        const lg = ctx.createLinearGradient(W * 0.5, y, tipX, tipY);
        // Verde-tropical exuberante: base clorofila rica -> meio esmeralda viva -> ponta dourada pelo sol da praia
        lg.addColorStop(0, `rgb(${Math.round(48 * tone)},${Math.round(116 * tone)},${Math.round(26 * tone)})`);
        lg.addColorStop(0.50, `rgb(${Math.round(88 * tone)},${Math.round(170 * tone)},${Math.round(42 * tone)})`);
        lg.addColorStop(0.82, `rgb(${Math.round(142 * tone)},${Math.round(210 * tone)},${Math.round(60 * tone)})`);
        lg.addColorStop(1, `rgb(${Math.round(190 * tone)},${Math.round(232 * tone)},${Math.round(92 * tone)})`);
        ctx.fillStyle = lg;
        // Folíolo mais largo e cheio para não sumir no alphaTest à distância
        ctx.beginPath();
        ctx.moveTo(W * 0.5, y + 11);
        ctx.quadraticCurveTo(W * 0.5 + side * span * 0.48, y - 17, tipX, tipY);
        ctx.quadraticCurveTo(W * 0.5 + side * span * 0.58, y + 9, W * 0.5, y - 9);
        ctx.closePath();
        ctx.fill();

        bctx.fillStyle = '#d6d6d6';
        bctx.beginPath();
        bctx.moveTo(W * 0.5, y + 7);
        bctx.lineTo(tipX, tipY);
        bctx.lineTo(W * 0.5, y - 7);
        bctx.closePath();
        bctx.fill();
      });
    }

    bleedAlphaRGB(c, 3);
    return {
      map: configureTex(c, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping),
      bumpMap: configureTex(cb, false, maxAniso, 1, 1, THREE.ClampToEdgeWrapping)
    };
  }

  function buildPalmBark(maxAniso) {
    // Casca anelada e fibrosa de palmeira/coqueiro costeiro (tom marrom-acinzentado claro com anéis foliculares)
    const W = 512, H = 512;
    const rng = mulberry32(631);
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    const cb = makeCanvas(W, H), bctx = cb.getContext('2d');

    // Fundo marrom-acinzentado quente claro
    ctx.fillStyle = '#b0a090';
    ctx.fillRect(0, 0, W, H);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, W, H);

    // Micro-fibras verticais finas do estipe
    for (let i = 0; i < 480; i++) {
      let x = rng() * W;
      const w = 1.2 + rng() * 3.2;
      const dark = rng() < 0.52;
      ctx.strokeStyle = dark ? 'rgba(78,66,54,0.36)' : 'rgba(215,202,188,0.38)';
      ctx.lineWidth = w;
      bctx.strokeStyle = dark ? 'rgba(42,42,42,0.32)' : 'rgba(210,210,210,0.34)';
      bctx.lineWidth = w;
      ctx.beginPath(); bctx.beginPath();
      ctx.moveTo(x, 0); bctx.moveTo(x, 0);
      for (let y = 32; y <= H; y += 32) {
        x += (rng() - 0.5) * 6;
        ctx.lineTo(x, y); bctx.lineTo(x, y);
      }
      ctx.stroke(); bctx.stroke();
    }

    // Cicatrizes anelares horizontais proeminentes (folhas caídas) a cada 24-32px
    for (let y = 14; y < H; y += 26) {
      const yOff = y + (rng() - 0.5) * 4;
      const ringThick = 4.5 + rng() * 3.0;

      // Sulco inferior escuro
      ctx.fillStyle = 'rgba(56,44,34,0.58)';
      ctx.fillRect(0, yOff, W, ringThick);
      bctx.fillStyle = 'rgba(32,32,32,0.72)';
      bctx.fillRect(0, yOff, W, ringThick);

      // Crista superior iluminada clara do anel
      ctx.fillStyle = 'rgba(242,232,218,0.52)';
      ctx.fillRect(0, yOff - 3, W, ringThick * 0.7);
      bctx.fillStyle = 'rgba(235,235,235,0.75)';
      bctx.fillRect(0, yOff - 3, W, ringThick * 0.7);

      // Micro-irregularidades nos anéis
      for (let rx = 0; rx < W; rx += 18) {
        const noduleW = 8 + rng() * 16;
        ctx.fillStyle = rng() > 0.4 ? 'rgba(128,114,98,0.45)' : 'rgba(182,168,150,0.4)';
        ctx.fillRect(rx, yOff - 2, noduleW, ringThick);
      }
    }

    // Manchas claras de areia e sol acumuladas
    for (let i = 0; i < 90; i++) {
      const x = rng() * W, y = rng() * H, r = 4 + rng() * 14;
      ctx.fillStyle = 'rgba(224,214,196,0.22)';
      ctx.beginPath(); ctx.ellipse(x, y, r * 1.4, r * 0.6, (rng() - 0.5) * 0.3, 0, Math.PI * 2); ctx.fill();
    }

    return {
      map: configureTex(c, true, maxAniso, 1, 3),
      bumpMap: configureTex(cb, false, maxAniso, 1, 3)
    };
  }

  function buildGroundFlora(maxAniso) {
    // Prado silvestre rico com samambaias, rosetas e aglomerados de flores coloridas (pétalas vermelhas, amarelas e roxas)
    const S = 256;
    const rng = mulberry32(848);
    const c = makeCanvas(S, S), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);

    // Folhas largas em roseta na base (samambaias e capins densos)
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + (rng() - 0.5) * 0.3;
      const dist = 32 + rng() * 64;
      const tx = S * 0.5 + Math.cos(a) * dist;
      const ty = S * 0.55 + Math.sin(a) * dist * 0.6 - 16;
      const shade = 125 + Math.floor(rng() * 85);
      ctx.fillStyle = `rgb(${Math.floor(shade * 0.72)},${Math.min(255, Math.floor(shade * 1.18))},${Math.floor(shade * 0.52)})`;
      ctx.beginPath();
      ctx.moveTo(S * 0.5, S * 0.82);
      ctx.quadraticCurveTo((S * 0.5 + tx) * 0.5 - 16, (S * 0.82 + ty) * 0.5 - 12, tx, ty);
      ctx.quadraticCurveTo((S * 0.5 + tx) * 0.5 + 16, (S * 0.82 + ty) * 0.5 + 8, S * 0.5, S * 0.82);
      ctx.fill();
    }

    // Flores silvestres naturais de parque: brancas e amarelas suaves (margaridas e dentes-de-leão)
    const flowerColors = ['#fbfcf7', '#f6f8ec', '#f8df62', '#eed24c', '#ffffff'];
    for (let f = 0; f < 22; f++) {
      const fx = 36 + rng() * (S - 72);
      const fy = 42 + rng() * (S - 90);
      const fCol = flowerColors[Math.floor(rng() * flowerColors.length)];
      const petals = 5 + Math.floor(rng() * 3);
      const pLen = 5.5 + rng() * 5.0;

      ctx.fillStyle = fCol;
      for (let p = 0; p < petals; p++) {
        const pa = (p / petals) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(
          fx + Math.cos(pa) * (pLen * 0.5),
          fy + Math.sin(pa) * (pLen * 0.5),
          pLen * 0.52, pLen * 0.30,
          pa, 0, Math.PI * 2
        );
        ctx.fill();
      }

      ctx.fillStyle = '#e5b924';
      ctx.beginPath();
      ctx.arc(fx, fy, 2.2 + rng() * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    bleedAlphaRGB(c, 3);
    return configureTex(c, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping);
  }

  function buildBark(maxAniso) {
    const W = 512, H = 512;
    const rng = mulberry32(404);
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    const cb = makeCanvas(W, H), bctx = cb.getContext('2d');

    ctx.fillStyle = '#3d2e22';
    ctx.fillRect(0, 0, W, H);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, W, H);

    // Sulcos profundos verticais orgânicos e cristas acinzentadas
    for (let i = 0; i < 420; i++) {
      let x = rng() * W;
      const w = 1.6 + rng() * 6.5;
      const dark = rng() < 0.58;
      ctx.strokeStyle = dark ? 'rgba(20,14,10,0.68)' : 'rgba(104,88,72,0.42)';
      ctx.lineWidth = w;
      bctx.strokeStyle = dark ? 'rgba(28,28,28,0.68)' : 'rgba(218,218,218,0.52)';
      bctx.lineWidth = w;
      ctx.beginPath(); bctx.beginPath();
      ctx.moveTo(x, 0); bctx.moveTo(x, 0);
      for (let y = 32; y <= H; y += 32) {
        x += (rng() - 0.5) * 9;
        ctx.lineTo(x, y); bctx.lineTo(x, y);
      }
      ctx.stroke(); bctx.stroke();
    }
    // Liquens / musgo discreto nas frestas inferiores
    for (let i = 0; i < 90; i++) {
      const x = rng() * W, y = rng() * H, r = 4 + rng() * 14;
      ctx.fillStyle = rng() > 0.4 ? 'rgba(72,88,52,0.22)' : 'rgba(122,126,112,0.16)';
      ctx.beginPath(); ctx.ellipse(x, y, r * 0.7, r * 1.4, (rng() - 0.5) * 0.4, 0, Math.PI * 2); ctx.fill();
    }

    return {
      map: configureTex(c, true, maxAniso, 1, 2),
      bumpMap: configureTex(cb, false, maxAniso, 1, 2)
    };
  }

  function buildStoneWallTex(maxAniso) {
    const W = 512, H = 512;
    const rng = mulberry32(919);
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    const cb = makeCanvas(W, H), bctx = cb.getContext('2d');

    // Argamassa escura de fundo
    ctx.fillStyle = '#33302b';
    ctx.fillRect(0, 0, W, H);
    bctx.fillStyle = '#282828';
    bctx.fillRect(0, 0, W, H);

    const rows = 9;
    const rowH = H / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      let x = (r % 2 === 0 ? 0 : -34);
      while (x < W) {
        const sw = 48 + rng() * 68;
        const sh = rowH - 5 - rng() * 4;
        const warm = rng();
        const base = 92 + Math.floor(rng() * 58);
        const rr = Math.min(220, Math.round(base + warm * 16));
        const gg = Math.min(215, Math.round(base + warm * 11));
        const bb = Math.min(205, Math.round(base + warm * 2 - 4));
        const bx = x + 3, by = y + 3;
        ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
        ctx.fillRect(bx, by, sw - 5, sh);

        // Chanfro sutil superior claro / inferior sombreado
        ctx.fillStyle = 'rgba(255,250,240,0.16)';
        ctx.fillRect(bx, by, sw - 5, 4);
        ctx.fillStyle = 'rgba(18,16,14,0.28)';
        ctx.fillRect(bx, by + sh - 5, sw - 5, 5);

        const bv = 135 + Math.floor(rng() * 95);
        bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bctx.fillRect(bx + 1, by + 1, sw - 7, sh - 2);

        // Musgo discreto em frestas próximas à base
        if (r > rows * 0.55 && rng() > 0.45) {
          ctx.fillStyle = 'rgba(54,84,36,0.42)';
          ctx.fillRect(bx, by + sh - 3, sw * (0.25 + rng() * 0.5), 6);
        }
        x += sw;
      }
    }
    return {
      map: configureTex(c, true, maxAniso, 2, 1),
      bumpMap: configureTex(cb, false, maxAniso, 2, 1)
    };
  }

  function buildSidewalkTex(maxAniso) {
    const W = 512, H = 512;
    const rng = mulberry32(929);
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    const cb = makeCanvas(W, H), bctx = cb.getContext('2d');

    ctx.fillStyle = '#aba59b';
    ctx.fillRect(0, 0, W, H);
    bctx.fillStyle = '#a0a0a0';
    bctx.fillRect(0, 0, W, H);

    // Agregado fino de concreto
    for (let i = 0; i < 1600; i++) {
      const x = rng() * W, y = rng() * H, r = 1 + rng() * 4;
      const v = 132 + Math.floor(rng() * 68);
      ctx.fillStyle = `rgba(${v},${v - 3},${v - 8},0.22)`;
      ctx.fillRect(x, y, r, r);
      const bv = 115 + Math.floor(rng() * 65);
      bctx.fillStyle = `rgba(${bv},${bv},${bv},0.28)`;
      bctx.fillRect(x, y, r, r);
    }

    // Juntas de dilatação das placas de calçada
    ctx.strokeStyle = 'rgba(56,52,46,0.52)';
    ctx.lineWidth = 4;
    bctx.strokeStyle = '#383838';
    bctx.lineWidth = 5;
    for (let y = 0; y <= H; y += 128) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      bctx.beginPath(); bctx.moveTo(0, y); bctx.lineTo(W, y); bctx.stroke();
    }
    ctx.lineWidth = 3;
    bctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(W * 0.5, 0); ctx.lineTo(W * 0.5, H); ctx.stroke();
    bctx.beginPath(); bctx.moveTo(W * 0.5, 0); bctx.lineTo(W * 0.5, H); bctx.stroke();

    // Sujeira/sombra natural nas bordas junto ao meio-fio e ao gramado
    const gL = ctx.createLinearGradient(0, 0, 48, 0);
    gL.addColorStop(0, 'rgba(42,38,32,0.44)');
    gL.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gL; ctx.fillRect(0, 0, 48, H);
    const gR = ctx.createLinearGradient(W, 0, W - 56, 0);
    gR.addColorStop(0, 'rgba(48,56,32,0.42)');
    gR.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gR; ctx.fillRect(W - 56, 0, 56, H);

    return {
      map: configureTex(c, true, maxAniso, 1, 1),
      bumpMap: configureTex(cb, false, maxAniso, 1, 1)
    };
  }

  function buildRock(maxAniso) {
    const W = 512, H = 512;
    const rng = mulberry32(505);
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    const cb = makeCanvas(W, H), bctx = cb.getContext('2d');

    // Base de gnaisse/granito cinza-neutra levemente quente (funciona em parque, serra e blocos costeiros)
    ctx.fillStyle = '#918f89';
    ctx.fillRect(0, 0, W, H);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, W, H);

    // Manchas minerais suaves de grande escala (sem bordas duras), com repetição contínua nas bordas
    function softBlob(target, x, y, r, rgb, alpha) {
      for (let ox = -W; ox <= W; ox += W) {
        for (let oy = -H; oy <= H; oy += H) {
          const bx = x + ox, by = y + oy;
          if (bx + r < 0 || bx - r > W || by + r < 0 || by - r > H) continue;
          const g = target.createRadialGradient(bx, by, 0, bx, by, r);
          g.addColorStop(0, `rgba(${rgb},${alpha})`);
          g.addColorStop(0.55, `rgba(${rgb},${alpha * 0.6})`);
          g.addColorStop(1, `rgba(${rgb},0)`);
          target.fillStyle = g;
          target.beginPath(); target.arc(bx, by, r, 0, Math.PI * 2); target.fill();
        }
      }
    }
    for (let i = 0; i < 52; i++) {
      const x = rng() * W, y = rng() * H, r = 26 + rng() * 74;
      const pick = rng();
      if (pick < 0.36) {
        softBlob(ctx, x, y, r, '166,163,156', 0.15);
        softBlob(bctx, x, y, r, '138,138,138', 0.08);
      } else if (pick < 0.72) {
        softBlob(ctx, x, y, r, '99,101,103', 0.16);
        softBlob(bctx, x, y, r, '118,118,118', 0.08);
      } else {
        softBlob(ctx, x, y, r, '68,67,66', 0.11);
        softBlob(bctx, x, y, r, '110,110,110', 0.07);
      }
    }

    // Foliação/estratos de gnaisse sutis: ondas periódicas em X para emendar sem costura
    function traceBand(target, baseY, amp, phase, cycles, thick) {
      target.beginPath();
      for (let x = 0; x <= W; x += 16) {
        const yy = baseY + Math.sin(phase + (x / W) * Math.PI * 2 * cycles) * amp
          + Math.sin(phase * 1.7 + (x / W) * Math.PI * 2 * cycles * 2) * amp * 0.35;
        if (x === 0) target.moveTo(x, yy); else target.lineTo(x, yy);
      }
      for (let x = W; x >= 0; x -= 16) {
        const yy = baseY + thick + Math.sin(phase + (x / W) * Math.PI * 2 * cycles) * amp
          + Math.sin(phase * 1.7 + (x / W) * Math.PI * 2 * cycles * 2) * amp * 0.35;
        target.lineTo(x, yy);
      }
      target.closePath(); target.fill();
    }
    function traceVein(target, y, amp, phase, cycles) {
      target.beginPath();
      for (let x = 0; x <= W; x += 16) {
        const yy = y + Math.sin(phase + (x / W) * Math.PI * 2 * cycles) * amp
          + Math.sin(phase * 1.7 + (x / W) * Math.PI * 2 * cycles * 2) * amp * 0.35;
        if (x === 0) target.moveTo(x, yy); else target.lineTo(x, yy);
      }
      target.stroke();
    }
    for (let y = 0; y < H; y += 19) {
      const bandH = 7 + rng() * 14;
      const amp = 2.0 + rng() * 3.4;
      const phase = rng() * Math.PI * 2;
      const cycles = 1 + Math.floor(rng() * 2);
      const dark = rng() > 0.5;
      const v = dark ? 94 + Math.floor(rng() * 24) : 156 + Math.floor(rng() * 24);
      const warm = Math.floor(rng() * 7);
      ctx.fillStyle = `rgba(${v + warm},${v + Math.floor(warm * 0.55)},${v - Math.floor(warm * 0.25)},${0.14 + rng() * 0.08})`;
      traceBand(ctx, y, amp, phase, cycles, bandH);
      const bv = dark ? 112 : 144;
      bctx.fillStyle = `rgba(${bv},${bv},${bv},0.10)`;
      traceBand(bctx, y, amp, phase, cycles, bandH);
    }

    // Veios claros de quartzo/calcário: poucos, finos e de baixo contraste
    for (let i = 0; i < 11; i++) {
      const y0 = (i + 0.5) * (H / 11) + (rng() - 0.5) * 16;
      const amp = 2.4 + rng() * 4.2;
      const phase = rng() * Math.PI * 2;
      const cycles = 1 + Math.floor(rng() * 2);
      const lw = 0.8 + rng() * 1.3;
      ctx.strokeStyle = `rgba(214,212,205,${0.12 + rng() * 0.08})`;
      ctx.lineWidth = lw;
      traceVein(ctx, y0, amp, phase, cycles);
      bctx.strokeStyle = 'rgba(154,154,154,0.15)';
      bctx.lineWidth = lw;
      traceVein(bctx, y0, amp, phase, cycles);
    }

    // Fissuras angulares (poucos segmentos retos com mudanças de direção), repetidas nas bordas
    function drawFracture(pts, width, alpha) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const px = pts[i][0], py = pts[i][1];
        if (px < minX) minX = px; if (px > maxX) maxX = px;
        if (py < minY) minY = py; if (py > maxY) maxY = py;
      }
      for (let ox = -W; ox <= W; ox += W) {
        for (let oy = -H; oy <= H; oy += H) {
          if (maxX + ox < -4 || minX + ox > W + 4 || maxY + oy < -4 || minY + oy > H + 4) continue;
          ctx.strokeStyle = `rgba(47,45,43,${alpha})`;
          ctx.lineWidth = width;
          ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            const px = pts[i][0] + ox, py = pts[i][1] + oy;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.stroke();
          // Lábio claro sutil ao lado da fissura (lasca)
          ctx.strokeStyle = 'rgba(214,212,206,0.11)';
          ctx.lineWidth = Math.max(0.6, width * 0.65);
          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            const px = pts[i][0] + ox + 1.1, py = pts[i][1] + oy + 1.1;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.stroke();
          bctx.strokeStyle = `rgba(28,28,28,${Math.min(0.72, alpha * 1.15)})`;
          bctx.lineWidth = width * 1.25;
          bctx.lineCap = 'round'; bctx.lineJoin = 'round';
          bctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            const px = pts[i][0] + ox, py = pts[i][1] + oy;
            if (i === 0) bctx.moveTo(px, py); else bctx.lineTo(px, py);
          }
          bctx.stroke();
        }
      }
    }
    for (let f = 0; f < 42; f++) {
      let fx = rng() * W, fy = rng() * H;
      let ang = rng() * Math.PI;
      const len = 32 + rng() * 118;
      const segs = 2 + Math.floor(rng() * 2);
      const pts = [[fx, fy]];
      for (let s = 0; s < segs; s++) {
        const turn = (rng() - 0.5) * 0.85;
        ang += turn;
        const seg = (len / segs) * (0.78 + rng() * 0.44);
        fx += Math.cos(ang) * seg;
        fy += Math.sin(ang) * seg;
        pts.push([fx, fy]);
        if (s === 0 && len > 78) {
          const bang = ang + (rng() > 0.5 ? 1 : -1) * (0.5 + rng() * 0.4);
          const blen = len * (0.20 + rng() * 0.18);
          drawFracture([[fx, fy], [fx + Math.cos(bang) * blen, fy + Math.sin(bang) * blen]], 0.75, 0.30);
        }
      }
      drawFracture(pts, 0.8 + rng() * 0.9, 0.36 + rng() * 0.12);
    }

    // Grãos minerais médios (quartzo, feldspato, biotita) com bordas suaves
    for (let i = 0; i < 300; i++) {
      const x = rng() * W, y = rng() * H, r = 1.8 + rng() * 5.4;
      const pick = rng();
      if (pick < 0.36) {
        softBlob(ctx, x, y, r, '212,208,199', 0.16 + rng() * 0.12);
        softBlob(bctx, x, y, r, '156,156,156', 0.06);
      } else if (pick < 0.68) {
        softBlob(ctx, x, y, r, '176,167,152', 0.10 + rng() * 0.09);
        softBlob(bctx, x, y, r, '144,144,144', 0.05);
      } else {
        softBlob(ctx, x, y, r, '63,62,60', 0.13 + rng() * 0.11);
        softBlob(bctx, x, y, r, '104,104,104', 0.06);
      }
    }

    // Grão fino de granito (quartzo/feldspato claro + mica escura): dá definição de perto sem virar bolinhas
    for (let i = 0; i < 5000; i++) {
      const x = rng() * W, y = rng() * H;
      const r = 0.5 + rng() * 1.45;
      const pick = rng();
      let cr, cg, cb, ca, bv, ba;
      if (pick < 0.40) {
        const v = 194 + rng() * 40;
        cr = v; cg = v * 0.99; cb = v * 0.955; ca = 0.18 + rng() * 0.22;
        bv = 164 + rng() * 38; ba = 0.07 + rng() * 0.08;
      } else if (pick < 0.72) {
        const v = 124 + rng() * 38;
        cr = v + 4; cg = v; cb = v - 4; ca = 0.11 + rng() * 0.13;
        bv = 120 + rng() * 22; ba = 0.045 + rng() * 0.055;
      } else {
        const v = 40 + rng() * 30;
        cr = v; cg = v; cb = v; ca = 0.20 + rng() * 0.22;
        bv = 52 + rng() * 30; ba = 0.07 + rng() * 0.08;
      }
      ctx.fillStyle = `rgba(${cr | 0},${cg | 0},${cb | 0},${ca})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      bctx.fillStyle = `rgba(${bv | 0},${bv | 0},${bv | 0},${ba})`;
      bctx.beginPath(); bctx.arc(x, y, r, 0, Math.PI * 2); bctx.fill();
    }
    // Pedriscos angulares escuros (biotita/anfibólio)
    for (let i = 0; i < 170; i++) {
      const x = rng() * W, y = rng() * H, s = 1.2 + rng() * 2.6;
      ctx.fillStyle = `rgba(49,47,45,${0.16 + rng() * 0.16})`;
      ctx.fillRect(x, y, s, s * (0.6 + rng() * 0.7));
      bctx.fillStyle = `rgba(62,62,62,${0.08 + rng() * 0.08})`;
      bctx.fillRect(x, y, s, s * (0.6 + rng() * 0.7));
    }

    // Líquen em manchas irregulares e suaves (verde-oliva acinzentado, sem aspecto de musgo saturado)
    for (let i = 0; i < 24; i++) {
      const cx = rng() * W, cy = rng() * H;
      const size = 10 + rng() * 24;
      const tone = rng() > 0.5 ? '146,148,126' : '128,132,113';
      const blobs = 6 + Math.floor(rng() * 6);
      for (let k = 0; k < blobs; k++) {
        const rad = size * (0.35 + rng() * 0.55);
        const bx = cx + (rng() - 0.5) * size * 1.5;
        const by = cy + (rng() - 0.5) * size * 1.5;
        softBlob(ctx, bx, by, rad, tone, 0.06 + rng() * 0.07);
        softBlob(bctx, bx, by, rad, '132,132,132', 0.035);
      }
    }
    for (let i = 0; i < 150; i++) {
      const x = rng() * W, y = rng() * H, r = 0.7 + rng() * 1.8;
      ctx.fillStyle = `rgba(163,162,145,${0.14 + rng() * 0.10})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }

    return {
      map: configureTex(c, true, maxAniso, 1, 1),
      bumpMap: configureTex(cb, false, maxAniso, 1, 1),
      normalMap: buildNormalFromBump(cb, 2.5, maxAniso, 1, 1)
    };
  }

  function buildForestSoilTex(maxAniso) {
    // Solo orgânico marrom com grumos de terra, pedriscos e agulhas secas de pinheiro para montes 3D na Serra
    const W = 512, H = 512;
    const rng = mulberry32(613);
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    const cb = makeCanvas(W, H), bctx = cb.getContext('2d');

    ctx.fillStyle = '#7c5838';
    ctx.fillRect(0, 0, W, H);
    bctx.fillStyle = '#7e7e7e';
    bctx.fillRect(0, 0, W, H);

    // Manchas de húmus escuro e terra seca ocre
    for (let i = 0; i < 480; i++) {
      const x = rng() * W, y = rng() * H, r = 6 + rng() * 28;
      const dark = rng() < 0.48;
      const g = ctx.createRadialGradient(x, y, 1, x, y, r);
      g.addColorStop(0, dark ? 'rgba(66,44,24,0.42)' : 'rgba(148,108,70,0.34)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();

      const bv = dark ? 52 + Math.floor(rng() * 44) : 148 + Math.floor(rng() * 68);
      const bg = bctx.createRadialGradient(x, y, 1, x, y, r);
      bg.addColorStop(0, `rgba(${bv},${bv},${bv},0.48)`);
      bg.addColorStop(1, 'rgba(0,0,0,0)');
      bctx.fillStyle = bg;
      bctx.beginPath(); bctx.arc(x, y, r, 0, Math.PI * 2); bctx.fill();
    }

    // Pedriscos e torrões claros/cinza
    for (let i = 0; i < 360; i++) {
      const x = rng() * W, y = rng() * H, rx = 1.5 + rng() * 4.5, ry = 1.2 + rng() * 3.5;
      const tone = 92 + Math.floor(rng() * 78);
      ctx.fillStyle = `rgba(${tone + 14},${tone + 2},${tone - 14},0.55)`;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
      bctx.fillStyle = 'rgba(218,218,218,0.62)';
      bctx.beginPath();
      bctx.ellipse(x, y, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
      bctx.fill();
    }

    // Agulhas secas e gravetos finos espalhados sobre a terra
    for (let i = 0; i < 950; i++) {
      const x = rng() * W, y = rng() * H;
      const len = 6 + rng() * 16;
      const ang = rng() * Math.PI * 2;
      const warm = rng() < 0.65;
      ctx.strokeStyle = warm
        ? `rgba(${136 + Math.floor(rng() * 36)},${92 + Math.floor(rng() * 26)},${46 + Math.floor(rng() * 18)},0.58)`
        : 'rgba(58,42,24,0.52)';
      ctx.lineWidth = 1.2 + rng() * 1.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();

      bctx.strokeStyle = 'rgba(205,205,205,0.42)';
      bctx.lineWidth = 1.5;
      bctx.beginPath();
      bctx.moveTo(x, y);
      bctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      bctx.stroke();
    }

    return {
      map: configureTex(c, true, maxAniso, 1, 1),
      bumpMap: configureTex(cb, false, maxAniso, 1, 1),
      normalMap: buildNormalFromBump(cb, 3.0, maxAniso, 1, 1)
    };
  }

  function buildDrainGrate(maxAniso) {
    const S = 256;
    const c = makeCanvas(S, S), ctx = c.getContext('2d');
    const cb = makeCanvas(S, S), bctx = cb.getContext('2d');

    ctx.fillStyle = '#585e66';
    ctx.fillRect(0, 0, S, S);
    bctx.fillStyle = '#c8c8c8';
    bctx.fillRect(0, 0, S, S);

    // Moldura de concreto ao redor da grelha
    ctx.strokeStyle = '#8b9097';
    ctx.lineWidth = 22;
    ctx.strokeRect(11, 11, S - 22, S - 22);

    // Fendas escuras de drenagem
    ctx.fillStyle = '#181b1f';
    bctx.fillStyle = '#202020';
    for (let y = 34; y < S - 34; y += 26) {
      ctx.fillRect(32, y, S - 64, 13);
      bctx.fillRect(32, y, S - 64, 13);
    }

    return {
      map: configureTex(c, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping),
      bumpMap: configureTex(cb, false, maxAniso, 1, 1, THREE.ClampToEdgeWrapping)
    };
  }

  function buildRoadSignAtlas(maxAniso) {
    // Atlas 2x2 de placas rodoviárias:
    // (0,1) Curva Sinuosa | (1,1) Inclinação +4%
    // (0,0) Ciclovia/Rota | (1,0) Limite 40 km/h
    const S = 512;
    const c = makeCanvas(S, S), ctx = c.getContext('2d');
    ctx.fillStyle = '#d8dde2';
    ctx.fillRect(0, 0, S, S);

    const Q = 256;
    // Quadrante superior esquerdo (u=[0..0.5], v=[0.5..1]): Placa amarela de Curva
    ctx.fillStyle = '#eab308';
    ctx.fillRect(14, 14, Q - 28, Q - 28);
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 10;
    ctx.strokeRect(24, 24, Q - 48, Q - 48);
    ctx.beginPath();
    ctx.lineWidth = 18;
    ctx.moveTo(95, 198);
    ctx.quadraticCurveTo(92, 135, 146, 118);
    ctx.quadraticCurveTo(175, 108, 168, 66);
    ctx.stroke();
    ctx.beginPath();
    ctx.fillStyle = '#18181b';
    ctx.moveTo(168, 44);
    ctx.lineTo(142, 82);
    ctx.lineTo(194, 82);
    ctx.closePath();
    ctx.fill();

    // Quadrante superior direito (u=[0.5..1], v=[0.5..1]): Subida / Declive
    ctx.fillStyle = '#eab308';
    ctx.fillRect(Q + 14, 14, Q - 28, Q - 28);
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 10;
    ctx.strokeRect(Q + 24, 24, Q - 48, Q - 48);
    ctx.fillStyle = '#18181b';
    ctx.beginPath();
    ctx.moveTo(Q + 46, 196);
    ctx.lineTo(Q + 210, 196);
    ctx.lineTo(Q + 210, 116);
    ctx.closePath();
    ctx.fill();
    ctx.font = '800 54px Barlow Condensed, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('+4%', Q + 112, 108);

    // Quadrante inferior esquerdo (u=[0..0.5], v=[0..0.5]): Rota / Ciclovia Azul
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(14, Q + 14, Q - 28, Q - 28);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 9;
    ctx.strokeRect(24, Q + 24, Q - 48, Q - 48);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 44px Barlow Condensed, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('POWER', 128, Q + 105);
    ctx.fillText('ROUTE', 128, Q + 158);

    // Quadrante inferior direito (u=[0.5..1], v=[0..0.5]): Limite / Pace 40
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(Q + 14, Q + 14, Q - 28, Q - 28);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.arc(Q + 128, Q + 128, 86, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#111827';
    ctx.font = '800 88px Barlow Condensed, Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('40', Q + 128, Q + 120);
    ctx.font = '700 28px Barlow Condensed, Arial, sans-serif';
    ctx.fillText('KM/H', Q + 128, Q + 174);

    return configureTex(c, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping);
  }

  function buildSand(maxAniso) {
    // Kit PBR dedicado de areia: albedo granular com microgrãos/quartzo/pequenas conchas,
    // bump/normal de ondulações de vento + grão fino e roughness map coeso.
    const W = 1024, H = 1024;
    const rng = mulberry32(707);
    const cAlb = makeCanvas(W, H), ctx = cAlb.getContext('2d', { willReadFrequently: true });
    const cBmp = makeCanvas(W, H), bctx = cBmp.getContext('2d', { willReadFrequently: true });
    const cRgh = makeCanvas(W, H), rctx = cRgh.getContext('2d', { willReadFrequently: true });
    const albImg = ctx.createImageData(W, H), bmpImg = bctx.createImageData(W, H), rghImg = rctx.createImageData(W, H);
    const ad = albImg.data, bd = bmpImg.data, rd = rghImg.data;
    const TAU = Math.PI * 2;

    for (let y = 0; y < H; y++) {
      const v = y / H;
      for (let x = 0; x < W; x++) {
        const u = x / W;
        // Ondulações de vento suaves com warp periódico (emendam sem costura)
        const warp = Math.sin(u * TAU * 2.0 + 0.4) * 0.55
          + Math.sin(v * TAU * 1.0 + u * TAU * 1.0) * 0.32
          + Math.sin((u + v) * TAU * 3.0 + 1.7) * 0.16;
        const ripple = Math.sin(v * TAU * 15.0 + warp * 2.8 + u * TAU * 2.0);
        const rippleFine = Math.sin(v * TAU * 34.0 + u * TAU * 5.0 + warp * 6.2 + 1.3);
        const dune = Math.sin(u * TAU * 2.0 + v * TAU * 1.0 + warp * 1.1) * 0.5 + 0.5;
        const grain = rng();
        const shade = 0.88 + 0.11 * (dune - 0.5) + 0.072 * ripple + 0.028 * rippleFine + 0.048 * (grain - 0.5);
        // Areia dourada clara (sRGB) que preserva o tom quente mesmo após decodificação linear
        let r = 199 * shade;
        let g = 160 * shade;
        let b = 107 * shade;
        // Microgrãos de quartzo claros e minerais escuros já no albedo base
        if (grain > 0.972) {
          const q = 16 + (grain - 0.972) * 620;
          r += q; g += q * 0.94; b += q * 0.78;
        } else if (grain < 0.036) {
          const q = 22 + (0.036 - grain) * 520;
          r -= q * 0.72; g -= q * 0.78; b -= q * 0.84;
        } else if (grain > 0.955 && grain <= 0.972) {
          // Lascas róseas/âmbar de concha e feldspato
          r += 17; g += 7; b += 4;
        }
        const h = 0.5 + 0.235 * ripple + 0.055 * rippleFine + 0.032 * (dune - 0.5) + 0.05 * (grain - 0.5);
        const i = (y * W + x) * 4;
        ad[i] = Math.max(0, Math.min(255, r));
        ad[i + 1] = Math.max(0, Math.min(255, g));
        ad[i + 2] = Math.max(0, Math.min(255, b));
        ad[i + 3] = 255;
        const bv = Math.max(0, Math.min(255, h * 255));
        bd[i] = bd[i + 1] = bd[i + 2] = bv;
        bd[i + 3] = 255;
        // Rugosidade base alta (areia seca ~0.80-0.90), com leve variação nas cristas/grãos
        const rv = Math.max(0, Math.min(255, (208 + ripple * 8 + (grain - 0.5) * 22 + (dune - 0.5) * 12)));
        rd[i] = rd[i + 1] = rd[i + 2] = rv;
        rd[i + 3] = 255;
      }
    }
    ctx.putImageData(albImg, 0, 0);
    bctx.putImageData(bmpImg, 0, 0);
    rctx.putImageData(rghImg, 0, 0);

    // Desenho periódico (repete nas bordas para manter tile contínuo)
    function wrapDraw(x, y, rad, fn) {
      for (let ox = -W; ox <= W; ox += W) {
        for (let oy = -H; oy <= H; oy += H) {
          const px = x + ox, py = y + oy;
          if (px + rad < 0 || px - rad > W || py + rad < 0 || py - rad > H) continue;
          fn(px, py);
        }
      }
    }

    // Grãos de quartzo brilhantes, feldspato e mica escura (definição de perto)
    for (let i = 0; i < 5200; i++) {
      const x = rng() * W, y = rng() * H;
      const rad = 0.45 + rng() * 1.35;
      const pick = rng();
      let col, ba, ra;
      if (pick < 0.46) {
        const q = 218 + Math.floor(rng() * 37);
        col = `rgba(${q},${q - 5},${q - 18},${(0.34 + rng() * 0.36).toFixed(2)})`;
        ba = 168 + Math.floor(rng() * 40);
        ra = 176 + Math.floor(rng() * 30);
      } else if (pick < 0.78) {
        const q = 152 + Math.floor(rng() * 52);
        col = `rgba(${q + 10},${q},${q - 28},${(0.22 + rng() * 0.26).toFixed(2)})`;
        ba = 144 + Math.floor(rng() * 26);
        ra = 206 + Math.floor(rng() * 30);
      } else {
        const q = 54 + Math.floor(rng() * 42);
        col = `rgba(${q},${q - 4},${q - 10},${(0.28 + rng() * 0.32).toFixed(2)})`;
        ba = 96 + Math.floor(rng() * 34);
        ra = 224 + Math.floor(rng() * 22);
      }
      wrapDraw(x, y, rad + 1, (px, py) => {
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(px, py, rad, 0, TAU); ctx.fill();
        bctx.fillStyle = `rgba(${ba},${ba},${ba},0.42)`;
        bctx.beginPath(); bctx.arc(px, py, rad * 1.05, 0, TAU); bctx.fill();
        rctx.fillStyle = `rgba(${ra},${ra},${ra},0.34)`;
        rctx.beginPath(); rctx.arc(px, py, rad, 0, TAU); rctx.fill();
      });
    }

    // Pequenas conchas/fragmentos calcários claros (arcos e leques) espalhados na areia
    for (let i = 0; i < 74; i++) {
      const x = rng() * W, y = rng() * H;
      const sz = 2.2 + rng() * 4.6;
      const rot = rng() * TAU;
      const tone = 224 + Math.floor(rng() * 25);
      const alpha = (0.40 + rng() * 0.34).toFixed(2);
      wrapDraw(x, y, sz + 2, (px, py) => {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rot);
        ctx.fillStyle = `rgba(${tone},${tone - 14},${tone - 44},${alpha})`;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, sz, -0.72, 0.72);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = `rgba(${tone - 68},${tone - 84},${tone - 98},0.34)`;
        ctx.lineWidth = 0.9;
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(k * 0.36) * sz * 0.9, Math.sin(k * 0.36) * sz * 0.9);
          ctx.stroke();
        }
        ctx.restore();
        bctx.save();
        bctx.translate(px, py);
        bctx.rotate(rot);
        bctx.fillStyle = 'rgba(186,186,186,0.55)';
        bctx.beginPath();
        bctx.moveTo(0, 0);
        bctx.arc(0, 0, sz, -0.72, 0.72);
        bctx.closePath();
        bctx.fill();
        bctx.restore();
        rctx.save();
        rctx.translate(px, py);
        rctx.rotate(rot);
        rctx.fillStyle = 'rgba(168,168,168,0.48)';
        rctx.beginPath();
        rctx.arc(0, 0, sz * 0.85, 0, TAU);
        rctx.fill();
        rctx.restore();
      });
    }

    // Manchas sutis de umidade/minerais para quebrar repetição em grandes áreas
    for (let i = 0; i < 90; i++) {
      const x = rng() * W, y = rng() * H, rad = 18 + rng() * 46;
      const dark = rng() < 0.5;
      const sh = dark ? 148 : 230;
      wrapDraw(x, y, rad, (px, py) => {
        const g = ctx.createRadialGradient(px, py, 1, px, py, rad);
        g.addColorStop(0, `rgba(${sh},${sh - 22},${sh - 52},0.10)`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(px, py, rad, 0, TAU); ctx.fill();
        const bg = bctx.createRadialGradient(px, py, 1, px, py, rad);
        const bsh = dark ? 112 : 152;
        bg.addColorStop(0, `rgba(${bsh},${bsh},${bsh},0.10)`);
        bg.addColorStop(1, 'rgba(0,0,0,0)');
        bctx.fillStyle = bg;
        bctx.beginPath(); bctx.arc(px, py, rad, 0, TAU); bctx.fill();
      });
    }

    // Versão linear do albedo para amostragem manual no shader do terreno (sem dupla decodificação)
    const albData = ctx.getImageData(0, 0, W, H).data;
    const linCanvas = makeCanvas(W, H), lctx = linCanvas.getContext('2d');
    const linImg = lctx.createImageData(W, H), ld = linImg.data;
    let sumR = 0, sumG = 0, sumB = 0;
    // LUT sRGB -> linear evita ~3 milhões de pow() na construção do kit
    const srgbLUT = new Float32Array(256);
    for (let c = 0; c < 256; c++) {
      const v = c / 255;
      srgbLUT[c] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }
    for (let i = 0; i < albData.length; i += 4) {
      const lr = srgbLUT[albData[i]];
      const lg = srgbLUT[albData[i + 1]];
      const lb = srgbLUT[albData[i + 2]];
      sumR += lr; sumG += lg; sumB += lb;
      ld[i] = Math.round(lr * 255);
      ld[i + 1] = Math.round(lg * 255);
      ld[i + 2] = Math.round(lb * 255);
      ld[i + 3] = 255;
    }
    lctx.putImageData(linImg, 0, 0);
    const nPix = W * H;
    const meanLinear = [sumR / nPix, sumG / nPix, sumB / nPix];

    const map = configureTex(cAlb, true, maxAniso, 1, 1);
    const linearMap = configureTex(linCanvas, false, maxAniso, 1, 1);
    const bumpMap = configureTex(cBmp, false, maxAniso, 1, 1);
    const normalMap = buildNormalFromBump(cBmp, 1.85, maxAniso, 1, 1);
    const roughnessMap = configureTex(cRgh, false, maxAniso, 1, 1);
    return { map, linearMap, bumpMap, normalMap, roughnessMap, meanLinear };
  }

  function buildContactShadow() {
    const S = 128;
    const c = makeCanvas(S, S), ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.48)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.18)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    const t = new THREE.CanvasTexture(c);
    t.needsUpdate = true;
    return t;
  }

  function drawBiomeGlyph(ctx, biomeId, cx, cy, r, color) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (biomeId === 'mountain') {
      ctx.beginPath();
      ctx.moveTo(-r, r * 0.65);
      ctx.lineTo(-r * 0.2, -r * 0.65);
      ctx.lineTo(r * 0.35, r * 0.15);
      ctx.lineTo(r * 0.65, -r * 0.3);
      ctx.lineTo(r, r * 0.65);
      ctx.closePath();
      ctx.globalAlpha = 0.22;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
    } else if (biomeId === 'coast') {
      for (let row = -1; row <= 1; row++) {
        const y = row * r * 0.42;
        ctx.beginPath();
        ctx.moveTo(-r, y);
        ctx.quadraticCurveTo(-r * 0.5, y - r * 0.35, 0, y);
        ctx.quadraticCurveTo(r * 0.5, y + r * 0.35, r, y);
        ctx.stroke();
      }
    } else {
      // Park / urban tree + horizon
      ctx.beginPath();
      ctx.arc(0, -r * 0.2, r * 0.52, 0, Math.PI * 2);
      ctx.globalAlpha = 0.24;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, r * 0.32);
      ctx.lineTo(0, r * 0.78);
      ctx.moveTo(-r * 0.65, r * 0.78);
      ctx.lineTo(r * 0.65, r * 0.78);
      ctx.stroke();
    }
    ctx.restore();
  }

  function renderKmBannerCanvas(label, sub, isMajor, opts) {
    const o = opts || {};
    const biomeId = o.biomeId || 'park';
    const accent = o.accent || (isMajor ? '#facc15' : (biomeId === 'mountain' ? '#34d399' : biomeId === 'coast' ? '#38bdf8' : '#c6f02b'));
    const W = 1024, H = 320;
    const c = makeCanvas(W, H), ctx = c.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, W, H);
    if (isMajor) {
      grad.addColorStop(0, '#1e1a0c');
      grad.addColorStop(0.5, '#141712');
      grad.addColorStop(1, '#261f0d');
    } else {
      grad.addColorStop(0, '#0f1419');
      grad.addColorStop(0.5, '#171d24');
      grad.addColorStop(1, '#0d1116');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Top & bottom metallic/accent bars
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, W, 16);
    ctx.fillRect(0, H - 16, W, 16);

    // Subtle side accent chevrons
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.16;
    for (let i = 0; i < 3; i++) {
      const ox = W - 120 + i * 32;
      ctx.beginPath();
      ctx.moveTo(ox, 16);
      ctx.lineTo(ox + 18, 16);
      ctx.lineTo(ox - 26, H - 16);
      ctx.lineTo(ox - 44, H - 16);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Frame stroke
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 24, W - 24, H - 48);

    // Biome icon on left
    drawBiomeGlyph(ctx, biomeId, 118, H / 2, 46, accent);

    // Major milestone badge ("MARCO")
    if (isMajor) {
      const bx = W - 204, by = 40, bw = 160, bh = 52;
      ctx.fillStyle = accent;
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#12130e';
      ctx.font = '800 30px "Barlow Condensed", "Arial Narrow", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('MARCO', bx + bw / 2, by + bh / 2 + 2);
    }

    // Main title & subtitle
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isMajor ? accent : '#f8fafc';
    ctx.font = '800 116px "Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.fillText(String(label || ''), W / 2 + 12, sub ? 132 : H / 2 + 4);
    if (sub) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 38px "Barlow", "Helvetica Neue", sans-serif';
      ctx.fillText(String(sub), W / 2 + 12, 232);
    }

    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }

  function renderGateBannerCanvas(title, sub, accentHex, stateText, isCheckered) {
    const W = 1024, H = 280;
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    const accent = typeof accentHex === 'number'
      ? '#' + accentHex.toString(16).padStart(6, '0')
      : (accentHex || '#c6f02b');

    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#101419');
    grad.addColorStop(1, '#080b0e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Checkered left/right trim stripes
    if (isCheckered !== false) {
      const sq = 28;
      for (let side = 0; side < 2; side++) {
        const sx = side === 0 ? 0 : W - sq * 3;
        for (let r = 0; r < Math.ceil(H / sq); r++) {
          for (let col = 0; col < 3; col++) {
            ctx.fillStyle = (r + col) % 2 === 0 ? '#f8fafc' : '#111518';
            ctx.fillRect(sx + col * sq, r * sq, sq, sq);
          }
        }
      }
    }

    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, W, 14);
    ctx.fillRect(0, H - 14, W, 14);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (stateText) {
      ctx.fillStyle = accent;
      ctx.font = '800 128px "Barlow Condensed", "Arial Narrow", sans-serif';
      ctx.fillText(String(stateText), W / 2, 114);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 40px "Barlow", "Helvetica Neue", sans-serif';
      ctx.fillText(String(sub || title || ''), W / 2, 214);
    } else {
      ctx.fillStyle = accent;
      ctx.font = '800 112px "Barlow Condensed", "Arial Narrow", sans-serif';
      ctx.fillText(String(title || ''), W / 2, sub ? 112 : H / 2);
      if (sub) {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '600 38px "Barlow", "Helvetica Neue", sans-serif';
        ctx.fillText(String(sub), W / 2, 212);
      }
    }

    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }

  function createLibrary(renderer, opts) {
    const rawAniso = renderer?.capabilities?.getMaxAnisotropy?.() || 4;
    const isMob = !!(opts && opts.mobile);
    const maxAniso = isMob ? Math.min(2, rawAniso) : rawAniso;
    const asphalt = buildAsphalt(maxAniso);
    const terrain = buildTerrainDetail(maxAniso);
    const building = buildBuildingVariant(maxAniso, 'modern');
    const buildingClassic = buildBuildingVariant(maxAniso, 'classic');
    const foliage = buildFoliageCluster(maxAniso);
    const grass = buildGrassTuft(maxAniso);
    const parkLawn = buildParkLawnTex(maxAniso);
    const pine = buildPineBough(maxAniso);
    const fern = buildFernTex(maxAniso);
    const palmFrond = buildPalmFrond(maxAniso);
    const palmBark = buildPalmBark(maxAniso);
    const groundFlora = buildGroundFlora(maxAniso);
    const barkPack = buildBark(maxAniso);
    const rockPack = buildRock(maxAniso);
    const forestSoil = buildForestSoilTex(maxAniso);
    const drain = buildDrainGrate(maxAniso);
    const stoneWall = buildStoneWallTex(maxAniso);
    const sidewalk = buildSidewalkTex(maxAniso);
    const guardrail = buildGuardrailTex(maxAniso);
    const roadSign = buildRoadSignAtlas(maxAniso);
    const sand = buildSand(maxAniso);
    const contactShadow = buildContactShadow();

    const bannerCache = new Map();
    const MAX_BANNER_CACHE = 48;
    const retiredBanners = [];

    function getCachedBanner(key, factory) {
      if (bannerCache.has(key)) {
        const hit = bannerCache.get(key);
        bannerCache.delete(key);
        bannerCache.set(key, hit);
        return hit;
      }
      const tex = factory();
      tex.userData = tex.userData || {};
      tex.userData._ppCached = true;
      bannerCache.set(key, tex);
      while (bannerCache.size > MAX_BANNER_CACHE) {
        const oldestKey = bannerCache.keys().next().value;
        const oldest = bannerCache.get(oldestKey);
        bannerCache.delete(oldestKey);
        retiredBanners.push(oldest);
        // Defer dispose slightly? Safe in single-threaded JS if gantry swaps synchronously, keep small pool.
        if (retiredBanners.length > 16) {
          const drop = retiredBanners.shift();
          if (drop && drop.dispose) drop.dispose();
        }
      }
      return tex;
    }

    function buildKmBannerTex(label, sub, isMajor, opts) {
      const o = opts || {};
      const accent = o.accent || '';
      const biomeId = o.biomeId || '';
      const key = `km|${label}|${sub || ''}|${isMajor ? 1 : 0}|${accent}|${biomeId}`;
      return getCachedBanner(key, () => renderKmBannerCanvas(label, sub, isMajor, o));
    }

    function buildGateBannerTex(title, sub, accentHex, stateText, isCheckered) {
      const key = `gate|${title || ''}|${sub || ''}|${accentHex || ''}|${stateText || ''}|${isCheckered === false ? 0 : 1}`;
      return getCachedBanner(key, () => renderGateBannerCanvas(title, sub, accentHex, stateText, isCheckered));
    }

    return {
      asphalt,
      terrain,
      building,
      buildingClassic,
      foliage,
      grass,
      parkLawn,
      pine,
      fern,
      palmFrond,
      palmBark,
      groundFlora,
      bark: barkPack.map,
      barkBump: barkPack.bumpMap,
      rock: rockPack.map,
      rockBump: rockPack.bumpMap,
      rockNormal: rockPack.normalMap,
      forestSoil,
      drain,
      stoneWall,
      sidewalk,
      guardrail,
      roadSign,
      sand,
      contactShadow,
      buildKmBannerTex,
      buildGateBannerTex,
      dispose() {
        bannerCache.forEach(t => { if (t && t.dispose) t.dispose(); });
        bannerCache.clear();
        retiredBanners.forEach(t => { if (t && t.dispose) t.dispose(); });
        retiredBanners.length = 0;
        [
          asphalt.map, asphalt.bumpMap, asphalt.normalMap, asphalt.roughnessMap,
          terrain.map, terrain.bumpMap, terrain.normalMap,
          building.map, building.emissiveMap, building.roughnessMap, building.bumpMap,
          buildingClassic.map, buildingClassic.emissiveMap, buildingClassic.roughnessMap, buildingClassic.bumpMap,
          foliage.map, foliage.bumpMap,
          grass,
          parkLawn,
          pine.map, pine.bumpMap,
          fern,
          palmFrond.map, palmFrond.bumpMap,
          palmBark.map, palmBark.bumpMap,
          groundFlora,
          barkPack.map, barkPack.bumpMap,
          rockPack.map, rockPack.bumpMap, rockPack.normalMap,
          forestSoil.map, forestSoil.bumpMap, forestSoil.normalMap,
          drain.map, drain.bumpMap,
          stoneWall.map, stoneWall.bumpMap,
          sidewalk.map, sidewalk.bumpMap,
          guardrail.map, guardrail.bumpMap,
          roadSign,
          sand.map, sand.linearMap, sand.bumpMap, sand.normalMap, sand.roughnessMap,
          contactShadow
        ].forEach(t => { if (t && t.dispose) t.dispose(); });
      }
    };
  }

  window.PPWorldTextures = { createLibrary };
})();
