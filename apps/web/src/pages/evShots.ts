/**
 * EV car photography for the auth page (Unsplash, hot-linked with fallback gradient).
 * Picks chosen to look great cropped: charging at night, green EV, white Tesla on road, driving shot.
 */
export const EV_SHOTS = [
  {
    src: 'https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=1400&q=80',
    caption: 'Overnight charging, done by morning',
  },
  {
    src: 'https://images.unsplash.com/photo-1549317661-bd32c8ce0db2?auto=format&fit=crop&w=1400&q=80',
    caption: 'Your perfect car deserves a perfect charge',
  },
  {
    src: 'https://images.unsplash.com/photo-1617788138017-80ad40651399?auto=format&fit=crop&w=1400&q=80',
    caption: 'Plug in at home. Roam anywhere.',
  },
  {
    src: 'https://images.unsplash.com/photo-1502877338535-766e1452684a?auto=format&fit=crop&w=1400&q=80',
    caption: 'Every road trip, fully charged',
  },
] as const;

export const HERO_STATS = [
  { label: '4', text: 'types of connectors shared' },
  { label: '22 min', text: 'average fast-charge stop' },
  { label: '24/7', text: 'host-controlled availability' },
];
