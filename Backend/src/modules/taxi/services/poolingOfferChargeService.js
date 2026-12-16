/**
 * Car pooling offer fee.
 *
 * When an admin switches it on (Admin > Pooling > Routes), a user has to pay a
 * flat online fee before their ride offer is published. Drivers and riders pay
 * nothing: drivers already pay a subscription. The fee is the admin's own money
 * and is stored on the offered route.
 */
import { getWalletSettings } from './appSettingsService.js';
import { normalizeTravelDate } from './poolingOfferService.js';

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
// Razorpay rejects a note value longer than 256 characters.
const clean = (value) => String(value || '').trim().slice(0, 250);

export const getUserOfferCharge = async () => {
  const settings = await getWalletSettings();
  const on = ['1', 'true', 'yes', 'on'].includes(String(settings?.pooling_user_offer_charge_enabled ?? '0').trim().toLowerCase());
  const amount = round2(Math.max(0, Number(settings?.pooling_user_offer_charge_amount) || 0));
  // Switched on with an amount of 0 charges nothing, so nobody is sent to a payment screen for ₹0.
  return { enabled: on && amount > 0, amount };
};

/** The offer's key facts, read from a request body the same way createPoolingOffer reads them. */
export const offerChargeFields = (body = {}) => ({
  originLabel: clean(body.originLabel || body.from || body.origin || body.pickupAddress),
  destinationLabel: clean(body.destinationLabel || body.to || body.destination || body.dropAddress),
  travelDate: normalizeTravelDate(body.travelDate || body.date || new Date().toISOString().slice(0, 10)),
  departureTime: clean(body.departureTime || body.time || '09:00'),
});

/** What is stored on the Razorpay order and checked again when the user returns. */
export const offerChargeNotes = ({ userId, originLabel, destinationLabel, travelDate, departureTime }) => ({
  purpose: 'pooling_user_offer_charge',
  userId: String(userId),
  originLabel,
  destinationLabel,
  travelDate,
  departureTime,
});

/** True only when the paid order is for this user, this ride and today's fee. */
export const orderMatchesOfferCharge = (order, { amount, ...offer }) => {
  const expected = offerChargeNotes(offer);
  return String(order?.status) === 'paid'
    && Number(order?.amount) === Math.round(amount * 100)
    && Object.entries(expected).every(([key, value]) => String(order?.notes?.[key]) === value);
};
