// Run: node --test tests/startOtp.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { Ride } from '../src/modules/taxi/user/models/Ride.js';
import { assertStartOtp } from '../src/modules/taxi/services/rideService.js';

const writes = [];
Ride.updateOne = async (_filter, update) => { writes.push(update.$set); return {}; };
const ride = (extra = {}) => ({ _id: 'r1', otp: '4821', startOtpFailures: 0, startOtpLastFailedAt: null, ...extra });
const fails = (r, otp, status) => assert.rejects(assertStartOtp(r, otp), (e) => e.statusCode === status || e.status === status);

test('the right PIN passes, with or without spaces', async () => {
  await assertStartOtp(ride(), '4821');
  await assertStartOtp(ride(), ' 4821 ');
});

test('wrong, partial and missing PINs are refused and counted', async () => {
  writes.length = 0;
  await fails(ride(), '1234', 400);
  await fails(ride(), '48', 400);
  await fails(ride(), undefined, 400);
  await fails(ride(), '48210', 400);
  assert.equal(writes.length, 4);
  assert.equal(writes[0].startOtpFailures, 1);
});

test('after 5 wrong tries even the right PIN is refused until the wait is over', async () => {
  const locked = ride({ startOtpFailures: 5, startOtpLastFailedAt: new Date() });
  await fails(locked, '4821', 429);
  const waited = ride({ startOtpFailures: 5, startOtpLastFailedAt: new Date(Date.now() - 11 * 60 * 1000) });
  await assertStartOtp(waited, '4821');
});

test('a ride with no PIN (booked before OTPs) is not blocked', async () => {
  await assertStartOtp(ride({ otp: '' }), '');
});
