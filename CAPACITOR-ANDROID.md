# Vortex Android APK with Capacitor

The Android app uses the root Vortex server for uploads and shared media. Start
the server on the laptop while both devices are on the same trusted Wi-Fi:

```powershell
.\scripts\start-lan.ps1
```

The launcher detects the active private IPv4 subnet and enables upload access
only for that subnet. Keep Windows Firewall access restricted to the Private
network profile; do not expose this HTTP server to the public Internet.

Build a debug APK for the current Wi-Fi address and generate its QR code:

```powershell
.\scripts\build-android.ps1
```

With the server running, open `http://127.0.0.1:8000/app-update.html` on the
laptop. Scan the QR from the phone on the same Wi-Fi to download and install the
updated APK. Android may ask to allow installs from the browser. The package ID
stays `com.vortex.app`; version code increases for updates.

The debug build temporarily points Capacitor at the current private Wi-Fi
address, then restores the source configuration. Never use that LAN debug APK
as a Play Store release.

## Google Play release bundle

The Play build packages the web assets and uses the public HTTPS API URL in
`static/vortex-config.json`; the committed Capacitor config has no remote or
cleartext server override. Set the private signing values in the current
PowerShell process, and keep the upload keystore and passwords outside the
repository:

```powershell
$env:VORTEX_PLAY_UPLOAD_KEYSTORE = "C:\secure\path\vortex-upload.jks"
$env:VORTEX_PLAY_UPLOAD_STORE_PASSWORD = "<store password>"
$env:VORTEX_PLAY_UPLOAD_KEY_ALIAS = "<key alias>"
$env:VORTEX_PLAY_UPLOAD_KEY_PASSWORD = "<key password>"
.\scripts\build-android-play.ps1
```

Before building, provide the ignored Firebase Web config at
`static/firebase-config.json` and the matching Android
`android/app/google-services.json`. The script verifies their Firebase project
and package IDs, requires a valid signing setup, checks the packaged HTTPS API
URL, and verifies the signed AAB. It increments the Android version code only
after a successful build. It does not upload or publish to Play Console; register
the Play App Signing certificate with Firebase before Google sign-in release
testing.
