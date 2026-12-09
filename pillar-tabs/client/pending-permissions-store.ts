import { useSyncExternalStore } from "react";
import type { PendingPermissionEntry, PendingPermissionsSnapshot } from "../shared/permissions";

export interface PendingPermissionsState {
  readonly byWorkspaceId: ReadonlyMap<string, readonly PendingPermissionEntry[]>;
  readonly byAgentId: ReadonlySet<string>;
}

const EMPTY_STATE: PendingPermissionsState = {
  byWorkspaceId: new Map(),
  byAgentId: new Set(),
};

let currentState: PendingPermissionsState = EMPTY_STATE;
const listeners = new Set<() => void>();

function buildState(snapshot: PendingPermissionsSnapshot): PendingPermissionsState {
  if (snapshot.entries.length === 0) return EMPTY_STATE;
  const byWorkspaceId = new Map<string, PendingPermissionEntry[]>();
  const byAgentId = new Set<string>();
  for (const entry of snapshot.entries) {
    byAgentId.add(entry.agentId);
    const list = byWorkspaceId.get(entry.workspaceId);
    if (list) {
      list.push(entry);
    } else {
      byWorkspaceId.set(entry.workspaceId, [entry]);
    }
  }
  return { byWorkspaceId, byAgentId };
}

export function setPendingPermissionsSnapshot(snapshot: PendingPermissionsSnapshot): void {
  currentState = buildState(snapshot);
  for (const listener of listeners) {
    listener();
  }
}

export function clearPendingPermissionsStore(): void {
  currentState = EMPTY_STATE;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): PendingPermissionsState {
  return currentState;
}

export function usePendingPermissions(): PendingPermissionsState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
