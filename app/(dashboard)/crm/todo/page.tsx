import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import PageTransition from "@/components/animations/PageTransition";
import DepartmentHeader from "@/components/layout/DepartmentHeader";
import TodoView from "@/components/crm/TodoView";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "To-Do • BharatEdge CRM",
  description: "Private personal daily planner and to-do list",
};

export default async function CrmTodoPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <PageTransition>
      <div className="space-y-6">
        <DepartmentHeader
          title="Personal To-Do"
          description="Your private daily planner for personal tasks, priorities, and reminders."
        />
        <TodoView />
      </div>
    </PageTransition>
  );
}
