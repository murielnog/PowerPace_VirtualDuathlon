import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
global.window = {};
require('./world-cyclist.js');
const C = global.window.PPWorldCyclist;

test('solveTwoBoneIK maintains exact bone lengths and forward knee bend through full crank rotation', () => {
  const L1 = 0.444;
  const L2 = 0.444;
  const hip = { x: 0.082, y: 0.925, z: -0.261 };
  const bb = { y: 0.285, z: -0.06, r: 0.17 };

  for (let i = 0; i < 16; i++) {
    const theta = (i / 16) * Math.PI * 2;
    const ankleX = 0.095;
    const ankleY = bb.y + bb.r * Math.cos(theta) + 0.082;
    const ankleZ = bb.z + bb.r * Math.sin(theta) - 0.032;

    const ik = C.solveTwoBoneIK(
      hip.x, hip.y, hip.z,
      ankleX, ankleY, ankleZ,
      L1, L2,
      0.06, 0.15, 1.0
    );

    const dThigh = Math.hypot(ik.midX - hip.x, ik.midY - hip.y, ik.midZ - hip.z);
    const dShin = Math.hypot(ik.endX - ik.midX, ik.endY - ik.midY, ik.endZ - ik.midZ);
    assert.ok(Math.abs(dThigh - L1) < 1e-5, `Thigh length mismatch: ${dThigh}`);
    assert.ok(Math.abs(dShin - L2) < 1e-5, `Shin length mismatch: ${dShin}`);
    // Knee must always bend forward (+Z relative to midpoint of hip->ankle)
    const lineMidZ = (hip.z + ik.endZ) * 0.5;
    assert.ok(ik.midZ > lineMidZ, `Knee bent backward at theta=${theta}: midZ=${ik.midZ}, lineMidZ=${lineMidZ}`);
  }
});

test('solveTwoBoneIK bends cyclist elbows downward/back toward brake hoods', () => {
  const U = 0.278;
  const F = 0.283;
  const sh = { x: 0.16, y: 1.24, z: 0.10 };
  const hood = { x: 0.205, y: 0.905, z: 0.505 };

  const ik = C.solveTwoBoneIK(sh.x, sh.y, sh.z, hood.x, hood.y, hood.z, U, F, 0.28, -0.88, -0.35);
  const dUpper = Math.hypot(ik.midX - sh.x, ik.midY - sh.y, ik.midZ - sh.z);
  const dFore = Math.hypot(ik.endX - ik.midX, ik.endY - ik.midY, ik.endZ - ik.midZ);
  assert.ok(Math.abs(dUpper - U) < 1e-5);
  assert.ok(Math.abs(dFore - F) < 1e-5);
  const lineMidY = (sh.y + ik.endY) * 0.5;
  assert.ok(ik.midY < lineMidY, `Elbow should bend below line: midY=${ik.midY}, lineMidY=${lineMidY}`);
});
