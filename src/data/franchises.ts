import type { Player } from '@/lib/types';

export interface FranchiseProfile {
  id: string;
  name: string;
  code: string;
  city: string;
  venueSlug: string;
  venueName: string;
  primaryColor: string;
  secondaryColor: string;
  archetype: string;
  target: string;
  rivals: string[];
  /** Utility weights from the BRD formula. */
  wRole: number;
  wSkill: number;
  wStar: number;
  /** Scales the internal valuation ceiling. */
  aggression: number;
  /** Extra appetite (as a fraction of market value) for players who fit the franchise philosophy. */
  affinity: (p: Player) => number;
  /** Disruptors hold money back and spend it late. */
  lateSurge?: boolean;
}

const young = (p: Player) => !p.isCapped;
const veteran = (p: Player) => p.stats.matches >= 150;
const hitter = (p: Player) => p.stats.strikeRate >= 150 && p.bat >= 60;

export const FRANCHISES: FranchiseProfile[] = [
  {
    id: 'csk', name: 'Chennai Super Kings', code: 'CSK', city: 'Chennai', venueSlug: 'ma-chidambaram-stadium', venueName: 'M. A. Chidambaram Stadium', primaryColor: '#FACC15', secondaryColor: '#1E3A8A',
    archetype: 'Pragmatic Veteran Collector', target: 'Experienced spin all-rounders, calm finishers, proven leaders',
    rivals: ['mi', 'rcb'], wRole: 0.4, wSkill: 0.4, wStar: 0.2, aggression: 0.95,
    affinity: (p) => (veteran(p) ? 0.18 : 0) + (p.role === 'AR' && p.bowlingType === 'SPIN' ? 0.2 : 0) - (young(p) ? 0.12 : 0),
  },
  {
    id: 'mi', name: 'Mumbai Indians', code: 'MI', city: 'Mumbai', venueSlug: 'wankhede-stadium', venueName: 'Wankhede Stadium', primaryColor: '#1D4ED8', secondaryColor: '#D4AF37',
    archetype: 'Marquee Aggressor & Pace Scout', target: 'Generational fast bowlers, explosive openers',
    rivals: ['csk', 'rcb'], wRole: 0.25, wSkill: 0.4, wStar: 0.35, aggression: 1.15,
    affinity: (p) => (p.bowlingType === 'PACE' && p.bowl >= 78 ? 0.25 : 0) + (p.role === 'BAT' && hitter(p) ? 0.12 : 0),
  },
  {
    id: 'rcb', name: 'Royal Challengers Bengaluru', code: 'RCB', city: 'Bengaluru', venueSlug: 'm-chinnaswamy-stadium', venueName: 'M. Chinnaswamy Stadium', primaryColor: '#DC2626', secondaryColor: '#D4AF37',
    archetype: 'Superstar Fan-Magnet', target: 'High-profile international batters, power hitters',
    rivals: ['kkr', 'csk', 'mi'], wRole: 0.2, wSkill: 0.35, wStar: 0.45, aggression: 1.18,
    affinity: (p) => ((p.role === 'BAT' || p.role === 'WK') && p.bat >= 84 ? 0.28 : 0) - (p.role === 'BOWL' ? 0.08 : 0),
  },
  {
    id: 'kkr', name: 'Kolkata Knight Riders', code: 'KKR', city: 'Kolkata', venueSlug: 'eden-gardens', venueName: 'Eden Gardens', primaryColor: '#6B21A8', secondaryColor: '#EAB308',
    archetype: 'Mystery Spin & Power Merchant', target: 'Caribbean power-hitters, unorthodox spinners',
    rivals: ['rcb', 'mi'], wRole: 0.35, wSkill: 0.4, wStar: 0.25, aggression: 1.02,
    affinity: (p) => (p.country === 'West Indies' ? 0.22 : 0) + (p.role === 'BOWL' && p.bowlingType === 'SPIN' ? 0.2 : 0) + (hitter(p) ? 0.08 : 0),
  },
  {
    id: 'rr', name: 'Rajasthan Royals', code: 'RR', city: 'Jaipur', venueSlug: 'sawai-mansingh-stadium', venueName: 'Sawai Mansingh Stadium', primaryColor: '#EC4899', secondaryColor: '#1E3A8A',
    archetype: 'Moneyball & Youth Scout', target: 'Emerging uncapped sensations, value buys',
    rivals: ['pbks'], wRole: 0.45, wSkill: 0.45, wStar: 0.1, aggression: 0.86,
    affinity: (p) => (young(p) ? 0.3 : 0) - (p.stats.matches >= 180 ? 0.1 : 0),
  },
  {
    id: 'srh', name: 'Sunrisers Hyderabad', code: 'SRH', city: 'Hyderabad', venueSlug: 'rajiv-gandhi-international-stadium', venueName: 'Rajiv Gandhi Intl. Stadium', primaryColor: '#EA580C', secondaryColor: '#111827',
    archetype: 'Ultra-Destructive Blitz', target: 'Extreme strike-rate hitters, express fast bowlers',
    rivals: ['kkr'], wRole: 0.3, wSkill: 0.45, wStar: 0.25, aggression: 1.12,
    affinity: (p) => (hitter(p) ? 0.28 : 0) + (p.bowlingType === 'PACE' && p.role === 'BOWL' ? 0.12 : 0),
  },
  {
    id: 'gt', name: 'Gujarat Titans', code: 'GT', city: 'Ahmedabad', venueSlug: 'narendra-modi-stadium', venueName: 'Narendra Modi Stadium', primaryColor: '#334155', secondaryColor: '#C9A227',
    archetype: 'Balanced Utility Master', target: 'High-synergy all-rounders, clutch pace, anchors',
    rivals: ['mi'], wRole: 0.5, wSkill: 0.4, wStar: 0.1, aggression: 0.98,
    affinity: (p) => (p.role === 'AR' ? 0.2 : 0) + (p.role === 'BAT' && p.stats.strikeRate < 140 && p.bat >= 75 ? 0.1 : 0),
  },
  {
    id: 'lsg', name: 'Lucknow Super Giants', code: 'LSG', city: 'Lucknow', venueSlug: 'ekana-cricket-stadium', venueName: 'Ekana Cricket Stadium', primaryColor: '#0284C7', secondaryColor: '#14B8A6',
    archetype: 'Analytical Asset Maximizer', target: 'Domestic depth, wicketkeeper-batters',
    rivals: ['gt'], wRole: 0.45, wSkill: 0.45, wStar: 0.1, aggression: 0.92,
    affinity: (p) => (p.role === 'WK' ? 0.22 : 0) + (!p.isOverseas ? 0.06 : 0),
  },
  {
    id: 'dc', name: 'Delhi Capitals', code: 'DC', city: 'New Delhi', venueSlug: 'arun-jaitley-stadium', venueName: 'Arun Jaitley Stadium', primaryColor: '#2563EB', secondaryColor: '#EF4444',
    archetype: 'Youth Spark & Attacking Core', target: 'Wicketkeeper captains, domestic pace, youngsters',
    rivals: ['pbks'], wRole: 0.35, wSkill: 0.45, wStar: 0.2, aggression: 1.0,
    affinity: (p) => (p.role === 'WK' && p.bat >= 78 ? 0.2 : 0) + (!p.isOverseas && p.bowlingType === 'PACE' && p.role === 'BOWL' ? 0.15 : 0) + (young(p) ? 0.12 : 0),
  },
  {
    id: 'pbks', name: 'Punjab Kings', code: 'PBKS', city: 'Mullanpur', venueSlug: 'maharaja-yadavindra-singh-stadium', venueName: 'Maharaja Yadavindra Stadium', primaryColor: '#B91C1C', secondaryColor: '#D1D5DB',
    archetype: 'Volatile High-Purse Disruptor', target: 'Late-auction blitzes, overseas all-rounders',
    rivals: ['rr', 'dc'], wRole: 0.3, wSkill: 0.4, wStar: 0.3, aggression: 1.08, lateSurge: true,
    affinity: (p) => (p.isOverseas && p.role === 'AR' ? 0.28 : 0),
  },
];

export const FRANCHISE_BY_ID: Record<string, FranchiseProfile> = Object.fromEntries(FRANCHISES.map((f) => [f.id, f]));
