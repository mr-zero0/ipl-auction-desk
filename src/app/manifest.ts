import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'HammerXI — 3D Franchise Auction & Season Simulator',
    short_name: 'HammerXI',
    description: 'First-person 3D cricket mega auction hall and calibrated 74-match season simulator',
    start_url: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#060a13',
    theme_color: '#060a13',
    icons: [{ src: '/app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  };
}
