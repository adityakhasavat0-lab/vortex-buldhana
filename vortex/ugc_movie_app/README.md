# Vortex

Vortex is a Flutter social-video prototype with a vertically paged V-Movie feed
and a lightweight local messaging experience.

## Features

- A `PageView.builder` feed with page snapping and one active video controller.
- Video playback pauses when the app leaves the foreground and when another
  reel becomes active.
- Movie and messaging repositories isolate local demo data from their UI.
- JSON-capable movie, conversation, and chat message models are ready to map to
  backend responses.

## Run

From this directory, run:

```sh
flutter pub get
flutter run
```

The demo reels use `assets/video.mp4`. Replace `DemoMovieRepository` and
`DemoMessageRepository` with backend-backed implementations when API endpoints
are available. Movie responses currently map to `id`, `title`, `videoUrl`,
`thumbnailUrl`, `creatorId`, `creatorName`, `creatorHandle`, `caption`,
`likeCount`, and `commentCount`. Conversation and message fields are defined in
`lib/features/messaging/domain/message_entity.dart`.

Followed creators are saved in this browser/device using local preferences and
restored when the app is reopened. Likes are held in feed state only. Message
sending is persisted only for the lifetime of the local demo repository.
Authentication, server-side follows, server pagination, durable like state,
comment threads, delivery/read receipts, and real-time message updates remain
backend integration work.
