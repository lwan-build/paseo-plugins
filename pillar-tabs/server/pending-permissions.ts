import type { PaseoApi } from "@getpaseo/client";
import type { PendingPermissionEntry, PendingPermissionsSnapshot } from "../shared/permissions";

interface AgentPermissionRecord {
  workspaceId: string;
  requestIds: Set<string>;
}

type SnapshotListener = (snapshot: PendingPermissionsSnapshot) => void;

export class PendingPermissionTracker {
  private readonly records = new Map<string, AgentPermissionRecord>();
  private readonly listeners = new Set<SnapshotListener>();
  private hydratePromise: Promise<void> | null = null;
  private hydrated = false;

  snapshot(): PendingPermissionsSnapshot {
    const entries: PendingPermissionEntry[] = [];
    for (const [agentId, record] of this.records.entries()) {
      if (record.requestIds.size > 0) {
        entries.push({
          agentId,
          workspaceId: record.workspaceId,
          count: record.requestIds.size,
        });
      }
    }
    entries.sort((left, right) =>
      left.workspaceId.localeCompare(right.workspaceId) ||
      left.agentId.localeCompare(right.agentId),
    );
    return { entries };
  }

  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.snapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  async ensureHydrated(paseo: PaseoApi): Promise<void> {
    if (this.hydrated) return;
    if (this.hydratePromise) {
      await this.hydratePromise;
      return;
    }
    this.hydratePromise = this.hydrateFromDaemon(paseo).finally(() => {
      this.hydratePromise = null;
    });
    await this.hydratePromise;
  }

  private async hydrateFromDaemon(paseo: PaseoApi): Promise<void> {
    try {
      const result = await paseo.agents.list({
        filter: {
          statuses: ["running", "idle", "initializing"],
          includeArchived: false,
          includeBackground: false,
        },
      });
      let changed = false;
      for (const entry of result.entries) {
        const agent = entry.agent;
        if (!agent.workspaceId) continue;
        let pending = agent.pendingPermissions ?? [];
        if (pending.length === 0 && agent.status === "running") {
          const refreshed = await paseo.agents.ref(agent.id).refresh().catch(() => null);
          pending = refreshed?.agent.pendingPermissions ?? [];
        }
        if (pending.length === 0) continue;
        let record = this.records.get(agent.id);
        if (!record) {
          record = { workspaceId: agent.workspaceId, requestIds: new Set() };
          this.records.set(agent.id, record);
        } else {
          record.workspaceId = agent.workspaceId;
        }
        for (const req of pending) {
          if (!record.requestIds.has(req.id)) {
            record.requestIds.add(req.id);
            changed = true;
          }
        }
      }
      this.hydrated = true;
      console.log(
        `[pillar-tabs] Hydrated pending permissions: ${this.records.size} agent(s) across ${result.entries.length} active agent(s)`,
      );
      if (changed) this.emit();
    } catch (error) {
      console.error("[pillar-tabs] Failed to hydrate pending permissions:", error);
    }
  }

  recordPending(agentId: string, workspaceId: string | null, requestId: string): void {
    if (!workspaceId) return;
    let record = this.records.get(agentId);
    if (!record) {
      record = { workspaceId, requestIds: new Set() };
      this.records.set(agentId, record);
    } else {
      record.workspaceId = workspaceId;
    }
    if (!record.requestIds.has(requestId)) {
      record.requestIds.add(requestId);
      this.emit();
    }
  }

  resolvePending(agentId: string, requestId: string): void {
    const record = this.records.get(agentId);
    if (!record) return;
    if (record.requestIds.delete(requestId)) {
      if (record.requestIds.size === 0) {
        this.records.delete(agentId);
      }
      this.emit();
    }
  }

  clearAgent(agentId: string): void {
    if (this.records.delete(agentId)) {
      this.emit();
    }
  }
}
