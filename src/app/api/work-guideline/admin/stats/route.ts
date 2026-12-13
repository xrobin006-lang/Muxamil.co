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
      pendingSubmissions,
      approvedSubmissions,
      completedPayments,
      overdueReviews,
      unhandledMessages,
      awaitingDetails,
      paymentsCompleted,
      paymentsPending,
      rejectedOrCorrection,
      // ---- admin-optimization additions (all additive; existing keys are
      // unchanged so every existing consumer keeps working) ----
      underReview,
      rejected,
      paid,
      gmail,
      card,
      // Raw approved-awaiting-payout rows; serialized below (queueRows) so
      // the payment queue gets approvedAt from statusHistory for free.
      queueRows,
    ] = await Promise.all([
      db.user.count({ where: { role: "USER" } }),
      db.rewardsProgram.count({ where: { isActive: true } }),
      db.submission.count({ where: { status: { in: ["AWAITING_PAYMENT_DETAILS", "PENDING_VERIFICATION", "UNDER_REVIEW"] } } }),
      db.submission.count({ where: { status: { in: ["APPROVED", "PAYMENT_PROCESSING"] } } }),
      db.submission.count({ where: { status: "PAID" } }),
      db.submission.count({
        where: { deadlineAt: { lt: new Date() }, status: { in: ["PENDING_VERIFICATION", "UNDER_REVIEW", "ACTION_REQUIRED"] } },
      }),
      db.contactMessage.count({ where: { isHandled: false } }),
      // Two-step journeys still missing payment details (no countdown yet).
      db.submission.count({ where: { status: "AWAITING_PAYMENT_DETAILS" } }),
      // Payment ledger figures — the source of truth for completed payouts.
      db.paymentRecord.count({ where: { status: "COMPLETED" } }),
      db.paymentRecord.count({ where: { status: "PROCESSING" } }),
      // Rejected or needs-correction submissions awaiting resolution.
      db.submission.count({ where: { status: { in: ["REJECTED", "ACTION_REQUIRED"] } } }),
      // ---- additions: per-stage breakdown for the dashboard widget ----
      db.submission.count({ where: { status: "UNDER_REVIEW" } }),
      db.submission.count({ where: { status: "REJECTED" } }),
      db.submission.count({ where: { status: "PAID" } }),
      db.submission.count({ where: { submissionKind: "GMAIL" } }),
      db.submission.count({ where: { submissionKind: "CARD" } }),
      // Approved rows currently awaiting their first payout, with the
      // deadline exposure the payment queue needs. statusHistory provides
      // approvedAt (the last transition INTO APPROVED) without any schema
      // change — computed here, serialized below.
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
