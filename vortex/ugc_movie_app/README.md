# Vortex

Vortex is a Flutter social-video prototype with a vertically paged V-Movie feed
and a lightweight local messaging experience. The V-Movie feed can load uploaded
V-Movies from the Aadi private-LAN server; without a configured API URL it uses
the local demo repository.

## Features

- A `PageView.builder` feed with page snapping and one active video controller.
- Video playback pauses when the app leaves the foreground and when another
  reel becomes active.
- Movie and messaging repositories isolate local demo data from their UI.
- `HttpMovieRepository` loads the server's shared V-Movies and resolves
  server-relative uploaded video URLs against the configured API origin.
- JSON-capable movie, conversation, and chat message models are ready to map to
  backend responses.

## Run

From this directory, run:

```sh
flutter pub get
flutter run
```

To load V-Movies shared by the Aadi server, pass its origin:

```sh
flutter run --dart-define=VORTEX_API_BASE_URL=http://YOUR_LAPTOP_LAN_IP:8000
```

The server must be running with private-LAN uploads enabled (`scripts/start-lan.ps1`)
and the phone/emulator must be able to reach it. Android debug builds allow
cleartext HTTP for a trusted local network. Android release builds reject
cleartext HTTP; configure HTTPS for release use. The backend response maps
`id`, `title`, `src`, `uploader`, `likes`, and `comments` into the feed model.
The demo reels still use `assets/video.mp4` when the API URL is omitted.

Followed creators are currently saved on-device, while feed likes and the
messaging repository remain demo-only. User profiles are still local demo data.
Server-side follow state, paginated movie feeds, durable likes/comments,
authentication, message persistence, delivery/read receipts, and real-time
message updates remain future backend integration work.
