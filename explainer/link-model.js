/**
 * link-model.js - The small calculations behind the simulator tab
 *
 * Works in the browser (window.LinkModel) and in Node (for the tests).
 */
(function (root) {
  'use strict';

  const CELL_MAH = 220;     // CR2032 coin cell
  const AWAKE_MA = 8;       // radio and processor awake
  const ASLEEP_MA = 0.002;
  const AWAKE_MS = 1.6;     // per connection event

  /** Average current in mA when the device wakes up once per connection interval. */
  function averageCurrentMa(intervalMs) {
    const awake = Math.min(1, AWAKE_MS / intervalMs);
    return ASLEEP_MA + AWAKE_MA * awake;
  }

  /** Days until a CR2032 is empty at this current. */
  function batteryDays(intervalMs) {
    return CELL_MAH / averageCurrentMa(intervalMs) / 24;
  }

  /** Days up to two months, months after that: a week must not read as a month. */
  function lifeText(days) {
    if (days < 61) return `~${Math.round(days)} days`;
    return `~${Math.round(days / 30.4)} months`;
  }

  /** One packet per interval; 3 bytes of the MTU are the ATT header. */
  function throughputKbps(intervalMs, mtu, lossPct) {
    return (1000 / intervalMs) * (mtu - 3) * 8 / 1000 * (1 - lossPct / 100);
  }

  const api = { averageCurrentMa, batteryDays, lifeText, throughputKbps };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LinkModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
