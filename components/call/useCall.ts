'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LanguageOption } from '@/lib/languages';
import type { CallSession, Order } from '@/lib/types';

export type Snapshot = { call: Omit<CallSession, 'token'>; order: Order | null; transcript: { role: 'user' | 'assistant'; text: string }[] };
export type ToolFn = (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
export type CallStatus = 'idle' | 'starting' | 'live' | 'ended';
type Rtc = { leave: () => Promise<void>; mic: { setMuted: (m: boolean) => Promise<void>; close: () => void } };

/** Tools whose effects show on the shop page (stock, orders), so it re-renders after them. */
const PAGE_CHANGING = new Set(['update_stock', 'add_new_product', 'confirm_order', 'mark_fulfilled', 'cancel_order', 'place_order']);

/**
 * One simulated call. Voice joins the Agora channel the agent is in; text
 * calls the same tools the voice agent uses. Cart, placed order and tool log
 * come from the server. Shared by the shop assistant and the customer call.
 */
export function useCall({ shopId, kind, languages, defaultLanguage = 'en' }: { shopId: string; kind: 'customer' | 'shopkeeper'; languages: LanguageOption[]; defaultLanguage?: string }) {
  const [lang, setLang] = useState(languages.some((l) => l.code === defaultLanguage && l.available) ? defaultLanguage : 'en');
  const [callId, setCallId] = useState<string | null>(null);
  const [mode, setMode] = useState<'voice' | 'text'>('text');
  const [status, setStatus] = useState<CallStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [muted, setMuted] = useState(false);
  const [agentLevel, setAgentLevel] = useState(0);
  const rtc = useRef<Rtc | null>(null);
  /** The agent's voice, to tell when it has finished its goodbye. */
  const agentAudio = useRef<{ getVolumeLevel: () => number } | null>(null);
  const hangingUp = useRef(false);
  const router = useRouter();
  const seenEvents = useRef(0);

  const refresh = useCallback(
    async (id: string) => {
      const r = await fetch(`/api/call/${id}`, { cache: 'no-store' });
      if (!r.ok) return;
      const data: Snapshot = await r.json();
      setSnap(data);
      // Re-render the server-rendered tabs (stock, orders) when a tool changed them.
      const changed = data.call.events.slice(seenEvents.current).some((e) => PAGE_CHANGING.has(e.tool));
      seenEvents.current = data.call.events.length;
      if (changed) router.refresh();
    },
    [router],
  );

  useEffect(() => {
    if (!callId || status !== 'live') return;
    const t = setInterval(() => refresh(callId), 1500);
    return () => clearInterval(t);
  }, [callId, status, refresh]);

  useEffect(() => () => void rtc.current?.leave(), []);

  // The server heard a goodbye (lib/hangup.ts): let the agent finish speaking, then hang up.
  const hangupAt = snap?.call.hangupAt;
  useEffect(() => {
    if (!hangupAt || status !== 'live' || hangingUp.current) return;
    hangingUp.current = true;
    const started = Date.now();
    let heard = false;
    let quietSince = Date.now();
    const t = setInterval(() => {
      const level = agentAudio.current?.getVolumeLevel() ?? 0;
      if (level > 0.05) {
        heard = true;
        quietSince = Date.now();
      }
      const waited = Date.now() - started;
      const quiet = Date.now() - quietSince;
      // Agent spoke and then 1.2 s of silence; or no speech within 8 s (nothing more to say;
      // a reply to the caller's bye can take a few seconds to start);
      // or a hard cap so the line never stays open.
      if ((heard && quiet > 1200) || (!heard && waited > 8000) || waited > 15000) {
        clearInterval(t);
        void end();
      }
    }, 200);
    return () => clearInterval(t);
    // end() is recreated each render; it only needs the current callId, which is stable during a call.
  }, [hangupAt, status]);

  async function joinVoice({ appId, channel, token, uid }: { appId: string; channel: string; token: string; uid: string }) {
    const AgoraRTC = (await import('agora-rtc-sdk-ng')).default;
    AgoraRTC.setLogLevel(3);
    const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
    client.on('user-published', async (user, mediaType) => {
      await client.subscribe(user, mediaType);
      if (mediaType === 'audio' && user.audioTrack) {
        user.audioTrack.play();
        agentAudio.current = user.audioTrack;
      }
    });
    client.enableAudioVolumeIndicator();
    client.on('volume-indicator', (vols) => {
      const agent = vols.find((v) => String(v.uid) !== uid);
      setAgentLevel(agent?.level ?? 0);
    });
    await client.join(appId, channel, token, Number(uid));
    const mic = await AgoraRTC.createMicrophoneAudioTrack({ AEC: true, ANS: true, AGC: true });
    await client.publish([mic]);
    rtc.current = {
      mic,
      leave: async () => {
        mic.close();
        await client.leave();
      },
    };
  }

  async function start(m: 'voice' | 'text') {
    setError(null);
    setSnap(null);
    setMode(m);
    setMuted(false);
    setStatus('starting');
    hangingUp.current = false;
    agentAudio.current = null;
    try {
      const r = await fetch('/api/call/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shopId, kind, mode: m, language: lang }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error ?? 'Could not start the call');
      setCallId(data.callId);
      if (m === 'voice') await joinVoice(data);
      setStatus('live');
      seenEvents.current = 0;
      refresh(data.callId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus('idle');
    }
  }

  async function end() {
    if (rtc.current) {
      await rtc.current.leave().catch(() => {});
      rtc.current = null;
    }
    if (callId) {
      await fetch(`/api/call/${callId}/end`, { method: 'POST' });
      await refresh(callId);
    }
    setStatus('ended');
    setAgentLevel(0);
  }

  async function toggleMute() {
    await rtc.current?.mic.setMuted(!muted);
    setMuted(!muted);
  }

  const tool: ToolFn = async (name, args) => {
    if (!callId) return null;
    const r = await fetch(`/api/call/${callId}/tool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool: name, args }),
    });
    const data = await r.json();
    await refresh(callId);
    if (!r.ok) setError(data.error);
    return data.result as Record<string, unknown>;
  };

  /** Back to "before the call" (keeps the language). */
  function reset() {
    setStatus('idle');
    setSnap(null);
    setCallId(null);
    setError(null);
  }

  return { lang, setLang, callId, mode, status, error, setError, snap, muted, agentLevel, start, end, tool, toggleMute, reset };
}

export type Call = ReturnType<typeof useCall>;
