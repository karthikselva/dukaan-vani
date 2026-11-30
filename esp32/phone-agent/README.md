# XIAO phone agent

A Seeed XIAO ESP32S3 plugged into a phone's USB-C port turns the phone's number into an AI phone line. The phone sees a USB headset (speaker + mic) with a play/pause button. When a call is answered, the XIAO starts an Agora conversational agent and bridges the call audio both ways, so the caller can interrupt the agent. It hangs up after 30 s of silence, after 5 minutes, or when the agent leaves. If the caller hangs up first, the agent session is stopped.

```
Caller ⇄ mobile network ⇄ phone ══USB-C══ XIAO ⇄ home Wi-Fi ⇄ Agora agent
                                (USB headset)       └─ /api/device/start|stop on your server
```

How the call, the app and Agora talk to each other, and how to read the call log: [ARCHITECTURE.md](ARCHITECTURE.md).

`../usb-headset-test` is the earlier test firmware (headset + button only, no Agora).

## Which phones work

The phone has to route **calls** (not just music) to a USB audio headset. Music working is not enough.

| Phone | Calls routed to the XIAO | How it answers |
|---|---|---|
| iPhone (USB-C): tested on iPhone Air (48 kHz, clean) and iPhone 15 Plus (32 kHz) | Yes | iPhone's own **Auto-Answer Calls** setting (see below). iOS does not send the ringtone to USB headsets, so the XIAO can't detect the ring itself. |
| Samsung Galaxy A14 | **No**: music plays through the XIAO, but calls stay on the phone's earpiece/speaker and the in-call audio menu shows only "Speaker" | — |
| Pixel, flagship Samsung | Likely (they route calls to USB-C earphones); not tested yet | XIAO detects the ringtone and presses the headset button after ~1.5 s |

To check a new phone: play music (it should come out of the XIAO), then make a call and look for `call mic stream OPEN` in the status log. If the call menu only offers the phone's own speaker/earpiece, that phone won't work over USB.

## Setup

1. **Server**: run [`../../server`](../../server) (see its `.env.example`). The XIAO calls `POST /api/device/start` and `/api/device/stop` with the device secret; the server signs the Agora token and starts the agent, so no Agora secrets live on the device.
2. **Device settings**: copy `.env.example` to `.env` here (git-ignored) and fill in:
   - `WIFI_SSID`, `WIFI_PASSWORD`: home 2.4 GHz Wi-Fi
   - `APP_BASE_URL`: where the server runs, e.g. `https://your-server.example.com` or `http://192.168.1.20:3000` on the same Wi-Fi
   - `DEVICE_SECRET`: same value as `DEVICE_SECRET` in `server/.env`

   `load_env.py` turns `.env` into `src/env_config.h` (also git-ignored) at build time.
3. **Agora SDK**: `./fetch-agora-sdk.sh` (Agora's prebuilt IoT SDK; not committed).
4. **Build and flash**: hold **B** while plugging the XIAO into the computer, then `pio run -t upload --upload-port COM7`. After flashing, unplug and replug (or reset it) once; the USB port then *is* the headset and no longer shows as a COM port.

On Windows with Smart App Control on, the ESP32 compiler is blocked. Either turn it off (one-way on Windows 11) or build in CI with `.github/workflows/firmware.yml` (it builds with placeholder settings; flash your own build with your `.env`).

## Phone setup

- **iPhone**: Settings → Accessibility → Touch → Call Audio Routing → **Auto-Answer Calls** → On (pick the delay). With the XIAO plugged in, answered calls go to it automatically.
- **Android that routes calls to USB**: nothing to set; the XIAO answers when it hears the ringtone. Turn auto-answer off on the status page if music or notification sounds trigger it.

## Use

1. Plug the XIAO into the phone. LED: slow blink = no phone, fast blink = ringing/answering, solid = in a call.
2. Call the phone. Once answered, the agent greets the caller ("Hello! You are talking to an AI assistant…") about 8 s later.
3. Status page: `http://xiao-phone.local` (or the IP in the log) on the same Wi-Fi, or join `xiao-phone-test` / `agora1234` and open `http://192.168.4.1`. It shows the live Wi-Fi signal (RSSI, with a reference table), call and agent state, caller/agent levels and the log, with buttons to press the headset button and toggle auto-answer.

A healthy call in the log:

```
call mic stream OPEN
call answered: connecting the agent
agent <id> on channel phone-...
joined channel in ... ms
agent joined the call
...
caller hung up after 42 s      (or: hanging up: 30 s of silence)
agent session closed
```

## How it decides

- **Call started**: the phone keeps the XIAO's mic stream open for 1.5 s. Shorter blips (phones reopen the streams for system sounds after a call) are ignored, and there's a 4 s cool-down after each call, so no stray agent sessions are started.
- **Brief drops**: if the phone closes the call audio for under 5 s (the iPhone does this right after answering while it re-routes), the call and the agent keep going.
- **Hang up**: 30 s with nobody speaking, 5 minutes total, or the agent leaving. The XIAO presses the headset button; if the call is still open 5 s later it presses once more, then asks you to end it on the phone.
- **Audio**: the phone picks 8, 16, 32 or 48 kHz; the XIAO converts to the agent's 8 kHz G.711 (PCMU) and back, paced by the clock so the phone always gets real-time audio.
- **Jitter buffer**: Agora delivers the agent's audio in bursts, so 240 ms is queued before playing (and again after running dry). Extra delay is measured as the *lowest* queue level over 2 s above 200 ms, never the momentary level after a burst (trimming that ran the buffer dry right before the next gap: lost words). It is removed by playing the agent's silence between phrases at double speed; only past 400 ms extra is speech also sped up ~3%. The backlog is dropped only past 1.5 s.
- **Stats**: every 2 s in a call the log shows `agent N/s` (should be ~8000), `buf A-Bms` (lowest-highest agent audio queued), `phone N/s` (should match the chosen rate), `dry` (buffer ran out: a gap the caller hears; should be 0), `trim` (delay removed from silence), `cut` (backlog dropped), and `peak agent/caller` (0 = silent; a low agent peak mid-sentence means the agent itself stopped talking, e.g. it was interrupted).

## Limits

- The phone can't charge while the XIAO is in its only USB-C port, unless you use a charge-through adapter that the phone supports.
- On iPhone, hanging up from the headset button doesn't always work on the first press; ending the call on either phone always works.
- Agent minutes are billed from answer to hang-up; the 30 s silence and 5 minute limits are there to cap that.
- The agent introduces itself as an AI assistant; keep that in `AGENT_GREETING` if you change it.
