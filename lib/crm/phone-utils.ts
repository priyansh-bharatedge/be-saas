/**
 * Shared pure phone-normalization and client-to-deal matching utilities.
 * Safe for both Client Components and Server Actions / Route Handlers.
 */

export interface ClientMatchCandidate {
  id: string;
  phone?: string | null;
  email?: string | null;
  companyId?: string | null;
  companyName?: string | null;
}

export interface DealMatchCandidate {
  id: string;
  dealNumber?: string | null;
  title: string;
  clientId?: string | null;
  companyId?: string | null;
  companyName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  totalValue?: number;
  amountReceived?: number;
  amountPending?: number;
}

/**
 * Strips non-digit characters (including +91, spaces, hyphens, parentheses)
 * and returns the normalized last 10 digits when >= 10 digits exist.
 */
export function normalizePhoneLast10(raw?: string | null): string {
  if (!raw) return "";
  const digits = String(raw).replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

export function doPhonesMatchLast10(
  phoneA?: string | null,
  phoneB?: string | null
): boolean {
  const normA = normalizePhoneLast10(phoneA);
  const normB = normalizePhoneLast10(phoneB);
  if (!normA || !normB) return false;
  return normA.length >= 8 && normA === normB;
}

function normalizeEmail(raw?: string | null): string {
  return (raw || "").trim().toLowerCase();
}

function normalizeCompanyName(raw?: string | null): string {
  return (raw || "").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Matches a Deal against a Client using ALL 5 OR conditions:
 * 1. deal.clientId === client.id
 * 2. deal.companyId === client.companyId (when present)
 * 3. Normalized last-10-digits of deal.contactPhone matching client.phone
 * 4. Case-insensitive deal.contactEmail matching client.email (when non-empty)
 * 5. Case-insensitive deal.companyName matching client.companyName (when non-empty)
 */
export function matchClientDealCriteria(
  deal: DealMatchCandidate,
  client: ClientMatchCandidate | null | undefined
): boolean {
  if (!client) return false;

  if (deal.clientId && deal.clientId === client.id) {
    return true;
  }

  if (client.companyId && deal.companyId && deal.companyId === client.companyId) {
    return true;
  }

  if (doPhonesMatchLast10(deal.contactPhone, client.phone)) {
    return true;
  }

  const clientEmail = normalizeEmail(client.email);
  const dealEmail = normalizeEmail(deal.contactEmail);
  if (clientEmail && dealEmail && clientEmail === dealEmail) {
    return true;
  }

  const clientCompany = normalizeCompanyName(client.companyName);
  const dealCompany = normalizeCompanyName(deal.companyName);
  if (clientCompany && dealCompany && clientCompany === dealCompany) {
    return true;
  }

  return false;
}

/**
 * Formats a Linked Client Deal option consistently across Payment modals:
 * `{dealNumber} — {companyName / title} (Total: ₹{totalValue} | Pending: ₹{amountPending})`
 */
export function formatLinkedDealOptionLabel(deal: DealMatchCandidate): string {
  const code = deal.dealNumber?.trim() || "Deal";
  const label = deal.companyName?.trim() || deal.title?.trim() || "Engagement Deal";
  const total = Number(deal.totalValue || 0).toLocaleString("en-IN");
  const pending = Number(deal.amountPending || 0).toLocaleString("en-IN");
  return `${code} — ${label} (Total: ₹${total} | Pending: ₹${pending})`;
}
