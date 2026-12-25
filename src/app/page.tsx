'use client';

import dynamic from 'next/dynamic';
import { useEffect } from 'react';
import TeamSelect from '@/components/TeamSelect';
import { useGame } from '@/store/game';

const AuctionScreen = dynamic(() => import('@/components/AuctionScreen'), { ssr: false });
const SquadsScreen = dynamic(() => import('@/components/SquadsScreen'), { ssr: false });
const SeasonScreen = dynamic(() => import('@/components/SeasonScreen'), { ssr: false });

export default function Home() {
  const screen = useGame((s) => s.screen);

  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((error) => console.warn('Offline support unavailable', error));
    }
  }, []);

  if (screen === 'auction') return <AuctionScreen />;
  if (screen === 'squads') return <SquadsScreen />;
  if (screen === 'season') return <SeasonScreen />;
  return <TeamSelect />;
}
