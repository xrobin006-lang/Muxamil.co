// Work Guideline identity adapter. Authentication and global account status
// are owned by Muxamil's existing Supabase Auth + mux_profiles system. The
// namespaced wg_users row stores only Work Guideline-specific role/restriction
// metadata and relational history; it never stores credentials or elevates a
// user to Muxamil-wide administrator.
import { getActiveUser, type AppUser } from "@/lib/auth";
import { db } from "@/lib/wg/db";
import type { User } from "@/generated/wg-prisma";

function isUniqueConflict(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "P2002");
}

async function syncLinkedUser(existing: User, auth: AppUser, email: string, name: string): Promise<User | null> {
  if (existing.supabaseUserId && existing.supabaseUserId !== auth.id) return null;
  const data: { email?: string; name?: string; supabaseUserId?: string; emailVerifiedAt?: Date } = {};
  if (existing.email !== email) data.email = email;
  if (existing.name !== name) data.name = name;
  if (!existing.supabaseUserId) data.supabaseUserId = auth.id;
  if (!existing.emailVerifiedAt) data.emailVerifiedAt = new Date();
  // Most authenticated requests are read-only. Avoid updating updatedAt (and
  // creating DB write pressure) when the shared identity has not changed.
  return Object.keys(data).length
    ? db.user.update({ where: { id: existing.id }, data })
    : existing;
}

export async function ensureLocalUser(auth: AppUser): Promise<User | null> {
  const email = (auth.email || "").trim().toLowerCase();
  if (!auth.id || !email || auth.isBlocked) return null;
  const role = auth.role === "admin" ? "ADMIN" : "USER";
  const name = (auth.fullName || email.split("@")[0]).trim().slice(0, 80);

  const byAuthId = await db.user.findUnique({ where: { supabaseUserId: auth.id } });
  if (byAuthId) return syncLinkedUser(byAuthId, auth, email, name);

  const byEmail = await db.user.findUnique({ where: { email } });
  if (byEmail) return syncLinkedUser(byEmail, auth, email, name);

  try {
    // A Work Hub admin role is initialized only for a new row. Existing roles
    // remain independent and are never overwritten by a Muxamil role change.
    return await db.user.create({
      data: { email, name, role, supabaseUserId: auth.id, isRestricted: false, emailVerifiedAt: new Date() },
    });
  } catch (error) {
    // Two first-time requests can race to provision the same identity. Resolve
    // the unique-key winner instead of intermittently reporting sign-out.
    if (!isUniqueConflict(error)) throw error;
    const linked = await db.user.findUnique({ where: { supabaseUserId: auth.id } });
    if (linked) return syncLinkedUser(linked, auth, email, name);
    const sameEmail = await db.user.findUnique({ where: { email } });
    if (sameEmail) return syncLinkedUser(sameEmail, auth, email, name);
    throw error;
  }
}

export async function getSessionUser(): Promise<User | null> {
  const auth = await getActiveUser();
  if (!auth) return null;
  // IMPORTANT: Do not catch database/network errors here and return null.
  // That converted infrastructure failures into false "Authentication
  // required" responses and redirected valid members to sign-in.
  return ensureLocalUser(auth);
}

export function isInlineResetMode(): boolean {
  return process.env.PASSWORD_RESET_MODE !== "email";
}
