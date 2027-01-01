/* =====================================================================
   PowerPace — Motor de Streaming de Alta Densidade (800m / 200m, passo 5m)
   Recicla InstancedMesh compostos: árvores orgânicas multi-copa, pinheiros
   estratificados, palmeiras curvadas, grama 3D, arbustos, prédios com
   cobertura em 2 estilos, bancos ripados, postes curvos, grelhas de
   drenagem, guard-rails, placas rodoviárias, pontes com pilares, céu com
   nuvens volumétricas FBM e oceano reflexivo.
   ===================================================================== */
(() => {
  'use strict';

  const STREAM_ART_CONFIG = {
    grassPerChunk: 38,
    floraPerChunk: 18,
    fernsPerChunk: 24,
    rocksPerChunk: 9,
    nearBiasPower: 1.85,
    roadPolygonOffset: -1,
    roadPolygonOffsetUnits: -2
  };

  const BEHIND = 110;
  const AHEAD = 450;
  const STEP = 5;                  // resolução longitudinal fina (5 m)
  const WIN_LEN = BEHIND + AHEAD;  // 560 m
  const SEG_LEN = WIN_LEN / STEP;  // 112 segmentos
  const ROAD_HALF = 5.1;
  const CHUNK_SIZE = 25;

  // Sem faixa fechada sob [-5.15 .. +5.15] para eliminar Z-fighting com a pista
  const SIDE_OFFSETS = [-220, -155, -108, -68, -40, -23, -13.5, -8.8, -7.8, -5.6, -5.15, 5.15, 5.6, 7.8, 8.8, 13.5, 23, 40, 68, 108, 155, 220];
  const TER_COLS = SIDE_OFFSETS.length;

  // Inclui faixa sob a ponte do km 8 sem aparecer sob falésias normais
  const WATER_OFFSETS = [-70, -26, -10, 0, 10, 22, 48, 110, 210, 340, 480];
  const WATER_COLS = WATER_OFFSETS.length;

  function makeDummy() {
    return new THREE.Object3D();
  }

  function srgbMat(opts) {
    const m = new THREE.MeshStandardMaterial(opts);
    if (opts.color !== undefined && opts.color !== 0xffffff) m.color.convertSRGBToLinear();
    if (opts.emissive !== undefined && opts.emissive !== 0x000000) m.emissive.convertSRGBToLinear();
    return m;
  }

  function paintGeoVerts(geo, fn) {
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
        const cnt = g.attributes.position.count;
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
      }
      if (g.attributes.color) anyColor = true;
      return g;
    });
    let totalVerts = 0;
    nonIdx.forEach(g => { totalVerts += g.attributes.position.count; });
    const pos = new Float32Array(totalVerts * 3);
    const nrm = new Float32Array(totalVerts * 3);
    const uv = new Float32Array(totalVerts * 2);
    const col = anyColor ? new Float32Array(totalVerts * 3) : null;
    if (col) col.fill(1);
    let off = 0;
    nonIdx.forEach(g => {
      const p = g.attributes.position.array;
      const n = g.attributes.normal.array;
      const u = g.attributes.uv.array;
      pos.set(p, off * 3);
      nrm.set(n, off * 3);
      uv.set(u, off * 2);
      if (col && g.attributes.color) col.set(g.attributes.color.array, off * 3);
      off += g.attributes.position.count;
      g.dispose();
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return out;
  }

  /* Construtores de marcos residem exclusivamente em window.PPWorldProps */

  /* Pacers/rivais agora usam clones reais do personagem principal (gerenciados em map3d.js) */

  /* ---------- Criação do Engine de Streaming ---------- */
  function createWorld(scene, texLib, opts) {
    const isMob = !!(opts && opts.mobile);
    const artCfg = isMob
      ? {
          grassPerChunk: 28,
          floraPerChunk: 13,
          fernsPerChunk: 17,
          rocksPerChunk: 7,
          nearBiasPower: STREAM_ART_CONFIG.nearBiasPower
        }
      : STREAM_ART_CONFIG;
    const B = window.PPWorldBiomes;
    const group = new THREE.Group();
    scene.add(group);

    /* ---- 0. Sky Dome com Nuvens Volumétricas FBM, Sol e Estrelas ---- */
    const GLSL_SKY_FBM = `
      float ppHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float ppNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(ppHash(i + vec2(0.0, 0.0)), ppHash(i + vec2(1.0, 0.0)), u.x),
          mix(ppHash(i + vec2(0.0, 1.0)), ppHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float ppFbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < ${isMob ? 3 : 4}; i++) {
          v += a * ppNoise(p);
          p = rot * p * 2.03 + vec2(13.1, 7.7);
          a *= 0.5;
        }
        return v;
      }
      vec3 ppEvalSkyColor(vec3 dir, vec3 zenithCol, vec3 horizonCol, vec3 sunDir, vec3 sunCol, float nightF, float cloudCover) {
        float h = clamp(dir.y, 0.0, 1.0);
        float curve = pow(h, 0.48);
        vec3 col = mix(horizonCol, zenithCol, curve);
        // Bruma dourada suave junto ao horizonte diurno
        float horHaze = exp(-h * 7.5) * (1.0 - nightF * 0.85) * 0.16;
        col = mix(col, mix(horizonCol, vec3(1.0, 0.93, 0.80), 0.45), horHaze);

        float sunDot = max(dot(dir, sunDir), 0.0);
        float mie = pow(sunDot, 6.5) * (0.28 * (1.0 - nightF * 0.72));
        float halo = pow(sunDot, 34.0) * (0.38 * (1.0 - nightF * 0.65));
        float disc = smoothstep(0.9985, 0.9995, sunDot) * (1.42 * (1.0 - nightF * 0.45));
        col += sunCol * (mie + halo + disc);

        // Nuvens cumulus volumosas esculpidas em camadas FBM com topos brancos e base azul-acinzentada
        if (dir.y > 0.015) {
          vec2 cuv = dir.xz / (dir.y * 1.08 + 0.17);
          float c1 = ppFbm(cuv * 0.50 + vec2(1.4, -0.8));
          float c2 = ppFbm(cuv * 1.42 + vec2(-3.2, 2.1));
          ${isMob
            ? 'float c3 = 0.5;\n          float cShape = c1 * 0.68 + c2 * 0.32;'
            : 'float c3 = ppFbm(cuv * 3.10 + vec2(5.1, 1.4));\n          float cShape = c1 * 0.60 + c2 * 0.27 + c3 * 0.13;'
          }
          float thresh = 0.56 - cloudCover * 0.20;
          float density = clamp((cShape - thresh) / 0.24, 0.0, 1.0);
          float cloudAlpha = smoothstep(0.04, 0.45, density) * smoothstep(0.02, 0.10, dir.y) * 0.96;

          vec2 sunStep = sunDir.xz * 0.075;
          float cSun = ppFbm((cuv + sunStep) * 0.50 + vec2(1.4, -0.8));
          float rim = clamp((c1 - cSun) * 7.2 + 0.64 + (c3 - 0.5) * 0.26, 0.16, 1.0);
          float silverLining = pow(sunDot, 5.0) * (1.0 - smoothstep(0.06, 0.26, density)) * 0.42;

          vec3 cloudShadow = mix(horizonCol * 0.68, mix(zenithCol, vec3(0.46, 0.43, 0.40), 0.62), 0.58);
          vec3 cloudLit = mix(vec3(1.0, 0.965, 0.88), sunCol * 1.18, 0.36 + pow(sunDot, 3.0) * 0.42) + vec3(silverLining);
          if (nightF > 0.1) {
            cloudShadow = mix(cloudShadow, vec3(0.03, 0.05, 0.10), nightF);
            cloudLit = mix(cloudLit, vec3(0.16, 0.21, 0.33), nightF);
          }
          vec3 cloudCol = mix(cloudShadow, cloudLit, rim);
          col = mix(col, cloudCol, cloudAlpha);
        }

        // Estrelas pontuais em coordenadas esféricas (sem blocos pixelados)
        if (nightF > 0.25 && dir.y > 0.08) {
          float az = atan(dir.z, dir.x);
          float el = asin(clamp(dir.y, 0.0, 1.0));
          vec2 sp = vec2(az * cos(el * 0.65) * 2.2, el * 2.6) * 84.0;
          vec2 si = floor(sp);
          vec2 sf = fract(sp);
          vec2 center = vec2(0.25) + 0.5 * vec2(ppHash(si), ppHash(si + 17.3));
          float dStar = length(sf - center);
          float rad = 0.09 + ppHash(si + 9.1) * 0.07;
          float star = smoothstep(rad, rad * 0.18, dStar) * step(0.978, ppHash(si + 41.7));
          float nightFade = smoothstep(0.25, 0.7, nightF) * smoothstep(0.08, 0.32, dir.y);
          col += vec3(0.88, 0.93, 1.0) * star * nightFade * 0.95;
        }
        return col;
      }
    `;

    const skyUniforms = {
      uZenithColor: { value: new THREE.Color(0x3b7ec8).convertSRGBToLinear() },
      uHorizonColor: { value: new THREE.Color(0xa6cbe8).convertSRGBToLinear() },
      uSunDir: { value: new THREE.Vector3(0.4, 0.6, -0.7).normalize() },
      uSunColor: { value: new THREE.Color(0xfff5de).convertSRGBToLinear() },
      uNightFactor: { value: 0 },
      uCloudCover: { value: 0.44 }
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vLocalDir;
        void main() {
          vLocalDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uNightFactor;
        uniform float uCloudCover;
        varying vec3 vLocalDir;
        ${GLSL_SKY_FBM}
        void main() {
          vec3 dir = normalize(vLocalDir);
          vec3 col = ppEvalSkyColor(dir, uZenithColor, uHorizonColor, normalize(uSunDir), uSunColor, uNightFactor, uCloudCover);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <encodings_fragment>
        }
      `
    });
    const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(560, 32, 18), skyMat);
    skyMesh.frustumCulled = false;
    skyMesh.renderOrder = -10;
    group.add(skyMesh);

    const parkHorizon = window.PPWorldProps.createParkHorizonBackdrop();
    group.add(parkHorizon);

    /* ---- 1. Malha da pista (passo 5m, 1000m deslizante) ---- */
    const roadVerts = (SEG_LEN + 1) * 2;
    const roadGeo = new THREE.BufferGeometry();
    const roadPos = new Float32Array(roadVerts * 3);
    const roadUv = new Float32Array(roadVerts * 2);
    const roadBio = new Float32Array(roadVerts * 3);
    const roadIdx = [];
    for (let i = 0; i < SEG_LEN; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      roadIdx.push(a, b, c, b, d, c);
    }
    roadGeo.setAttribute('position', new THREE.BufferAttribute(roadPos, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(roadUv, 2));
    roadGeo.setAttribute('aBiome', new THREE.BufferAttribute(roadBio, 3));
    roadGeo.setIndex(roadIdx);

    const roadMat = new THREE.MeshStandardMaterial({
      map: texLib.asphalt.map,
      bumpMap: texLib.asphalt.bumpMap,
      bumpScale: 0.010,
      normalMap: texLib.asphalt.normalMap,
      normalScale: new THREE.Vector2(0.62, 0.62),
      roughnessMap: texLib.asphalt.roughnessMap,
      roughness: 1.0,
      metalness: 0.01,
      envMapIntensity: 0.25,
      polygonOffset: true,
      polygonOffsetFactor: STREAM_ART_CONFIG.roadPolygonOffset,
      polygonOffsetUnits: STREAM_ART_CONFIG.roadPolygonOffsetUnits
    });
    roadMat.customProgramCacheKey = () => 'pp_road_coast_sand_v4';
    roadMat.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           attribute vec3 aBiome;
           varying vec3 vRoadBiome;
           varying vec2 vRoadUv;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vRoadBiome = aBiome;
           vRoadUv = uv;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vRoadBiome;
           varying vec2 vRoadUv;`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           // Acúmulo sutil de areia clara nas margens do asfalto no Litoral (junto ao meio-fio e linhas brancas)
           if (vRoadBiome.z > 0.04) {
             float edgeDist = abs(vRoadUv.x - 0.5) * 2.0;
             float sandGutter = smoothstep(0.74, 0.99, edgeDist);
             float sandNoise = fract(sin(dot(vRoadUv * vec2(22.0, 110.0), vec2(12.9898, 78.233))) * 43758.5453);
             vec3 sandColor = mix(vec3(0.46, 0.34, 0.18), vec3(0.62, 0.48, 0.27), sandNoise);
             float sandAmount = sandGutter * (0.34 + 0.36 * sandNoise) * vRoadBiome.z;
             diffuseColor.rgb = mix(diffuseColor.rgb, sandColor, sandAmount);
           }`
        );
    };
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    roadMesh.frustumCulled = false;
    group.add(roadMesh);

    /* ---- 1b. Meio-fio 3D contínuo de concreto (ambos os lados, rebaixado sobre pontes) ---- */
    const CURB_PROF = [
      { d: 5.06, y: 0.02 },
      { d: 5.08, y: 0.145 },
      { d: 5.26, y: 0.145 },
      { d: 5.30, y: 0.02 }
    ];
    const CURB_PER_SIDE = CURB_PROF.length;
    const curbVerts = (SEG_LEN + 1) * CURB_PER_SIDE * 2;
    const curbGeo = new THREE.BufferGeometry();
    const curbPos = new Float32Array(curbVerts * 3);
    const curbUv = new Float32Array(curbVerts * 2);
    const curbIdx = [];
    for (let side = 0; side < 2; side++) {
      const sOff = side * (SEG_LEN + 1) * CURB_PER_SIDE;
      for (let i = 0; i < SEG_LEN; i++) {
        for (let p = 0; p < CURB_PER_SIDE - 1; p++) {
          const a = sOff + i * CURB_PER_SIDE + p;
          const b = a + 1;
          const c = a + CURB_PER_SIDE;
          const d = c + 1;
          if (side === 0) curbIdx.push(a, c, b, b, c, d);
          else curbIdx.push(a, b, c, b, d, c);
        }
      }
    }
    curbGeo.setAttribute('position', new THREE.BufferAttribute(curbPos, 3));
    curbGeo.setAttribute('uv', new THREE.BufferAttribute(curbUv, 2));
    curbGeo.setIndex(curbIdx);
    const curbMat = srgbMat({
      color: 0xbcb8ae,
      map: texLib.rock,
      bumpMap: texLib.rockBump,
      bumpScale: 0.032,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.16
    });
    const curbMesh = new THREE.Mesh(curbGeo, curbMat);
    curbMesh.receiveShadow = true;
    curbMesh.frustumCulled = false;
    group.add(curbMesh);

    /* ---- 2. Malha de terreno lateral com calçada, meio-fio e valeta ---- */
    const terVerts = (SEG_LEN + 1) * TER_COLS;
    const terGeo = new THREE.BufferGeometry();
    const terPos = new Float32Array(terVerts * 3);
    const terCol = new Float32Array(terVerts * 3);
    const terUv = new Float32Array(terVerts * 2);
    const terBiome = new Float32Array(terVerts * 3);
    const terIdx = [];
    for (let i = 0; i < SEG_LEN; i++) {
      for (let j = 0; j < TER_COLS - 1; j++) {
        if (SIDE_OFFSETS[j] < 0 && SIDE_OFFSETS[j + 1] > 0) continue;
        const a = i * TER_COLS + j;
        const b = a + 1;
        const c = a + TER_COLS;
        const d = c + 1;
        terIdx.push(a, b, c, b, d, c);
      }
    }
    terGeo.setAttribute('position', new THREE.BufferAttribute(terPos, 3));
    terGeo.setAttribute('color', new THREE.BufferAttribute(terCol, 3));
    terGeo.setAttribute('uv', new THREE.BufferAttribute(terUv, 2));
    terGeo.setAttribute('aBiome', new THREE.BufferAttribute(terBiome, 3));
    terGeo.setIndex(terIdx);

    const sandKit = texLib.sand || null;
    const sandUniforms = {
      uSandMap: { value: (sandKit && (sandKit.linearMap || sandKit.map)) || texLib.terrain.map },
      uSandRoughMap: { value: (sandKit && (sandKit.roughnessMap || sandKit.map)) || texLib.terrain.map },
      uSandMean: { value: new THREE.Vector3(
        ...((sandKit && sandKit.meanLinear) || [0.56, 0.34, 0.14])
      ) }
    };
    const creekBridgeDef = B.BRIDGES.find(b => b.type === 'coast') || null;
    const viaductBridgeDef = B.BRIDGES.find(b => b.type === 'viaduct') || null;
    const bridgeUniforms = {
      uCreekStart: { value: creekBridgeDef ? creekBridgeDef.start : 7945 },
      uCreekEnd: { value: creekBridgeDef ? creekBridgeDef.end : 8055 }
    };
    const terMat = new THREE.MeshStandardMaterial({
      map: texLib.terrain.map,
      bumpMap: texLib.terrain.bumpMap,
      bumpScale: 0.14,
      normalMap: texLib.terrain.normalMap,
      normalScale: new THREE.Vector2(0.58, 0.58),
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.16
    });
    terMat.customProgramCacheKey = () => 'pp_ter_splat_v18_coast_sand';
    terMat.onBeforeCompile = shader => {
      shader.uniforms.uSandMap = sandUniforms.uSandMap;
      shader.uniforms.uSandRoughMap = sandUniforms.uSandRoughMap;
      shader.uniforms.uSandMean = sandUniforms.uSandMean;
      shader.uniforms.uCreekStart = bridgeUniforms.uCreekStart;
      shader.uniforms.uCreekEnd = bridgeUniforms.uCreekEnd;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           attribute vec3 aBiome;
           varying vec4 vTerDetail;
           varying vec3 vTerBiome;
           varying float vTerCamDist;
           varying float vTerParkMask;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec2 terCoord = uv / 0.22;
           vTerDetail = vec4(terCoord.x, terCoord.y, clamp(normal.y, 0.0, 1.0), position.y);
           vTerBiome = aBiome;
           vTerCamDist = length(cameraPosition - (modelMatrix * vec4(transformed, 1.0)).xyz);
           #ifdef USE_COLOR
             vTerParkMask = smoothstep(2.1, 3.0, color.g / max(color.r, 0.004));
           #else
             vTerParkMask = 0.0;
           #endif`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec4 vTerDetail;
           varying vec3 vTerBiome;
           varying float vTerCamDist;
           varying float vTerParkMask;
           uniform sampler2D uSandMap;
           uniform sampler2D uSandRoughMap;
           uniform vec3 uSandMean;
           uniform float uCreekStart;
           uniform float uCreekEnd;
           float terHash(vec2 p) {
             return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
           }
           float terNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(terHash(i), terHash(i + vec2(1.0, 0.0)), u.x),
               mix(terHash(i + vec2(0.0, 1.0)), terHash(i + vec2(1.0, 1.0)), u.x),
               u.y
             );
           }`
        )
        .replace(
          '#include <color_fragment>',
          `vec3 terMapTex = diffuseColor.rgb;
           #include <color_fragment>
           float sdAbs = abs(vTerDetail.x);
           vec2 mCoord = vTerDetail.xy;

           // Ruído multi-escala (macro / médio / micro) para eliminar repetição e aspecto plástico
           float nMacro = terNoise(mCoord * 0.11);
           float nMid = terNoise(mCoord * 0.78 + vec2(4.2, -1.9));
           float nMicro = terNoise(mCoord * 4.65 + vec2(-7.1, 3.3));
           float soilVar = (nMacro - 0.5) * 0.34 + (nMid - 0.5) * 0.22 + (nMicro - 0.5) * 0.14;
           float natMask = smoothstep(5.2, 8.8, sdAbs);
           diffuseColor.rgb *= (1.0 + soilVar * (0.28 + 0.72 * natMask));

           // Acostamento de cascalho/terra marrom quente e calçada com oclusão de meio-fio
           float shoulderMask = (1.0 - smoothstep(5.20, 7.25, sdAbs));
           vec3 gravelCol = mix(vec3(0.085, 0.072, 0.055), vec3(0.16, 0.135, 0.105), clamp(nMid * 0.62 + nMicro * 0.38, 0.0, 1.0));
           float curbShadow = 1.0 - 0.22 * (1.0 - smoothstep(5.15, 5.75, sdAbs));
           float swZone = smoothstep(5.20, 5.45, sdAbs) * (1.0 - smoothstep(7.20, 7.65, sdAbs)) * vTerBiome.x;
           float joint = smoothstep(0.055, 0.0, abs(fract(mCoord.y * 0.40) - 0.5));
           diffuseColor.rgb = mix(diffuseColor.rgb, gravelCol, shoulderMask * (0.34 + 0.32 * vTerBiome.y) * natMask);
           diffuseColor.rgb *= mix(1.0, curbShadow * (1.0 - joint * 0.12), max(swZone * (1.0 - natMask * 0.65), shoulderMask * 0.65));

           // Trilha sinuosa de terra batida no gramado esquerdo do Parque (mascarada por vTerParkMask)
           if (vTerParkMask > 0.05 && vTerBiome.x > 0.25 && mCoord.x < -7.4 && mCoord.x > -22.0) {
             float pathCenter = -12.2 + sin(mCoord.y * 0.055) * 2.4 + cos(mCoord.y * 0.025) * 1.1;
             float pathDist = abs(mCoord.x - pathCenter + (nMid - 0.5) * 0.55);
             float pathMask = (1.0 - smoothstep(0.95, 1.85, pathDist)) * vTerParkMask * smoothstep(0.70, 0.88, vTerDetail.z);
             vec3 dirtDark = vec3(0.18, 0.13, 0.08);
             vec3 dirtLight = vec3(0.30, 0.22, 0.14);
             vec3 dirtCol = mix(dirtDark, dirtLight, clamp(nMid * 0.55 + nMicro * 0.45, 0.0, 1.0));
             diffuseColor.rgb = mix(diffuseColor.rgb, dirtCol, pathMask * 0.86);
           }

           // Contraste suave entre manchas douradas de sol e musgo sombreado no parque
           float sunPatch = smoothstep(0.48, 0.80, nMacro) * vTerParkMask * vTerBiome.x * natMask;
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.09, 0.76), sunPatch * 0.38);

           // Serra / Floresta: musgo verde rico + terra/agulhas + rocha granítica fraturada preservando microtextura
           if (vTerBiome.y > 0.02) {
             float mtnW = vTerBiome.y;
             float mtnFloorMix = clamp(nMacro * 0.54 + nMid * 0.46, 0.0, 1.0);
             vec3 pineEarth = mix(vec3(0.085, 0.066, 0.042), vec3(0.155, 0.120, 0.078), nMicro);
             vec3 alpineMoss = mix(vec3(0.070, 0.135, 0.038), vec3(0.140, 0.235, 0.070), clamp(nMacro * 0.5 + nMid * 0.5, 0.0, 1.0));
             vec3 forestFloor = mix(pineEarth, alpineMoss, smoothstep(0.28, 0.68, mtnFloorMix));

             float strataWarp = nMacro * 3.8 + nMid * 1.9;
             float strataBand = terNoise(vec2(mCoord.x * 0.22 + mCoord.y * 0.14, vTerDetail.w * 0.62 + strataWarp));
             float strataFine = terNoise(vec2(mCoord.y * 0.55 - mCoord.x * 0.30, vTerDetail.w * 1.65 + strataWarp * 0.6));
             float fracture = smoothstep(0.22, 0.64, strataFine);
             vec3 mtnRockDark = vec3(0.115, 0.110, 0.100);
             vec3 mtnRockWarm = vec3(0.300, 0.285, 0.255);
             vec3 mtnCliff = mix(mtnRockDark, mtnRockWarm, clamp(strataBand * 0.62 + nMicro * 0.38, 0.0, 1.0));
             mtnCliff *= (0.72 + 0.34 * fracture);

             // Encostas íngremes (normal.y <= 0.72) e afloramentos rochosos orgânicos
             float slopeFactor = smoothstep(0.82, 0.55, vTerDetail.z);
             float outcropNoise = smoothstep(0.54, 0.78, nMacro * 0.68 + nMid * 0.32) * smoothstep(0.86, 0.62, vTerDetail.z);
             float mtnRockMask = clamp(max(slopeFactor, outcropNoise * 0.85), 0.0, 1.0) * smoothstep(6.6, 13.0, sdAbs);
             vec3 mtnCol = mix(forestFloor, mtnCliff, mtnRockMask);
             vec3 mtnGravel = mix(vec3(0.068, 0.058, 0.044), vec3(0.124, 0.106, 0.082), clamp(nMid * 0.62 + nMicro * 0.38, 0.0, 1.0));
             mtnCol = mix(mtnCol, mtnGravel, shoulderMask * 0.80);
             mtnCol *= clamp(terMapTex * 1.48, vec3(0.55), vec3(1.36));
             diffuseColor.rgb = mix(diffuseColor.rgb, mtnCol, mtnW * natMask);
           }

           // Litoral / Mirante: falésias em terracota/calcário estratificado por inclinação + areia dourada e restinga
           if (vTerBiome.z > 0.02) {
             float coastW = vTerBiome.z;
             float slope = vTerDetail.z;
             float isCliffSide = 1.0 - smoothstep(-9.5, -3.5, mCoord.x);

             // Estratificação geológica da falésia (veios horizontais em terracota e calcário quente; cores lineares)
             float strataW = nMacro * 3.2 + nMid * 1.6;
             float strataMain = terNoise(vec2(mCoord.y * 0.16, vTerDetail.w * 0.62 + strataW));
             float strataFine = terNoise(vec2(mCoord.y * 0.60 - mCoord.x * 0.20, vTerDetail.w * 1.55 + strataW * 0.7));
             float strataLayer = terNoise(vec2(mCoord.y * 0.05 + strataW * 0.08, vTerDetail.w * 2.35));
             vec3 terraCotta = mix(vec3(0.22, 0.075, 0.028), vec3(0.47, 0.19, 0.070), clamp(strataMain * 0.72 + strataLayer * 0.28, 0.0, 1.0));
             vec3 limestone = mix(vec3(0.38, 0.26, 0.135), vec3(0.63, 0.47, 0.275), clamp(strataFine * 0.68 + strataLayer * 0.32, 0.0, 1.0));
             vec3 cliffRock = mix(terraCotta, limestone, smoothstep(0.34, 0.68, nMid * 0.48 + strataFine * 0.52));
             cliffRock *= 0.86 + 0.26 * smoothstep(0.25, 0.75, strataLayer);

             // Rocha exposta em faces íngremes (normal.y baixo) e faixas da parede da falésia; areia nas encostas suaves
             float cliffSlope = 1.0 - smoothstep(0.70, 0.97, slope);
             float cliffWall = smoothstep(8.0, 12.5, -mCoord.x) * (1.0 - smoothstep(34.0, 48.0, -mCoord.x));
             float rockPatch = smoothstep(0.38, 0.70, nMid * 0.50 + strataMain * 0.50);
             float cliffMask = clamp(cliffSlope * 1.20 + cliffWall * (0.20 + 0.70 * rockPatch), 0.0, 1.0) * isCliffSide;

             // Areia dourada seca na praia alta e areia úmida compactada perto da água (linear)
             vec3 goldenSand = mix(vec3(0.46, 0.30, 0.125), vec3(0.64, 0.45, 0.205), nMid);
             vec3 dampSand = mix(vec3(0.21, 0.15, 0.080), vec3(0.32, 0.24, 0.13), nMicro);
             float wetBeach = smoothstep(16.0, 64.0, mCoord.x);
             vec3 beachSand = mix(goldenSand, dampSand, wetBeach);

             // Textura procedural de areia: grão fino/médio, ondulações de vento, conchas/pedriscos e faixa de sargaço
             float sandGrain = terNoise(mCoord * 12.0 + vec2(2.3, -4.1));
             float sandSpeck = terNoise(mCoord * 29.0 + vec2(-6.4, 1.8));
             float sandMed = terNoise(mCoord * 2.4 + vec2(5.4, -3.7));
             float sandFine = terNoise(mCoord * 6.8 + vec2(-2.8, 4.9));
             float rippleWarp = nMid * 4.8 + nMacro * 1.9;
             float windRipple = sin(mCoord.y * 1.85 + mCoord.x * 0.95 + rippleWarp) * 0.5 + 0.5;
             float duneRipple = sin(mCoord.y * 2.60 + mCoord.x * 1.10 + sandMed * 5.5) * 0.5 + 0.5;
             beachSand *= 0.91 + 0.10 * sandGrain + 0.15 * windRipple;
             beachSand *= 0.94 + 0.12 * sandSpeck;
             beachSand *= 0.86 + 0.15 * sandMed + 0.11 * sandFine + 0.10 * duneRipple;
             float shellFleck = smoothstep(0.86, 0.99, terNoise(mCoord * 21.0 + vec2(8.7, -2.2)));
             beachSand = mix(beachSand, vec3(0.62, 0.54, 0.40), shellFleck * 0.30 * (1.0 - wetBeach * 0.6));

             // Mapa PBR dedicado de areia (microgrãos, quartzo, conchas e ondulações) modula a areia da praia
             vec3 sandTexA = texture2D(uSandMap, mCoord * 0.085 + vec2(0.17, 0.31)).rgb;
             vec3 sandTexB = texture2D(uSandMap, mCoord * 0.23 + vec2(0.63, 0.47)).rgb;
             vec3 sandTex = mix(sandTexA, sandTexB, 0.34);
             vec3 sandDetail = clamp(sandTex / max(uSandMean, vec3(0.05)), vec3(0.45), vec3(1.75));
             beachSand *= mix(vec3(1.0), sandDetail, 0.42);
             beachSand *= mix(1.0, 0.92, wetBeach);
             // Faixa escura de sargaço/restos vegetais na linha de maré visível + manchas na areia seca
             float wrack = (1.0 - smoothstep(1.2, 2.6, abs(mCoord.x - 13.8))) * smoothstep(0.42, 0.68, nMid * 0.6 + nMacro * 0.4);
             float wrackPatch = smoothstep(0.60, 0.78, terNoise(mCoord * 1.35 + vec2(-3.2, 6.1)))
                              * smoothstep(8.4, 10.5, mCoord.x) * (1.0 - smoothstep(15.5, 18.0, mCoord.x));
             beachSand = mix(beachSand, vec3(0.095, 0.070, 0.034), clamp(wrack * 0.55 + wrackPatch * 0.30, 0.0, 0.62));

             // Mato/capim de praia e restinga rasteira em manchas sobre a areia seca
             float weedPatch = terNoise(mCoord * 0.62 + vec2(3.1, 7.2));
             float weedFine = terNoise(mCoord * 2.7 + vec2(-1.4, 5.6));
             float weedMask = smoothstep(0.46, 0.66, weedPatch * 0.60 + weedFine * 0.40)
                            * smoothstep(7.4, 9.4, mCoord.x) * (1.0 - smoothstep(13.8, 17.8, mCoord.x));
             vec3 weedCol = mix(vec3(0.055, 0.095, 0.022), vec3(0.17, 0.19, 0.045), clamp(weedFine, 0.0, 1.0));
             beachSand = mix(beachSand, weedCol, weedMask * 0.86);

             // Vegetação de restinga verde-oliva em manchas no topo e nas bordas suaves da falésia
             vec3 restingaScrub = mix(vec3(0.080, 0.120, 0.028), vec3(0.175, 0.225, 0.062), clamp(nMacro * 0.6 + nMid * 0.4, 0.0, 1.0));
             float scrubPatch = smoothstep(0.38, 0.68, nMacro * 0.60 + nMid * 0.40);
             float ridgeScrub = scrubPatch * smoothstep(13.0, 28.0, -mCoord.x) * (1.0 - cliffSlope * 0.55);

             vec3 coastCol = mix(beachSand, restingaScrub, ridgeScrub * 0.72 * isCliffSide);
             coastCol = mix(coastCol, cliffRock, cliffMask * (1.0 - ridgeScrub * 0.42));

             // Tufos de mato/restinga rasteira espalhados sobre a duna e encostas suaves da falésia
             float duneWeedN = terNoise(mCoord * 0.95 + vec2(-1.7, 3.4)) * 0.58 + terNoise(mCoord * 3.8 + vec2(4.2, -2.1)) * 0.42;
             float duneWeed = smoothstep(0.55, 0.72, duneWeedN) * smoothstep(8.5, 11.5, -mCoord.x)
                            * (1.0 - smoothstep(34.0, 44.0, -mCoord.x)) * (1.0 - smoothstep(0.72, 0.93, slope)) * isCliffSide;
             vec3 duneWeedCol = mix(vec3(0.085, 0.120, 0.030), vec3(0.200, 0.220, 0.055), clamp(duneWeedN, 0.0, 1.0));
             coastCol = mix(coastCol, duneWeedCol, duneWeed * 0.72);

             // Textura forte de grão/ondulação de areia na duna e encostas (evita aspecto marmorizado liso)
             float duneMed = terNoise(mCoord * 1.9 + vec2(4.6, -5.2));
             float duneFine = terNoise(mCoord * 5.8 + vec2(-3.9, 2.4));
             float duneSpeck = terNoise(mCoord * 15.0 + vec2(2.2, 7.3));
             float duneWave = sin(mCoord.y * 2.10 + mCoord.x * 1.25 + duneMed * 5.5) * 0.5 + 0.5;
             coastCol *= 0.84 + 0.20 * duneMed + 0.16 * duneFine + 0.08 * duneSpeck + 0.11 * duneWave;
             float coastSpeckDark = smoothstep(0.86, 0.99, terNoise(mCoord * 24.0 + vec2(5.5, -1.7)));
             coastCol *= 1.0 - 0.16 * coastSpeckDark;
             coastCol *= clamp(terMapTex * 1.22, vec3(0.60), vec3(1.22));

             // Margens úmidas de areia escura ao redor do canal da ponte costeira (km 8)
             float sCreekMod = mod(vTerDetail.y, 10000.0);
             float creekBand = smoothstep(uCreekStart - 14.0, uCreekStart + 6.0, sCreekMod)
                             * (1.0 - smoothstep(uCreekEnd - 6.0, uCreekEnd + 14.0, sCreekMod));
             float creekWet = creekBand * (1.0 - smoothstep(18.0, 46.0, abs(mCoord.x)));
             vec3 creekWetSand = mix(vec3(0.105, 0.082, 0.050), vec3(0.235, 0.180, 0.105), clamp(nMid * 0.55 + nMicro * 0.45, 0.0, 1.0));
             creekWetSand *= 0.86 + 0.22 * smoothstep(0.2, 0.8, duneFine);
             coastCol = mix(coastCol, creekWetSand, creekWet * 0.82 * (1.0 - cliffMask * 0.45));

             diffuseColor.rgb = mix(diffuseColor.rgb, coastCol, coastW * natMask);
           }

           // Rocha exposta suave para outros biomas em encostas muito íngremes
           float otherSlope = smoothstep(0.65, 0.36, vTerDetail.z) * smoothstep(9.0, 20.0, sdAbs) * (1.0 - vTerBiome.y) * (1.0 - vTerBiome.z);
           float oBand = terNoise(vec2(mCoord.x * 0.25 + mCoord.y * 0.15, vTerDetail.w * 0.65 + nMacro * 3.4));
           vec3 cliffRock = mix(vec3(0.150, 0.140, 0.125), vec3(0.290, 0.270, 0.235), clamp(oBand * 0.62 + nMicro * 0.38, 0.0, 1.0)) * clamp(terMapTex * 1.38, vec3(0.6), vec3(1.3));
           diffuseColor.rgb = mix(diffuseColor.rgb, cliffRock, otherSlope * 0.58);`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           // Rugosidade PBR da areia: seca e fosca (~0.95) na praia alta; úmida e com leve brilho (~0.50) perto da água
           float rSandSide = smoothstep(-1.0, 3.0, mCoord.x) * smoothstep(0.72, 0.92, vTerDetail.z);
           float rCreekMod = mod(vTerDetail.y, 10000.0);
           float rCreekBand = smoothstep(uCreekStart - 14.0, uCreekStart + 6.0, rCreekMod)
                            * (1.0 - smoothstep(uCreekEnd - 6.0, uCreekEnd + 14.0, rCreekMod));
           float rCreekWet = rCreekBand * (1.0 - smoothstep(18.0, 46.0, abs(mCoord.x)));
           float rSandMask = clamp(vTerBiome.z * max(rSandSide, rCreekWet * 0.9), 0.0, 1.0);
           if (rSandMask > 0.001) {
             float rWet = max(smoothstep(16.0, 64.0, mCoord.x), rCreekWet);
             vec2 rSandUv = mCoord * 0.085 + vec2(0.17, 0.31);
             float rSandTex = texture2D(uSandRoughMap, rSandUv).g;
             float sandRough = mix(0.95, 0.50, rWet) * mix(0.90, 1.08, rSandTex);
             roughnessFactor = mix(roughnessFactor, clamp(sandRough, 0.44, 0.97), rSandMask);
           }`
        )
        .replace(
          '#include <fog_fragment>',
          `#include <fog_fragment>
           #ifdef USE_FOG
             float terHorFade = smoothstep(265.0, 430.0, vTerCamDist);
             float latFade = smoothstep(148.0, 215.0, abs(vTerDetail.x));
             float edgeFade = max(terHorFade, latFade);
             gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, edgeFade * 0.96);
           #endif`
        );
    };
    const terMesh = new THREE.Mesh(terGeo, terMat);
    terMesh.receiveShadow = true;
    terMesh.frustumCulled = false;
    group.add(terMesh);

    /* ---- 3. Oceano reflexivo amostrando nuvens e gradiente do céu ---- */
    const waterVerts = (SEG_LEN + 1) * WATER_COLS;
    const waterGeo = new THREE.BufferGeometry();
    const waterPos = new Float32Array(waterVerts * 3);
    const waterUv = new Float32Array(waterVerts * 2);
    const waterIdx = [];
    for (let i = 0; i < SEG_LEN; i++) {
      for (let j = 0; j < WATER_COLS - 1; j++) {
        const a = i * WATER_COLS + j;
        const b = a + 1;
        const c = a + WATER_COLS;
        const d = c + 1;
        waterIdx.push(a, b, c, b, d, c);
      }
    }
    waterGeo.setAttribute('position', new THREE.BufferAttribute(waterPos, 3));
    waterGeo.setAttribute('uv', new THREE.BufferAttribute(waterUv, 2));
    waterGeo.setIndex(waterIdx);

    const waterUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5).normalize() },
      uSunColor: { value: new THREE.Color(0xfff1cf).convertSRGBToLinear() },
      uZenithColor: { value: new THREE.Color(0x115ed0).convertSRGBToLinear() },
      uSkyColor: { value: new THREE.Color(0xb6dbf5).convertSRGBToLinear() },
      uDeepColor: { value: new THREE.Color(0x041c3e).convertSRGBToLinear() },
      uShallowColor: { value: new THREE.Color(0x0a7a73).convertSRGBToLinear() },
      uFogColor: { value: new THREE.Color(0xb8def6).convertSRGBToLinear() },
      uFogDensity: { value: 0.00048 },
      uNightFactor: { value: 0 },
      uCloudCover: { value: 0.52 }
    };
    const waterMat = new THREE.ShaderMaterial({
      uniforms: waterUniforms,
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorldPos;
        varying float vShoreDist;
        void main() {
          vShoreDist = uv.x;
          vec3 p = position;
          float waveScale = smoothstep(8.0, 28.0, abs(uv.x));
          float w1 = sin(p.x * 0.12 + uTime * 0.9) * 0.18;
          float w2 = cos(p.z * 0.10 - uTime * 0.75) * 0.15;
          p.y += (w1 + w2) * waveScale;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uZenithColor;
        uniform vec3 uSkyColor;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uNightFactor;
        uniform float uCloudCover;
        varying vec3 vWorldPos;
        varying float vShoreDist;
        ${GLSL_SKY_FBM}
        void main() {
          vec3 V = normalize(cameraPosition - vWorldPos);
          // Ondulações multi-escala orgânicas do oceano (cristas mais vivas para reflexos solares)
          vec2 wp2 = vWorldPos.xz;
          float nx = sin(wp2.x * 0.72 + wp2.y * 0.34 + uTime * 1.15) * 0.068
                   + cos(wp2.y * 1.38 - wp2.x * 0.52 - uTime * 0.85) * 0.048
                   + sin(wp2.x * 3.10 + wp2.y * 2.40 + uTime * 1.75) * 0.026;
          float nz = cos(wp2.y * 0.88 - wp2.x * 0.38 + uTime * 0.98) * 0.068
                   + sin(wp2.x * 1.48 + wp2.y * 0.64 + uTime * 0.74) * 0.048
                   + cos(wp2.y * 2.95 - wp2.x * 2.15 - uTime * 1.60) * 0.026;
          vec3 N = normalize(vec3(nx, 1.0, nz));

          float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 4.4);
          float deepMix = smoothstep(8.0, 72.0, abs(vShoreDist));
          vec3 waterBody = mix(uShallowColor, uDeepColor, deepMix) * 0.85;

          vec3 sunD = normalize(uSunDir);
          vec3 R = reflect(-V, N);
          R.y = max(0.03, R.y);
          ${isMob
            ? 'float rH = clamp(R.y, 0.0, 1.0);\n          vec3 skyRefl = mix(uSkyColor, uZenithColor, pow(rH, 0.48)) + uSunColor * pow(max(dot(R, sunD), 0.0), 8.0) * (0.34 * (1.0 - uNightFactor * 0.65));'
            : 'vec3 skyRefl = ppEvalSkyColor(R, uZenithColor, uSkyColor, sunD, uSunColor, uNightFactor, uCloudCover);'
          }

          // Fresnel contido e reflexo do céu puxado para azul profundo (mar escuro em ângulos rasantes)
          vec3 seaRefl = skyRefl * vec3(0.40, 0.60, 0.88);
          vec3 col = mix(waterBody, seaRefl, clamp(fresnel * 0.18 + 0.02, 0.0, 0.26));
          vec3 H = normalize(sunD + V);
          float specSharp = pow(max(dot(N, H), 0.0), 240.0) * 3.2;
          float specSheen = pow(max(dot(N, H), 0.0), 42.0) * 0.42;
          col += uSunColor * (specSharp + specSheen);

          // Arrebentação: espuma branca na linha d'água e faixas de ondas quebrando mais ao largo
          float shoreDistAbs = abs(vShoreDist);
          float surfWave = sin(shoreDistAbs * 0.42 - uTime * 1.6 + vWorldPos.z * 0.08) * 0.5 + 0.5;
          float surfWash = sin(shoreDistAbs * 0.88 - uTime * 2.2) * 0.5 + 0.5;
          float shoreNear = 1.0 - smoothstep(11.0, 42.0, shoreDistAbs);
          float surfLine = smoothstep(0.44, 0.80, surfWave * 0.68 + surfWash * 0.32) * shoreNear;
          float beachContact = 1.0 - smoothstep(10.8, 18.5, shoreDistAbs);
          float breakersZone = smoothstep(30.0, 42.0, shoreDistAbs) * (1.0 - smoothstep(74.0, 108.0, shoreDistAbs));
          float breakersPhase = sin(shoreDistAbs * 0.20 - uTime * 1.15 + sin(vWorldPos.z * 0.06) * 1.7) * 0.5 + 0.5;
          float breakers = smoothstep(0.88, 0.995, breakersPhase) * breakersZone;
          float totalFoam = clamp(surfLine * 0.66 + beachContact * 0.52 + breakers * 0.30, 0.0, 0.84);
          vec3 foamColor = vec3(0.90, 0.95, 0.97);
          col = mix(col, foamColor, totalFoam * 0.68);

          float dist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
          float horFade = smoothstep(360.0, 500.0, dist);
          col = mix(col, uFogColor, clamp(max(fogFactor, horFade * 0.62), 0.0, 1.0));
          gl_FragColor = vec4(col, 0.96);
          #include <tonemapping_fragment>
          #include <encodings_fragment>
        }
      `,
      transparent: true
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.frustumCulled = false;
    waterMesh.visible = false;
    group.add(waterMesh);

    /* ---- 4. Kits Modulares & Pools Instanciados (window.PPWorldProps) ---- */
    const P = window.PPWorldProps;
    const PC = P.PROPS_CONFIG;

    const MAX = {
      urbanTrunk: 340,
      urbanCrown: 340,
      pineTrunk: 540,
      pineTop: 540,
      palmTrunk: 340,
      palmCrown: 340,
      grass: 2800,
      parkLawn: 3800,
      serraSoil: 1150,
      groundFlora: 960,
      fern: 1200,
      shrub: 780,
      hedge: 120,
      buildingModern: 60,
      buildingClassic: 60,
      buildingDistant: 120,
      buildingRoof: 120,
      lampPole: 96,
      lampGlow: 96,
      coastLampPole: 64,
      coastLampGlow: 64,
      benchWood: 64,
      benchMetal: 64,
      drainGrate: 90,
      guardrail: 420,
      guardrailPost: 420,
      stoneWall: 260,
      ironFence: 140,
      boardwalkRail: 96,
      delineator: 170,
      sideStreet: 60,
      signCurve: 32,
      signRoute: 32,
      bridgePier: 36,
      bridgeRail: 88,
      rockA: 240,
      rockB: 240,
      rockC: 200,
      rockCoastA: 120,
      rockCoastB: 120,
      rockCoastC: 120,
      rockCoast: 110,
      cliffA: 120,
      cliffB: 120,
      brokenBranch: 160
    };

    const foliageUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5).normalize() }
    };

    function applyFoliageShader(mat, swayAmp, groundRootAO) {
      const hasRootAO = groundRootAO === true;
      const upBlend = hasRootAO ? 0.94 : (typeof groundRootAO === 'number' ? groundRootAO : 0.0);
      const isGround = hasRootAO;
      mat.customProgramCacheKey = () => `pp_foliage_v9_${swayAmp}_${hasRootAO ? 1 : 0}_${upBlend.toFixed(2)}`;
      mat.onBeforeCompile = shader => {
        shader.uniforms.uTime = foliageUniforms.uTime;
        shader.uniforms.uSunDir = foliageUniforms.uSunDir;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
             uniform float uTime;
             varying float vFolUvY;
             varying vec3 vFolWorldPos;
             varying vec3 vFolUpView;`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             vFolUvY = uv.y;
             vec3 instOff = vec3(0.0);
             #ifdef USE_INSTANCING
               instOff = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
             #endif
             float bend = ${isGround ? 'clamp(uv.y, 0.0, 1.0)' : 'smoothstep(2.0, 7.5, position.y)'};
             float breeze = sin(uTime * 1.85 + instOff.x * 0.45 + instOff.z * 0.45 + position.x * 1.6);
             transformed.x += breeze * ${swayAmp.toFixed(3)} * bend;
             transformed.z += cos(uTime * 1.45 + instOff.z * 0.55) * ${(swayAmp * 0.55).toFixed(3)} * bend;
             vec4 folWp = modelMatrix * vec4(transformed + instOff, 1.0);
             vFolWorldPos = folWp.xyz;
             vFolUpView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);`
          );
        let frag = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
             uniform vec3 uSunDir;
             varying float vFolUvY;
             varying vec3 vFolWorldPos;
             varying vec3 vFolUpView;`
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
             ${hasRootAO ? 'diffuseColor.rgb *= mix(0.78, 1.12, clamp(vFolUvY, 0.0, 1.0));' : ''}
             vec3 folView = normalize(cameraPosition - vFolWorldPos);
             float sss = pow(clamp(dot(-folView, normalize(uSunDir)), 0.0, 1.0), 2.8);
             diffuseColor.rgb += diffuseColor.rgb * (0.48 * sss);`
          );
        if (upBlend > 0.01) {
          frag = frag.replace(
            '#include <normal_fragment_begin>',
            `#include <normal_fragment_begin>
             normal = normalize(mix(normal, normalize(vFolUpView), ${upBlend.toFixed(2)}));`
          );
        }
        shader.fragmentShader = frag;
      };
      return mat;
    }

    const mats = P.createMaterialLibrary(texLib, applyFoliageShader);

    // Calçada contínua 3D de concreto para o Parque / Cidade (ambos os lados)
    const SW_PROF = [
      { d: 5.24, u: 0.00, skirt: false },
      { d: 6.22, u: 0.48, skirt: false },
      { d: 7.20, u: 0.94, skirt: false },
      { d: 7.36, u: 1.00, skirt: true }
    ];
    const SW_PER_SIDE = SW_PROF.length;
    const swVerts = (SEG_LEN + 1) * SW_PER_SIDE * 2;
    const swGeo = new THREE.BufferGeometry();
    const swPos = new Float32Array(swVerts * 3);
    const swUv = new Float32Array(swVerts * 2);
    const swIdx = [];
    for (let side = 0; side < 2; side++) {
      const sOff = side * (SEG_LEN + 1) * SW_PER_SIDE;
      for (let i = 0; i < SEG_LEN; i++) {
        for (let p = 0; p < SW_PER_SIDE - 1; p++) {
          const a = sOff + i * SW_PER_SIDE + p;
          const b = a + 1;
          const c = a + SW_PER_SIDE;
          const d = c + 1;
          if (side === 0) swIdx.push(a, c, b, b, c, d);
          else swIdx.push(a, b, c, b, d, c);
        }
      }
    }
    swGeo.setAttribute('position', new THREE.BufferAttribute(swPos, 3));
    swGeo.setAttribute('uv', new THREE.BufferAttribute(swUv, 2));
    swGeo.setIndex(swIdx);
    const sidewalkMat = mats.sidewalk;
    sidewalkMat.polygonOffset = true;
    sidewalkMat.polygonOffsetFactor = -1;
    sidewalkMat.polygonOffsetUnits = -2;
    const sidewalkMesh = new THREE.Mesh(swGeo, sidewalkMat);
    sidewalkMesh.receiveShadow = true;
    sidewalkMesh.frustumCulled = false;
    group.add(sidewalkMesh);

    // Kits modulares de geometria a partir de window.PPWorldProps
    const urbanTreeKit = P.createUrbanTreeKit();
    const streetLampKit = P.createStreetLampKit();
    const coastLampKit = P.createCoastalLampKit();
    const benchKit = P.createBenchKit();
    const buildingKit = P.createSkylineBuildingKit();
    const pineTreeKit = P.createPineTreeKit();
    const palmTreeKit = P.createPalmTreeKit();
    const boardwalkKit = P.createBoardwalkDeckKit();
    const rockVars = P.createRockVariations();
    const cliffVars = P.createCliffFormations();
    const gForestSoil = P.createForestSoilGeo();
    const gBrokenBranch = P.createBrokenBranchGeo();
    const gShrub = P.createShrubGeo();
    const guardrailKit = P.createGuardrailGeo();
    const gGuardrail = guardrailKit.beamGeo;
    const gGuardrailPost = guardrailKit.postGeo;
    const gStoneWall = P.createStoneWallGeo();
    const gIronFence = P.createIronFenceGeo();
    const gDelineator = P.createDelineatorGeo();

    // Tufo de grama 3D em 3 lâminas cruzadas (altura natural ~0.38m)
    const gGrass = (() => {
      const planes = [0, Math.PI / 3, (Math.PI * 2) / 3].map(ang => {
        const p = new THREE.PlaneGeometry(0.62, 0.38);
        p.translate(0, 0.14, 0);
        p.rotateY(ang);
        return p;
      });
      // Atributo de cor branco para que o instanceColor (tint por bioma) seja aplicado no r128
      return paintGeoVerts(mergeGeos(planes), () => [1, 1, 1]);
    })();
    const gParkLawn = P.createParkLawnGeo();
    const gFern = P.createFernGeo();

    // Rosetas rasteiras de solo (trevos/flores no parque)
    const gGroundFlora = (() => {
      const p1 = new THREE.PlaneGeometry(0.86, 0.40); p1.translate(0, 0.14, 0);
      const p2 = new THREE.PlaneGeometry(0.86, 0.40); p2.rotateY(Math.PI * 0.5); p2.translate(0, 0.14, 0);
      const p3 = new THREE.PlaneGeometry(0.76, 0.76); p3.rotateX(-Math.PI * 0.42); p3.translate(0, 0.08, 0);
      return paintGeoVerts(mergeGeos([p1, p2, p3]), () => [1, 1, 1]);
    })();

    // Sebe paisagística podada
    const gHedge = (() => {
      const base = new THREE.BoxGeometry(3.8, 0.96, 0.92); base.translate(0, 0.34, 0);
      const top = new THREE.BoxGeometry(3.6, 0.24, 0.78); top.translate(0, 0.90, 0);
      return paintGeoVerts(mergeGeos([base, top]), (_, y) => {
        const ao = y < 0.15 ? 0.56 : Math.min(1.0, 0.70 + y * 0.30);
        return [ao, ao, ao];
      });
    })();

    // Grelha de drenagem rente ao meio-fio
    const gDrain = new THREE.BoxGeometry(0.68, 0.03, 1.25); gDrain.translate(0, 0.015, 0);

    // Rua transversal / calçada de conexão urbana entre os edifícios e a via principal
    const gSideStreet = (() => {
      const paved = new THREE.BoxGeometry(7.5, 0.05, 12.0); paved.translate(0, 0.01, 0);
      const curbL = new THREE.BoxGeometry(0.35, 0.18, 12.0); curbL.translate(-3.75, 0.08, 0);
      const curbR = new THREE.BoxGeometry(0.35, 0.18, 12.0); curbR.translate(3.75, 0.08, 0);
      return mergeGeos([paved, curbL, curbR]);
    })();

    // Placa rodoviária (quadrante escolhido nas UVs)
    function makeRoadSignGeo(qx, qy) {
      const post = new THREE.CylinderGeometry(0.045, 0.055, 2.90, 6); post.translate(0, 1.31, -0.05);
      const plate = new THREE.BoxGeometry(0.98, 0.98, 0.045);
      const uv = plate.attributes.uv;
      const nrm = plate.attributes.normal;
      for (let i = 0; i < uv.count; i++) {
        if (Math.abs(nrm.getZ(i)) > 0.5) {
          uv.setXY(i, qx * 0.5 + uv.getX(i) * 0.5, qy * 0.5 + uv.getY(i) * 0.5);
        } else {
          uv.setXY(i, 0.02, 0.02);
        }
      }
      uv.needsUpdate = true;
      plate.translate(0, 2.48, 0);
      return mergeGeos([post, plate]);
    }
    const gSignCurve = makeRoadSignGeo(0, 1);
    const gSignRoute = makeRoadSignGeo(1, 0);

    // Pilar de ponte (par de colunas + travessa superior bem abaixo do tabuleiro para não atravessar curvas verticais)
    const gBridgePier = (() => {
      const colL = new THREE.CylinderGeometry(0.68, 0.84, 24, 10); colL.translate(-3.4, -12.9, 0);
      const colR = new THREE.CylinderGeometry(0.68, 0.84, 24, 10); colR.translate(3.4, -12.9, 0);
      const cap = new THREE.BoxGeometry(10.8, 1.0, 1.8); cap.translate(0, -0.92, 0);
      const girder = new THREE.BoxGeometry(9.6, 0.85, 12.2); girder.translate(0, -0.84, 0);
      return mergeGeos([colL, colR, cap, girder]);
    })();

    // Guarda-corpo de ponte (altura real 1.05 m, 5.2 m ao longo de Z)
    const gBridgeRail = (() => {
      const curb = new THREE.BoxGeometry(0.32, 0.42, 5.2); curb.translate(0, 0.17, 0);
      const topRail = new THREE.BoxGeometry(0.14, 0.11, 5.2); topRail.translate(0, 1.00, 0);
      const midRail = new THREE.BoxGeometry(0.10, 0.08, 5.2); midRail.translate(0, 0.68, 0);
      const p1 = new THREE.BoxGeometry(0.12, 0.72, 0.12); p1.translate(0, 0.68, -1.7);
      const p2 = new THREE.BoxGeometry(0.12, 0.72, 0.12); p2.translate(0, 0.68, 1.7);
      return mergeGeos([curb, topRail, midRail, p1, p2]);
    })();

    const _initWhite = new THREE.Color(1, 1, 1);
    function makePool(geo, mat, count, castShadow, tinted, receiveShadow) {
      const m = new THREE.InstancedMesh(geo, mat, count);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = !!castShadow;
      m.receiveShadow = receiveShadow === undefined ? true : !!receiveShadow;
      if (tinted) {
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
        for (let i = 0; i < count; i++) m.setColorAt(i, _initWhite);
        m.instanceColor.needsUpdate = true;
      }
      group.add(m);
      return m;
    }

    // Sombras seletivas: mantém projeção em árvores, prédios, pontes, postes e falésias;
    // no modo móvel, omite projeção em props repetitivos e recebimento de sombra em tufos alpha-tested para evitar serrilhado e gargalo de GPU.
    const shMobMinorCast = !isMob;
    const shMobClutterRecv = !isMob;
    const pools = {
      urbanTrunk: makePool(urbanTreeKit.trunkGeo, mats.bark, MAX.urbanTrunk, true, false),
      urbanCrown: makePool(urbanTreeKit.canopyGeo, mats.urbanCanopy, MAX.urbanCrown, true, true),
      pineTrunk: makePool(pineTreeKit.trunkGeo, mats.bark, MAX.pineTrunk, true, false),
      pineTop: makePool(pineTreeKit.canopyGeo, mats.pineCanopy, MAX.pineTop, true, true),
      palmTrunk: makePool(palmTreeKit.trunkGeo, mats.palmBark, MAX.palmTrunk, true, false),
      palmCrown: makePool(palmTreeKit.canopyGeo, mats.palmCanopy, MAX.palmCrown, true, true),
      grass: makePool(gGrass, mats.grass, MAX.grass, false, true, shMobClutterRecv),
      parkLawn: makePool(gParkLawn, mats.parkLawn, MAX.parkLawn, false, true, true),
      serraSoil: makePool(gForestSoil, mats.forestSoil, MAX.serraSoil, false, true, shMobClutterRecv),
      groundFlora: makePool(gGroundFlora, mats.groundFlora, MAX.groundFlora, false, true, shMobClutterRecv),
      fern: makePool(gFern, mats.fern, MAX.fern, false, true, shMobClutterRecv),
      shrub: makePool(gShrub, mats.shrub, MAX.shrub, false, true, shMobClutterRecv),
      hedge: makePool(gHedge, mats.hedge, MAX.hedge, shMobMinorCast, true, true),
      buildingModern: makePool(buildingKit.bodyGeo, mats.buildingModern, MAX.buildingModern, true, true),
      buildingClassic: makePool(buildingKit.bodyGeo, mats.buildingClassic, MAX.buildingClassic, true, true),
      buildingDistant: makePool(buildingKit.bodyGeo, mats.buildingDistant, MAX.buildingDistant, false, true, shMobClutterRecv),
      buildingRoof: makePool(buildingKit.roofGeo, mats.roof, MAX.buildingRoof, false, false, shMobClutterRecv),
      lampPole: makePool(streetLampKit.poleGeo, mats.metalDark, MAX.lampPole, true, false),
      lampGlow: makePool(streetLampKit.glowGeo, mats.lampGlow, MAX.lampGlow, false, false, false),
      coastLampPole: makePool(coastLampKit.poleGeo, mats.coastIron, MAX.coastLampPole, true, false),
      coastLampGlow: makePool(coastLampKit.glowGeo, mats.coastLampGlow, MAX.coastLampGlow, false, false, false),
      benchWood: makePool(benchKit.woodGeo, mats.wood, MAX.benchWood, true, false),
      benchMetal: makePool(benchKit.metalGeo, mats.metalDark, MAX.benchMetal, true, false),
      drainGrate: makePool(gDrain, mats.drain, MAX.drainGrate, false, false, shMobClutterRecv),
      guardrail: makePool(gGuardrail, mats.steelGalv, MAX.guardrail, shMobMinorCast, false, true),
      guardrailPost: makePool(gGuardrailPost, mats.guardrailPost, MAX.guardrailPost, shMobMinorCast, false, true),
      stoneWall: makePool(gStoneWall, mats.stoneWall, MAX.stoneWall, shMobMinorCast, true, true),
      ironFence: makePool(gIronFence, mats.ironFence, MAX.ironFence, shMobMinorCast, false, shMobClutterRecv),
      boardwalkRail: makePool(boardwalkKit.woodGeo, mats.woodWeathered, MAX.boardwalkRail, shMobMinorCast, false, true),
      delineator: makePool(gDelineator, mats.delineator, MAX.delineator, false, false, shMobClutterRecv),
      signCurve: makePool(gSignCurve, mats.roadSign, MAX.signCurve, true, false),
      signRoute: makePool(gSignRoute, mats.roadSign, MAX.signRoute, true, false),
      bridgePier: makePool(gBridgePier, mats.concrete, MAX.bridgePier, false, false),
      bridgeRail: makePool(gBridgeRail, mats.concrete, MAX.bridgeRail, true, false),
      sideStreet: makePool(gSideStreet, mats.sideStreet, MAX.sideStreet, false, true, true),
      rockA: makePool(rockVars[0], mats.rock, MAX.rockA, false, true, shMobClutterRecv),
      rockB: makePool(rockVars[1], mats.rock, MAX.rockB, false, true, shMobClutterRecv),
      rockC: makePool(rockVars[2], mats.rock, MAX.rockC, false, true, shMobClutterRecv),
      rockCoastA: makePool(rockVars[3], mats.coastalRock, MAX.rockCoastA, false, true, shMobClutterRecv),
      rockCoastB: makePool(rockVars[4], mats.coastalRock, MAX.rockCoastB, false, true, shMobClutterRecv),
      rockCoastC: makePool(rockVars[5], mats.coastalRock, MAX.rockCoastC, false, true, shMobClutterRecv),
      rockCoast: makePool(rockVars[3], mats.coastalRock, MAX.rockCoast, false, true, shMobClutterRecv),
      cliffA: makePool(cliffVars[0], mats.rock, MAX.cliffA, true, true),
      cliffB: makePool(cliffVars[1], mats.rock, MAX.cliffB, true, true),
      brokenBranch: makePool(gBrokenBranch, mats.brokenBranch, MAX.brokenBranch, shMobMinorCast, true, shMobClutterRecv)
    };

    /* ---- 5. Marcos (Landmarks) e Portais de Transição via window.PPWorldProps ---- */
    const landmarkMeshes = B.LANDMARKS.map(lm => {
      let mesh;
      if (lm.type === 'tower') mesh = P.createTowerLandmark(mats);
      else if (lm.type === 'transition') mesh = P.createTransitionPortal(mats, lm.fromLabel, lm.toLabel, lm.accent, lm.theme);
      else if (lm.type === 'portal') mesh = P.createPortalLandmark(mats, 'SERRA / FLORESTA', 'MIRANTE DA SERRA', 0x34d399);
      else if (lm.type === 'viaduct') mesh = P.createViaductLandmark(mats);
      else if (lm.type === 'arch') mesh = P.createCoastArchLandmark(mats);
      else mesh = P.createFinishLighthouseLandmark(mats);
      mesh.visible = false;
      group.add(mesh);
      return { def: lm, mesh };
    });

    /* ---- 5b. Névoa sutil no fundo do vale do Viaduto da Serra (km 5) ---- */
    const mistTimeUniform = { value: 0 };
    const mistColorUniform = { value: new THREE.Color(0xb8d0e0).convertSRGBToLinear() };
    const mistMatBase = {
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        float mistHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float mistNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mistHash(i), mistHash(i + vec2(1.0, 0.0)), u.x),
            mix(mistHash(i + vec2(0.0, 1.0)), mistHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        void main() {
          vec2 p = vUv;
          float drift = uTime * 0.014;
          float n1 = mistNoise(vec2(p.x * 4.0 + drift, p.y * 2.4 - drift * 0.35));
          float n2 = mistNoise(vec2(p.x * 9.5 - drift * 1.25, p.y * 5.2 + 2.7));
          float wisps = smoothstep(0.32, 0.86, n1 * 0.66 + n2 * 0.34);
          float edge = smoothstep(0.0, 0.24, p.x) * smoothstep(1.0, 0.78, p.x)
                     * smoothstep(0.0, 0.26, p.y) * smoothstep(1.0, 0.76, p.y);
          float alpha = wisps * edge * uOpacity;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(uColor, alpha);
          #include <tonemapping_fragment>
          #include <encodings_fragment>
        }
      `
    };
    const viaductMist = new THREE.Group();
    viaductMist.visible = false;
    const mistBaseGeo = new THREE.PlaneGeometry(1, 1);
    mistBaseGeo.rotateX(-Math.PI * 0.5);
    const mistLayers = [
      { y: -15.0, w: 40, l: 124, o: 0.30 },
      { y: -13.0, w: 52, l: 136, o: 0.25 },
      { y: -11.0, w: 36, l: 112, o: 0.19 },
      { y: -9.3,  w: 46, l: 138, o: 0.14 }
    ];
    mistLayers.forEach((ly, idx) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: mistTimeUniform,
          uColor: mistColorUniform,
          uOpacity: { value: ly.o }
        },
        ...mistMatBase
      });
      mat.depthTest = true;
      mat.depthWrite = false;
      const mesh = new THREE.Mesh(mistBaseGeo, mat);
      mesh.position.set(0, ly.y, 0);
      mesh.scale.set(ly.w, 1, ly.l);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2 + idx * 0.1;
      viaductMist.add(mesh);
    });
    // Cartões verticais de névoa (visíveis de perfil a partir do tabuleiro/acessos do viaduto)
    const mistVertGeo = new THREE.PlaneGeometry(1, 1);
    const mistCards = [
      { z: -36, y: -14.7, w: 48, h: 10.0, o: 0.20 },
      { z: 3,   y: -14.3, w: 56, h: 12.0, o: 0.22 },
      { z: 38,  y: -14.8, w: 46, h: 9.6,  o: 0.18 }
    ];
    mistCards.forEach((mc, idx) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: mistTimeUniform,
          uColor: mistColorUniform,
          uOpacity: { value: mc.o }
        },
        ...mistMatBase
      });
      mat.depthTest = true;
      mat.depthWrite = false;
      const mesh = new THREE.Mesh(mistVertGeo, mat);
      mesh.position.set(0, mc.y, mc.z);
      mesh.scale.set(mc.w, mc.h, 1);
      mesh.frustumCulled = false;
      mesh.renderOrder = 3 + idx * 0.1;
      viaductMist.add(mesh);
    });
    group.add(viaductMist);

    /* ---- 6. Pórticos de Quilometragem Estruturais Avançados ---- */
    const gantryPool = [];
    for (let i = 0; i < 3; i++) {
      const gg = new THREE.Group();
      const trussMat = srgbMat({ color: 0x1a1f25, roughness: 0.34, metalness: 0.85 });
      const footingMat = srgbMat({ color: 0x8a9096, roughness: 0.90, metalness: 0.04 });
      const accentMat = srgbMat({ color: 0x38bdf8, roughness: 0.28, metalness: 0.45 });
      const glowMat = srgbMat({ color: 0xc6f02b, emissive: 0xc6f02b, emissiveIntensity: 0.85, roughness: 0.2 });

      // Sapatas de concreto + pylons laterais em treliça
      [-6.5, 6.5].forEach(x => {
        const foot = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.72, 1.45), footingMat);
        foot.position.set(x, 0.36, 0); gg.add(foot);
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.62, 6.9, 0.62), trussMat);
        p.position.set(x, 3.6, 0); gg.add(p);
        const acc = new THREE.Mesh(new THREE.BoxGeometry(0.14, 6.3, 0.22), accentMat);
        acc.position.set(x + (x < 0 ? 0.31 : -0.31), 3.6, 0.24); gg.add(acc);
        // Refletor lateral
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.36), glowMat);
        lamp.position.set(x, 7.15, 0.32); gg.add(lamp);
      });

      // Trave superior + contraventamento diagonal
      const barTop = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.38, 0.82), trussMat);
      barTop.position.set(0, 7.35, 0); gg.add(barTop);
      const barBot = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.38, 0.82), trussMat);
      barBot.position.set(0, 5.95, 0); gg.add(barBot);
      for (let d = -5; d <= 5; d += 2) {
        const diag = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.65, 0.14), trussMat);
        diag.position.set(d, 6.65, 0.36);
        diag.rotation.z = (d % 4 === 0) ? 0.58 : -0.58;
        gg.add(diag);
      }

      // Faixas LED superior e inferior
      const stripTop = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.18, 0.90), glowMat);
      stripTop.position.set(0, 7.56, 0); gg.add(stripTop);
      const stripBot = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.18, 0.90), glowMat);
      stripBot.position.set(0, 5.74, 0); gg.add(stripBot);

      // Painel central frente e verso com moldura metálica
      const frameBg = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.08, 0.28), trussMat);
      frameBg.position.set(0, 6.65, 0); gg.add(frameBg);

      const signMat = new THREE.MeshBasicMaterial({ map: texLib.buildKmBannerTex('KM 1', '', false), side: THREE.DoubleSide });
      const signFront = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.88), signMat);
      signFront.position.set(0, 6.65, 0.20); gg.add(signFront);
      const signBack = signFront.clone();
      signBack.position.z = -0.20; signBack.rotation.y = Math.PI; gg.add(signBack);

      gg.userData = { signMat, glowMat, accentMat, kmLabel: -1, lastMajor: false };
      gg.visible = false;
      group.add(gg);
      gantryPool.push(gg);
    }

    /* ---- 6b. Portões dinâmicos de Largada e Chegada + faixas checkered ---- */
    const startGate = P.createStartFinishGate('start', 0xc6f02b);
    const finishGate = P.createStartFinishGate('finish', 0xfacc15);
    const startStrip = P.createCheckerStrip(8.8);
    const finishStrip = P.createCheckerStrip(8.8);
    startGate.visible = false;
    finishGate.visible = false;
    startStrip.visible = false;
    finishStrip.visible = false;
    group.add(startGate, finishGate, startStrip, finishStrip);

    /* ---- 7. Sombra de contato do atleta principal ---- */

    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 1.3),
      new THREE.MeshBasicMaterial({ map: texLib.contactShadow, transparent: true, depthWrite: false, opacity: 0.62 })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.035;
    group.add(shadowPlane);

    const _dummy = makeDummy();
    const _color = new THREE.Color();
    const _upVec = new THREE.Vector3(0, 1, 0);
    const _tRight = new THREE.Vector3();
    const _tFwd = new THREE.Vector3();
    const _tNorm = new THREE.Vector3();
    const _qTilt = new THREE.Quaternion();
    const _qYaw = new THREE.Quaternion();
    const _basisMat = new THREE.Matrix4();
    const _gRight = new THREE.Vector3();
    const _gUp = new THREE.Vector3();
    const _gDir = new THREE.Vector3();
    const _samplesCache = { samples: [], sStart: 0 };
    let lastRebuildDist = -9999;
    let lastNormalsDist = -9999;
    let lastSStart = -999999;
    let lastChoicesSig = '';
    let lastParkLawnCount = -1;
    let lastSerraSoilCount = -1;
    let wasNearCoast = false;
    let curParkWeight = 1.0;
    let curLawnWeight = 1.0;

    function computeChoicesSig(map) {
      if (!map) return '';
      let sig = '';
      for (const k in map) {
        if (Object.prototype.hasOwnProperty.call(map, k)) {
          sig += k + ':' + map[k] + ';';
        }
      }
      return sig;
    }

    // Colunas extras exclusivas da Serra para cobrir imediatamente atrás do guard-rail (sem calçada)
    const SERRA_EDGE_COLS = [
      { d: 6.55, sx: 0.80, sy: 0.88, isSerraEdge: true },
      { d: 7.45, sx: 0.90, sy: 1.04, isSerraEdge: true }
    ];

    // Colunas laterais para cobertura 100% do tapete de grama alta no Parque/Cidade e na Serra/Floresta
    const PARK_LAWN_COLS = [
      { d: 8.20, sx: 0.92, sy: 0.98 },
      { d: 10.05, sx: 1.00, sy: 1.12 },
      { d: 11.95, sx: 1.05, sy: 1.16 },
      { d: 13.90, sx: 1.08, sy: 1.20 },
      { d: 15.85, sx: 1.10, sy: 1.22 },
      { d: 17.85, sx: 1.12, sy: 1.24 },
      { d: 19.95, sx: 1.14, sy: 1.26 },
      { d: 22.15, sx: 1.18, sy: 1.28 },
      { d: 24.55, sx: 1.22, sy: 1.30 },
      { d: 27.20, sx: 1.28, sy: 1.32 },
      { d: 30.15, sx: 1.34, sy: 1.34 },
      { d: 33.40, sx: 1.40, sy: 1.36 },
      { d: 37.00, sx: 1.46, sy: 1.38 },
      { d: 41.00, sx: 1.54, sy: 1.40 },
      { d: 45.45, sx: 1.62, sy: 1.42 },
      { d: 50.35, sx: 1.70, sy: 1.44 },
      { d: 55.80, sx: 1.80, sy: 1.46 }
    ];

    /* ---- 8. Pré-renderização / Pré-baking de 10 km (LUT terreno + 400 chunks com LOD e ancoragem) ---- */
    const bakedLUT = B.bakeWorldLUT(SIDE_OFFSETS);
    // Interpola bilinearmente o Y exato dos triângulos da malha do terreno (impede props flutuando em falésias)
    function sampleBakedMeshY(s, sd) {
      const d = ((s % B.LOOP_LEN) + B.LOOP_LEN) % B.LOOP_LEN;
      const fSt = d / bakedLUT.step;
      const s0 = Math.floor(fSt) % bakedLUT.stations;
      const s1 = (s0 + 1) % bakedLUT.stations;
      const ts = fSt - Math.floor(fSt);
      let j = 0;
      if (sd <= SIDE_OFFSETS[0]) {
        j = 0;
      } else if (sd >= SIDE_OFFSETS[TER_COLS - 1]) {
        j = TER_COLS - 2;
      } else {
        while (j < TER_COLS - 2 && SIDE_OFFSETS[j + 1] < sd) j++;
      }
      const td = Math.max(0, Math.min(1, (sd - SIDE_OFFSETS[j]) / Math.max(1e-5, SIDE_OFFSETS[j + 1] - SIDE_OFFSETS[j])));
      const r0 = s0 * TER_COLS;
      const r1 = s1 * TER_COLS;
      const y00 = bakedLUT.terY[r0 + j];
      const y01 = bakedLUT.terY[r0 + j + 1];
      const y10 = bakedLUT.terY[r1 + j];
      const y11 = bakedLUT.terY[r1 + j + 1];
      const y0 = y00 + (y01 - y00) * td;
      const y1 = y10 + (y11 - y10) * td;
      return y0 + (y1 - y0) * ts;
    }
    const TOTAL_CHUNKS = B.LOOP_LEN / CHUNK_SIZE; // 400 chunks
    const chunkBlueprints = new Array(TOTAL_CHUNKS);
    const ROCK_POOLS = ['rockA', 'rockB', 'rockC'];
    const COAST_ROCK_POOLS = ['rockCoastA', 'rockCoastB', 'rockCoastC'];
    const TILT_MAX = (6 * Math.PI) / 180; // ±6° em radianos
    {
      const tmpC = new THREE.Color();
      for (let ck = 0; ck < TOTAL_CHUNKS; ck++) {
        const baseS = ck * CHUNK_SIZE;
        const { weights } = B.getBiomeBlend(baseS);
        const brCenter = B.getBridgeInfo(baseS + CHUNK_SIZE * 0.5);
        const onBridge = !!(brCenter && brCenter.factor > 0.25);
        // Identifica se o chunk intersecta o vão/cabeceiras de alguma ponte (mesmo nos chunks de borda)
        let bridgeZone = null;
        for (let bi = 0; bi < B.BRIDGES.length; bi++) {
          const bb = B.BRIDGES[bi];
          if (baseS + CHUNK_SIZE > bb.start && baseS < bb.end) { bridgeZone = bb; break; }
        }
        const COAST_INTRUSIVE = {
          palmTrunk: 1, palmCrown: 1, coastLampPole: 1, coastLampGlow: 1,
          lampPole: 1, lampGlow: 1, benchWood: 1, benchMetal: 1,
          boardwalkRail: 1, delineator: 1, signCurve: 1, signRoute: 1,
          urbanTrunk: 1, urbanCrown: 1, pineTrunk: 1, pineTop: 1
        };
        const items = [];
        const sideStreets = [];
        let hasWallL = false;
        let hasWallR = false;
        const addItem = (pool, sLocal, sd, yOff, rx, ry, rz, sx, sy, sz, cr, cg, cb, force) => {
          if (!force && bridgeZone) {
            const gs = sLocal;
            if (bridgeZone.type === 'coast') {
              if (gs > bridgeZone.start - 20 && gs < bridgeZone.end + 20 && COAST_INTRUSIVE[pool]) return;
            } else if (bridgeZone.type === 'viaduct') {
              if (gs > bridgeZone.start - 1 && gs < bridgeZone.end + 1 && pool !== 'grass' && pool !== 'shrub' && pool !== 'fern') return;
            }
          }
          items.push({ pool, sLocal, sd, yOff, rx, ry, rz, sx, sy, sz, cr, cg, cb });
        };

        // Faixa próxima (0-22m): iluminação urbana / costeira (ancorada com offset negativo)
        if (!onBridge && weights.park > 0.25) {
          const sLoc = baseS + 4;
          const side = (ck & 1) === 0 ? -1 : 1;
          const sd = side * 6.05;
          const ly = sampleBakedMeshY(sLoc, sd) + PC.anchorPost;
          const rotOff = side < 0 ? 0 : Math.PI;
          addItem('lampPole', sLoc, sd, ly, 0, rotOff, 0, 1, 1, 1, 1, 1, 1);
          addItem('lampGlow', sLoc, sd, ly, 0, rotOff, 0, 1, 1, 1, 1, 1, 1);
        } else if (!onBridge && weights.coast > 0.35) {
          const sLoc = baseS + 4;
          const side = (ck & 1) === 0 ? -1 : 1;
          const sd = side * 6.0;
          const ly = sampleBakedMeshY(sLoc, sd) + PC.anchorPost;
          const rotOff = side < 0 ? 0 : Math.PI;
          addItem('coastLampPole', sLoc, sd, ly, 0, rotOff, 0, 1, 1, 1, 1, 1, 1);
          addItem('coastLampGlow', sLoc, sd, ly, 0, rotOff, 0, 1, 1, 1, 1, 1, 1);
        }

        // Grelhas de drenagem no parque
        if (!onBridge && weights.park > 0.30) {
          const sLoc = baseS + 14;
          const side = (ck & 1) === 0 ? -1 : 1;
          addItem('drainGrate', sLoc, side * 4.72, 0.025, 0, 0, 0, 1, 1, 1, 1, 1, 1);
        }

        // Balizadores laterais 1.05m na serra e litoral
        if (!onBridge && (weights.mountain > 0.35 || weights.coast > 0.35)) {
          [0, 12.5].forEach((offS, bi) => {
            const sLoc = baseS + offS;
            const side = ((ck + bi) & 1) === 0 ? -1 : 1;
            const sd = side * (weights.mountain > 0.35 ? 5.42 : 5.45);
            addItem('delineator', sLoc, sd, sampleBakedMeshY(sLoc, sd) + PC.anchorPost, 0, 0, 0, 1, 1, 1, 1, 1, 1);
          });
        }

        // Bancos (assento 0.45m) com madeira + metal separados e arbustos de apoio no parque
        if (!onBridge && (weights.park > 0.45 || weights.coast > 0.6) && (ck % 2) === 0) {
          const sLoc = baseS + 12;
          const side = weights.coast > 0.6 ? 1 : ((ck % 4 === 0) ? -1 : 1);
          const sd = side * 7.25;
          const by = sampleBakedMeshY(sLoc, sd) + PC.anchorBench;
          const ry = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
          addItem('benchWood', sLoc, sd, by, 0, ry, 0, 1, 1, 1, 1, 1, 1);
          addItem('benchMetal', sLoc, sd, by, 0, ry, 0, 1, 1, 1, 1, 1, 1);
          if (weights.park > 0.45) {
            [-1.35, 1.35].forEach((bOff, bi) => {
              const sbSd = side * (8.55 + bi * 0.22);
              const sbS = sLoc + bOff;
              const sbSc = 0.88 + B.hash(ck * 89 + bi) * 0.34;
              tmpC.setHSL(0.25 + bi * 0.03, 0.16, 0.82 + bi * 0.06).convertSRGBToLinear();
              addItem('shrub', sbS, sbSd, sampleBakedMeshY(sbS, sbSd) + PC.anchorStatic, 0, B.hash(ck * 91 + bi) * Math.PI * 2, 0, sbSc, sbSc * 0.86, sbSc, tmpC.r, tmpC.g, tmpC.b);
            });
          }
        }

        // Mourões de madeira na orla costeira (lado do mar, 0-22m)
        if (!onBridge && weights.coast > 0.5 && (ck % 2) === 0) {
          for (let m = 0; m < 3; m++) {
            const sLoc = baseS + 4 + m * 6.5;
            const sd = 5.85;
            addItem('boardwalkRail', sLoc, sd, sampleBakedMeshY(sLoc, sd) + PC.anchorPost, 0, 0, 0, 1, 1, 1, 1, 1, 1);
          }
        }

        // Parque / Cidade: árvores folhosas realistas, coníferas decorativas, muretas de pedra, cerca metálica e skyline
        if (!onBridge && weights.park > 0.08) {
          for (let k = 0; k < 6; k++) {
            if (B.hash(ck * 17 + k * 3.1) > weights.park * 0.96) continue;
            const sLoc = baseS + B.hash(ck * 31 + k) * CHUNK_SIZE;
            const side = B.hash(ck * 41 + k) > 0.5 ? 1 : -1;
            const absSd = 8.9 + Math.pow(B.hash(ck * 53 + k), 1.32) * 36;
            if (absSd > PC.lodMidMax) continue;
            const sd = side * absSd;
            const sc = 0.90 + B.hash(ck * 71 + k) * 0.52;
            const sy = sc * (0.96 + B.hash(ck * 73 + k) * 0.24);
            const ry = B.hash(ck * 83 + k) * Math.PI * 2;
            const rx = (B.hash(ck * 85 + k) - 0.5) * 2 * TILT_MAX;
            const rz = (B.hash(ck * 87 + k) - 0.5) * 2 * TILT_MAX;
            const gy = sampleBakedMeshY(sLoc, sd) + PC.anchorTree;
            const tint = B.hash(ck * 97 + k);
            // Tons claros próximos ao branco preservam o verde vibrante já pintado em texLib.foliage
            tmpC.setHSL(0.24 + tint * 0.06, 0.14 + tint * 0.08, 0.86 + tint * 0.13).convertSRGBToLinear();
            addItem('urbanTrunk', sLoc, sd, gy, rx, ry, rz, sc, sy, sc, 1, 1, 1);
            addItem('urbanCrown', sLoc, sd, gy, rx, ry, rz, sc, sy, sc, tmpC.r, tmpC.g, tmpC.b);
          }

          // Cinturão de árvores de fundo nas frestas atrás das cercas/muros e entre os prédios (22–58 m)
          for (let kb = 0; kb < 4; kb++) {
            if (B.hash(ck * 113 + kb * 4.7) > weights.park * 0.94) continue;
            const sLoc = baseS + B.hash(ck * 127 + kb) * CHUNK_SIZE;
            const side = (kb % 2 === 0) ? -1 : 1;
            const absSd = 22.0 + B.hash(ck * 131 + kb) * 36.0;
            const sd = side * absSd;
            const sc = 1.05 + B.hash(ck * 137 + kb) * 0.50;
            const sy = sc * (1.02 + B.hash(ck * 139 + kb) * 0.28);
            const ry = B.hash(ck * 149 + kb) * Math.PI * 2;
            const gy = sampleBakedMeshY(sLoc, sd) + PC.anchorTree - 0.25;
            const tint = B.hash(ck * 151 + kb);
            tmpC.setHSL(0.25 + tint * 0.05, 0.16 + tint * 0.06, 0.78 + tint * 0.14).convertSRGBToLinear();
            addItem('urbanTrunk', sLoc, sd, gy, 0, ry, 0, sc, sy, sc, 1, 1, 1);
            addItem('urbanCrown', sLoc, sd, gy, 0, ry, 0, sc, sy, sc, tmpC.r, tmpC.g, tmpC.b);
          }

          // Coníferas altas no parque para fechar vãos verticais e enriquecer a silhueta
          for (let cp = 0; cp < 3; cp++) {
            if (B.hash(ck * 29 + cp * 5.7) > weights.park * 0.62) continue;
            const sLoc = baseS + 3 + B.hash(ck * 43 + cp) * (CHUNK_SIZE - 6);
            const side = B.hash(ck * 47 + cp) > 0.45 ? 1 : -1;
            const sd = side * (16 + B.hash(ck * 51 + cp) * 36);
            const sc = 0.96 + B.hash(ck * 63 + cp) * 0.52;
            const sy = sc * (1.06 + B.hash(ck * 65 + cp) * 0.30);
            const gy = sampleBakedMeshY(sLoc, sd) + PC.anchorTree;
            const tint = B.hash(ck * 67 + cp);
            tmpC.setHSL(0.32 + tint * 0.05, 0.14 + tint * 0.08, 0.80 + tint * 0.14).convertSRGBToLinear();
            addItem('pineTrunk', sLoc, sd, gy, 0, B.hash(ck * 71 + cp) * Math.PI * 2, 0, sc, sy, sc, 1, 1, 1);
            addItem('pineTop', sLoc, sd, gy, 0, B.hash(ck * 71 + cp) * Math.PI * 2, 0, sc, sy, sc, tmpC.r, tmpC.g, tmpC.b);
          }

          // Muretas de pedra rústica proeminentes atrás da calçada direita e em taludes reais
          const wallSides = new Set();
          if (weights.park > 0.35) {
            [-1, 1].forEach(wSide => {
              const elev = sampleBakedMeshY(baseS + 12.5, wSide * 10.6);
              if ((wSide === 1 && elev > 0.22) || (wSide === -1 && elev > 1.35)) {
                wallSides.add(wSide);
                for (let sub = 0; sub < 5; sub++) {
                  const sSub = baseS + sub * 5 + 2.5;
                  const wSd = wSide * 8.05;
                  const wy = sampleBakedMeshY(sSub, wSd) - 0.16;
                  const sh = 0.90 + B.hash(ck * 13 + sub) * 0.10;
                  tmpC.setRGB(sh, sh * 0.99, sh * 0.95).convertSRGBToLinear();
                  addItem('stoneWall', sSub, wSd, wy, 0, wSide > 0 ? 0 : Math.PI, 0, 1, 1.32, 1, tmpC.r, tmpC.g, tmpC.b);
                  // Arbustos densos no topo/base da mureta para naturalizar a transição
                  if (wSide === 1 && B.hash(ck * 37 + sub * 3.3) > 0.42) {
                    const sbSd = 8.95 + B.hash(ck * 41 + sub) * 1.4;
                    const sbSc = 0.92 + B.hash(ck * 43 + sub) * 0.56;
                    const st = B.hash(ck * 47 + sub);
                    tmpC.setHSL(0.25 + st * 0.05, 0.16, 0.80 + st * 0.15).convertSRGBToLinear();
                    addItem('shrub', sSub, sbSd, sampleBakedMeshY(sSub, sbSd) + PC.anchorStatic, 0, B.hash(ck * 53 + sub) * Math.PI * 2, 0, sbSc, sbSc * 0.92, sbSc, tmpC.r, tmpC.g, tmpC.b);
                  }
                }
              }
            });
            hasWallL = wallSides.has(-1);
            hasWallR = wallSides.has(1);

            // Cerca metálica baixa de ferro forjado ao longo da divisa esquerda do parque
            if (!wallSides.has(-1)) {
              const fElev0 = sampleBakedMeshY(baseS + 2.5, -20.5);
              const fElev1 = sampleBakedMeshY(baseS + 22.5, -20.5);
              if (Math.abs(fElev1 - fElev0) < 2.4) {
                for (let sub = 0; sub < 5; sub++) {
                  const sSub = baseS + sub * 5 + 2.5;
                  const fSd = -20.5;
                  addItem('ironFence', sSub, fSd, sampleBakedMeshY(sSub, fSd) + PC.anchorStatic, 0, 0, 0, 1, 1, 1, 1, 1, 1);
                }
              }
            }
          }

          if (weights.park > 0.25) {
            if ((ck % 2) === 0) {
              const hSide = (ck % 4 === 0) ? -1 : 1;
              if (!wallSides.has(hSide)) {
                const hSd = hSide * 8.45;
                const hLoc = baseS + 12.5;
                tmpC.setHSL(0.26, 0.18, 0.82).convertSRGBToLinear();
                addItem('hedge', hLoc, hSd, sampleBakedMeshY(hLoc, hSd) + PC.anchorStatic, 0, Math.PI * 0.5, 0, 1, 1, 1, tmpC.r, tmpC.g, tmpC.b);
              }
            }
            // Skyline principal + segunda camada distante em perspectiva aérea atrás dos prédios
            for (let b = 0; b < 2; b++) {
              const side = b === 0 ? -1 : 1;
              if (B.hash(ck * 19 + b * 7) <= 0.84) {
                const sLoc = baseS + 8 + b * 10;
                const sd = side * (48 + B.hash(ck * 67 + b) * 54);
                const bw = 12 + B.hash(ck * 23 + b) * 14;
                const bh = 16 + B.hash(ck * 29 + b) * 34;
                const bd = 12 + B.hash(ck * 37 + b) * 14;
                const baseY = sampleBakedMeshY(sLoc, sd) - 3.4;
                const ry = (B.hash(ck * 11 + b) - 0.5) * 0.16;
                const isClassic = B.hash(ck * 59 + b * 13) > 0.52;
                const sh = 0.88 + B.hash(ck * 47 + b) * 0.12;
                tmpC.setRGB(sh, sh * 0.99, sh * 0.97).convertSRGBToLinear();
                addItem(isClassic ? 'buildingClassic' : 'buildingModern', sLoc, sd, baseY, 0, ry, 0, bw, bh, bd, tmpC.r, tmpC.g, tmpC.b);
                addItem('buildingRoof', sLoc, sd, baseY + bh, 0, ry, 0, bw, Math.max(8, bh * 0.45), bd, 1, 1, 1);

                // Rua transversal apenas onde o terreno é verdadeiramente plano e sem mureta (evita barra flutuante/cortando grama)
                const nearY = sampleBakedMeshY(sLoc, side * 8.5);
                const midY = sampleBakedMeshY(sLoc, side * (8.5 + (Math.abs(sd) - 16) * 0.5));
                const farY = sampleBakedMeshY(sLoc, side * Math.max(12, Math.abs(sd) - 8));
                const minSY = Math.min(nearY, midY, farY);
                const maxSY = Math.max(nearY, midY, farY);
                if (!wallSides.has(side) && (maxSY - minSY) < 0.35) {
                  const streetLen = Math.max(12, Math.abs(sd) - 10);
                  const streetMidSd = side * (8.2 + streetLen * 0.5);
                  const streetY = maxSY + 0.015;
                  const sScaleZ = streetLen / 12.0;
                  tmpC.setRGB(0.84, 0.83, 0.80).convertSRGBToLinear();
                  addItem('sideStreet', sLoc, streetMidSd, streetY, 0, Math.PI * 0.5, 0, 0.85, 1, sScaleZ, tmpC.r, tmpC.g, tmpC.b);
                  sideStreets.push({ s: sLoc, side, maxSd: 8.2 + streetLen });
                }
              }

              // Segunda camada de torres distantes sobre as colinas externas (98–182 m)
              if (B.hash(ck * 73 + b * 11) <= 0.88) {
                const sDistLoc = baseS + 5 + b * 12;
                const dSd = side * (98 + B.hash(ck * 79 + b) * 84);
                const dbw = 18 + B.hash(ck * 83 + b) * 18;
                const dbh = 26 + B.hash(ck * 89 + b) * 44;
                const dbd = 18 + B.hash(ck * 97 + b) * 18;
                const dBaseY = sampleBakedMeshY(sDistLoc, dSd) - 4.2;
                const dry = (B.hash(ck * 101 + b) - 0.5) * 0.25;
                const dsh = 0.80 + B.hash(ck * 103 + b) * 0.16;
                tmpC.setRGB(dsh * 0.96, dsh * 0.98, dsh).convertSRGBToLinear();
                addItem('buildingDistant', sDistLoc, dSd, dBaseY, 0, dry, 0, dbw, dbh, dbd, tmpC.r, tmpC.g, tmpC.b);
              }
            }
          }
        }

        // Serra / Floresta: mata fechada de pinheiros em múltiplas faixas (7.5m - 54m)
        if (!onBridge && weights.mountain > 0.08) {
          for (let k = 0; k < 14; k++) {
            if (B.hash(ck * 21 + k * 4.3) > weights.mountain * 0.98) continue;
            const sLoc = baseS + B.hash(ck * 61 + k) * CHUNK_SIZE;
            const side = B.hash(ck * 13 + k) > 0.5 ? 1 : -1;
            const absSd = k < 10
              ? (7.4 + Math.pow(B.hash(ck * 59 + k), 1.08) * 38.0)
              : (40.0 + B.hash(ck * 67 + k) * 30.0);
            if (absSd > PC.lodMidMax) continue;
            const sd = side * absSd;
            const sc = 0.68 + B.hash(ck * 79 + k) * 0.78;
            const sy = sc * (0.90 + B.hash(ck * 101 + k) * 0.36);
            const ry = B.hash(ck * 89 + k) * Math.PI * 2;
            const rx = (B.hash(ck * 91 + k) - 0.5) * 1.4 * TILT_MAX;
            const rz = (B.hash(ck * 93 + k) - 0.5) * 1.4 * TILT_MAX;
            const gy = sampleBakedMeshY(sLoc, sd) + PC.anchorTree - 0.25;
            const tint = B.hash(ck * 103 + k);
            tmpC.setHSL(0.28 + tint * 0.06, 0.16 + tint * 0.08, 0.84 + tint * 0.16).convertSRGBToLinear();
            addItem('pineTrunk', sLoc, sd, gy, rx, ry, rz, sc, sy, sc, 1, 1, 1);
            addItem('pineTop', sLoc, sd, gy, rx, ry, rz, sc, sy, sc, tmpC.r, tmpC.g, tmpC.b);
          }
          // Samambaias silvestres densas ao longo das margens (atrás do guard-rail) e sob os pinheiros
          for (let fn = 0; fn < artCfg.fernsPerChunk; fn++) {
            if (B.hash(ck * 179 + fn * 2.7) > weights.mountain * 0.97) continue;
            const sLoc = baseS + B.hash(ck * 181 + fn) * CHUNK_SIZE;
            const side = B.hash(ck * 183 + fn) > 0.5 ? 1 : -1;
            const absSd = fn < 16
              ? (5.55 + Math.pow(B.hash(ck * 187 + fn), 1.25) * 8.2)
              : (12.0 + B.hash(ck * 189 + fn) * 15.0);
            const sd = side * absSd;
            const sc = 0.84 + B.hash(ck * 191 + fn) * 0.66;
            const tint = B.hash(ck * 193 + fn);
            tmpC.setHSL(0.25 + tint * 0.07, 0.18, 0.82 + tint * 0.16).convertSRGBToLinear();
            addItem('fern', sLoc, sd, sampleBakedMeshY(sLoc, sd) - 0.06, 0, B.hash(ck * 197 + fn) * Math.PI * 2, 0, sc, sc * (0.88 + B.hash(ck * 199 + fn) * 0.35), sc, tmpC.r, tmpC.g, tmpC.b);
          }
          // Arbustos densos logo atrás do guard-rail e nas encostas da serra
          for (let sb = 0; sb < 8; sb++) {
            if (B.hash(ck * 211 + sb * 3.1) > weights.mountain * 0.94) continue;
            const sLoc = baseS + B.hash(ck * 213 + sb) * CHUNK_SIZE;
            const side = B.hash(ck * 215 + sb) > 0.5 ? 1 : -1;
            const absSd = sb < 5
              ? (5.95 + B.hash(ck * 217 + sb) * 7.5)
              : (12.5 + B.hash(ck * 217 + sb) * 13.5);
            const sd = side * absSd;
            const sc = 0.72 + B.hash(ck * 219 + sb) * 0.62;
            const tint = B.hash(ck * 221 + sb);
            tmpC.setHSL(0.26 + tint * 0.06, 0.18, 0.80 + tint * 0.18).convertSRGBToLinear();
            addItem('shrub', sLoc, sd, sampleBakedMeshY(sLoc, sd) + PC.anchorStatic - 0.08, 0, B.hash(ck * 223 + sb) * Math.PI * 2, 0, sc, sc * 0.86, sc, tmpC.r, tmpC.g, tmpC.b);
          }
        }

        // Litoral / Mirante: palmeiras realistas curvadas com casca anelada e copa tropical sunlit
        if (!onBridge && weights.coast > 0.08) {
          for (let k = 0; k < 9; k++) {
            if (B.hash(ck * 27 + k * 5.1) > weights.coast * 0.94) continue;
            const sLoc = baseS + B.hash(ck * 43 + k) * CHUNK_SIZE;
            const side = B.hash(ck * 17 + k) < 0.54 ? -1 : 1;
            const absSd = 7.0 + Math.pow(B.hash(ck * 73 + k), 1.25) * (side > 0 ? 11.5 : 21.0);
            if (absSd > PC.lodMidMax) continue;
            const sd = side * absSd;
            const sc = 0.88 + B.hash(ck * 31 + k) * 0.68;
            const gy = sampleBakedMeshY(sLoc, sd) + PC.anchorTree;
            const ry = (B.hash(ck * 67 + k) - 0.5) * 0.85;
            const rx = (B.hash(ck * 69 + k) - 0.5) * TILT_MAX;
            const rz = (B.hash(ck * 71 + k) - 0.5) * TILT_MAX;
            const tint = B.hash(ck * 53 + k);
            // Copas de palmeiras tropicais vibrantes e iluminadas pelo sol
            tmpC.setHSL(0.22 + tint * 0.05, 0.34, 0.82 + tint * 0.10).convertSRGBToLinear();
            addItem('palmTrunk', sLoc, sd, gy, rx, ry, rz, sc, sc, sc, 1, 1, 1);
            addItem('palmCrown', sLoc, sd, gy, rx, ry, rz, sc, sc, sc, tmpC.r, tmpC.g, tmpC.b);
          }

          // Afloramentos de arenito/terracota estratificados encaixados na parede da falésia
          for (let cf = 0; cf < 2; cf++) {
            if (B.hash(ck * 351 + cf * 9.7) > weights.coast * 0.86) continue;
            const sLoc = baseS + (cf * 0.42 + B.hash(ck * 353 + cf) * 0.38) * CHUNK_SIZE;
            const absSd = 11.0 + Math.pow(B.hash(ck * 355 + cf), 1.1) * 18.0;
            if (absSd > PC.lodMidMax) continue;
            const sd = -absSd;
            const sc = 0.72 + B.hash(ck * 357 + cf) * 0.64;
            const sx = sc * (1.0 + B.hash(ck * 359 + cf) * 0.35);
            const sy = sc * (0.80 + B.hash(ck * 361 + cf) * 0.42);
            const sz = sc * (0.92 + B.hash(ck * 363 + cf) * 0.30);
            const yC = sampleBakedMeshY(sLoc, sd);
            const yIn = sampleBakedMeshY(sLoc, sd + 2.2);
            const yOut = sampleBakedMeshY(sLoc, sd - 2.2);
            const anchorY = Math.min(yC, yIn, yOut) - 0.58;
            const ry = (B.hash(ck * 365 + cf) - 0.5) * 1.1 + (cf ? Math.PI * 0.5 : 0);
            const slopeTilt = Math.max(-0.32, Math.min(0.32, Math.atan2((yOut - yIn) * 0.5, 2.2) * 0.45));
            tmpC.setRGB(1.0, 0.87, 0.72).convertSRGBToLinear();
            addItem((ck + cf) % 2 === 0 ? 'cliffA' : 'cliffB', sLoc, sd, anchorY, 0, ry, slopeTilt, sx, sy, sz, tmpC.r, tmpC.g, tmpC.b);
          }

          // Blocos de arenito arredondados (boulders) espalhados pela falésia e praia
          for (let cb = 0; cb < 3; cb++) {
            if (B.hash(ck * 381 + cb * 6.3) > weights.coast * 0.90) continue;
            const sLoc = baseS + B.hash(ck * 383 + cb) * CHUNK_SIZE;
            const side = cb === 0 ? 1 : -1;
            const absSd = side > 0
              ? 15.0 + B.hash(ck * 385 + cb) * 14.0
              : 7.4 + Math.pow(B.hash(ck * 387 + cb), 1.15) * 21.0;
            if (absSd > PC.lodMidMax) continue;
            const sd = side * absSd;
            const baseSc = 0.85 + B.hash(ck * 389 + cb) * 1.10;
            const sx = baseSc * (0.90 + B.hash(ck * 391 + cb) * 0.42);
            const sy = baseSc * (0.66 + B.hash(ck * 393 + cb) * 0.50);
            const sz = baseSc * (0.88 + B.hash(ck * 395 + cb) * 0.38);
            const yC = sampleBakedMeshY(sLoc, sd);
            const yIn = sampleBakedMeshY(sLoc, sd - side * sx * 0.9);
            const yOut = sampleBakedMeshY(sLoc, sd + side * sx * 0.9);
            const anchorY = Math.min(yC, yIn, yOut) + PC.anchorRock * 1.25;
            const slopeTilt = Math.max(-0.38, Math.min(0.38, Math.atan2((yOut - yIn) * side, Math.max(1.6, sx * 1.9)) * 0.55));
            tmpC.setRGB(0.99, 0.90, 0.82).convertSRGBToLinear();
            addItem(COAST_ROCK_POOLS[(ck + cb) % COAST_ROCK_POOLS.length], sLoc, sd, anchorY, 0, B.hash(ck * 397 + cb) * Math.PI * 2, -side * slopeTilt, sx, sy, sz, tmpC.r, tmpC.g, tmpC.b);
          }

          // Capim costeiro e arbustos de restinga (alpha-tested) na base da falésia e transição da praia
          if (weights.coast > 0.25) {
            for (let cg = 0; cg < 14; cg++) {
              if (B.hash(ck * 301 + cg * 3.7) > weights.coast * 0.94) continue;
              const sLoc = baseS + B.hash(ck * 303 + cg) * CHUNK_SIZE;
              const side = (cg % 4 === 0) ? 1 : -1; // maioria na base da falésia; alguns tufos na transição da areia
              const absSd = side < 0
                ? 5.85 + Math.pow(B.hash(ck * 307 + cg), 1.35) * 8.6
                : 6.20 + Math.pow(B.hash(ck * 309 + cg), 1.45) * 7.6;
              const sd = side * absSd;
              if (Math.abs(sampleBakedMeshY(sLoc, sd + 1.0) - sampleBakedMeshY(sLoc, sd - 1.0)) > 1.35) continue;
              const sc = 0.76 + B.hash(ck * 311 + cg) * 0.72;
              const tint = B.hash(ck * 313 + cg);
              // Capim costeiro seco em tons palha/dourado (tint alaranjado compensa o verde do card)
              tmpC.setHSL(0.035 + tint * 0.025, 0.70, 0.56 + tint * 0.12).convertSRGBToLinear();
              addItem('grass', sLoc, sd, sampleBakedMeshY(sLoc, sd) - 0.07, 0, B.hash(ck * 317 + cg) * Math.PI * 2, 0, sc, sc * (0.90 + B.hash(ck * 319 + cg) * 0.45), sc, tmpC.r, tmpC.g, tmpC.b);
            }
            for (let cs = 0; cs < 6; cs++) {
              if (B.hash(ck * 331 + cs * 5.3) > weights.coast * 0.94) continue;
              const sLoc = baseS + B.hash(ck * 333 + cs) * CHUNK_SIZE;
              const side = B.hash(ck * 335 + cs) > 0.30 ? -1 : 1;
              const absSd = side < 0
                ? 8.20 + B.hash(ck * 337 + cs) * 11.5
                : 8.20 + B.hash(ck * 337 + cs) * 7.4;
              const sd = side * absSd;
              if (Math.abs(sampleBakedMeshY(sLoc, sd + 1.1) - sampleBakedMeshY(sLoc, sd - 1.1)) > 1.45) continue;
              const sc = 0.72 + B.hash(ck * 339 + cs) * 0.62;
              const tint = B.hash(ck * 341 + cs);
              tmpC.setHSL(0.20 + tint * 0.05, 0.28, 0.70 + tint * 0.14).convertSRGBToLinear();
              addItem('shrub', sLoc, sd, sampleBakedMeshY(sLoc, sd) + PC.anchorStatic, 0, B.hash(ck * 343 + cs) * Math.PI * 2, 0, sc, sc * 0.82, sc, tmpC.r, tmpC.g, tmpC.b);
            }
            // Mato rasteiro / capim de praia em tufos esparsos sobre a areia seca do litoral
            for (let bw = 0; bw < 9; bw++) {
              if (B.hash(ck * 401 + bw * 4.3) > weights.coast * 0.88) continue;
              const sLoc = baseS + B.hash(ck * 403 + bw) * CHUNK_SIZE;
              const absSd = 7.9 + Math.pow(B.hash(ck * 405 + bw), 1.15) * 8.6;
              if (absSd > PC.lodNearMax) continue;
              const sd = absSd;
              if (Math.abs(sampleBakedMeshY(sLoc, sd + 1.1) - sampleBakedMeshY(sLoc, sd - 1.1)) > 1.4) continue;
              const sc = 0.48 + B.hash(ck * 407 + bw) * 0.62;
              const tint = B.hash(ck * 409 + bw);
              // Capim de praia seco em tons palha/dourado
              tmpC.setHSL(0.030 + tint * 0.025, 0.74, 0.55 + tint * 0.12).convertSRGBToLinear();
              addItem('grass', sLoc, sd, sampleBakedMeshY(sLoc, sd) - 0.07, 0, B.hash(ck * 411 + bw) * Math.PI * 2, 0, sc, sc * (0.72 + B.hash(ck * 413 + bw) * 0.34), sc, tmpC.r, tmpC.g, tmpC.b);
            }
          }
        }

        // Faixa próxima (0-22m): grama, flora rasteira (parque/litoral) e arbustos
        if (!onBridge) {
          for (let g = 0; g < artCfg.grassPerChunk; g++) {
            const sLoc = baseS + B.hash(ck * 157 + g * 2.3) * CHUNK_SIZE;
            const side = B.hash(ck * 163 + g) > 0.5 ? 1 : -1;
            const minSd = weights.park > 0.5 ? 8.15 : 5.75;
            const absSd = minSd + Math.pow(B.hash(ck * 167 + g), artCfg.nearBiasPower) * 16.0;
            if (absSd > PC.lodNearMax) continue;
            if (weights.coast > 0.6 && side > 0 && absSd > 15) continue;
            const sd = side * absSd;
            // Não planta grama em paredões rochosos íngremes da Serra (evita cartões atravessando a rocha)
            if (weights.mountain > 0.25 && Math.abs(sampleBakedMeshY(sLoc, sd + 0.95) - sampleBakedMeshY(sLoc, sd - 0.95)) > 1.05) continue;
            const sc = 0.75 + B.hash(ck * 173 + g) * 0.62;
            const tint = B.hash(ck * 191 + g);
            if (weights.coast > 0.5) tmpC.setHSL(0.040 + tint * 0.025, 0.68, 0.56 + tint * 0.12);
            else tmpC.setRGB(0.96 + tint * 0.04, 0.98, 0.90 + tint * 0.07);
            tmpC.convertSRGBToLinear();
            addItem('grass', sLoc, sd, sampleBakedMeshY(sLoc, sd) - 0.09, 0, B.hash(ck * 179 + g) * Math.PI * 2, 0, sc, sc * (0.78 + B.hash(ck * 181 + g) * 0.42), sc, tmpC.r, tmpC.g, tmpC.b);
          }
          for (let gf = 0; gf < artCfg.floraPerChunk; gf++) {
            if (weights.mountain > 0.45) continue;
            if (B.hash(ck * 233 + gf * 1.9) > 0.88) continue;
            const sLoc = baseS + B.hash(ck * 239 + gf) * CHUNK_SIZE;
            const side = B.hash(ck * 241 + gf) > 0.5 ? 1 : -1;
            if (weights.coast > 0.55 && side > 0) continue;
            const minSd = weights.park > 0.5 ? 8.2 : 6.2;
            const absSd = minSd + Math.pow(B.hash(ck * 251 + gf), artCfg.nearBiasPower) * 13.5;
            if (absSd > PC.lodNearMax) continue;
            const sd = side * absSd;
            if (Math.abs(sampleBakedMeshY(sLoc, sd + 0.95) - sampleBakedMeshY(sLoc, sd - 0.95)) > 1.4) continue;
            const sc = 0.75 + B.hash(ck * 257 + gf) * 0.60;
            const tint = B.hash(ck * 263 + gf);
            if (weights.coast > 0.5) tmpC.setHSL(0.085 + tint * 0.03, 0.48, 0.58 + tint * 0.12);
            else tmpC.setRGB(0.94 + tint * 0.04, 0.97, 0.90 + tint * 0.06);
            tmpC.convertSRGBToLinear();
            addItem('groundFlora', sLoc, sd, sampleBakedMeshY(sLoc, sd) - 0.08, 0, B.hash(ck * 269 + gf) * Math.PI * 2, 0, sc, sc, sc, tmpC.r, tmpC.g, tmpC.b);
          }
          for (let sb = 0; sb < 5; sb++) {
            if (B.hash(ck * 193 + sb) > 0.84) continue;
            const sLoc = baseS + B.hash(ck * 197 + sb) * CHUNK_SIZE;
            const side = B.hash(ck * 199 + sb) > 0.5 ? 1 : -1;
            const absSd = (weights.mountain > 0.4 ? 6.4 : 8.4) + Math.pow(B.hash(ck * 211 + sb), artCfg.nearBiasPower * 0.75) * 14.0;
            if (absSd > PC.lodNearMax) continue;
            if (weights.coast > 0.6 && side > 0 && absSd > 17) continue;
            const sd = side * absSd;
            // Evita arbustos colados/flutuando em paredões rochosos íngremes
            if (Math.abs(sampleBakedMeshY(sLoc, sd + 1.0) - sampleBakedMeshY(sLoc, sd - 1.0)) > 1.25) continue;
            const sc = 0.78 + B.hash(ck * 223 + sb) * 0.60;
            const rx = (B.hash(ck * 224 + sb) - 0.5) * TILT_MAX;
            const rz = (B.hash(ck * 225 + sb) - 0.5) * TILT_MAX;
            const tint = B.hash(ck * 229 + sb);
            tmpC.setHSL(0.25 + tint * 0.06, 0.16, 0.80 + tint * 0.16).convertSRGBToLinear();
            addItem('shrub', sLoc, sd, sampleBakedMeshY(sLoc, sd) + PC.anchorStatic, rx, B.hash(ck * 227 + sb) * Math.PI * 2, rz, sc, sc * 0.88, sc, tmpC.r, tmpC.g, tmpC.b);
          }
        }

        // Serra: estruturas rochosas estratificadas em parte das serras + galhos quebrados caídos nos barrancos
        if (!onBridge && weights.mountain > 0.22) {
          if (weights.mountain > 0.34) {
            [-1, 1].forEach((side, sideI) => {
              const hillRocky = Math.sin(ck * 0.46 + side * 1.85) > 0.02;
              if (!hillRocky) return;
              const numCliffs = B.hash(ck * 53 + sideI * 17) > 0.42 ? 3 : 2;
              for (let cf = 0; cf < numCliffs; cf++) {
                const sLoc = baseS + (cf + 0.15 + B.hash(ck * 71 + cf * 5 + sideI) * 0.7) * (CHUNK_SIZE / numCliffs);
                const absSd = 11.8 + B.hash(ck * 89 + cf * 11 + sideI * 7) * 24.0;
                if (absSd > PC.lodMidMax) continue;
                const sd = side * absSd;
                const sc = 0.96 + B.hash(ck * 97 + cf * 13 + sideI) * 0.82;
                const sx = sc * (0.95 + B.hash(ck * 101 + cf) * 0.36);
                const sy = sc * (0.86 + B.hash(ck * 103 + cf) * 0.50);
                const sz = sc * (0.90 + B.hash(ck * 107 + cf) * 0.32);
                const yC = sampleBakedMeshY(sLoc, sd);
                const yIn = sampleBakedMeshY(sLoc, sd - side * 2.2);
                const yOut = sampleBakedMeshY(sLoc, sd + side * 2.2);
                const anchorY = Math.min(yC, yIn, yOut) - 0.52;
                const ry = (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5) + (B.hash(ck * 109 + cf + sideI) - 0.5) * 0.75;
                const slopeTilt = Math.max(-0.34, Math.min(0.34, Math.atan2((yOut - yIn) * side, 4.4) * 0.45));
                const gShade = 0.84 + B.hash(ck * 113 + cf + sideI) * 0.18;
                tmpC.setRGB(gShade, gShade * 0.99, gShade * 0.95).convertSRGBToLinear();
                const poolKey = ((ck + cf + sideI) % 2 === 0) ? 'cliffA' : 'cliffB';
                addItem(poolKey, sLoc, sd, anchorY, 0, ry, -side * slopeTilt, sx, sy, sz, tmpC.r, tmpC.g, tmpC.b);
              }
            });
          }

          const numBranches = 3 + (B.hash(ck * 241) > 0.42 ? 1 : 0);
          for (let br = 0; br < numBranches; br++) {
            if (B.hash(ck * 251 + br * 4.1) > weights.mountain * 0.96) continue;
            const sLoc = baseS + B.hash(ck * 257 + br) * CHUNK_SIZE;
            const side = B.hash(ck * 263 + br) > 0.5 ? 1 : -1;
            const absSd = br < 2
              ? (6.55 + B.hash(ck * 269 + br) * 6.5)
              : (12.5 + B.hash(ck * 271 + br) * 14.5);
            const sd = side * absSd;
            const yC = sampleBakedMeshY(sLoc, sd);
            const yIn = sampleBakedMeshY(sLoc, sd - side * 1.0);
            const yOut = sampleBakedMeshY(sLoc, sd + side * 1.0);
            const slopeRaw = (yOut - yIn) * side * 0.5;
            if (Math.abs(slopeRaw) > 0.82) continue; // evita galhos espetados em paredões verticais
            const sc = 0.82 + B.hash(ck * 277 + br) * 0.54;
            const slopeTilt = Math.max(-0.46, Math.min(0.46, Math.atan2(slopeRaw, 1.0) * 0.88));
            const ry = (B.hash(ck * 281 + br) > 0.5 ? 0 : Math.PI) + (B.hash(ck * 285 + br) - 0.5) * 0.85;
            const rx = (B.hash(ck * 283 + br) - 0.5) * 0.14;
            const sh = 0.88 + B.hash(ck * 293 + br) * 0.20;
            tmpC.setRGB(sh, sh * 0.96, sh * 0.90).convertSRGBToLinear();
            addItem('brokenBranch', sLoc, sd, yC - 0.03, rx, ry, -side * slopeTilt, sc, sc, sc, tmpC.r, tmpC.g, tmpC.b);
          }
        }

        // Rochas e encostas com LOD: pequenas na faixa próxima (0-22m), médias/grandes recuadas na encosta até 80m, costeiras na orla
        const rockProb = weights.mountain * 0.98 + weights.coast * 0.78 + weights.park * 0.54;
        for (let r = 0; r < artCfg.rocksPerChunk; r++) {
          if (B.hash(ck * 39 + r * 6.7) > rockProb) continue;
          const sLoc = baseS + B.hash(ck * 107 + r) * CHUNK_SIZE;
          const coastShore = weights.coast > 0.5 && B.hash(ck * 111 + r) > 0.52;
          const side = coastShore ? 1 : (weights.coast > 0.5 ? -1 : (B.hash(ck * 109 + r) > 0.5 ? 1 : -1));
          const isSmall = r >= Math.max(3, artCfg.rocksPerChunk - 3);
          const nearBias = Math.pow(B.hash(ck * 113 + r), artCfg.nearBiasPower * 0.75);
          const largeMin = weights.mountain > 0.45 ? 16.0 : 9.5;
          const absSd = coastShore
            ? (16 + nearBias * 18)
            : (isSmall ? (6.4 + nearBias * 13.5) : (largeMin + nearBias * 34.0));
          // LOD: pedras pequenas só na faixa próxima; grandes até 80m
          if (isSmall && absSd > PC.lodNearMax) continue;
          if (absSd > PC.lodMidMax) continue;
          const sd = side * absSd;
          const isParkRock = weights.park > 0.45 && !coastShore;
          const baseSc = isSmall
            ? (0.42 + B.hash(ck * 127 + r) * 0.54)
            : (isParkRock ? (1.10 + B.hash(ck * 127 + r) * 2.05) : (1.05 + B.hash(ck * 127 + r) * 1.55));
          const sx = baseSc * (0.85 + B.hash(ck * 133 + r) * 0.42);
          const sy = baseSc * (0.65 + B.hash(ck * 131 + r) * 0.55);
          const sz = baseSc * (0.85 + B.hash(ck * 137 + r) * 0.42);
          if (coastShore) {
            tmpC.setRGB(0.96 + B.hash(ck * 151 + r) * 0.08, 0.94, 0.90);
          } else if (weights.coast > 0.5) {
            tmpC.setRGB(0.98, 0.92, 0.86);
          } else if (isParkRock) {
            // Pedras de parque: granito claro neutro com leve líquen
            const gShade = 0.94 + B.hash(ck * 151 + r) * 0.14;
            const mossW = B.hash(ck * 153 + r) * 0.10;
            tmpC.setRGB(gShade * (1.0 - mossW), gShade * (1.0 + mossW * 0.10), gShade * (0.96 - mossW * 0.45));
          } else {
            const gShade = 0.90 + B.hash(ck * 151 + r) * 0.16;
            tmpC.setRGB(gShade, gShade * 0.995, gShade * 0.985);
          }
          tmpC.convertSRGBToLinear();
          const poolKey = (coastShore || weights.coast > 0.5)
            ? COAST_ROCK_POOLS[(ck + r) % COAST_ROCK_POOLS.length]
            : ROCK_POOLS[(ck + r) % ROCK_POOLS.length];
          const yC = sampleBakedMeshY(sLoc, sd);
          const yIn = sampleBakedMeshY(sLoc, sd - side * Math.max(0.8, sx * 0.95));
          const yOut = sampleBakedMeshY(sLoc, sd + side * Math.max(0.8, sx * 0.95));
          // Ancora pelo ponto mais baixo sob a pegada da pedra e alinha suavemente à encosta (sem borda flutuante)
          const rockAnchorY = Math.min(yC, yIn, yOut) + PC.anchorRock * (coastShore || weights.coast > 0.5 ? 1.25 : 0.85);
          const slopeTilt = Math.max(-0.42, Math.min(0.42, Math.atan2((yOut - yIn) * side, Math.max(1.6, sx * 1.9)) * 0.55));
          const rx = (B.hash(ck * 139 + r) - 0.5) * 1.5 * TILT_MAX;
          const rz = -side * slopeTilt + (B.hash(ck * 141 + r) - 0.5) * TILT_MAX;
          addItem(poolKey, sLoc, sd, rockAnchorY, rx, B.hash(ck * 149 + r) * Math.PI * 2, rz, sx, sy, sz, tmpC.r, tmpC.g, tmpC.b);
        }

        // Cenário dedicado ao redor das pontes (sem tocar na estrutura existente)
        if (bridgeZone && bridgeZone.type === 'viaduct') {
          // Pinheiros bem distribuídos nas encostas externas, fora da faixa do tabuleiro e dos pilares
          for (let vp = 0; vp < 8; vp++) {
            const sLoc = baseS + 1.2 + B.hash(ck * 431 + vp * 3.7) * 22.6;
            const side = (vp & 1) === 0 ? -1 : 1;
            const absSd = 11.4 + Math.pow(B.hash(ck * 433 + vp * 5.1), 1.15) * 34.0;
            const sd = side * absSd;
            if (Math.abs(sampleBakedMeshY(sLoc, sd + 1.1) - sampleBakedMeshY(sLoc, sd - 1.1)) > 1.5) continue;
            const sc = 0.72 + B.hash(ck * 437 + vp) * 0.72;
            const sy = sc * (0.92 + B.hash(ck * 439 + vp) * 0.36);
            const gy = sampleBakedMeshY(sLoc, sd) + PC.anchorTree - 0.25;
            const ry = B.hash(ck * 443 + vp) * Math.PI * 2;
            const rx = (B.hash(ck * 447 + vp) - 0.5) * 1.2 * TILT_MAX;
            const rz = (B.hash(ck * 449 + vp) - 0.5) * 1.2 * TILT_MAX;
            const tint = B.hash(ck * 451 + vp);
            tmpC.setHSL(0.28 + tint * 0.06, 0.16 + tint * 0.08, 0.82 + tint * 0.16).convertSRGBToLinear();
            addItem('pineTrunk', sLoc, sd, gy, rx, ry, rz, sc, sy, sc, 1, 1, 1, true);
            addItem('pineTop', sLoc, sd, gy, rx, ry, rz, sc, sy, sc, tmpC.r, tmpC.g, tmpC.b, true);
          }
          // Afloramentos rochosos/graníticos coerentes nos taludes do vale
          for (let vr = 0; vr < 5; vr++) {
            const sLoc = baseS + 1.0 + B.hash(ck * 453 + vr * 4.3) * 23.0;
            const side = (vr & 1) === 0 ? 1 : -1;
            const absSd = 11.8 + Math.pow(B.hash(ck * 457 + vr * 2.9), 1.1) * 25.0;
            const sd = side * absSd;
            const sc = 0.86 + B.hash(ck * 461 + vr) * 0.86;
            const sx = sc * (1.0 + B.hash(ck * 463 + vr) * 0.46);
            const sy = sc * (0.82 + B.hash(ck * 467 + vr) * 0.48);
            const sz = sc * (0.90 + B.hash(ck * 479 + vr) * 0.36);
            const yC = sampleBakedMeshY(sLoc, sd);
            const yIn = sampleBakedMeshY(sLoc, sd - side * 2.2);
            const yOut = sampleBakedMeshY(sLoc, sd + side * 2.2);
            const anchorY = Math.min(yC, yIn, yOut) - 0.55;
            const ry = (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5) + (B.hash(ck * 487 + vr) - 0.5) * 0.8;
            const slopeTilt = Math.max(-0.34, Math.min(0.34, Math.atan2((yOut - yIn) * side, 4.4) * 0.45));
            const gShade = 0.84 + B.hash(ck * 491 + vr) * 0.20;
            tmpC.setRGB(gShade, gShade * 0.99, gShade * 0.95).convertSRGBToLinear();
            const poolKey = ((ck + vr) % 2 === 0) ? 'cliffA' : 'cliffB';
            addItem(poolKey, sLoc, sd, anchorY, 0, ry, -side * slopeTilt, sx, sy, sz, tmpC.r, tmpC.g, tmpC.b, true);
          }
          // Blocos rochosos menores e vegetação rasteira naturalizando os taludes
          for (let vb = 0; vb < 3; vb++) {
            const sLoc = baseS + 1.5 + B.hash(ck * 499 + vb * 6.1) * 22.0;
            const side = (vb & 1) === 0 ? -1 : 1;
            const sd = side * (12.0 + B.hash(ck * 503 + vb) * 19.0);
            const baseSc = 0.58 + B.hash(ck * 509 + vb) * 0.92;
            const sx = baseSc * (0.88 + B.hash(ck * 521 + vb) * 0.36);
            const sy = baseSc * (0.66 + B.hash(ck * 523 + vb) * 0.46);
            const sz = baseSc * (0.86 + B.hash(ck * 541 + vb) * 0.34);
            const yC = sampleBakedMeshY(sLoc, sd);
            const yIn = sampleBakedMeshY(sLoc, sd - side * sx);
            const yOut = sampleBakedMeshY(sLoc, sd + side * sx);
            const anchorY = Math.min(yC, yIn, yOut) + PC.anchorRock * 0.85;
            const slopeTilt = Math.max(-0.36, Math.min(0.36, Math.atan2((yOut - yIn) * side, Math.max(1.6, sx * 1.9)) * 0.55));
            const gShade = 0.86 + B.hash(ck * 547 + vb) * 0.16;
            tmpC.setRGB(gShade, gShade * 0.995, gShade * 0.985).convertSRGBToLinear();
            addItem(ROCK_POOLS[(ck + vb) % ROCK_POOLS.length], sLoc, sd, anchorY, 0, B.hash(ck * 557 + vb) * Math.PI * 2, -side * slopeTilt, sx, sy, sz, tmpC.r, tmpC.g, tmpC.b, true);
          }
          for (let vf = 0; vf < 4; vf++) {
            const sLoc = baseS + B.hash(ck * 563 + vf * 3.3) * 25.0;
            const side = (vf & 1) === 0 ? 1 : -1;
            const sd = side * (11.2 + B.hash(ck * 569 + vf) * 17.0);
            if (Math.abs(sampleBakedMeshY(sLoc, sd + 1.0) - sampleBakedMeshY(sLoc, sd - 1.0)) > 1.5) continue;
            const sc = 0.82 + B.hash(ck * 571 + vf) * 0.58;
            const tint = B.hash(ck * 577 + vf);
            tmpC.setHSL(0.25 + tint * 0.07, 0.18, 0.80 + tint * 0.16).convertSRGBToLinear();
            addItem('fern', sLoc, sd, sampleBakedMeshY(sLoc, sd) - 0.06, 0, B.hash(ck * 587 + vf) * Math.PI * 2, 0, sc, sc * (0.88 + B.hash(ck * 593 + vf) * 0.30), sc, tmpC.r, tmpC.g, tmpC.b, true);
          }
          for (let vs = 0; vs < 4; vs++) {
            const sLoc = baseS + B.hash(ck * 599 + vs * 5.3) * 25.0;
            const side = (vs & 1) === 0 ? -1 : 1;
            const sd = side * (11.6 + B.hash(ck * 601 + vs) * 18.0);
            if (Math.abs(sampleBakedMeshY(sLoc, sd + 1.0) - sampleBakedMeshY(sLoc, sd - 1.0)) > 1.5) continue;
            const sc = 0.72 + B.hash(ck * 607 + vs) * 0.56;
            const tint = B.hash(ck * 613 + vs);
            tmpC.setHSL(0.26 + tint * 0.06, 0.18, 0.80 + tint * 0.16).convertSRGBToLinear();
            addItem('shrub', sLoc, sd, sampleBakedMeshY(sLoc, sd) + PC.anchorStatic - 0.08, 0, B.hash(ck * 617 + vs) * Math.PI * 2, 0, sc, sc * 0.86, sc, tmpC.r, tmpC.g, tmpC.b, true);
          }
        } else if (bridgeZone && bridgeZone.type === 'coast') {
          // Pedras costeiras naturais ao longo das margens/canal sob o vão
          for (let cr = 0; cr < 5; cr++) {
            const sLoc = baseS + 1.0 + B.hash(ck * 619 + cr * 3.9) * 23.0;
            const side = (cr % 3 === 0) ? 1 : -1;
            const absSd = 8.2 + Math.pow(B.hash(ck * 631 + cr * 2.3), 1.15) * 17.0;
            const sd = side * absSd;
            const yC = sampleBakedMeshY(sLoc, sd);
            const yIn = sampleBakedMeshY(sLoc, sd - side * 1.1);
            const yOut = sampleBakedMeshY(sLoc, sd + side * 1.1);
            if (Math.abs(yOut - yIn) > 2.4) continue;
            const baseSc = 0.62 + B.hash(ck * 641 + cr) * 0.92;
            const sx = baseSc * (0.88 + B.hash(ck * 643 + cr) * 0.40);
            const sy = baseSc * (0.62 + B.hash(ck * 647 + cr) * 0.48);
            const sz = baseSc * (0.86 + B.hash(ck * 653 + cr) * 0.36);
            const anchorY = Math.min(yC, yIn, yOut) + PC.anchorRock * 1.25;
            const slopeTilt = Math.max(-0.36, Math.min(0.36, Math.atan2((yOut - yIn) * side, Math.max(1.6, sx * 1.9)) * 0.5));
            const wetShade = 0.66 + B.hash(ck * 659 + cr) * 0.24;
            tmpC.setRGB(wetShade * 1.02, wetShade * 0.97, wetShade * 0.90).convertSRGBToLinear();
            addItem(COAST_ROCK_POOLS[(ck + cr) % COAST_ROCK_POOLS.length], sLoc, sd, anchorY, 0, B.hash(ck * 661 + cr) * Math.PI * 2, -side * slopeTilt, sx, sy, sz, tmpC.r, tmpC.g, tmpC.b, true);
          }
          // Tufos de restinga nos barrancos laterais do vão
          for (let cg = 0; cg < 10; cg++) {
            const sLoc = baseS + 0.8 + B.hash(ck * 673 + cg * 2.9) * 23.4;
            const side = (cg & 1) === 0 ? -1 : 1;
            const absSd = 7.2 + Math.pow(B.hash(ck * 677 + cg * 3.7), 1.35) * 13.5;
            const sd = side * absSd;
            if (Math.abs(sampleBakedMeshY(sLoc, sd + 1.0) - sampleBakedMeshY(sLoc, sd - 1.0)) > 1.45) continue;
            const sc = 0.78 + B.hash(ck * 683 + cg) * 0.68;
            const tint = B.hash(ck * 691 + cg);
            tmpC.setHSL(0.17 + tint * 0.06, 0.30 + tint * 0.14, 0.52 + tint * 0.14).convertSRGBToLinear();
            addItem('grass', sLoc, sd, sampleBakedMeshY(sLoc, sd) - 0.06, 0, B.hash(ck * 701 + cg) * Math.PI * 2, 0, sc, sc * (0.88 + B.hash(ck * 709 + cg) * 0.40), sc, tmpC.r, tmpC.g, tmpC.b, true);
          }
          for (let cs = 0; cs < 4; cs++) {
            const sLoc = baseS + 1.0 + B.hash(ck * 719 + cs * 4.7) * 23.0;
            const side = (cs & 1) === 0 ? 1 : -1;
            const sd = side * (7.8 + B.hash(ck * 727 + cs) * 12.0);
            if (Math.abs(sampleBakedMeshY(sLoc, sd + 1.1) - sampleBakedMeshY(sLoc, sd - 1.1)) > 1.5) continue;
            const sc = 0.70 + B.hash(ck * 733 + cs) * 0.58;
            const tint = B.hash(ck * 739 + cs);
            tmpC.setHSL(0.20 + tint * 0.05, 0.28, 0.68 + tint * 0.14).convertSRGBToLinear();
            addItem('shrub', sLoc, sd, sampleBakedMeshY(sLoc, sd) + PC.anchorStatic, 0, B.hash(ck * 743 + cs) * Math.PI * 2, 0, sc, sc * 0.82, sc, tmpC.r, tmpC.g, tmpC.b, true);
          }
          // Adensamento de restinga nos barrancos das cabeceiras (início/fim do vão)
          [bridgeZone.start, bridgeZone.end].forEach((headS, hi) => {
            for (let ht = 0; ht < 7; ht++) {
              const sAbs = headS + (B.hash(ck * 751 + hi * 17 + ht * 3.1) - 0.5) * 15.0;
              const sLocal = sAbs - baseS;
              if (sLocal < 0.4 || sLocal > CHUNK_SIZE - 0.4) continue;
              const side = (ht & 1) === 0 ? -1 : 1;
              const sd = side * (6.5 + B.hash(ck * 757 + hi * 11 + ht * 2.7) * 7.4);
              if (Math.abs(sampleBakedMeshY(sAbs, sd + 1.0) - sampleBakedMeshY(sAbs, sd - 1.0)) > 1.45) continue;
              const sc = 0.80 + B.hash(ck * 761 + hi * 13 + ht) * 0.66;
              const tint = B.hash(ck * 769 + hi * 7 + ht);
              tmpC.setHSL(0.18 + tint * 0.05, 0.32 + tint * 0.12, 0.54 + tint * 0.12).convertSRGBToLinear();
              addItem('grass', sAbs, sd, sampleBakedMeshY(sAbs, sd) - 0.06, 0, B.hash(ck * 773 + hi * 5 + ht) * Math.PI * 2, 0, sc, sc * (0.90 + B.hash(ck * 787 + ht) * 0.42), sc, tmpC.r, tmpC.g, tmpC.b, true);
            }
          });
        }

        chunkBlueprints[ck] = { onBridge, weights, brCenter, items, hasWallL, hasWallR, sideStreets };
      }
    }

    function sampleAtDist(sQuery) {
      const { samples, sStart } = _samplesCache;
      if (!samples.length) return null;
      if (samples.centerPose && Math.abs(sQuery - samples.centerPose.s) < 1e-5) {
        return samples.centerPose;
      }
      const fIdx = (sQuery - sStart) / STEP;
      const i0 = Math.max(0, Math.min(samples.length - 2, Math.floor(fIdx)));
      const t = Math.max(0, Math.min(1, fIdx - i0));
      const a = samples[i0], b = samples[i0 + 1];
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
        yaw: a.yaw + (b.yaw - a.yaw) * t,
        curv: a.curv + (b.curv - a.curv) * t,
        grade: a.grade + (b.grade - a.grade) * t
      };
    }

    function updateStreaming(sDist, choicesMap, timeSec, atmos, ghostState, pulseAge, stageInfo) {
      skyUniforms.uZenithColor.value.copy(atmos.sky);
      skyUniforms.uHorizonColor.value.copy(atmos.fog);
      skyUniforms.uSunDir.value.copy(atmos.sunPos).normalize();
      skyUniforms.uSunColor.value.copy(atmos.sunColor);
      skyUniforms.uNightFactor.value = atmos.nightFactor;
      skyUniforms.uCloudCover.value = atmos.cloudCover != null ? atmos.cloudCover : 0.44;
      foliageUniforms.uTime.value = timeSec;
      foliageUniforms.uSunDir.value.copy(atmos.sunPos).normalize();
      mistTimeUniform.value = timeSec;
      mistColorUniform.value.copy(atmos.fog).lerp(atmos.sky, 0.32);

      const lampGlowF = atmos.lampGlow || 0;
      const buildGlow = lampGlowF * 1.10;
      mats.buildingModern.emissiveIntensity = buildGlow;
      mats.buildingClassic.emissiveIntensity = buildGlow;
      mats.buildingDistant.emissiveIntensity = buildGlow * 0.70;
      mats.lampGlow.emissiveIntensity = 0.14 + lampGlowF * 2.6;
      mats.coastLampGlow.emissiveIntensity = 0.14 + lampGlowF * 2.4;
      mats.delineator.emissiveIntensity = 0.18 + lampGlowF * 1.4;

      const biomeBlendNow = B.getBiomeBlend(sDist);
      const biomeBlendAhead = B.getBiomeBlend(sDist + 150);
      curParkWeight = biomeBlendNow.weights.park || 0;
      curLawnWeight = Math.max(
        (biomeBlendNow.weights.park || 0) + (biomeBlendNow.weights.mountain || 0),
        (biomeBlendAhead.weights.park || 0) + (biomeBlendAhead.weights.mountain || 0)
      );
      const phU = parkHorizon.material.uniforms;
      phU.uFogColor.value.copy(atmos.fog);
      phU.uSunDir.value.copy(atmos.sunPos).normalize();
      phU.uSunColor.value.copy(atmos.sunColor);
      phU.uNightFactor.value = atmos.nightFactor || 0;
      phU.uParkWeight.value = curParkWeight;
      parkHorizon.visible = curParkWeight > 0.01;

      const sStart = Math.floor((sDist - BEHIND) / STEP) * STEP;
      const sEnd = sStart + WIN_LEN;
      const choicesSig = computeChoicesSig(choicesMap);
      const moved = !_samplesCache.samples.length || Math.abs(sDist - lastRebuildDist) > 1e-5 || choicesSig !== lastChoicesSig;
      const gridShifted = !_samplesCache.samples.length || sStart !== lastSStart || choicesSig !== lastChoicesSig;
      const needNormals = gridShifted || Math.abs(sDist - lastNormalsDist) >= (isMob ? 2.5 : 1.5);

      const nearCoast = biomeBlendNow.weights.coast > 0.01 ||
                        B.getBiomeBlend(sDist + 400).weights.coast > 0.05 ||
                        B.getBiomeBlend(sDist - 90).weights.coast > 0.05;
      // Garante o plano de água reflexiva sob o vão da ponte costeira mesmo se a janela cruzar a transição
      let nearCreekBridge = false;
      if (creekBridgeDef) {
        const loopIdxW = Math.floor(sDist / B.LOOP_LEN);
        for (let k = -1; k <= 1; k++) {
          const bS = (loopIdxW + k) * B.LOOP_LEN + creekBridgeDef.start;
          const bE = (loopIdxW + k) * B.LOOP_LEN + creekBridgeDef.end;
          if (bE >= sStart && bS <= sEnd) { nearCreekBridge = true; break; }
        }
      }
      const waterActive = nearCoast || nearCreekBridge;
      const waterNeedsUv = waterActive && (gridShifted || !wasNearCoast);

      if (moved) {
        lastRebuildDist = sDist;
        lastSStart = sStart;
        lastChoicesSig = choicesSig;
        wasNearCoast = waterActive;
        const samples = B.sampleWindowCurve(sDist, sStart, sEnd, STEP, choicesMap);
        _samplesCache.samples = samples;
        _samplesCache.sStart = sStart;

        const rPos = roadGeo.attributes.position.array;
        const rUv = roadGeo.attributes.uv.array;
        const rBio = roadGeo.attributes.aBiome.array;
        const cPos = curbGeo.attributes.position.array;
        const cUv = curbGeo.attributes.uv.array;
        const swPosArr = swGeo.attributes.position.array;
        const swUvArr = swGeo.attributes.uv.array;
        const tPos = terGeo.attributes.position.array;
        const tCol = terGeo.attributes.color.array;
        const tUv = terGeo.attributes.uv.array;
        const tBio = terGeo.attributes.aBiome.array;
        const wPos = waterGeo.attributes.position.array;
        const wUv = waterGeo.attributes.uv.array;
        const bY = bakedLUT.terY;
        const bRgb = bakedLUT.terRgb;
        const curbSideStride = (SEG_LEN + 1) * CURB_PER_SIDE;
        const swSideStride = (SEG_LEN + 1) * SW_PER_SIDE;

        for (let i = 0; i <= SEG_LEN; i++) {
          const sp = samples[i];
          const rx = Math.cos(sp.yaw);
          const rz = Math.sin(sp.yaw);

          const rBase = i * 6;
          rPos[rBase]     = sp.x - rx * ROAD_HALF; rPos[rBase + 1] = sp.y + 0.03; rPos[rBase + 2] = sp.z - rz * ROAD_HALF;
          rPos[rBase + 3] = sp.x + rx * ROAD_HALF; rPos[rBase + 4] = sp.y + 0.03; rPos[rBase + 5] = sp.z + rz * ROAD_HALF;
          if (gridShifted) {
            const uvBase = i * 4;
            const vCoord = sp.s / 14;
            rUv[uvBase] = 0; rUv[uvBase + 1] = vCoord;
            rUv[uvBase + 2] = 1; rUv[uvBase + 3] = vCoord;

            const spBio = B.getBiomeBlend(sp.s).weights;
            const bBase = i * 6;
            rBio[bBase]     = spBio.park; rBio[bBase + 1] = spBio.mountain; rBio[bBase + 2] = spBio.coast;
            rBio[bBase + 3] = spBio.park; rBio[bBase + 4] = spBio.mountain; rBio[bBase + 5] = spBio.coast;
          }

          // Atualiza meio-fio 3D contínuo nos 2 lados (alto no Parque, rente ao cascalho na Serra/Litoral, rebaixado sobre pontes)
          const brCurb = B.getBridgeInfo(sp.s);
          const curbLift = brCurb ? (1 - brCurb.factor) : 1.0;
          const spBiome = B.getBiomeBlend(sp.s).weights;
          const curbHeightScale = Math.max(0.14, spBiome.park) * curbLift;
          for (let side = 0; side < 2; side++) {
            const sign = side === 0 ? -1 : 1;
            const sBase = side * curbSideStride + i * CURB_PER_SIDE;
            for (let p = 0; p < CURB_PER_SIDE; p++) {
              const prof = CURB_PROF[p];
              const ci = (sBase + p) * 3;
              const sd = sign * prof.d;
              cPos[ci]     = sp.x + rx * sd;
              cPos[ci + 1] = sp.y + prof.y * curbHeightScale;
              cPos[ci + 2] = sp.z + rz * sd;
              if (gridShifted) {
                const cu = (sBase + p) * 2;
                cUv[cu] = p / (CURB_PER_SIDE - 1);
                cUv[cu + 1] = sp.s / 6;
              }
            }
          }

          // Calçada contínua 3D de concreto visível apenas no Parque / Cidade (fora de pontes)
          const parkBlend = spBiome.park * curbLift;
          const swFade = Math.max(0, Math.min(1, (parkBlend - 0.18) / 0.35));
          const swDrop = (1 - swFade) * 0.55;
          for (let side = 0; side < 2; side++) {
            const sign = side === 0 ? -1 : 1;
            const sBase = side * swSideStride + i * SW_PER_SIDE;
            for (let p = 0; p < SW_PER_SIDE; p++) {
              const prof = SW_PROF[p];
              const sd = sign * prof.d;
              const terHere = sampleBakedMeshY(sp.s, sd);
              const si = (sBase + p) * 3;
              const swY = prof.skirt
                ? (terHere - 0.18 - swDrop)
                : (p === 0 ? 0.144 : Math.max(0.148, terHere + 0.045)) - swDrop;
              swPosArr[si]     = sp.x + rx * sd;
              swPosArr[si + 1] = sp.y + swY;
              swPosArr[si + 2] = sp.z + rz * sd;
              if (gridShifted) {
                const su = (sBase + p) * 2;
                swUvArr[su] = prof.u;
                swUvArr[su + 1] = sp.s / 6.0;
              }
            }
          }

          const stIdx = B.getBakedStationIndex(sp.s);
          const lutRow = stIdx * TER_COLS;
          for (let j = 0; j < TER_COLS; j++) {
            const sd = SIDE_OFFSETS[j];
            const idx = (i * TER_COLS + j) * 3;
            tPos[idx] = sp.x + rx * sd;
            tPos[idx + 1] = sp.y + bY[lutRow + j];
            tPos[idx + 2] = sp.z + rz * sd;

            if (gridShifted) {
              const cLUT = (lutRow + j) * 3;
              tCol[idx] = bRgb[cLUT];
              tCol[idx + 1] = bRgb[cLUT + 1];
              tCol[idx + 2] = bRgb[cLUT + 2];

              tBio[idx] = spBiome.park;
              tBio[idx + 1] = spBiome.mountain;
              tBio[idx + 2] = spBiome.coast;

              const tu = (i * TER_COLS + j) * 2;
              tUv[tu] = sd * 0.22;
              tUv[tu + 1] = sp.s * 0.22;
            }
          }

          if (waterActive) {
            const waterLevel = sp.y - 2.65;
            for (let j = 0; j < WATER_COLS; j++) {
              const sd = WATER_OFFSETS[j];
              const wi = (i * WATER_COLS + j) * 3;
              wPos[wi] = sp.x + rx * sd;
              wPos[wi + 1] = waterLevel;
              wPos[wi + 2] = sp.z + rz * sd;
              if (waterNeedsUv) {
                const wu = (i * WATER_COLS + j) * 2;
                wUv[wu] = sd;
                wUv[wu + 1] = sp.s;
              }
            }
          }
        }
        roadGeo.attributes.position.needsUpdate = true;
        if (gridShifted) {
          roadGeo.attributes.uv.needsUpdate = true;
          roadGeo.attributes.aBiome.needsUpdate = true;
        }
        if (needNormals) roadGeo.computeVertexNormals();

        curbGeo.attributes.position.needsUpdate = true;
        if (gridShifted) curbGeo.attributes.uv.needsUpdate = true;
        if (needNormals) curbGeo.computeVertexNormals();

        swGeo.attributes.position.needsUpdate = true;
        if (gridShifted) swGeo.attributes.uv.needsUpdate = true;
        if (needNormals) swGeo.computeVertexNormals();

        terGeo.attributes.position.needsUpdate = true;
        if (gridShifted) {
          terGeo.attributes.color.needsUpdate = true;
          terGeo.attributes.uv.needsUpdate = true;
          terGeo.attributes.aBiome.needsUpdate = true;
        }
        if (needNormals) {
          terGeo.computeVertexNormals();
          lastNormalsDist = sDist;
        }

        if (waterActive) {
          waterGeo.attributes.position.needsUpdate = true;
          if (waterNeedsUv) waterGeo.attributes.uv.needsUpdate = true;
        }

        const cIdx = {
          urbanTrunk: 0, urbanCrown: 0, pineTrunk: 0, pineTop: 0,
          palmTrunk: 0, palmCrown: 0, grass: 0, parkLawn: 0, serraSoil: 0, groundFlora: 0, fern: 0, shrub: 0, hedge: 0,
          buildingModern: 0, buildingClassic: 0, buildingDistant: 0, buildingRoof: 0,
          lampPole: 0, lampGlow: 0, coastLampPole: 0, coastLampGlow: 0,
          benchWood: 0, benchMetal: 0,
          drainGrate: 0, guardrail: 0, guardrailPost: 0, stoneWall: 0, ironFence: 0, boardwalkRail: 0,
          delineator: 0, sideStreet: 0,
          signCurve: 0, signRoute: 0, bridgePier: 0, bridgeRail: 0,
          rockA: 0, rockB: 0, rockC: 0, rockCoastA: 0, rockCoastB: 0, rockCoastC: 0, rockCoast: 0, cliffA: 0, cliffB: 0, brokenBranch: 0
        };

        const firstChunk = Math.floor(sStart / CHUNK_SIZE);
        const lastChunk = Math.ceil(sEnd / CHUNK_SIZE);

        for (let ck = firstChunk; ck <= lastChunk; ck++) {
          const ckMod = ((ck % TOTAL_CHUNKS) + TOTAL_CHUNKS) % TOTAL_CHUNKS;
          const loopOff = Math.floor(ck / TOTAL_CHUNKS) * B.LOOP_LEN;
          const baseS = ck * CHUNK_SIZE;
          const bp = chunkBlueprints[ckMod];
          const { weights, brCenter, onBridge, items } = bp;

          // Pontes: pilares e guarda-corpos ao longo do vão alinhados ao declive da pista
          if (onBridge) {
            for (let sub = 0; sub < 5; sub++) {
              const sSub = baseS + sub * 5 + 2.5;
              const sp0 = sampleAtDist(sSub - 2.5);
              const sp1 = sampleAtDist(sSub + 2.5);
              if (!sp0 || !sp1) continue;
              const rx0 = Math.cos(sp0.yaw), rz0 = Math.sin(sp0.yaw);
              const rx1 = Math.cos(sp1.yaw), rz1 = Math.sin(sp1.yaw);
              [-5.18, 5.18].forEach(sd => {
                if (cIdx.bridgeRail < MAX.bridgeRail) {
                  const x0 = sp0.x + rx0 * sd, y0 = sp0.y + 0.02, z0 = sp0.z + rz0 * sd;
                  const x1 = sp1.x + rx1 * sd, y1 = sp1.y + 0.02, z1 = sp1.z + rz1 * sd;
                  _gDir.set(x1 - x0, y1 - y0, z1 - z0).normalize();
                  if (sd > 0) _gDir.negate();
                  _gRight.crossVectors(_upVec, _gDir).normalize();
                  _gUp.crossVectors(_gDir, _gRight).normalize();
                  _basisMat.makeBasis(_gRight, _gUp, _gDir);
                  _dummy.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
                  _dummy.quaternion.setFromRotationMatrix(_basisMat);
                  _dummy.scale.set(1, 1, 1);
                  _dummy.updateMatrix();
                  pools.bridgeRail.setMatrixAt(cIdx.bridgeRail++, _dummy.matrix);
                }
              });
            }
            if (cIdx.bridgePier < MAX.bridgePier) {
              const sp = sampleAtDist(baseS + 12.5);
              if (sp) {
                _dummy.position.set(sp.x, sp.y, sp.z);
                _dummy.rotation.set(0, -sp.yaw, 0);
                _dummy.scale.set(1, 1, 1);
                _dummy.updateMatrix();
                pools.bridgePier.setMatrixAt(cIdx.bridgePier++, _dummy.matrix);
              }
            }
          }

          // Guard-rails metálicos contínuos e nivelados com o declive nas curvas e encostas íngremes
          const spMid = sampleAtDist(baseS + 12.5);
          if (!onBridge && spMid) {
            const isMtn = weights.mountain > 0.30;
            const isCoastGuard = weights.coast > 0.40 && Math.abs(spMid.curv) > 0.0014;
            const isBridgeApproach = !!(brCenter && brCenter.factor > 0.02);
            const sides = [];
            if (isMtn) {
              const slopeL = Math.abs(sampleBakedMeshY(baseS + 12.5, -14.5) - sampleBakedMeshY(baseS + 12.5, -6.0));
              const slopeR = Math.abs(sampleBakedMeshY(baseS + 12.5, 14.5) - sampleBakedMeshY(baseS + 12.5, 6.0));
              if (slopeL > 0.65 || spMid.curv < -0.0007 || Math.abs(spMid.curv) > 0.0012) sides.push(-1);
              if (slopeR > 0.65 || spMid.curv > 0.0007 || Math.abs(spMid.curv) > 0.0012) sides.push(1);
            } else if (weights.coast > 0.38) {
              // No litoral, guard-rail contínuo no lado direito (mar) protegendo a descida para o oceano
              sides.push(1);
              if (spMid.curv < -0.0014) sides.push(-1);
            } else if (isBridgeApproach) {
              sides.push(spMid.curv > 0 ? 1 : -1);
            }
            for (let si = 0; si < sides.length; si++) {
              const gSide = sides[si];
              const sd = gSide * 5.28;
              for (let sub = 0; sub < 5; sub++) {
                const sSub = baseS + sub * 5 + 2.5;
                const sp0 = sampleAtDist(sSub - 2.5);
                const sp1 = sampleAtDist(sSub + 2.5);
                if (!sp0 || !sp1) continue;
                const rx0 = Math.cos(sp0.yaw), rz0 = Math.sin(sp0.yaw);
                const rx1 = Math.cos(sp1.yaw), rz1 = Math.sin(sp1.yaw);
                const x0 = sp0.x + rx0 * sd, y0 = sp0.y + sampleBakedMeshY(sSub - 2.5, sd) + PC.anchorPost, z0 = sp0.z + rz0 * sd;
                const x1 = sp1.x + rx1 * sd, y1 = sp1.y + sampleBakedMeshY(sSub + 2.5, sd) + PC.anchorPost, z1 = sp1.z + rz1 * sd;
                _gDir.set(x1 - x0, y1 - y0, z1 - z0).normalize();
                if (gSide > 0) _gDir.negate();
                _gRight.crossVectors(_upVec, _gDir).normalize();
                _gUp.crossVectors(_gDir, _gRight).normalize();
                _basisMat.makeBasis(_gRight, _gUp, _gDir);
                _dummy.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
                _dummy.quaternion.setFromRotationMatrix(_basisMat);
                _dummy.scale.set(1, 1, 1);
                _dummy.updateMatrix();
                if (cIdx.guardrail < MAX.guardrail) {
                  pools.guardrail.setMatrixAt(cIdx.guardrail++, _dummy.matrix);
                }
                if (cIdx.guardrailPost < MAX.guardrailPost) {
                  pools.guardrailPost.setMatrixAt(cIdx.guardrailPost++, _dummy.matrix);
                }
              }
            }
          }

          // Placas rodoviárias sensíveis à curvatura/inclinação da rota
          if (!onBridge && (ck % 5) === 2) {
            const sp = sampleAtDist(baseS + 6);
            if (sp) {
              const sd = 5.65;
              const rx = Math.cos(sp.yaw), rz = Math.sin(sp.yaw);
              _dummy.position.set(sp.x + rx * sd, sp.y + sampleBakedMeshY(baseS + 6, sd), sp.z + rz * sd);
              _dummy.rotation.set(0, -sp.yaw, 0);
              _dummy.scale.set(1, 1, 1);
              _dummy.updateMatrix();
              if (Math.abs(sp.curv) > 0.0016 || Math.abs(sp.grade) > 0.024) {
                if (cIdx.signCurve < MAX.signCurve) pools.signCurve.setMatrixAt(cIdx.signCurve++, _dummy.matrix);
              } else if (cIdx.signRoute < MAX.signRoute) {
                pools.signRoute.setMatrixAt(cIdx.signRoute++, _dummy.matrix);
              }
            }
          }

          // Estampagem O(1) dos objetos pré-calculados no blueprint do chunk
          for (let ii = 0; ii < items.length; ii++) {
            const it = items[ii];
            const idx = cIdx[it.pool];
            if (idx >= MAX[it.pool]) continue;
            const sp = sampleAtDist(loopOff + it.sLocal);
            if (!sp) continue;
            const rx = Math.cos(sp.yaw), rz = Math.sin(sp.yaw);
            _dummy.position.set(sp.x + rx * it.sd, sp.y + it.yOff, sp.z + rz * it.sd);
            _dummy.rotation.set(it.rx, -sp.yaw + it.ry, it.rz);
            _dummy.scale.set(it.sx, it.sy, it.sz);
            _dummy.updateMatrix();
            const pool = pools[it.pool];
            pool.setMatrixAt(idx, _dummy.matrix);
            if (pool.instanceColor) {
              _color.setRGB(it.cr, it.cg, it.cb);
              pool.setColorAt(idx, _color);
            }
            cIdx[it.pool] = idx + 1;
          }
        }

        // Tapete contínuo de grama alta 3D (Parque 100% + Serra com clareiras de terra 3D entre a grama alta)
        if (curLawnWeight > 0.02) {
          const GRASS_STEP = isMob ? 2.45 : 2.05;
          const row0 = Math.floor((sDist - 8) / GRASS_STEP);
          const rowEnd = row0 + (isMob ? 60 : 78);
          for (let r = row0; r <= rowEnd && cIdx.parkLawn < MAX.parkLawn; r++) {
            const sGrid = r * GRASS_STEP;
            const ckAbs = Math.floor(sGrid / CHUNK_SIZE);
            const ckMod = ((ckAbs % TOTAL_CHUNKS) + TOTAL_CHUNKS) % TOTAL_CHUNKS;
            const bp = chunkBlueprints[ckMod];
            if (!bp || bp.onBridge) continue;
            const parkW = bp.weights.park || 0;
            const mtnW = bp.weights.mountain || 0;
            const lawnWeight = parkW + mtnW;
            if (lawnWeight <= 0.05) continue;
            const sp = sampleAtDist(sGrid);
            if (!sp) continue;

            const lawnFade = Math.min(1.0, Math.max(0.0, (lawnWeight - 0.05) / 0.45));
            const useSerraEdge = mtnW > 0.22 && parkW < 0.55;
            const edgeFade = useSerraEdge ? Math.min(1.0, Math.max(0.0, (mtnW - 0.22) / 0.35)) : 0;
            const rx = Math.cos(sp.yaw), rz = Math.sin(sp.yaw);
            const fX = Math.sin(sp.yaw), fZ = -Math.cos(sp.yaw);
            const loopOffRow = ckAbs * CHUNK_SIZE - (ckMod * CHUNK_SIZE);
            const pathCenter = -12.2 + Math.sin(sGrid * 0.055) * 2.4 + Math.cos(sGrid * 0.025) * 1.1;

            for (let sideIdx = 0; sideIdx < 2 && cIdx.parkLawn < MAX.parkLawn; sideIdx++) {
              const side = sideIdx === 0 ? -1 : 1;
              const hasWall = parkW > 0.25 && (side < 0 ? bp.hasWallL : bp.hasWallR);
              const baseLawnCount = isMob ? Math.min(PARK_LAWN_COLS.length, 11) : PARK_LAWN_COLS.length;
              const totalCols = (useSerraEdge ? SERRA_EDGE_COLS.length : 0) + baseLawnCount;

              for (let colLoop = 0; colLoop < totalCols && cIdx.parkLawn < MAX.parkLawn; colLoop++) {
                const isEdgeSlot = useSerraEdge && colLoop < SERRA_EDGE_COLS.length;
                const col = isEdgeSlot
                  ? SERRA_EDGE_COLS[colLoop]
                  : PARK_LAWN_COLS[colLoop - (useSerraEdge ? SERRA_EDGE_COLS.length : 0)];
                const ci = isEdgeSlot ? (colLoop + 18) : (colLoop - (useSerraEdge ? SERRA_EDGE_COLS.length : 0));
                const baseD = (!isEdgeSlot && ci === 0 && hasWall) ? 8.88 : col.d;
                const h1 = B.hash(r * 131.7 + ci * 37.3 + sideIdx * 19.1);
                const h2 = B.hash(r * 73.1 + ci * 59.7 + sideIdx * 43.3);
                const h3 = B.hash(r * 41.9 + ci * 83.1 + sideIdx * 7.7);

                const staggerS = (!isEdgeSlot && ci >= 2 && (ci % 2 === 1)) ? 1.02 : 0.0;
                const jitS = isEdgeSlot ? 0.45 : (ci === 0 ? 0.48 : (ci === 1 ? 0.90 : 1.45));
                const jitD = isEdgeSlot ? (h2 - 0.5) * 0.22 : (ci === 0 ? h2 * 0.14 : (ci === 1 ? (h2 - 0.5) * 0.75 : (h2 - 0.5) * 1.25));
                const sFinal = sGrid + staggerS + (h1 - 0.5) * jitS;
                const absSd = baseD + jitD;
                const sd = side * absSd;

                // No Parque, preserva a trilha de terra batida e eventuais ruas transversais
                if (parkW > 0.20) {
                  if (side < 0 && Math.abs(sd - pathCenter) < 0.84) continue;
                  if (bp.sideStreets.length) {
                    let onStreet = false;
                    for (let si = 0; si < bp.sideStreets.length; si++) {
                      const st = bp.sideStreets[si];
                      if (st.side === side && absSd < st.maxSd && Math.abs(sFinal - (loopOffRow + st.s)) < 4.4) {
                        onStreet = true;
                        break;
                      }
                    }
                    if (onStreet) continue;
                  }
                }

                const gy = sampleBakedMeshY(sFinal, sd);
                const yL = sampleBakedMeshY(sFinal, sd - 1.0);
                const yR = sampleBakedMeshY(sFinal, sd + 1.0);

                _tRight.set(rx, (yR - yL) * 0.5, rz).normalize();
                _tFwd.set(fX, sp.grade, fZ).normalize();
                _tNorm.crossVectors(_tRight, _tFwd).normalize();

                // Em paredões verticais da Serra mantém rocha viva exposta; cobre todas as encostas, barrancos e taludes
                const slopeFade = mtnW > 0.25 ? Math.max(0.0, Math.min(1.0, (_tNorm.y - 0.68) / 0.16)) : 1.0;
                if (slopeFade <= 0.06) continue;

                _qTilt.setFromUnitVectors(_upVec, _tNorm);
                _qYaw.setFromAxisAngle(_upVec, h3 * Math.PI * 2);
                const ds = sFinal - sGrid;
                const px = sp.x + rx * sd + fX * ds;
                const py = sp.y + gy + sp.grade * ds;
                const pz = sp.z + rz * sd + fZ * ds;

                // Na Serra, abre clareiras orgânicas marrons entre a grama alta e preenche com terra 3D (montículos + torrões + liteira)
                const nEarth = mtnW > 0.25
                  ? (Math.sin(sFinal * 0.125 + sd * 0.195) * 0.48 + Math.cos(sFinal * 0.275 - sd * 0.235) * 0.34 + Math.sin(sFinal * 0.48 + sd * 0.41) * 0.18)
                  : -1.0;
                const earthGap = mtnW > 0.25 ? Math.max(0.0, Math.min(1.0, (nEarth - 0.34) / 0.22)) * mtnW : 0.0;
                const grassEarthMask = 1.0 - earthGap;

                if (mtnW > 0.25 && earthGap > 0.16 && absSd <= 36.0 && cIdx.serraSoil < MAX.serraSoil) {
                  const soilXZ = col.sx * (0.98 + h2 * 0.34);
                  const soilY = (0.85 + h1 * 0.56) * (0.50 + earthGap * 0.65) * slopeFade;
                  _dummy.position.set(px, py - 0.025, pz);
                  _dummy.quaternion.copy(_qTilt).multiply(_qYaw);
                  _dummy.scale.set(soilXZ, soilY, soilXZ);
                  _dummy.updateMatrix();
                  const sIdx = cIdx.serraSoil++;
                  pools.serraSoil.setMatrixAt(sIdx, _dummy.matrix);
                  if (gridShifted || sIdx >= lastSerraSoilCount) {
                    const sLight = 0.50 + h3 * 0.14 + (1 - earthGap) * 0.04;
                    _color.setHSL(0.088 + (h1 - 0.5) * 0.016, 0.12 + h2 * 0.05, sLight).convertSRGBToLinear();
                    pools.serraSoil.setColorAt(sIdx, _color);
                  }
                }

                if (grassEarthMask <= 0.10) continue;

                const scXZ = col.sx * (0.96 + h1 * 0.18);
                const wallTrim = (!isEdgeSlot && ci === 0 && hasWall) ? 0.84 : 1.0;
                const edgeScale = isEdgeSlot ? edgeFade : 1.0;
                const earthTrim = 0.52 + 0.48 * grassEarthMask;
                const scY = col.sy * lawnFade * slopeFade * wallTrim * edgeScale * earthTrim * (0.92 + h2 * 0.36);

                _dummy.position.set(px, py - 0.025, pz);
                _dummy.quaternion.copy(_qTilt).multiply(_qYaw);
                _dummy.scale.set(scXZ, scY, scXZ);
                _dummy.updateMatrix();

                const idx = cIdx.parkLawn++;
                pools.parkLawn.setMatrixAt(idx, _dummy.matrix);

                if (gridShifted || idx >= lastParkLawnCount) {
                  const nWarm = Math.sin(sFinal * 0.017 - sd * 0.031) * 0.5 + 0.5;
                  const nPatch = Math.sin(sFinal * 0.036 + sd * 0.082) * 0.05;
                  const nAlpine = Math.cos(sFinal * 0.023 + sd * 0.049) * 0.5 + 0.5;
                  const hue = 0.235 + nWarm * 0.036 + mtnW * (0.015 + nAlpine * 0.030) + (h1 - 0.5) * 0.022;
                  const sat = 0.14 + nWarm * 0.07 + mtnW * (0.02 + nAlpine * 0.04);
                  const baseLight = 0.88 - mtnW * (0.05 + (1 - nAlpine) * 0.08) + nWarm * 0.14 + nPatch + (h3 - 0.5) * 0.09;
                  _color.setHSL(hue, sat, Math.min(1.04, Math.max(0.66, baseLight))).convertSRGBToLinear();
                  pools.parkLawn.setColorAt(idx, _color);
                }
              }
            }
          }
        }

        const lawnCountChanged = cIdx.parkLawn !== lastParkLawnCount;
        const soilCountChanged = cIdx.serraSoil !== lastSerraSoilCount;
        lastParkLawnCount = cIdx.parkLawn;
        lastSerraSoilCount = cIdx.serraSoil;
        Object.keys(pools).forEach(k => {
          const p = pools[k];
          p.count = cIdx[k];
          p.instanceMatrix.needsUpdate = true;
          const needCol = gridShifted || (k === 'parkLawn' && lawnCountChanged) || (k === 'serraSoil' && soilCountChanged);
          if (needCol && p.instanceColor) p.instanceColor.needsUpdate = true;
        });

        // Marcos (Landmarks)
        const loopIdx = Math.floor(sDist / B.LOOP_LEN);
        landmarkMeshes.forEach(({ def, mesh }) => {
          let bestS = null;
          for (let k = -1; k <= 1; k++) {
            const cand = (loopIdx + k) * B.LOOP_LEN + def.dist;
            if (cand >= sStart && cand <= sEnd) { bestS = cand; break; }
          }
          if (bestS === null) { mesh.visible = false; return; }
          const sp = sampleAtDist(bestS);
          if (!sp) { mesh.visible = false; return; }
          const rx = Math.cos(sp.yaw), rz = Math.sin(sp.yaw);
          const sd = def.side * def.offset;
          mesh.position.set(sp.x + rx * sd, sp.y + (def.side !== 0 ? sampleBakedMeshY(bestS, sd) : 0), sp.z + rz * sd);
          mesh.rotation.set(0, -sp.yaw, 0);
          mesh.visible = true;
        });

        // Névoa localizada no fundo do vale do Viaduto da Serra (km 5)
        if (viaductBridgeDef) {
          const viaductCenterDist = (viaductBridgeDef.start + viaductBridgeDef.end) * 0.5;
          let mistS = null;
          for (let k = -1; k <= 1; k++) {
            const cand = (loopIdx + k) * B.LOOP_LEN + viaductCenterDist;
            if (cand >= sStart + 20 && cand <= sEnd - 20) { mistS = cand; break; }
          }
          const spMist = mistS !== null ? sampleAtDist(mistS) : null;
          if (spMist) {
            viaductMist.visible = true;
            viaductMist.position.set(spMist.x, spMist.y, spMist.z);
            viaductMist.rotation.set(0, -spMist.yaw, 0);
          } else {
            viaductMist.visible = false;
          }
        }

        // Pórticos de KM
        const firstKm = Math.max(1, Math.ceil(sStart / 1000));
        const kmList = [];
        for (let km = firstKm; km * 1000 <= sEnd && kmList.length < gantryPool.length; km++) {
          kmList.push(km);
        }
        gantryPool.forEach((gg, i) => {
          const km = kmList[i];
          if (!km) { gg.visible = false; return; }
          const sp = sampleAtDist(km * 1000);
          if (!sp) { gg.visible = false; return; }
          gg.position.set(sp.x, sp.y, sp.z);
          gg.rotation.set(0, -sp.yaw, 0);
          gg.visible = true;
          if (gg.userData.kmLabel !== km) {
            const isMajor = (km % 5 === 0);
            const bPrim = B.getBiomeBlend(km * 1000).primary;
            const bName = bPrim.name.toUpperCase();
            const accentHex = isMajor ? '#facc15' : (bPrim.accent || '#38bdf8');
            const accentNum = parseInt(accentHex.replace('#', ''), 16);
            const oldMap = gg.userData.signMat.map;
            gg.userData.signMat.map = texLib.buildKmBannerTex(
              `KM ${km}`,
              isMajor ? `MARCO ${km} KM · ${bName}` : bName,
              isMajor,
              { biomeId: bPrim.id, accent: accentHex }
            );
            gg.userData.signMat.needsUpdate = true;
            if (oldMap && oldMap.dispose && !(oldMap.userData && oldMap.userData._ppCached)) oldMap.dispose();
            gg.userData.glowMat.color.setHex(accentNum).convertSRGBToLinear();
            gg.userData.glowMat.emissive.setHex(accentNum).convertSRGBToLinear();
            gg.userData.accentMat.color.setHex(accentNum).convertSRGBToLinear();
            gg.scale.setScalar(isMajor ? 1.07 : 1.0);
            gg.userData.kmLabel = km;
            gg.userData.lastMajor = isMajor;
          }
        });
      }

      waterMesh.visible = waterActive;
      if (waterActive) {
        const nf = atmos.nightFactor || 0;
        const sf = atmos.sunsetFactor || 0;
        waterUniforms.uTime.value = timeSec;
        waterUniforms.uSunDir.value.copy(atmos.sunPos).normalize();
        waterUniforms.uSunColor.value.copy(atmos.sunColor);
        waterUniforms.uZenithColor.value.copy(atmos.sky);
        waterUniforms.uSkyColor.value.copy(atmos.fog);
        waterUniforms.uFogColor.value.copy(atmos.fog).lerp(atmos.sky, 0.55);
        waterUniforms.uFogDensity.value = atmos.fogDensity;
        waterUniforms.uNightFactor.value = nf;
        waterUniforms.uCloudCover.value = atmos.cloudCover != null ? atmos.cloudCover : 0.52;
        waterUniforms.uDeepColor.value.setRGB(
          0.004 * (1 - nf * 0.70),
          0.075 * (1 - nf * 0.80),
          0.310 * (1 - nf * 0.70)
        ).convertSRGBToLinear();
        waterUniforms.uShallowColor.value.setRGB(
          (0.012 + sf * 0.05) * (1 - nf * 0.75),
          0.36 * (1 - nf * 0.80),
          0.42 * (1 - nf * 0.70)
        ).convertSRGBToLinear();
      }

      landmarkMeshes.forEach(({ mesh }) => {
        if (!mesh.visible) return;
        if (mesh.userData.beaconMat) {
          const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.0);
          mesh.userData.beaconMat.emissiveIntensity = 0.42 + atmos.lampGlow * 1.4 + pulse * 0.40;
        }
        if (mesh.userData.lampGlowMat) {
          mesh.userData.lampGlowMat.emissiveIntensity = 0.16 + atmos.lampGlow * 2.4;
        }
        if (mesh.userData.rotatingHead) {
          mesh.userData.rotatingHead.rotation.y = timeSec * 1.15;
        }
        if (mesh.userData.flags) {
          mesh.userData.flags.forEach(f => {
            f.rotation.y = Math.sin(timeSec * 3.4 + (f.userData.phase || 0)) * 0.22;
            f.rotation.x = Math.cos(timeSec * 2.2 + (f.userData.phase || 0)) * 0.08;
          });
        }
      });

      const flash = pulseAge < 1.8 ? Math.max(0, 1 - pulseAge / 1.8) * 2.2 : 0;
      gantryPool.forEach(gg => {
        if (gg.visible) {
          const majorBoost = gg.userData.lastMajor ? 0.35 : 0;
          gg.userData.glowMat.emissiveIntensity = 0.45 + majorBoost + atmos.lampGlow * 1.4 + flash;
        }
      });

      // Portões dinâmicos de Largada e Chegada
      const st = stageInfo || ghostState?.stage || null;
      if (st && st.active) {
        // Largada: visível na contagem e até ~60 m após passar
        const startRel = (st.startDist || 0) - sDist;
        const showStart = st.phase === 'countdown' || (startRel >= -65 && startRel <= 180);
        const spStart = showStart ? sampleAtDist(st.startDist || 0) : null;
        if (showStart && spStart) {
          startGate.position.set(spStart.x, spStart.y, spStart.z);
          startGate.rotation.set(0, -spStart.yaw, 0);
          startGate.visible = true;
          startStrip.position.set(spStart.x, spStart.y + 0.024, spStart.z);
          startStrip.rotation.set(-Math.PI * 0.5, 0, -spStart.yaw);
          startStrip.visible = true;

          const cdSec = st.phase === 'countdown' ? Math.max(0, Math.ceil(st.countdownSec || 0)) : 0;
          const isGo = st.phase === 'live' && startRel > -18 && startRel < 10;
          const bannerState = st.phase === 'countdown' ? (cdSec > 0 ? String(cdSec) : 'VÁ!') : (isGo ? 'VÁ!' : '');
          const bannerAccent = bannerState === 'VÁ!' ? 0x22c55e : 0xc6f02b;
          const key = `s|${bannerState}|${st.label || ''}`;
          if (startGate.userData.lastBannerKey !== key && texLib.buildGateBannerTex) {
            startGate.userData.signMat.map = texLib.buildGateBannerTex(
              'LARGADA',
              st.label || 'POWERPACE',
              bannerAccent,
              bannerState,
              true
            );
            startGate.userData.signMat.needsUpdate = true;
            startGate.userData.lastBannerKey = key;
          }
          startGate.userData.glowMat.color.setHex(bannerAccent).convertSRGBToLinear();
          startGate.userData.glowMat.emissive.setHex(bannerAccent).convertSRGBToLinear();
          startGate.userData.glowMat.emissiveIntensity = 0.6 + atmos.lampGlow * 1.1 + (bannerState === 'VÁ!' ? 1.2 : 0.25);

          // Luzes de largada (5 pares vermelhos que apagam em sequência de 5..1; verdes em VÁ!)
          const lights = startGate.userData.startLights || [];
          lights.forEach((lm, idx) => {
            if (st.phase === 'countdown' && cdSec > 0) {
              const lit = cdSec <= 5 ? (5 - cdSec <= idx) : true;
              lm.emissive.setHex(0xef4444).convertSRGBToLinear();
              lm.color.setHex(lit ? 0xef4444 : 0x2c1414).convertSRGBToLinear();
              lm.emissiveIntensity = lit ? 1.65 : 0.08;
            } else {
              lm.emissive.setHex(0x22c55e).convertSRGBToLinear();
              lm.color.setHex(isGo ? 0x22c55e : 0x163824).convertSRGBToLinear();
              lm.emissiveIntensity = isGo ? 1.6 : 0.2;
            }
          });
        } else {
          startGate.visible = false;
          startStrip.visible = false;
        }

        // Chegada: apenas quando existe meta (distância fixa ou estimativa por tempo restante)
        let targetFinishDist = null;
        if (typeof st.finishDist === 'number' && Number.isFinite(st.finishDist)) {
          targetFinishDist = st.finishDist;
        } else if (typeof st.remainingSec === 'number' && Number.isFinite(st.remainingSec)) {
          const avgMs = Math.max(0.5, st.avgSpeedMs || 3.0);
          targetFinishDist = sDist + Math.max(0, avgMs * st.remainingSec);
        }
        if (targetFinishDist !== null && st.phase !== 'countdown') {
          const finRel = targetFinishDist - sDist;
          const showFin = (finRel >= -65 && finRel <= 260) || st.phase === 'finish';
          const spFin = showFin ? sampleAtDist(targetFinishDist) : null;
          if (showFin && spFin) {
            finishGate.position.set(spFin.x, spFin.y, spFin.z);
            finishGate.rotation.set(0, -spFin.yaw, 0);
            finishGate.visible = true;
            finishStrip.position.set(spFin.x, spFin.y + 0.024, spFin.z);
            finishStrip.rotation.set(-Math.PI * 0.5, 0, -spFin.yaw);
            finishStrip.visible = true;
            const finAccent = st.phase === 'finish' ? 0xc6f02b : 0xfacc15;
            const fKey = `f|${st.phase}|${st.label || ''}`;
            if (finishGate.userData.lastBannerKey !== fKey && texLib.buildGateBannerTex) {
              finishGate.userData.signMat.map = texLib.buildGateBannerTex(
                'CHEGADA',
                st.phase === 'finish' ? 'ETAPA CONCLUÍDA!' : (st.label || 'META DA ETAPA'),
                finAccent,
                st.phase === 'finish' ? 'CHEGADA!' : '',
                true
              );
              finishGate.userData.signMat.needsUpdate = true;
              finishGate.userData.lastBannerKey = fKey;
            }
            const pulse = st.phase === 'finish' ? (0.8 + 0.8 * Math.sin(timeSec * 8)) : 0;
            finishGate.userData.glowMat.color.setHex(finAccent).convertSRGBToLinear();
            finishGate.userData.glowMat.emissive.setHex(finAccent).convertSRGBToLinear();
            finishGate.userData.glowMat.emissiveIntensity = 0.7 + atmos.lampGlow * 1.1 + pulse;
          } else {
            finishGate.visible = false;
            finishStrip.visible = false;
          }
        } else {
          finishGate.visible = false;
          finishStrip.visible = false;
        }
      } else {
        startGate.visible = false;
        finishGate.visible = false;
        startStrip.visible = false;
        finishStrip.visible = false;
      }

      return sampleAtDist(sDist);
    }

    function setSkyCenter(x, y, z) {
      skyMesh.position.set(x, y, z);
      if (parkHorizon.visible) {
        parkHorizon.position.set(x, y - 4.5 - (1 - curParkWeight) * 65, z);
      }
    }

    function setShadowPosition(x, y, z) {
      shadowPlane.position.set(x, y + 0.035, z);
    }

    function prewarm(renderer, camera) {
      if (!renderer || !camera) return;
      if (texLib && texLib.buildKmBannerTex && B && B.getBiomeBlend) {
        for (let km = 1; km <= 10; km++) {
          const isMajor = (km % 5 === 0);
          const bPrim = B.getBiomeBlend(km * 1000).primary;
          const bName = bPrim.name.toUpperCase();
          const accentHex = isMajor ? '#facc15' : (bPrim.accent || '#38bdf8');
          texLib.buildKmBannerTex(
            `KM ${km}`,
            isMajor ? `MARCO ${km} KM · ${bName}` : bName,
            isMajor,
            { biomeId: bPrim.id, accent: accentHex }
          );
        }
      }
      const prevWater = waterMesh.visible;
      const prevPark = parkHorizon.visible;
      const prevLandmarks = landmarkMeshes.map(({ mesh }) => mesh.visible);
      waterMesh.visible = true;
      parkHorizon.visible = true;
      landmarkMeshes.forEach(({ mesh }) => { mesh.visible = true; });
      renderer.compile(scene, camera);
      waterMesh.visible = prevWater;
      parkHorizon.visible = prevPark;
      landmarkMeshes.forEach(({ mesh }, i) => { mesh.visible = prevLandmarks[i]; });
    }

    return {
      group,
      shadowPlane,
      updateStreaming,
      sampleAtDist,
      setSkyCenter,
      setShadowPosition,
      prewarm,
      dispose() {
        (mats._ownedTextures || []).forEach(t => t && t.dispose && t.dispose());
        landmarkMeshes.forEach(({ mesh }) => {
          (mesh.userData?._ownedTextures || []).forEach(t => t && t.dispose && t.dispose());
        });
        gantryPool.forEach(gg => {
          const m = gg.userData.signMat?.map;
          if (m && m.dispose && !(m.userData && m.userData._ppCached)) m.dispose();
          gg.userData.signMat?.dispose?.();
        });
        [startGate, finishGate, startStrip, finishStrip].forEach(obj => {
          (obj.userData?._ownedTextures || []).forEach(t => t && t.dispose && t.dispose());
          const m = obj.userData?.signMat?.map;
          if (m && m.dispose && !(m.userData && m.userData._ppCached)) m.dispose();
        });
        const disposedGeos = new Set();
        group.traverse(o => {
          if (o.geometry && !disposedGeos.has(o.geometry)) {
            disposedGeos.add(o.geometry);
            o.geometry.dispose();
          }
          if (o.material) {
            const ms = Array.isArray(o.material) ? o.material : [o.material];
            ms.forEach(m => m && m.dispose && m.dispose());
          }
        });
        scene.remove(group);
      }
    };
  }

  window.PPWorldStreaming = { createWorld, STREAM_ART_CONFIG, BEHIND, AHEAD };
})();
