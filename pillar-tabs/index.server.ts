import type { PluginServerContext } from "@getpaseo/plugin/server";
import { PendingPermissionTracker } from "./server/pending-permissions";
import {
  HANDOFF_ATTENTION_METADATA_KEY,
  getHandoffAttentionKind,
  hasParentAgentLink,
  isHandoffTitle,
  pendingPermissionsWatch,
} from "./shared/permissions";
import { pillarTabsSettings } from "./shared/pillars-settings";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(pillarTabsSettings);

  const tracker = new PendingPermissionTracker();

  const removeBefore = server.addHook("agent.permission.before", async ({ agent, request }) => {
    if (agent.background) return;
    tracker.recordPending(agent.id, agent.workspaceId, request.id);
  });

  const removeAfter = server.addHook("agent.permission.after", async ({ agent, requestId }) => {
    tracker.resolvePending(agent.id, requestId);
  });

  const removeTurnBefore = server.addHook("agent.turn.before", async ({ agent }, { paseo }) => {
    tracker.clearAgent(agent.id);
    if (getHandoffAttentionKind(agent.metadata) !== null) {
      await paseo.agents.ref(agent.id).setMetadata({
        [HANDOFF_ATTENTION_METADATA_KEY]: null,
      });
    }
  });

  const removeTurnAfter = server.addHook(
    "agent.turn.after",
    async ({ agent, outcome }, { paseo }) => {
      tracker.clearAgent(agent.id);
      if (agent.background) return;

      let title = agent.title;
      if (title && !isHandoffTitle(title)) return;

      let isDelegated = hasParentAgentLink(agent);
      if (!title || !isDelegated) {
        const refreshed = await paseo.agents
          .ref(agent.id)
          .refresh()
          .catch(() => null);
        if (refreshed?.agent) {
          title = title ?? refreshed.agent.title ?? null;
          isDelegated = isDelegated || hasParentAgentLink(refreshed.agent);
        }
      }

      if (!isDelegated || !isHandoffTitle(title)) return;

      if (outcome.kind === "completed") {
        await paseo.agents.ref(agent.id).setMetadata({
          [HANDOFF_ATTENTION_METADATA_KEY]: {
            kind: "finished",
            at: new Date().toISOString(),
          },
        });
      } else if (outcome.kind === "failed") {
        await paseo.agents.ref(agent.id).setMetadata({
          [HANDOFF_ATTENTION_METADATA_KEY]: {
            kind: "failed",
            at: new Date().toISOString(),
          },
        });
      } else if (getHandoffAttentionKind(agent.metadata) !== null) {
        await paseo.agents.ref(agent.id).setMetadata({
          [HANDOFF_ATTENTION_METADATA_KEY]: null,
        });
      }
    },
  );

  const removeClose = server.addHook("agent.close.after", async ({ agent }) => {
    tracker.clearAgent(agent.id);
  });

  const removeArchive = server.addHook("agent.archive.after", async ({ agent }) => {
    tracker.clearAgent(agent.id);
  });

  server.handle(pendingPermissionsWatch, (_input, { paseo, push, signal }) => {
    const unsubscribe = tracker.subscribe((snapshot) => {
      if (signal.aborted) return;
      void push(snapshot);
    });

    signal.addEventListener("abort", unsubscribe, { once: true });

    void (async () => {
      await tracker.ensureHydrated(paseo);
      if (signal.aborted) return;
      await push(tracker.snapshot());
    })().catch((error) => {
      console.error("[pillar-tabs] Pending permission subscription push failed:", error);
    });
  });

  return () => {
    removeBefore();
    removeAfter();
    removeTurnBefore();
    removeTurnAfter();
    removeClose();
    removeArchive();
  };
}
