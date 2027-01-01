import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
global.window = {};
require('./training-metrics.js');
const T = global.window.PPTraining;

test('estimateBikePower returns 0 W when stopped or cadence is 0', () => {
  assert.equal(T.estimateBikePower({ speedKmh: 0, grade: 0, cadenceRpm: 0, weightKg: 70 }), 0);
  assert.equal(T.estimateBikePower({ speedKmh: 0.3, grade: 0.05, cadenceRpm: 80, weightKg: 70 }), 0);
  assert.equal(T.estimateBikePower({ speedKmh: 30, grade: 0, cadenceRpm: 0, weightKg: 70 }), 0);
  assert.equal(T.estimateBikePower({ speedKmh: 30, grade: 0, cadenceRpm: 4, weightKg: 70 }), 0);
});

test('estimateBikePower produces plausible watts at 30 km/h, 90 rpm, 70 kg flat', () => {
  const w = T.estimateBikePower({ speedKmh: 30, grade: 0, cadenceRpm: 90, weightKg: 70 });
  assert.ok(w >= 140 && w <= 190, `Expected 140..190 W, got ${w}`);
});

test('estimateBikePower responds to grade and cadence', () => {
  const flat = T.estimateBikePower({ speedKmh: 30, grade: 0, cadenceRpm: 90, weightKg: 70 });
  const uphill = T.estimateBikePower({ speedKmh: 30, grade: 0.06, cadenceRpm: 90, weightKg: 70 });
  const downhill = T.estimateBikePower({ speedKmh: 30, grade: -0.06, cadenceRpm: 90, weightKg: 70 });
  const lowCad = T.estimateBikePower({ speedKmh: 30, grade: 0, cadenceRpm: 50, weightKg: 70 });

  assert.ok(uphill > flat, `Expected uphill ${uphill} > flat ${flat}`);
  assert.ok(downhill >= 0 && downhill < flat, `Expected downhill ${downhill} < flat ${flat}`);
  assert.ok(flat > lowCad, `Expected 90 rpm (${flat}) > 50 rpm (${lowCad})`);
});

test('estimateBikePower EMA smooths step jumps', () => {
  const raw = T.estimateBikePower({ speedKmh: 35, grade: 0.04, cadenceRpm: 90, weightKg: 70 });
  const smoothed = T.estimateBikePower({ speedKmh: 35, grade: 0.04, cadenceRpm: 90, weightKg: 70, prevWatts: 0, dt: 0.25 });
  assert.ok(smoothed > 0 && smoothed < raw * 0.3, `Expected EMA step < 30% of raw (${smoothed} vs ${raw})`);
});

test('estimateCalories matches kcal = workKj on bike and ACSM net running cost', () => {
  const bike1h = T.estimateCalories({
    sport: 'bike',
    seconds: 3600,
    speedKmh: 32,
    watts: 200,
    profile: { weightKg: 70, heightCm: 175, age: 35, sex: 'neutral' }
  });
  assert.equal(bike1h.workKj, 720);
  assert.equal(bike1h.kcalActive, bike1h.workKj);
  assert.equal(bike1h.kcal, bike1h.workKj);
  assert.equal(bike1h.kcalRest, 0);

  const run1h = T.estimateCalories({
    sport: 'run',
    seconds: 3600,
    speedKmh: 10,
    grade: 0,
    profile: { weightKg: 60, heightCm: 170, age: 30, sex: 'female' }
  });
  assert.ok(Math.abs(run1h.kcalActive - 600) < 15, `Expected ~600 kcal active for 10km/h 60kg, got ${run1h.kcalActive}`);

  const male = T.computeBmr({ weightKg: 70, heightCm: 175, age: 35, sex: 'male' });
  const female = T.computeBmr({ weightKg: 70, heightCm: 175, age: 35, sex: 'female' });
  const neutral = T.computeBmr({ weightKg: 70, heightCm: 175, age: 35, sex: 'neutral' });
  assert.ok(male > neutral && neutral > female);

  const zeroSec = T.estimateCalories({ sport: 'run', seconds: 0, speedKmh: 12 });
  assert.equal(zeroSec.kcal, 0);
  assert.equal(zeroSec.workKj, 0);

  // Stopped athlete burns zero work calories
  const stoppedRun = T.estimateCalories({ sport: 'run', seconds: 600, speedKmh: 0 });
  const stoppedBike = T.estimateCalories({ sport: 'bike', seconds: 600, speedKmh: 0, watts: 0 });
  assert.equal(stoppedRun.kcalActive, 0);
  assert.equal(stoppedBike.kcalActive, 0);
  assert.equal(stoppedBike.workKj, 0);

  // Bike without cadence/power sensor still estimates calories from mechanical work
  const bikeNoCad = T.estimateCalories({ sport: 'bike', seconds: 3600, speedKmh: 30, watts: 0, grade: 0, profile: { weightKg: 70 } });
  assert.ok(bikeNoCad.workKj > 500 && bikeNoCad.workKj < 800, `Expected plausible kJ for 30km/h/1h, got ${bikeNoCad.workKj}`);
  assert.ok(bikeNoCad.kcalActive > 500 && bikeNoCad.kcalActive < 800, `Expected plausible work kcal for 30km/h/1h, got ${bikeNoCad.kcalActive}`);

  // Live power sensor reporting 0 W (coasting) must NOT fall back to estimated mechanical work
  const bikeCoastSensor = T.estimateCalories({ sport: 'bike', seconds: 600, speedKmh: 35, watts: 0, wattsFromSensor: true, grade: 0, profile: { weightKg: 70 } });
  assert.equal(bikeCoastSensor.workKj, 0);
  assert.equal(bikeCoastSensor.kcalActive, 0);

  // Demo 10x elapsed time scales linearly
  const t1 = T.estimateCalories({ sport: 'bike', seconds: 10, watts: 200 });
  const t10 = T.estimateCalories({ sport: 'bike', seconds: 100, watts: 200 });
  assert.ok(Math.abs(t10.kcal - t1.kcal * 10) < 1e-6);
  assert.ok(Math.abs(t10.workKj - t1.workKj * 10) < 1e-6);
});

test('parseDuration, formatDuration, parseGoal and goalProgress work as expected', () => {
  assert.equal(T.parseDuration('30'), 1800);
  assert.equal(T.parseDuration('12.5'), 750);
  assert.equal(T.parseDuration('12,5'), 750);
  assert.equal(T.parseDuration('30:00'), 1800);
  assert.equal(T.parseDuration('1:05:30'), 3930);
  assert.equal(T.parseDuration('0'), 0);
  assert.equal(T.parseDuration(''), 0);

  assert.equal(T.formatDuration(0), '0:00');
  assert.equal(T.formatDuration(754), '12:34');
  assert.equal(T.formatDuration(3930), '1:05:30');

  const gTime = T.parseGoal({ mode: 'time', value: '20:00' });
  assert.deepEqual(gTime, { mode: 'time', target: 1200 });
  const progT = T.goalProgress({ goalMode: 'time', target: 1200, t: 600, d: 3.2 });
  assert.equal(progT.pct, 0.5);
  assert.equal(progT.remaining, 600);
  assert.equal(progT.done, false);

  const progDone = T.goalProgress({ goalMode: 'time', target: 1200, t: 1200, d: 6.4 });
  assert.equal(progDone.pct, 1);
  assert.equal(progDone.done, true);

  const gDist = T.parseGoal({ mode: 'distance', value: '5.5' });
  assert.deepEqual(gDist, { mode: 'distance', target: 5.5 });
  const progD = T.goalProgress({ goalMode: 'distance', target: 5, t: 1200, d: 2.5 });
  assert.equal(progD.pct, 0.5);
  assert.equal(progD.remaining, 2.5);
});

test('migrateProfile clamps values (including FTP/LTHR) and migrateHudOrder preserves legacy 6-item layouts', () => {
  assert.deepEqual(T.migrateProfile(null), {
    weightKg: 70, heightCm: 175, age: 35, sex: 'neutral', wheelCircM: 1.2,
    ftpWatts: 250, lthrBpm: 170, ftpUpdatedAt: 0
  });
  assert.deepEqual(T.migrateProfile({ weightKg: 10, heightCm: 300, age: 200, sex: 'male', wheelCircM: 0.1, ftpWatts: 10, lthrBpm: 999, ftpUpdatedAt: -5 }), {
    weightKg: 30,
    heightCm: 220,
    age: 100,
    sex: 'male',
    wheelCircM: 0.5,
    ftpWatts: 50,
    lthrBpm: 220,
    ftpUpdatedAt: 0
  });
  assert.equal(T.migrateProfile({ wheelCircM: 5 }).wheelCircM, 3);
  assert.equal(T.migrateProfile({ wheelCircM: 2.105 }).wheelCircM, 2.105);
  assert.equal(T.migrateProfile({ ftpWatts: 300, lthrBpm: 168, ftpUpdatedAt: 1700000000000 }).ftpWatts, 300);
  assert.equal(T.migrateProfile({ lthrBpm: 168 }).lthrBpm, 168);

  const runDef = ['v', 'c', 'h', 'p', 'd', 't', 'k'];
  assert.deepEqual(T.migrateHudOrder(['v', 'h', 'c', 'd', 'p', 't'], runDef), ['v', 'h', 'c', 'd', 'p', 't', 'k']);
  assert.deepEqual(T.migrateHudOrder(['k', 'v', 'c', 'h', 'p', 'd', 't'], runDef), ['k', 'v', 'c', 'h', 'p', 'd', 't']);
  assert.deepEqual(T.migrateHudOrder(['bad'], runDef), runDef);
  const bikeDef = ['v', 'c', 'w', 'h', 'd', 't', 'k', 'j'];
  assert.deepEqual(T.migrateHudOrder(['v', 'w', 'c', 'h', 'd', 't', 'k'], bikeDef), ['v', 'w', 'c', 'h', 'd', 't', 'k', 'j']);
  assert.deepEqual(T.migrateHudOrder(['j', 'v', 'c', 'w', 'h', 'd', 't'], bikeDef), ['j', 'v', 'c', 'w', 'h', 'd', 't', 'k']);
  assert.deepEqual(T.migrateHudOrder(['j', 'v', 'c', 'w', 'h', 'd', 't', 'k'], bikeDef), ['j', 'v', 'c', 'w', 'h', 'd', 't', 'k']);
});

test('power and HR zones classify Coggan 7 zones and LTHR 5 zones', () => {
  assert.equal(T.POWER_ZONES.length, 7);
  assert.equal(T.HR_ZONES.length, 5);
  assert.equal(T.classifyPowerZone(130, 250).code, 'Z1');
  assert.equal(T.classifyPowerZone(150, 250).code, 'Z2'); // 60%
  assert.equal(T.classifyPowerZone(200, 250).code, 'Z3'); // 80%
  assert.equal(T.classifyPowerZone(250, 250).code, 'Z4'); // 100%
  assert.equal(T.classifyPowerZone(290, 250).code, 'Z5'); // 116%
  assert.equal(T.classifyPowerZone(340, 250).code, 'Z6'); // 136%
  assert.equal(T.classifyPowerZone(400, 250).code, 'Z7'); // 160%
  assert.equal(T.classifyPowerZone(0, 250).code, 'Z1');
  assert.equal(T.classifyPowerZone(200, 0), null);

  const pz = T.powerZoneTable(250);
  assert.equal(pz.length, 7);
  assert.equal(pz[3].code, 'Z4');
  assert.equal(pz[3].minW, 226);
  assert.equal(pz[3].maxW, 262);
  assert.equal(pz[6].maxW, null);
  assert.equal(pz[6].minW, 376);

  assert.equal(T.classifyHrZone(130, 170).code, 'Z1');
  assert.equal(T.classifyHrZone(145, 170).code, 'Z2'); // 85%
  assert.equal(T.classifyHrZone(156, 170).code, 'Z3'); // 92%
  assert.equal(T.classifyHrZone(165, 170).code, 'Z4'); // 97%
  assert.equal(T.classifyHrZone(172, 170).code, 'Z5');
  assert.equal(T.classifyHrZone(0, 170), null);
  assert.equal(T.hrZoneTable(170).length, 5);
});

test('20-minute FTP test protocol computes 95% FTP and last-15-min LTHR with phases', () => {
  assert.equal(T.FTP_TEST_TOTAL_SEC, 3060);
  const r = T.computeFtpTest({ avg20mW: 280, avg15mHr: 171.4, estimatedPower: true });
  assert.equal(r.ftpWatts, 266);
  assert.equal(r.lthrBpm, 171);
  assert.equal(r.avg20mW, 280);
  assert.equal(r.estimatedPower, true);

  const warm = T.ftpTestPhaseAt(0);
  assert.equal(warm.phase.id, 'warmup');
  assert.equal(warm.phaseRemaining, 600);
  const main = T.ftpTestPhaseAt(600 + 360 + 300 + 300 + 60);
  assert.equal(main.phase.id, 'main');
  assert.equal(main.phaseElapsed, 60);
  const done = T.ftpTestPhaseAt(99999);
  assert.equal(done.done, true);
});

test('buildTcx outputs valid XML with Calories, Watts, per-point speed, Notes and stable externalId', () => {
  const { xml, externalId, fileName } = T.buildTcx({
    k: 'bike',
    t0: Date.parse('2026-12-29T12:00:00Z'),
    t: 20,
    d: 0.2,
    h: 145,
    w: 185,
    wEst: true,
    kcal: 42,
    goalMode: 'time',
    goalSec: 1200,
    pts: [
      [0, 0, 130, 80, 160],
      [10, 80, 145, 88, 185],
      [20, 200, 155, 92, 210]
    ]
  }, { raceId: 'r42', legIndex: 1, biome: 'coast', isTest: true });

  assert.equal(externalId, 'powerpace-r42-2-bike');
  assert.equal(fileName, 'powerpace-r42-2-bike.tcx');
  assert.match(xml, /<Activity Sport="Biking">/);
  assert.match(xml, /<Calories>42<\/Calories>/);
  assert.match(xml, /<Watts>185<\/Watts>/);
  assert.match(xml, /<Speed>8\.00<\/Speed>/);
  assert.match(xml, /<Speed>12\.00<\/Speed>/);
  assert.match(xml, /estimada por cadencia\/velocidade/);
  assert.match(xml, /TESTE/);
});
