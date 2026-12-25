import type { Metadata, Viewport } from 'next';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './globals.css';

const SITE_URL = 'https://ipl-auction-desk.vercel.app';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: 'IPL Auction Desk — Unofficial 3D Fan Simulation',
  description:
    'IPL Auction Desk is an unofficial, fun-to-play 3D fan simulation not affiliated with, endorsed by, or connected to the official IPL, BCCI, or any franchise. '
    + 'Run a franchise through a first-person 3D mega auction against nine AI rivals with category lots, then play or simulate the 74-match season.',
  applicationName: 'IPL Auction Desk',
  manifest: '/manifest.webmanifest',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: 'IPL Auction Desk — 360° 3D Mega Auction Sim',
    description:
      'Ten tables. ₹120 crore each. Step inside a first-person 3D mega auction hall with 5-player Indian & Foreign lots and live Playing XI graphics. Unofficial fan simulation.',
    url: SITE_URL,
    siteName: 'IPL Auction Desk',
    locale: 'en_IN',
    type: 'website',
    images: [
      {
        url: '/og-image.jpg',
        width: 1200,
        height: 630,
        alt: 'IPL Auction Desk — Luxury 3D mega auction ballroom with ten round banquet tables, volumetric spotlights, and main stage LED wall (unofficial fan simulation)',
        type: 'image/jpeg',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'IPL Auction Desk — 360° 3D Mega Auction Sim',
    description:
      'Ten tables. ₹120 crore each. First-person 3D cricket mega auction & 74-match season simulator. Unofficial fan sim — for fun only.',
    images: ['/og-image.jpg'],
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
