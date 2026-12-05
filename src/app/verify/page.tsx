import { Suspense } from "react";
import { PageHeading, Spinner } from "@/components/ui";
import { VerifyForm } from "@/components/verify-form";

export default function VerifyPage() {
  return (
    <div>
      <PageHeading
        eyebrow="Verify X Account"
        title="Link your X account to Telegram"
        description="One X account, one Telegram account. Your X account must be 30+ days old, follow @mood_67_, and prove ownership with a temporary bio code."
      />
      <Suspense fallback={<Spinner label="Loading verification" />}>
        <VerifyForm />
      </Suspense>
    </div>
  );
}
