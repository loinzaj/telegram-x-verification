import { Suspense } from "react";
import { StatusPanel } from "@/components/status-panel";
import { PageHeading, Spinner } from "@/components/ui";

export default function StatusPage() {
  return (
    <div>
      <PageHeading
        eyebrow="Verification Status"
        title="Check your verification"
        description="See whether your X account is pending, fully verified, rejected, or unable to be verified — and recheck it safely by permanent X User ID."
      />
      <Suspense fallback={<Spinner label="Loading status" />}>
        <StatusPanel />
      </Suspense>
    </div>
  );
}
