/**
 * Lightweight RAG concierge — retrieval over a curated knowledge base
 * describing how EV Station works, with grief handling that escalates to a
 * real support ticket when the user is reporting a problem.
 */

export type KbDoc = {
  id: string;
  tags: string[];
  question: string;
  answer: string;
};

export const KB: KbDoc[] = [
  {
    id: 'payments-overview',
    tags: ['payment', 'payments', 'pay', 'billing', 'price', 'pricing', 'cost', 'charge', 'money', 'rupee', 'paise', 'per kwh', 'per_hour', 'fixed', 'free'],
    question: 'How do payments work on EV Station?',
    answer:
      'Payments are designed to be transparent and stay out of the frontend. Chargers are priced in one of four models: <strong>per kWh</strong>, <strong>per hour</strong>, a <strong>fixed session fee</strong>, or <strong>free</strong>. Prices are stored server-side in paise (₹1 = 100 paise) so nothing is guessed in the browser. In this preview build, billing is intentionally disabled — bookings confirm without charging, and the payment provider only enables once server-side verification is live. When it goes live, the provider reference is stored on the booking and hosts never see your card details.',
  },
  {
    id: 'payments-refund',
    tags: ['refund', 'cancel', 'cancellation', 'money back', 'charged twice', 'double'],
    question: 'What happens if I cancel or need a refund?',
    answer:
      'Cancellation follows server-side policy: a booking can be cancelled by the driver or the host, and the status flips to <code>cancelled</code> with a cancellation reason stored on the booking row. Once real billing is enabled, cancellations inside the free window refund automatically through the payment provider, and the booking keeps its <code>provider_payment_reference</code> so the money always maps to the exact session.',
  },
  {
    id: 'hosting-list',
    tags: ['list', 'listing', 'host', 'hosting', 'add charger', 'publish', 'earn', 'income', 'share my charger', 'setup', 'set up'],
    question: 'How do I list my charger?',
    answer:
      'Any signed-in account can publish — your first listing makes you a host automatically. The flow is 6 steps: <strong>1</strong> name & description, <strong>2</strong> charger category (home wall box, commercial AC, DC fast), <strong>3</strong> connectors + power in kW, <strong>4</strong> precise location — search a building-level address (e.g. "BPTP Park Floors 1, Sector 77") then click the map to nudge the pin onto your parking spot, <strong>5</strong> price, <strong>6</strong> weekly schedule. Publishing puts the pin on the live map instantly; public verification runs in the background.',
  },
  {
    id: 'hosting-pin',
    tags: ['pin', 'location', 'address', 'map', 'coordinates', 'precise', 'flat', 'sector', 'navigate', 'drivers find'],
    question: 'How precise is my charger location?',
    answer:
      'Very precise — drivers navigate to your exact coordinates. The search understands building names and glued spellings ("bptp parkfloor 1" → BPTP Park Floors-1), and when several places match you get a picker to choose the exact one. Door/flat numbers (like Z-102) never exist in map databases, so put them in the Address text and drop the pin on the parking spot — the map pin is what GPS navigation follows with turn-by-turn directions and live rerouting.',
  },
  {
    id: 'hosting-schedule',
    tags: ['schedule', 'hours', 'availability', 'open', 'time', 'days'],
    question: 'Can I control when my charger is available?',
    answer:
      'Yes. The schedule step lets you switch each weekday on or off with start/end times, or flip on "Open 24 hours" once and the whole week follows. The booking engine checks the schedule server-side — requests outside your availability are rejected with a clear message before they ever reach you.',
  },
  {
    id: 'booking-flow',
    tags: ['book', 'booking', 'reserve', 'session', 'request', 'approve', 'confirm'],
    question: 'How does booking a charger work?',
    answer:
      'Pick a charger on <strong>Find chargers</strong>, open it, and request a session with start/end times and an estimated kWh. The booking starts in a review state — the host approves or rejects from their incoming requests. Hosts can set a minimum/maximum session length and a booking lead time; the engine also blocks overlapping requests and blocked dates, so double-bookings cannot happen.',
  },
  {
    id: 'booking-status',
    tags: ['status', 'requested', 'awaiting', 'confirmed', 'rejected', 'cancelled', 'completed', 'active'],
    question: 'What do the booking statuses mean?',
    answer:
      '<strong>requested / awaiting_host_approval</strong> — waiting on the host. <strong>confirmed</strong> — approved, you are set. <strong>active</strong> — the session is happening. <strong>completed</strong> — finished fine. <strong>cancelled</strong> — withdrawn by either side with a stored reason. <strong>rejected</strong> — the host declined. You can follow all of it on the <strong>dashboard</strong>.',
  },
  {
    id: 'navigation',
    tags: ['navigate', 'navigation', 'directions', 'route', 'gps', 'turn by turn', 'reroute', 'lost'],
    question: 'How does turn-by-turn navigation work?',
    answer:
      'Every event listing has a "Navigate" action. It starts live GPS tracking and gives Google-Maps-style guidance: real-time positioning, auto-advancing instructions ("Turn left in 20 m"), and automatic rerouting if you drift more than 60 m off the road. It announces arrival when you are within ~60 m of the pin — no manual "next step" clicking needed.',
  },
  {
    id: 'live-stations',
    tags: ['live', 'stations', 'nearby', 'refresh', 'osm', 'open charge map', 'find'],
    question: 'Where do live stations come from?',
    answer:
      'The map merges three live sources: <strong>community listings</strong> from EV Station hosts, <strong>Open Charge Map</strong> (a global public database), and <strong>OpenStreetMap</strong> via Overpass. Duplicates detected within ~50 m are merged, and the results list shows a "Live OSM" badge for stations that are not host listings yet. The refresh button beside the heading re-queries everything on demand.',
  },
  {
    id: 'account-page',
    tags: ['account', 'my account', 'profile', 'history', 'previous', 'bookings list', 'recommendation'],
    question: 'What is on the dashboard?',
    answer:
      'Everything about you in one place: your profile and role, your <strong>charging history</strong> (driver bookings), <strong>host requests</strong> you can approve or reject, charger recommendation cards, and the <strong>support concierge</strong> chat that can file a real ticket on your behalf. It replaces the old plain dashboard.',
  },
  {
    id: 'password-reset',
    tags: ['password', 'reset', 'otp', 'code', 'email', 'forgot', 'login problem', 'cant sign in'],
    question: 'How do password reset codes arrive?',
    answer:
      'Request a reset from "Forgot password?" on the sign-in page. A 6-digit code is generated server-side (never stored in plain text) and emailed to your registered address. It is valid for <strong>10 minutes</strong>, single-use, and any newer request instantly invalidates older codes. Codes are hashed before storage, exactly like passwords.',
  },
  {
    id: 'smtp-app-password',
    tags: ['not receiving', 'no email', 'email not', 'otp not', 'code not', 'gmail', 'smtp', 'app password', 'delivery failed', 'inbox'],
    question: 'Not receiving the OTP email?',
    answer:
      'Real email delivery needs a <strong>Gmail App Password</strong>. Your Google account has 2-Step Verification, so Gmail refuses normal passwords for SMTP with error 534-5.7.9. Fix: Google Account → Security → 2-Step Verification → <strong>App passwords</strong> → create one for "Mail", then put the 16-character code in <code>.env</code> as <code>SMTP_PASSWORD</code>. Until then the preview build shows the code on screen and the concierge cannot email you indirectly either.',
  },
  {
    id: 'verification',
    tags: ['verification', 'verified', 'pending', 'pending_verification', 'approve listing', 'trust'],
    question: 'Why does my listing say "pending verification"?',
    answer:
      'New listings start as <code>pending_verification</code>. They are visible to you immediately and appear on the map, while public status goes live after verification. This keeps the marketplace trustworthy — previews confirm the pin, price and schedule are right before strangers book them.',
  },
  {
    id: 'roles',
    tags: ['role', 'driver', 'host', 'admin', 'host access', 'permission'],
    question: 'Driver vs host — what can each do?',
    answer:
      'A <strong>driver</strong> finds chargers, books sessions and navigates. A <strong>host</strong> additionally lists chargers and manages incoming bookings. You do not need to choose: any account can book, and publishing your first charger automatically promotes you to host — no approval, no waiting.',
  },
  {
    id: 'safety-privacy',
    tags: ['safe', 'safety', 'privacy', 'data', 'jwt', 'bcrypt', 'secure'],
    question: 'How is my data protected?',
    answer:
      'Passwords are <strong>bcrypt-hashed</strong> server-side — the frontend never stores or sees them. Sessions use signed JWTs. Reset codes are hashed too. Exact charger coordinates are only shared with drivers you accept, and every session keeps an audit trail (requests, approvals, cancellations with reasons).',
  },
  {
    id: 'complaints',
    tags: ['complaint', 'broken', 'not working', 'issue', 'problem', 'rude', 'damaged', 'fault', 'support', 'help', 'ticket'],
    question: 'How do I report a problem?',
    answer:
      'Tell me what happened in the chat — if you are describing a problem (a broken charger, a rude host, a billing concern), the concierge can open a <strong>support ticket</strong> attached to your account with the right category, and the team follows up by email. Everything you have already typed is sent along with it.',
  },
];

const CATEGORY_HINTS: Array<{ category: string; label: string; match: string[] }> = [
  { category: 'fault', label: 'Complaint (charger/host issue)', match: ['complaint', 'broken', 'not working', 'rude', 'damaged', 'fault', 'angry', 'unacceptable', 'bad'] },
  { category: 'payment', label: 'Billing / payment concern', match: ['payment', 'billing', 'refund', 'charged', 'money', 'overcharge'] },
  { category: 'other', label: 'General issue', match: [] },
];

export type RagResult = {
  html: string;
  question?: string;
  complaintIntent: boolean;
};

export function answerQuery(query: string): RagResult {
  const raw = query.trim();
  if (!raw) {
    return { html: 'Ask me anything about EV Station — payments, hosting a charger, bookings, passwords or reporting a problem.', complaintIntent: false };
  }
  const lower = raw.toLowerCase();

  const complaintIntent =
    /(complain|broken|not work|doesn.?t work|not functioning|rude|damaged|smelled|stopped|issue with|problem with|scam|fraud|stole|overcharg(c|k)e)/.test(lower);

  const tokenize = (text: string) =>
    text.toLowerCase().replace(/[^a-z0-9\s'-]/g, ' ').split(/\s+/).filter((w) => w.length > 2);

  const words = tokenize(lower);
  let best: { doc: KbDoc; score: number } | null = null;
  for (const doc of KB) {
    let score = 0;
    for (const word of words) {
      if (tokenize(doc.question).includes(word)) score += 3;
      if (tokenize(doc.question).some((token) => token.startsWith(word.slice(0, 5)))) score += 1;
      for (const tag of doc.tags) {
        if (tag === word) score += 4;
        else if (word.length > 3 && (tag.startsWith(word) || word.startsWith(tag))) score += 2;
      }
    }
    // Whole-phrase matches deserve the top answer
    if (lower.length > 8 && (doc.question.toLowerCase().includes(lower) || doc.answer.toLowerCase().includes(lower))) score += 6;
    // A detected complaint should retrieve the report-a-problem doc, not an unrelated top scorer
    if (complaintIntent && doc.id === 'complaints') score += 12;
    if (!best || score > best.score) best = { doc, score };
  }

  if (!best || best.score === 0) {
    return {
      html:
        "I can help with: <strong>payments & pricing</strong>, <strong>listing your charger</strong>, <strong>booking & statuses</strong>, <strong>navigation</strong>, <strong>password reset codes</strong>, <strong>verification</strong> — or <strong>reporting a problem</strong>. Try tapping one of the suggestions below, or describe your issue in your own words and I'll open a support ticket for you.",
      complaintIntent,
    };
  }

  const answerPrefix = complaintIntent
    ? "Sorry about that — that shouldn't happen. Here's the relevant information first: "
    : '';
  return { html: `${answerPrefix}${best.doc.answer}`, question: best.doc.question, complaintIntent };
}

export const SUGGESTED_QUESTIONS = [
  'How do payments work?',
  'How do I list my charger?',
  'What do booking statuses mean?',
  'Not receiving the OTP email',
  'How precise is my charger location?',
  'How do cancellations and refunds work?',
];

export function guessCategory(text: string): string {
  const lower = text.toLowerCase();
  for (const hint of CATEGORY_HINTS) {
    if (hint.match.some((m) => lower.includes(m))) return hint.category;
  }
  return 'other';
}
