import test from 'node:test';
import assert from 'node:assert/strict';
import { env } from '../src/config/env.js';
import { User } from '../src/modules/taxi/user/models/User.js';
import { authenticate } from '../src/modules/taxi/middlewares/authMiddleware.js';
import { issueSessionToken } from '../src/modules/taxi/services/sessionService.js';
import { signAccessToken } from '../src/modules/taxi/services/tokenService.js';
import { assignPushTokenToEntity } from '../src/modules/taxi/services/pushTokenService.js';

env.jwtSecret ||= 'test-secret';
env.jwtExpiresIn ||= '1h';

const account = { _id: '000000000000000000000001', active: true, isActive: true, authSessionId: '' };
User.updateOne = async (_filter, { $set }) => Object.assign(account, $set);
User.findById = () => ({ select: async () => account });

const request = (token) => new Promise((resolve) => {
  authenticate(['user'])({ headers: { authorization: `Bearer ${token}` } }, {}, (error) => resolve(error?.statusCode ?? error?.status ?? 'ok'));
});

test('a second login signs out the first device only', async () => {
  const beforeThisShipped = signAccessToken({ sub: account._id, role: 'user' });
  assert.equal(await request(beforeThisShipped), 'ok');

  const first = await issueSessionToken({ sub: account._id, role: 'user' });
  assert.equal(await request(first), 'ok');
  assert.equal(await request(beforeThisShipped), 401);

  const second = await issueSessionToken({ sub: account._id, role: 'user' });
  assert.equal(await request(second), 'ok');
  assert.equal(await request(first), 401);
});

test('the new device\'s first push registration removes the old device, once', () => {
  const entity = { fcmTokenMobile: 'old-phone-token-000000', fcmTokenWeb: '', pushSessionId: 'a' };
  assignPushTokenToEntity(entity, { token: 'new-browser-token-00000', platform: 'web' }, 'b');
  assert.deepEqual([entity.fcmTokenMobile, entity.fcmTokenWeb], ['', 'new-browser-token-00000']);
  assignPushTokenToEntity(entity, { token: 'new-phone-token-000000', platform: 'mobile' }, 'b');
  assert.equal(entity.fcmTokenWeb, 'new-browser-token-00000');
});
