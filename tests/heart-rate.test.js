/**
 * heart-rate.test.js - The packet reader of the web client, against packets
 * built by hand from the Heart Rate Service specification (0x2A37)
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { parse, describeFlags } = require('../web/heart-rate.js');

const view = (...bytes) => new DataView(Uint8Array.from(bytes).buffer);

describe('Heart Rate Measurement packets', () => {
  test('the packet of the simulator and the ESP32 sketch', () => {
    // 74 BPM; 60000 / 74 = 811 ms = 830 / 1024 s = 0x033E
    const p = parse(view(0x16, 74, 0x3e, 0x03));
    assert.deepEqual(p, { flags: 0x16, bpm: 74, wide: false, contact: 'contact', energyKj: null, rrMs: [811] });
  });

  test('energy before the RR intervals is not read as an RR interval', () => {
    const p = parse(view(0x18, 60, 0x2c, 0x01, 0x00, 0x04)); // 300 kJ, 1024 / 1024 s
    assert.equal(p.energyKj, 300);
    assert.deepEqual(p.rrMs, [1000]);
  });

  test('heart rate in two bytes, and several RR intervals', () => {
    const p = parse(view(0x11, 0x2c, 0x01, 0x00, 0x04, 0x00, 0x02));
    assert.equal(p.bpm, 300);
    assert.deepEqual(p.rrMs, [1000, 500]);
    assert.equal(p.contact, null);
  });

  test('a packet with nothing but the heart rate', () => {
    assert.deepEqual(parse(view(0x00, 72)).rrMs, []);
    assert.equal(parse(view(0x04, 72)).contact, 'no contact');
  });

  test('a view that starts in the middle of a buffer', () => {
    const buffer = Uint8Array.from([9, 9, 0x10, 80, 0x00, 0x03]).buffer;
    assert.deepEqual(parse(new DataView(buffer, 2)).rrMs, [750]);
  });

  test('flags in words', () => {
    assert.equal(describeFlags(0x16), '0x16 (uint8, contact, RR present)');
    assert.equal(describeFlags(0x01), '0x01 (uint16)');
    assert.equal(describeFlags(0x1c), '0x1C (uint8, no contact, energy present, RR present)');
  });
});
