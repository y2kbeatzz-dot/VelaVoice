# VelaVoice

Your words. Your way.

Free accessible VRChat communication companion by **Ksyusha (Ксюша)**. Choose saved phrases, type messages, and send them to VRChat over OSC.

[Website and installation guides](https://y2kbeatzz-dot.github.io/VelaVoice/) · [Releases](https://github.com/y2kbeatzz-dot/VelaVoice/releases)

## Downloads — 2.0.0

The official stable release is available for all six editions. [Release notes](https://github.com/y2kbeatzz-dot/VelaVoice/releases/tag/v2.0.0).

- [macOS](https://github.com/y2kbeatzz-dot/VelaVoice/releases/download/v2.0.0/VelaVoice-2.0.0-arm64.dmg) — Apple Silicon · DMG
- [Windows](https://github.com/y2kbeatzz-dot/VelaVoice/releases/download/v2.0.0/VelaVoice.Setup.2.0.0.exe) — Desktop installer · EXE
- [Linux](https://github.com/y2kbeatzz-dot/VelaVoice/releases/download/v2.0.0/VelaVoice-2.0.0.AppImage) — Desktop · AppImage
- [iPhone & iPad](https://github.com/y2kbeatzz-dot/VelaVoice/releases/download/v2.0.0/VelaVoice-2.0.0.ipa) — iOS 17+ · IPA · sideload signing required
- [Android](https://github.com/y2kbeatzz-dot/VelaVoice/releases/download/v2.0.0/VelaVoice-Android-2.0.0.apk) — Android 8+ · APK · debug-signed
- [Meta Quest](https://github.com/y2kbeatzz-dot/VelaVoice/releases/download/v2.0.0/VelaVoice-Quest-2.0.0.apk) — Experimental 2D headset app · APK

## Features

- Custom phrase board and typed messages.
- Local Wi-Fi OSCQuery discovery and manual IP fallback.
- Dedicated PCVR and Meta Quest target modes on phones.
- System, light and dark appearance, emerald styling.
- Separate experimental Quest 2D companion (not a native VR overlay).

## Quick Board preview — 2.1.0 Beta 1

[Preview downloads in GitHub Releases](https://github.com/y2kbeatzz-dot/VelaVoice/releases/tag/v2.1.0-beta.1). Stable 2.0.0 downloads above are unchanged.

- Tap a quick reply (Yes, Maybe, No, Thank you, I don’t know, I’m sorry) to send it once. While a mood is active, the mood stays on line one and the reply appears on line two for about eight seconds.
- Tap a mood (Great day, Good day, Doing okay, Rough day, Need space) to refresh that message silently in the VRChat Chatbox. Other people can see it if they have Chatboxes enabled. This doesn’t change your profile status.
- **More statuses** includes Listening, Low energy, Overstimulated, Taking a break, Up for chatting, Quiet tonight, and Check in on me.
- Stop mood status ends the refresh; the last message expires on its own. On iPhone, iOS can suspend refresh while locked or in the background; it resumes when you reopen the app, if the app was not terminated and the destination did not change.
- **Experimental Quest background mode:** Open VelaVoice Quest on the headset, connect to Quest at `127.0.0.1:9000`, choose a mood, then switch to VRChat with OSC enabled. The optional **Show Quest time next to my mood** switch reads the headset’s own clock and displays it before the mood with a `|` separator. Do not swipe VelaVoice away. Horizon OS may still stop background work; this requires headset verification. Stop the status in VelaVoice or from its service notification where available.
- Edit tiles changes the label, emoji, or text without sending anything. The board remembers edits locally. A new launch never resumes a previously shared mood.

## Installation and connection

See the [website](https://y2kbeatzz-dot.github.io/VelaVoice/) for details. Enable OSC in VRChat, put devices on the same local network, choose discovery or enter the host IP and port 9000, and send a phrase to verify receipt.

macOS is ad-hoc signed and not notarized; Windows is unsigned; Android and Quest APKs are debug-signed; iOS IPA requires sideload signing. Phone-to-Quest and all-device installation have not been independently verified. No App Store or Google Play distribution is claimed.

## Creator

Ksyusha (Ксюша) · [GitHub](https://github.com/y2kbeatzz-dot) · [guns.lol](https://guns.lol/life999)

Independent project; not affiliated with or endorsed by VRChat.