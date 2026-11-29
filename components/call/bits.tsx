'use client';

import type { ReactNode } from 'react';
import type { LanguageOption } from '@/lib/languages';
import type { Snapshot } from './useCall';
import { input } from '../ui';

export function LanguageSelect({ value, onChange, languages, disabled }: { value: string; onChange: (v: string) => void; languages: LanguageOption[]; disabled?: boolean }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`${input} max-w-48`}
      aria-label="Call language"
      title="Language the agent listens and speaks in"
      disabled={disabled}
    >
      {languages.map((l) => (
        <option key={l.code} value={l.code} disabled={!l.available}>
          {l.native === l.name ? l.name : `${l.native} · ${l.name}`}
          {l.available ? '' : ' (needs Sarvam key)'}
        </option>
      ))}
    </select>
  );
}

/** Pulsing dot; grows with the agent's voice level. */
export function LiveDot({ level = 0 }: { level?: number }) {
  return (
    <span className="relative flex h-2.5 w-2.5 shrink-0">
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" style={{ transform: `scale(${1 + Math.min(level, 100) / 40})` }} />
      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-600" />
    </span>
  );
}

/** One chat bubble: "me" on the right, the shop/agent on the left. */
export function Bubble({ from, children }: { from: 'me' | 'shop'; children: ReactNode }) {
  return from === 'me' ? (
    <div className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-br-sm bg-stone-100 px-3 py-2 text-sm">{children}</div>
  ) : (
    <div className="w-fit max-w-[90%] rounded-2xl rounded-bl-sm bg-emerald-50 px-3 py-2 text-sm text-emerald-950">{children}</div>
  );
}

export function Transcript({ lines, empty }: { lines: Snapshot['transcript']; empty: string }) {
  if (lines.length === 0) return <p className="text-sm text-stone-400">{empty}</p>;
  return (
    <div className="space-y-2">
      {lines.map((l, i) => (
        <Bubble key={i} from={l.role === 'assistant' ? 'shop' : 'me'}>
          {l.text}
        </Bubble>
      ))}
    </div>
  );
}

/** The raw tool calls, folded away by default. */
export function ToolLog({ snap, className = '' }: { snap: Snapshot | null; className?: string }) {
  const events = snap?.call.events ?? [];
  if (events.length === 0) return null;
  return (
    <details className={`text-xs ${className}`}>
      <summary className="cursor-pointer text-stone-500">Details · tool calls ({events.length})</summary>
      <ol className="mt-2 max-h-72 space-y-1.5 overflow-y-auto">
        {[...events].reverse().map((e, i) => (
          <li key={i} className="rounded bg-stone-50 p-2 font-mono">
            <div className="break-words text-emerald-800">
              {e.tool}({JSON.stringify(e.args)})
            </div>
            <div className="mt-1 whitespace-pre-wrap break-words text-stone-500">{JSON.stringify(e.result)}</div>
          </li>
        ))}
      </ol>
    </details>
  );
}

export function Notice({ tone = 'green', children }: { tone?: 'green' | 'red' | 'stone'; children: ReactNode }) {
  const tones = { green: 'bg-emerald-50 text-emerald-900', red: 'bg-red-50 text-red-800', stone: 'bg-stone-100 text-stone-700' };
  return <p className={`rounded-md px-3 py-2 text-sm ${tones[tone]}`}>{children}</p>;
}
