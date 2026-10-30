// The audit case is UTC-3: local 20:00 and 22:00 on the same day are different
// UTC dates. Set the timezone before any Date is built.
process.env.TZ = 'America/Sao_Paulo';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./helpers');

const { sandbox } = createApp(['schedule.js']);

test('todayStr returns the local calendar day, never the UTC day', () => {
  const evening = new Date(2026, 2, 10, 22, 0); // Mar 10 22:00 in UTC-3
  assert.equal(sandbox.todayStr(evening), '2026-03-10');
  assert.equal(sandbox.todayStr(new Date(2026, 2, 10, 20, 0)), '2026-03-10');
});

test('isYesterday compares calendar days', () => {
  const evening = new Date(2026, 2, 10, 22, 0);
  assert.equal(sandbox.isYesterday('2026-03-09', evening), true);
  assert.equal(sandbox.isYesterday('2026-03-10', evening), false);
  assert.equal(sandbox.isYesterday('2026-03-08', evening), false);
  assert.equal(sandbox.isYesterday(null, evening), false);
});

test('canAdvance uses whole local days, not UTC timestamps', () => {
  const evening = new Date(2026, 2, 10, 22, 0);
  assert.equal(sandbox.canAdvance(0, '2026-03-09', evening), true);
  assert.equal(sandbox.canAdvance(0, '2026-03-10', evening), false);
  assert.equal(sandbox.canAdvance(1, '2026-03-10', evening), false);
  assert.equal(sandbox.canAdvance(0, '2026-03-10', new Date(2026, 2, 11, 0, 30)), true);
});

test('getNextAdvanceDate stays on the local calendar', () => {
  const evening = new Date(2026, 2, 10, 22, 0);
  assert.equal(sandbox.getNextAdvanceDate(0, '2026-03-10', evening), '2026-03-11');
  assert.equal(sandbox.getNextAdvanceDate(0, '2026-03-09', evening), null);
});
