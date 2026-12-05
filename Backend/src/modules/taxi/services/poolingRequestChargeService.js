/**
 * Car pooling request charge.
 *
 * When an admin switches it on (Admin > Pooling > Bookings), a rider has to pay
 * a flat online charge before a seat request is created. The charge is the
 * admin's own money: it is stored on the booking and counted in the admin
 * panel, and it is not part of the fare shared with the host.
 */
import { getWalletSettings } from './appSettingsService.js';

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

export const getPoolingRequestCharge = async () => {
  const settings = await getWalletSettings();
  const on = ['1', 'true', 'yes', 'on'].includes(String(settings?.pooling_request_charge_enabled ?? '0').trim().toLowerCase());
  const amount = round2(Math.max(0, Number(settings?.pooling_request_charge_amount) || 0));
  // Switched on with an amount of 0 charges nothing, so the rider is not sent to a payment screen for ₹0.
  return { enabled: on && amount > 0, amount };
};

/** The key facts of a request, as stored on the Razorpay order and checked again when the rider returns. */
export const requestChargeNotes = ({ userId, routeId, vehicleId, scheduleId, travelDate, seats }) => ({
  purpose: 'pooling_request_charge',
  userId: String(userId),
  routeId: String(routeId),
  vehicleId: String(vehicleId),
  scheduleId: String(scheduleId),
  travelDate: String(travelDate),
  seats: [...seats].map(String).sort().join(','),
});

/** True when a Razorpay order is paid and is exactly this rider's charge for exactly this request. */
export const orderMatchesRequestCharge = (order, { amount, ...request }) => {
  const expected = requestChargeNotes(request);
  const notes = order?.notes || {};
  return String(order?.status) === 'paid'
    && Number(order?.amount) === Math.round(Number(amount) * 100)
    && Object.keys(expected).every((key) => String(notes[key]) === expected[key]);
};
