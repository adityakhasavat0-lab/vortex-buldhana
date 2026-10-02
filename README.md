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
3. Open `http://127.0.0.1:8000` in Chrome. The microphone feature needs browser
   speech-recognition support; typed chat still works without it.

The app uses Python's standard library; no pip packages are required.

## Vinsta reel test video

The first demo Reel uses `static/media/vinsta-test-reel.mp4`. The local server
streams it from `/media/vinsta-test-reel.mp4` with byte-range support for browser
playback and seeking. This personal test video is served only when the server is
bound to localhost; public-interface deployments return 404 for that media route.
It is also excluded from Git and Docker builds. Replace the `data-video-src` on the
first `.reel-card` in `static/index.html` to use a different video source.
The Home feed's sample video slide uses the same local clip and native playback
controls; audio is enabled when the viewer starts playback.

## Vinsta live preview

The Live tab opens a full-screen interactive preview with chat, audience Q&A,
guest split-screen tiles, reactions, and demo gifts. It currently uses local
placeholder tiles and sample audience data; real camera capture, multi-user
streaming, chat delivery, and payment processing require a streaming/backend
service and are not enabled by this front-end demo.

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
