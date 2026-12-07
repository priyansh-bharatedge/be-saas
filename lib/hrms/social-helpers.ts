export interface SocialReactionDefinition {
  type: "LIKE" | "CELEBRATE" | "LOVE" | "FIRE";
  emoji: string;
  label: string;
}

export const SOCIAL_REACTIONS: SocialReactionDefinition[] = [
  { type: "LIKE", emoji: "👍", label: "Like" },
  { type: "CELEBRATE", emoji: "👏", label: "Celebrate" },
  { type: "LOVE", emoji: "❤️", label: "Love" },
  { type: "FIRE", emoji: "🔥", label: "Fire" },
];

const REACTION_ALIAS_MAP = new Map<string, SocialReactionDefinition>();
for (const r of SOCIAL_REACTIONS) {
  REACTION_ALIAS_MAP.set(r.emoji, r);
  REACTION_ALIAS_MAP.set(r.type, r);
  REACTION_ALIAS_MAP.set(r.label.toUpperCase(), r);
}
REACTION_ALIAS_MAP.set("❤", SOCIAL_REACTIONS[2]);
REACTION_ALIAS_MAP.set("HEART", SOCIAL_REACTIONS[2]);
REACTION_ALIAS_MAP.set("🎉", SOCIAL_REACTIONS[1]);

export function resolveSocialReaction(
  raw?: string | null
): SocialReactionDefinition | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return (
    REACTION_ALIAS_MAP.get(trimmed) ||
    REACTION_ALIAS_MAP.get(trimmed.toUpperCase()) ||
    null
  );
}

export function formatSocialIstTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })} IST`;
}
