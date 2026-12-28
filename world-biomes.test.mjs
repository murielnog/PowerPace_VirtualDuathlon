import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
global.window = {};
global.THREE = {
  Vector3: class { set() {} },
  Color: class { constructor() { this.r = 0; this.g = 0; this.b = 0; } setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; } convertSRGBToLinear() { return this; } lerp() { return this; } }
};
require('./world-biomes.js');
const B = global.window.PPWorldBiomes;

function dist3(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

test('sampleWindowCurve anchors centerPose at exact (0,0,0) across 10m and 5m boundaries', () => {
  const testDistances = [0, 4.9, 5.0, 5.1, 9.9, 10.0, 10.1, 14.9, 15.1, 2150, 2155];
  for (const s of testDistances) {
    const sStart = Math.floor((s - 200) / 10) * 10;
    const samples = B.sampleWindowCurve(s, sStart, sStart + 1000, 10, {});
    assert.equal(samples.centerPose.x, 0);
    assert.equal(samples.centerPose.y, 0);
    assert.equal(samples.centerPose.z, 0);
    assert.equal(samples.centerPose.s, s);
  }
});

test('fixed world point moves continuously without 10m or heading snaps across 4.9->5.1 and 9.9->10.1', () => {
  const pairs = [
    [4.95, 5.05],
    [9.95, 10.05],
    [14.95, 15.05],
    [2249.95, 2250.05]
  ];
  const choices = { park_fork: 'hill' };
  for (const [sA, sB] of pairs) {
    const startA = Math.floor((sA - 200) / 10) * 10;
    const startB = Math.floor((sB - 200) / 10) * 10;
    const sampA = B.sampleWindowCurve(sA, startA, startA + 1000, 10, choices);
    const sampB = B.sampleWindowCurve(sB, startB, startB + 1000, 10, choices);

    // Pick a fixed landmark sample at s=40 (or s=2280 for fork) ahead of the runner
    const targetS = sA < 100 ? 40 : 2280;
    const pA = sampA.find(x => x.s === targetS);
    const pB = sampB.find(x => x.s === targetS);
    assert.ok(pA && pB);

    const ds = sB - sA; // 0.10m
    const jump = dist3(pA, pB);
    // Relative displacement of a fixed world point over 0.10m forward advance must be <= ~0.15m (never 10m!)
    assert.ok(jump < 0.2, `Expected continuous motion across ${sA}->${sB}, got jump=${jump}`);
    assert.ok(Math.abs(pB.yaw - pA.yaw) < 0.002, `Expected continuous yaw across ${sA}->${sB}`);
    // Specifically, distance from origin must strictly decrease as runner approaches targetS
    const dOriginA = Math.hypot(pA.x, pA.y, pA.z);
    const dOriginB = Math.hypot(pB.x, pB.y, pB.z);
    assert.ok(dOriginB < dOriginA && Math.abs((dOriginA - dOriginB) - ds) < 0.05);
  }
});

test('5m step sampleWindowCurve remains continuous across step boundaries and bridges depress valley terrain', () => {
  const step = 5;
  const sampA = B.sampleWindowCurve(4.95, Math.floor((4.95 - 200) / step) * step, Math.floor((4.95 - 200) / step) * step + 1000, step, {});
  const sampB = B.sampleWindowCurve(5.05, Math.floor((5.05 - 200) / step) * step, Math.floor((5.05 - 200) / step) * step + 1000, step, {});
  const pA = sampA.find(x => x.s === 50);
  const pB = sampB.find(x => x.s === 50);
  assert.ok(pA && pB);
  assert.ok(dist3(pA, pB) < 0.16, `Expected smooth 5m window motion, got jump=${dist3(pA, pB)}`);

  // Park sidewalk rises gently (+0.10m..+0.15m) at 6m offset; bridge at km 5 depresses terrain below -10m outside deck
  const parkSidewalk = B.terrainOffsetY(600, 6.2);
  assert.ok(parkSidewalk > 0.04, `Expected raised park sidewalk, got ${parkSidewalk}`);
  const km5Bridge = B.getBridgeInfo(5000);
  assert.ok(km5Bridge && km5Bridge.factor > 0.9);
  const valleyUnderViaduct = B.terrainOffsetY(5000, 12);
  assert.ok(valleyUnderViaduct < -12, `Expected deep gorge under km5 viaduct, got ${valleyUnderViaduct}`);
});

test('bakeWorldLUT pre-renders 10km terrain stations matching terrainOffsetY and writeTerrainColor', () => {
  const cols = [-155, -23, -6, 6, 23, 155];
  const lut = B.bakeWorldLUT(cols);
  assert.equal(lut.stations, 2000);
  assert.equal(lut.cols, cols.length);
  const tmp = new global.THREE.Color();
  for (const s of [0, 1500, 4980, 5000, 7995, 9995]) {
    const si = B.getBakedStationIndex(s);
    for (let j = 0; j < cols.length; j++) {
      const yExact = B.terrainOffsetY(s, cols[j]);
      const yBaked = lut.terY[si * cols.length + j];
      assert.ok(Math.abs(yExact - yBaked) < 1e-4, `Height mismatch at s=${s} col=${cols[j]}`);
      B.writeTerrainColor(s, cols[j], tmp);
      const cIdx = (si * cols.length + j) * 3;
      assert.ok(Math.abs(tmp.r - lut.terRgb[cIdx]) < 1e-4);
      assert.ok(Math.abs(tmp.g - lut.terRgb[cIdx + 1]) < 1e-4);
      assert.ok(Math.abs(tmp.b - lut.terRgb[cIdx + 2]) < 1e-4);
    }
  }
});

test('getBiomeStartOffset resolves each starting biome accurately and anchors window curve', () => {
  assert.equal(B.getBiomeStartOffset('park'), 0);
  assert.equal(B.getBiomeStartOffset('mountain'), 3000);
  assert.equal(B.getBiomeStartOffset('coast'), 7000);
  assert.equal(B.getBiomeStartOffset('unknown'), 0);

  for (const b of B.BIOMES) {
    const startDist = B.getBiomeStartOffset(b.id);
    const blend = B.getBiomeBlend(startDist);
    assert.equal(blend.primary.id, b.id, `Expected ${b.id} to be primary at s=${startDist}`);
    assert.equal(blend.weights[b.id], 1, `Expected full biome weight for ${b.id} at s=${startDist}`);
    const sStart = Math.floor((startDist - 200) / 10) * 10;
    const samples = B.sampleWindowCurve(startDist, sStart, sStart + 1000, 10, {});
    assert.equal(samples.centerPose.x, 0);
    assert.equal(samples.centerPose.y, 0);
    assert.equal(samples.centerPose.z, 0);
  }
});



