import { redirect } from "next/navigation";
import Sidebar from "@/components/layout/Sidebar";
import Navbar from "@/components/layout/Navbar";
import GlobalChatWidget from "@/components/chat/GlobalChatWidget";
import { ChatNotificationProvider } from "@/components/chat/ChatNotificationProvider";
import { PermissionsProvider } from "@/components/providers/PermissionsProvider";
import { getCurrentUser } from "@/lib/auth/session";
import { getEffectivePermissions } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?error=inactive");
  }
  const initialPermissions = await getEffectivePermissions(user.id);

  return (
    <PermissionsProvider initialPermissions={initialPermissions}>
      <ChatNotificationProvider userId={user?.id}>
      <div className="min-h-screen w-full bg-[#DCE4EE] dark:bg-[#07090E] flex items-center justify-center p-2 sm:p-2.5 lg:p-3 overflow-hidden transition-colors">
        {/* 1. Global App Container: Soft cool-slate to warm-sand ambient gradient with dual radial glow orbs */}
        <div className="w-full h-[calc(100vh-1rem)] sm:h-[calc(100vh-1.25rem)] lg:h-[calc(100vh-1.5rem)] rounded-[24px] sm:rounded-[28px] lg:rounded-[32px] bg-gradient-to-br from-[#E2E8F0] via-[#EDF2F7] to-[#F3ECE7] dark:from-[#0E131F] dark:via-[#0B101B] dark:to-[#080B13] shadow-[0_20px_70px_rgba(15,23,42,0.08)] dark:shadow-[0_20px_70px_rgba(0,0,0,0.65)] border border-white/80 dark:border-slate-800/80 flex overflow-hidden relative transition-colors">
          {/* Dual Ambient Radial Glow Orbs */}
          <div className="pointer-events-none absolute -top-28 -left-24 h-[28rem] w-[28rem] rounded-full bg-[rgba(148,163,184,0.22)] dark:bg-[#ACCAD5]/10 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-28 right-8 h-[28rem] w-[28rem] rounded-full bg-[rgba(251,146,60,0.12)] dark:bg-[#F0944D]/8 blur-3xl" />

          {/* 2. Fixed-Width Left Navigation Sidebar */}
          <div className="hidden md:flex h-full shrink-0 relative z-10">
            <Sidebar user={user} />
          </div>

          {/* 3. Main Content Area Structure: Flexes dynamically to occupy all available space */}
          <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-transparent relative z-10">
            {/* Top Navigation / Breadcrumb Header */}
            <Navbar user={user} />

            {/* Flexible, Scrollable Content Canvas (strictly lower stacking context than top header) */}
            <main className="relative z-0 flex-1 min-w-0 max-w-full w-full overflow-y-auto overflow-x-hidden p-4 sm:p-6 lg:p-7 pb-8 sm:pb-8 lg:pb-8 bg-transparent text-slate-900 dark:text-slate-100 transition-colors">
              {children}
            </main>
          </div>
        </div>

        {/* Persistent LinkedIn-style Bottom-Right Global Messaging Dock (auto-hidden on /chat) */}
        <GlobalChatWidget user={user} />
      </div>
      </ChatNotificationProvider>
    </PermissionsProvider>
  );
}
