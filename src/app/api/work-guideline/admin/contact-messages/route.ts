import { NextRequest } from "next/server";
import { db } from "@/lib/wg/db";
import { ApiError, handle, ok, readJson, requireAdmin } from "@/lib/wg/api";
import { logAudit, pushExistingMemberNotification } from "@/lib/wg/notify";

export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdmin();
    const focusedId = req.nextUrl.searchParams.get("id")?.trim() ?? "";
    const [recent, focused] = await Promise.all([
      db.contactMessage.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
      focusedId ? db.contactMessage.findUnique({ where: { id: focusedId } }) : Promise.resolve(null),
    ]);
    // Notification links must still open their exact message even if it has
    // fallen outside the recent-100 inbox window by the time the admin taps.
    const messages = focused && !recent.some((m) => m.id === focused.id)
      ? [focused, ...recent]
      : recent;
    return ok({
      messages: messages.map((m) => ({
        id: m.id, userId: m.userId, name: m.name, email: m.email, subject: m.subject,
        message: m.message, isHandled: m.isHandled, createdAt: m.createdAt.toISOString(),
      })),
    });
  });
}

export async function PATCH(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdmin();
    const body = await readJson<{ id?: string; isHandled?: boolean; reply?: string }>(req);
    if (!body.id) throw new ApiError(400, "A message id is required.");
    const msg = await db.contactMessage.findUnique({ where: { id: body.id } });
    if (!msg) throw new ApiError(404, "Message not found.");

    if (typeof body.reply === "string") {
      const reply = body.reply.trim() ? body.reply.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, 3000) : "";
      if (!reply) throw new ApiError(400, "Write a reply before sending it.");
      const memberUserId = msg.userId;
      if (!memberUserId) {
        throw new ApiError(400, "This sender is not linked to a Work Hub account. Use Reply by email for this message.");
      }

      const title = "Support team replied";
      const message = `Your support message \"${msg.subject || "General enquiry"}\" has a reply:\n\n${reply}`;
      const link = "#/notifications";
      // Persist the user's reply notification and mark the support ticket
      // handled atomically. Push is dispatched only after the transaction
      // commits, and it reuses this notification id (no duplicate row).
      const notification = await db.$transaction(async (tx) => {
        await tx.contactMessage.update({ where: { id: msg.id }, data: { isHandled: true } });
        return tx.notification.create({
          data: { userId: memberUserId, type: "CONTACT_REPLY", title, message, link },
          select: { id: true },
        });
      });
      await pushExistingMemberNotification(memberUserId, notification.id, "CONTACT_REPLY", title, message, link);
      await logAudit(admin, "contact.reply", "ContactMessage", body.id, `Sent Work Hub reply to ${msg.email}`);
      return ok({ ok: true, replied: true, isHandled: true });
    }

    if (typeof body.isHandled !== "boolean") {
      throw new ApiError(400, "Provide either a reply or an isHandled value.");
    }
    await db.contactMessage.update({ where: { id: body.id }, data: { isHandled: body.isHandled } });
    await logAudit(admin, "contact.handled", "ContactMessage", body.id, `Marked message from ${msg.email} as ${body.isHandled ? "handled" : "open"}`);
    return ok({ ok: true });
  });
}
