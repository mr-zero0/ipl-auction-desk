import type { Metadata, Viewport } from 'next';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'HammerXI — 3D Franchise Auction & Season Simulator',
  description:
    'HammerXI: run a franchise through a 3D first-person IPL mega auction against nine strategic AI rivals with authentic category lots, then play or simulate the full 74-match season. '
    + 'An unofficial fan simulation, not affiliated with or endorsed by the BCCI, the IPL or any franchise.',
  applicationName: 'HammerXI',
  manifest: '/manifest.webmanifest',
  openGraph: {
    title: 'HammerXI — 3D Franchise Auction & Season Simulator',
    description: 'Ten tables. ₹120 crore each. First-person 3D mega auction hall, authentic category lots, and a calibrated 74-match season simulator.',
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
