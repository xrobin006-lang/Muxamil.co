"use client";

import { AppProvider } from "@/components/work-guideline/provider";
import { AppShell } from "@/components/work-guideline/shell";
import WorkGuidelineRouter from "@/components/work-guideline/router-page";
import { useServiceWorker } from "@/hooks/use-service-worker";

export default function WorkGuidelinePage() {
  // Same sw.js the main app registers (idempotent module guard inside the
  // hook) — the Work Hub is a separate entry path and needs the PWA service
  // worker too (Web Push + safe offline). spec §32: no duplicate scopes.
  useServiceWorker();
  return (
    <div className="wg-root min-h-screen">
      <AppProvider>
        <AppShell>
          <WorkGuidelineRouter />
        </AppShell>
      </AppProvider>
    </div>
  );
}
