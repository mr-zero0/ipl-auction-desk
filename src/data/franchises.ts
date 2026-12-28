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

const neutralAffinity = (): number => 0;

/** All 10 franchises share identical neutral bidding weights, aggression, and zero player/country/rivalry bias. */
const NEUTRAL_AI = {
  archetype: 'Equal-Rules AI',
  target: 'Pure squad need & value · zero bias',
  rivals: [] as string[],
  wRole: 0.4,
  wSkill: 0.4,
  wStar: 0.2,
  aggression: 1.0,
  affinity: neutralAffinity,
};

export const FRANCHISES: FranchiseProfile[] = [
  {
    id: 'csk', name: 'Chennai Super Kings', code: 'CSK', city: 'Chennai', venueSlug: 'ma-chidambaram-stadium', venueName: 'M. A. Chidambaram Stadium', primaryColor: '#FACC15', secondaryColor: '#1E3A8A',
    ...NEUTRAL_AI,
  },
  {
    id: 'mi', name: 'Mumbai Indians', code: 'MI', city: 'Mumbai', venueSlug: 'wankhede-stadium', venueName: 'Wankhede Stadium', primaryColor: '#1D4ED8', secondaryColor: '#D4AF37',
    ...NEUTRAL_AI,
  },
  {
    id: 'rcb', name: 'Royal Challengers Bengaluru', code: 'RCB', city: 'Bengaluru', venueSlug: 'm-chinnaswamy-stadium', venueName: 'M. Chinnaswamy Stadium', primaryColor: '#DC2626', secondaryColor: '#D4AF37',
    ...NEUTRAL_AI,
  },
  {
    id: 'kkr', name: 'Kolkata Knight Riders', code: 'KKR', city: 'Kolkata', venueSlug: 'eden-gardens', venueName: 'Eden Gardens', primaryColor: '#6B21A8', secondaryColor: '#EAB308',
    ...NEUTRAL_AI,
  },
  {
    id: 'rr', name: 'Rajasthan Royals', code: 'RR', city: 'Jaipur', venueSlug: 'sawai-mansingh-stadium', venueName: 'Sawai Mansingh Stadium', primaryColor: '#EC4899', secondaryColor: '#1E3A8A',
    ...NEUTRAL_AI,
  },
  {
    id: 'srh', name: 'Sunrisers Hyderabad', code: 'SRH', city: 'Hyderabad', venueSlug: 'rajiv-gandhi-international-stadium', venueName: 'Rajiv Gandhi Intl. Stadium', primaryColor: '#EA580C', secondaryColor: '#111827',
    ...NEUTRAL_AI,
  },
  {
    id: 'gt', name: 'Gujarat Titans', code: 'GT', city: 'Ahmedabad', venueSlug: 'narendra-modi-stadium', venueName: 'Narendra Modi Stadium', primaryColor: '#334155', secondaryColor: '#C9A227',
    ...NEUTRAL_AI,
  },
  {
    id: 'lsg', name: 'Lucknow Super Giants', code: 'LSG', city: 'Lucknow', venueSlug: 'ekana-cricket-stadium', venueName: 'Ekana Cricket Stadium', primaryColor: '#0284C7', secondaryColor: '#14B8A6',
    ...NEUTRAL_AI,
  },
  {
    id: 'dc', name: 'Delhi Capitals', code: 'DC', city: 'New Delhi', venueSlug: 'arun-jaitley-stadium', venueName: 'Arun Jaitley Stadium', primaryColor: '#2563EB', secondaryColor: '#EF4444',
    ...NEUTRAL_AI,
  },
  {
    id: 'pbks', name: 'Punjab Kings', code: 'PBKS', city: 'Mullanpur', venueSlug: 'maharaja-yadavindra-singh-stadium', venueName: 'Maharaja Yadavindra Stadium', primaryColor: '#B91C1C', secondaryColor: '#D1D5DB',
    ...NEUTRAL_AI,
  },
];

export const FRANCHISE_BY_ID: Record<string, FranchiseProfile> = Object.fromEntries(FRANCHISES.map((f) => [f.id, f]));
