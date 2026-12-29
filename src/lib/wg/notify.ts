// In-app notifications and administrator audit logging.

import { db } from "@/lib/wg/db";
import type { User } from "@/generated/wg-prisma";
import { sendPushToUser } from "@/lib/push";
import { after } from "next/server";

function workGuidelinePushUrl(link: string): string {
  // Work Hub links are hash-router paths, not external URLs. Preserve only
  // that same-origin form so a malformed DB value cannot redirect push clicks.
  return link.startsWith("#/") ? `/work-guideline${link}` : "/work-guideline#/notifications";
}

export async function notifyUser(
  userId: string,
  type: string,
  title: string,
  message: string,
  link = "",
): Promise<void> {
  const notification = await db.notification.create({
    data: { userId, type, title, message, link },
    select: { id: true, user: { select: { supabaseUserId: true } } },
  });
  if (notification.user.supabaseUserId) {
    // Persist the in-app notification first; Web Push is non-critical and
    // should not hold the user's request open while providers respond.
    after(async () => {
      await sendPushToUser(notification.user.supabaseUserId!, {
        title: `Muxamil Work Hub · ${title}`,
        body: message,
        url: workGuidelinePushUrl(link),
        tag: `wg-${notification.id}`,
      });
    });
  }
}

export async function notifyAdmins(
  type: string,
  title: string,
  message: string,
  link = "",
): Promise<void> {
  const admins = await db.user.findMany({
    where: { role: "ADMIN" },
    select: { id: true, supabaseUserId: true },
  });
  await Promise.all(admins.map(async (admin) => {
    const notification = await db.notification.create({
      data: { userId: admin.id, type, title, message, link },
      select: { id: true },
    });
    // wg_users.supabaseUserId is the same authenticated Muxamil profile ID
    // used by the shared push-subscription store. Never key push by the local
    // Work Hub cuid (it is intentionally not the global account identifier).
    if (admin.supabaseUserId) {
      after(async () => {
        await sendPushToUser(admin.supabaseUserId!, {
          title: `Muxamil Work Hub · ${title}`,
          body: message,
          url: workGuidelinePushUrl(link),
          tag: `wg-${notification.id}`,
        });
      });
    }
  }));
}

export async function logAudit(
  admin: User,
  action: string,
  targetType = "",
  targetId = "",
  details = "",
): Promise<void> {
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
}
