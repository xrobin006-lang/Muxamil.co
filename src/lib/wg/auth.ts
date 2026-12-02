// Work Guideline identity adapter. Authentication and global account status
// are owned by Muxamil's existing Supabase Auth + mux_profiles system. The
// namespaced wg_users row stores only Work Guideline-specific role/restriction
// metadata and relational history; it never stores credentials or elevates a
// user to Muxamil-wide administrator.
import { getActiveUser, type AppUser } from "@/lib/auth";
import { db } from "@/lib/wg/db";
import { ApiError } from "@/lib/wg/api";
import type { User } from "@/generated/wg-prisma";

/**
 * Sync the linked wg_users row with the authenticated Muxamil identity.
 *
 * Role semantics (single-account SSO):
 *  - At CREATION the Work Hub role mirrors the Muxamil global role.
 *  - A Muxamil ADMINISTRATOR always retains the Work Hub ADMIN role (their
 *    Work Hub permission can never silently decay).
 *  - For everyone else the Work Hub role is intentionally NOT overwritten on
 *    every request: the Work Guideline admin console manages scoped role
 *    changes (admin/users/[id]), and those must survive sign-ins. Previously
 *    this function rewrote role from the global role on every request, which
 *    silently reverted every Work Hub panel promotion — that is now fixed.
 *
 * The row is only written when something actually changed, so the common
 * path (returning visitor, nothing changed) performs a single read instead
 * of a read + unconditional UPDATE on every authenticated request.
 */
export async function ensureLocalUser(auth: AppUser): Promise<User | null> {
  const email = (auth.email || "").trim().toLowerCase();
  if (!auth.id || !email || auth.isBlocked) return null;
  const isGlobalAdmin = auth.role === "admin";
  const name = (auth.fullName || email.split("@")[0]).trim().slice(0, 80);

  const byAuthId = await db.user.findUnique({ where: { supabaseUserId: auth.id } });
  if (byAuthId) {
    const patch: Partial<{ email: string; name: string; role: string; emailVerifiedAt: Date }> = {};
    if (byAuthId.email !== email) patch.email = email;
    if (byAuthId.name !== name) patch.name = name;
    if (!byAuthId.emailVerifiedAt) patch.emailVerifiedAt = new Date();
    // Only a global admin's role is forced; WG-scoped roles are preserved.
    if (isGlobalAdmin && byAuthId.role !== "ADMIN") patch.role = "ADMIN";
    if (Object.keys(patch).length === 0) return byAuthId;
    return db.user.update({ where: { id: byAuthId.id }, data: patch });
  }

  const byEmail = await db.user.findUnique({ where: { email } });
  if (byEmail) {
    if (byEmail.supabaseUserId && byEmail.supabaseUserId !== auth.id) return null;
    const patch: Partial<{ supabaseUserId: string; name: string; role: string; emailVerifiedAt: Date }> = {};
    if (!byEmail.supabaseUserId) patch.supabaseUserId = auth.id;
    if (byEmail.name !== name) patch.name = name;
    if (!byEmail.emailVerifiedAt) patch.emailVerifiedAt = new Date();
    if (isGlobalAdmin && byEmail.role !== "ADMIN") patch.role = "ADMIN";
    if (Object.keys(patch).length === 0) return { ...byEmail, supabaseUserId: auth.id };
    return db.user.update({ where: { id: byEmail.id }, data: patch });
  }

  return db.user.create({
    data: {
      email,
      name,
      role: isGlobalAdmin ? "ADMIN" : "USER",
      supabaseUserId: auth.id,
      isRestricted: false,
      emailVerifiedAt: new Date(),
    },
  });
}

/**
 * Resolve the Muxamil session into a Work Hub user. Two distinct failure
 * classes must never produce the same result:
 *  - "no session" (signed out) → null → routes answer 401 (normal).
 *  - "session service unreachable" (Supabase outage) → ApiError 503, so the
 *    member sees an honest "try again" instead of being dropped to the
 *    logged-out screen or a generic 500.
 */
export async function getSessionUser(): Promise<User | null> {
  let auth: AppUser | null;
  try {
    auth = await getActiveUser();
  } catch (error) {
    console.error("[work-guideline] session service unreachable:", error);
    throw new ApiError(503, "The sign-in service is temporarily unavailable. Please try again in a few seconds.");
  }
  if (!auth) return null;
  try {
    return await ensureLocalUser(auth);
  } catch (error) {
    console.error("[work-guideline] unable to provision local identity:", error);
    return null;
  }
}

/**
 * Password-reset delivery mode.
 *
 *  - "inline" must be an EXPLICIT opt-in (local development / private sandbox
 *    ONLY): it returns the one-time recovery code directly in the public API
 *    response. On any public deployment this is an account-takeover vector
 *    (anyone who knows a victim's email can reset their password), so the
 *    safe default is email delivery via the Supabase project's SMTP.
 *  - "email" (or unset) — Supabase sends the recovery link; the response
 *    never reveals whether the account exists.
 */
export function isInlineResetMode(): boolean {
  return process.env.PASSWORD_RESET_MODE === "inline";
}
