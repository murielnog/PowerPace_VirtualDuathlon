/* =====================================================================
   PowerPace — Bicicleta Road 3D Procedural & Cinemática de Ciclismo
   Constrói uma bicicleta aerodinâmica articulada (rodas girando, pedivela,
   pedais nivelados, guidão drop, lanterna traseira) e aplica cinemática
   inversa (IK de 2 ossos) no esqueleto do Xbot.glb para pedalar sentado
   com mãos nos manetes e pés nos pedais.
   ===================================================================== */
(() => {
  'use strict';

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  /**
   * Solver analítico de cinemática inversa de 2 ossos (exposto para testes unitários).
   * Dado início (sx, sy, sz), alvo (tx, ty, tz), comprimentos l1 e l2,
   * e vetor diretor do pólo de dobra (px, py, pz) para o joelho/cotovelo,
   * retorna a posição intermediária exata (junta: joelho ou cotovelo) e o alvo clamped.
   */
  function solveTwoBoneIK(sx, sy, sz, tx, ty, tz, l1, l2, px, py, pz) {
    const dx = tx - sx;
    const dy = ty - sy;
    const dz = tz - sz;
    const rawDist = Math.hypot(dx, dy, dz) || 1e-5;
    const maxReach = (l1 + l2) * 0.992;
    const minReach = Math.max(0.06, Math.abs(l1 - l2) + 0.04);
    const d = clamp(rawDist, minReach, maxReach);

    const ux = dx / rawDist;
    const uy = dy / rawDist;
    const uz = dz / rawDist;

    // Projeta o vetor pólo no plano perpendicular ao segmento (start -> target)
    const pDotU = px * ux + py * uy + pz * uz;
    let bx = px - pDotU * ux;
    let by = py - pDotU * uy;
    let bz = pz - pDotU * uz;
    let bLen = Math.hypot(bx, by, bz);
    if (bLen < 1e-5) {
      // Fallback ortogonal caso pólo seja colinear
      bx = 0; by = 1; bz = 0;
      const d2 = ux * bx + uy * by + uz * bz;
      bx -= d2 * ux; by -= d2 * uy; bz -= d2 * uz;
      bLen = Math.hypot(bx, by, bz) || 1;
    }
    bx /= bLen;
    by /= bLen;
    bz /= bLen;

    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const hSq = Math.max(0, l1 * l1 - a * a);
    const h = Math.sqrt(hSq);

    return {
      midX: sx + ux * a + bx * h,
      midY: sy + uy * a + by * h,
      midZ: sz + uz * a + bz * h,
      endX: sx + ux * d,
      endY: sy + uy * d,
      endZ: sz + uz * d
    };
  }

  function srgbMat(opts) {
    const m = new THREE.MeshStandardMaterial(opts);
    if (m.color) m.color.convertSRGBToLinear();
    if (m.emissive) m.emissive.convertSRGBToLinear();
    return m;
  }

  function addTube(parent, pA, pB, rTop, rBot, mat, segs = 8) {
    const va = new THREE.Vector3(pA[0], pA[1], pA[2]);
    const vb = new THREE.Vector3(pB[0], pB[1], pB[2]);
    const dir = vb.clone().sub(va);
    const len = dir.length();
    if (len < 1e-5) return null;
    const geo = new THREE.CylinderGeometry(rTop, rBot, len, segs);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(va).add(vb).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function buildRoadWheel(mats) {
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.025, 10, 28), mats.rubber);
    tire.rotation.y = Math.PI * 0.5;
    tire.castShadow = true;
    wg.add(tire);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.017, 8, 28), mats.rim);
    rim.rotation.y = Math.PI * 0.5;
    wg.add(rim);

    // Detalhe marca-texto no aro para evidenciar giro da roda
    const decal = new THREE.Mesh(new THREE.TorusGeometry(0.275, 0.008, 6, 10, Math.PI * 0.45), mats.accent);
    decal.rotation.y = Math.PI * 0.5;
    wg.add(decal);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.11, 10), mats.metal);
    hub.rotation.z = Math.PI * 0.5;
    wg.add(hub);

    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.006, 16), mats.metal);
    rotor.rotation.z = Math.PI * 0.5;
    rotor.position.x = 0.036;
    wg.add(rotor);

    const spokeGeo = new THREE.CylinderGeometry(0.0032, 0.0032, 0.54, 4);
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Mesh(spokeGeo, mats.metal);
      sp.rotation.x = (i * Math.PI) / 6;
      wg.add(sp);
    }
    return wg;
  }

  /**
   * Cria bicicleta road completa alinhada no espaço local de botRoot:
   * +Z = frente, +Y = cima, +X = esquerda, pneus apoiados exatamente em y = 0.
   */
  function createRoadBike(opts) {
    const o = opts || {};
    const group = new THREE.Group();
    group.visible = false;

    const mats = {
      frame: srgbMat({ color: o.frameColor !== undefined ? o.frameColor : 0x1a2028, roughness: 0.32, metalness: 0.48 }),
      accent: srgbMat({ color: o.accent !== undefined ? o.accent : 0xc6f02b, roughness: 0.28, metalness: 0.22 }),
      metal: srgbMat({ color: 0xaab4c0, roughness: 0.24, metalness: 0.86 }),
      rubber: srgbMat({ color: 0x14171b, roughness: 0.88, metalness: 0.04 }),
      rim: srgbMat({ color: 0x252b34, roughness: 0.36, metalness: 0.62 }),
      saddle: srgbMat({ color: 0x181b20, roughness: 0.72, metalness: 0.08 }),
      bottle: srgbMat({ color: o.bottle !== undefined ? o.bottle : 0x2fd4c4, roughness: 0.42, metalness: 0.1 }),
      tailLight: srgbMat({ color: 0xff2b3c, emissive: 0xff2030, emissiveIntensity: 1.5, roughness: 0.2 })
    };

    const WHEEL_R = 0.34;
    const CRANK_R = 0.17;
    const BB = [0, 0.285, -0.06];
    const REAR_AXLE = [0, WHEEL_R, -0.51];
    const FRONT_AXLE = [0, WHEEL_R, 0.52];
    const SEAT_CLUSTER = [0, 0.76, -0.22];
    const HEAD_BOT = [0, 0.70, 0.40];
    const HEAD_TOP = [0, 0.84, 0.36];

    // Rodas
    const rearWheel = buildRoadWheel(mats);
    rearWheel.position.set(REAR_AXLE[0], REAR_AXLE[1], REAR_AXLE[2]);
    group.add(rearWheel);

    const frontWheel = buildRoadWheel(mats);
    frontWheel.position.set(FRONT_AXLE[0], FRONT_AXLE[1], FRONT_AXLE[2]);
    group.add(frontWheel);

    // Quadro diamante aerodinâmico
    addTube(group, BB, SEAT_CLUSTER, 0.022, 0.026, mats.frame);
    addTube(group, SEAT_CLUSTER, HEAD_TOP, 0.021, 0.024, mats.frame);
    addTube(group, [0, 0.79, 0.04], [0, 0.81, 0.18], 0.023, 0.023, mats.accent); // faixa lime no top tube
    addTube(group, BB, HEAD_BOT, 0.025, 0.032, mats.frame);
    addTube(group, HEAD_BOT, HEAD_TOP, 0.024, 0.024, mats.frame);

    // Triângulo traseiro (chainstays e seatstays bilaterais)
    [-1, 1].forEach(side => {
      addTube(group, [side * 0.03, BB[1], BB[2]], [side * 0.056, REAR_AXLE[1], REAR_AXLE[2]], 0.014, 0.011, mats.frame);
      addTube(group, [side * 0.024, 0.73, -0.21], [side * 0.056, REAR_AXLE[1], REAR_AXLE[2]], 0.010, 0.009, mats.frame);
      // Garfo dianteiro
      addTube(group, [side * 0.028, 0.69, 0.40], [side * 0.056, FRONT_AXLE[1], FRONT_AXLE[2]], 0.017, 0.012, mats.frame);
      addTube(group, [side * 0.042, 0.51, 0.46], [side * 0.048, 0.44, 0.485], 0.016, 0.015, mats.accent);
    });

    // Canote, selim e lanterna traseira
    addTube(group, SEAT_CLUSTER, [0, 0.895, -0.255], 0.016, 0.016, mats.frame);
    const saddleGroup = new THREE.Group();
    saddleGroup.position.set(0, 0.912, -0.255);
    const saddleMain = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.036, 0.25), mats.saddle);
    saddleMain.castShadow = true;
    saddleGroup.add(saddleMain);
    const saddleNose = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.028, 0.09, 8), mats.saddle);
    saddleNose.rotation.x = Math.PI * 0.5;
    saddleNose.position.set(0, 0, 0.13);
    saddleGroup.add(saddleNose);
    group.add(saddleGroup);

    const tailLight = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.055, 0.024), mats.tailLight);
    tailLight.position.set(0, 0.835, -0.265);
    tailLight.rotation.x = -0.25;
    group.add(tailLight);

    // Caramanhola (garrafa no down tube)
    addTube(group, [0, 0.46, 0.10], [0, 0.58, 0.22], 0.036, 0.034, mats.bottle, 10);

    // Mesa + guidão drop + manetes (hoods)
    addTube(group, HEAD_TOP, [0, 0.88, 0.44], 0.018, 0.018, mats.frame);
    addTube(group, [-0.205, 0.88, 0.44], [0.205, 0.88, 0.44], 0.016, 0.016, mats.rubber);
    [-1, 1].forEach(side => {
      const sx = side * 0.205;
      addTube(group, [sx, 0.88, 0.44], [sx, 0.905, 0.515], 0.017, 0.016, mats.rubber);
      addTube(group, [sx, 0.905, 0.515], [sx, 0.84, 0.535], 0.010, 0.008, mats.metal); // alavanca de freio
      addTube(group, [sx, 0.88, 0.44], [sx, 0.77, 0.47], 0.014, 0.014, mats.rubber);
      addTube(group, [sx, 0.77, 0.47], [sx, 0.76, 0.39], 0.014, 0.014, mats.rubber);
    });

    // Pedivela, coroa e pedais contra-rotacionados
    const crankGroup = new THREE.Group();
    crankGroup.position.set(BB[0], BB[1], BB[2]);
    group.add(crankGroup);

    const bbSpindle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 10), mats.metal);
    bbSpindle.rotation.z = Math.PI * 0.5;
    crankGroup.add(bbSpindle);

    const chainring = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.098, 0.010, 18), mats.metal);
    chainring.rotation.z = Math.PI * 0.5;
    chainring.position.x = -0.056;
    crankGroup.add(chainring);

    // Braço esquerdo (+X, para cima no ângulo 0) e braço direito (-X, para baixo no ângulo 0)
    addTube(crankGroup, [0.075, 0, 0], [0.075, CRANK_R, 0], 0.013, 0.015, mats.frame, 6);
    addTube(crankGroup, [-0.075, 0, 0], [-0.075, -CRANK_R, 0], 0.013, 0.015, mats.frame, 6);

    const pedalGeo = new THREE.BoxGeometry(0.075, 0.022, 0.088);
    const pedalL = new THREE.Mesh(pedalGeo, mats.saddle);
    pedalL.position.set(0.105, CRANK_R, 0);
    crankGroup.add(pedalL);

    const pedalR = new THREE.Mesh(pedalGeo, mats.saddle);
    pedalR.position.set(-0.105, -CRANK_R, 0);
    crankGroup.add(pedalR);

    // Cassete traseiro
    const cassette = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.026, 14), mats.metal);
    cassette.rotation.z = Math.PI * 0.5;
    cassette.position.set(-0.036, 0, 0);
    rearWheel.add(cassette);

    let crankAngle = 0;

    function update(dt, speedMs, cadenceRpm, paused) {
      if (!paused && dt > 0) {
        const dWheel = (speedMs / WHEEL_R) * dt;
        frontWheel.rotation.x += dWheel;
        rearWheel.rotation.x += dWheel;

        const rpm = cadenceRpm > 8 ? cadenceRpm : (speedMs > 0.3 ? Math.max(48, speedMs * 8.2) : 0);
        if (rpm > 0 && speedMs > 0.1) {
          crankAngle += (rpm * Math.PI * 2 / 60) * dt;
        }
      }
      crankGroup.rotation.x = crankAngle;
      pedalL.rotation.x = -crankAngle;
      pedalR.rotation.x = -crankAngle;
      return crankAngle;
    }

    return {
      group,
      frontWheel,
      rearWheel,
      crankGroup,
      pedalL,
      pedalR,
      wheelRadius: WHEEL_R,
      crankRadius: CRANK_R,
      bbPos: { x: BB[0], y: BB[1], z: BB[2] },
      saddle: { x: 0, y: 0.912, z: -0.255, halfHeight: 0.018 },
      hoodL: { x: 0.205, y: 0.905, z: 0.505 },
      hoodR: { x: -0.205, y: 0.905, z: 0.505 },
      getCrankAngle: () => crankAngle,
      update,
      dispose() {
        group.traverse(o => {
          if (o.geometry) o.geometry.dispose();
        });
        Object.values(mats).forEach(m => m && m.dispose && m.dispose());
      }
    };
  }

  /**
   * Controla a postura e pedalada procedural do esqueleto do Xbot.glb.
   * Restaura perfeitamente o esqueleto ao voltar para o modo Corrida.
   */
  function createCyclistController(botRoot) {
    const bones = {};
    const restPose = new Map();
    botRoot.traverse(o => {
      if (o.isBone) {
        const clean = (o.name || '').replace(/[:]/g, '');
        bones[o.name] = o;
        bones[clean] = o;
        const shortName = clean.replace(/^mixamorig/, '');
        if (shortName) bones[shortName] = o;
        restPose.set(o, {
          pos: o.position.clone(),
          quat: o.quaternion.clone(),
          scale: o.scale ? o.scale.clone() : null
        });
      }
    });

    // Deriva comprimentos/centros reais do esqueleto já ajustado pelas
    // proporções anatômicas (world-avatar-look.js), com fallback coerente.
    const prop = (botRoot.userData && botRoot.userData.ppProportions) || {};
    const limbScale = prop.limbLengths || {};
    const seatProp = prop.seat || {};
    function numOr(v, fallback) {
      return (typeof v === 'number' && isFinite(v) && v > 0) ? v : fallback;
    }

    botRoot.updateMatrixWorld(true);
    const _rootInv = new THREE.Matrix4().copy(botRoot.matrixWorld).invert();
    const _tmpA = new THREE.Vector3();
    const _tmpB = new THREE.Vector3();
    function restPosInRoot(bone, out) {
      if (!bone) return null;
      return out.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(_rootInv);
    }
    function boneDistance(a, b) {
      if (!a || !b) return 0;
      if (!restPosInRoot(a, _tmpA) || !restPosInRoot(b, _tmpB)) return 0;
      return _tmpA.distanceTo(_tmpB);
    }
    function limbLength(a, b, key, fallback) {
      const d = boneDistance(a, b);
      if (!(d > 0.05)) return fallback;
      return d * numOr(limbScale[key], 1);
    }

    const THIGH_L = limbLength(
      bones.LeftUpLeg || bones.RightUpLeg,
      bones.LeftLeg || bones.RightLeg, 'thigh', 0.444
    );
    const SHIN_L = limbLength(
      bones.LeftLeg || bones.RightLeg,
      bones.LeftFoot || bones.RightFoot, 'shin', 0.444
    );
    const UARM_L = limbLength(
      bones.LeftArm || bones.RightArm,
      bones.LeftForeArm || bones.RightForeArm, 'upperArm', 0.278
    );
    const FARM_L = limbLength(
      bones.LeftForeArm || bones.RightForeArm,
      bones.LeftHand || bones.RightHand, 'forearm', 0.283
    );

    const hips = bones.Hips;
    // Unidades locais dos ossos (Armature do Xbot = 0,01 m/unidade).
    let hipUnitToMeters = 0.01;
    if (hips && hips.parent && hips.parent.scale) {
      const s = Math.abs(hips.parent.scale.x);
      if (s > 1e-5) hipUnitToMeters = s;
    }
    const hipHeightScale = numOr(prop.hipHeightScale, 1);
    let hipJointBelowHips = 0.0675 * hipHeightScale;
    if (hips) {
      const upLeg = bones.LeftUpLeg || bones.RightUpLeg;
      if (upLeg && restPosInRoot(hips, _tmpA) && restPosInRoot(upLeg, _tmpB)) {
        const dy = Math.abs(_tmpA.y - _tmpB.y);
        if (dy > 0.02 && dy < 0.15) hipJointBelowHips = dy * hipHeightScale;
      }
    }
    let hipHalfWidth = 0.082;
    const upLegRef = bones.LeftUpLeg || bones.RightUpLeg;
    if (upLegRef && restPosInRoot(upLegRef, _tmpA)) {
      const hx = Math.abs(_tmpA.x);
      if (hx > 0.04 && hx < 0.14) hipHalfWidth = hx;
    }
    const stanceHalfWidth = hipHalfWidth +
      numOr(seatProp.stanceExtraHalfWidthM, 0.013);

    const _invBot = new THREE.Matrix4();
    const _invPar = new THREE.Matrix4();
    const _parQuatInv = new THREE.Quaternion();
    const _rotMat = new THREE.Matrix4();
    const _targetWorld = new THREE.Vector3();
    const _sPos = new THREE.Vector3();
    const _xAx = new THREE.Vector3();
    const _yAx = new THREE.Vector3();
    const _zAx = new THREE.Vector3();
    const _dir = new THREE.Vector3();
    const _pole = new THREE.Vector3();
    const _euler = new THREE.Euler();
    const _qExtra = new THREE.Quaternion();

    function getPosInBot(obj, out) {
      return out.setFromMatrixPosition(obj.matrixWorld).applyMatrix4(_invBot);
    }

    function setBoneAimBasis(bone, dirInBot, poleInBot, restMode, rollRad) {
      if (!bone || !bone.parent) return;
      _parQuatInv.setFromRotationMatrix(_invPar.copy(bone.parent.matrixWorld).extractRotation(_invPar)).invert();
      // Converter vetores do espaço de botRoot para mundo e depois para espaço local do pai
      _dir.copy(dirInBot).transformDirection(botRoot.matrixWorld).applyQuaternion(_parQuatInv).normalize();
      _pole.copy(poleInBot).transformDirection(botRoot.matrixWorld).applyQuaternion(_parQuatInv).normalize();

      if (restMode === '-Y') {
        // Pernas: eixo de repouso aponta para -Y; X aponta lateral (+X)
        _yAx.copy(_dir).negate();
        _zAx.crossVectors(_pole, _yAx);
        if (_zAx.lengthSq() < 1e-6) _zAx.set(0, 0, 1);
        _zAx.normalize();
        _xAx.crossVectors(_yAx, _zAx).normalize();
        _zAx.crossVectors(_xAx, _yAx).normalize();
      } else if (restMode === '+X') {
        // Braço esquerdo: eixo de repouso aponta para +X
        _xAx.copy(_dir);
        _zAx.crossVectors(_xAx, _pole);
        if (_zAx.lengthSq() < 1e-6) _zAx.set(0, 0, 1);
        _zAx.normalize();
        _yAx.crossVectors(_zAx, _xAx).normalize();
        _zAx.crossVectors(_xAx, _yAx).normalize();
      } else {
        // Braço direito: eixo de repouso aponta para -X (portanto +X local = -dir)
        _xAx.copy(_dir).negate();
        _zAx.crossVectors(_xAx, _pole);
        if (_zAx.lengthSq() < 1e-6) _zAx.set(0, 0, 1);
        _zAx.normalize();
        _yAx.crossVectors(_zAx, _xAx).normalize();
        _zAx.crossVectors(_xAx, _yAx).normalize();
      }

      _rotMat.makeBasis(_xAx, _yAx, _zAx);
      bone.quaternion.setFromRotationMatrix(_rotMat);
      if (rollRad) {
        _euler.set(rollRad, 0, 0, 'XYZ');
        _qExtra.setFromEuler(_euler);
        bone.quaternion.multiply(_qExtra);
      }
      bone.updateMatrixWorld(true);
    }

    function resetAllBones() {
      restPose.forEach((rest, obj) => {
        obj.position.copy(rest.pos);
        obj.quaternion.copy(rest.quat);
        if (rest.scale && obj.scale) obj.scale.copy(rest.scale);
      });
      botRoot.updateMatrixWorld(true);
    }

    function applyCyclingPose(bike, crankAngle) {
      const hips = bones.Hips;
      if (!hips) return;

      // Garante pose base limpa em cada quadro (sem resíduo de animação de corrida)
      resetAllBones();

      // Posiciona pélvis no selim usando o offset real Hips->UpLeg e as
      // dimensões do selim da bicicleta (sem constantes mágicas em cm).
      const saddle = bike.saddle || { x: 0, y: 0.912, z: -0.255, halfHeight: 0.018 };
      const saddleHalfH = typeof saddle.halfHeight === 'number' ? saddle.halfHeight : 0.018;
      const hipJointTargetY = saddle.y + saddleHalfH - numOr(seatProp.sinkM, 0.006);
      const hipsWorldY = hipJointTargetY + hipJointBelowHips;
      const hipsWorldZ = (saddle.z !== undefined ? saddle.z : -0.255) +
        numOr(seatProp.forwardOffsetM, 0.010);
      const hipsWorldX = saddle.x || 0;
      hips.position.set(
        hipsWorldX / hipUnitToMeters,
        hipsWorldY / hipUnitToMeters,
        hipsWorldZ / hipUnitToMeters
      );
      hips.rotation.set(0, 0, Math.sin(crankAngle) * 0.025);

      // Inclinação aerodinâmica de ciclismo de estrada (+X inclina tronco para +Z)
      const bSpine = bones.Spine;
      const bSpine1 = bones.Spine1;
      const bSpine2 = bones.Spine2;
      const bNeck = bones.Neck;
      const bHead = bones.Head;
      const breath = Math.sin(crankAngle * 2) * 0.012;
      if (bSpine) bSpine.rotation.set(0.28 + breath, 0, 0);
      if (bSpine1) bSpine1.rotation.set(0.30 + breath, 0, 0);
      if (bSpine2) bSpine2.rotation.set(0.26, 0, 0);
      if (bNeck) bNeck.rotation.set(-0.36, 0, 0);
      if (bHead) bHead.rotation.set(-0.32, 0, 0);

      const lSh = bones.LeftShoulder;
      const rSh = bones.RightShoulder;
      if (lSh) lSh.rotation.set(0.16, -0.14, 0.08);
      if (rSh) rSh.rotation.set(0.16, 0.14, -0.08);

      botRoot.updateMatrixWorld(true);
      _invBot.copy(botRoot.matrixWorld).invert();

      // ---- 1. Pernas presas aos pedais em rotação (IK de 2 ossos) ----
      const legSides = [
        {
          up: bones.LeftUpLeg,
          leg: bones.LeftLeg,
          foot: bones.LeftFoot,
          toe: bones.LeftToeBase,
          side: 1,
          theta: crankAngle
        },
        {
          up: bones.RightUpLeg,
          leg: bones.RightLeg,
          foot: bones.RightFoot,
          toe: bones.RightToeBase,
          side: -1,
          theta: crankAngle + Math.PI
        }
      ];

      for (const ls of legSides) {
        if (!ls.up || !ls.leg) continue;
        const pedalY = bike.bbPos.y + bike.crankRadius * Math.cos(ls.theta);
        const pedalZ = bike.bbPos.z + bike.crankRadius * Math.sin(ls.theta);
        // Tornozelo fica ligeiramente acima e atrás da sapatilha apoiada no pedal
        const ankleX = ls.side * stanceHalfWidth;
        const ankleY = pedalY + 0.082;
        const ankleZ = pedalZ - 0.032;

        getPosInBot(ls.up, _sPos);
        const ik = solveTwoBoneIK(
          _sPos.x, _sPos.y, _sPos.z,
          ankleX, ankleY, ankleZ,
          THIGH_L, SHIN_L,
          ls.side * 0.06, 0.15, 1.0 // joelho aponta para frente (+Z)
        );

        _targetWorld.set(ik.midX - _sPos.x, ik.midY - _sPos.y, ik.midZ - _sPos.z).normalize();
        setBoneAimBasis(ls.up, _targetWorld, _pole.set(1, 0, 0), '-Y', 0);

        getPosInBot(ls.leg, _sPos);
        _targetWorld.set(ik.endX - _sPos.x, ik.endY - _sPos.y, ik.endZ - _sPos.z).normalize();
        setBoneAimBasis(ls.leg, _targetWorld, _pole.set(1, 0, 0), '-Y', 0);

        if (ls.foot) {
          // Mantém o pé praticamente horizontal sobre o pedal com leve flexão no impulso
          const powerPhase = Math.sin(ls.theta);
          ls.foot.rotation.set(0.32 + powerPhase * 0.10, 0, 0);
          if (ls.toe) ls.toe.rotation.set(-0.18, 0, 0);
        }
      }

      // ---- 2. Braços apoiados nos manetes do guidão (IK de 2 ossos) ----
      const armSides = [
        {
          arm: bones.LeftArm,
          fore: bones.LeftForeArm,
          hand: bones.LeftHand,
          hood: bike.hoodL,
          side: 1,
          restMode: '+X'
        },
        {
          arm: bones.RightArm,
          fore: bones.RightForeArm,
          hand: bones.RightHand,
          hood: bike.hoodR,
          side: -1,
          restMode: '-X'
        }
      ];

      for (const as of armSides) {
        if (!as.arm || !as.fore) continue;
        getPosInBot(as.arm, _sPos);
        const ik = solveTwoBoneIK(
          _sPos.x, _sPos.y, _sPos.z,
          as.hood.x, as.hood.y, as.hood.z,
          UARM_L, FARM_L,
          as.side * 0.28, -0.88, -0.35 // cotovelo dobrado para baixo e levemente para fora/trás
        );

        _targetWorld.set(ik.midX - _sPos.x, ik.midY - _sPos.y, ik.midZ - _sPos.z).normalize();
        setBoneAimBasis(as.arm, _targetWorld, _pole.set(0, 1, 0), as.restMode, 0);

        getPosInBot(as.fore, _sPos);
        _targetWorld.set(ik.endX - _sPos.x, ik.endY - _sPos.y, ik.endZ - _sPos.z).normalize();
        setBoneAimBasis(as.fore, _targetWorld, _pole.set(0, 1, 0), as.restMode, 0);

        if (as.hand) {
          as.hand.rotation.set(0, as.side * 0.28, as.side * -0.22);
        }
      }
    }

    return {
      applyCyclingPose,
      restoreRest: resetAllBones
    };
  }

  window.PPWorldCyclist = {
    solveTwoBoneIK,
    createRoadBike,
    createCyclistController
  };
})();
