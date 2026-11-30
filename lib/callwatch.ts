import 'server-only';
import { agentTranscript, stopAgent, type TranscriptLine } from './agent';
import { cols, now } from './db';
import { findHangup } from './hangup';
import type { CallSession } from './types';

/**
 * One look at a live voice call: pull the transcript from Agora, keep a copy as it
 * grows, and decide from new lines whether someone said goodbye (sets hangupAt).
 * Used by the browser's poll (GET /api/call/[id]) and the phone-line watcher below.
 * Mutates `call` with what it saved. Returns the live transcript, or null when the
 * agent is gone (or Agora had a transient error).
 */
export async function syncTranscript(call: CallSession): Promise<TranscriptLine[] | null> {
  if (!call.agentId || !call.channel || call.endedAt) return null;
  const live = await agentTranscript(call.agentId, call.channel);
  if (!live) return null;
  const { calls } = await cols();
  const set: Partial<CallSession> = {};
  // If the caller hangs up or the agent idles out, Agora drops the history with the agent.
  if (live.length > (call.transcript?.length ?? 0)) set.transcript = live;
  // The newest line is re-checked every time: Agora fills in the agent's line while it is
  // spoken ("Your order is placed." ... "Thank you! Goodbye."), so it is only final once a
  // newer line follows.
  if (live.length > 0 && !call.hangupAt) {
    const orderPending = call.cart.length > 0 && !call.orderId;
    const hit = findHangup(live, call.transcriptChecked ?? 0, orderPending);
    if (live.length - 1 !== call.transcriptChecked) set.transcriptChecked = live.length - 1;
    if (hit) {
      set.hangupAt = now();
      set.hangup = { by: hit.by, phrase: hit.phrase };
      console.log(`[call ${call._id}] hang-up: ${hit.by} said "${hit.phrase}"`);
    }
  }
  if (Object.keys(set).length) {
    await calls.updateOne({ _id: call._id }, { $set: set });
    Object.assign(call, set);
  }
  return live;
}

/** Save the transcript, stop the agent, mark the call ended. Safe to call twice. */
export async function endCall(call: CallSession) {
  if (call.endedAt) return;
  let transcript = call.transcript;
  if (call.agentId && call.channel) {
    // Save the transcript before stopping; Agora drops it with the agent.
    const live = await agentTranscript(call.agentId, call.channel);
    if (live && live.length >= (transcript?.length ?? 0)) transcript = live;
    await stopAgent(call.agentId);
  }
  const endedAt = now();
  await (await cols()).calls.updateOne({ _id: call._id }, { $set: { endedAt, ...(transcript ? { transcript } : {}) } });
  Object.assign(call, { endedAt, transcript });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const WATCH_POLL_MS = 1500;
/** After a goodbye, the transcript must stay unchanged this long (the agent finished its line). */
const QUIET_MS = 3000;
/** ...but hang up at most this long after the goodbye. */
const GOODBYE_CAP_MS = 15000;

/**
 * Server-side stand-in for the browser's poll on a phone call (the chip has no
 * transcript and no browser polls it). Every 1.5 s: sync the transcript; after a
 * goodbye, wait until the agent's last line stops growing, then end the call. Stopping
 * the agent is how the server hangs up: the firmware drops the line when the agent leaves.
 * Returns when the call has ended (here or via /api/device/stop) or at `deadline`.
 */
export async function watchPhoneCall(callId: string, deadline: number) {
  const { calls } = await cols();
  let lastKey = '';
  let quietSince = Date.now();
  let gone = 0;
  while (Date.now() < deadline) {
    await sleep(WATCH_POLL_MS);
    const call = await calls.findOne({ _id: callId });
    if (!call || call.endedAt) return;
    const live = await syncTranscript(call);
    if (!live) {
      // Agent gone (idle timeout, expiry, chip vanished): after a few misses, close the record.
      if (++gone >= 4) return endCall(call);
      continue;
    }
    gone = 0;
    const key = `${live.length}:${live.at(-1)?.text ?? ''}`;
    if (key !== lastKey) {
      lastKey = key;
      quietSince = Date.now();
    }
    if (call.hangupAt) {
      const sinceGoodbye = Date.now() - Date.parse(call.hangupAt);
      if (Date.now() - quietSince >= QUIET_MS || sinceGoodbye >= GOODBYE_CAP_MS) {
        console.log(`[call ${call._id}] phone line: ending after goodbye`);
        return endCall(call);
      }
    }
  }
}
