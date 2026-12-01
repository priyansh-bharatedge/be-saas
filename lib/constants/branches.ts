export const COMPANY_BRANCHES = [
  "Ahmedabad (Head Office)",
  "Jaipur",
  "Chennai",
] as const;

export type CompanyBranch = (typeof COMPANY_BRANCHES)[number];

/**
 * Normalizes legacy or variant branch labels into a canonical lowercase key for comparisons.
 */
export function getBranchKey(branch?: string | null): string {
  const lower = (branch || "").toLowerCase();
  if (lower.includes("ahmedabad") || lower.includes("head")) return "ahmedabad";
  if (lower.includes("jaipur")) return "jaipur";
  if (lower.includes("chennai")) return "chennai";
  return lower.trim();
}

/**
 * Maps legacy branch strings (e.g. "Headquarters - Ahmedabad") to standardized display branch labels.
 */
export function standardizeBranchLabel(branch?: string | null): string {
  const key = getBranchKey(branch);
  if (key === "ahmedabad") return "Ahmedabad (Head Office)";
  if (key === "jaipur") return "Jaipur";
  if (key === "chennai") return "Chennai";
  return (branch || "").trim() || "Ahmedabad (Head Office)";
}

/**
 * Checks if a targetBranches field ("ALL" or comma-separated list) matches an employee's branch.
 */
export function matchesBranchScope(
  targetBranches: string | null | undefined,
  employeeBranch: string | null | undefined
): boolean {
  const raw = (targetBranches || "ALL").trim();
  if (!raw || raw.toUpperCase() === "ALL") return true;

  const empKey = getBranchKey(employeeBranch);
  if (!empKey) return true;

  const branches = raw.split(",").map((b) => getBranchKey(b));
  return branches.some((b) => b === "all" || b === empKey);
}
