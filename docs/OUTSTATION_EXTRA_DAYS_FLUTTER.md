# InstaaWheels Outstation Extra Days — Flutter implementation guide

Base URL: `https://instaawheels.com/api/v1`
All requests: `Authorization: Bearer <token>`, `Content-Type: application/json`.
Every response is `{ "success": true|false, "data": ..., "message": "..." }`. On error `success=false` and `message` is safe to show to the user.

| App | Who | Token role |
|---|---|---|
| Rider app | books the outstation trip, keeps the vehicle for extra days | `user` |
| Driver app | drives it, sees the days and their share | `driver` |

---------------------------------------------------------------------

## 1. What this feature is

An outstation fare is distance based. Indore → Ujjain is only 57 km, so a rider who keeps the vehicle for **2–3 days** would pay for 57 km and nothing for the days. Now:

* The distance fare covers **day 1**.
* Every **extra day** the rider keeps the vehicle is a flat charge, set by admin per vehicle (e.g. ₹1,200 / day).
* The rider pays the extra days **in the same fare** (one total, no separate payment).
* Admin keeps a **cut** of the extra-day charge, the **driver gets the rest**. Admin can set the cut to 100 % (admin keeps all extra-day money) or 0 % (driver keeps all).
* It applies only to **outstation ROUND trips** (`tripType = round_trip`). One-way trips never have extra days.
* The server is the source of truth. The app may show an estimate, but the server recalculates at booking (same way as tolls).

---------------------------------------------------------------------

## 2. Rules and calculation

### 2.1 How many days

Days are **calendar days on the India calendar (IST)**, counting the travel day and the return day:

```
tripDays   = (returnDate − travelDate in calendar days) + 1
extraDays  = tripDays − 1                       (day 1 is in the distance fare)
```

| Travel date | Return date | tripDays | extraDays |
|---|---|---|---|
| 5 Dec | 5 Dec | 1 | 0 |
| 5 Dec | 6 Dec | 2 | 1 |
| 5 Dec | 7 Dec | 3 | 2 |
| 5 Dec | *(blank)* or before 5 Dec | 1 | 0 |

* `travelDate` / `returnDate` can be a date (`"2026-12-05"`) or an ISO instant (`"2026-12-07T10:00:00.000Z"`). An instant is converted to IST first (`20:00Z` on the 5th is already the 6th in India).
* Maximum **30 days** per trip.

### 2.2 How much

```
extraDayAmount = extraDays × chargePerDay
fare           = distanceFare + tolls + extraDayAmount (+ other fees as before)
```

### 2.3 Who gets what (settlement when the trip completes)

Admin sets `outstation_extra_day_commission_type` and `outstation_extra_day_commission`:

| Type | Value | Admin share of the extra days |
|---|---|---|
| `1` (percentage) | `20` | 20 % of `extraDayAmount` |
| `1` (percentage) | `100` | **all** of `extraDayAmount` |
| `2` (fixed) | `200` | ₹200 **per extra day** |

`adminShare` is never more than `extraDayAmount`. `driverShare = extraDayAmount − adminShare`.

The extra-day money is **kept out of the normal trip commission**. So the admin's total take from a trip is:

```
admin total = normal commission on (fare − tolls − extraDayAmount)  +  adminShare
```

(Tolls are the driver's, as before. The extra-day cut is not waived by a driver's daily subscription.)

### 2.4 Worked example — Indore → Ujjain, 5 Dec to 7 Dec

Distance fare for the round trip (computed by the app as today) = **₹1,500**. Extra-day charge = **₹1,200 / day**. Normal commission = **10 %**. No tolls.

| | Admin cut = 20 % | Admin cut = 100 % |
|---|---|---|
| tripDays / extraDays | 3 / 2 | 3 / 2 |
| extraDayAmount | ₹2,400 | ₹2,400 |
| **Rider pays (fare)** | **₹3,900** | **₹3,900** |
| Normal commission (10 % of ₹1,500) | ₹150 | ₹150 |
| Extra-day admin share | ₹480 | ₹2,400 |
| **Admin total** | **₹630** | **₹2,550** |
| **Driver gets** | **₹3,270** | **₹1,350** |

---------------------------------------------------------------------

## 3. Admin settings the apps can read

The vehicle catalog (the same payload that already carries `outstation_base_price` etc.) now also has, per vehicle:

| Field | Type | Meaning |
|---|---|---|
| `outstation_extra_day_charge` | number | ₹ per extra day. `0` = extra days are not charged |
| `outstation_extra_day_commission_type` | `1` \| `2` | `1` = percentage, `2` = fixed ₹ per extra day |
| `outstation_extra_day_commission` | number | admin's cut (see 2.3) |

The rider app should use these to show an estimate ("Extra day ₹1,200 / day"). **Do not apply the admin cut in the rider app** — riders never see the split.

---------------------------------------------------------------------

## 4. Rider app

### 4.1 Booking screen (round trip)

1. When the rider picks **Round trip**, show **Travel date** and **Return date** pickers (return date ≥ travel date).
2. Show the extra-day line live:
   ```
   Day 1 (distance fare)         ₹1,500
   Extra days: 2 × ₹1,200        ₹2,400
   Total                         ₹3,900   (+ tolls)
   ```
   Count days with the rule in 2.1 (use the IST date of the picked dates). Or ask the server — 4.2.
3. Send `intercity.tripType = "round_trip"`, `intercity.travelDate`, `intercity.returnDate` on `POST /rides` as today.

### 4.2 Optional: ask the server for the number (recommended)

`GET /rides/outstation-extra-day-quote`

| Query | Required | Example |
|---|---|---|
| `pickup` | yes | `22.7196,75.8577` (lat,lng) |
| `vehicle_type_id` | yes | vehicle `_id` |
| `trip_type` | yes | `round_trip` |
| `travel_date` | yes | `2026-12-05` |
| `return_date` | yes | `2026-12-07` |
| `transport_type` | no | `taxi` (default; the server also tries `intercity`) |

Response `data`:

```json
{
  "roundTrip": true,
  "tripDays": 3,
  "days": 2,
  "chargePerDay": 1200,
  "amount": 2400,
  "adminCommissionType": 1,
  "adminCommission": 20,
  "adminShare": 480,
  "driverShare": 1920
}
```

Use **`days`, `chargePerDay`, `amount`** for the UI. Ignore `adminShare` / `driverShare` / `adminCommission*` in the rider app. If `amount` is `0` (one-way, same-day, or no charge set) hide the extra-day line.

### 4.3 Creating the ride — `POST /rides`

Send what you send today, plus (optional):

| Field | Meaning |
|---|---|
| `extraDayAmount` | the extra-day amount **already included in the `fare` you send**. The server removes this and adds its own calculation, so an old app that sends 0 / nothing still gets charged correctly and a stale quote is corrected. |

```json
{
  "serviceType": "intercity",
  "fare": 3900,
  "extraDayAmount": 2400,
  "intercity": {
    "fromCity": "Indore", "toCity": "Ujjain",
    "tripType": "round_trip",
    "travelDate": "2026-12-05",
    "returnDate": "2026-12-07",
    "passengers": 3, "vehicleName": "Innova"
  }
}
```

The returned ride has the server's final `fare` (may differ from yours if tolls/dates were corrected) — **always show the returned `fare`**, and the new `extraDays` object:

```json
"extraDays": {
  "chargePerDay": 1200,
  "tripDays": 3,
  "includedDays": 1,
  "bookedExtraDays": 2,
  "extendedDays": 0,
  "days": 2,
  "amount": 2400,
  "adminShare": 480,
  "driverShare": 1920,
  "fareDueAtEnd": 3900,
  "extensions": []
}
```

`extraDays` is `null` for rides with no outstation terms. It is present on the realtime ride payload (`serializeRideRealtime`), `GET /rides/:rideId` and `GET /rides/active/me`.

### 4.4 Extending the stay during the trip ("Keep the vehicle for 1 more day")

Allowed only for an outstation **round trip**, after a driver has accepted and until the trip is completed (`liveStatus` = `accepted`, `arriving`, `arrived` or `started`).

`POST /rides/:rideId/extend-stay`

```json
{ "days": 1, "requestId": "3f2a…-uuid" }
```

* `days`: whole number ≥ 1.
* `requestId`: **send a fresh UUID per tap and reuse it on a retry.** The same `requestId` is applied once, so a double tap or a retry after a dropped response never charges twice.

Success `data`:

```json
{
  "rideId": "…",
  "fare": 5100,
  "returnDate": "2026-12-08T…Z",
  "extraDays": { "days": 3, "extendedDays": 1, "amount": 3600, "adminShare": 720, "driverShare": 2880, "fareDueAtEnd": 5100,
                 "extensions": [ { "days": 1, "amount": 1200, "returnDate": "2026-12-08T…Z", "at": "…" } ] }
}
```

What happens on the server: `fare` goes up by `days × chargePerDay`, the return date moves out by `days`, the split is recalculated, the **driver gets a socket event and a push notification**, and the invoice/settlement use the new fare.

Errors (`message` is user-safe):

| HTTP | When |
|---|---|
| 400 | `days` missing/invalid, not an outstation round trip, no extra-day charge set for this vehicle, would exceed 30 days |
| 404 | ride not found (or not this rider's) |
| 409 | no driver yet, or the trip is already completed/cancelled; or two requests raced — just retry |

Show a confirm sheet first: *"Add 1 day for ₹1,200? New total ₹5,100."* The charge is added to the **same fare**; there is no separate payment call.

### 4.5 Paying

* **Cash / pay the driver:** nothing changes. At the end the rider pays `fare` (which already includes the extra days).
* **Rider already paid the fare online in the app** (cash ride paid via Razorpay `fare-payment`) and then **extended**: only the **extension is still due**. `extraDays.fareDueAtEnd` = `fare − amount paid online`. Show *"Pay ₹X to the driver"* with that number (cash or the driver's UPI QR as usual).
* Settlement always treats such rides as cash-like, so the commission is taken from the driver's wallet and nothing else changes for you.

### 4.6 Realtime (rider app)

Socket event **`rideStayExtended`** (also sent to the rider's own room, so a second device updates):

```json
{ "rideId": "…", "fare": 5100, "returnDate": "…", "extraDays": { …same shape as above… } }
```

Update the fare and return date on the active-trip screen.

### 4.7 Screens checklist (rider)

- [ ] Booking: round trip shows return date, extra-day line, total.
- [ ] Booking confirmation: shows `days × chargePerDay = amount`, return date.
- [ ] Active trip: "Return on …", "Extra days: N", button **Extend stay** (only when allowed, 4.4).
- [ ] After extending: new fare + return date; handle `rideStayExtended`.
- [ ] Trip summary / invoice: line **Extra days (N x ₹1,200)**.

---------------------------------------------------------------------

## 5. Driver app

### 5.1 New ride request (offer)

The offer payload (`GET /drivers/ride-offers` and the `rideRequest` socket event) now has `extraDays` next to `intercity` (`null` when none). If `extraDays.days > 0` show a banner on the request card **before** the driver accepts — they are committing to a multi-day trip:

```
Multi-day trip: 3 days, return 2026-12-07
2 extra day(s) x ₹1,200 = ₹2,400 in the fare.
Your share of the extra days: ₹1,920
```

Use `extraDays.tripDays`, `days`, `chargePerDay`, `amount`, `driverShare`, and `intercity.returnDate`. The driver app **does** show `driverShare` (the rider app does not).

### 5.2 Active trip

* The active ride (`GET /rides/active/me`, `GET /rides/:id`) has `extraDays`. Show "incl. N extra day(s)" under the trip fare, and the return date.
* Listen for socket event **`rideStayExtended`** (payload in 4.6): update `fare`, `extraDays` and `intercity.returnDate`, and show a toast *"Rider extended the trip by N day(s). Extra ₹X added."* The same message arrives as a push notification (`data.type = "ride_stay_extended"`, `data.rideId`).
* "Admin cut / Driver gets" on the trip screen:
  ```
  extra          = extraDays.amount
  adminCut       = normalCommission(fare − extra) + extraDays.adminShare
  driverGets     = fare − adminCut
  ```
  After completion prefer the server's `commissionAmount` and `driverEarnings` from the ride, which are already exact.
* Collect `extraDays.fareDueAtEnd` from the rider at the end (4.5).

### 5.3 Earnings / wallet

Nothing to build. The wallet transaction metadata on completion now includes `extraDayAdminShare`. A cash trip deducts the whole admin total (normal commission + extra-day share) from the driver's wallet; an online trip credits `driverEarnings`.

---------------------------------------------------------------------

## 6. Admin panel (already built, for reference)

* **Price Management → Set Prices → outstation row:** *Extra Day ₹ (per day)* and *Admin cut of extra day* (`%` or `₹/day`; `100 %` = admin keeps all).
* **Trip details → Fare breakdown:** line *Extra days (N x ₹)* and *Extra-day split: admin ₹ / driver ₹*.
* Admin changes apply to **new bookings only**; a booked ride keeps the terms it was booked with (copied onto the ride).

---------------------------------------------------------------------

## 7. API summary

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/rides/outstation-extra-day-quote` | user | days + amount for given dates |
| POST | `/rides` | user | book; send `extraDayAmount` (optional) |
| POST | `/rides/:rideId/extend-stay` | user | add days during the trip |
| GET | `/rides/:rideId`, `/rides/active/me` | user, driver | ride incl. `extraDays` |
| socket | `rideStayExtended` | user, driver | fare/return date changed |

## 8. Edge cases

| Case | Behaviour |
|---|---|
| One-way trip with a return date | no extra days (round trip only) |
| Same-day return | 0 extra days, nothing added |
| Charge not set for the vehicle (`0`) | booking works, no extra-day amount; extend-stay is refused (400) |
| Return date before travel date / unreadable | counted as 1 day (no extra) |
| Rider extends twice quickly | same `requestId` → applied once; different `requestId` → both applied |
| Rider extends before a driver accepted | 409; ask them to change the return date by cancelling/rebooking |
| Admin changes the price after booking | no effect on that ride |
| Price-hike rules | do not change the extra-day charge (it is a flat fixed amount) |

## 9. Test checklist

1. Round trip 5 Dec → 7 Dec, charge ₹1,200: `days = 2`, `amount = 2400`, fare includes it.
2. Same trip as one-way: `amount = 0`.
3. Old app that sends no `extraDayAmount`: fare still includes the extra days (server adds them).
4. App that already added 2,400 and sends `extraDayAmount = 2400`: fare is **not** doubled.
5. Extend by 1 day after the driver accepted: fare +1,200, driver gets the event + push, return date +1 day.
6. Tap Extend twice with the same `requestId`: charged once.
7. Complete a cash trip with admin cut 20 %: driver wallet is debited `normal commission + 20 % of extra`.
8. Same with admin cut 100 %: driver wallet is debited `normal commission + all extra`; driver keeps only the distance part.
9. Invoice shows *Extra days (2 x ₹1,200)*.
