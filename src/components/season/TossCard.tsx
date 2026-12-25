'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useState } from 'react';
import TeamCrest from '@/components/media/TeamCrest';
import { FRANCHISE_BY_ID } from '@/data/franchises';

export type CoinFace = 'heads' | 'tails';
export type TossChoice = 'bat' | 'bowl';

export interface TossView {
  coin: CoinFace;
  call: CoinFace;
  userWon: boolean;
  /** Null while the user, having won, has not chosen yet. */
  decision: TossChoice | null;
}

interface TossCardProps {
  userTeamId: string;
  opponentId: string;
  /** The visiting captain calls: true when the user's side is away. */
  userCalls: boolean;
  /** Null until the coin has been tossed. */
  toss: TossView | null;
  /** One line that helps the decision, for example how chasing sides fare at this ground. */
  hint?: string;
  /** Toss the coin; the call is null when the opposing captain is the one calling. */
  onFlip: (call: CoinFace | null) => void;
  onDecide: (decision: TossChoice) => void;
  onStart: () => void;
}

const FLIP_MS = 1300;

export default function TossCard({ userTeamId, opponentId, userCalls, toss, hint, onFlip, onDecide, onStart }: TossCardProps) {
  const reduced = useReducedMotion();
  const [spinning, setSpinning] = useState(false);
  const user = FRANCHISE_BY_ID[userTeamId];
  const opponent = FRANCHISE_BY_ID[opponentId];

  useEffect(() => {
    if (!spinning) return;
    const timer = setTimeout(() => setSpinning(false), reduced ? 0 : FLIP_MS);
    return () => clearTimeout(timer);
  }, [spinning, reduced]);

  const flip = (call: CoinFace | null) => {
    setSpinning(true);
    onFlip(call);
  };

  const settled = toss && !spinning;
  const winner = toss ? (toss.userWon ? user : opponent) : undefined;
  const big = 'display min-h-14 flex-1 rounded-xl text-xl font-bold uppercase tracking-wider';

  return (
    <section aria-label="The toss" className="glass mx-auto max-w-xl rounded-3xl p-5 text-center sm:p-7">
      <p className="display text-sm font-semibold uppercase tracking-[0.3em] text-gold">The toss</p>
      <div className="mt-4 flex items-center justify-center gap-5">
        <TeamCrest teamId={userTeamId} className="h-14 w-14" />
        <motion.div
          aria-hidden
          animate={spinning && !reduced ? { rotateX: [0, 1980], y: [0, -46, 0] } : { rotateX: 0, y: 0 }}
          transition={{ duration: FLIP_MS / 1000, ease: 'easeInOut' }}
          className="display flex h-20 w-20 items-center justify-center rounded-full border-4 border-[#b8892b] bg-gradient-to-br from-[#f6d98a] to-gold text-3xl font-bold text-ink shadow-[0_10px_30px_-8px_rgba(232,184,75,.7)]"
        >
          {settled ? (toss.coin === 'heads' ? 'H' : 'T') : '₹'}
        </motion.div>
        <TeamCrest teamId={opponentId} className="h-14 w-14" />
      </div>

      <div className="mt-5 min-h-28" aria-live="polite">
        {!toss && !spinning && userCalls && (
          <>
            <p className="text-base">You are the visiting captain, so the call is yours.</p>
            <div className="mt-4 flex gap-3">
              <button type="button" onClick={() => flip('heads')} className={`${big} bg-gold text-ink`}>Heads</button>
              <button type="button" onClick={() => flip('tails')} className={`${big} border border-line`}>Tails</button>
            </div>
          </>
        )}
        {!toss && !spinning && !userCalls && (
          <>
            <p className="text-base">{opponent?.name ?? 'The visiting side'} will call as the coin goes up.</p>
            <div className="mt-4 flex">
              <button type="button" onClick={() => flip(null)} className={`${big} bg-gold text-ink`}>Toss the coin</button>
            </div>
          </>
        )}
        {spinning && <p className="pt-6 text-base text-muted">The coin is in the air…</p>}
        {settled && (
          <>
            <p className="display text-3xl font-bold">
              {toss.coin === 'heads' ? 'Heads' : 'Tails'} it is. {toss.userWon ? 'You win the toss.' : `${winner?.name} win the toss.`}
            </p>
            <p className="mt-1 text-sm text-muted">
              {userCalls ? 'You' : opponent?.code} called {toss.call}.
              {toss.decision && !toss.userWon && ` ${winner?.code} have chosen to ${toss.decision} first.`}
              {toss.decision && toss.userWon && ` You will ${toss.decision} first.`}
            </p>
            {toss.userWon && !toss.decision ? (
              <>
                {hint && <p className="mt-3 rounded-lg bg-white/5 px-3 py-2 text-sm">{hint}</p>}
                <div className="mt-4 flex gap-3">
                  <button type="button" onClick={() => onDecide('bat')} className={`${big} bg-gold text-ink`}>Bat first</button>
                  <button type="button" onClick={() => onDecide('bowl')} className={`${big} border border-line`}>Bowl first</button>
                </div>
              </>
            ) : (
              <div className="mt-4 flex">
                <button type="button" onClick={onStart} className={`${big} bg-gold text-ink`}>Start the match</button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
