import { resolveBranchGeofence } from "@/lib/hrms/geofence";

/**
 * Normalizes an IP string:
 * - strips IPv4-mapped IPv6 prefix (::ffff:)
 * - strips port from IPv4:port strings (without breaking IPv6 addresses)
 */
export function normalizeIpAddress(rawIp?: string | null): string {
  if (!rawIp) return "";
  let ip = rawIp.trim();
  if (!ip) return "";

  if (ip.toLowerCase().startsWith("::ffff:")) {
    ip = ip.slice(7).trim();
  }

  const ipv4PortMatch = ip.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
  if (ipv4PortMatch) {
    ip = ipv4PortMatch[1];
  }

  return ip;
}

/**
 * Extracts the real client IPv4/IPv6 address from incoming request headers.
 * Inspects x-forwarded-for (first IP in comma-separated list) then x-real-ip.
 */
export function extractClientIpFromHeaders(headersList: {
  get(name: string): string | null;
}): string {
  const xff = headersList.get("x-forwarded-for");
  if (xff) {
    const firstIp = xff.split(",")[0];
    const normalized = normalizeIpAddress(firstIp);
    if (normalized) return normalized;
  }

  const xRealIp = headersList.get("x-real-ip");
  if (xRealIp) {
    const normalized = normalizeIpAddress(xRealIp);
    if (normalized) return normalized;
  }

  const cfConnectingIp = headersList.get("cf-connecting-ip");
  if (cfConnectingIp) {
    const normalized = normalizeIpAddress(cfConnectingIp);
    if (normalized) return normalized;
  }

  return "";
}

function parseIpList(rawEnvValue?: string): string[] {
  if (!rawEnvValue) return [];
  return rawEnvValue
    .split(",")
    .map((entry) => normalizeIpAddress(entry))
    .filter(Boolean);
}

/**
 * Reads allowed comma-separated office public IPs from environment variables per branch.
 */
export function getAllowedOfficeIpsForBranch(branch?: string | null): string[] {
  const geofence = resolveBranchGeofence(branch);

  switch (geofence.key) {
    case "ahmedabad":
      return parseIpList(process.env.OFFICE_IP_AHMEDABAD ?? "110.225.252.49");
    case "chennai":
      return parseIpList(process.env.OFFICE_IP_CHENNAI ?? "");
    case "jaipur":
      return parseIpList(process.env.OFFICE_IP_JAIPUR ?? "");
    default:
      return [];
  }
}

export interface OfficeNetworkVerificationResult {
  verified: boolean;
  branch: string;
  branchKey: "ahmedabad" | "chennai" | "jaipur";
  clientIp: string;
}

/**
 * Compares the client IP against the employee's assigned branch OFFICE_IP_* allowlist.
 */
export function verifyBranchOfficeIp(
  branch: string | null | undefined,
  clientIp: string
): OfficeNetworkVerificationResult {
  const geofence = resolveBranchGeofence(branch);
  const normalizedClientIp = normalizeIpAddress(clientIp);
  const allowedIps = getAllowedOfficeIpsForBranch(branch);

  const verified =
    Boolean(normalizedClientIp) && allowedIps.includes(normalizedClientIp);

  return {
    verified,
    branch: geofence.label,
    branchKey: geofence.key,
    clientIp: normalizedClientIp,
  };
}
