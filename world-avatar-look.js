/* =====================================================================
   PowerPace — Camadas, Texturas PBR e Proporções Anatômicas (Xbot.glb)
   Preserva a topologia e o esqueleto Mixamo originais, adicionando:
   1. Recalibragem antropométrica suave (~7,5 cabeças) em espaço de bind:
      cintura/quadril mais naturais, ombros sem excesso, membros e
      articulações (ombro, cotovelo, quadril, joelho) com transição
      contínua. Aplicada ao atributo de posição compartilhado, portanto
      vale para corrida/caminhada (clips Mixamo) e bicicleta, além de
      todos os clones/rivais criados via enhanceCharacter.
   2. Traje técnico multicamadas (macaquinho/camisa de duathlon com bolsos
      traseiros e painéis respiráveis, bretelle carbono, pele atlética
      natural nos membros expostos e articulações integradas por zona
      anatômica — sem aspecto robótico metálico).
   3. Microtextura têxtil hexagonal, costuras e dorsal "POWERPACE 042"
      nítido nas costas via onBeforeCompile.
   4. Camadas de equipamento presas aos ossos:
      rabo de cavalo atlético, óculos espelhados, viseira esportiva
      (Corrida), capacete aero ventilado com LED (Bike) e relógio GPS.
   ===================================================================== */
(() => {
  'use strict';

  function createWeaveTexture(renderer) {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);

    // Trama técnica hexagonal / micro-malha esportiva
    const step = 8;
    for (let y = 0; y < size; y += step) {
      const shift = ((y / step) & 1) ? step * 0.5 : 0;
      for (let x = 0; x < size; x += step) {
        const px = (x + shift) % size;
        ctx.fillStyle = 'rgba(255,255,255,0.20)';
        ctx.fillRect(px, y, 3, 2);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect((px + 4) % size, y + 4, 3, 3);
      }
    }

    // Micro-ruído orgânico para quebrar superfícies lisas
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (((i * 2654435761) >>> 24) & 31) - 16;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = d[i];
      d[i + 2] = d[i];
    }
    ctx.putImageData(img, 0, 0);

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    if (renderer?.capabilities?.getMaxAnisotropy) {
      tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    }
    tex.needsUpdate = true;
    return tex;
  }

  function toHexStr(hex) {
    return '#' + (hex >>> 0).toString(16).padStart(6, '0');
  }

  function resolvePalette(opts) {
    const o = opts || {};
    return {
      jersey:    o.jersey    !== undefined ? o.jersey    : 0x222e3d,
      jerseyDk:  o.jerseyDk  !== undefined ? o.jerseyDk  : 0x161c26,
      shorts:    o.shorts    !== undefined ? o.shorts    : 0x14181f,
      accent:    o.accent    !== undefined ? o.accent    : 0xc6f02b,
      secondary: o.secondary !== undefined ? o.secondary : 0x27c3b4,
      skin:      o.skin      !== undefined ? o.skin      : 0xd69871,
      hair:      o.hair      !== undefined ? o.hair      : 0x241a15,
      sock:      o.sock      !== undefined ? o.sock      : 0xeff3f9,
      number:    o.number    != null       ? String(o.number) : '042',
      brand:     o.brand     != null       ? String(o.brand)  : 'POWERPACE'
    };
  }

  function linColor(hex) {
    return new THREE.Color(hex).convertSRGBToLinear();
  }

  function createBibTexture(renderer, palette) {
    const p = resolvePalette(palette);
    const W = 512, H = 512;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');

    ctx.clearRect(0, 0, W, H);

    // Cartão do número de prova com borda sutil
    ctx.fillStyle = '#f5f7fa';
    ctx.fillRect(24, 36, W - 48, H - 72);
    ctx.strokeStyle = '#d3dbe3';
    ctx.lineWidth = 6;
    ctx.strokeRect(24, 36, W - 48, H - 72);

    // Faixa superior
    ctx.fillStyle = '#161d26';
    ctx.fillRect(24, 36, W - 48, 92);
    ctx.fillStyle = toHexStr(p.accent);
    ctx.fillRect(24, 122, W - 48, 14);

    ctx.fillStyle = toHexStr(p.accent);
    ctx.font = '800 50px Barlow Condensed, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.brand.slice(0, 12), W / 2, 82);

    // Número grande de prova
    ctx.fillStyle = '#10151c';
    ctx.font = '800 246px Barlow Condensed, Arial, sans-serif';
    ctx.fillText(p.number.slice(0, 4), W / 2, 298);

    // Barra inferior de categoria + alfinetes nos 4 cantos
    ctx.fillStyle = toHexStr(p.secondary);
    ctx.fillRect(24, H - 68, W - 48, 32);

    ctx.fillStyle = '#9aa7b4';
    [[48, 60], [W - 48, 60], [48, H - 60], [W - 48, H - 60]].forEach(([px, py]) => {
      ctx.beginPath();
      ctx.arc(px, py, 8, 0, Math.PI * 2);
      ctx.fill();
    });

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    if (renderer?.capabilities?.getMaxAnisotropy) {
      tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    }
    tex.needsUpdate = true;
    return tex;
  }

  const GLSL_SUIT_COMMON = `
    vec3 ppSrgbToLin(vec3 c) {
      return pow(max(c, vec3(0.0)), vec3(2.2));
    }
  `;

  function createSurfaceMaterial(weaveTex, bibTex, palette) {
    const pal = resolvePalette(palette);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      metalness: 0.02,
      skinning: true
    });
    mat.customProgramCacheKey = () => 'pp_avatar_surface_v4';

    mat.onBeforeCompile = shader => {
      shader.uniforms.uWeaveTex = { value: weaveTex };
      shader.uniforms.uBibTex = { value: bibTex };
      shader.uniforms.uJersey = { value: linColor(pal.jersey) };
      shader.uniforms.uJerseyDk = { value: linColor(pal.jerseyDk) };
      shader.uniforms.uShorts = { value: linColor(pal.shorts) };
      shader.uniforms.uLime = { value: linColor(pal.accent) };
      shader.uniforms.uTeal = { value: linColor(pal.secondary) };
      shader.uniforms.uSkin = { value: linColor(pal.skin) };
      shader.uniforms.uHair = { value: linColor(pal.hair) };
      shader.uniforms.uSock = { value: linColor(pal.sock) };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vBindPos;
          varying vec3 vBindNorm;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vBindPos = position;
          vBindNorm = normal;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uWeaveTex;
          uniform sampler2D uBibTex;
          uniform vec3 uJersey;
          uniform vec3 uJerseyDk;
          uniform vec3 uShorts;
          uniform vec3 uLime;
          uniform vec3 uTeal;
          uniform vec3 uSkin;
          uniform vec3 uHair;
          uniform vec3 uSock;
          varying vec3 vBindPos;
          varying vec3 vBindNorm;
          ${GLSL_SUIT_COMMON}

          void ppEvalSuit(out vec3 outCol, out float outRough, out float outMetal) {
            vec3 p = vBindPos;
            float ax = abs(p.x);
            float y = p.y;
            float z = p.z;

            // Micro-trama têxtil e micro-textura orgânica em espaço de repouso
            vec2 wUv = vec2(p.x * 13.0 + p.z * 9.0, p.y * 14.0 + p.x * 6.0);
            float weave = texture2D(uWeaveTex, wUv).r;
            float grain = (weave - 0.5) * 0.16;

            // Paleta atlética por atleta (uniforms já em espaço linear)
            vec3 colJersey   = uJersey;
            vec3 colJerseyDk = uJerseyDk;
            vec3 colShorts   = uShorts;
            vec3 colLime     = uLime;
            vec3 colTeal     = uTeal;
            vec3 colSkin     = uSkin;
            vec3 colHair     = uHair;
            vec3 colSock     = uSock;
            vec3 colSole     = ppSrgbToLin(vec3(0.955, 0.968, 0.980)); // entressola espuma branca
            vec3 colSilver   = ppSrgbToLin(vec3(0.780, 0.830, 0.880)); // refletivo prata

            // Base padrão: pele atlética natural (braços, coxas/joelhos, rosto)
            float skinShade = 1.0 + grain * 0.18 - 0.05 * smoothstep(0.4, -0.8, vBindNorm.y);
            outCol = colSkin * skinShade;
            outRough = 0.62;
            outMetal = 0.0;

            // 1. Cabeça & Pescoço (y >= 1.56)
            if (y >= 1.56) {
              // Cabelo castanho-escuro cobrindo topo e nuca; rosto frontal em pele
              float hairBack = smoothstep(0.015, -0.045, z);
              float hairTop  = smoothstep(1.665, 1.715, y);
              float hairMask = clamp(max(hairTop, hairBack * smoothstep(1.575, 1.625, y)), 0.0, 1.0);
              float strand = (texture2D(uWeaveTex, vec2(p.x * 22.0, p.y * 8.0)).r - 0.5) * 0.22;
              outCol = mix(outCol, colHair * (1.0 + strand), hairMask);
              outRough = mix(0.60, 0.52, hairMask);
              return;
            }

            // 2. Braços & Mãos (|x| >= 0.21 e y >= 1.24)
            if (ax >= 0.21 && y >= 1.24) {
              if (ax < 0.365) {
                // Manga curta aero até metade do bíceps
                outCol = colJersey * (1.0 + grain * 0.95);
                outRough = 0.82 + grain * 0.25;
                if (ax > 0.340) {
                  // Barra compressiva da manga em lima + grafite
                  outCol = colLime;
                  outRough = 0.52;
                } else if (ax > 0.322) {
                  outCol = colJerseyDk;
                } else if (z < -0.010 && abs(y - 1.43) < 0.024) {
                  outCol = colTeal * 0.92;
                }
              } else if (ax >= 0.720) {
                // Luvas esportivas sem dedos nos punhos/mãos
                outCol = colShorts * (1.0 + grain * 0.8);
                outRough = 0.76;
                if (ax < 0.752) {
                  outCol = colLime;
                  outRough = 0.48;
                }
              }
              return;
            }

            // 3. Tronco — Camisa/Macaquinho Aero (y in [1.01 .. 1.56])
            if (y >= 1.01) {
              outCol = colJersey * (1.0 + grain * 1.0);
              outRough = 0.82 + grain * 0.25;

              // Gola esportiva limpa
              if (y >= 1.498) {
                outCol = colJerseyDk;
                if (y <= 1.514) { outCol = colLime; outRough = 0.50; }
              }

              // Painéis laterais respiráveis em turquesa + friso fino lima separador
              if (ax > 0.118 && y < 1.455) {
                outCol = colTeal * (0.90 + grain * 0.9);
                outRough = 0.84;
              } else if (ax > 0.108 && ax <= 0.118 && y < 1.455) {
                outCol = colLime;
                outRough = 0.50;
              }

              // Costas (z < -0.025)
              if (z < -0.025) {
                // Bolsos traseiros de ciclismo/duathlon (3 divisões sutis na lombar)
                if (y >= 1.035 && y <= 1.158 && ax < 0.108) {
                  outCol = colJerseyDk * (1.0 + grain * 0.9);
                  outRough = 0.86;
                  // Debrum superior dos bolsos
                  if (y >= 1.148) {
                    outCol = colTeal * 0.95;
                    outRough = 0.55;
                  }
                  // Costuras verticais dividindo os bolsos
                  if (abs(ax - 0.042) < 0.005) {
                    outCol = colJersey * 0.65;
                  }
                  // Etiqueta refletiva central
                  if (ax < 0.020 && y >= 1.050 && y <= 1.072) {
                    outCol = colSilver;
                    outRough = 0.24;
                    outMetal = 0.62;
                  }
                }

                // Placa dorsal "POWERPACE 042" centralizada no meio das costas (nítida e sem espelhamento)
                if (ax < 0.086 && y >= 1.185 && y <= 1.385) {
                  float bu = (0.086 - p.x) / 0.172;
                  float bv = (y - 1.185) / 0.200;
                  vec4 bib = texture2D(uBibTex, vec2(bu, bv));
                  if (bib.a > 0.5) {
                    outCol = ppSrgbToLin(bib.rgb);
                    outRough = 0.68;
                  }
                }

                // Detalhe aero discreto nos ombros acima da placa
                if (y > 1.405 && y < 1.495) {
                  float chev = abs((y - 1.40) - ax * 0.95);
                  if (chev < 0.014 && ax < 0.125) {
                    outCol = colLime;
                    outRough = 0.48;
                  }
                }
              } else if (z > 0.025) {
                // Frente: zíper central + faixa peitoral
                if (ax < 0.009 && y > 1.18 && y < 1.50) {
                  outCol = colSilver;
                  outRough = 0.26;
                  outMetal = 0.58;
                }
                if (ax < 0.105 && abs((y - 1.37) + ax * 0.65) < 0.015) {
                  outCol = colLime;
                  outRough = 0.48;
                }
              }
              return;
            }

            // 4. Bretelle / Bermudinha de Compressão (y in [0.68 .. 1.01])
            if (y >= 0.68) {
              outCol = colShorts * (1.0 + grain * 0.85);
              outRough = 0.86 + grain * 0.20;
              // Transição limpa na cintura (sem cinta clara chamativa sobre a junta)
              if (y >= 0.975) {
                outCol = colJerseyDk * (1.0 + grain * 0.7);
              }
              // Painel lateral discreto turquesa/lima na coxa
              if (ax > 0.132 && abs(z) < 0.032 && y > 0.72 && y < 0.95) {
                outCol = colTeal * 0.88;
                outRough = 0.60;
                if (ax > 0.146) outCol = colLime;
              }
              // Barra compressiva das coxas
              if (y <= 0.718) {
                outCol = colJerseyDk;
                if (y >= 0.706) { outCol = colLime; outRough = 0.50; }
              }
              return;
            }

            // 5. Meias esportivas aero (y in [0.135 .. 0.305])
            if (y >= 0.135 && y <= 0.305) {
              float rib = sin(p.x * 160.0 + p.z * 160.0) * 0.025;
              outCol = colSock * (1.0 + grain * 0.4 + rib);
              outRough = 0.82;
              if (y >= 0.280) { outCol = colLime; outRough = 0.54; }
              else if (y >= 0.262 && y < 0.274) { outCol = colJerseyDk; }
              return;
            }

            // 6. Tênis / Sapatilha de Carbono (y < 0.135)
            if (y < 0.135) {
              if (y < 0.042) {
                outCol = colSole;
                outRough = 0.84;
              } else {
                outCol = colLime * (1.0 + grain * 0.35);
                outRough = 0.48;
                if (z > 0.035 && ax < 0.105 && y > 0.065) {
                  outCol = colJerseyDk;
                  outRough = 0.65;
                }
                // Contraforte do calcanhar escuro + aba refletiva traseira
                if (z < -0.025) {
                  outCol = colShorts;
                  outRough = 0.58;
                  if (y > 0.056 && y < 0.104 && ax < 0.115) {
                    outCol = colSilver;
                    outRough = 0.22;
                    outMetal = 0.65;
                  }
                }
              }
              return;
            }
          }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 ppCol;
          float ppRough;
          float ppMetal;
          ppEvalSuit(ppCol, ppRough, ppMetal);
          diffuseColor.rgb = ppCol;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          roughnessFactor = ppRough;`
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
          metalnessFactor = ppMetal;`
        );
    };
    return mat;
  }

  /**
   * Mapeia as articulações (Beta_Joints) para o mesmo tecido/pele/meia
   * de cada região anatômica, eliminando o aspecto de "esferas metálicas".
   */
  function createJointsMaterial(weaveTex, palette) {
    const pal = resolvePalette(palette);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.02,
      skinning: true
    });
    mat.customProgramCacheKey = () => 'pp_avatar_joints_v4';

    mat.onBeforeCompile = shader => {
      shader.uniforms.uWeaveTex = { value: weaveTex };
      shader.uniforms.uJersey = { value: linColor(pal.jersey) };
      shader.uniforms.uJerseyDk = { value: linColor(pal.jerseyDk) };
      shader.uniforms.uShorts = { value: linColor(pal.shorts) };
      shader.uniforms.uSkin = { value: linColor(pal.skin) };
      shader.uniforms.uSock = { value: linColor(pal.sock) };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vBindPos;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vBindPos = position;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uWeaveTex;
          uniform vec3 uJersey;
          uniform vec3 uJerseyDk;
          uniform vec3 uShorts;
          uniform vec3 uSkin;
          uniform vec3 uSock;
          varying vec3 vBindPos;
          ${GLSL_SUIT_COMMON}

          void ppEvalJoint(out vec3 outCol, out float outRough, out float outMetal) {
            vec3 p = vBindPos;
            float ax = abs(p.x);
            float y = p.y;
            float weave = texture2D(uWeaveTex, vec2(p.x * 13.0 + p.z * 9.0, p.y * 14.0)).r;
            float grain = (weave - 0.5) * 0.14;

            vec3 colJersey   = uJersey;
            vec3 colJerseyDk = uJerseyDk;
            vec3 colShorts   = uShorts;
            vec3 colSkin     = uSkin;
            vec3 colSock     = uSock;

            outCol = colSkin * (1.0 + grain * 0.18);
            outRough = 0.62;
            outMetal = 0.0;

            // Pescoço -> pele + gola escura
            if (y >= 1.535) {
              return;
            }
            if (y >= 1.495 && ax < 0.16) {
              outCol = colJerseyDk;
              outRough = 0.80;
              return;
            }

            // Ombros & axilas -> mesmo tecido da camisa
            if (ax >= 0.15 && ax < 0.36 && y >= 1.24) {
              outCol = colJersey * (1.0 + grain * 0.9);
              outRough = 0.82;
              return;
            }

            // Cotovelos -> pele atlética natural (sem bola metálica)
            if (ax >= 0.36 && ax < 0.70 && y >= 1.24) {
              return;
            }

            // Punhos -> base da luva esportiva
            if (ax >= 0.70 && y >= 1.24) {
              outCol = colShorts;
              outRough = 0.76;
              return;
            }

            // Cintura & Tronco -> tecido da camisa / bretelle
            if (y >= 1.01) {
              outCol = colJerseyDk * (1.0 + grain * 0.8);
              outRough = 0.84;
              return;
            }

            // Quadris -> bretelle carbono fosco
            if (y >= 0.68) {
              outCol = colShorts * (1.0 + grain * 0.8);
              outRough = 0.86;
              return;
            }

            // Joelhos -> pele natural
            if (y >= 0.31) {
              return;
            }

            // Tornozelos -> meia branca esportiva
            if (y >= 0.12) {
              outCol = colSock * (1.0 + grain * 0.4);
              outRough = 0.82;
              return;
            }

            // Pés / dedos -> calçado escuro
            outCol = colShorts;
            outRough = 0.64;
          }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 ppJCol;
          float ppJRough;
          float ppJMetal;
          ppEvalJoint(ppJCol, ppJRough, ppJMetal);
          diffuseColor.rgb = ppJCol;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          roughnessFactor = ppJRough;`
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
          metalnessFactor = ppJMetal;`
        );
    };
    return mat;
  }

  function srgbMat(opts) {
    const m = new THREE.MeshStandardMaterial(opts);
    if (m.color) m.color.convertSRGBToLinear();
    if (m.emissive) m.emissive.convertSRGBToLinear();
    return m;
  }

  /**
   * Adiciona camadas finas de equipamento e cabelo presas aos ossos:
   * - Cabelo / rabo de cavalo atlético
   * - Óculos espelhados
   * - Viseira esportiva (Corrida) / Capacete aero ventilado com LED (Bike)
   * - Relógio GPS esportivo no punho esquerdo
   */
  function attachGearLayers(botRoot, palette) {
    const pal = resolvePalette(palette);
    const bones = {};
    botRoot.traverse(o => {
      if (o.isBone) {
        const shortName = (o.name || '').replace(/[:]/g, '').replace(/^mixamorig/, '');
        if (shortName) bones[shortName] = o;
      }
    });

    const disposables = { geos: [], mats: [] };
    const trackGeo = g => { disposables.geos.push(g); return g; };
    const trackMat = m => { disposables.mats.push(m); return m; };

    const mats = {
      shell: trackMat(srgbMat({ color: 0x1d2530, roughness: 0.26, metalness: 0.35 })),
      vent: trackMat(srgbMat({ color: 0x0d1117, roughness: 0.85, metalness: 0.05 })),
      lime: trackMat(srgbMat({ color: pal.accent, roughness: 0.26, metalness: 0.18 })),
      teal: trackMat(srgbMat({ color: pal.secondary, emissive: pal.secondary, emissiveIntensity: 0.30, roughness: 0.28 })),
      visor: trackMat(srgbMat({ color: 0x143844, emissive: 0x0b2430, emissiveIntensity: 0.25, roughness: 0.08, metalness: 0.88 })),
      strap: trackMat(srgbMat({ color: 0x161b22, roughness: 0.82, metalness: 0.04 })),
      hair: trackMat(srgbMat({ color: pal.hair, roughness: 0.50, metalness: 0.05 })),
      rearLed: trackMat(srgbMat({ color: 0xff2b3c, emissive: 0xff2030, emissiveIntensity: 1.5, roughness: 0.2 }))
    };

    const headGearRoot = new THREE.Group();
    // Armature tem escala 0.01 (cm), então escala 100 converte para metros reais
    headGearRoot.scale.setScalar(100);

    // Rabo de cavalo atlético saindo pela abertura traseira da viseira/capacete
    const hairTie = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.018, 0.0045, 6, 14)), mats.lime);
    hairTie.position.set(0, 0.106, -0.098);
    hairTie.rotation.x = 0.35;
    headGearRoot.add(hairTie);

    const ponytailBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.020, 0.028, 0.075, 10)), mats.hair);
    ponytailBase.position.set(0, 0.082, -0.125);
    ponytailBase.rotation.x = -0.78;
    ponytailBase.castShadow = true;
    headGearRoot.add(ponytailBase);

    const ponytailTip = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.026, 0.095, 10)), mats.hair);
    ponytailTip.position.set(0, 0.020, -0.145);
    ponytailTip.rotation.x = -2.85;
    ponytailTip.castShadow = true;
    headGearRoot.add(ponytailTip);

    // Óculos esportivos envolventes (presentes em Corrida e Bike)
    const glasses = new THREE.Group();
    const lensGeo = trackGeo(new THREE.CylinderGeometry(0.100, 0.100, 0.032, 16, 1, true, -Math.PI * 0.34, Math.PI * 0.68));
    const lens = new THREE.Mesh(lensGeo, mats.visor);
    lens.position.set(0, 0.122, 0.025);
    glasses.add(lens);
    const frameRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.099, 0.0045, 6, 18, Math.PI * 0.72)), mats.lime);
    frameRim.rotation.x = Math.PI * 0.5;
    frameRim.rotation.z = -Math.PI * 0.36;
    frameRim.position.set(0, 0.137, 0.025);
    glasses.add(frameRim);
    headGearRoot.add(glasses);

    // Camada de Corrida: viseira esportiva com faixa elástica
    const runGear = new THREE.Group();
    const headband = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.032, 18, 1, true)), mats.strap);
    headband.position.set(0, 0.156, -0.004);
    headband.rotation.x = -0.12;
    runGear.add(headband);
    const bandTrim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.0955, 0.0045, 6, 20)), mats.lime);
    bandTrim.rotation.x = Math.PI * 0.5 - 0.12;
    bandTrim.position.set(0, 0.170, -0.004);
    runGear.add(bandTrim);
    const visorBrim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.122, 0.130, 0.009, 14, 1, false, -Math.PI * 0.28, Math.PI * 0.56)), mats.shell);
    visorBrim.position.set(0, 0.148, 0.018);
    visorBrim.rotation.x = 0.20;
    runGear.add(visorBrim);
    headGearRoot.add(runGear);

    // Camada de Ciclismo: capacete road aero esculpido com entradas de ar e LED traseiro
    const bikeGear = new THREE.Group();
    bikeGear.visible = false;
    const domeGeo = trackGeo(new THREE.SphereGeometry(0.114, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.58));
    const dome = new THREE.Mesh(domeGeo, mats.shell);
    dome.scale.set(1.02, 0.96, 1.24);
    dome.position.set(0, 0.138, -0.010);
    dome.rotation.x = -0.10;
    dome.castShadow = true;
    bikeGear.add(dome);

    // Faixa aero central lima + dutos escuros laterais de ventilação
    const aeroRidge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.022, 0.228)), mats.lime);
    aeroRidge.position.set(0, 0.236, -0.018);
    aeroRidge.rotation.x = -0.12;
    bikeGear.add(aeroRidge);

    [-1, 1].forEach(side => {
      const ventSlot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.014, 0.155)), mats.vent);
      ventSlot.position.set(side * 0.052, 0.218, -0.016);
      ventSlot.rotation.set(-0.12, side * 0.14, side * -0.32);
      bikeGear.add(ventSlot);

      const sideStripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.008, 0.016, 0.155)), mats.teal);
      sideStripe.position.set(side * 0.106, 0.162, -0.018);
      sideStripe.rotation.x = -0.10;
      bikeGear.add(sideStripe);
    });

    const aeroTail = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.062, 0.105, 10)), mats.shell);
    aeroTail.rotation.x = -Math.PI * 0.48;
    aeroTail.scale.set(1.18, 1.0, 0.68);
    aeroTail.position.set(0, 0.172, -0.145);
    bikeGear.add(aeroTail);

    const helmLed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.038, 0.018, 0.014)), mats.rearLed);
    helmLed.position.set(0, 0.160, -0.156);
    bikeGear.add(helmLed);

    const brimRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.110, 0.008, 6, 22)), mats.strap);
    brimRim.rotation.x = Math.PI * 0.5 - 0.10;
    brimRim.scale.set(1.01, 1.22, 1.0);
    brimRim.position.set(0, 0.136, -0.010);
    bikeGear.add(brimRim);

    headGearRoot.add(bikeGear);

    if (bones.Head) {
      bones.Head.add(headGearRoot);
    }

    // Relógio GPS esportivo no punho esquerdo
    const watchGroup = new THREE.Group();
    watchGroup.scale.setScalar(100);
    watchGroup.position.set(24.5, 0, 0);
    const band = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.022, 12)), mats.strap);
    band.rotation.z = Math.PI * 0.5;
    watchGroup.add(band);
    const face = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.024, 0.012, 0.028)), mats.teal);
    face.position.set(0, 0.036, 0.006);
    watchGroup.add(face);
    if (bones.LeftForeArm) {
      bones.LeftForeArm.add(watchGroup);
    }

    return {
      setBikeMode(isBike) {
        runGear.visible = !isBike;
        bikeGear.visible = !!isBike;
      },
      dispose() {
        headGearRoot.parent?.remove(headGearRoot);
        watchGroup.parent?.remove(watchGroup);
        disposables.geos.forEach(g => g.dispose());
        disposables.mats.forEach(m => m.dispose());
      }
    };
  }

  /* ===================================================================
     Proporções anatômicas humanas (~7,5 cabeças) para o Xbot.glb
     -------------------------------------------------------------------
     O Xbot original (altura ~1,806 m, cabeça ~0,24 m ≈ 7,5 cabeças) tem
     silhueta em ampulheta: cintura com ~0,154 m de largura contra ~0,41 m
     no quadril e ~0,45 m nos ombros/deltoides. Aqui corrigimos apenas as
     secções transversais em espaço de bind (X e Z), preservando Y:
       - pés continuam exatamente em y=0 e a altura total não muda;
       - comprimentos ósseos (mixamo/IK) e faixas de cor do traje em Y
         permanecem intactos;
       - a deformação é gravada na geometria compartilhada, sobrevivendo
         às tracks de escala/translação das animações Mixamo (run/walk/idle)
         e sendo reaproveitada por todos os clones/rivais.
     =================================================================== */
  const ANATOMICAL_PROPORTIONS = {
    targetHeadsTall: 7.5,
    heightM: 1.806,
    // Perfil do tronco por altura Y (m): [y, fator largura X, fator profundidade Z]
    torsoProfile: [
      [0.78, 1.000, 1.000],
      [0.86, 1.000, 1.000],
      [0.90, 0.985, 0.990],
      [0.98, 0.995, 1.000],
      [1.04, 1.000, 1.000],
      [1.08, 1.050, 1.010],
      [1.12, 1.580, 1.160],
      [1.14, 1.740, 1.200],
      [1.16, 1.800, 1.240],
      [1.18, 1.690, 1.180],
      [1.20, 1.480, 1.060],
      [1.22, 1.400, 1.020],
      [1.24, 1.340, 1.000],
      [1.28, 1.260, 1.000],
      [1.32, 1.210, 1.000],
      [1.36, 1.150, 1.000],
      [1.42, 1.070, 1.000],
      [1.50, 1.020, 1.000],
      [1.56, 1.000, 1.000],
      [1.62, 1.000, 1.000]
    ],
    // Perfil radial dos braços ao longo de |x| (m): suaviza ombro/cotovelo/punho
    armRadialProfile: [
      [0.16, 0.940],
      [0.20, 0.930],
      [0.30, 0.960],
      [0.40, 0.960],
      [0.44, 0.940],
      [0.50, 0.960],
      [0.60, 0.980],
      [0.69, 0.970],
      [0.74, 1.000],
      [0.90, 1.000]
    ],
    // Perfil radial das pernas por altura Y (m): suaviza coxa/joelho/panturrilha
    legRadialProfile: [
      [0.00, 1.000],
      [0.12, 1.000],
      [0.28, 1.015],
      [0.40, 1.000],
      [0.50, 0.965],
      [0.54, 0.965],
      [0.62, 0.985],
      [0.72, 0.985],
      [0.86, 1.000]
    ],
    limbLengths: { thigh: 1.0, shin: 1.0, upperArm: 1.0, forearm: 1.0 },
    hipHeightScale: 1.0,
    seat: { forwardOffsetM: 0.010, sinkM: 0.006, stanceExtraHalfWidthM: 0.013 }
  };

  function smoothStep01(edge0, edge1, value) {
    const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  function sampleTripleProfile(profile, value, colA, colB) {
    if (value <= profile[0][0]) return [profile[0][colA], profile[0][colB]];
    for (let i = 0; i < profile.length - 1; i++) {
      const a = profile[i];
      const b = profile[i + 1];
      if (value <= b[0]) {
        const t = smoothStep01(a[0], b[0], value);
        return [a[colA] + (b[colA] - a[colA]) * t, a[colB] + (b[colB] - a[colB]) * t];
      }
    }
    const last = profile[profile.length - 1];
    return [last[colA], last[colB]];
  }

  function samplePairProfile(profile, value) {
    if (value <= profile[0][0]) return profile[0][1];
    for (let i = 0; i < profile.length - 1; i++) {
      const a = profile[i];
      const b = profile[i + 1];
      if (value <= b[0]) {
        const t = smoothStep01(a[0], b[0], value);
        return a[1] + (b[1] - a[1]) * t;
      }
    }
    return profile[profile.length - 1][1];
  }

  function warpAnatomicalPosition(x, y, z, out, index) {
    const ax = Math.abs(x);
    const side = x >= 0 ? 1 : -1;
    let nx = x;
    let ny = y;
    let nz = z;

    // 1) Tronco/quadril/cintura/peito: alarga cintura e suaviza transições.
    const torsoYMask = smoothStep01(0.80, 0.88, y) * (1 - smoothStep01(1.50, 1.58, y));
    const torsoXZ = sampleTripleProfile(ANATOMICAL_PROPORTIONS.torsoProfile, y, 1, 2);
    const torsoWeight = (1 - smoothStep01(0.15, 0.235, ax)) * torsoYMask;
    nx = x * (1 + (torsoXZ[0] - 1) * torsoWeight);
    nz = z * (1 + (torsoXZ[1] - 1) * torsoWeight);

    // 2) Braços: reduz ligeiramente deltoide e fecha a transição do cotovelo.
    const armMask = smoothStep01(0.16, 0.23, ax) *
      smoothStep01(1.30, 1.36, y) *
      (1 - smoothStep01(1.53, 1.60, y));
    if (armMask > 0) {
      const armScale = samplePairProfile(ANATOMICAL_PROPORTIONS.armRadialProfile, ax);
      const armBlend = 1 + (armScale - 1) * armMask;
      ny = 1.432 + (ny - 1.432) * armBlend;
      nz = -0.05 + (nz + 0.05) * armBlend;
    }

    // 3) Pernas: suaviza volume de coxa/joelho/panturrilha sem tocar nos pés.
    const legMask = (1 - smoothStep01(0.78, 0.88, y)) * smoothStep01(0.0, 0.025, y);
    if (legMask > 0) {
      const legScale = samplePairProfile(ANATOMICAL_PROPORTIONS.legRadialProfile, y);
      const legBlend = 1 + (legScale - 1) * legMask;
      const legCenterX = side * 0.082;
      nx = legCenterX + (nx - legCenterX) * legBlend;
    }

    out[index] = nx;
    out[index + 1] = ny;
    out[index + 2] = nz;
  }

  /**
   * Rotina idempotente executada em qualquer root passado a enhanceCharacter.
   * Marca o root e a geometria compartilhada para nunca aplicar duas vezes.
   */
  function applyAnatomicalProportions(botRoot) {
    if (!botRoot) return null;
    if (!botRoot.userData) botRoot.userData = {};
    if (botRoot.userData.ppProportions) return botRoot.userData.ppProportions;

    const ap = ANATOMICAL_PROPORTIONS;
    const meshes = [];
    botRoot.traverse(obj => {
      if (obj && obj.isMesh && obj.geometry && obj.geometry.attributes &&
          obj.geometry.attributes.position) {
        meshes.push(obj);
      }
    });

    for (let i = 0; i < meshes.length; i++) {
      const geo = meshes[i].geometry;
      if (!geo.userData) geo.userData = {};
      if (geo.userData.ppAnatomicalProportionsApplied) continue;
      const posAttr = geo.attributes.position;
      const arr = posAttr.array;
      for (let k = 0; k < arr.length; k += 3) {
        warpAnatomicalPosition(arr[k], arr[k + 1], arr[k + 2], arr, k);
      }
      posAttr.needsUpdate = true;
      if (typeof geo.computeVertexNormals === 'function') geo.computeVertexNormals();
      if (typeof geo.computeBoundingBox === 'function') geo.computeBoundingBox();
      if (typeof geo.computeBoundingSphere === 'function') geo.computeBoundingSphere();
      geo.userData.ppAnatomicalProportionsApplied = true;
    }

    const proportions = {
      applied: true,
      targetHeadsTall: ap.targetHeadsTall,
      heightM: ap.heightM,
      waistWidthScale: 1.80,
      hipWidthScale: 0.985,
      shoulderRadialScale: 0.93,
      elbowRadialScale: 0.94,
      kneeRadialScale: 0.965,
      limbLengths: {
        thigh: ap.limbLengths.thigh,
        shin: ap.limbLengths.shin,
        upperArm: ap.limbLengths.upperArm,
        forearm: ap.limbLengths.forearm
      },
      hipHeightScale: ap.hipHeightScale,
      seat: {
        forwardOffsetM: ap.seat.forwardOffsetM,
        sinkM: ap.seat.sinkM,
        stanceExtraHalfWidthM: ap.seat.stanceExtraHalfWidthM
      }
    };
    botRoot.userData.ppProportions = proportions;
    return proportions;
  }

  /**
   * Aplica proporções anatômicas, materiais texturizados em camadas e
   * equipamentos sobre o Xbot.glb preservando topologia e esqueleto.
   */
  function enhanceCharacter(botRoot, renderer, opts) {
    const o = opts || {};
    const pal = resolvePalette(o);
    const proportions = applyAnatomicalProportions(botRoot);
    const ownsWeave = !o.weaveTex;
    const weaveTex = o.weaveTex || createWeaveTexture(renderer);
    const bibTex = createBibTexture(renderer, pal);
    const surfaceMat = createSurfaceMaterial(weaveTex, bibTex, pal);
    const jointsMat = createJointsMaterial(weaveTex, pal);

    botRoot.traverse(obj => {
      if (!obj.isMesh) return;
      const matName = obj.material?.name || '';
      const meshName = obj.name || '';
      if (matName.includes('Joints') || meshName.includes('Joints')) {
        obj.material = jointsMat;
      } else {
        obj.material = surfaceMat;
      }
      obj.castShadow = true;
      obj.receiveShadow = true;
    });

    const gear = attachGearLayers(botRoot, pal);

    return {
      weaveTex,
      proportions,
      setBikeMode: isBike => gear.setBikeMode(isBike),
      dispose() {
        gear.dispose();
        if (ownsWeave) weaveTex.dispose();
        bibTex.dispose();
        surfaceMat.dispose();
        jointsMat.dispose();
      }
    };
  }

  window.PPWorldAvatarLook = {
    enhanceCharacter,
    createWeaveTexture,
    applyAnatomicalProportions,
    ANATOMICAL_PROPORTIONS
  };
})();
