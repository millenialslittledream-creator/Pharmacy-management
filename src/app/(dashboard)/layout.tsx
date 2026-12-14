import { redirect } from "next/navigation";
import { LogOut } from "lucide-react";
import { getAuthContext } from "@/lib/actions/require-org";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { WhatsAppStatusBadge } from "@/components/layout/whatsapp-status-badge";
import { NotificationBell } from "@/components/layout/notification-bell";
import { RealtimeRefresher } from "@/components/layout/realtime-refresher";
import { PresenceHeartbeat } from "@/components/layout/presence-heartbeat";
import { Button } from "@/components/ui/button";
import { logout } from "@/lib/actions/auth";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user, profile } = await getAuthContext();
  if (!user) redirect("/login");
  if (!profile) {
    // A removed member can't read their own profile any more; sign them out
    // rather than sending them to "create a pharmacy".
    const { data: removed } = await supabase.rpc("my_access_removed");
    redirect(removed ? "/api/auth/removed" : "/onboarding");
  }

  const orgName = (profile.organizations as unknown as { name: string } | null)?.name ?? "Pharmacy";
  const initial = profile.full_name?.charAt(0).toUpperCase() ?? "?";

  return (
    <div className="relative flex min-h-screen">
      <RealtimeRefresher orgId={profile.org_id} />
      <PresenceHeartbeat />
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(circle_at_15%_0%,oklch(0.4_0.1_178/8%),transparent_55%)] dark:bg-[radial-gradient(circle_at_15%_0%,oklch(0.78_0.13_178/10%),transparent_55%)] print:hidden"
      />
      <aside className="flex w-64 flex-col gap-6 border-r border-sidebar-border bg-sidebar p-5 print:hidden">
        <div className="flex items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground shadow-ambient">
            {initial}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{orgName}</p>
            <p className="truncate text-xs text-muted-foreground capitalize">
              {profile.full_name} &middot; {profile.role}
            </p>
          </div>
        </div>
        <SidebarNav role={profile.role} />
        <NotificationBell />
        {profile.role === "ceo" && <WhatsAppStatusBadge />}
        <form action={logout} className="mt-auto">
          <Button
            type="submit"
            variant="ghost"
            size="sm"
            className="w-full justify-start gap-2.5 px-3.5 text-muted-foreground"
          >
            <LogOut strokeWidth={1.5} className="size-4" />
            Sign out
          </Button>
        </form>
      </aside>
      <main className="min-w-0 flex-1 p-6 lg:p-8 print:p-0">{children}</main>
    </div>
  );
}
