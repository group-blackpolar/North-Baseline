import assert from 'node:assert/strict';
import test from 'node:test';
import { fillDays } from './fillDays.ts';

test('fills the 60-day window with zeros and keeps real counts', () => {
  const days = fillDays([{ date: '2026-12-14', count: 5 }, { date: '2026-12-01', count: 2 }], '2026-12-14T18:44:00.000Z');
  assert.equal(days.length, 60);
  assert.deepEqual(days.at(-1), { date: '2026-12-14', count: 5 });
  assert.equal(days[0]!.date, '2026-10-16');
  assert.equal(days.find((d) => d.date === '2026-12-01')!.count, 2);
  assert.equal(days.reduce((a, d) => a + d.count, 0), 7);
});
