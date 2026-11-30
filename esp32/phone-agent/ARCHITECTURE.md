# Phone call architecture

How a call to the phone reaches the AI agent and back. Setup and flashing are in [README.md](README.md).

## The pieces

```
 Caller's phone
      │  cellular call (the operator's network)
      ▼
 iPhone ══ USB-C ══ XIAO ESP32-S3  (the phone sees a USB headset: speaker + mic + play/pause key)
                      │  home Wi-Fi (2.4 GHz)
        ┌─────────────┴──────────────────────────────┐
        │ control: HTTPS, twice per call             │ audio: Agora RTC (UDP), whole call
        ▼                                            ▼
  Your server (../../server)                  Agora channel "phone-<time>-<random>"
   POST /api/device/start ── Agora REST ──►   AI agent, uid 123456
   POST /api/device/stop                       speech-to-text → LLM → text-to-speech
                                              XIAO joins as uid 1000
```

| Piece | What it does | Where |
|---|---|---|
| iPhone | Carries the call and sends the call audio to the "headset" over USB. **Auto-Answer Calls** answers it. | Phone settings |
| XIAO ESP32-S3 | USB headset to the phone, Agora client on Wi-Fi. Detects calls, starts/stops the agent, converts and paces audio both ways. | `src/` |
| Server | Checks the device secret, signs the Agora token, starts/stops the agent. **Never sees audio.** | [`server/src`](../../server/src) |
| Agora agent | Runs speech-to-text, the LLM and text-to-speech in the cloud and talks in the channel. | Started by the server |

The server is only used at the start and end of a call. If it is slow, the agent picks up later; the audio quality isn't affected.

## One call, step by step

```mermaid
sequenceDiagram
    participant C as Caller
    participant P as iPhone
    participant X as XIAO
    participant V as Server
    participant A as Agora agent
    C->>P: rings
    P->>X: Auto-Answer: opens the USB mic + speaker streams
    Note over X: mic open 1.5 s = a call (not a system sound)
    X->>V: POST /api/device/start (Bearer DEVICE_SECRET)
    V->>A: start agent in new channel (Agora REST)
    V-->>X: app_id, channel, token (uid 1000), agent_id
    X->>A: join channel (G.711 µ-law, 8 kHz)
    A-->>X: greeting audio
    X-->>P: agent audio as "headset mic"
    P-->>C: agent speaks on the call
    C->>P: caller speaks
    P->>X: caller audio as "headset speaker"
    X->>A: caller audio
    Note over C,A: ...conversation...
    C->>P: hangs up
    P->>X: closes the mic stream (> 1 s = hung up; > 5 s in the first 10 s)
    X->>A: leave channel
    X->>V: POST /api/device/stop (agent_id)
    V->>A: stop agent (stops billing)
```

Typical timings (from a real call log):

| Step | Time |
|---|---|
| Mic stream opens → XIAO decides it's a call | 1.5 s |
| `/api/device/start` (agent created) | ~2 s |
| Join the Agora channel | ~0.7 s |
| Agent joins and greets | ~1 s later |
| **Ring answered → caller hears the greeting** | **~4–5 s** |

Right after answering, the iPhone closes and reopens the call audio once while it re-routes (`call audio paused ... back after 1251 ms`). Drops under 5 s in the first 10 s after answering are not treated as a hang-up. Later in the call the mic closed for 1 s is a hang-up: a longer grace let a quick redial reopen the mic and continue the previous call's agent, already verified (another caller could skip the secret phrase).

## The two control requests (XIAO ↔ server)

Both send `Authorization: Bearer <DEVICE_SECRET>`; the server rejects anything else with 401.

**`POST /api/device/start`** (no body) → `{ transport: "agora", agent_id, app_id, channel, token, uid: 1000 }`
- New channel per call; token for uid 1000, valid 15 min.
- Agent: speech-to-text → LLM → voice, chosen in `server/.env` (default Agora-managed Deepgram nova-3 → gpt-4o-mini → MiniMax; see [swapping vendors](../../docs/swapping-vendors.md)); output codec PCMU (G.711 µ-law 8 kHz); no RTM.
- `transport` tells the firmware which transport must join; this firmware only has `agora` and refuses anything else.
- Turn-taking: the caller must speak for 400 ms to interrupt the agent (phone lines have noise and echo); 700 ms of silence ends the caller's turn.
- Safety nets: agent `idleTimeout` 30 s, session expires after 15 min.

**`POST /api/device/stop`** `{ agent_id }` → `{ success }`. Idempotent: an agent that is already gone or already stopping counts as stopped.

The App Certificate stays on the server; the device only stores the shared secret (in its git-ignored `.env`).

## Audio path

All agent-side audio is **8 kHz, 16-bit mono, 20 ms frames** (160 samples), sent as G.711 µ-law (phone-line quality). The phone picks the USB rate (8, 16, 32 or 48 kHz; the iPhone Air uses 48 kHz, the iPhone 15 Plus 32 kHz).

**Caller → agent** (`caller N/s` in the log, should be ~8000)
```
iPhone ─USB stereo @48k─► average L+R, average every 6 samples ─► 8 kHz 20 ms frames ─► Agora SDK ─► agent STT
```

**Agent → caller** (`agent N/s` in, `phone N/s` out)
```
agent TTS ─► Agora ─Wi-Fi bursts─► on_audio (8 kHz PCM) ─► 2 s ring buffer ─► jitter buffer
         ─► interpolate to 48 kHz ─► TinyUSB (≤ 20 ms queued) ─► iPhone "headset mic" ─► call
```

- **Pacing**: the phone must get exactly its chosen rate (48 000 samples/s) all the time, or it stutters. A 1 ms task counts wall-clock time (`esp_timer`) and sends exactly what's owed. It runs at a higher priority than Agora's threads.
- **Jitter buffer**: Agora's audio arrives in bursts. In call logs the queue swings between 0 and 240 ms every few seconds, while the average stays at 8000/s. The buffer:
  1. Waits for 240 ms of audio before playing, and again after it runs dry.
  2. Measures extra delay as the **lowest** queue level over each 2 s, minus 200 ms. A high level right after a burst is not extra delay: the gap after it uses it up. Trimming on the momentary level (the older firmware) threw away the cushion right before each gap, which caused the gaps and lost words.
  3. Removes extra delay by playing the agent's silence between phrases at double speed, which nobody hears. Only when it's over 400 ms is speech also sped up by about 3%. Past 1.5 s the backlog is dropped (`cut`).

## Call detection (XIAO state machine)

```
no phone ─USB mounted─► waiting ─mic open 1.5 s─► in call ─mic closed > 1 s─► waiting (4 s cool-down)
                           │                        │
                (Android) ring heard 1 s            ├─ 30 s nobody spoke ─┐
                           ▼                        ├─ 5 min total ───────┼─► press play/pause ─► hanging up
                        ringing ─1.5 s─► press key  └─ agent left ────────┘
```

- **iPhone**: iOS doesn't send the ringtone to USB headsets. Auto-Answer Calls in the phone's settings answers, and the XIAO notices the mic stream.
- **Android** (phones that send call audio to USB): the XIAO hears the ringtone on the speaker stream and presses the headset key.
- "Someone spoke" = the caller or agent audio peak above 1200 (out of 32767).

## Reading the call log

Every 2 s during a call:
```
stats 48000Hz: agent 8000/s buf 60-240ms full 0 | phone 48000/s dry 0 trim 12ms cut 0 | caller 8000/s | peak agent 9000 caller 1500
```

| Field | Healthy | If not |
|---|---|---|
| `agent N/s` | ~8000 | Low: the network or Agora is losing packets |
| `buf A-Bms` | lowest stays > ~50 ms | Lowest at 0: the network is burstier than the cushion |
| `full` | 0 | Agent audio arriving far faster than played |
| `phone N/s` | = the chosen rate | Lower: the audio task is being starved (stutter) |
| `dry` | 0 after the first seconds | Each one is a gap the caller hears |
| `trim` | small | Extra delay being removed during silence (normal) |
| `cut` | 0 | Over 1.5 s of backlog was dropped |
| `caller N/s` | ~8000 | 0: the phone stopped sending call audio |
| `peak agent` | thousands while it talks | Near 0 during a "blank-out" with `dry 0`: **the agent stopped talking** (interrupted, or slow LLM/TTS). That isn't the XIAO. |

Where to look when the caller hears silence:
1. `dry` > 0 → jitter buffer / Wi-Fi (move the XIAO closer to the router, or start the agent in a nearer region).
2. `dry` 0, `peak agent` ~0 → the agent went quiet. Check whether the caller side is noisy (`peak caller` high while nobody talks). Try iPhone **Mic Mode → Standard** during the call, or raise the interrupt time in `device/start`.
3. `phone N/s` below the rate → the device is overloaded.
4. `call audio paused` repeating → the iPhone is re-routing audio (another Bluetooth or audio device, or a notification).

## Billing and limits

The agent bills from start to stop. Caps, from tightest to loosest:
- 30 s with nobody speaking: the XIAO hangs up.
- 5 minutes per call: the XIAO hangs up.
- Agent idle timeout: 30 s.
- Agent session and token expiry: 15 min, even if the XIAO crashes and never calls stop.

## Not built yet

- **Caller ID.** The XIAO can't see the calling number over USB audio; identify callers in the conversation (for example a spoken passphrase).
- **Region.** The server uses `Area.US` for Agora's REST API. If `dry` stays high on good Wi-Fi, try pinning the agent nearer to your callers (Agora geofence), and keep TTS/STT on global endpoints.

## Files

| File | Role |
|---|---|
| `src/main.c` | Call state machine, timers, stats log |
| `src/usb_headset.c` | TinyUSB UAC2 headset + HID key, resampling, pacing, jitter buffer |
| `src/agent.h` | The voice transport interface (see [swapping vendors](../../docs/swapping-vendors.md)) |
| `src/transport_agora.c` | Agora transport: IoT SDK join/leave, audio callbacks, start/stop task; waits 15 s for a replacement agent |
| `src/device_api.c` | HTTPS calls to `/api/device/start` and `/stop`; parses `transport` and the join details |
| `src/web.c` | Wi-Fi (joins the strongest access point; home + fallback access point) and the status page with live RSSI |
| `src/tusb/` | USB descriptors and TinyUSB config |
| `../../server/src/index.ts` | Device auth, `/api/device/start` and `/stop` |
| `../../server/src/providers/agora.ts` | Agora provider: token, channel, agent settings |
| `../../server/src/providers/agora-pipeline.ts` | STT / LLM / TTS vendor selection |
