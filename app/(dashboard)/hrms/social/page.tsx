import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getSocialPostsAction } from "@/lib/actions/social";
import PageTransition from "@/components/animations/PageTransition";
import SocialWallView from "@/components/social/SocialWallView";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Social Wall • BharatEdge HRMS",
  description:
    "Company announcements, team celebrations, media highlights, and internal engagement feed",
};

export default async function HRMSSocialWallPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const res = await getSocialPostsAction();
  const initialPosts = res.success && res.data ? res.data.posts : [];
  const canManagePosts = res.success && res.data ? res.data.canManagePosts : false;
  const currentUserId = res.success && res.data ? res.data.currentUserId : user.id;

  return (
    <PageTransition>
      <div className="space-y-6">
        <div className="max-w-4xl mx-auto">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Social Wall &amp; Announcements
            </h1>
            <span className="text-[10px] uppercase font-mono px-2.5 py-0.5 rounded-full bg-orange-50 text-[#C66318] border border-[#F0944D]/35 font-semibold">
              Organization Feed
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium">
            Celebrate wins, stay updated on HR announcements, react with your team, and share appreciation.
          </p>
        </div>

        <SocialWallView
          initialPosts={initialPosts}
          canManagePosts={canManagePosts}
          currentUserId={currentUserId}
        />
      </div>
    </PageTransition>
  );
}

