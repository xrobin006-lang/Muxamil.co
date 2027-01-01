import { NextRequest } from "next/server";
import { ok, guard, errors, fail } from "@/lib/api-helpers";
import { requireAdmin } from "@/lib/auth";
import { auditLog } from "@/lib/realtime";
import { getNotificationSettings, saveNotificationSettings } from "@/lib/notification-settings";

export async function GET() {
  return guard(async () => {
    const admin = await requireAdmin();
    if (!admin) return errors.notFound();
    return ok({ settings: await getNotificationSettings(true) });
  });
}

export async function PUT(req: NextRequest) {
  return guard(async () => {
    const admin = await requireAdmin();
    if (!admin) return errors.notFound();
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || !body.settings || typeof body.settings !== "object") {
      return fail("Invalid notification settings.", 400);
    }
    const settings = await saveNotificationSettings(body.settings);
    await auditLog({
      actorId: admin.id,
      action: "notification.settings.updated",
      targetType: "settings",
      targetId: "global-push-alerts",
      metadata: { admin: settings.admin, members: settings.members },
    });
    return ok({ settings });
  });
}
