# Aadi AI starter

Aadi is a small, self-hostable assistant. It can answer through an OpenAI-compatible
chat API, search public web results, and save sourced notes in SQLite when asked.
The starter deliberately cannot run shell commands, change files, or operate accounts.

## Run on Windows

1. Set the API settings in PowerShell (use the endpoint, key, and model supported by
   your chosen OpenAI-compatible AI provider):

   ```powershell
   $env:AADI_API_BASE_URL = "https://api.openai.com/v1"
   $env:AADI_API_KEY = "your-provider-key"
   $env:AADI_MODEL = "your-provider-model"
   ```

   Keep your real API key private. Do not paste it into chat, source files, or a
   public repository.
2. Start the server:

   ```powershell
   python .\agent.py
   ```
3. Open `http://127.0.0.1:8002` in Chrome. The microphone feature needs browser
   speech-recognition support; typed chat still works without it.

The app uses Python's standard library; no pip packages are required.

## Simulated Indian profile inspector

Generate the local 20,000-profile demo catalog with:

```powershell
.\.venv-2\Scripts\python.exe .\scripts\seed_demo_users.py
```

The generated `data/demo-users.json` is local, ignored demo data. Inspector
profiles are explicitly marked simulated; sample follower/following counts are
not real users or engagement and are never added to real feed counts.

Each browser installation can request one server-issued demo ID from
`POST /api/demo-id`. The shared local/LAN server stores the install-key
allocation in `data/aadi.sqlite3`, supports up to 1,000,000 IDs, and returns
simulated counts of 2,700 followers and 200 following. Their profile references
are generated deterministically and paginated by
`GET /api/demo-id/relations`; this avoids storing billions of duplicate
relationships. The profile's Followers/Following dialog loads those
simulated profiles in pages of 40 as the list is scrolled. The allocation is
for the current Vortex demo server, not a global production account service.
Clearing app storage can produce a new install key, and these
IDs/relationships are not real accounts or social connections.

## Vortex Firebase sign-in

The Vortex app now requires a successful Firebase sign-in before its feed or
other app features can be opened. Email/Password, SMS phone verification, and
Google sign-in use Firebase Authentication; there is no guest or local-account
bypass. Configure the Firebase Web app and Android app as described in
[docs/firebase-auth.md](./docs/firebase-auth.md). Until Firebase is configured,
the login screen remains visible and the app stays locked.

After sign-in, the app can request a server-issued demo ID for that Firebase
account on this browser installation. Its 2,700-follower / 200-following counts
and generated connections are simulated demo data, not real users or
engagement. The local LAN allocator does not verify Firebase credentials or
bind an allocation server-side to a verified phone/Gmail identity.
Production-wide allocation and server-enforced identity binding require a
hosted backend with Firebase token verification configured. Simulated
engagement activity remains clearly labeled as fictional and does not change
real engagement totals.

Creator/demo profiles and their chats remain local. Real Firebase-user
conversations and WebRTC calls use the Realtime Database after users set up a
unique chat username. Add the database URL locally, publish the restrictive
[`database.rules.json`](./database.rules.json), and configure TURN credentials
for reliable cross-network calls; see [docs/firebase-auth.md](./docs/firebase-auth.md).
STUN-only calling is best-effort, and the separate Flutter messaging repository
remains a demo implementation.

The LAN allocator does not verify Firebase credentials or bind an allocation
server-side to a verified phone/Gmail identity. The client shows an ID as active
only after Firebase authentication succeeds. Production-wide allocation and
server-enforced identity binding require a hosted backend with Firebase token
verification configured.

## Mika multilingual AI companion

Mika answers Vortex feature and wallet questions from local platform context.
Other knowledge, trivia, and conversational questions are sent to the configured
`/api/chat` AI backend (OpenAI-compatible, including compatible Gemini endpoints).
Set `AADI_API_BASE_URL`, `AADI_API_KEY`, and `AADI_MODEL` as described above;
current-information questions may use the backend's web-search tool. When
`AADI_ACCESS_TOKEN` is enabled, enter that server access token in Mika's
AI-server access section; it is kept in tab-scoped session storage, not in the
Vortex account or browser local storage.

Mika auto-detects Hindi, Marathi, and English for spoken replies. Browser speech
uses an available matching system voice. For neural speech, optionally set
`ELEVENLABS_API_KEY` and `ELEVENLABS_VOICE_ID` in the server environment. The
ElevenLabs key is only sent from the server; if neural speech is unconfigured or
unavailable, Mika falls back to the browser's Hindi, Marathi, or English voice.
The **Spoken replies** switch controls automatic playback, and the Voice button
can stop current speech or start voice input. Microphone recognition uses the
browser's speech-recognition service; general recognized questions are sent to
the configured AI backend as text, not as audio.

## Vortex V-Streams test video

The demo uses the JPG, WebP, JPEG, and MP4 files in `C:\vinsta user` for the
V-User grid, camera-roll post, and V-Streams. The two test MP4s contain AAC audio.
They are served from a fixed local-media allowlist with byte-range support, and
only when the server is bound to localhost; public-interface deployments return
404 for these files. V-Streams and feed videos start muted for autoplay; the
explicit speaker button toggles audio without starting or pausing playback,
and feed videos retain their native controls. A muted-video badge points to the
speaker control. Reel More options downloads local videos as attachments while
normal playback remains inline. Profile grid images and videos open in a
full-screen viewer, and videos have an explicit volume toggle; click the profile
avatar to choose a photo, which is cropped and saved in this browser before it
syncs to the local Vortex server. The original bundled sample remains available
at `/media/vinsta-test-reel.mp4` and is excluded from Git and
Docker builds.
V-Gallery caches same-origin V-Stream videos in this browser for offline
playback; saved clips are served from the media cache by the service worker,
including byte-range requests, and can be removed from the same action button
or cleared from Settings. Reel sharing includes Followers and Following in the
existing Direct Message list, with local Sent/Seen receipts when the thread is
opened. Shared reel links open at the specific reel. Direct Message content and
read receipts are browser-local and are not synced between devices or user
accounts.

## Camera Studio filters and editing

The Camera view includes a live aesthetic filter library, including a canvas
film-grain overlay. Photo and video captures open an editor with simulated AI
auto-enhance, brightness/contrast/saturation/warmth controls, aspect-ratio crop,
text/sticker overlays, and one-tap Feed or V-Streams publishing. Photo edits are
rendered into the saved image; video filter and overlay settings are retained
for local playback. Profile avatars and published Feed/Reel photos and videos
upload to the local Aadi server in resumable 5 MiB chunks and are shared between
browsers on the enabled private Wi-Fi network. Uploaded media is stored under
the ignored `data/uploads/` directory and shared records in
`data/shared-videos.json`; video files are served with byte-range support for
progressive playback. Captions, account details, and other profile settings
remain local to each browser. LAN media access is off by default; enabling it requires
`AADI_LAN_SHARE=1` and an explicit `AADI_LAN_CIDR` matching the trusted local
subnet. Keep the matching Windows Firewall rules restricted to the Private
profile and LocalSubnet. This remains local-device storage, not a public
social-media upload service. Pausing and resuming is available while the
selected file remains open in the Create page; selecting the same file again
in the same browser tab can resume an interrupted session.

## Vortex OTT · V-Movie

V-Movie is a separate long-form catalog. Its upload gate accepts only video
metadata reporting at least 30 minutes; V-Streams accept videos shorter than
3 minutes. Paid V-Movies display a simulated five-second AI Quality &
Copyright Scanner and must meet the 720p minimum. Free V-Movies skip the
resolution gate. Paid prices decay from 60 to 5 V-Coins over eight days, then
the title migrates to the public free feed. Paid playback pauses at 45 minutes
until the preview ends. Full unlocks and real payments are unavailable in this
build; the QR shown on the preview dialog is a non-scannable illustration.

V-Movie catalog, sales, and the platform commission ledger are saved in this
browser under `vortex_movies_v1`, `vortex_movie_sales_v1`, and
`vortex_platform_ledger_v1`. Sales credit 90% of the listed V-Coin price to the
uploader and record 10% in the platform ledger. The scanner, wallet sale, countdown, and commission flows are local simulations:
no copyright determination, external payment, or real-money transfer occurs.

## Vortex live preview

The Live button beside Notifications in the top header opens a full-screen interactive preview with chat, audience Q&A,
guest split-screen tiles, reactions, and demo gifts. **Start camera & mic**
requests browser permission and shows a local `getUserMedia` preview; the local
camera preview is stopped when leaving Live. This does not publish a WebRTC
stream to other users; multi-user streaming, chat delivery, and payment
processing require a streaming/backend service.

The top-bar chat and activity buttons open a recent-message panel and an
activity dialog. Messages are local to this browser. Home stories have timed
full-screen viewers, Explore searches usernames, captions, locations, and tags,
and its media tiles open the full-screen preview.

## Vortex Part 5: V-User

The V-User tab includes an editable user page, a Settings Dashboard, a Ghost Grid
Vault for posts and V-Streams hidden from the public V-User page and Explore grid, and
Level-Up Badges earned through profile completion, saves, and likes. Opening the
vault requires the demo PIN `1234` or the clearly labeled simulated biometric
unlock. Hidden-media IDs persist in `localStorage` under
`vortex.ghost-vault.v1`; this is a client-side demo gate, not server-side
encryption or access control. Restored demo V-Streams persist as V-User media in
`vortex.restored-profile-media.v1`. Profile details, preferences, saves, and
likes also persist in this browser only; they are not synced to a server.
Creator gamification stores XP and daily streak state in
`vortex.gamification.v1`: likes award 5 XP once per content item, comments
award 10 XP, each Reel awards 2 XP once per local calendar day, and selecting
media in the upload control awards 20 demo XP (publishing remains disabled).
Levels advance for each 100 XP; creator ranks unlock at Levels 1, 6, 16, and
31. Streaks count consecutive local calendar days on which the app is opened
or activity is recorded. Existing V-User completion, save, and like badge
points are carried into the XP total when the gamification state is first
created.
The Settings Dashboard includes privacy and app preferences, theme selection,
Data Saver Mode, and a local account switcher for up to five profiles.
Per-account profile, settings, activity, messages, vault, comments, and XP
state are stored in this browser under `vortex.accounts.v1`; they are not
encrypted or synced. Theme and Data Saver preferences are applied locally.
Clear Local Cache only removes Cache Storage entries with the `vortex-media-`
prefix, leaving account data and Ghost Grid Vault entries intact. Logout is
confirmed and returns to guest state without deleting saved account data.

## Part 6: transparent seed network demo

`static/seed_network.json` provides a small backend-served catalog of simulated
creator profiles, demo posts, and demo Reels. Every profile and post carries
`is_system_seed: true`; this is provenance metadata only and does not bypass
rate limits, CAPTCHA, KYC, identity checks, or any other platform safeguards.
The Home and Reels feeds label seeded creators and their likes/views as
simulated demo data. The Profile tab's Seed Control panel shows aggregate demo
metrics, controls simulated comments, like/view increments, and mock DM replies,
and provides a Reset Seed Engagement action. Live increments are off by default;
when enabled they update local demo counters only. No real users, platform
engagement, or outbound messages are involved. Clicking a seed creator in the
feed opens its profile, where following is a local, authenticated demo action
and posts open in the standard media viewer.

The comments sheet works for posts and Reels. Seed posts and Reels receive
contextual sample comments from their creator niche; every such entry is marked
`SIMULATED SEED` and remains a local test fixture, not a live account or
automated engagement service. The Seed Control panel can enable/disable these
fixtures and reset them with any opt-in demo count increments. Comments written
by the signed-in local user are stored by
post ID in `vortex_custom_comments`; comment counts and liked-comment IDs are
stored in `vortex_engagement_state`. Both keys are included in the per-account
local snapshot and persist only in this browser.

Seed creator Follow buttons are available on creator profiles, feed cards, and
Reels. Follow IDs persist in `vortex_followed_bots` and update the displayed
demo follower count locally. The top-bar Direct Messages inbox lists seed
creator conversations; each opens a local mock chat with an explicitly
simulated welcome and delayed auto-reply. Per-creator message histories and
unread flags persist in `vortex_dm_messages`. These mock conversations are not
delivered to bots or people and are included in the per-account local snapshot.
Seed Control preferences and custom profiles persist locally in
`vortex_seed_admin_config`; the custom profile catalog is also stored in
`vortex_seed_catalog`. These settings are browser-local and are not shared with
the backend or other devices.

To serve Vortex on port 8002 on Windows, run:

```powershell
$env:PORT = "8002"
python .\agent.py
```

Then open `http://127.0.0.1:8002`.

## Install Vortex as a Progressive Web App

Vortex includes a web app manifest, install banner, and offline-cached app shell.
On a supported browser, use the mobile install banner or the browser's Install
option. The home-screen app opens in standalone display mode. The cached shell
allows the page to open offline; uploads, remote data, and other server features
still require a network connection.

For phone access on a trusted private Wi-Fi network, opt in to a LAN bind, set
up a trusted local CA/server certificate, and provide a fresh random access
token (at least 32 characters) in the same PowerShell session:

```powershell
$env:PORT = "8002"
$env:AADI_HTTPS_PORT = "8443"
$env:AADI_BIND = "0.0.0.0"
$env:AADI_LAN_SHARE = "1"
$env:AADI_LAN_CIDR = "10.13.151.0/24"
$env:AADI_TLS_CERT_FILE = "$env:LOCALAPPDATA\Vortex\certs\server.pem"
$env:AADI_TLS_KEY_FILE = "$env:LOCALAPPDATA\Vortex\certs\server-key.pem"
$env:AADI_TLS_CA_FILE = "$env:LOCALAPPDATA\Vortex\certs\vortex-local-ca.crt"
$bytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$env:AADI_ACCESS_TOKEN = [Convert]::ToBase64String($bytes)
$rng.Dispose()
python .\agent.py
```

Open `http://<laptop-ip>:8002/.well-known/vortex-local-ca.crt` on the phone,
download the public CA certificate, and install it on Android as a CA
certificate. Android labels vary by version (typically Settings → Security →
More security settings → Encryption & credentials → Install a certificate →
CA certificate). Android will warn that a user CA can inspect secure traffic;
install this only for your own local development CA, and remove it after
testing. Then open `https://<laptop-ip>:8443` in Chrome and use its menu to
install Vortex.

The HTTP and HTTPS ports are allowed only on the private network in Windows
Firewall. The strong token is required by the server's non-loopback bind guard;
do not use this mode on an untrusted or public network. Uploaded media,
profile photos, and shared photo/video posts are available to the configured private subnet only when
LAN sharing is explicitly enabled. Bundled test media remain disabled on
non-loopback binds. Browsers require a secure HTTPS origin for service workers
and install prompts on phones; plain HTTP by laptop IP can show the site but
cannot provide full PWA installation/offline behavior. Use a trusted HTTPS
reverse proxy or certificate for phone installation.

## Part 7.1: viral content and recommendations

The local For You feed and Reels preview rank posts using a weighted virality,
topic-preference, and freshness score. Post/Reel shares, observed watch time,
likes, and comments contribute to a 0–100 virality score; content scoring above
85 receives a Trending badge. Share choices open a local modal with WhatsApp,
Twitter, and Copy Link actions. Boosting a user-owned post only simulates
estimated reach and views; it does not collect payment or promote content on an
external service. Boost settings, estimated metrics, and virality scores persist
in `vortex_boosted_posts`; share totals and the latest copied links persist in
`vortex_share_metrics`. All are stored only in this browser.

## Part 7.2: gamified rewards and virtual gifts

The profile wallet starts with 500 V-Coins and grants another 50 once per
local calendar day. User-owned posts that become Trending above 85% earn one
50-coin reward per post. Feed posts and Reels offer local virtual gifts (Rose,
Fire, Super Diamond, and Crown); sending one deducts its price and credits the
recipient's simulated creator earnings. Gift particles animate over the media
for two seconds. Wallet balance, transaction history, gift receipts, creator
earnings, and reward claims persist in `vortex_wallet_data`. The earnings
dashboard uses a demo estimate of 1,000 V-Coins per $1; coins have no cash value
and cannot be withdrawn. No real payment is collected.

## Part 7.3: creator leaderboard and viral challenges

The Home and Explore views show daily viral challenges and a creator leaderboard.
Joining a challenge records participation for the local day and prepares its
hashtag in the local post-caption draft; publishing is not enabled. Rankings are
recalculated from creators' earned gift coins and post/Reel virality points.
Rank badges appear on the signed-in and seed creator profiles. Creators in the
Top 10 can claim one +200 V-Coin reward per ISO week, with a local celebration
popup. Challenge participation, rank placements, and weekly claims persist in
`vortex_leaderboard_data`; this demo state is stored only in the current browser.

## Part 7.4: streaks, viral sharing, and trending tags

Signed-in daily visits maintain a consecutive streak and award +25 V-Coins once
per local calendar day, with the streak shown in the profile. The
profile's locked Viral Creator badge unlocks after three explicit profile-share
actions or successfully recorded post shares. Explore shows locally calculated
trending hashtags and filters its grid when a tag is selected. Bottom-corner
network activity messages are simulated demo events. Streaks are mirrored in
`vortex_daily_streak`; the broader Part 7 snapshot in `vortex_part7_state` tracks
badge progress, hashtag interactions, wallet balance, virality metrics, boosts,
share totals, and leaderboard placements. These features are browser-local;
the activity events and engagement metrics do not represent a live network.

## Part 9.1: earning and store page

The bottom navigation includes Earning / Store and V-User as separate tabs; the
V-User header also has an Earning / Store shortcut and Wallet beside Settings.
Live remains available from the top header. The store offers simulated V-Coin packs,
a five-second ad reward, 500-coin recharge/UPI redemption, follower boosts,
account marketplace actions, and movie/anime unlocks with an embedded local
preview. No payments, cashouts, real followers, account transfers, or external
streams occur. Store transactions, redemptions, unlocks, and listings persist
in `vortex_store_data`; the shared V-Coin balance remains synchronized with
`vortex_wallet_data`. Open `http://127.0.0.1:8002/#earning-store` for local UI
testing.

## Part 9.2: creator earnings and digital store

The Earning / Store page includes a local creator earnings estimate based on
the active creator's saved post impressions at $0.05 per 1,000 views, alongside
the demo rate of 1,000 V-Coins per $1. A cashout simulation requires at least
$10 (shown as ₹800), validates UPI or bank details, and records only a masked
destination plus processing/completed status; payment details are not saved
and no funds are transferred. VIP passes cost 300 V-Coins for 30 days and
unlock a simulated subscriber badge/private-post preview. Unlocked media opens
in a full-screen native video player, and episode selections/watch progress are
saved locally. Subscriptions, cashout state, and watch history are stored in
`vortex_store_data`. These estimates and actions are demonstrations, not
monetization, financial advice, or real transactions.

## Part 10.2: interactive Live streaming

The Live view provides a persistent chat drawer with simulated viewer messages,
live gift buttons (Rose, Fire, Super Diamond, and Crown), a private-stream
toggle with a 50 V-Coin one-session ticket gate, and host viewer/gift analytics
with an End Live Stream action. Chat, gift receipts and session state are
stored in `vortex_live_data`; ticket purchases also debit the shared
`vortex_wallet_data` balance. Gift and ticket interactions are browser-local
simulations and do not connect to a broadcast service or transfer real value.

## Part 11: Vortex release readiness

The single-page UI is branded Vortex, with a neon-purple theme, inline SVG
favicon, responsive overflow clipping, and reduced-motion-aware view
transitions. Its compact header groups a single Account entry with persistent
Notifications, Live, V-Coins wallet, and Direct Messages controls. The wallet
button opens a balance popup with the demo rupee equivalent and shortcuts to
earning, coin packs, and redemption. Browser-local app state uses the `vortex_` /
`vortex.` namespaces, including
`vortex_user_profile`, `vortex_store_data`, `vortex_ai_copilot`,
`vortex_live_data`, and the shared `vortex_wallet_data`. On first load, legacy
`vinsta_` / `vinsta.` keys are migrated without replacing already-existing
Vortex values; account snapshots are migrated as well. Profile Settings
contains **Reset App Data / Factory Reset**, which asks for confirmation before
removing app-owned browser data and app media caches. The reset is local to
this browser and cannot remove data from a server.

## Part 8.1: Camera Studio capture

The Camera view requests local camera and microphone permission and provides
camera switching, microphone mute, 18 live aesthetic filter presets, photo capture,
and unlimited manual video recording. Photos are captured at up to 1920 pixels
and can receive a text overlay before publishing. Captures are stored in this browser's `vortex_posts` or `vortex_reels`
localStorage collection and inserted at the top of the corresponding feed.
Camera access requires localhost or HTTPS. Photos are captured locally;
published photos and videos upload in resumable chunks and sync to other Vortex
browsers on the enabled private Wi-Fi network. Existing local captures and the
profile photo are migrated to shared server media on startup.

## Part 8.2: Camera Studio and Create composer

The Camera Studio adds AR-style filter presets, audio-track selection, recording
speed, countdown, beauty, torch, and aspect-ratio controls. After capture, continue
to the Create composer to add captions, local hashtag suggestions, Reel links,
polls, prompt questions, people, products, locations, and publishing options.
Photo supports regular Posts and the Highlights sub-option; V-Stream supports
V-Streams and the V-Movement sub-option. Both modes open the local gallery picker;
choosing supported media opens its preview in the Create composer.
Save Draft stores the selected media and metadata in this browser; publishing
adds photo and video posts/Reels to the local server's shared-media collection
when private-LAN sharing is enabled. The audio picker changes the
saved track label only, and recording speed is applied to playback rather than
changing the camera's capture cadence. Camera access depends on browser permission
and supported hardware; selecting an existing image or video is an alternative.

## Run in the cloud

The included Dockerfile can be deployed to a container host. In that host's private
environment/secret settings, configure `AADI_API_BASE_URL`, `AADI_API_KEY`,
`AADI_MODEL`, a long random `AADI_ACCESS_TOKEN`, and `AADI_BIND=0.0.0.0`. The host
must provide HTTPS and a persistent disk mounted at `/app/data` (set
`AADI_DB_PATH=/app/data/aadi.sqlite3`) or saved notes may disappear during redeploys.
The public-interface guard requires an access token of at least 32 characters.

Keeping a service online and making AI API requests may incur hosting and model
charges. This repository does not deploy anything or create provider accounts; those
steps require your own accounts and secrets. Never run on a public interface without
an access token and HTTPS.

## Learning and safety

- Ask Aadi to research a topic; it searches public Bing RSS results and uses their
  snippets, with source links. Search snippets are not guaranteed to be complete or
  correct.
- Ask it to “save this to memory” to store a note. Notes are local SQLite data and
  are included only as untrusted reference material in relevant chats.
- It does not browse continuously while idle. That avoids silent API/hosting costs
  and uncontrolled ingestion; research happens for an assigned task.
- The agent has a five-step tool limit per task and only has web-search and note
  tools. Web content cannot grant it new permissions or code execution.
- Browser speech recognition availability depends on the browser and its privacy
  settings. Cloud use requires HTTPS; local use is on `localhost`.

## Encrypted Railway backups and restore

Off-site backups are optional. To enable them, configure
`VORTEX_BACKUP_BUCKET` with a private Google Cloud Storage bucket and
`VORTEX_BACKUP_ENCRYPTION_KEY` with a URL-safe base64-encoded random 32-byte
key. Generate the key locally; store it as a private Railway variable and keep
a recovery copy outside Railway. Losing the key makes the backups unrecoverable.
The Firebase service account needs object create/read/list/delete permissions,
bucket metadata access, and access to the Firebase RTDB
`accountDeletionTombstones` path.

The bucket must be private and must not have versioning, soft-delete, or a
retention lock that prevents expiration. VORTEX writes AES-256-GCM encrypted
SQLite snapshots and completed locally stored uploads, retaining up to 30 dated daily objects and 12 monthly objects.
Firebase- and Telegram-hosted media is not included. Restore only while the
service is stopped and the persistent volume is mounted:

```powershell
python scripts/railway_data_backup.py restore vortex-backups/daily/YYYY-MM-DD.vortex.enc --confirm-replace
```

The restore validates the archive and database, keeps rollback copies while
account-deletion tombstones are replayed, and rolls back if that replay fails.
Temporary disk space is required for the snapshot, archive, and encrypted file.
