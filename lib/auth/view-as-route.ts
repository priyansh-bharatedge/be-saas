/**
 * Resolves the canonical read-only oversight dashboard URL for any inspected employee.
 * Shared across Super Admin Subordinate Team Roster and Hierarchy Search dropdowns.
 */
export function getEmployeeOversightDashboardHref(
  employeeId: string,
  department?: string | null
): string {
  const encodedId = encodeURIComponent(employeeId);
  const dept = (department || "").trim().toLowerCase();

  if (dept.includes("support")) {
    return `/support?viewAsUserId=${encodedId}`;
  }

  if (
    dept === "hr" ||
    dept.includes("human resource") ||
    dept === "it" ||
    dept.startsWith("it ") ||
    dept.startsWith("it-")
  ) {
    return `/hrms?viewAsUserId=${encodedId}`;
  }

  return `/crm/dashboard?viewAsUserId=${encodedId}`;
}
