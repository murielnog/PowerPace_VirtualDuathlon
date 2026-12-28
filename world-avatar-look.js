/* =====================================================================
   PowerPace — Camadas & Texturas PBR para Personagem (Xbot.glb)
   Preserva 100% das proporções originais do modelo, adicionando:
   1. Traje técnico multicamadas (macaquinho/camisa de duathlon com bolsos
      traseiros e painéis respiráveis, bretelle carbono, pele atlética
      natural nos membros expostos e articulações integradas por zona
      anatômica — sem aspecto robótico metálico).
   2. Microtextura têxtil hexagonal, costuras e dorsal "POWERPACE 042"
      nítido nas costas via onBeforeCompile.
   3. Camadas de equipamento presas aos ossos sem alterar proporções:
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

  function createBibTexture(renderer) {
    const W = 512, H = 512;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');

    ctx.clearRect(0, 0, W, H);

    // Cartão do número de prova "042" com borda sutil
    ctx.fillStyle = '#f5f7fa';
    ctx.fillRect(24, 36, W - 48, H - 72);
    ctx.strokeStyle = '#d3dbe3';
    ctx.lineWidth = 6;
    ctx.strokeRect(24, 36, W - 48, H - 72);

    // Faixa superior PowerPace
    ctx.fillStyle = '#161d26';
    ctx.fillRect(24, 36, W - 48, 92);
    ctx.fillStyle = '#c6f02b';
    ctx.fillRect(24, 122, W - 48, 14);

    ctx.fillStyle = '#c6f02b';
    ctx.font = '800 50px Barlow Condensed, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('POWERPACE', W / 2, 82);

    // Número grande de prova
    ctx.fillStyle = '#10151c';
    ctx.font = '800 246px Barlow Condensed, Arial, sans-serif';
    ctx.fillText('042', W / 2, 298);

    // Barra inferior de categoria + alfinetes nos 4 cantos
    ctx.fillStyle = '#22bdb0';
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

  function createSurfaceMaterial(weaveTex, bibTex) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      metalness: 0.02,
      skinning: true
    });
    mat.customProgramCacheKey = () => 'pp_avatar_surface_v3';

    mat.onBeforeCompile = shader => {
      shader.uniforms.uWeaveTex = { value: weaveTex };
      shader.uniforms.uBibTex = { value: bibTex };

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

            // Paleta atlética Pro PowerPace (sRGB -> Linear)
            vec3 colJersey   = ppSrgbToLin(vec3(0.135, 0.180, 0.240)); // azul-grafite profundo
            vec3 colJerseyDk = ppSrgbToLin(vec3(0.085, 0.110, 0.148)); // costura / bolso
            vec3 colShorts   = ppSrgbToLin(vec3(0.080, 0.095, 0.120)); // lycra carbono fosca
            vec3 colLime     = ppSrgbToLin(vec3(0.776, 0.941, 0.169)); // #c6f02b PowerPace
            vec3 colTeal     = ppSrgbToLin(vec3(0.155, 0.765, 0.705)); // #27c3b4 turquesa aero
            vec3 colSkin     = ppSrgbToLin(vec3(0.840, 0.595, 0.445)); // pele atlética aquecida
            vec3 colHair     = ppSrgbToLin(vec3(0.140, 0.100, 0.082)); // castanho-escuro natural
            vec3 colSock     = ppSrgbToLin(vec3(0.935, 0.955, 0.975)); // meia aero branca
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
  function createJointsMaterial(weaveTex) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.02,
      skinning: true
    });
    mat.customProgramCacheKey = () => 'pp_avatar_joints_v3';

    mat.onBeforeCompile = shader => {
      shader.uniforms.uWeaveTex = { value: weaveTex };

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
          varying vec3 vBindPos;
          ${GLSL_SUIT_COMMON}

          void ppEvalJoint(out vec3 outCol, out float outRough, out float outMetal) {
            vec3 p = vBindPos;
            float ax = abs(p.x);
            float y = p.y;
            float weave = texture2D(uWeaveTex, vec2(p.x * 13.0 + p.z * 9.0, p.y * 14.0)).r;
            float grain = (weave - 0.5) * 0.14;

            vec3 colJersey   = ppSrgbToLin(vec3(0.135, 0.180, 0.240));
            vec3 colJerseyDk = ppSrgbToLin(vec3(0.085, 0.110, 0.148));
            vec3 colShorts   = ppSrgbToLin(vec3(0.080, 0.095, 0.120));
            vec3 colSkin     = ppSrgbToLin(vec3(0.840, 0.595, 0.445));
            vec3 colSock     = ppSrgbToLin(vec3(0.935, 0.955, 0.975));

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
  function attachGearLayers(botRoot) {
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
      lime: trackMat(srgbMat({ color: 0xc6f02b, roughness: 0.26, metalness: 0.18 })),
      teal: trackMat(srgbMat({ color: 0x22bdb0, emissive: 0x12786e, emissiveIntensity: 0.45, roughness: 0.28 })),
      visor: trackMat(srgbMat({ color: 0x143844, emissive: 0x0b2430, emissiveIntensity: 0.25, roughness: 0.08, metalness: 0.88 })),
      strap: trackMat(srgbMat({ color: 0x161b22, roughness: 0.82, metalness: 0.04 })),
      hair: trackMat(srgbMat({ color: 0x241a15, roughness: 0.50, metalness: 0.05 })),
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

  /**
   * Aplica materiais texturizados em camadas e equipamentos sobre o Xbot.glb
   * mantendo intactas todas as proporções, geometria e esqueleto originais.
   */
  function enhanceCharacter(botRoot, renderer) {
    const weaveTex = createWeaveTexture(renderer);
    const bibTex = createBibTexture(renderer);
    const surfaceMat = createSurfaceMaterial(weaveTex, bibTex);
    const jointsMat = createJointsMaterial(weaveTex);

    botRoot.traverse(o => {
      if (!o.isMesh) return;
      const matName = o.material?.name || '';
      const meshName = o.name || '';
      if (matName.includes('Joints') || meshName.includes('Joints')) {
        o.material = jointsMat;
      } else {
        o.material = surfaceMat;
      }
      o.castShadow = true;
      o.receiveShadow = true;
    });

    const gear = attachGearLayers(botRoot);

    return {
      setBikeMode: isBike => gear.setBikeMode(isBike),
      dispose() {
        gear.dispose();
        weaveTex.dispose();
        bibTex.dispose();
        surfaceMat.dispose();
        jointsMat.dispose();
      }
    };
  }

  window.PPWorldAvatarLook = {
    enhanceCharacter
  };
})();
