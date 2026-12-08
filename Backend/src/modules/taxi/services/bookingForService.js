/** "Book for someone else": the rider books and pays, another person travels. */
import { ApiError } from '../../../utils/ApiError.js';

/** The request's `bookingFor`, validated; undefined when the rider books for themself. */
export const parseBookingFor = (input) => {
  if (!input) return undefined;
  const name = String(input.name || '').trim().slice(0, 60);
  const phone = String(input.phone || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  if (!name && !phone) return undefined;
  if (!name) throw new ApiError(400, 'Enter the name of the person travelling');
  if (!/^[6-9]\d{9}$/.test(phone)) throw new ApiError(400, 'Enter a valid 10 digit mobile number for the person travelling');
  return { name, phone };
};

export const serializeBookingFor = (ride) =>
  ride?.bookingFor?.phone
    ? {
        name: ride.bookingFor.name,
        phone: ride.bookingFor.phone,
        bookedByName: ride.userId?.name || '',
        bookedByPhone: ride.userId?.phone || '',
      }
    : null;

/** Who the driver should greet and call: the traveller, falling back to the account holder. */
export const withTraveller = (ride, user) =>
  user && ride?.bookingFor?.phone
    ? { ...(typeof user.toObject === 'function' ? user.toObject() : user), name: ride.bookingFor.name, phone: ride.bookingFor.phone, countryCode: '+91' }
    : user;
