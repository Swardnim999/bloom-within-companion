export const NOTIFICATION_CATEGORIES = [
  "morning_checkin",
  "hydration",
  "mood_checkin",
  "cycle_awareness",
  "gentle_movement",
  "nourish",
  "journal_reflection",
  "companion_invitation",
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const ALLOWED_NOTIFICATION_ROUTES = [
  "/dashboard",
  "/cycle",
  "/move",
  "/nourish",
  " /journal".trim(),
  "/companion",
] as const;

export type AllowedNotificationRoute =
  | "/dashboard"
  | "/cycle"
  | "/move"
  | "/nourish"
  | "/journal"
  | "/companion";

export interface NotificationTemplate {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  route: AllowedNotificationRoute;
}

/**
 * Discreet Web Push payload delivered to the service worker.
 * Strictly excludes PII, names, period dates, fertility estimates, symptoms, moods, and journal text.
 */
export interface DiscreetPushPayload {
  title: string;
  body: string;
  route: AllowedNotificationRoute;
  tag: string;
  category: NotificationCategory;
}
