# Single device login: changes for the User and Driver apps

One account (rider or driver) can now be signed in on one device at a time. When the same number logs in on a second device, the first device is signed out. No login request or response changed.

## 1. Handle 401 on every API call

The old device gets `401` with this message:

```json
{ "success": false, "message": "You were logged out because this account was used to log in on another device" }
```

On any `401`: delete the stored token, stop the location service and the socket, clear local ride state, open the login screen and show `message`.

## 2. Listen on the socket

```dart
socket.on('auth:session-replaced', (data) => logout(data['message']));
```

The server closes the socket right after this event and refuses reconnects with the old token.

## 3. Save the FCM token after every login

Call `POST /api/v1/users/fcm-token` (rider) or `POST /api/v1/drivers/fcm-token` (driver) after each successful login, even if the FCM token has not changed. The first call after a new login removes the old device's push tokens. If the app skips it, ride notifications keep going to the old device.

## Test

1. Log in on phone A, then log in with the same number on phone B.
2. Phone A goes to the login screen.
3. A new ride request or ride update notifies phone B only.
