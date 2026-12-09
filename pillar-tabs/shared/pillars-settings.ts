import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const ALL_TAB = {
  id: "all",
  label: "All",
  fullLabel: "All",
} as const;

export const OTHER_TAB = {
  id: "other",
  label: "Other",
  fullLabel: "Other",
} as const;

export const RESERVED_TAB_IDS = new Set<string>([ALL_TAB.id, OTHER_TAB.id]);
export const MAX_PILLARS = 12;
export const MAX_PROJECTS_PER_PILLAR = 200;

export const TAB_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,47}$/;

export const pillarDefinitionSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(TAB_ID_PATTERN, "Tab ID must be lowercase letters, numbers, hyphens, or underscores.")
    .refine((id) => !RESERVED_TAB_IDS.has(id), "Tab ID 'all' and 'other' are reserved."),
  label: z.string().trim().min(1, "Short label is required.").max(24),
  fullLabel: z.string().trim().min(1, "Full label is required.").max(64),
  row: z.union([z.literal(1), z.literal(2)]).default(1),
  projects: z.array(z.string().trim().min(1).max(120)).max(MAX_PROJECTS_PER_PILLAR).default([]),
});

export type PillarConfig = z.output<typeof pillarDefinitionSchema>;

export const pillarTabsSettingsSchema = z.object({
  pillars: z
    .array(pillarDefinitionSchema)
    .max(MAX_PILLARS)
    .default([])
    .refine(
      (items) => new Set(items.map((item) => item.id)).size === items.length,
      "Each pillar tab must have a unique ID.",
    ),
  showOtherWhenEmpty: z.boolean().default(false),
  allTabRow: z.union([z.literal(1), z.literal(2)]).default(2),
});

export type PillarTabsSettings = z.output<typeof pillarTabsSettingsSchema>;

export const pillarTabsSettings = defineSettings({
  id: "pillars",
  scope: "host",
  version: 1,
  schema: pillarTabsSettingsSchema,
});

export function slugifyTabId(rawLabel: string, takenIds: ReadonlySet<string>): string {
  const base = rawLabel
    .trim()
    .toLowerCase()
    .replace(/&/g, "-and-")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const candidateBase =
    base && !RESERVED_TAB_IDS.has(base) ? base : `tab-${takenIds.size + 1}`;
  if (!takenIds.has(candidateBase) && !RESERVED_TAB_IDS.has(candidateBase)) {
    return candidateBase;
  }
  let suffix = 2;
  while (takenIds.has(`${candidateBase}-${suffix}`) || RESERVED_TAB_IDS.has(`${candidateBase}-${suffix}`)) {
    suffix += 1;
  }
  return `${candidateBase}-${suffix}`;
}

/** Parse newline-separated project display names while preserving order and deduplicating. */
export function parseProjectLines(raw: string): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    output.push(trimmed);
  }
  return output;
}
