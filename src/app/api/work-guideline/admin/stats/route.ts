import { db } from "@/lib/wg/db";
import { handle, ok, requireAdmin } from "@/lib/wg/api";
import { sweepOverdueSafe } from "@/lib/wg/sweep";

export async function GET() {
  return handle(async () => {
    await requireAdmin();
    // Overdue notifications are produced here (throttled + idempotent) so the
    // dashboard both displays AND resolves its own overdue metric.
    await sweepOverdueSafe();
    const [
      users,
      activePrograms,
      submissionStatusGroups,
      submissionKindGroups,
      paymentStatusGroups,
      overdueReviews,
      unhandledMessages,
      queueRows,
    ] = await Promise.all([
      db.user.count({ where: { role: "USER" } }),
      db.rewardsProgram.count({ where: { isActive: true } }),
      // One grouped scan replaces the repeated status-specific counts. The
      // exact response fields below remain unchanged for existing consumers.
      db.submission.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      db.submission.groupBy({
        by: ["submissionKind"],
        _count: { _all: true },
      }),
      db.paymentRecord.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      db.submission.count({
        where: {
          deadlineAt: { lt: new Date() },
          status: { in: ["PENDING_VERIFICATION", "UNDER_REVIEW", "ACTION_REQUIRED"] },
        },
      }),
      db.contactMessage.count({ where: { isHandled: false } }),
      // Keep the current bounded payment queue, selected columns and joins.
      db.submission.findMany({
        where: { status: { in: ["APPROVED", "PAYMENT_PROCESSING"] } },
        orderBy: { eligibleAmount: "desc" },
        select: {
          referenceId: true,
          status: true,
          currency: true,
          amount: true,
          eligibleAmount: true,
          deadlineAt: true,
          paymentDetailsAt: true,
          paymentMethod: true,
          createdAt: true,
          submissionKind: true,
          cardName: true,
          program: { select: { name: true } },
          user: { select: { id: true, name: true, email: true } },
          statusHistory: { select: { fromStatus: true, toStatus: true, createdAt: true } },
        },
        take: 50,
      }),
    ]);

    const submissionCounts = new Map(
      submissionStatusGroups.map((row) => [row.status, row._count._all]),
    );
    const kindCounts = new Map(
      submissionKindGroups.map((row) => [row.submissionKind, row._count._all]),
    );
    const paymentCounts = new Map(
      paymentStatusGroups.map((row) => [row.status, row._count._all]),
    );

    const pendingSubmissions =
      (submissionCounts.get("AWAITING_PAYMENT_DETAILS") ?? 0) +
      (submissionCounts.get("PENDING_VERIFICATION") ?? 0) +
      (submissionCounts.get("UNDER_REVIEW") ?? 0);
    const approvedSubmissions =
      (submissionCounts.get("APPROVED") ?? 0) +
      (submissionCounts.get("PAYMENT_PROCESSING") ?? 0);
    const completedPayments = submissionCounts.get("PAID") ?? 0;
    const awaitingDetails = submissionCounts.get("AWAITING_PAYMENT_DETAILS") ?? 0;
    const paymentsCompleted = paymentCounts.get("COMPLETED") ?? 0;
    const paymentsPending = paymentCounts.get("PROCESSING") ?? 0;
    const rejectedOrCorrection =
      (submissionCounts.get("REJECTED") ?? 0) +
      (submissionCounts.get("ACTION_REQUIRED") ?? 0);
    const underReview = submissionCounts.get("UNDER_REVIEW") ?? 0;
    const rejected = submissionCounts.get("REJECTED") ?? 0;
    const paid = completedPayments;
    const gmail = kindCounts.get("GMAIL") ?? 0;
    const card = kindCounts.get("CARD") ?? 0;

    // Serialize the payment queue: base row + approvedAt from history.
    const paymentQueue = queueRows.map((s) => ({
      referenceId: s.referenceId,
      status: s.status,
      currency: s.currency,
      // Eligible = reviewed amount; falls back to the snapshot amount when
      // the row was approved without an eligible review (legacy rows).
      eligibleAmount: s.eligibleAmount ?? s.amount,
      deadlineAt: s.deadlineAt ? s.deadlineAt.toISOString() : null,
      paymentDetailsAt: s.paymentDetailsAt ? s.paymentDetailsAt.toISOString() : null,
      paymentMethod: s.paymentMethod,
      createdAt: s.createdAt.toISOString(),
      submissionKind: s.submissionKind === "GMAIL" ? "GMAIL" : "CARD",
      cardName: s.cardName,
      program: s.program ? { name: s.program.name } : null,
      user: s.user,
      // The moment this submission became APPROVED (earliest entry into it).
      approvedAt:
        s.statusHistory
          .filter((h) => h.toStatus === "APPROVED")
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0]?.createdAt.toISOString() ?? null,
    }));
    return ok({
      users,
      activePrograms,
      pendingSubmissions,
      approvedSubmissions,
      completedPayments,
      overdueReviews,
      unhandledMessages,
      awaitingDetails,
      paymentsCompleted,
      paymentsPending,
      rejectedOrCorrection,
      // ---- additions ----
      underReview,
      rejected,
      paid,
      gmail,
      card,
      paymentQueue,
    });
  });
}
