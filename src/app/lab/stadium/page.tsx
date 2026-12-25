'use client';

import dynamic from 'next/dynamic';

const Lab = dynamic(() => import('./Lab'), {
  ssr: false,
  loading: () => (
    <main className="grid min-h-dvh place-items-center p-6">
      <p role="status" className="display text-sm font-semibold uppercase tracking-[0.2em] text-muted">Loading the stadium lab…</p>
    </main>
  ),
});

export default function StadiumLabPage() {
  return <Lab />;
}
