# Deploy Vela Link to Workers Free

The Worker and its SQLite Durable Object use an opt-in, per-device linking flow. It opens a Discord Gateway connection only during activity requests and closes it after idle; a saved link survives the Worker sleeping. No media history is stored. Start on the Free plan and check usage with a headset before broad distribution.

1. Sign in to the Cloudflare account that should own Vela Link. From this directory, run `npx wrangler deploy` with a Cloudflare account that has Workers Free enabled. The first deployment is deliberately unconfigured. `/health` can be used to verify the origin without any private data.
2. In the Worker’s **Settings → Variables and Secrets**, set `DISCORD_CLIENT_ID` (Vela Link's application ID), `DISCORD_GUILD_ID` (the chosen server), and `PUBLIC_ORIGIN` (the deployed HTTPS origin with no path). Enter `DISCORD_BOT_TOKEN` and `DISCORD_CLIENT_SECRET` as **Secrets** in that dashboard, not chat, command arguments, or source. Do not reuse personal login/session tokens.
3. In the Discord Developer Portal, add `PUBLIC_ORIGIN/discord/callback` as an OAuth2 redirect. The bot must be installed in the chosen server and have Presence Intent enabled. No admin access or message content intent is required.
4. Configure the apps with the public origin only. The private development workflow reads `VELA_DISCORD_RELAY_ORIGIN`; Android accepts `-PdiscordRelayOrigin`, desktop loads `discord-relay-config.json`, and iPhone reads the `VelaDiscordRelayOrigin` Info.plist entry.
5. Verify the user’s real OAuth approval, a start/stop Listening or Watching activity, games excluded, second-user isolation, revoke/unlink, and OSC on a physical Quest before releasing. iPhone media refresh pauses while locked/backgrounded.

Rollback: do not configure app builds to point at this Worker until the live test passes. The Beta 4 download and existing releases do not depend on it.
