import type { Metadata, Viewport } from 'next';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'IPL Auction Desk — Unofficial 3D Fan Simulation',
  description:
    'IPL Auction Desk is an unofficial, fun-to-play 3D fan simulation not affiliated with, endorsed by, or connected to the official IPL, BCCI, or any franchise. '
    + 'Run a franchise through a first-person 3D mega auction against nine AI rivals with category lots, then play or simulate the 74-match season.',
  applicationName: 'IPL Auction Desk',
  manifest: '/manifest.webmanifest',
  openGraph: {
    title: 'IPL Auction Desk — Unofficial 3D Fan Simulation',
    description: 'Unofficial, for-fun 3D mega auction hall and 74-match cricket season simulator. Not affiliated with BCCI, IPL, or any franchise.',
    type: 'website',
  },
};

export const viewport: Viewport = {
  themeColor: '#060a13',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
