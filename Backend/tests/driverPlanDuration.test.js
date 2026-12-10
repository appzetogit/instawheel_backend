import test from 'node:test';
import assert from 'node:assert/strict';
import { passEndsAt, planDays } from '../src/modules/taxi/driver/services/driverSubscriptionService.js';

test('plan length: daily by default, weekly and monthly as set, never below 1 or above a year', () => {
  assert.equal(planDays({}), 1);
  assert.equal(planDays({ duration: 'x' }), 1);
  assert.equal(planDays({ duration: 0 }), 1);
  assert.equal(planDays({ duration: 7 }), 7);
  assert.equal(planDays({ duration: '30' }), 30);
  assert.equal(planDays({ duration: 9999 }), 365);
});

test('a pass ends at the cycle hour, whole days after the cycle it starts in', () => {
  const cycleStart = new Date('2026-12-10T00:30:00.000Z'); // 6:00 AM IST
  assert.equal(passEndsAt(cycleStart, 1).toISOString(), '2026-12-11T00:30:00.000Z');
  assert.equal(passEndsAt(cycleStart, 7).toISOString(), '2026-12-17T00:30:00.000Z');
  assert.equal(passEndsAt(cycleStart, 30).toISOString(), '2027-01-09T00:30:00.000Z');
});
