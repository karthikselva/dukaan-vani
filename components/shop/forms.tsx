'use client';

import { useRef, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

/**
 * A form that saves itself when a changed field loses focus (Enter also
 * saves). Used for the inline price/stock fields on the Stock tab.
 */
export function AutoSaveForm({ action, children, className }: { action: (f: FormData) => Promise<void>; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={ref}
      action={action}
      className={className}
      onBlur={(e) => {
        const t = e.target;
        if (t instanceof HTMLInputElement && t.value !== t.defaultValue) ref.current?.requestSubmit();
      }}
    >
      {children}
      <button type="submit" className="sr-only" tabIndex={-1}>
        Save
      </button>
    </form>
  );
}

/** "saving…" while the surrounding form's action runs. */
export function Saving() {
  const { pending } = useFormStatus();
  return <span className={`text-xs text-stone-400 ${pending ? '' : 'invisible'}`}>saving…</span>;
}
