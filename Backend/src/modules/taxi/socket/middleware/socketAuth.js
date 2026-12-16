import { ApiError } from '../../../../utils/ApiError.js';
import { User } from '../../user/models/User.js';
import { verifyAccessToken } from '../../services/tokenService.js';
import { isSessionReplaced, SESSION_REPLACED_MESSAGE } from '../../services/sessionService.js';
import { Driver } from '../../driver/models/Driver.js';

export const getIdentityFromSocket = (socket) => {
  const token = socket.handshake.auth?.token;

  if (!token) {
    throw new ApiError(401, 'Socket token is required');
  }

  return verifyAccessToken(token);
};

export const attachSocketAuth = (io) => {
  io.use(async (socket, next) => {
    try {
      socket.auth = getIdentityFromSocket(socket);

      if (socket.auth.role === 'user') {
        const user = await User.findById(socket.auth.sub).select('active isActive deletedAt +authSessionId').lean();

        if (!user || user.deletedAt || user.isActive === false || user.active === false) {
          throw new ApiError(401, 'User account is not active');
        }
        if (isSessionReplaced(user, socket.auth)) throw new ApiError(401, SESSION_REPLACED_MESSAGE);
      }

      if (socket.auth.role === 'driver') {
        const driver = await Driver.findById(socket.auth.sub).select('+authSessionId').lean();
        if (isSessionReplaced(driver, socket.auth)) throw new ApiError(401, SESSION_REPLACED_MESSAGE);
      }

      next();
    } catch (error) {
      next(error);
    }
  });
};
