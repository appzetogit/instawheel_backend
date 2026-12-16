import { userService } from '../services/userService';
import { loadRazorpay } from '../pages/events/eventShared';

const unwrap = (response) => response?.data?.data || response?.data || response || {};

/** Takes the offer fee online. Resolves to the payment fields to send with the offer. */
export const payPoolingOfferFee = async (offer) => {
  const order = unwrap(await userService.createPoolingOfferChargeOrder(offer));
  if (!(await loadRazorpay())) throw new Error('Could not open the payment window. Check your connection.');

  return new Promise((resolve, reject) => {
    new window.Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: 'Car Pooling',
      description: 'Ride offer fee',
      handler: ({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) =>
        resolve({ razorpay_order_id, razorpay_payment_id, razorpay_signature }),
      modal: { ondismiss: () => reject(new Error('Payment cancelled. Your ride was not published.')) },
    }).open();
  });
};
