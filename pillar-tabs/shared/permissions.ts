import { defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

export const READ_LATER_METADATA_KEY = "pillar-tabs.readLater";
export const HANDOFF_ATTENTION_METADATA_KEY = "pillar-tabs.handoffAttention";
export const PARENT_AGENT_ID_LABEL = "paseo.parent-agent-id";

export type HandoffAttentionKind = "finished" | "failed";

export function isHandoffTitle(title: string | null | undefined): boolean {
  return typeof title === "string" && /^\[handoff\]/i.test(title.trim());
}

export function hasParentAgentLink(agent: {
  readonly parentAgentId?: string | null;
  readonly parentAgent?: { readonly id: string } | null;
  readonly labels?: Readonly<Record<string, unknown>> | null;
}): boolean {
  if (typeof agent.parentAgentId === "string" && agent.parentAgentId.trim().length > 0) {
    return true;
  }
  if (agent.parentAgent !== null && agent.parentAgent !== undefined) {
    return true;
  }
  const labelParent = agent.labels?.[PARENT_AGENT_ID_LABEL];
  return typeof labelParent === "string" && labelParent.trim().length > 0;
}

export function isUndetachedHandoff(agent: {
  readonly background?: boolean;
  readonly title?: string | null;
  readonly parentAgentId?: string | null;
  readonly parentAgent?: { readonly id: string } | null;
  readonly labels?: Readonly<Record<string, unknown>> | null;
}): boolean {
  return !agent.background && isHandoffTitle(agent.title) && hasParentAgentLink(agent);
}

/** Root/detached sessions and un-detached [Handoff] sessions surface; helper subagents stay quiet. */
export function isSurfacedSession(agent: {
  readonly background?: boolean;
  readonly title?: string | null;
  readonly parentAgentId?: string | null;
  readonly parentAgent?: { readonly id: string } | null;
  readonly labels?: Readonly<Record<string, unknown>> | null;
}): boolean {
  return !agent.background && (!hasParentAgentLink(agent) || isHandoffTitle(agent.title));
}

export function getHandoffAttentionKind(
  metadata: Readonly<Record<string, unknown>> | null | undefined,
): HandoffAttentionKind | null {
  const raw = metadata?.[HANDOFF_ATTENTION_METADATA_KEY];
  if (raw === "finished" || raw === "failed") return raw;
  if (typeof raw === "object" && raw !== null && "kind" in raw) {
    const kind = (raw as { readonly kind?: unknown }).kind;
    if (kind === "finished" || kind === "failed") return kind;
  }
  return null;
}

export const pendingPermissionEntrySchema = z.object({
  agentId: z.string(),
  workspaceId: z.string(),
  count: z.number().int().positive(),
});

export type PendingPermissionEntry = z.infer<typeof pendingPermissionEntrySchema>;

export const pendingPermissionsSnapshotSchema = z.object({
  entries: z.array(pendingPermissionEntrySchema),
});

export type PendingPermissionsSnapshot = z.infer<typeof pendingPermissionsSnapshotSchema>;

export const pendingPermissionsWatch = defineSubscription({
  name: "permissions.watch",
  input: z.object({}),
  event: pendingPermissionsSnapshotSchema,
});
