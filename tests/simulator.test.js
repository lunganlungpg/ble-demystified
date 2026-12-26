/**
 * simulator.test.js - Unit tests for BLE GATT Simulator & Telemetry Engine
 *
 * Uses Node.js native test runner: node --test tests/*.test.js
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SimulatedGattServer } = require('../simulator/server');
const { TelemetryEngine } = require('../simulator/telemetry');

describe('BLE GATT Peripheral Simulator', () => {
  let sim;

  before(() => {
    sim = new SimulatedGattServer({ port: 3456 });
  });

  after(() => {
    sim.disconnect();
  });

  test('GATT Database initializes with standard services and UUIDs', () => {
    const services = sim.gattDb.services;
    assert.equal(services.length, 4, 'Expected 4 primary services');

    const shortUuids = services.map(s => s.shortUuid);
    assert.ok(shortUuids.includes('0x1800'), 'Includes Generic Access (0x1800)');
    assert.ok(shortUuids.includes('0x180F'), 'Includes Battery Service (0x180F)');
    assert.ok(shortUuids.includes('0x180D'), 'Includes Heart Rate Service (0x180D)');
    assert.ok(shortUuids.includes('0xFFF0'), 'Includes Custom Simulator Control (0xFFF0)');
  });

  test('GAP state transitions from ADVERTISING to CONNECTED and back', () => {
    assert.equal(sim.state, 'ADVERTISING');
    assert.equal(sim.connected, false);

    sim.connect();
    assert.equal(sim.state, 'CONNECTED');
    assert.equal(sim.connected, true);

    sim.disconnect();
    assert.equal(sim.state, 'ADVERTISING');
    assert.equal(sim.connected, false);
  });

  test('Reading Battery Level (0x2A19) returns valid percentage buffer', () => {
    const batteryService = sim.gattDb.services.find(s => s.shortUuid === '0x180F');
    const batteryChar = batteryService.characteristics.find(c => c.shortUuid === '0x2A19');

    assert.ok(batteryChar, 'Battery characteristic found');
    const buf = batteryChar.getValue();
    assert.ok(Buffer.isBuffer(buf), 'Returned value is a Buffer');
    assert.equal(buf.length, 1, 'Battery value is 1 byte');

    const val = buf.readUInt8(0);
    assert.ok(val >= 0 && val <= 100, `Battery level ${val}% is within 0-100%`);
  });

  test('Writing Mode Control (0xFFF1) modifies simulation workout intensity', () => {
    const customService = sim.gattDb.services.find(s => s.shortUuid === '0xFFF0');
    const modeChar = customService.characteristics.find(c => c.shortUuid === '0xFFF1');

    assert.ok(modeChar.properties.includes('WRITE'), 'Characteristic has WRITE property');

    // Write Cardio Mode (1)
    modeChar.onWrite(Buffer.from([1]));
    assert.equal(sim.workoutMode, 1);
    assert.equal(sim.targetBpm, 125, 'Cardio mode targets 125 BPM');

    // Write Sprint Mode (2)
    modeChar.onWrite(Buffer.from([2]));
    assert.equal(sim.workoutMode, 2);
    assert.equal(sim.targetBpm, 168, 'Sprint mode targets 168 BPM');

    // Write Resting Mode (0)
    modeChar.onWrite(Buffer.from([0]));
    assert.equal(sim.workoutMode, 0);
    assert.equal(sim.targetBpm, 72, 'Resting mode targets 72 BPM');
  });

  test('CCCD subscription toggles Heart Rate notifications', () => {
    assert.equal(sim.subscriptions.heartRate, false);

    const okEnable = sim.setSubscription('0x2A37', true);
    assert.equal(okEnable, true);
    assert.equal(sim.subscriptions.heartRate, true);
    assert.ok(sim.heartRateTimer !== null, 'Timer started');

    const okDisable = sim.setSubscription('0x2A37', false);
    assert.equal(okDisable, true);
    assert.equal(sim.subscriptions.heartRate, false);
    assert.equal(sim.heartRateTimer, null, 'Timer cleared');
  });
});

describe('Telemetry Engine & Data Generator', () => {
  test('TelemetryEngine logs events and computes packet jitter', async () => {
    const engine = new TelemetryEngine({ maxEvents: 10, notifyIntervalMs: 25 });

    const event1 = engine.logEvent('NOTIFICATION', { bpm: 72 });
    assert.ok(event1.id === 1);
    assert.ok(event1.rssi <= -50 && event1.rssi >= -85);

    // Sleep briefly to simulate connection interval
    await new Promise(r => setTimeout(r, 25));

    const event2 = engine.logEvent('NOTIFICATION', { bpm: 74 });
    assert.ok(event2.interArrivalMs !== null);
    assert.ok(event2.interArrivalMs >= 20, `Inter-arrival was ${event2.interArrivalMs}ms`);
    assert.ok(Math.abs(event2.jitterMs - (event2.interArrivalMs - 25)) < 0.01);

    // After a pause there is no jitter to report
    engine.resetNotifyClock();
    assert.equal(engine.logEvent('NOTIFICATION').jitterMs, null);
  });

  test('ids stay unique when old events are dropped', () => {
    const engine = new TelemetryEngine({ maxEvents: 5 });
    const ids = Array.from({ length: 12 }, () => engine.logEvent('GATT_READ').id);
    assert.equal(new Set(ids).size, 12);
    const snapshot = engine.getSnapshot();
    assert.equal(snapshot.totalEvents, 12);
    assert.equal(snapshot.storedEvents, 5);
    assert.deepEqual(snapshot.recentEvents.map(e => e.id), [8, 9, 10, 11, 12]);
  });

  test('the sample data are the committed file, and another seed gives other data', () => {
    const file = path.join(__dirname, '..', 'data', 'telemetry.sample.json');
    const committed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    assert.deepEqual(TelemetryEngine.generateSampleDataset(null), committed);
    assert.notDeepEqual(TelemetryEngine.generateSampleDataset(null, 7).timeSeries, committed.timeSeries);
    // The elapsed time is the sum of the intervals
    const total = committed.timeSeries.reduce((sum, p) => sum + p.interArrivalMs, 0);
    assert.ok(Math.abs(committed.timeSeries.at(-1).elapsedMs - total) <= 1);
  });

  test('generateSampleDataset produces compliant time-series and throughput benchmark', () => {
    const dataset = TelemetryEngine.generateSampleDataset(null);

    assert.ok(dataset.metadata, 'Dataset contains metadata');
    assert.equal(dataset.timeSeries.length, 200, 'Emits 200 time-series points');
    assert.equal(dataset.throughputBenchmark.length, 5, 'Contains 5 MTU benchmark points');

    const firstPt = dataset.timeSeries[0];
    assert.ok(firstPt.bpm >= 60 && firstPt.bpm <= 100);
    assert.ok(firstPt.rawPayloadHex.startsWith('10-'));
    assert.ok(firstPt.interArrivalMs > 0);
  });
});

describe('Live stream and HTTP bridge', () => {
  let sim, server, base;

  before(async () => {
    sim = new SimulatedGattServer({ port: 0 });
    sim.notifyIntervalMs = sim.telemetry.notifyIntervalMs = 40; // no need to wait for seconds
    server = sim.start();
    await new Promise(r => server.listening ? r() : server.once('listening', r));
    base = `http://localhost:${server.address().port}`;
  });

  after(() => {
    sim.disconnect();
    server.close();
  });

  const post = (path, body) => fetch(base + path, { method: 'POST', body: JSON.stringify(body) });

  test('heart rate packets agree with the values beside them, and jitter is small', async () => {
    const events = [];
    const stop = sim.telemetry.onEvent(e => { if (e.type === 'HEART_RATE_MEASUREMENT') events.push(e); });
    sim.connect();
    await post('/api/gatt/subscribe', { uuid: '0x2A37', enabled: true });
    while (events.length < 4) await new Promise(r => setTimeout(r, 10));
    await post('/api/gatt/subscribe', { uuid: '0x2A37', enabled: false });
    stop();

    assert.equal(events[0].jitterMs, null, 'the first packet has nothing before it');
    for (const e of events) {
      const packet = Buffer.from(e.rawHex, 'hex');
      assert.equal(packet[0], 0x16);
      assert.equal(packet[1], e.bpm);
      assert.equal(e.rrIntervalMs, Math.round(60000 / e.bpm));
      // 1/1024 s in the packet, milliseconds in the event
      assert.ok(Math.abs(packet.readUInt16LE(2) / 1.024 - e.rrIntervalMs) <= 1);
      if (e.jitterMs !== null) assert.ok(Math.abs(e.jitterMs - (e.interArrivalMs - 40)) < 0.01);
    }
  });

  test('a write that is not one byte is refused and changes nothing', async () => {
    assert.equal((await post('/api/gatt/write', { uuid: '0xFFF1', value: 2 })).status, 200);
    assert.equal(sim.workoutMode, 2);
    for (const value of [undefined, null, '', 'fast', 258, -1, 1.5]) {
      const res = await post('/api/gatt/write', { uuid: '0xFFF1', value });
      assert.equal(res.status, 400, `accepted ${value}`);
      assert.equal(sim.workoutMode, 2);
    }
  });
});
