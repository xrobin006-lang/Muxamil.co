import { NextRequest } from "next/server";
import { ApiError, getClientIp, handle, readJson } from "@/lib/wg/api";
import { forgotSchema, zodMessage } from "@/lib/wg/validation";
import { checkRateLimit } from "@/lib/wg/rate-limit";

/**
 * Temporary fail-closed protection for password recovery.
 *
 * Supabase's admin generate_link endpoint returns the recovery OTP to the
 * server. It must never be returned to an unauthenticated browser. Until a
 * trusted email delivery provider is configured and verified, do not generate
 * recovery credentials or claim that an email was sent.
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const rl = checkRateLimit(`forgot:${getClientIp(req)}`, 5, 15 * 60 * 1000);
    if (!rl.ok) {
      throw new ApiError(429, `Too many attempts. Try again in ${rl.retryAfterSec}s.`);
    }

    const parsed = forgotSchema.safeParse(await readJson(req));
    if (!parsed.success) {
      throw new ApiError(400, zodMessage(parsed.error));
    }

    // Deliberately do not call /auth/v1/admin/generate_link here.
    throw new ApiError(
      503,
      "Password reset is temporarily unavailable while secure email delivery is being configured. Please contact Muxamil.co support.",
      { code: "PASSWORD_RESET_UNAVAILABLE" },
    );
  });
}
