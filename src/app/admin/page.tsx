import { AdminDashboard } from "@/components/admin-dashboard";
import { PageHeading } from "@/components/ui";

export default function AdminPage() {
  return (
    <div>
      <PageHeading
        eyebrow="Admin Dashboard"
        title="Verification control center"
        description="Totals, account search, settings, verification logs, API usage and credits, and audited release or transfer actions."
      />
      <AdminDashboard />
    </div>
  );
}
