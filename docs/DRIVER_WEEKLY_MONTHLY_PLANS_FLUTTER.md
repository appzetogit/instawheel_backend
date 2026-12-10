# Driver subscription: daily, weekly and monthly plans

Admin can now make plans of any length (Daily 1 day, Weekly 7, Monthly 30, or 1-365 days) in
Admin > Settings > Driver Subscription > Plans. The driver app needs no new endpoint; it must
stop assuming every plan is one day.

## What changed in the API

`GET /drivers/subscription` returns `plans[]` with three new fields per plan:

```json
{
  "id": "…", "name": "Weekly Subscription", "amount": 189,
  "durationDays": 7,
  "validUntil": "2026-12-17T00:30:00.000Z",
  "pricePerDay": 27,
  "vehicleClasses": ["car", "auto", "bike"], "description": "", "howItWorks": ""
}
```

- `amount` is the price of the **whole plan**, not per day.
- `validUntil` is when the pass would end if bought now (always the 6 AM cycle hour). Show "Valid until 17 Dec, 6:00 AM".
- Plans come sorted shortest first (daily, weekly, monthly). Several plans can now be on offer at once, so show a list to choose from, not a single "Buy today's pass" button.
- `name` can no longer be assumed to be "Daily ...". Do not hard-code "Daily Subscription" or "per day"; use `name`, `durationDays`, `amount`. Suggested: big price, "7 days", small "₹27 / day".

## Buying

Unchanged: `POST /drivers/subscription/purchase` with `{ "planId": "...", "paymentMethod": "wallet" | "razorpay" | "phonepe" }`
(use the same call and gateway flow you have now). The pass then runs for `durationDays` days.

- Wallet: the full plan price is debited.
- A driver who already has an active pass gets **409 "You already have an active subscription"**. They can buy again once it expires; hide or disable the buy buttons while `status == "active"` and show `subscription.expiresAt`.

## Status

`subscription` (the active pass) already has `startsAt` and `expiresAt`; for a weekly or monthly pass `expiresAt` is days away. Show "Active until {expiresAt}" and, if you like, "N days left".
`currentCycle` is still the current one-day window; do not use it as the end of a longer pass.

## Everything else is unchanged

Commission waiver, wallet-minimum waiver, ride matching and the "subscription ended" push all
look only at whether a pass is active and when it ends, so they work the same for a weekly or monthly pass.
The free trial and the joining-bonus pass are still counted in days.
