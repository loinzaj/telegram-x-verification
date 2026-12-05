import { AdminLoginForm } from "@/components/admin-login-form";
import { PageHeading } from "@/components/ui";

export default function AdminLoginPage() {
  return (
    <div>
      <PageHeading
        eyebrow="Admin"
        title="Administrator access"
        description="Manage verification settings, accounts, logs, and API usage. Server-side authorization protects every admin action."
      />
      <AdminLoginForm />
    </div>
  );
}
