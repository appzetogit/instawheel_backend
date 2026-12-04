# InstaaWheels Car Pooling — Unified Driver & User Offer Ride (Flutter Guide)

**Base URL:** `https://instaawheels.com/api/v1`  
**Auth Header:** `Authorization: Bearer <token>`  
**Content-Type:** `application/json`  
**Standard Response Envelope:** `{ "success": true | false, "data": ..., "message": "..." }`

---

## What Changed (Important Summary for Flutter Team)

1. **No Separate Registration for Pooling Drivers (Unified Driver + Pooling):**
   - Regular drivers (`role: "driver"`) can now access **all `/drivers/pooling/*` APIs** directly using their normal Driver JWT token — **no separate `pooling_driver` onboarding or login is required**.
   - Regular drivers can also **offer/publish pooling rides** directly from the Driver App (`POST /drivers/pooling/offers`).
   - Legacy `pooling_driver` tokens continue to work for backward compatibility.
2. **User Can Offer Car Pooling Rides (BlaBlaCar-style):**
   - Users (`role: "user"`) can now publish their own pooling rides, view bookings on their offered rides, cancel offered rides, and manage the trip lifecycle (Start → Verify Passenger OTP & Board → Complete).
3. **Zero-Fare / Free Car Pooling (No Payment / No Charges / No Commission):**
   - All payment gateway calls (Razorpay/COD/Wallet), fares, taxes, and commissions are **hidden/disabled** for Car Pooling.
   - Booking confirmation uses `POST /users/pooling/bookings` directly (no order/verify step needed). It sets `fare: 0`, `paymentStatus: "paid"`, `payment.provider: "none"`, `payment.status: "free"`, and generates a 4-digit `boardingOtp`.
   - Do **not** show fare/price/earnings/payment UI screens or inputs anywhere in the Car Pooling flow (User or Driver).

---

## 1. Rider / User App — Search & Book (Free Flow)

### 1.1 Search Pooling Rides
`GET /users/pooling/search?from=Indore&to=Bhopal&travelDate=2026-12-05`
- Query params (all optional):
  - `from` (string) — matches `originLabel`
  - `to` (string) — matches `destinationLabel`
  - `travelDate` or `date` (`YYYY-MM-DD`) — returns recurring admin routes + one-time user/driver offered rides matching that date (if omitted, returns active recurring routes + upcoming offered rides).
- Each route in `data[]` includes:
  - `_id`, `routeName`, `routeCode`, `originLabel`, `destinationLabel`, `description`
  - `offeredByRole`: `"admin" | "user" | "driver"`
  - `offeredByUserId`, `offeredByDriverId`, `travelDate` (`"YYYY-MM-DD"` or `""`)
  - `driverName`, `driverPhone`
  - `assignedVehicleTypeIds[]` (populated vehicle with `capacity`, `vehicleModel`, `vehicleNumber`, `vehicleType`, `blueprint`)
  - `pickupPoints[]`, `dropPoints[]`, `stops[]`, `schedules[]`
  - `maxSeatsPerBooking`

### 1.2 Get Route Details & Seat Availability
`GET /users/pooling/routes/:routeId?travelDate=2026-12-05`
- Returns the route plus:
  - `seatAvailability`: `{ "<vehicleId>:<scheduleId>": ["0-1", "1-0"] }` (already booked seat IDs)
  - `tripStatus`: `{ "<vehicleId>:<scheduleId>": "scheduled" | "started" | "completed" }`
- Seat layout comes from `vehicle.blueprint = { rows, cols, layout: [{ r, c, type: "seat" | "driver" | "empty" }] }`. Seat ID format is `"{r}-{c}"`.

### 1.3 Confirm Pooling Booking (Direct — No Payment Gateway)
`POST /users/pooling/bookings`
- **Role:** `user`
- **Request Body:**
```json
{
  "routeId": "<route._id>",
  "vehicleId": "<vehicle._id>",
  "scheduleId": "sched_1",
  "travelDate": "2026-12-05",
  "selectedSeats": ["0-1", "1-0"],
  "pickupStopId": "pick_1",
  "dropStopId": "drop_1"
}
```
- **Notes:**
  - Users **cannot** book their own offered ride (returns `400`).
  - For User/Driver offered rides (or when `allowInstantBooking === false`), booking starts in **`bookingStatus: "pending"`** ("Pending Host Approval"). `boardingOtp` is **hidden (`""`)** until the host accepts!
  - Host receives a push notification (`type: "pooling_booking_request"`).
  - Once accepted by host: `bookingStatus` becomes **`"confirmed"`** and `boardingOtp` is visible to the rider.
  - If declined by host: `bookingStatus` becomes **`"rejected"`**, held seats are freed, and rider receives push notification (`type: "pooling_booking_rejected"`).
  - `fare` is `0`, `paymentStatus` is `"paid"`, `payment.provider` is `"none"`.
- **Other Booking Endpoints:**
  - `GET /users/pooling/bookings` — list my bookings (`pending`, `confirmed`, `boarded`, `completed`, `rejected`, `cancelled`)
  - `GET /users/pooling/bookings/:id` — booking details + `boardingOtp` (only when `confirmed` / `boarded`) + `rejectionReason`
  - `PATCH /users/pooling/bookings/:id/cancel` — cancel `pending` or `confirmed` booking and free seats

---

## 2. User App — Offer a Car Pooling Ride (Host Flow)

### 2.0 Register Vehicle First (One-Time + Admin Approval Required)
A regular user **cannot** publish an offer until they register a vehicle once and Admin approves it.

1. **Check My Registered Vehicle:** `GET /users/pooling/vehicle`
   - Returns `data: null` (HTTP `200`) if not registered yet, or `{ _id, name, vehicleModel, vehicleNumber, vehicleType, color, capacity, approve, status, blueprint }`.
2. **Submit Vehicle for Approval:** `POST /users/pooling/vehicle`
   - **Body:** `{ "vehicleType": "sedan", "vehicleModel": "Swift Dzire", "vehicleNumber": "MP09AB1234", "color": "White" }`
   - `vehicleType`: `"bike"` (`1` seat), `"hatchback"`/`"sedan"`/`"luxury"` (`4` seats), `"suv"` (`6` seats), `"van"` (`7` seats).
   - **Capacity is computed strictly server-side** and starts with `approve: false, status: "pending"`.
   - Admin approves via `PATCH /admin/pooling-vehicles/:id/approve` (sets `approve: true, status: "active", poolingEnabled: true`).

### 2.1 Offer / Publish a Pooling Ride
`POST /users/pooling/offers`
- **Role:** `user`
- **Locked Vehicle & Capacity:** Backend reads the user's approved `PoolingVehicle` and **locks `vehicleId`, `capacity`, and `blueprint`**. Any `seats`, `capacity`, or vehicle fields in the request body are ignored. Returns `403` if no vehicle is registered or approval is pending.
- **Request Body:**
```json
{
  "from": "Indore",
  "to": "Bhopal",
  "travelDate": "2026-12-05",
  "departureTime": "09:00",
  "arrivalTime": "12:30",
  "description": "Morning highway ride, AC car",
  "allowLuggage": true,
  "womenOnly": false
}
```
- **Field details:**
  - `from` (or `originLabel` / `origin` / `pickupAddress`) — **required**
  - `to` (or `destinationLabel` / `destination` / `dropAddress`) — **required**
  - `travelDate` (or `date`, `YYYY-MM-DD`) — defaults to today if omitted
  - `departureTime` (`HH:mm`, default `"09:00"`), `arrivalTime` (optional)
  - Optional `originLat`, `originLng`, `destinationLat`, `destinationLng`, `pickupPoints[]`, `dropPoints[]`
- **Response (`201`):** Created `PoolingRoute` object with `assignedVehicleTypeIds` populated.

### 2.2 List My Offered Rides & Passengers
`GET /users/pooling/offers`
- **Role:** `user`
- **Response (`200`):** Array of offered routes, each containing:
  - Route fields (`_id`, `originLabel`, `destinationLabel`, `travelDate`, `schedules`, `status`, `active`, `assignedVehicleTypeIds`)
  - `tripStatus`: `"scheduled" | "started" | "completed"`
  - `bookings[]`: list of passenger bookings on this ride:
    ```json
    {
      "_id": "<bookingMongoId>",
      "bookingId": "POOL...",
      "passengerName": "Rahul",
      "passengerPhone": "9876543210",
      "seatsBooked": 1,
      "selectedSeats": ["0-1"],
      "pickupLabel": "Indore",
      "dropLabel": "Bhopal",
      "bookingStatus": "confirmed | boarded | completed | cancelled | no_show",
      "travelDate": "2026-12-05T00:00:00.000Z"
    }
    ```

### 2.3 Cancel My Offered Ride
`PATCH /users/pooling/offers/:routeId/cancel`
- **Role:** `user`
- Marks the offered ride `paused` / `active: false`, cancels all `confirmed` bookings on it, and frees all seat reservations.

### 2.4 Host Trip Lifecycle (Accept/Reject → Start → Board via OTP → Complete)
When a User offers a ride, they act as the host for that ride:

1. **Accept / Reject Pending Seat Request:**
   - **Accept:** `POST /users/pooling/offers/:routeId/bookings/:bookingId/accept` → sets `bookingStatus: "confirmed"`, enables `boardingOtp` for the rider, sends push notification.
   - **Reject:** `POST /users/pooling/offers/:routeId/bookings/:bookingId/reject` (optional body `{ "reason": "..." }`) → sets `bookingStatus: "rejected"`, frees held seats, sends push notification.
2. **Start Trip:**
   - `POST /users/pooling/offers/:routeId/start`
   - Body (optional): `{ "scheduleId": "sched_1", "travelDate": "2026-12-05" }`
   - Note: Trip can only be started on or after `travelDate` and requires at least 1 confirmed booking.
2. **Board Passenger (Verify 4-Digit OTP):**
   - `POST /users/pooling/offers/:routeId/bookings/:bookingId/board`
   - Body: `{ "otp": "4821" }` (`bookingId` is the Mongo `_id` from `bookings[]._id`)
3. **Complete Trip:**
   - `POST /users/pooling/offers/:routeId/complete`
   - Body (optional): `{ "scheduleId": "sched_1", "travelDate": "2026-12-05" }`
   - Marks boarded bookings `"completed"` and unboarded confirmed bookings `"no_show"` (with zero financial settlement).

---

## 3. Driver App — Unified Driver + Car Pooling

### 3.1 No Separate Login or Registration Needed
- Use the **regular Driver JWT token** (`role: "driver"`).
- Do **not** force drivers through `/drivers/pooling/onboarding/*` if they are already logged in as a regular Driver.
- Backend automatically links the Driver (`Driver._id`, `Driver.phone`, or `Driver.vehicleNumber`) to any matching `PoolingVehicle` (or creates one automatically when they offer a pooling ride).
- If a regular driver has no pooling trips yet, `/drivers/pooling/trips` and `/drivers/pooling/bookings` return `[]` (`200 OK`) instead of `403`/`404`.

### 3.2 Existing Pooling Driver Endpoints (Now Accept Both `driver` and `pooling_driver`)
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/drivers/pooling/trips` | List grouped pooling trips & passengers |
| `GET` | `/drivers/pooling/bookings` | List individual pooling bookings |
| `POST` | `/drivers/pooling/trips/start` | Start trip (`{ routeId, scheduleId, travelDate, vehicleId? }`) |
| `POST` | `/drivers/pooling/bookings/:id/accept` | Accept pending passenger seat request |
| `POST` | `/drivers/pooling/bookings/:id/reject` | Decline pending request & free seats (`{ reason? }`) |
| `POST` | `/drivers/pooling/bookings/:id/board` | Verify rider OTP (`{ otp }`) |
| `POST` | `/drivers/pooling/trips/complete` | Complete trip (`{ routeId, scheduleId, travelDate, vehicleId? }`) |
| `GET` | `/drivers/pooling/earnings` | Returns `{ walletBalance: 0, totalEarnings: 0, trips: [] }` (hidden/disabled) |

> **Tip for `start` / `complete`:** `listDriverTrips` now includes `vehicleId` on each trip item. Pass `vehicleId` in the body if the driver has multiple pooling vehicles (optional if they have one).

### 3.3 Driver Offer Pooling Ride Endpoints (New)
Regular drivers (`role: "driver"`) can publish pooling rides from their normal Driver Home:

1. **Offer a Pooling Ride:**
   - `POST /drivers/pooling/offers`
   - Same request payload as `POST /users/pooling/offers`. If `vehicleModel` / `vehicleNumber` / `vehicleType` are omitted, backend falls back to the driver's existing `Driver` profile vehicle details.
2. **List My Offered Pooling Rides:**
   - `GET /drivers/pooling/offers`
   - Returns the driver's offered pooling routes along with `bookings[]` and `tripStatus`.
3. **Cancel My Offered Pooling Ride:**
   - `PATCH /drivers/pooling/offers/:routeId/cancel`
   - Cancels the offered route and releases any confirmed bookings/seats.

---

## 4. Recommended Flutter UI Checklist
- **User App:**
  - Keep Car Pooling home with **Search Rides** + **Offer a Ride** button.
  - Add **"My Offered Rides"** tab/section showing passenger list, **"Start Trip"**, **"Enter Rider OTP to Board"**, **"Complete Trip"**, and **"Cancel Ride"**.
  - Hide all price (`₹`), fare breakdown, quote cards, and Razorpay/COD payment options in Car Pooling.
- **Driver App:**
  - Show a **"Car Pooling"** section/tab directly inside the **regular Driver Home** (no separate registration screen or separate pooling login).
  - Allow the driver to both **view assigned/offered pooling trips** (`/drivers/pooling/trips`) and **Offer a Pooling Ride** (`/drivers/pooling/offers`).
  - Hide all pooling earnings/commission/fare displays.
