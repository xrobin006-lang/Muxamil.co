import { db, withWgRetry } from "@/lib/wg/db";
import { handle, ok } from "@/lib/wg/api";
import { programToDTO } from "@/lib/wg/dto";
import { publicCached } from "@/lib/wg/public-cache";

/** Public rewards-program catalog. Burst-protected by a 15s in-process
 *  cache (see lib/wg/public-cache.ts) plus a single retry on transient
 *  connection errors — the two measures that eliminate the intermittent
 *  500s previously seen on the Work & Tutorials page. */
export async function GET() {
  return handle(async () => {
    const payload = await publicCached("programs", 15_000, async () => {
      const programs = await withWgRetry(() =>
        db.rewardsProgram.findMany({
          where: { isActive: true },
          orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
          include: { steps: true, guide: { select: { status: true } } },
          take: 100,
        }),
      );
      return {
        programs: programs.map((p) => {
          const dto = programToDTO(p, true);
          return {
            ...dto,
            steps: dto.steps,
            publishedSteps: p.steps.filter((s) => s.isPublished).length,
          };
        }),
      };
    });
    return ok(payload);
  });
}
