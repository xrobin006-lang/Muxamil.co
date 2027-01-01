import { db } from "@/lib/wg/db";
import { handle, ok, requireUser } from "@/lib/wg/api";
import { getCurrencyContext } from "@/lib/wg/currency";

export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    const [submissionStatusGroups, paidCurrencyGroups, activePrograms, unread, currencyCtx] =
      await Promise.all([
        // Consolidate six per-status submission counts into one grouped query.
        db.submission.groupBy({
          by: ["status"],
          where: { userId: user.id },
          _count: { _all: true },
        }),
        // Aggregate paid totals in the database, grouped by currency. Never
        // sum amounts from different currencies into one total.
        db.submission.groupBy({
          by: ["currency"],
          where: { userId: user.id, status: "PAID" },
          _sum: { amount: true },
        }),
        db.rewardsProgram.count({ where: { isActive: true } }),
        db.notification.count({ where: { userId: user.id, isRead: false } }),
        getCurrencyContext(),
      ]);

    const submissionCounts = new Map(
      submissionStatusGroups.map((row) => [row.status, row._count._all]),
    );
    const totalSubmissions = submissionStatusGroups.reduce(
      (total, row) => total + row._count._all,
      0,
    );
    const pending =
      (submissionCounts.get("PENDING_VERIFICATION") ?? 0) +
      (submissionCounts.get("UNDER_REVIEW") ?? 0) +
      (submissionCounts.get("ACTION_REQUIRED") ?? 0);
    const awaitingDetails = submissionCounts.get("AWAITING_PAYMENT_DETAILS") ?? 0;
    const approved =
      (submissionCounts.get("APPROVED") ?? 0) +
      (submissionCounts.get("PAYMENT_PROCESSING") ?? 0);
    const paid = submissionCounts.get("PAID") ?? 0;
    const rejected = submissionCounts.get("REJECTED") ?? 0;

    const totalEarnedByCurrency: Record<string, number> = {};
    for (const row of paidCurrencyGroups) {
      totalEarnedByCurrency[row.currency] = row._sum.amount ?? 0;
    }
    // Legacy scalar kept for backward compatibility: the total in the DEFAULT
    // currency only (zero when the member was paid in other currencies).
    const totalEarned = totalEarnedByCurrency[currencyCtx.defaultCode] ?? 0;

    return ok({
      totalSubmissions,
      pending,
      awaitingDetails,
      approved,
      paid,
      rejected,
      activePrograms,
      unreadNotifications: unread,
      totalEarned,
      totalEarnedByCurrency,
    });
  });
}
