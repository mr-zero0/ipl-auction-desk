import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'IPL Auction Desk (Unofficial Fan Simulation)',
    short_name: 'IPL Auction Desk',
    description: 'Unofficial, fun-to-play 3D cricket mega auction and season simulator. Not affiliated with BCCI, IPL, or any franchise.',
    start_url: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#060a13',
    theme_color: '#060a13',
    icons: [{ src: '/app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  };
}
