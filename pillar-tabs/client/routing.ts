import type {
  PluginAgentSnapshot,
  PluginProjectSnapshot,
  PluginWorkspaceSnapshot,
  WorkspaceIndicator,
} from "@getpaseo/plugin";
import type { Group, ProjectRef } from "@getpaseo/plugin/client";
import { ALL_TAB, OTHER_TAB, type PillarConfig } from "../shared/pillars-settings";
import { readLaterTimestamp } from "./read-later-control";

export type EffectiveIndicator = WorkspaceIndicator | "read_later";
export type HandoffLiveIndicator = "failed" | "attention" | "running" | null;

export interface StatusRollup {
  readonly needsInput: number;
  readonly failed: number;
  readonly readyToReview: number;
  readonly readLater: number;
  readonly running: number;
}

export const EMPTY_ROLLUP: StatusRollup = Object.freeze({
  needsInput: 0,
  failed: 0,
  readyToReview: 0,
  readLater: 0,
  running: 0,
});

interface ProjectRank {
  readonly pillarRank: number;
  readonly projectRank: number;
}

export interface PillarRoutingIndex {
  readonly pillars: readonly PillarConfig[];
  resolvePillarIds(displayName: string): readonly string[];
  compareProjects(left: PluginProjectSnapshot, right: PluginProjectSnapshot): number;
  statusGroupKeysForWorkspace(
    workspace: PluginWorkspaceSnapshot,
    hasPendingPermission: boolean,
    hasReadLater: boolean,
    handoffIndicator?: HandoffLiveIndicator,
  ): readonly string[];
}

export function createPillarRoutingIndex(pillars: readonly PillarConfig[]): PillarRoutingIndex {
  const projectToPillars = new Map<string, string[]>();
  const projectRanks = new Map<string, ProjectRank>();

  pillars.forEach((pillar, pillarRank) => {
    pillar.projects.forEach((rawName, projectRank) => {
      const name = rawName.trim();
      if (!name) return;
      const existing = projectToPillars.get(name);
      if (existing) {
        if (!existing.includes(pillar.id)) existing.push(pillar.id);
      } else {
        projectToPillars.set(name, [pillar.id]);
      }
      if (!projectRanks.has(name)) {
        projectRanks.set(name, { pillarRank, projectRank });
      }
    });
  });

  function resolvePillarIds(displayName: string): readonly string[] {
    if (pillars.length === 0) return [];
    const matched = projectToPillars.get(displayName.trim());
    return matched && matched.length > 0 ? matched : [OTHER_TAB.id];
  }

  function compareProjects(left: PluginProjectSnapshot, right: PluginProjectSnapshot): number {
    const leftRank = projectRanks.get(left.displayName.trim());
    const rightRank = projectRanks.get(right.displayName.trim());

    const leftPillar = leftRank ? leftRank.pillarRank : pillars.length;
    const rightPillar = rightRank ? rightRank.pillarRank : pillars.length;
    if (leftPillar !== rightPillar) return leftPillar - rightPillar;

    if (leftRank && rightRank && leftRank.projectRank !== rightRank.projectRank) {
      return leftRank.projectRank - rightRank.projectRank;
    }

    const byName = left.displayName.localeCompare(right.displayName);
    if (byName !== 0) return byName;

    const byHost = left.hostId.localeCompare(right.hostId);
    if (byHost !== 0) return byHost;

    return left.ref.key.localeCompare(right.ref.key);
  }

  function statusGroupKeysForWorkspace(
    workspace: PluginWorkspaceSnapshot,
    hasPendingPermission: boolean,
    hasReadLater: boolean,
    handoffIndicator: HandoffLiveIndicator = null,
  ): readonly string[] {
    const pillarIds = resolvePillarIds(workspace.projectDisplayName);
    const buckets: EffectiveIndicator[] = [];

    const liveIndicator = resolveEffectiveIndicator(
      workspace.indicator,
      hasPendingPermission,
      false,
      handoffIndicator,
    );
    if (liveIndicator !== "done") {
      buckets.push(liveIndicator);
    }
    if (hasReadLater) {
      buckets.push("read_later");
    }

    const keys: string[] = [];
    for (const bucket of buckets) {
      keys.push(`tab:${ALL_TAB.id}|${bucket}`);
      for (const pillarId of pillarIds) {
        keys.push(`tab:${pillarId}|${bucket}`);
      }
      keys.push(`proj:${workspace.project.key}|${bucket}`);
    }
    return keys;
  }

  return {
    pillars,
    resolvePillarIds,
    compareProjects,
    statusGroupKeysForWorkspace,
  };
}

export function resolveEffectiveIndicator(
  indicator: WorkspaceIndicator,
  hasPendingPermission: boolean,
  hasReadLater: boolean,
  handoffIndicator: HandoffLiveIndicator = null,
): EffectiveIndicator {
  if (hasPendingPermission || indicator === "needs_input") return "needs_input";
  if (indicator === "failed" || handoffIndicator === "failed") return "failed";
  if (indicator === "attention" || handoffIndicator === "attention") return "attention";
  if (indicator === "running" || handoffIndicator === "running") return "running";
  if (hasReadLater) return "read_later";
  return "done";
}

export function compareWorkspaces(
  left: PluginWorkspaceSnapshot,
  right: PluginWorkspaceSnapshot,
): number {
  const leftPinned = left.pinnedAt !== null;
  const rightPinned = right.pinnedAt !== null;
  if (leftPinned !== rightPinned) return leftPinned ? -1 : 1;

  const leftPrimary = left.kind === "local_checkout";
  const rightPrimary = right.kind === "local_checkout";
  if (leftPrimary !== rightPrimary) return leftPrimary ? -1 : 1;

  const leftTime = left.lastPromptAt ?? left.createdAt;
  const rightTime = right.lastPromptAt ?? right.createdAt;
  if (leftTime !== rightTime) {
    if (leftTime === null) return 1;
    if (rightTime === null) return -1;
    const byTime = rightTime.localeCompare(leftTime);
    if (byTime !== 0) return byTime;
  }

  const leftLabel = left.title ?? left.name;
  const rightLabel = right.title ?? right.name;
  const byLabel = leftLabel.localeCompare(rightLabel);
  if (byLabel !== 0) return byLabel;

  return left.ref.key.localeCompare(right.ref.key);
}

function liveIndicatorRank(indicator: EffectiveIndicator): number {
  switch (indicator) {
    case "needs_input":
      return 0;
    case "failed":
      return 1;
    case "attention":
      return 2;
    case "running":
      return 3;
    case "read_later":
      return 4;
    case "done":
      return 5;
  }
}

export function createLiveWorkspaceComparator(
  hasPendingPermission: (workspace: PluginWorkspaceSnapshot) => boolean,
  getHandoffIndicator: (workspace: PluginWorkspaceSnapshot) => HandoffLiveIndicator = () => null,
): (left: PluginWorkspaceSnapshot, right: PluginWorkspaceSnapshot) => number {
  return (left, right) => {
    const leftIndicator = resolveEffectiveIndicator(
      left.indicator,
      hasPendingPermission(left),
      false,
      getHandoffIndicator(left),
    );
    const rightIndicator = resolveEffectiveIndicator(
      right.indicator,
      hasPendingPermission(right),
      false,
      getHandoffIndicator(right),
    );
    const rankDiff = liveIndicatorRank(leftIndicator) - liveIndicatorRank(rightIndicator);
    if (rankDiff !== 0) return rankDiff;

    const leftTime = left.statusEnteredAt ?? left.lastPromptAt ?? left.createdAt;
    const rightTime = right.statusEnteredAt ?? right.lastPromptAt ?? right.createdAt;
    if (leftTime !== rightTime) {
      if (leftTime === null) return 1;
      if (rightTime === null) return -1;
      const byTime = rightTime.localeCompare(leftTime);
      if (byTime !== 0) return byTime;
    }

    const byProject = left.projectDisplayName.localeCompare(right.projectDisplayName);
    if (byProject !== 0) return byProject;

    const leftLabel = left.title ?? left.name;
    const rightLabel = right.title ?? right.name;
    const byLabel = leftLabel.localeCompare(rightLabel);
    if (byLabel !== 0) return byLabel;

    return left.ref.key.localeCompare(right.ref.key);
  };
}

export function compareReadLaterAgents(
  left: PluginAgentSnapshot,
  right: PluginAgentSnapshot,
): number {
  const leftTime = readLaterTimestamp(left.metadata) ?? left.lastActivityAt ?? left.updatedAt;
  const rightTime = readLaterTimestamp(right.metadata) ?? right.lastActivityAt ?? right.updatedAt;
  if (leftTime !== rightTime) {
    const byTime = rightTime.localeCompare(leftTime);
    if (byTime !== 0) return byTime;
  }
  return left.ref.key.localeCompare(right.ref.key);
}

export interface PartitionedProjects {
  readonly active: readonly ProjectRef[];
  readonly dormant: readonly ProjectRef[];
}

function activeProjectTier(rollup: StatusRollup): number {
  if (rollup.needsInput > 0) return 0;
  if (rollup.failed > 0) return 1;
  if (rollup.readyToReview > 0) return 2;
  if (rollup.readLater > 0) return 3;
  if (rollup.running > 0) return 4;
  return 5;
}

export function partitionProjectsByActivity(
  projects: readonly ProjectRef[],
  openCounts: ReadonlyMap<string, number>,
  rollups: ReadonlyMap<string, StatusRollup>,
): PartitionedProjects {
  const activeWithIndex: { ref: ProjectRef; tier: number; index: number }[] = [];
  const dormant: ProjectRef[] = [];

  projects.forEach((ref, index) => {
    const openCount = openCounts.get(ref.key) ?? 0;
    if (openCount > 0) {
      const rollup = rollups.get(`proj:${ref.key}`) ?? EMPTY_ROLLUP;
      activeWithIndex.push({ ref, tier: activeProjectTier(rollup), index });
    } else {
      dormant.push(ref);
    }
  });

  activeWithIndex.sort((left, right) => {
    if (left.tier !== right.tier) return left.tier - right.tier;
    return left.index - right.index;
  });

  return {
    active: activeWithIndex.map((entry) => entry.ref),
    dormant,
  };
}

interface MutableRollup {
  needsInput: number;
  failed: number;
  readyToReview: number;
  readLater: number;
  running: number;
}

function addIndicatorCount(
  target: MutableRollup,
  indicator: EffectiveIndicator,
  count: number,
): void {
  switch (indicator) {
    case "needs_input":
      target.needsInput += count;
      break;
    case "failed":
      target.failed += count;
      break;
    case "attention":
      target.readyToReview += count;
      break;
    case "read_later":
      target.readLater += count;
      break;
    case "running":
      target.running += count;
      break;
    case "done":
      break;
  }
}

export function buildStatusRollups(
  groups: readonly Group<{ readonly key: string }>[],
): ReadonlyMap<string, StatusRollup> {
  const map = new Map<string, MutableRollup>();
  for (const group of groups) {
    const separatorIndex = group.key.lastIndexOf("|");
    if (separatorIndex === -1) continue;
    const bucketKey = group.key.slice(0, separatorIndex);
    const indicator = group.key.slice(separatorIndex + 1) as EffectiveIndicator;
    let rollup = map.get(bucketKey);
    if (!rollup) {
      rollup = {
        needsInput: 0,
        failed: 0,
        readyToReview: 0,
        readLater: 0,
        running: 0,
      };
      map.set(bucketKey, rollup);
    }
    addIndicatorCount(rollup, indicator, group.items.length);
  }
  return map;
}
