'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { hallReport, setHallControl, useHallControl, type HallReport } from '@/components/hall/control';
import { CAM_NAMES, QUALITIES, type HallBoard } from '@/components/hall/types';

const Hall3D = dynamic(() => import('@/components/Hall3D'), { ssr: false });

const SAMPLE_BOARD: HallBoard = {
  set: 'Marquee Set 1',
  name: 'Virat Kohli',
  amount: '₹18.50 Cr',
  holder: 'RCB',
  status: 'LIVE',
  playerKey: 'virat-kohli',
  role: 'BAT',
  country: 'India',
};

export default function HallLabPage() {
  const control = useHallControl();
  const [holderId, setHolderId] = useState<string | null>('rcb');
  const [strikeSeq, setStrikeSeq] = useState(0);
  const [urgent, setUrgent] = useState(false);
  const [status, setStatus] = useState<HallBoard['status']>('LIVE');
  const [report, setReport] = useState<HallReport>(hallReport);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const cam = q.get('cam');
    const quality = q.get('quality');
    const patch: Parameters<typeof setHallControl>[0] = {};
    if (cam && (CAM_NAMES as string[]).includes(cam)) patch.cam = cam as typeof control.cam;
    if (quality && (quality === 'auto' || (QUALITIES as string[]).includes(quality))) patch.quality = quality as typeof control.quality;
    if (Object.keys(patch).length) setHallControl(patch);
    const timer = setInterval(() => setReport({ ...hallReport }), 300);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="mx-auto flex min-h-dvh max-w-[1440px] flex-col gap-3 p-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="display text-xs font-semibold uppercase tracking-[0.25em] text-gold">Lab</p>
          <h1 className="display text-3xl font-bold leading-none">Auction hall</h1>
        </div>
        <p className="num text-sm text-muted">
          {report.mode} · {report.quality} · cam {report.cam} · {report.fps ? `${report.fps} fps` : 'measuring…'} · scale {report.scale.toFixed(2)}
          {report.standIns.length > 0 && ` · stand-ins: ${report.standIns.join(', ')}`}
        </p>
      </header>
      <div className="stage relative h-[70dvh] w-full overflow-hidden rounded-2xl">
        <Hall3D
          holderId={holderId}
          userId="rcb"
          strikeSeq={strikeSeq}
          urgent={urgent}
          board={{ ...SAMPLE_BOARD, holder: holderId?.toUpperCase() ?? null, status }}
        />
      </div>
      <div className="glass flex flex-wrap gap-2 rounded-2xl p-3">
        {CAM_NAMES.map((c) => (
          <button key={c} onClick={() => setHallControl({ cam: c })} className={`min-h-10 rounded-lg border px-3 text-sm font-semibold ${control.cam === c ? 'border-gold bg-gold text-ink' : 'border-line'}`}>
            {c}
          </button>
        ))}
        <span className="mx-2 border-l border-line" />
        {(['auto', ...QUALITIES] as const).map((q) => (
          <button key={q} onClick={() => setHallControl({ quality: q })} className={`min-h-10 rounded-lg border px-3 text-sm font-semibold ${control.quality === q ? 'border-gold bg-gold text-ink' : 'border-line'}`}>
            {q}
          </button>
        ))}
        <span className="mx-2 border-l border-line" />
        <button onClick={() => setHolderId((h) => (h === 'rcb' ? 'mi' : h === 'mi' ? 'csk' : 'rcb'))} className="min-h-10 rounded-lg border border-line px-3 text-sm font-semibold">Switch bidder</button>
        <button onClick={() => { setStatus('SOLD'); setStrikeSeq((n) => n + 1); }} className="min-h-10 rounded-lg bg-gold px-3 text-sm font-bold text-ink">Hammer!</button>
        <button onClick={() => setUrgent((u) => !u)} className="min-h-10 rounded-lg border border-line px-3 text-sm font-semibold">{urgent ? 'Normal' : 'Urgent'}</button>
      </div>
    </main>
  );
}
