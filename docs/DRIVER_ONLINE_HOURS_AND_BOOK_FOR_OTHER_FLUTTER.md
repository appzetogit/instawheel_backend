# Driver daily online hours + Book for someone else

All paths are under `/api/v1`.

## 1. Driver app: daily online hours

Rules (enforced by the server; the app only shows them):

- A driver gets **12 hours online per day** (admin can change it; 0 = no limit). A "day" is the India date.
- Online starts the clock, offline pauses it. The rest can be used later the **same day**.
- Hours used up: the driver is put offline and cannot go online again that day.
- **12 AM IST**: the driver is put offline even with hours left. Unused hours are lost. They go online again for the new day with full hours.
- A driver on a trip at that moment finishes the trip and is put offline right after (checked every minute).

### The `onlineHours` object

Returned by `PATCH /drivers/online`, `PATCH /drivers/offline` and `GET /drivers/me` (inside `data`):

```json
{
  "limited": true,
  "date": "2026-12-08",
  "limitSeconds": 43200,
  "usedSeconds": 7200,
  "remainingSeconds": 36000,
  "canGoOnline": true,
  "autoOfflineAt": "2026-12-08T18:30:00.000Z",
  "resetsAt": "2026-12-08T18:30:00.000Z"
}
```

- `limited: false` (no other fields): admin switched the limit off. Hide the timer.
- `autoOfflineAt` is set only while online: the earlier of "hours run out" and midnight. Count down to it.
- Times are UTC; show them in local time.

### What to build

1. Home screen: "Online time left today: 10h 00m". Count down while online, freeze while offline.
2. `canGoOnline: false`: disable the online switch and show "Come back after 12 AM".
3. `PATCH /drivers/online` returns **403** when hours are used up. Show the response `message`; `details.onlineHours` is included.
4. Listen for the socket event **`driver:auto-offline`**:

```json
{ "reason": "hours_used", "message": "You have used your online hours for today. You can go online again after 12 AM.", "onlineHours": { } }
```

`reason` is `hours_used` or `day_ended`. Switch the UI to offline, stop location updates and show `message`. Do not call `/drivers/offline` or reconnect as online automatically.

5. The same also arrives as a push notification, `data.type = "driver_auto_offline"`. On app resume, call `GET /drivers/me` and take `isOnline` and `onlineHours` from it, in case the socket event was missed.

## 2. User app: book for someone else

The account holder books and pays; another person travels.

`POST /rides` (same body as today) with one extra optional field:

```json
"bookingFor": { "name": "Asha", "phone": "9876543210" }
```

- Omit it for a normal booking.
- Name required (max 60). Phone: 10 digit Indian mobile (`+91` / `0` prefix and spaces are accepted and removed).
- Invalid values return **400** with a message to show.

UI: a "Book for someone else" switch before confirming (ride and outstation), with name and phone fields (a contact picker helps).

Ride payloads (`GET /rides/:rideId`, `GET /rides/active/me`, ride history, socket ride state) contain:

```json
"bookingFor": { "name": "Asha", "phone": "9876543210", "bookedByName": "Rahul", "bookedByPhone": "9000000000" }
```

`null` for a normal booking.

**Important:** no SMS is sent to the traveller. The start PIN is visible only in the booker's app, so add a **Share** button (PIN + driver name, phone, vehicle number) so the booker can send it to the traveller.

Note: in socket ride state and `active/me`, `user.name` and `user.phone` hold the **traveller's** details when `bookingFor` is set. The user app should take the account holder's own name and phone from the profile, not from the ride.

## 3. Driver app: ride booked for someone else

In ride offers and ride state, `user.name` and `user.phone` are already the **traveller's**, so calling and greeting work without changes. Optionally, when `bookingFor` is not null, show "Booked by {bookedByName}".

The start PIN is still entered as today (see `RIDE_START_OTP_FLUTTER.md`); the traveller tells it to the driver.
