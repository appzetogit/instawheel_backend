# Car pooling offer fee: changes for the User and Driver apps

The admin's online charge moved. **Riders no longer pay it. A user pays it when publishing a ride offer.** This replaces the old "pooling request charge" document.

| Action | Payment |
|---|---|
| User publishes a ride (`POST /api/v1/users/pooling/offers`) | Admin's offer fee, if switched on |
| Driver publishes a ride (`POST /api/v1/drivers/pooling/offers`) | Free |
| Rider books a seat (`POST /api/v1/users/pooling/bookings`) | Free |

## Rider app

- Remove the request charge payment step before booking. Send the booking directly.
- `POST /users/pooling/bookings/request-charge/order` now returns `410`.
- `requestCharge` in the quote response is always `{ "enabled": false, "amount": 0 }`.

## User host: publishing a ride

**1.** Call `POST /users/pooling/offers` as before. If no fee applies you get `201` and you are done.

**2.** If a fee applies you get `402`:

```json
{ "success": false, "message": "Pay the offer fee of Rs 20 to publish this ride",
  "details": { "offerCharge": { "enabled": true, "amount": 20 } } }
```

**3.** Create the payment order with the same ride fields:

`POST /api/v1/users/pooling/offers/charge/order`

```json
{ "from": "Indore", "to": "Bhopal", "travelDate": "2026-12-20", "departureTime": "10:00" }
```

Response `201`: `data.keyId`, `data.orderId`, `data.amount` (paise), `data.currency`.

Errors: `403` vehicle not registered or not approved, `400` missing places, past departure or no fee. Nothing is charged on an error.

**4.** Open Razorpay checkout with `orderId`.

**5.** Call `POST /users/pooling/offers` again with the **same** ride fields plus:

```json
{ "razorpay_order_id": "...", "razorpay_payment_id": "...", "razorpay_signature": "..." }
```

`201` returns the ride with `offerCharge.status = "paid"`.

## Rules

- `from`, `to`, `travelDate` and `departureTime` must be identical in steps 3 and 5, or the payment is refunded.
- If the network drops after payment, send step 5 again. The same ride comes back with `200`; nothing is charged twice.
- If publishing fails after payment, the server refunds it and says so in `message`. Show that message.
- The fee is not refunded when the host cancels the ride or it expires.
