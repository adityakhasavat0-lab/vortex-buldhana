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

The build script updates `server.url` to the current private Wi-Fi address in
`capacitor.config.json`. Rebuild the APK after changing networks or if the
laptop's address changes. The generated QR image and APK remain in ignored
build/data directories.
