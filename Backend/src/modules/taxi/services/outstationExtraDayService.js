/**
 * Extra days on an outstation round trip.
 *
 * The distance fare covers the first day. A rider who keeps the vehicle for
 * more days (Indore -> Ujjain is 57 km, but they stay 2-3 days) pays a flat
 * charge per extra day, which the admin sets on the Set Price row. Admin's cut
 * of that charge is its own setting, separate from the normal trip commission:
 * 100 percent gives admin the whole extra-day charge, 0 gives it all to the
 * driver. Tolls and the normal commission are not touched by any of this.
 */
import mongoose from 'mongoose';
import { ApiError } from '../../../utils/ApiError.js';
import { Ride } from '../user/models/Ride.js';
import { isRoundTripValue } from './tollService.js';

// The first day is paid for by the distance fare.
export const INCLUDED_DAYS = 1;
// Guards a typo (year 2206) from billing a four-figure number of days.
export const MAX_TRIP_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
// shortcut: trip days are counted on the India calendar only, upgrade when the app runs outside IST.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const nonNegative = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
};

/// A date-only string ("2026-12-05") or an ISO instant, as a day number on the IST calendar.
const istDayNumber = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (dateOnly) return Math.floor(Date.UTC(+dateOnly[1], +dateOnly[2] - 1, +dateOnly[3]) / DAY_MS);
  const time = new Date(raw).getTime();
  return Number.isFinite(time) ? Math.floor((time + IST_OFFSET_MS) / DAY_MS) : null;
};

/**
 * Calendar days the vehicle is kept, counting the travel day and the return
 * day: leave on the 5th, return on the 7th = 3 days. Anything unreadable or
 * a return before the start counts as a single day.
 */
export const countTripDays = (travelDate, returnDate) => {
  const start = istDayNumber(travelDate);
  const end = istDayNumber(returnDate);
  if (start === null || end === null || end < start) return 1;
  return Math.min(end - start + 1, MAX_TRIP_DAYS);
};

/// Admin's cut of `amount` (the extra days' total) and what is left for the driver.
export const splitExtraDayAmount = ({ amount, days, type, value }) => {
  const total = round2(nonNegative(amount));
  const commission = nonNegative(value);
  const raw = Number(type) === 1 ? (total * commission) / 100 : commission * Math.max(0, Number(days) || 0);
  const adminShare = round2(Math.min(total, raw));
  return { adminShare, driverShare: round2(total - adminShare) };
};

/// The tariff terms on a Set Price row, in the shape stored on a ride.
export const extraDayTermsFromRule = (rule = {}) => ({
  chargePerDay: round2(nonNegative(rule?.outstation_extra_day_charge)),
  adminCommissionType: Number(rule?.outstation_extra_day_commission_type ?? 1) === 2 ? 2 : 1,
  adminCommission: round2(nonNegative(rule?.outstation_extra_day_commission)),
});

/**
 * What a booking owes for extra days.
 * Only a round trip has them: a one-way trip ends where it started paying.
 */
export const quoteExtraDays = ({ rule, tripType, travelDate, returnDate }) => {
  const terms = extraDayTermsFromRule(rule);
  const roundTrip = isRoundTripValue(tripType);
  const tripDays = roundTrip ? countTripDays(travelDate, returnDate) : 1;
  const days = Math.max(0, tripDays - INCLUDED_DAYS);
  const amount = round2(days * terms.chargePerDay);
  return {
    ...terms,
    roundTrip,
    tripDays,
    days,
    amount,
    ...splitExtraDayAmount({ amount, days, type: terms.adminCommissionType, value: terms.adminCommission }),
  };
};

/// The block stored on a ride at booking.
export const buildRideExtraDays = (quote) => ({
  chargePerDay: quote.chargePerDay,
  adminCommissionType: quote.adminCommissionType,
  adminCommission: quote.adminCommission,
  tripDays: quote.tripDays,
  bookedExtraDays: quote.days,
  extendedDays: 0,
  days: quote.days,
  amount: quote.amount,
  adminShare: quote.adminShare,
  driverShare: quote.driverShare,
  extensions: [],
});

/// The shape both apps and the admin panel read; null when the ride has no outstation terms.
export const serializeExtraDays = (ride) => {
  const block = ride?.extraDays;
  if (!block || (!Number(block.chargePerDay) && !Number(block.days))) return null;
  const paidOnline =
    ride.driverPaymentCollection?.source === 'rider_fare_online'
    && String(ride.driverPaymentCollection?.status || '').toLowerCase() === 'paid'
      ? Number(ride.driverPaymentCollection.amount || 0)
      : 0;
  return {
    chargePerDay: Number(block.chargePerDay || 0),
    tripDays: Number(block.tripDays || 1),
    includedDays: INCLUDED_DAYS,
    bookedExtraDays: Number(block.bookedExtraDays || 0),
    extendedDays: Number(block.extendedDays || 0),
    days: Number(block.days || 0),
    amount: Number(block.amount || 0),
    adminShare: Number(block.adminShare || 0),
    driverShare: Number(block.driverShare || 0),
    // What the rider still owes the driver at the end of the trip.
    fareDueAtEnd: round2(Math.max(0, Number(ride.fare || 0) - paidOnline)),
    extensions: (block.extensions || []).map((item) => ({
      days: Number(item.days || 0),
      amount: Number(item.amount || 0),
      returnDate: item.returnDate || '',
      at: item.at || null,
    })),
  };
};

const EXTENDABLE_LIVE_STATUSES = ['accepted', 'arriving', 'arrived', 'started'];

/**
 * The rider keeps the vehicle for `days` more days while the trip is on.
 * Adds the charge to the fare (so settlement, invoice and the driver's screen
 * all see it) and moves the return date out. `requestId` makes a double tap or
 * a retry after a dropped response add the days once.
 */
export const extendRideStay = async ({ rideId, userId, days, requestId = '' }) => {
  if (!mongoose.Types.ObjectId.isValid(String(rideId || ''))) throw new ApiError(400, 'rideId is invalid');
  const extra = Math.floor(Number(days));
  if (!Number.isFinite(extra) || extra < 1) throw new ApiError(400, 'days must be a whole number of at least 1');

  const ride = await Ride.findOne({ _id: rideId, userId });
  if (!ride) throw new ApiError(404, 'Ride not found');
  if (ride.serviceType !== 'intercity' || !isRoundTripValue(ride.intercity?.tripType)) {
    throw new ApiError(400, 'Extra days can only be added to an outstation round trip');
  }
  if (!ride.driverId || !EXTENDABLE_LIVE_STATUSES.includes(ride.liveStatus)) {
    throw new ApiError(409, 'Extra days can be added once a driver has accepted and until the trip ends');
  }

  const key = String(requestId || '').trim().slice(0, 64);
  if (key && (ride.extraDays?.extensions || []).some((item) => item.requestId === key)) return ride;

  const block = ride.extraDays || {};
  const chargePerDay = nonNegative(block.chargePerDay);
  if (chargePerDay <= 0) throw new ApiError(400, 'Extra days are not charged for this vehicle');

  const totalExtended = Number(block.extendedDays || 0) + extra;
  if (Number(block.tripDays || 1) + totalExtended > MAX_TRIP_DAYS) {
    throw new ApiError(400, `A trip can be at most ${MAX_TRIP_DAYS} days`);
  }

  const newDays = Number(block.days || 0) + extra;
  const newAmount = round2(newDays * chargePerDay);
  const split = splitExtraDayAmount({
    amount: newAmount,
    days: newDays,
    type: block.adminCommissionType,
    value: block.adminCommission,
  });
  const added = round2(newAmount - Number(block.amount || 0));

  // The return date moves by the days added; with none set it starts from the travel date.
  const from = new Date(ride.intercity?.returnDate || ride.intercity?.travelDate || Date.now());
  const returnDate = new Date((Number.isFinite(from.getTime()) ? from.getTime() : Date.now()) + extra * DAY_MS).toISOString();

  // Conditional on the amount we read, so two taps racing add the days once.
  const updated = await Ride.findOneAndUpdate(
    { _id: ride._id, 'extraDays.amount': Number(block.amount || 0), liveStatus: { $in: EXTENDABLE_LIVE_STATUSES } },
    {
      $set: {
        'extraDays.days': newDays,
        'extraDays.extendedDays': totalExtended,
        'extraDays.amount': newAmount,
        'extraDays.adminShare': split.adminShare,
        'extraDays.driverShare': split.driverShare,
        'intercity.returnDate': returnDate,
      },
      $inc: { fare: added },
      $push: { 'extraDays.extensions': { requestId: key, days: extra, amount: added, returnDate, at: new Date() } },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw new ApiError(409, 'The trip changed while adding days, please try again');
  return updated;
};
