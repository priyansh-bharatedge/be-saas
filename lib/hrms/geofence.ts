import { getBranchKey } from "@/lib/constants/branches";

export interface BranchGeofenceConfig {
  key: "ahmedabad" | "chennai" | "jaipur";
  code: "AMD" | "CHE" | "JAI";
  label: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
}

export const DEFAULT_GEOFENCE_RADIUS_METERS = 100;

export const BRANCH_GEOFENCES: Record<
  "ahmedabad" | "chennai" | "jaipur",
  BranchGeofenceConfig
> = {
  ahmedabad: {
    key: "ahmedabad",
    code: "AMD",
    label: "Ahmedabad (Head Office)",
    latitude: 23.005587985676783,
    longitude: 72.50442363819106,
    radiusMeters: DEFAULT_GEOFENCE_RADIUS_METERS,
  },
  chennai: {
    key: "chennai",
    code: "CHE",
    label: "Chennai",
    latitude: 13.05434694822556,
    longitude: 80.25245137444317,
    radiusMeters: DEFAULT_GEOFENCE_RADIUS_METERS,
  },
  jaipur: {
    key: "jaipur",
    code: "JAI",
    label: "Jaipur",
    latitude: 26.860072974231798,
    longitude: 75.77320945356747,
    radiusMeters: DEFAULT_GEOFENCE_RADIUS_METERS,
  },
};

/**
 * Resolves the assigned BharatEdge branch geofence configuration from an employee's branch field.
 */
export function resolveBranchGeofence(branch?: string | null): BranchGeofenceConfig {
  const key = getBranchKey(branch);
  if (key === "chennai") return BRANCH_GEOFENCES.chennai;
  if (key === "jaipur") return BRANCH_GEOFENCES.jaipur;
  return BRANCH_GEOFENCES.ahmedabad;
}

/**
 * Computes great-circle distance in meters using the Haversine formula.
 */
export function calculateHaversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000; // Earth mean radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

export interface GeofenceValidationResult {
  allowed: boolean;
  status: 200 | 403;
  geofence: BranchGeofenceConfig;
  distanceMeters: number | null;
  latitude: number | null;
  longitude: number | null;
  overrideUsed: boolean;
  punchMethod?: "GPS" | "OFFICE_IP" | "ADMIN_EXEMPT" | "SUPER_ADMIN_OVERRIDE";
  error?: string;
}

/**
 * Server- and client-reusable strict 100m geofence + office IP fallback + Admin/HR exemption validation helper.
 */
export function validateBranchGeofence(params: {
  branch?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  actionType?: "clock-in" | "clock-out";
  allowRemoteOverride?: boolean;
  allowOfficeIpFallback?: boolean;
  allowUserExempt?: boolean;
  preferAdminExempt?: boolean;
}): GeofenceValidationResult {
  const geofence = resolveBranchGeofence(params.branch);
  const actionLabel = params.actionType === "clock-out" ? "Clock-out" : "Clock-in";

  const hasValidCoords =
    typeof params.latitude === "number" &&
    Number.isFinite(params.latitude) &&
    params.latitude >= -90 &&
    params.latitude <= 90 &&
    typeof params.longitude === "number" &&
    Number.isFinite(params.longitude) &&
    params.longitude >= -180 &&
    params.longitude <= 180;

  const distanceMeters = hasValidCoords
    ? Number(
        calculateHaversineDistanceMeters(
          params.latitude!,
          params.longitude!,
          geofence.latitude,
          geofence.longitude
        ).toFixed(2)
      )
    : null;

  if (params.allowRemoteOverride) {
    return {
      allowed: true,
      status: 200,
      geofence,
      distanceMeters,
      latitude: hasValidCoords ? params.latitude! : null,
      longitude: hasValidCoords ? params.longitude! : null,
      overrideUsed: true,
      punchMethod: "SUPER_ADMIN_OVERRIDE",
    };
  }

  if (params.allowUserExempt && params.preferAdminExempt) {
    return {
      allowed: true,
      status: 200,
      geofence,
      distanceMeters,
      latitude: hasValidCoords ? params.latitude! : null,
      longitude: hasValidCoords ? params.longitude! : null,
      overrideUsed: true,
      punchMethod: "ADMIN_EXEMPT",
    };
  }

  if (hasValidCoords && distanceMeters !== null && distanceMeters <= geofence.radiusMeters) {
    return {
      allowed: true,
      status: 200,
      geofence,
      distanceMeters,
      latitude: params.latitude!,
      longitude: params.longitude!,
      overrideUsed: false,
      punchMethod: "GPS",
    };
  }

  if (params.allowOfficeIpFallback) {
    return {
      allowed: true,
      status: 200,
      geofence,
      distanceMeters,
      latitude: hasValidCoords ? params.latitude! : null,
      longitude: hasValidCoords ? params.longitude! : null,
      overrideUsed: false,
      punchMethod: "OFFICE_IP",
    };
  }

  if (params.allowUserExempt) {
    return {
      allowed: true,
      status: 200,
      geofence,
      distanceMeters,
      latitude: hasValidCoords ? params.latitude! : null,
      longitude: hasValidCoords ? params.longitude! : null,
      overrideUsed: true,
      punchMethod: "ADMIN_EXEMPT",
    };
  }

  if (!hasValidCoords || distanceMeters === null) {
    return {
      allowed: false,
      status: 403,
      geofence,
      distanceMeters: null,
      latitude: null,
      longitude: null,
      overrideUsed: false,
      error: `${actionLabel} denied: Valid GPS location (within ${geofence.radiusMeters}m) or verified ${geofence.label} office network is required.`,
    };
  }

  return {
    allowed: false,
    status: 403,
    geofence,
    distanceMeters,
    latitude: params.latitude!,
    longitude: params.longitude!,
    overrideUsed: false,
    error: `${actionLabel} denied: You are ${Math.round(distanceMeters)}m away from the ${geofence.label} office (${geofence.radiusMeters}m limit) and outside the office network.`,
  };
}
