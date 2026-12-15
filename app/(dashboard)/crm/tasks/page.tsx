import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { hasDashboardAccess } from "@/lib/auth/permissions";
import PageTransition from "@/components/animations/PageTransition";
import DepartmentHeader from "@/components/layout/DepartmentHeader";
import TasksView from "@/components/crm/TasksView";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Tasks • BharatEdge CRM",
  description: "Team task delegation, start/end execution tracking, and duration analytics",
};

export default async function CrmTasksPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  await hasDashboardAccess(user, "crm_department").catch(() => null);

  return (
    <PageTransition>
      <div className="space-y-6">
        <DepartmentHeader
          title="CRM Tasks"
          description="Delegate team tasks, track exact Start & End execution timestamps, and monitor turnaround duration."
        />
        <TasksView currentUserId={user.id} />
      </div>
    </PageTransition>
  );
}
