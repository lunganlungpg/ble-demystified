/**
 * heart-rate.js - Reads a Heart Rate Measurement packet (characteristic 0x2A37)
 *
 * Byte 0 holds flags that say which fields follow, so nothing after it has a
 * fixed place:
 *   bit 0    heart rate in 1 byte (0) or 2 bytes (1)
 *   bits 1-2 skin contact: 0x = not supported, 10 = no contact, 11 = contact
 *   bit 3    energy spent follows (2 bytes, kilojoules)
 *   bit 4    one or more RR intervals follow (2 bytes each, in 1/1024 s)
 *
 * Works in the browser (window.HeartRate) and in Node (for the tests).
 */
(function (root) {
  'use strict';

  /** `view` is a DataView, as Web Bluetooth hands it over. */
  function parse(view) {
    const flags = view.getUint8(0);
    const wide = (flags & 0x01) !== 0;
    const bpm = wide ? view.getUint16(1, true) : view.getUint8(1);
    let offset = wide ? 3 : 2;

    let energyKj = null;
    if (flags & 0x08) {
      energyKj = view.getUint16(offset, true);
      offset += 2; // the RR intervals start after the energy
    }

    const rrMs = [];
    if (flags & 0x10) {
      for (; offset + 2 <= view.byteLength; offset += 2) {
        rrMs.push(Math.round(view.getUint16(offset, true) / 1.024));
      }
    }

    const contact = flags & 0x04 ? (flags & 0x02 ? 'contact' : 'no contact') : null;
    return { flags, bpm, wide, contact, energyKj, rrMs };
  }

  /** The flags in words, such as "0x16 (uint8, contact, RR present)". */
  function describeFlags(flags) {
    const parts = [flags & 0x01 ? 'uint16' : 'uint8'];
    if (flags & 0x04) parts.push(flags & 0x02 ? 'contact' : 'no contact');
    if (flags & 0x08) parts.push('energy present');
    if (flags & 0x10) parts.push('RR present');
    return `0x${flags.toString(16).toUpperCase().padStart(2, '0')} (${parts.join(', ')})`;
  }

  const api = { parse, describeFlags };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HeartRate = api;
})(typeof window !== 'undefined' ? window : globalThis);
