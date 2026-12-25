'use client';

import dynamic from 'next/dynamic';

// The season screens are client-only in the app (they read localStorage and run a worker), so the lab loads them the same way.
const Lab = dynamic(() => import('./Lab'), {
  ssr: false,
  loading: () => <p className="p-6 text-muted">Loading the season lab…</p>,
});

export default function SeasonLabPage() {
  return <Lab />;
}
