import test from 'node:test';
import assert from 'node:assert/strict';
import { offlineReason, onlineHoursStatus, startSession, stopSession } from '../src/modules/taxi/driver/services/dailyOnlineService.js';
import { parseBookingFor, withTraveller } from '../src/modules/taxi/services/bookingForService.js';

const H = 3600000;
const LIMIT = 12 * H;
const at = (value) => new Date(`${value}+05:30`);

test('offline pauses the clock and the rest is used later the same day', () => {
  let daily = startSession(null, at('2026-12-08T06:00:00'));
  daily = stopSession(daily, at('2026-12-08T08:00:00'), LIMIT);
  assert.equal(onlineHoursStatus(daily, at('2026-12-08T09:00:00'), LIMIT).remainingSeconds, 10 * 3600);
  daily = startSession(daily, at('2026-12-08T10:00:00'));
  assert.equal(offlineReason(daily, at('2026-12-08T19:59:00'), LIMIT), null);
  assert.equal(offlineReason(daily, at('2026-12-08T20:00:00'), LIMIT), 'hours_used');
  daily = stopSession(daily, at('2026-12-08T20:00:00'), LIMIT);
  assert.equal(onlineHoursStatus(daily, at('2026-12-08T22:00:00'), LIMIT).canGoOnline, false);
});

test('midnight IST ends the day even with hours left, and the next day is full again', () => {
  const daily = startSession(null, at('2026-12-08T17:00:00'));
  assert.equal(onlineHoursStatus(daily, at('2026-12-08T18:00:00'), LIMIT).autoOfflineAt.toISOString(), at('2026-12-09T00:00:00').toISOString());
  assert.equal(offlineReason(daily, at('2026-12-09T00:00:30'), LIMIT), 'day_ended');
  assert.equal(onlineHoursStatus(daily, at('2026-12-09T00:01:00'), LIMIT).remainingSeconds, 12 * 3600);
});

test('going online twice does not restart the session; limit 0 means no limit', () => {
  const first = startSession(null, at('2026-12-08T06:00:00'));
  assert.equal(startSession(first, at('2026-12-08T07:00:00')).startedAt, first.startedAt);
  assert.equal(offlineReason(first, at('2026-12-10T07:00:00'), 0), null);
});

test('booking for someone else is validated and the driver sees the traveller', () => {
  assert.equal(parseBookingFor(undefined), undefined);
  assert.equal(parseBookingFor({ name: '', phone: '' }), undefined);
  assert.deepEqual(parseBookingFor({ name: ' Asha ', phone: '+91 98765-43210' }), { name: 'Asha', phone: '9876543210' });
  assert.throws(() => parseBookingFor({ name: 'Asha', phone: '12345' }));
  assert.throws(() => parseBookingFor({ phone: '9876543210' }));
  const user = { name: 'Booker', phone: '9000000000' };
  assert.equal(withTraveller({ bookingFor: { name: 'Asha', phone: '9876543210' } }, user).phone, '9876543210');
  assert.equal(withTraveller({}, user), user);
});
