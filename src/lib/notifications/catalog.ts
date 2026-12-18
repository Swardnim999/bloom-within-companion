import type { NotificationCategory, NotificationTemplate } from "./types";

/**
 * Curated, discreet notification catalog for Bloom Within.
 *
 * Privacy & tone invariants:
 * - Zero personal names, period dates, fertility estimates, symptoms, moods, or journal text.
 * - Zero guilt, pressure, compulsory hydration targets, or medical claims.
 */
export const NOTIFICATION_CATALOG: readonly NotificationTemplate[] = Object.freeze([
  // Morning wellness check-ins
  {
    id: "morning-1",
    category: "morning_checkin",
    title: "Bloom Within",
    body: "A quiet moment to check in with yourself as the day begins.",
    route: "/dashboard",
  },
  {
    id: "morning-2",
    category: "morning_checkin",
    title: "Bloom Within",
    body: "Good morning. Take a soft breath and see what feels supportive today.",
    route: "/dashboard",
  },
  {
    id: "morning-3",
    category: "morning_checkin",
    title: "Bloom Within",
    body: "Whenever you're ready, your daily space is open for a gentle check-in.",
    route: "/dashboard",
  },

  // Hydration (never mentions compulsory quantities)
  {
    id: "hydration-1",
    category: "hydration",
    title: "Bloom Within",
    body: "A gentle pause for a sip of water when you have a moment.",
    route: "/dashboard",
  },
  {
    id: "hydration-2",
    category: "hydration",
    title: "Bloom Within",
    body: "Checking in on your afternoon — a glass of water might feel refreshing.",
    route: "/dashboard",
  },
  {
    id: "hydration-3",
    category: "hydration",
    title: "Bloom Within",
    body: "A small, steady pause for hydration whenever it suits your day.",
    route: "/dashboard",
  },

  // Mood check-ins
  {
    id: "mood-1",
    category: "mood_checkin",
    title: "Bloom Within",
    body: "How is your energy feeling right now? You can note it in a tap.",
    route: "/dashboard",
  },
  {
    id: "mood-2",
    category: "mood_checkin",
    title: "Bloom Within",
    body: "A soft moment to notice how your mind and body feel today.",
    route: "/dashboard",
  },
  {
    id: "mood-3",
    category: "mood_checkin",
    title: "Bloom Within",
    body: "Whatever kind of day it's been, there's space to check in gently.",
    route: "/dashboard",
  },

  // Cycle awareness (strictly generic wording, opens /cycle)
  {
    id: "cycle-1",
    category: "cycle_awareness",
    title: "Bloom Within",
    body: "A gentle note to check your cycle overview whenever you have a moment.",
    route: "/cycle",
  },
  {
    id: "cycle-2",
    category: "cycle_awareness",
    title: "Bloom Within",
    body: "Your cycle space is ready if you'd like to review or update today.",
    route: "/cycle",
  },
  {
    id: "cycle-3",
    category: "cycle_awareness",
    title: "Bloom Within",
    body: "Take a quiet look at your cycle view whenever it feels helpful.",
    route: "/cycle",
  },

  // Gentle movement
  {
    id: "move-1",
    category: "gentle_movement",
    title: "Bloom Within",
    body: "A few minutes of gentle movement is waiting whenever your body wants a stretch.",
    route: "/move",
  },
  {
    id: "move-2",
    category: "gentle_movement",
    title: "Bloom Within",
    body: "Ready for a slow, restorative pause? Explore a short Move & Flow session.",
    route: "/move",
  },
  {
    id: "move-3",
    category: "gentle_movement",
    title: "Bloom Within",
    body: "A calm stretch can wait for your pace — Move & Flow is here if you'd like.",
    route: "/move",
  },

  // Nourish
  {
    id: "nourish-1",
    category: "nourish",
    title: "Bloom Within",
    body: "Looking for simple meal inspiration? Your Nourish ideas are ready.",
    route: "/nourish",
  },
  {
    id: "nourish-2",
    category: "nourish",
    title: "Bloom Within",
    body: "A gentle reminder to explore nourishing meal ideas that fit your day.",
    route: "/nourish",
  },
  {
    id: "nourish-3",
    category: "nourish",
    title: "Bloom Within",
    body: "Whenever you're planning a meal, Nourish has calm ideas tailored to you.",
    route: "/nourish",
  },

  // Journal reflection
  {
    id: "journal-1",
    category: "journal_reflection",
    title: "Bloom Within",
    body: "A quiet moment to put a few thoughts down in your journal, if you'd like.",
    route: "/journal",
  },
  {
    id: "journal-2",
    category: "journal_reflection",
    title: "Bloom Within",
    body: "As the day winds down, your private journal is here for anything on your mind.",
    route: "/journal",
  },
  {
    id: "journal-3",
    category: "journal_reflection",
    title: "Bloom Within",
    body: "No need for long pages — even a single sentence in your journal is plenty.",
    route: "/journal",
  },

  // Bloom Companion invitations
  {
    id: "companion-1",
    category: "companion_invitation",
    title: "Bloom Within",
    body: "If you'd like to talk something through, your Bloom Companion is here.",
    route: "/companion",
  },
  {
    id: "companion-2",
    category: "companion_invitation",
    title: "Bloom Within",
    body: "Take a quiet minute to reflect with Bloom Companion whenever it feels helpful.",
    route: "/companion",
  },
  {
    id: "companion-3",
    category: "companion_invitation",
    title: "Bloom Within",
    body: "A supportive space to unwind or reflect is open in Bloom Companion.",
    route: "/companion",
  },
]);

function hashDateKey(dateKey: string): number {
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Selects a varied, non-repeating supportive notification template for a category and local date.
 */
export function selectNotificationTemplate(
  category: NotificationCategory,
  localDateKey: string,
  recentMessageIds: readonly string[] = [],
): NotificationTemplate {
  const candidates = NOTIFICATION_CATALOG.filter((t) => t.category === category);
  const recentSet = new Set(recentMessageIds);
  const fresh = candidates.filter((c) => !recentSet.has(c.id));
  const pool = fresh.length > 0 ? fresh : candidates;
  const idx = hashDateKey(`${localDateKey}:${category}`) % pool.length;
  return pool[idx] ?? candidates[0];
}
