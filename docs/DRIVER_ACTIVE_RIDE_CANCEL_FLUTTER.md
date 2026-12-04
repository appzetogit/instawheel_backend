# InstaaWheels — Driver Active Ride Cancel & Start OTP (Flutter Guide)

**Base URL:** `https://instaawheels.com/api/v1`  
**Auth Header:** `Authorization: Bearer <driver_or_user_token>`  
**Content-Type:** `application/json`

---

## 1. Driver Cancels Active Ride (`POST /drivers/rides/:rideId/cancel`)

When a driver cancels an **accepted** or **arriving** ride (before entering the passenger's start OTP), the ride is **immediately cancelled** (`status: "cancelled"`, `liveStatus: "cancelled"`) and does **not** re-enter `SEARCHING` / finding another driver.

### Endpoint
- **Method & URL:** `POST /api/v1/drivers/rides/:rideId/cancel`
- **Role:** `driver`
- **Request Body:**
```json
{
  "reason": "Unable to reach pickup location"
}
```
*(Accepts `reason` or `cancelReason`; optional — defaults to `"Driver cancelled the ride"`.)*

- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Ride cancelled successfully",
  "data": {
    "rideId": "674f...",
    "status": "cancelled",
    "liveStatus": "cancelled",
    "cancelledBy": "driver",
    "cancelReason": "Unable to reach pickup location"
  }
}
```

- **Error Responses:**
  - `404`: Ride not found for this driver
  - `409`: Ride is already started (`ongoing`) or completed

---

## 2. Socket Events & Push Emitted by Backend

When `POST /drivers/rides/:rideId/cancel` succeeds:
1. **User Room (`user:<userId>`) & Ride Room (`ride:<rideId>`):**
   - Event: `rideCancelled`
   - Payload:
     ```json
     {
       "rideId": "674f...",
       "room": "ride:674f...",
       "reason": "Driver cancelled the ride",
       "cancelReason": "Unable to reach pickup location"
     }
     ```
2. **Ride Room (`ride:<rideId>`):**
   - Event: `ride:status:updated`
   - Payload:
     ```json
     {
       "rideId": "674f...",
       "status": "cancelled",
       "liveStatus": "cancelled",
       "cancelledBy": "driver",
       "cancelReason": "Unable to reach pickup location"
     }
     ```
3. **Driver Room (`driver:<driverId>`):**
   - Event: `rideRequestClosed` (`{ rideId, reason: "driver-cancelled", message: "Ride cancelled." }`)
4. **User FCM Push Notification:**
   - Title: `"Ride Cancelled"`, Body: `"Your driver cancelled the ride."`, `data: { type: "ride_cancelled", rideId, reason }`

---

## 3. Flutter Driver App Changes

1. **`api_constants.dart`:**
   ```dart
   static String cancelActiveRide(String rideId) => '/drivers/rides/$rideId/cancel';
   ```
2. **`ride_repository.dart`:**
   - Call `POST /drivers/rides/$rideId/cancel` with `{ "reason": reason }` (do **not** use `/drivers/scheduled-rides/$rideId/cancel` for normal active rides).
   - Return `true` only if HTTP status is 2xx and `response.data['success'] == true`; otherwise return `false`.
3. **`ride_providers.dart`:**
   - Remove `socketService.updateRideStatus(rideId, 'cancelled')` (socket `ride:status:update` only allows `accepted | arriving | arrived | started | completed` and throws `"Unsupported ride status transition"` for `cancelled`).
   - Check the boolean result of the HTTP cancel call: only set `clearActiveRide: true` and show `"Ride cancelled successfully"` when the API returns `true`.

---

## 4. Flutter User App Changes

1. **`ride_tracking_controller.dart`:**
   - In `_registerListeners()`, also listen to `SocketEvents.rideCancelled` (`'rideCancelled'`) so the tracking state immediately flips to `cancelled` and stores `cancelReason` / `reason` without waiting for the 3-second polling timer.
2. **`ride_tracking_screen.dart`:**
   - When `r.isCancelled` becomes true, show a clear snackbar or dialog (e.g. `"Driver cancelled the ride"`) before/when navigating to `/home`.

---

## 5. Ride Start OTP Fix (Already Live on Backend)

- Driver App emits `ride:status:update` with `{ rideId, status: "started", otp: "1234" }`.
- Backend (`rideSocketHandler.js`) now forwards `otp` (and `startOtp` fallback) directly to `updateRideLifecycle`, so entering the passenger's 4-digit start PIN starts the trip cleanly over socket as well as REST.
