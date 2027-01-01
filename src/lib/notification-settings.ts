import { supabase } from "@/lib/supabase";

export type NotificationAudience = "admin" | "member";

const DEFAULTS = {
  admin: {
    enabled: true, messages: true, submissions: true, support: true,
    store: true, moderation: true, reports: true, security: true,
  },
  members: {
    enabled: true, messages: true, submissions: true, payments: true,
    support: true, store: true, community: true, security: true,
  },
  updatedAt: null as string | null,
};

export type NotificationSettings = typeof DEFAULTS;
const SECTION = "mux:notification_push_settings:v1";

type StoredSettings = {
  admin?: Record<string, unknown>;
  members?: Record<string, unknown>;
  updatedAt?: unknown;
};

function normalize(input: unknown): NotificationSettings {
  const data = input && typeof input === "object" ? input as StoredSettings : {};
  const group = <T extends Record<string, boolean>>(source: Record<string, unknown> | undefined, defaults: T): T => {
    const result = { ...defaults };
    for (const key of Object.keys(defaults) as Array<keyof T>) {
      if (typeof source?.[String(key)] === "boolean") result[key] = source[String(key)] as T[keyof T];
    }
    return result;
  };
  return {
    admin: group(data.admin, DEFAULTS.admin),
    members: group(data.members, DEFAULTS.members),
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : null,
  };
}

let cached: { value: NotificationSettings; expiresAt: number } | null = null;
const CACHE_MS = 10_000;

/** Read global device-alert policy from the existing server-only settings KV. */
export async function getNotificationSettings(force = false): Promise<NotificationSettings> {
  if (!force && cached && cached.expiresAt > Date.now()) return cached.value;
  try {
    const { data, error } = await supabase
      .from("settings_versions")
      .select("version_data")
      .eq("section", SECTION)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const value = normalize(data?.version_data);
    cached = { value, expiresAt: Date.now() + CACHE_MS };
    return value;
  } catch (error) {
    // Fail open: a settings-store outage must never silently suppress important alerts.
    console.warn("[notification-settings] read failed; using default-on policy:", error instanceof Error ? error.message : "unknown error");
    return { admin: { ...DEFAULTS.admin }, members: { ...DEFAULTS.members }, updatedAt: null };
  }
}

/** Save policy in the existing KV table; no schema change and no history rows touched. */
export async function saveNotificationSettings(input: unknown): Promise<NotificationSettings> {
  const next = normalize(input);
  const { data: existing, error: readError } = await supabase
    .from("settings_versions")
    .select("id")
    .eq("section", SECTION)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (readError) throw new Error(readError.message);

  const payload = {
    version_data: { admin: next.admin, members: next.members, updatedAt: new Date().toISOString() },
    notes: "Muxamil global admin/member push notification preferences",
  };
  const write = existing?.id
    ? await supabase.from("settings_versions").update(payload).eq("id", existing.id)
    : await supabase.from("settings_versions").insert({ section: SECTION, ...payload });
  if (write.error) throw new Error(write.error.message);

  cached = null;
  return getNotificationSettings(true);
}

function categoryFor(audience: NotificationAudience, type: string): string | null {
  const t = type.toLowerCase();
  if (audience === "admin") {
    if (["message", "dm", "admin_message", "user_message"].includes(t)) return "messages";
    if (["admin_new_submission", "admin_payment_details", "overdue"].includes(t)) return "submissions";
    if (t === "contact" || t === "ai_reply") return "support";
    if (t === "store-order" || t === "store-payment") return "store";
    if (t === "community_post") return "moderation";
    if (t === "report" || t === "store-report") return "reports";
    if (["security", "verification", "unverification", "block", "unblock", "restriction"].includes(t)) return "security";
    return null;
  }

  if (["message", "dm", "admin_reply", "admin_message", "user_message"].includes(t)) return "messages";
  if (["submission_received", "status_under_review", "status_approved", "status_rejected", "status_action_required", "gmail_entry_review", "eligible_adjusted"].includes(t)) return "submissions";
  if (["payment_details_saved", "status_payment_processing", "payment_processing", "payment_partial", "payment_completed", "payment_failed", "payment_reversed", "receipt_available"].includes(t)) return "payments";
  if (t === "contact_reply" || t === "member_note" || t === "contact" || t === "ai_reply") return "support";
  if (["store-order", "store-payment-approved", "store-payment-rejected"].includes(t)) return "store";
  if (t === "community_approved" || t === "community_rejected") return "community";
  if (["account", "security", "verification", "unverification", "block", "unblock", "restriction"].includes(t)) return "security";
  return null;
}

/** Whether a global audience/category switch allows this event's device push. */
export async function notificationPushEnabled(audience: NotificationAudience, type: string): Promise<boolean> {
  const category = categoryFor(audience, type);
  if (!category) return true;
  const settings = await getNotificationSettings();
  const group = audience === "admin" ? settings.admin : settings.members;
  return group.enabled && group[category as keyof typeof group] === true;
}
