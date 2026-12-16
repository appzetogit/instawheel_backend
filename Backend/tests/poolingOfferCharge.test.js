import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { env } from '../src/config/env.js';
import { AdminAppSetting } from '../src/modules/taxi/admin/models/AdminAppSetting.js';
import { AdminThirdPartySetting } from '../src/modules/taxi/admin/models/AdminThirdPartySetting.js';
import { PoolingRoute } from '../src/modules/taxi/admin/models/PoolingRoute.js';
import { PoolingVehicle } from '../src/modules/taxi/admin/models/PoolingVehicle.js';
import { createPoolingOfferChargeOrder, offerPoolingRide } from '../src/modules/taxi/user/controllers/poolingController.js';
import { offerChargeNotes, offerChargeFields, orderMatchesOfferCharge } from '../src/modules/taxi/services/poolingOfferChargeService.js';

env.redis.enabled = false;

const USER = '000000000000000000000001';
const wallet = { pooling_user_offer_charge_enabled: '1', pooling_user_offer_charge_amount: '20' };
const chain = (value) => ({ select: () => chain(value), populate: () => chain(value), lean: async () => value, then: (resolve) => resolve(value) });

AdminAppSetting.findOne = () => chain({ wallet_setting: wallet });
AdminThirdPartySetting.findOne = async () => ({ payment: { razor_pay: { enabled: '1', environment: 'test', test_api_key: 'rzp_test_key', test_secret_key: 'secret' } } });
const vehicle = { _id: '000000000000000000000002', approve: true, status: 'active', capacity: 4 };
PoolingVehicle.findOne = async () => vehicle;

const routes = [];
PoolingRoute.create = async (doc) => { const route = { _id: `r${routes.length}`, ...doc }; routes.push(route); return route; };
PoolingRoute.findById = (id) => chain(routes.find((r) => r._id === id));
PoolingRoute.findOne = (query) => chain(routes.find((r) => r.offerCharge?.paymentId === query['offerCharge.paymentId']) || null);

let order;
let payment;
const refunds = [];
globalThis.fetch = async (url, options = {}) => {
  let body = order;
  if (url.endsWith('/refund')) { refunds.push(url); body = {}; }
  else if (url.includes('/payments/')) body = payment;
  else if (options.method === 'POST') body = { id: 'order_1', ...JSON.parse(options.body) };
  return { ok: true, status: 200, json: async () => body };
};

// asyncHandler reports errors through next().
const call = (handler, body) => new Promise((resolve) => {
  const res = { code: 200, status(code) { this.code = code; return this; }, json(payload) { resolve({ status: this.code, ...payload }); return this; } };
  handler({ auth: { sub: USER }, body }, res, (error) => resolve({ status: error.statusCode, message: error.message }));
});

const ride = { from: 'Indore', to: 'Bhopal', travelDate: '2099-01-01', departureTime: '10:00' };
const paid = (paymentId) => ({
  ...ride,
  razorpay_order_id: 'order_1',
  razorpay_payment_id: paymentId,
  razorpay_signature: crypto.createHmac('sha256', 'secret').update(`order_1|${paymentId}`).digest('hex'),
});
const paidOrder = (amount = 2000) => ({ status: 'paid', amount, notes: offerChargeNotes({ userId: USER, ...offerChargeFields(ride) }) });

test('a paid order only matches the same user, ride and fee', () => {
  const expected = { userId: USER, amount: 20, ...offerChargeFields(ride) };
  assert.equal(orderMatchesOfferCharge(paidOrder(), expected), true);
  assert.equal(orderMatchesOfferCharge(paidOrder(), { ...expected, amount: 30 }), false);
  assert.equal(orderMatchesOfferCharge(paidOrder(), { ...expected, destinationLabel: 'Pune' }), false);
  assert.equal(orderMatchesOfferCharge({ ...paidOrder(), status: 'created' }, expected), false);
});

test('fee on: nothing is published without payment, and a past time is never charged', async () => {
  assert.equal((await call(offerPoolingRide, ride)).status, 402);
  assert.equal((await call(createPoolingOfferChargeOrder, { ...ride, travelDate: '2020-01-01' })).status, 400);
  assert.equal((await call(createPoolingOfferChargeOrder, ride)).data.amount, 2000);
  vehicle.approve = false;
  assert.equal((await call(createPoolingOfferChargeOrder, ride)).status, 403);
  vehicle.approve = true;
  assert.equal(routes.length, 0);
});

test('one payment publishes one ride', async () => {
  order = paidOrder();
  payment = { order_id: 'order_1', status: 'captured', amount_refunded: 0 };
  const first = await call(offerPoolingRide, paid('pay_1'));
  assert.equal(first.status, 201);
  assert.equal(first.data.offerCharge.status, 'paid');
  const retry = await call(offerPoolingRide, paid('pay_1'));
  assert.equal(retry.status, 200);
  assert.equal(routes.length, 1);
});

test('a changed fee is refunded, and a refunded payment cannot be used again', async () => {
  wallet.pooling_user_offer_charge_amount = '30';
  const { invalidateCachedValue } = await import('../src/utils/cache.js');
  await invalidateCachedValue('cache:settings:wallet');
  order = paidOrder(2000);
  payment = { order_id: 'order_1', status: 'captured', amount_refunded: 0 };
  assert.equal((await call(offerPoolingRide, paid('pay_2'))).status, 400);
  assert.equal(refunds.length, 1);

  payment = { order_id: 'order_1', status: 'refunded', amount_refunded: 2000 };
  wallet.pooling_user_offer_charge_amount = '20';
  await invalidateCachedValue('cache:settings:wallet');
  assert.equal((await call(offerPoolingRide, paid('pay_2'))).status, 400);
  assert.equal(routes.length, 1);
});

test('fee off: the ride is published free', async () => {
  wallet.pooling_user_offer_charge_enabled = '0';
  const { invalidateCachedValue } = await import('../src/utils/cache.js');
  await invalidateCachedValue('cache:settings:wallet');
  assert.equal((await call(offerPoolingRide, ride)).status, 201);
  assert.equal(routes.at(-1).offerCharge, undefined);
});
