import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import {
  getEffectivePermissions,
  hasDashboardAccess,
  resolveUserPermissions,
} from "@/lib/auth/permissions";
import { PortalClient } from "@/components/portal/PortalClient";
import GlobalChatWidget from "@/components/chat/GlobalChatWidget";
import { ChatNotificationProvider } from "@/components/chat/ChatNotificationProvider";
import { DashboardAccessDenied } from "@/components/auth/DashboardAccessDenied";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Central Hub • BharatEdge Enterprise Portal",
  description: "Unified 3-Module Enterprise Gateway for BharatEdge Services",
};

export default async function PortalPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login?error=inactive");
  }

  const resolvedPermissions =
    (await getEffectivePermissions(user.id)) ?? (await resolveUserPermissions(user));
  const hubAccess = await hasDashboardAccess(user, "central_hub");

  if (!hubAccess.allowed) {
    return (
      <DashboardAccessDenied
        title="Central Hub Access Restricted"
        routeBadge="/portal"
        description="Your access to the Central Hub / Main Portal Dashboard has been revoked by Super Admin."
      />
    );
  }

  return (
    <Suspense fallback={<div className="min-h-screen bg-[#FCFAF7] flex items-center justify-center font-mono text-xs text-slate-500">Loading Central Gateway...</div>}>
      <ChatNotificationProvider userId={user.id}>
        <PortalClient initialUser={user} initialPermissions={resolvedPermissions} />
        <GlobalChatWidget user={user} />
      </ChatNotificationProvider>
    </Suspense>
  );
}
