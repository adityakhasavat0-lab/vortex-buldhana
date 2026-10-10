# Vortex Firebase Authentication

Vortex opens directly in guest mode. Firebase Authentication is available for
Email/Password, SMS phone verification, and Google sign-in, and is requested
only for account-only actions. Old browser-only account records do not grant
authenticated access; they can only be reused after Firebase verifies the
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

Without both app configurations and enabled providers, sign-in reports that
setup is required when opened from Account or an account-only action. The app
remains usable in guest mode. No fixed OTP, demo Google identity, or local-only
login fallback is accepted.

## Fingerprint unlock

Fingerprint unlock is available only in the native app after the user
reauthenticates their Email/Password account in Edit Profile. Android verifies
the biometric through its native prompt and stores only the enabled/disabled
preference against a hashed Firebase UID in app-private preferences. Firebase
keeps the authenticated session; Vortex does not store passwords or biometric
data. When an enabled native biometric lock is detected, the app stays in guest
mode until the user unlocks from the optional sign-in dialog. Firebase may
require a fresh sign-in before changing the account password.

The Firebase providers, OAuth domain, Android signing fingerprints, and
credentials still need validation on a configured Firebase project and a real
device. Do not commit either private configuration file.
