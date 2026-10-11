# Vortex Firebase Authentication

Vortex requires a successful Firebase sign-in before opening the app. The login screen accepts an email/password or an international phone number
that is verified by SMS; Google sign-in is also available. A Vortex username
is not a Firebase sign-in credential. Username/password sign-in requires a
trusted server-side username-to-account mapping, which this app does not have;
the screen directs username-only entries to use the account's email or phone
instead of silently creating a local login.
Guest mode and local-only account records do not grant access. Existing
browser-only account data can be reused only after Firebase verifies the
matching account.

## Firebase project setup

1. Create a Firebase project and add a Web app.
2. Enable **Email/Password**, **Phone**, and **Google** under
   **Authentication → Sign-in method**.
3. Add the Web app configuration to `static/firebase-config.json`, using
   `static/firebase-config.example.json` as the shape. This config contains
   Firebase's public client identifiers, not a service-account key.
4. Add the Android app with package name `com.vortex.app`, download its
   `google-services.json`, and put it at `android/app/google-services.json`.
5. For Google sign-in on Android, register the app signing certificate
   fingerprints in Firebase and download the updated Android config. Add the
   app's hosted domain to Firebase Authentication's authorized domains for
   browser sign-in.
6. Rebuild/sync the Android app after the Firebase files are in place:

   ```powershell
   npm.cmd run build
   npx.cmd cap sync android
   ```

   Then use `scripts/build-android.ps1` to produce the APK and refresh its QR.

Without the web configuration and enabled providers, the login screen shows
the setup error and the app remains locked. On Android, also install the
matching `google-services.json` before rebuilding. No fixed OTP, demo Google
identity, or local-only login fallback is accepted.

After a successful sign-in, Vortex may allocate a simulated V-User ID for that
account on this browser installation. The associated 2,700 follower and 200
following counts are explicitly simulated. The local demo-ID endpoint does
not validate Firebase ID tokens and is not a production identity-binding
service.

## Fingerprint unlock

Fingerprint unlock is available only in the native app after the user
reauthenticates their Email/Password account in Edit Profile. Android verifies
the biometric through its native prompt and stores only the enabled/disabled
preference against a hashed Firebase UID in app-private preferences. Firebase
keeps the authenticated session; Vortex does not store passwords or biometric
data. When an enabled native biometric lock is detected, the app remains
locked until the user unlocks with the device biometric. Firebase may require
a fresh sign-in before changing the account password.

## Chat and calls

The web app can use Firebase Realtime Database for a searchable public username
directory, two-user conversations, and voice/video call signaling. Only
Firebase-authenticated accounts in the directory are eligible; local demo
profiles remain separate and cannot receive messages or calls.

1. Add the Realtime Database URL as `databaseURL` in the ignored local
   `static/firebase-config.json`. Never put service-account credentials there.
2. Publish [`database.rules.json`](../database.rules.json) to the Firebase
   Realtime Database Rules tab. Do not enable public/test-mode access. These
   rules limit profiles to public display fields, conversations to their two
   members, and call signaling to the caller/recipient.
3. In Direct Messages, choose **Set up real chat username** and select a unique
   username. Search for another Firebase user by username to start a persistent
   chat. Search is username-prefix based; the directory exposes only username,
   display name, and avatar to signed-in users.
4. Calls require microphone permission; video also requires camera permission.
   They use WebRTC with Google STUN by default. For reliable calls across
   different networks, obtain a TURN service and add its `iceServers` array to
   the ignored local Firebase config, for example:

   ```json
   "iceServers": [
     { "urls": ["turn:turn.example.net:3478"], "username": "local-config-user", "credential": "local-config-secret" }
   ]
   ```

   Keep TURN credentials out of source control and rotate credentials that are
   shared publicly. Rebuild the web app after changing local configuration.

The web app exchanges Firebase ID tokens with the Realtime Database REST API,
including in the Capacitor app, so the Android Firebase Authentication plugin
must return the same project's ID token. Firebase configuration, rules,
authorized sign-in domains, and real account-to-account chat/calls still need
validation in this Firebase project. STUN-only calls may fail behind restrictive
NATs or firewalls; Firebase signaling is not a media relay. This does not wire
the separate Flutter demo-message repository.

The Firebase providers, OAuth domain, Android signing fingerprints, and
credentials still need validation on a configured Firebase project and a real
device. Do not commit either private configuration file.
