# CineMates

Responsive title discovery website with movie, series, anime and animation categories, TMDB metadata, India provider availability, open Creative Commons movie playback, local watchlist and resume progress, PWA install support, and Watch Together rooms.

## Run locally
1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env` and set a **new** TMDB Read Access Token.
3. Install dependencies: `npm install`.
4. Start server with the environment loaded. On Windows PowerShell:
   `$env:TMDB_BEARER_TOKEN="YOUR_NEW_TOKEN"; npm start`
   On macOS/Linux:
   `TMDB_BEARER_TOKEN="YOUR_NEW_TOKEN" npm start`
5. Open `http://localhost:8787`.

## Android wrapper
After installing Android Studio and its SDK:
- `npm install`
- `npx cap add android`
- `npx cap sync android`
- `npx cap open android`
Then build a signed Android App Bundle in Android Studio. Play Store submission and review are separate.

## Important limitations before public launch
- TMDB provides metadata, posters, trailers and provider availability, not commercial movie streams. The provider panel links to official availability details.
- The Open Movies section uses Wikimedia Commons video file metadata and filters for recognized CC BY / CC BY-SA / CC0 licence labels. Always inspect the source file page and preserve attribution. The Archive section is discovery only; unverified files cannot be played inside CineMates.
- Watchlist and continue-watching progress are local to the browser. There are no registered accounts or cross-device sync in this version.
- TV season and episode metadata is available, but full season playback requires an authorized video source.
- Internet Archive search results are not automatically rights-cleared. Verify each item's licence and distribution rights before embedding or redistributing.
- Watch rooms currently use in-memory state and polling; they reset when the server restarts and need a persistent production backend, authentication, abuse controls and secure transport before public use.
- For friends on different networks, deploy the Node server on HTTPS hosting and configure a real domain. Localhost is not public.
- Privacy and terms prototype pages are included and require legal review before commercial launch.
- PWA install support is included. The Android wrapper is a source configuration; an APK/AAB has not been built or signed in this package.
- Rotate the previously exposed TMDB token. Keep the replacement only in server environment variables, never in browser JavaScript.

## Player and open-collection files
- `player.html` is a browser video player for direct HTTP(S) video URLs and local WebVTT subtitle files.
- The Free Films section can inspect Internet Archive items for MP4/WebM files and open a selected file in the player. Archive search results are **not** automatically public-domain or cleared for redistribution; verify the item's rights before use. Some files may not play due to format/host restrictions.
- `robots.txt` and `sitemap.xml` are included as launch templates. Replace `YOUR-DOMAIN.example` and the canonical URL in `index.html` with the real domain after deployment.

## Production checklist
This source package is more complete, but it is not a public deployment or signed Android release. Before a real launch, configure a domain/HTTPS host, a production database and room service, rate limits/moderation, privacy/terms pages, backups, and monitoring. Build and test the Android wrapper with Android Studio, then create a signed AAB. Never commit `.env` or expose the TMDB token in frontend code.

## Windows quick start
1. Extract the ZIP and open the `CineMates-Updated` folder in VS Code.
2. Install Node.js 20+ if it is not installed.
3. Copy `.env.example` to `.env`, then put the newly generated TMDB Read Access Token after `TMDB_BEARER_TOKEN=`.
4. Double-click `start-windows.bat` or run `npm start` in the VS Code terminal.
5. Open `http://localhost:8787`.
