import type { ExtensionSupportStatus } from "@/lib/services/plugins";

export interface SupportStatusMeta {
  status: ExtensionSupportStatus;
  label: string;
  summary: string;
  badgeClassName: string;
}

export type EvidenceReference =
  | { kind: "link"; href: string }
  | { kind: "text"; text: string };

const SUPPORT_STATUS_DETAILS: Record<
  ExtensionSupportStatus,
  SupportStatusMeta
> = {
  compatible: {
    status: "compatible",
    label: "Compatible",
    summary: "Tested by KubeOrch for operational compatibility.",
    badgeClassName:
      "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  experimental: {
    status: "experimental",
    label: "Experimental",
    summary: "Early support; behavior and compatibility may change.",
    badgeClassName:
      "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  deprecated: {
    status: "deprecated",
    label: "Deprecated",
    summary: "Deprecated; support may be removed in a future release.",
    badgeClassName:
      "border-orange-500/40 bg-orange-500/10 text-orange-800 dark:text-orange-300",
  },
  unsupported: {
    status: "unsupported",
    label: "Unsupported",
    summary: "Not supported for operational use.",
    badgeClassName:
      "border-destructive/40 bg-destructive/10 text-destructive dark:text-red-300",
  },
  unknown: {
    status: "unknown",
    label: "Not verified",
    summary: "Operational compatibility has not been verified.",
    badgeClassName: "border-border bg-muted/50 text-muted-foreground",
  },
};

/**
 * Normalizes Core support statuses and treats missing or unrecognized values
 * conservatively as unverified.
 */
export function getSupportStatusMeta(status?: unknown): SupportStatusMeta {
  if (typeof status !== "string") {
    return SUPPORT_STATUS_DETAILS.unknown;
  }

  switch (status.trim().toLowerCase()) {
    case "compatible":
      return SUPPORT_STATUS_DETAILS.compatible;
    case "experimental":
      return SUPPORT_STATUS_DETAILS.experimental;
    case "deprecated":
      return SUPPORT_STATUS_DETAILS.deprecated;
    case "unsupported":
      return SUPPORT_STATUS_DETAILS.unsupported;
    case "unknown":
    default:
      return SUPPORT_STATUS_DETAILS.unknown;
  }
}

/**
 * Returns a trimmed non-empty string for optional extension metadata fields.
 */
export function getOptionalExtensionText(value?: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Validates compatibility evidence references. Explicit HTTP(S) URLs without
 * embedded credentials render as links, safe non-URL references (such as issue
 * or doc paths) render as plain text, and unsafe URI schemes are rejected.
 */
export function resolveEvidenceReference(
  value?: unknown
): EvidenceReference | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed.length > 512 ||
    trimmed.startsWith("//") ||
    /[\u0000-\u001f\u007f\\]/.test(trimmed)
  ) {
    return null;
  }

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
  if (schemeMatch) {
    try {
      const parsed = new URL(trimmed);
      if (
        !["https:", "http:"].includes(parsed.protocol) ||
        !parsed.hostname ||
        parsed.username ||
        parsed.password
      ) {
        return null;
      }
      return { kind: "link", href: parsed.toString() };
    } catch {
      return null;
    }
  }

  return { kind: "text", text: trimmed };
}
