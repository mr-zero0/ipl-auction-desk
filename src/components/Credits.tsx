'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useManifest, type AssetManifest } from '@/lib/assets';
import {
  BUILT_WITH, creditGroups, creditTotal, DATA_CREDITS, DISCLAIMER, TYPE_CREDIT, type CreditGroup, type CreditRow, type FixedCredit,
} from './media/credits-data';

/** Groups this small are shown open; a long one (hundreds of photographs) starts folded. */
const OPEN_GROUP_LIMIT = 14;
const LINK = 'underline decoration-white/30 underline-offset-2 transition-colors hover:text-gold hover:decoration-gold';

export type CreditsLoad =
  | { state: 'loading' }
  | { state: 'error' }
  | { state: 'ready'; groups: CreditGroup[] };

/**
 * The asset list for the credits. It normally comes from the manifest the whole app
 * shares; when that failed to load, "Try again" fetches it afresh for this screen.
 */
function useCreditsLoad(): { load: CreditsLoad; retry: () => void } {
  const shared = useManifest();
  const [own, setOwn] = useState<AssetManifest | 'loading' | 'failed' | null>(null);

  const retry = useCallback(() => {
    setOwn('loading');
    fetch('/assets/manifest.json', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
      .then((json: unknown) => {
        const manifest = json as AssetManifest | null;
        if (!manifest || typeof manifest !== 'object' || !manifest.classes || typeof manifest.classes !== 'object') throw new Error('not an asset manifest');
        setOwn(manifest);
      })
      .catch((error: unknown) => {
        console.warn('Credits: the asset manifest could not be loaded', error);
        setOwn('failed');
      });
  }, []);

  if (own === 'loading' || (own === null && shared === null)) return { load: { state: 'loading' }, retry };
  const manifest = own === 'failed' ? null : own ?? shared;
  // The shared loader answers a failed fetch with an empty manifest of version 0.
  if (!manifest || manifest.version === 0) return { load: { state: 'error' }, retry };
  return { load: { state: 'ready', groups: creditGroups(manifest) }, retry };
}

function External({ href, children }: { href: string | null; children: React.ReactNode }) {
  if (!href) return <span>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-11 items-center ${LINK}`}>
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function FixedCreditItem({ credit }: { credit: FixedCredit }) {
  return (
    <li className="rounded-xl border border-line bg-white/[0.03] px-3 py-2">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="display text-lg font-semibold">{credit.title}</span>
        <span className="text-sm text-muted">{credit.author}</span>
      </p>
      <p className="text-sm text-muted">{credit.detail}</p>
      <p className="flex flex-wrap gap-x-5 text-sm">
        <External href={credit.licenceUrl}>{credit.licence}</External>
        <External href={credit.url}>{credit.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</External>
      </p>
    </li>
  );
}

function AssetRow({ row }: { row: CreditRow }) {
  return (
    <li className="grid gap-x-4 px-3 py-1.5 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center">
      <p className="min-w-0 break-words">
        <span className="font-medium">{row.label}</span>
        <span className="block text-muted">{row.author}</span>
      </p>
      <p className="flex min-w-0 flex-wrap gap-x-5 sm:justify-end">
        <External href={row.licenceUrl}>{row.licence}</External>
        <External href={row.sourceUrl}>{row.sourceName}</External>
      </p>
    </li>
  );
}

function AssetGroup({ group }: { group: CreditGroup }) {
  return (
    <details className="group rounded-xl border border-line bg-white/[0.03]" open={group.rows.length <= OPEN_GROUP_LIMIT}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-xl px-3 py-2 [&::-webkit-details-marker]:hidden">
        <span className="display text-lg font-semibold">{group.title}</span>
        <span className="num rounded-full bg-white/10 px-2 py-0.5 text-xs font-semibold text-muted">{group.rows.length}</span>
        <span aria-hidden className="ml-auto text-xl leading-none text-muted transition-transform group-open:rotate-90 motion-reduce:transition-none">›</span>
      </summary>
      {group.blurb && <p className="px-3 pb-2 text-sm text-muted">{group.blurb}</p>}
      <ul className="divide-y divide-white/5 border-t border-line">
        {group.rows.map((row) => <AssetRow key={row.id} row={row} />)}
      </ul>
    </details>
  );
}

const SECTION_TITLE = 'display mb-2 text-sm font-semibold uppercase tracking-widest text-muted';

/** Everything the credits say, without the dialog around it. */
export function CreditsBody({ load, onRetry }: { load: CreditsLoad; onRetry: () => void }) {
  const id = useId();
  return (
    <div className="space-y-6">
      <section aria-labelledby={`${id}-unofficial`} className="rounded-2xl border border-gold/40 bg-gold/[0.07] p-4">
        <h3 id={`${id}-unofficial`} className="display text-lg font-semibold uppercase tracking-wider text-gold">Unofficial fan simulation</h3>
        <p className="mt-1 text-sm leading-relaxed">{DISCLAIMER}</p>
      </section>

      <section aria-labelledby={`${id}-data`}>
        <h3 id={`${id}-data`} className={SECTION_TITLE}>Match data</h3>
        <ul className="space-y-2">
          {DATA_CREDITS.map((credit) => <FixedCreditItem key={credit.url} credit={credit} />)}
        </ul>
      </section>

      <section aria-labelledby={`${id}-assets`} aria-busy={load.state === 'loading'}>
        <h3 id={`${id}-assets`} className={SECTION_TITLE}>
          Photographs, models, materials and sound
          {load.state === 'ready' && load.groups.length > 0 && <span className="num ml-2 normal-case tracking-normal">· {creditTotal(load.groups)} items</span>}
        </h3>
        {load.state === 'loading' && (
          <div role="status" className="space-y-2">
            <span className="sr-only">Loading the list of assets</span>
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-white/[0.06] motion-reduce:animate-none" />)}
          </div>
        )}
        {load.state === 'error' && (
          <div role="alert" className="rounded-xl border border-stop/40 bg-stop/10 p-4 text-sm">
            <p className="font-semibold">The list of assets could not be loaded.</p>
            <p className="mt-1 text-muted">
              The simulation still runs on its built-in graphics and sound. Check the connection and try again to see who made the photographs, models and recordings.
            </p>
            <button onClick={onRetry} className="mt-3 min-h-11 rounded-lg border border-line px-4 font-semibold">Try again</button>
          </div>
        )}
        {load.state === 'ready' && load.groups.length === 0 && (
          <p className="rounded-xl border border-line bg-white/[0.03] p-4 text-sm text-muted">
            No third-party photographs, models, materials or recordings are installed in this copy. Everything on screen is drawn by the app, and every sound is synthesised.
          </p>
        )}
        {load.state === 'ready' && load.groups.length > 0 && (
          <div className="space-y-2">
            {load.groups.map((group) => <AssetGroup key={group.cls} group={group} />)}
          </div>
        )}
      </section>

      <section aria-labelledby={`${id}-software`}>
        <h3 id={`${id}-software`} className={SECTION_TITLE}>Typefaces and software</h3>
        <ul className="space-y-2">
          <FixedCreditItem credit={TYPE_CREDIT} />
        </ul>
        <p className="mt-2 text-sm text-muted">Built with {BUILT_WITH}: open-source software, used under its own licences.</p>
        <p className="text-sm">
          <a href="/assets/CREDITS.md" target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-11 items-center ${LINK}`}>The asset credits as a plain text file</a>
        </p>
      </section>
    </div>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Credits and licences as a dialog over whatever screen opened it. */
export default function Credits({ onClose }: { onClose: () => void }) {
  const { load, retry } = useCreditsLoad();
  const panel = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  // The opener re-renders many times a second during an auction: keep its latest handler without re-running the effect below.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const scroll = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close.current();
        return;
      }
      if (event.key !== 'Tab' || !panel.current) return;
      // Keep the focus inside the dialog while it is open.
      const items = panel.current.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = scroll;
      opener?.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/75 sm:items-center sm:p-6" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="credits-title"
        className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-line bg-panel shadow-[0_30px_80px_-20px_rgba(0,0,0,.9)] sm:max-h-[86dvh] sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <p className="display text-xs font-semibold uppercase tracking-[0.3em] text-gold">About this simulation</p>
            <h2 id="credits-title" className="display text-2xl font-bold leading-tight sm:text-3xl">Credits and licences</h2>
          </div>
          <button ref={closeButton} onClick={onClose} className="min-h-11 shrink-0 rounded-xl border border-line px-4 text-sm font-semibold">Close</button>
        </header>
        <div className="scroll-thin overflow-y-auto px-4 py-4 sm:px-6" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
          <CreditsBody load={load} onRetry={retry} />
        </div>
      </div>
    </div>
  );
}
