// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { countTripDays, splitExtraDayAmount, quoteExtraDays, serializeExtraDays } from '../src/modules/taxi/services/outstationExtraDayService.js';

const rule = { outstation_extra_day_charge: 1200, outstation_extra_day_commission_type: 1, outstation_extra_day_commission: 20 };

test('trip days count the travel day and the return day', () => {
  assert.equal(countTripDays('2026-12-05', '2026-12-05'), 1);
  assert.equal(countTripDays('2026-12-05', '2026-12-07'), 3);
  assert.equal(countTripDays('2026-12-05', ''), 1);
  assert.equal(countTripDays('2026-12-07', '2026-12-05'), 1); // return before start
  assert.equal(countTripDays('garbage', '2026-12-05'), 1);
  assert.equal(countTripDays('2026-12-05', '2027-12-05'), 30); // capped
});

test('ISO instants are counted on the India calendar', () => {
  // 20:00 UTC on the 5th is 01:30 IST on the 6th
  assert.equal(countTripDays('2026-12-05T20:00:00.000Z', '2026-12-07T10:00:00.000Z'), 2);
});

test('percentage cut: admin and driver shares add up to the charge', () => {
  assert.deepEqual(splitExtraDayAmount({ amount: 2400, days: 2, type: 1, value: 20 }), { adminShare: 480, driverShare: 1920 });
});

test('100 percent gives admin the whole extra-day amount', () => {
  assert.deepEqual(splitExtraDayAmount({ amount: 2400, days: 2, type: 1, value: 100 }), { adminShare: 2400, driverShare: 0 });
  assert.equal(splitExtraDayAmount({ amount: 2400, days: 2, type: 1, value: 250 }).adminShare, 2400); // never above the charge
});

test('fixed cut is per extra day', () => {
  assert.deepEqual(splitExtraDayAmount({ amount: 3600, days: 3, type: 2, value: 200 }), { adminShare: 600, driverShare: 3000 });
});

test('3-day round trip pays 2 extra days; one-way and same-day pay none', () => {
  const q = quoteExtraDays({ rule, tripType: 'round_trip', travelDate: '2026-12-05', returnDate: '2026-12-07' });
  assert.equal(q.days, 2);
  assert.equal(q.amount, 2400);
  assert.equal(q.adminShare, 480);
  assert.equal(q.driverShare, 1920);
  assert.equal(quoteExtraDays({ rule, tripType: 'one_way', travelDate: '2026-12-05', returnDate: '2026-12-07' }).amount, 0);
  assert.equal(quoteExtraDays({ rule, tripType: 'round_trip', travelDate: '2026-12-05', returnDate: '2026-12-05' }).amount, 0);
  assert.equal(quoteExtraDays({ rule: null, tripType: 'round_trip', travelDate: '2026-12-05', returnDate: '2026-12-07' }).amount, 0);
});

test('serialize shows what is still due after an in-app online payment', () => {
  const ride = {
    fare: 3000,
    extraDays: { chargePerDay: 1200, tripDays: 3, days: 2, amount: 2400, adminShare: 480, driverShare: 1920 },
    driverPaymentCollection: { source: 'rider_fare_online', status: 'paid', amount: 600 },
  };
  assert.equal(serializeExtraDays(ride).fareDueAtEnd, 2400);
  assert.equal(serializeExtraDays({ fare: 500 }), null);
});
