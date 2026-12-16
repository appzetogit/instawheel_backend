/**
 * One signed-in device per rider and per driver.
 *
 * Every login stores a new session id on the account and puts it in the token.
 * A token carrying an older id is refused, and that device's sockets are closed.
 * Accounts that have not logged in since this shipped have no id and are left alone.
 */
import crypto from 'node:crypto';
import { User } from '../user/models/User.js';
import { Driver } from '../driver/models/Driver.js';
import { getSupportChatServer, getSupportParticipantRoom } from '../chat/services/supportChatService.js';
import { signAccessToken } from './tokenService.js';

export const SESSION_REPLACED_MESSAGE = 'You were logged out because this account was used to log in on another device';

const SINGLE_SESSION_MODELS = { user: User, driver: Driver };

export const isSessionReplaced = (account, payload) =>
  Boolean(account?.authSessionId) && account.authSessionId !== payload?.sid;

export const issueSessionToken = async ({ sub, role }) => {
  const Model = SINGLE_SESSION_MODELS[role];
  if (!Model) return signAccessToken({ sub, role });

  const sid = crypto.randomUUID();
  await Model.updateOne({ _id: sub }, { $set: { authSessionId: sid } });

  const room = getSupportChatServer()?.in(getSupportParticipantRoom(role, sub));
  room?.emit('auth:session-replaced', { message: SESSION_REPLACED_MESSAGE });
  room?.disconnectSockets(true);

  return signAccessToken({ sub, role, sid });
};
