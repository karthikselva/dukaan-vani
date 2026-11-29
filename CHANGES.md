# Changes

Running log of changes on top of `main` (after the declutter redesign merge).

## Bug fixes

- ✅ **No voice on Hindi (and other Sarvam) calls.** English calls spoke fine; Hindi calls heard the caller (Sarvam STT transcribed them) but the agent never spoke. With `NEXT_SARVAM_API_KEY` set, every non-English call uses Sarvam TTS with speaker `anushka` and no model. Sarvam's default model is now `bulbul:v3`, which has no `anushka` voice, so each TTS request was rejected (400) and the agent stayed silent. The model is now pinned to `bulbul:v3` with the v3 speaker `priya`. Confirmed on a live Hindi call.
  Files: `lib/agent.ts`. Already on `main` as `8d4402a fix: Sarvam voice for Indian languages` (karthikselva), the same change.
- ✅ **Some voice calls were silent (any language), often the first after a quiet spell.** Agora's own status for every silent call is `FAILED: agent exits with reason: RTC connection error`, 1–3 s after start; every call that spoke is `ok`. The Receptionist project uses the same Agora account style and never fails. Its setup differs in two ways: it uses Agora's global gateway (`api.agora.io`, nearest region), while we pinned requests to the US gateways (`Area.US`); and it has no RTM data channel, which we had on but never used. In a side-by-side test (5 rounds after 100 s idle), our setup failed once with the same error and the Receptionist-style setup never did. Changed to match Receptionist on just those two points: all Agora clients go through `agoraClient()`, which uses the global gateway (`AGORA_AGENTS_API_BASE_URL`, an explicit env value still wins); `enable_rtm` and `data_channel: 'rtm'` are removed. `chorus` audio and error messages are unchanged. Checked with a live test agent: starts on `api.agora.io`, `RUNNING` after 5 s, history (transcript) and stop work. Confirmed on a live Hindi call after an idle gap; keep an eye on it, since the failure was intermittent.
  Files: `lib/agent.ts`.
- ↩️ Removed the start-retry/watcher from `startAgent` (taken out of `lib/agent.ts`).
- ↩️ Reverted a browser-side attempt at the first-call issue (load SDK + mic before starting the agent, 60 s idle timeout). The theory behind it (agent timing out before the caller joined) was wrong: failing calls lasted 16 s, well under the timeout.
- ↩️ Reverted an earlier attempt that moved the keyless Hindi path from OpenAI `tts-1` to MiniMax. That path only runs without a Sarvam key, so it was not the cause.
