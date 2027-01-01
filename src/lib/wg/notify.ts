// Work Hub in-app notifications + high-priority device push delivery.
// Push subscriptions are owned by the shared Muxamil identity (Supabase uid),
// while Work Hub notifications are stored against wg_users.id.

import { db } from "@/lib/wg/db";
import { sendPushToUser } from "@/lib/push";
import { fetchProfileByEmail } from "@/lib/supabase";
import type { User } from "@/generated/wg-prisma";
import { notificationPushEnabled } from "@/lib/notification-settings";

const ADMIN_PUSH_TYPES = new Set([
  // Initial card/Gmail submissions matter to admins even while the member
  // still needs to complete payout details; the later ready-for-review event
  // is a separate actionable transition and receives its own alert.
  "ADMIN_NEW_SUBMISSION",
  "ADMIN_PAYMENT_DETAILS",
  "CONTACT",
  "OVERDUE",
]);

const MEMBER_PUSH_TYPES = new Set([
  // Acknowledgements that confirm a submitted request was received and is moving
  // into the review workflow are important to the member waiting on a decision.
  "SUBMISSION_RECEIVED",
  "PAYMENT_DETAILS_SAVED",
  "ACCOUNT",
  "CONTACT_REPLY",
  "STATUS_UNDER_REVIEW",
  "STATUS_APPROVED",
  "STATUS_REJECTED",
  "STATUS_ACTION_REQUIRED",
  "STATUS_PAYMENT_PROCESSING",
  "GMAIL_ENTRY_REVIEW",
  "ELIGIBLE_ADJUSTED",
  "MEMBER_NOTE",
  "PAYMENT_PROCESSING",
  "PAYMENT_PARTIAL",
  "PAYMENT_COMPLETED",
  "PAYMENT_FAILED",
  "PAYMENT_REVERSED",
  "RECEIPT_AVAILABLE",
]);

/** Work Hub hash-router links must be rooted at /work-guideline for SW clicks. */
function workHubPushUrl(link: string): string {
  if (!link) return "/work-guideline#/notifications";
  if (link.startsWith("#/")) return `/work-guideline${link}`;
  if (link.startsWith("/work-guideline#")) return link;
  if (link.startsWith("/")) return link;
  return "/work-guideline#/notifications";
}

/** Resolve the shared Muxamil identity for a legacy Work Hub row.
 * New sessions link supabaseUserId in ensureLocalUser(), but older rows may
 * predate that link. Recover by the unique normalized account email and persist
 * the mapping so member-side notifications can reach the correct device. */
async function resolveWorkHubPushIdentity(userId: string): Promise<string | null> {
  const local = await db.user.findUnique({
    where: { id: userId },
    select: { supabaseUserId: true, email: true },
  });
  if (!local) return null;
  if (local.supabaseUserId) return local.supabaseUserId;

  const profile = await fetchProfileByEmail(local.email);
  if (!profile?.id) return null;
  await db.user.update({ where: { id: userId }, data: { supabaseUserId: profile.id } });
  console.info('[work-guideline-notify] repaired legacy account-to-device identity link');
  return profile.id;
}

async function sendWorkHubPush(
  supabaseUserId: string | null,
  title: string,
  message: string,
  link: string,
  tag: string,
): Promise<void> {
  if (!supabaseUserId) return;
  await sendPushToUser(supabaseUserId, {
    title: `Muxamil Work Hub · ${title}`,
    body: message,
    url: workHubPushUrl(link),
    tag,
  });
}

/** Dispatch the device alert for an in-app notification that was committed
 * inside a larger transaction (e.g. payment ledger + notification atomicity).
 * Keeping this separate avoids writing a duplicate notification row. */
export async function pushExistingMemberNotification(
  userId: string,
  notificationId: string,
  type: string,
  title: string,
  message: string,
  link = "",
): Promise<void> {
  if (!MEMBER_PUSH_TYPES.has(type) || !(await notificationPushEnabled("member", type))) return;
  try {
    const supabaseUserId = await resolveWorkHubPushIdentity(userId);
    if (!supabaseUserId) {
      console.warn('[work-guideline-notify] member has no linked Muxamil identity; push skipped');
      return;
    }
    await sendWorkHubPush(
      supabaseUserId,
      title,
      message,
      link,
      `wg:${notificationId}`,
    );
  } catch (error) {
    // A committed payment/notification must remain successful if push delivery
    // is temporarily unavailable.
    console.error("[work-guideline-notify] existing member push failed:", error);
  }
}

export async function notifyUser(
  userId: string,
  type: string,
  title: string,
  message: string,
  link = "",
): Promise<void> {
  try {
    const notification = await db.notification.create({
      data: { userId, type, title, message, link },
      select: { id: true },
    });

    if (MEMBER_PUSH_TYPES.has(type) && await notificationPushEnabled("member", type)) {
      const supabaseUserId = await resolveWorkHubPushIdentity(userId);
      if (!supabaseUserId) {
        console.warn('[work-guideline-notify] member has no linked Muxamil identity; push skipped');
        return;
      }
      await sendWorkHubPush(supabaseUserId, title, message, link, `wg:${notification.id}`);
    }
  } catch (error) {
    // The business action (submission/status/payment) has already committed.
    // A notification outage must never turn that successful action into a 500
    // and prompt the member to submit it again.
    console.error("[work-guideline-notify] member notification failed:", error);
  }
}

export async function notifyAdmins(
  type: string,
  title: string,
  message: string,
  link = "",
): Promise<void> {
  try {
    const admins = await db.user.findMany({
      where: { role: "ADMIN" },
      select: { id: true, supabaseUserId: true },
    });
    const results = await Promise.allSettled(
      admins.map(async (admin) => {
        const notification = await db.notification.create({
          data: { userId: admin.id, type, title, message, link },
          select: { id: true },
        });
        if (ADMIN_PUSH_TYPES.has(type) && await notificationPushEnabled("admin", type)) {
          const supabaseUserId = admin.supabaseUserId ?? await resolveWorkHubPushIdentity(admin.id);
          if (!supabaseUserId) {
            console.warn('[work-guideline-notify] admin has no linked Muxamil identity; push skipped');
            return;
          }
          await sendWorkHubPush(supabaseUserId, title, message, link, `wg:${notification.id}`);
        }
      }),
    );
    for (const result of results) {
      if (result.status === "rejected") {
        console.error("[work-guideline-notify] admin notification failed:", result.reason);
      }
    }
  } catch (error) {
    // Best-effort side effect: do not fail the already-saved submission.
    console.error("[work-guideline-notify] admin notification fan-out failed:", error);
  }
}

export async function logAudit(
  admin: User,
  action: string,
  targetType = "",
  targetId = "",
  details = "",
): Promise<void> {
  try {
    await db.adminAuditLog.create({
      data: {
        adminId: admin.id,
        adminName: admin.name,
        action,
        targetType,
        targetId,
        details: details.slice(0, 2000),
      },
    });
  } catch (error) {
    // The main admin action may already be committed. An audit side-write
    // outage is logged for operators but must not return a misleading 500 or
    // invite a duplicate payment/submission when the admin retries.
    console.error("[work-guideline-audit] audit write failed:", error);
  }
}
