import test from 'node:test';
import assert from 'node:assert/strict';
import { orderMatchesRequestCharge, requestChargeNotes } from '../src/modules/taxi/services/poolingRequestChargeService.js';

const request = { userId: 'u1', routeId: 'r1', vehicleId: 'v1', scheduleId: 's1', travelDate: '2026-12-10', seats: ['2-1', '1-1'] };
const paidOrder = (over = {}) => ({ status: 'paid', amount: 5000, notes: requestChargeNotes(request), ...over });

test('a paid order for the same request and amount matches, whatever the seat order', () => {
  assert.equal(orderMatchesRequestCharge(paidOrder(), { ...request, seats: ['1-1', '2-1'], amount: 50 }), true);
});

test('an unpaid order, a wrong amount, another rider or other seats do not match', () => {
  assert.equal(orderMatchesRequestCharge(paidOrder({ status: 'created' }), { ...request, amount: 50 }), false);
  assert.equal(orderMatchesRequestCharge(paidOrder(), { ...request, amount: 60 }), false);
  assert.equal(orderMatchesRequestCharge(paidOrder(), { ...request, userId: 'u2', amount: 50 }), false);
  assert.equal(orderMatchesRequestCharge(paidOrder(), { ...request, seats: ['1-1'], amount: 50 }), false);
});

test('an order from another purpose (e.g. a full fare order) cannot be reused', () => {
  const other = paidOrder({ notes: { ...requestChargeNotes(request), purpose: 'pooling_fare' } });
  assert.equal(orderMatchesRequestCharge(other, { ...request, amount: 50 }), false);
});
