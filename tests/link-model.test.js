/**
 * link-model.test.js - The numbers behind the simulator tab of the explainer
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { averageCurrentMa, batteryDays, lifeText, throughputKbps } = require('../explainer/link-model.js');

describe('Battery life and throughput', () => {
  test('current and life at an interval of 20 ms, worked out by hand', () => {
    // awake 1.6 of 20 ms: 0.08 * 8 mA + 0.002 mA = 0.642 mA; 220 mAh / 0.642 mA = 342.7 h
    assert.ok(Math.abs(averageCurrentMa(20) - 0.642) < 1e-12);
    assert.ok(Math.abs(batteryDays(20) - 14.28) < 0.01);
    assert.equal(lifeText(batteryDays(20)), '~14 days');
  });

  test('every setting of the slider gives its own life, and it only grows', () => {
    let last = 0;
    for (let ms = 7.5; ms <= 200; ms += 2.5) {
      const days = batteryDays(ms);
      assert.ok(days > last);
      last = days;
    }
    assert.equal(lifeText(batteryDays(7.5)), '~5 days');
    assert.equal(lifeText(batteryDays(200)), '~5 months');
  });

  test('the text changes to months without a jump', () => {
    assert.equal(lifeText(60.4), '~60 days');
    assert.equal(lifeText(61), '~2 months');
  });

  test('throughput equals the benchmark table of the simulator', () => {
    const { TelemetryEngine } = require('../simulator/telemetry');
    for (const row of TelemetryEngine.generateSampleDataset(null).throughputBenchmark) {
      assert.ok(Math.abs(throughputKbps(20, row.mtu, 0) - row.effectiveKbps) < 1e-9);
    }
    assert.equal(throughputKbps(20, 23, 25), 6);
  });
});
