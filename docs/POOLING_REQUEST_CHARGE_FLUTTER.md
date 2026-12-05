# Car pooling: request charge (user app)

Admin can switch on a flat **request charge** (Admin > Pooling > Bookings > "Request charge").
While it is on, a rider must **pay it online first**; only then is the seat request created.
It is admin's own money, separate from the fare, and is not shared with the host.
With the switch off nothing changes: the request is created directly, as before.

The charge is **not refunded** when the host rejects or the rider cancels. It is refunded
automatically only when the request could not be created after paying (seat taken meanwhile,
or the admin changed the amount while the rider was paying).

## 1. Know the charge before the rider taps "Request"

`POST /users/pooling/quote` (same body as today) now also returns:

```json
"requestCharge": { "enabled": true, "amount": 50 }
```

If `enabled` is `false`, skip steps 2-3 and call step 4 without payment fields.
Show the amount on the confirm screen ("Request charge ₹50, paid online").

## 2. Create the payment order (only when enabled)

`POST /users/pooling/bookings/request-charge/order`

Body: the same fields as the booking request: `routeId, vehicleId, scheduleId, travelDate,
selectedSeats, pickupStopId, dropStopId`.

Response `data`:

```json
{ "keyId": "rzp_...", "orderId": "order_...", "amount": 5000, "currency": "INR",
  "requestCharge": { "enabled": true, "amount": 50 }, "travelDate": "2026-12-10" }
```

`amount` is in paise. Open Razorpay Checkout with `keyId`, `orderId`, `amount`.
Errors: `400` seat/route problem, `409` seat already booked, `400 "No request charge applies right now"` if the admin switched it off meanwhile (then just do step 4 without payment).

## 3. Razorpay success

Razorpay gives `razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`.

## 4. Create the request

`POST /users/pooling/bookings` with the **same body as step 2 plus**:

```json
{ "razorpay_order_id": "...", "razorpay_payment_id": "...", "razorpay_signature": "..." }
```

- Success `201`: the booking, with `requestCharge: { amount, status: "paid", paymentId, paidAt }`.
  `bookingStatus` is `pending` (host approval) or `confirmed`, exactly as today.
- Repeat of the same call (dropped response, double tap): `200` with the same booking, never a second one or a second charge.
- `402`: charge is on and no payment fields were sent. `error.details.requestCharge` has the amount; go to step 2.
- `409`: seat just taken. If the rider had paid, the message ends with "Your payment is being refunded."
- `400 "The request charge changed..."`: admin changed the amount during payment. The payment is refunded; restart from step 1.

Always send the three payment fields whenever you started a payment, even if the call is a retry.
Do not create the request from the app alone after Razorpay success: the server checks the
signature and the paid order itself, so a payment for another seat or another rider is rejected.

## 5. Showing it later

`GET /users/pooling/bookings` and `/bookings/:id` include `requestCharge` (`amount` is 0 and
`status` empty when nothing was charged).
