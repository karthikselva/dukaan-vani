# Phone line tuning notes

Findings from live calls through the XIAO ESP32-S3 on 2026-11-30, and what each setting on
`/admin/phone` controls. To revisit; **nothing here has been changed yet** (settings are still the
defaults, version 0).

## What the calls showed (2026-11-30, ~15:50–15:57 UTC, Ravi General Stores, English)

| Call | Length | Agent audio at the chip | Wi-Fi | Notes |
| --- | --- | --- | --- | --- |
| `6b0d9b44…` | 181 s | 7,375 /s | −59 dBm | 3 gaps (buffer ran dry); caller peak 30,284 (near clipping at 32,000) |
| `6b0d9bfa…` | 7 s | **0 /s** | −56 dBm | Agent greeting cut off ("Please "); chip hung up |
| `6b0d9c0c…` | 187 s | **2,295 /s** | −54 dBm | Callers reported "said the phrase, then silence"; 1 gap; caller peak 28,579 |

All three calls used USB rate **48 kHz** (the phone picked it).

1. **Silence after the phrase = missing agent audio, not a setting.** The agent streams audio
   continuously (silence included), so ~8,000 samples/s is normal. On `6b0d9c0c…` only ~30% of it
   reached the chip, yet the transcript shows the agent did reply every turn ("That phrase did not
   match…", "What would you like to order today?"). The previous 7 s call got none at all. This is the
   Agora agent → chip link. Next step: after a silent call, read the chip's log/status page
   (`http://xiao-phone.local`) to see why.
2. **Robotic voice: 48 kHz USB rate.** The agent is 8 kHz, so the chip resamples ×6 each way:
   agent → phone by linear interpolation (leaves a mirrored image of the voice, heard as
   metallic/robotic), phone → agent by a 6-sample average (aliasing, which also hurts speech-to-text:
   "Silver Spoon", "Stephen" for "silver tiffin"). Code: `esp32/phone-agent/src/usb_headset.c`
   (`ratio`, `acc / ratio`, `prev + (cur - prev) * (sub + 1) / ratio`).
3. **Double echo.** The chip never sends the caller's voice back to the phone. Likely sources: the
   agent's own voice coming back up the line while `duplex_gate` is off, and testers hearing both
   phones in the same room (each voice once acoustically, once through the call). Test with the caller
   in another room.
4. **Secret phrase.** Decision: do **not** make matching more forgiving. Failures came from poor
   speech-to-text (see 2) and from side chatter being sent as an attempt. Separately, the model said
   "out of attempts" with one attempt left and did not send "Stephen" to `verify_customer` (prompt issue).

## What each setting controls

Keys, ranges and defaults: `lib/device-tune.ts` (mirrored in `esp32/phone-agent/src/tune.c`).

| Setting (key, default) | Controls | Affects |
| --- | --- | --- |
| Rates offered to the phone (`usb_rates`, all four) | USB audio rate the phone may pick | **Robotic voice** and speech-to-text accuracy. Biggest quality lever. Applies after a chip restart |
| Pause that ends the caller's turn (`silence_ms`, 700) | Wait after the caller stops before the agent replies | **Delay.** Biggest delay setting |
| Buffer before playing (`jitter_start_ms`, 240) | Agent audio held before playback (and after running dry) | Delay vs gaps/choppiness |
| Steady buffer (`jitter_target_ms`, 200) | Lowest buffer kept; anything above is trimmed | Delay |
| Agora jitter buffer (`sdk_jitter`, on) | Agora SDK's own buffer on the chip, on top of ours | Delay (~100–200 ms) vs smoothness |
| Trim delay from silences (`trim`, on) | Plays the agent's pauses at double speed | Delay; can sound slightly unnatural |
| Speed up speech above (`jitter_force_ms`, 400) | Past this backlog, speech also plays ~3% faster | Slight robotic edge |
| Drop backlog above (`jitter_max_ms`, 1500) | Emergency drop of queued agent audio | Lost words (none seen so far) |
| Mute caller while agent talks (`duplex_gate`, 0 = off) | Caller audio not sent while the agent is loud | **Echo**, agent cutting itself off; caller can't interrupt then |
| Speech needed to interrupt (`interrupt_ms`, 400) | How long the caller must speak to cut the agent off | Echo/noise stopping the agent mid-sentence |
| Voice detection threshold (`speech_threshold`, 0.5) | Confidence that sound is speech | Line noise treated as speech |
| Agent volume / Caller volume (`agent_gain_pct` / `caller_gain_pct`, 100) | Level each way | Distortion/clipping (caller peaks near 32,000) |

## Where the delay comes from

Typical figures (estimates, not measured on these calls):

| Step | Rough time | Setting? |
| --- | --- | --- |
| Agent waits for the caller to finish | 700 ms | `silence_ms` |
| Speech-to-text + gpt-4o-mini | 0.5–1.5 s | no |
| Tool call (Agora → Vercel → MongoDB → back) + second model pass | 0.5–3 s (Vercel cold start is the worst case) | no |
| Text-to-speech first audio | 0.3–0.8 s | no |
| Chip buffers (Agora SDK + ours) | ~350–450 ms | `sdk_jitter`, `jitter_start_ms` |
| Mobile network, each way | 0.2–0.4 s | no |

Turns that make a tool call (the secret phrase, search, place order) are the slowest.

## Plan for next time (one change per test call)

1. `usb_rates` → 8 kHz only (restart the chip). If the iPhone rejects it, 16 kHz only.
2. `duplex_gate` → 1500 (echo).
3. `caller_gain_pct` → 70 (keep caller peaks off clipping).
4. `silence_ms` → 500 (delay), only if callers aren't cut off mid-sentence.
5. After any call that goes silent: capture the chip's log and status page, and compare its
   "agent audio /s" with ~8,000.
