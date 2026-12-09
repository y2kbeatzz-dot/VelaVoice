# VelaVoice Discord Connect

This service is for the opt-in Discord media line. VelaVoice does not need user passwords, personal Discord tokens or manually entered IDs. In setup, the developer configures the relay once, not each person who uses the app.

1. Register a VelaVoice application in the [Discord Developer Portal](https://discord.com/developers/applications). Add the exact HTTPS URL `PUBLIC_ORIGIN/discord/callback` as an OAuth redirect.
2. Install the application's bot in the single VelaVoice test server with no optional permission bits. Enable **Presence Intent**. The preview reads only currently requested media presence from this server. Do not enable Message Content. Link only accounts that belong to the server.
3. Deploy the Dockerfile from this directory with one instance and a private persistent volume writable by the non-root Node user. Use `DATA_PATH` pointing at a SQLite file on that volume. Set `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID` and `PUBLIC_ORIGIN` as service settings. Never put secrets in source, release files, chat or the app. Use the platform's secure secrets UI.
4. Build with `-PdiscordRelayOrigin=https://your-verified-origin`. This public origin is the only service configuration the clients need.

Test locally with `node --test server.test.cjs` on Node 24. Before a public preview, check a real OAuth link from Quest, authorization refusal, unlink, expiry, presence disconnect and reconnect, profile isolation, a music or video title, and the VRChat chatbox in standalone mode. A test server membership and a working Discord presence from the media app are required. Nothing is forwarded for desktop games, streaming games, or user-written Discord status text.

The relay exchanges an OAuth code for `identify` only, reads and verifies the account and server membership, then discards the access token and requests its revocation. The device-link token is random and its digest is stored with an account ID and expiry; no titles are stored on disk. Media is requested only while app sharing is on. Unlink revokes that device's access.
