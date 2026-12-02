# Ride start OTP — Flutter driver app change

Base URL: `https://instaawheels.com/api/v1`, `Authorization: Bearer <driver token>`.

## What changed

Starting a trip needs the passenger's 4-digit PIN. Until now only the driver app compared the PIN, so the server started the trip whatever was typed. **The server now checks it.** This applies to every ride type that uses the PIN (city, outstation, parcel).

`PATCH /rides/:rideId/status`

```json
{ "status": "started", "otp": "4821" }
```

| Result | HTTP | `message` (safe to show) |
|---|---|---|
| Correct PIN | 200 | trip moves to `started` |
| Wrong / empty / not 4 digits | 400 | `Wrong OTP. Ask the passenger for their 4 digit PIN.` |
| 5 wrong tries | 429 | `Too many wrong OTP attempts. Try again in a few minutes.` (10 minutes) |

* Send `otp` **only** when `status = "started"`. Other statuses (`arriving`, `arrived`, `completed`) are unchanged.
* Repeating `started` on a trip that has already started (a retry) is accepted without the PIN.
* A ride that has no PIN stored (booked before PINs existed) starts without one.

## What the Flutter driver app must do

1. Show the 4-digit PIN input. When 4 digits are entered, call the endpoint above **with `otp`**.
2. Move to the "on trip" screen **only after a 200**. On 400/429 show `message` and stay on the PIN screen.
3. **Remove the local comparison** with the OTP from the ride payload. Do not skip the call because a local check passed.
4. Block double taps while the request is in flight.

An app build that still sends `{ "status": "started" }` without `otp` is refused with 400, so this must ship together with the server change.

## Known remaining gap

The ride payload sent to the driver (`otp` in `ride:state`, `rideAccepted`, `GET /rides/active/me`) still contains the PIN, because the rider app reads the same payloads. A driver who reads the network traffic can therefore still see it. Hiding it from drivers needs separate rider/driver payloads and is not done yet.
