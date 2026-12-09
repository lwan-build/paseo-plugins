import type { PluginTheme, WorkspaceIndicator } from "@getpaseo/plugin";
import {
  useAgent,
  useAgents,
  usePaseo,
  useProject,
  useProjects,
  useSettings,
  useWorkspace,
  useWorkspaces,
  type AgentRef,
  type PluginSidebarViewProps,
  type ProjectRef,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import {
  HANDOFF_ATTENTION_METADATA_KEY,
  READ_LATER_METADATA_KEY,
  getHandoffAttentionKind,
  isSurfacedSession,
  isUndetachedHandoff,
} from "../shared/permissions";
import {
  ALL_TAB,
  OTHER_TAB,
  type PillarConfig,
  pillarTabsSettings,
} from "../shared/pillars-settings";
import { sidebarPreferences } from "../shared/preferences";
import { usePendingPermissions } from "./pending-permissions-store";
import { isMarkedReadLater } from "./read-later-control";
import {
  EMPTY_ROLLUP,
  buildStatusRollups,
  compareReadLaterAgents,
  compareWorkspaces,
  createLiveWorkspaceComparator,
  createPillarRoutingIndex,
  partitionProjectsByActivity,
  resolveEffectiveIndicator,
  type EffectiveIndicator,
  type HandoffLiveIndicator,
  type StatusRollup,
} from "./routing";
import { resolveStatusDots, type StatusDotPalette } from "./theme";

interface TabItem {
  readonly id: string;
  readonly label: string;
  readonly fullLabel: string;
  readonly row: 1 | 2;
}

type TargetAgentResolver = (
  workspaceKey: string,
  indicator: EffectiveIndicator,
) => AgentRef | null;

const EMPTY_PILLARS: readonly PillarConfig[] = Object.freeze([]);

type ClientPlatform = PluginSidebarViewProps["layout"]["platform"];

/**
 * Editorial serif and humanist sans pairing:
 *   - Headers: Cormorant Garamond 600 on desktop/web, Georgia on iOS, serif on Android.
 *   - Body and UI chrome: Inter on desktop/web, native humanist sans on iOS/Android.
 */
function headingSerifFamily(platform: ClientPlatform): string {
  if (platform === "web") return '"Cormorant Garamond", Georgia, serif';
  if (platform === "ios") return "Georgia";
  return "serif";
}

function bodySansFamily(platform: ClientPlatform): string | undefined {
  if (platform === "web") return "Inter, -apple-system, BlinkMacSystemFont, sans-serif";
  return undefined;
}

function sameStringArray(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function describeRollup(rollup: StatusRollup): string {
  const parts: string[] = [];
  if (rollup.needsInput > 0) parts.push(`${rollup.needsInput} awaiting allow`);
  if (rollup.failed > 0) parts.push(`${rollup.failed} failed`);
  if (rollup.readyToReview > 0) parts.push(`${rollup.readyToReview} ready to review`);
  if (rollup.readLater > 0) parts.push(`${rollup.readLater} read later`);
  if (rollup.running > 0) parts.push(`${rollup.running} running`);
  return parts.join(", ");
}

function fallbackIndicatorText(indicator: EffectiveIndicator): string {
  switch (indicator) {
    case "needs_input":
      return "Allow";
    case "failed":
      return "Failed";
    case "attention":
      return "Ready to review";
    case "read_later":
      return "Read later";
    case "running":
      return "Running";
    case "done":
      return "Idle";
  }
}

function resolveStatusLabel(
  effectiveIndicator: EffectiveIndicator,
  workspaceIndicator: WorkspaceIndicator,
  hasPendingOverride: boolean,
  paseoLabel: string | null,
): string {
  if (hasPendingOverride) return "Allow";
  if (effectiveIndicator === "read_later") return "Read later";
  if (effectiveIndicator !== workspaceIndicator) {
    return fallbackIndicatorText(effectiveIndicator);
  }
  return paseoLabel ?? fallbackIndicatorText(effectiveIndicator);
}

function firstItemByGroupKey(
  groups: readonly { readonly key: string; readonly items: readonly AgentRef[] }[],
): ReadonlyMap<string, AgentRef> {
  const map = new Map<string, AgentRef>();
  for (const group of groups) {
    const first = group.items[0];
    if (first) map.set(group.key, first);
  }
  return map;
}

function RollupDots({
  rollup,
  dots,
}: {
  rollup: StatusRollup;
  dots: StatusDotPalette;
}) {
  if (
    rollup.needsInput === 0 &&
    rollup.failed === 0 &&
    rollup.readyToReview === 0 &&
    rollup.readLater === 0 &&
    rollup.running === 0
  ) {
    return null;
  }
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
      {rollup.needsInput > 0 ? (
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            borderWidth: 1,
            borderColor: dots.needsInput,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <View
            style={{
              width: 4,
              height: 4,
              borderRadius: 2,
              backgroundColor: dots.needsInput,
            }}
          />
        </View>
      ) : null}
      {rollup.failed > 0 ? (
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: dots.failed,
          }}
        />
      ) : null}
      {rollup.readyToReview > 0 ? (
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: dots.readyToReview,
          }}
        />
      ) : null}
      {rollup.readLater > 0 ? (
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: dots.readLater,
          }}
        />
      ) : null}
      {rollup.running > 0 ? (
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: dots.running,
          }}
        />
      ) : null}
    </View>
  );
}

function WorkspaceStatusDot({
  indicator,
  theme,
  dots,
}: {
  indicator: EffectiveIndicator;
  theme: PluginTheme;
  dots: StatusDotPalette;
}) {
  if (indicator === "done") {
    return (
      <View style={{ width: 10, height: 10, alignItems: "center", justifyContent: "center" }}>
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            borderWidth: 1.25,
            borderColor: theme.colors.border,
          }}
        />
      </View>
    );
  }

  if (indicator === "needs_input") {
    return (
      <View style={{ width: 10, height: 10, alignItems: "center", justifyContent: "center" }}>
        <View
          style={{
            width: 10,
            height: 10,
            borderRadius: 5,
            borderWidth: 1.25,
            borderColor: dots.needsInput,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <View
            style={{
              width: 5,
              height: 5,
              borderRadius: 2.5,
              backgroundColor: dots.needsInput,
            }}
          />
        </View>
      </View>
    );
  }

  const color =
    indicator === "failed"
      ? dots.failed
      : indicator === "attention"
        ? dots.readyToReview
        : indicator === "read_later"
          ? dots.readLater
          : dots.running;

  return (
    <View style={{ width: 10, height: 10, alignItems: "center", justifyContent: "center" }}>
      <View
        style={{
          width: 7,
          height: 7,
          borderRadius: 3.5,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

function LiveWorkspaceRow({
  reference,
  isSelected,
  hasPendingOverride,
  handoffIndicator,
  resolveTargetAgent,
  navigation,
  theme,
  dots,
  compact,
  serifFont,
  sansFont,
  webPlatform,
}: {
  reference: WorkspaceRef;
  isSelected: boolean;
  hasPendingOverride: boolean;
  handoffIndicator: HandoffLiveIndicator;
  resolveTargetAgent: TargetAgentResolver;
  navigation: PluginSidebarViewProps["navigation"];
  theme: PluginTheme;
  dots: StatusDotPalette;
  compact: boolean;
  serifFont: string;
  sansFont: string | undefined;
  webPlatform: boolean;
}) {
  const workspace = useWorkspace(reference, (item) => ({
    projectName: item.projectDisplayName,
    label: item.title ?? item.name,
    indicator: item.indicator,
    indicatorLabel: item.indicatorLabel,
  }));

  const effectiveIndicator = workspace
    ? resolveEffectiveIndicator(
        workspace.indicator,
        hasPendingOverride,
        false,
        handoffIndicator,
      )
    : "done";

  const targetAgentRef = resolveTargetAgent(reference.key, effectiveIndicator);

  const handlePress = useCallback(() => {
    if (targetAgentRef) {
      navigation.openAgent(targetAgentRef);
    } else {
      navigation.openWorkspace(reference);
    }
  }, [navigation, targetAgentRef, reference]);

  if (!workspace) return null;

  const statusText = resolveStatusLabel(
    effectiveIndicator,
    workspace.indicator,
    hasPendingOverride,
    workspace.indicatorLabel,
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={`Open ${workspace.projectName}, ${workspace.label}, ${statusText}`}
      onPress={handlePress}
      style={({ pressed }) => ({
        marginHorizontal: 8,
        paddingLeft: isSelected ? 8 : 10,
        paddingRight: 10,
        paddingVertical: compact ? 7 : 5,
        borderRadius: 2,
        borderLeftWidth: isSelected ? 2 : 0,
        borderLeftColor: theme.colors.accent,
        backgroundColor: isSelected
          ? theme.colors.surface1
          : pressed
            ? theme.colors.surface2
            : undefined,
        gap: 1,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
        <WorkspaceStatusDot indicator={effectiveIndicator} theme={theme} dots={dots} />
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            fontFamily: serifFont,
            color: theme.colors.foreground,
            fontSize: webPlatform ? 13.5 : 13,
            lineHeight: 17,
            fontWeight: "600",
          }}
        >
          {workspace.projectName}
        </Text>
      </View>
      <Text
        numberOfLines={1}
        style={{
          paddingLeft: 17,
          fontFamily: sansFont,
          color:
            effectiveIndicator === "needs_input"
              ? dots.needsInput
              : theme.colors.foregroundMuted,
          fontSize: 11,
          lineHeight: 15,
          fontWeight: effectiveIndicator === "needs_input" ? "600" : "400",
        }}
      >
        {`${workspace.label} · ${statusText}`}
      </Text>
    </Pressable>
  );
}

function LiveWorkspacesTray({
  references,
  collapsed,
  onToggleCollapse,
  pendingWorkspaceIds,
  pendingAgentByWorkspaceKey,
  handoffIndicatorByWorkspaceKey,
  resolveTargetAgent,
  view,
  dots,
  serifFont,
  sansFont,
}: {
  references: readonly WorkspaceRef[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  pendingWorkspaceIds: ReadonlySet<string>;
  pendingAgentByWorkspaceKey: ReadonlyMap<string, AgentRef>;
  handoffIndicatorByWorkspaceKey: ReadonlyMap<string, HandoffLiveIndicator>;
  resolveTargetAgent: TargetAgentResolver;
  view: PluginSidebarViewProps;
  dots: StatusDotPalette;
  serifFont: string;
  sansFont: string | undefined;
}) {
  if (references.length === 0) return null;

  const { theme, layout } = view;
  const webPlatform = layout.platform === "web";

  return (
    <View
      style={{
        paddingBottom: 6,
        marginBottom: 4,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !collapsed }}
        accessibilityLabel={`${collapsed ? "Expand" : "Collapse"} live and unread workspaces, ${references.length} active`}
        onPress={onToggleCollapse}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          minHeight: layout.compact ? 30 : 24,
          marginHorizontal: 8,
          paddingHorizontal: 4,
          paddingVertical: 3,
          borderRadius: 2,
          backgroundColor: pressed ? theme.colors.surface2 : undefined,
        })}
      >
        <Text
          style={{
            width: 11,
            textAlign: "center",
            color: theme.colors.foregroundMuted,
            fontSize: 10,
            lineHeight: 14,
          }}
        >
          {collapsed ? "▸" : "▾"}
        </Text>
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            fontFamily: sansFont,
            color: theme.colors.foregroundMuted,
            fontSize: 10,
            lineHeight: 14,
            fontWeight: "700",
            textTransform: "uppercase",
            letterSpacing: 0.9,
          }}
        >
          {`Live & Unread · ${references.length}`}
        </Text>
      </Pressable>

      {!collapsed ? (
        <View style={{ gap: 2, paddingTop: 2 }}>
          {references.map((workspaceRef) => {
            const hasPendingOverride =
              pendingAgentByWorkspaceKey.has(workspaceRef.key) ||
              pendingWorkspaceIds.has(workspaceRef.id);
            const handoffIndicator =
              handoffIndicatorByWorkspaceKey.get(workspaceRef.key) ?? null;
            return (
              <LiveWorkspaceRow
                key={workspaceRef.key}
                reference={workspaceRef}
                isSelected={view.active.workspace?.key === workspaceRef.key}
                hasPendingOverride={hasPendingOverride}
                handoffIndicator={handoffIndicator}
                resolveTargetAgent={resolveTargetAgent}
                navigation={view.navigation}
                theme={theme}
                dots={dots}
                compact={layout.compact}
                serifFont={serifFont}
                sansFont={sansFont}
                webPlatform={webPlatform}
              />
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

function ReadLaterAgentRowContent({
  agentRef,
  workspaceRef,
  title,
  isSelected,
  navigation,
  theme,
  dots,
  compact,
  serifFont,
  sansFont,
  webPlatform,
}: {
  agentRef: AgentRef;
  workspaceRef: WorkspaceRef;
  title: string;
  isSelected: boolean;
  navigation: PluginSidebarViewProps["navigation"];
  theme: PluginTheme;
  dots: StatusDotPalette;
  compact: boolean;
  serifFont: string;
  sansFont: string | undefined;
  webPlatform: boolean;
}) {
  const paseo = usePaseo();
  const workspace = useWorkspace(workspaceRef, (item) => ({
    projectName: item.projectDisplayName,
    label: item.title ?? item.name,
  }));

  const handleOpen = useCallback(() => {
    navigation.openAgent(agentRef);
  }, [navigation, agentRef]);

  const handleClear = useCallback(() => {
    void paseo.agents
      .ref(agentRef)
      .setMetadata({ [READ_LATER_METADATA_KEY]: null });
  }, [paseo, agentRef]);

  const heading = workspace ? workspace.projectName : "Session";
  const subtitle = workspace ? `${title} · ${workspace.label}` : title;

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        marginHorizontal: 8,
        borderRadius: 2,
        borderLeftWidth: isSelected ? 2 : 0,
        borderLeftColor: theme.colors.accent,
        backgroundColor: isSelected ? theme.colors.surface1 : undefined,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
        accessibilityLabel={`Open saved session ${title} in ${heading}`}
        onPress={handleOpen}
        style={({ pressed }) => ({
          flex: 1,
          paddingLeft: isSelected ? 8 : 10,
          paddingRight: 4,
          paddingVertical: compact ? 7 : 5,
          borderRadius: 2,
          backgroundColor: !isSelected && pressed ? theme.colors.surface2 : undefined,
          gap: 1,
        })}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
          <WorkspaceStatusDot indicator="read_later" theme={theme} dots={dots} />
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              fontFamily: serifFont,
              color: theme.colors.foreground,
              fontSize: webPlatform ? 13.5 : 13,
              lineHeight: 17,
              fontWeight: "600",
            }}
          >
            {heading}
          </Text>
        </View>
        <Text
          numberOfLines={1}
          style={{
            paddingLeft: 17,
            fontFamily: sansFont,
            color: theme.colors.foregroundMuted,
            fontSize: 11,
            lineHeight: 15,
          }}
        >
          {subtitle}
        </Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove ${title} from Read later`}
        hitSlop={4}
        onPress={handleClear}
        style={({ pressed }) => ({
          minWidth: compact ? 30 : 22,
          minHeight: compact ? 30 : 22,
          marginRight: 4,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 2,
          backgroundColor: pressed ? theme.colors.surface2 : undefined,
        })}
      >
        <Text
          style={{
            fontFamily: sansFont,
            color: theme.colors.foregroundMuted,
            fontSize: 12,
            lineHeight: 14,
          }}
        >
          ×
        </Text>
      </Pressable>
    </View>
  );
}

function ReadLaterAgentRow({
  reference,
  isSelected,
  navigation,
  theme,
  dots,
  compact,
  serifFont,
  sansFont,
  webPlatform,
}: {
  reference: AgentRef;
  isSelected: boolean;
  navigation: PluginSidebarViewProps["navigation"];
  theme: PluginTheme;
  dots: StatusDotPalette;
  compact: boolean;
  serifFont: string;
  sansFont: string | undefined;
  webPlatform: boolean;
}) {
  const agent = useAgent(reference, (item) => ({
    title: item.title,
    workspace: item.workspace,
  }));

  if (!agent) return null;

  return (
    <ReadLaterAgentRowContent
      agentRef={reference}
      workspaceRef={agent.workspace}
      title={agent.title?.trim() || "Untitled session"}
      isSelected={isSelected}
      navigation={navigation}
      theme={theme}
      dots={dots}
      compact={compact}
      serifFont={serifFont}
      sansFont={sansFont}
      webPlatform={webPlatform}
    />
  );
}

function ReadLaterTray({
  references,
  collapsed,
  onToggleCollapse,
  view,
  dots,
  serifFont,
  sansFont,
}: {
  references: readonly AgentRef[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  view: PluginSidebarViewProps;
  dots: StatusDotPalette;
  serifFont: string;
  sansFont: string | undefined;
}) {
  if (references.length === 0) return null;

  const { theme, layout } = view;
  const webPlatform = layout.platform === "web";

  return (
    <View
      style={{
        paddingBottom: 6,
        marginBottom: 4,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !collapsed }}
        accessibilityLabel={`${collapsed ? "Expand" : "Collapse"} read later sessions, ${references.length} saved`}
        onPress={onToggleCollapse}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          minHeight: layout.compact ? 30 : 24,
          marginHorizontal: 8,
          paddingHorizontal: 4,
          paddingVertical: 3,
          borderRadius: 2,
          backgroundColor: pressed ? theme.colors.surface2 : undefined,
        })}
      >
        <Text
          style={{
            width: 11,
            textAlign: "center",
            color: theme.colors.foregroundMuted,
            fontSize: 10,
            lineHeight: 14,
          }}
        >
          {collapsed ? "▸" : "▾"}
        </Text>
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: dots.readLater,
          }}
        />
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            fontFamily: sansFont,
            color: theme.colors.foregroundMuted,
            fontSize: 10,
            lineHeight: 14,
            fontWeight: "700",
            textTransform: "uppercase",
            letterSpacing: 0.9,
          }}
        >
          {`Read later · ${references.length}`}
        </Text>
      </Pressable>

      {!collapsed ? (
        <View style={{ gap: 2, paddingTop: 2 }}>
          {references.map((agentRef) => (
            <ReadLaterAgentRow
              key={agentRef.key}
              reference={agentRef}
              isSelected={view.active.agent?.key === agentRef.key}
              navigation={view.navigation}
              theme={theme}
              dots={dots}
              compact={layout.compact}
              serifFont={serifFont}
              sansFont={sansFont}
              webPlatform={webPlatform}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function WorkspaceItem({
  reference,
  isSelected,
  hasPendingOverride,
  handoffIndicator,
  resolveTargetAgent,
  hasReadLater,
  navigation,
  theme,
  dots,
  compact,
  sansFont,
}: {
  reference: WorkspaceRef;
  isSelected: boolean;
  hasPendingOverride: boolean;
  handoffIndicator: HandoffLiveIndicator;
  resolveTargetAgent: TargetAgentResolver;
  hasReadLater: boolean;
  navigation: PluginSidebarViewProps["navigation"];
  theme: PluginTheme;
  dots: StatusDotPalette;
  compact: boolean;
  sansFont: string | undefined;
}) {
  const workspace = useWorkspace(reference, (item) => ({
    label: item.title ?? item.name,
    indicator: item.indicator,
    indicatorLabel: item.indicatorLabel,
  }));

  const effectiveIndicator = workspace
    ? resolveEffectiveIndicator(
        workspace.indicator,
        hasPendingOverride,
        hasReadLater,
        handoffIndicator,
      )
    : "done";

  const targetAgentRef = resolveTargetAgent(reference.key, effectiveIndicator);

  const handlePress = useCallback(() => {
    if (effectiveIndicator !== "done" && targetAgentRef) {
      navigation.openAgent(targetAgentRef);
    } else {
      navigation.openWorkspace(reference);
    }
  }, [effectiveIndicator, navigation, targetAgentRef, reference]);

  if (!workspace) return null;

  const statusLabel =
    effectiveIndicator !== "done"
      ? resolveStatusLabel(
          effectiveIndicator,
          workspace.indicator,
          hasPendingOverride,
          workspace.indicatorLabel,
        )
      : null;
  const showSecondaryReadLaterDot = hasReadLater && effectiveIndicator !== "read_later";
  const statusSuffix = statusLabel ? `, ${statusLabel}` : "";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={`Open workspace ${workspace.label}${statusSuffix}`}
      onPress={handlePress}
      style={({ pressed }) => ({
        minHeight: compact ? 34 : 28,
        marginHorizontal: 8,
        paddingLeft: isSelected ? 14 : 16,
        paddingRight: 10,
        paddingVertical: compact ? 6 : 4,
        borderRadius: 2,
        borderLeftWidth: isSelected ? 2 : 0,
        borderLeftColor: theme.colors.accent,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        backgroundColor: isSelected
          ? theme.colors.surface1
          : pressed
            ? theme.colors.surface2
            : undefined,
      })}
    >
      <WorkspaceStatusDot indicator={effectiveIndicator} theme={theme} dots={dots} />
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          fontFamily: sansFont,
          color: theme.colors.foreground,
          fontSize: 12,
          lineHeight: 16,
          fontWeight: isSelected ? "500" : "400",
        }}
      >
        {workspace.label}
      </Text>
      {showSecondaryReadLaterDot ? (
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: dots.readLater,
          }}
        />
      ) : null}
      {statusLabel ? (
        <Text
          numberOfLines={1}
          style={{
            fontFamily: sansFont,
            color:
              effectiveIndicator === "needs_input"
                ? dots.needsInput
                : theme.colors.foregroundMuted,
            fontSize: 10,
            lineHeight: 14,
            letterSpacing: 0.3,
            fontWeight: effectiveIndicator === "needs_input" ? "600" : "400",
            flexShrink: 0,
          }}
        >
          {statusLabel}
        </Text>
      ) : null}
    </Pressable>
  );
}

function ProjectSection({
  reference,
  collapsed,
  onToggleCollapse,
  rollup,
  pendingWorkspaceIds,
  pendingAgentByWorkspaceKey,
  handoffIndicatorByWorkspaceKey,
  resolveTargetAgent,
  readLaterWorkspaceKeys,
  view,
  dots,
  serifFont,
  sansFont,
}: {
  reference: ProjectRef;
  collapsed: boolean;
  onToggleCollapse: (projectKey: string) => void;
  rollup: StatusRollup;
  pendingWorkspaceIds: ReadonlySet<string>;
  pendingAgentByWorkspaceKey: ReadonlyMap<string, AgentRef>;
  handoffIndicatorByWorkspaceKey: ReadonlyMap<string, HandoffLiveIndicator>;
  resolveTargetAgent: TargetAgentResolver;
  readLaterWorkspaceKeys: ReadonlySet<string>;
  view: PluginSidebarViewProps;
  dots: StatusDotPalette;
  serifFont: string;
  sansFont: string | undefined;
}) {
  const displayName = useProject(reference, (project) => project.displayName);
  const workspaces = useWorkspaces({
    where: (item) =>
      item.project.key === reference.key && !item.background && !item.archivingAt,
    orderBy: compareWorkspaces,
  });

  const handleToggle = useCallback(() => {
    onToggleCollapse(reference.key);
  }, [onToggleCollapse, reference.key]);

  const handleNewWorkspace = useCallback(() => {
    view.navigation.openProject(reference);
  }, [view.navigation, reference]);

  if (!displayName) return null;

  const { theme, layout } = view;
  const rollupText = describeRollup(rollup);
  const toggleA11yLabel = [
    `${collapsed ? "Expand" : "Collapse"} ${displayName}`,
    workspaces.length > 0 ? `${workspaces.length} workspaces` : null,
    collapsed && rollupText ? rollupText : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <View style={{ paddingVertical: 1 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          minHeight: layout.compact ? 36 : 29,
          paddingLeft: 8,
          paddingRight: 6,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: !collapsed }}
          accessibilityLabel={toggleA11yLabel}
          onPress={handleToggle}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: layout.compact ? 34 : 27,
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            paddingHorizontal: 4,
            paddingVertical: 4,
            borderRadius: 2,
            backgroundColor: pressed ? theme.colors.surface2 : undefined,
          })}
        >
          <Text
            style={{
              width: 11,
              textAlign: "center",
              color: theme.colors.foregroundMuted,
              fontSize: 10,
              lineHeight: 14,
            }}
          >
            {collapsed ? "▸" : "▾"}
          </Text>
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              fontFamily: serifFont,
              color:
                workspaces.length > 0
                  ? theme.colors.foreground
                  : theme.colors.foregroundMuted,
              fontSize: layout.platform === "web" ? 14 : 13,
              lineHeight: 18,
              fontWeight: "600",
            }}
          >
            {displayName}
          </Text>
          {collapsed ? <RollupDots rollup={rollup} dots={dots} /> : null}
          {collapsed && workspaces.length > 0 ? (
            <Text
              style={{
                fontFamily: sansFont,
                color: theme.colors.foregroundMuted,
                fontSize: 10,
                lineHeight: 14,
              }}
            >
              {workspaces.length}
            </Text>
          ) : null}
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`New workspace in ${displayName}`}
          hitSlop={4}
          onPress={handleNewWorkspace}
          style={({ pressed }) => ({
            minWidth: layout.compact ? 32 : 24,
            minHeight: layout.compact ? 32 : 24,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 2,
            backgroundColor: pressed ? theme.colors.surface2 : undefined,
          })}
        >
          <Text
            style={{
              fontFamily: sansFont,
              color: theme.colors.foregroundMuted,
              fontSize: 14,
              lineHeight: 16,
              fontWeight: "500",
            }}
          >
            +
          </Text>
        </Pressable>
      </View>

      {!collapsed && workspaces.length > 0 ? (
        <View style={{ paddingBottom: 4, gap: 1 }}>
          {workspaces.map((workspaceRef) => {
            const hasPendingOverride =
              pendingAgentByWorkspaceKey.has(workspaceRef.key) ||
              pendingWorkspaceIds.has(workspaceRef.id);
            const handoffIndicator =
              handoffIndicatorByWorkspaceKey.get(workspaceRef.key) ?? null;
            return (
              <WorkspaceItem
                key={workspaceRef.key}
                reference={workspaceRef}
                isSelected={view.active.workspace?.key === workspaceRef.key}
                hasPendingOverride={hasPendingOverride}
                handoffIndicator={handoffIndicator}
                resolveTargetAgent={resolveTargetAgent}
                hasReadLater={readLaterWorkspaceKeys.has(workspaceRef.key)}
                navigation={view.navigation}
                theme={theme}
                dots={dots}
                compact={layout.compact}
                sansFont={sansFont}
              />
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

export function PillarTabsSidebarView({
  view,
  onOpenSettings,
}: {
  view: PluginSidebarViewProps;
  onOpenSettings(): void;
}) {
  const { theme, layout } = view;
  const paseo = usePaseo();
  const serifFont = useMemo(() => headingSerifFamily(layout.platform), [layout.platform]);
  const sansFont = useMemo(() => bodySansFamily(layout.platform), [layout.platform]);
  const dots = useMemo(() => resolveStatusDots(theme), [theme]);
  const scrollRef = useRef<ScrollView | null>(null);

  const activeAgentRef = view.active.agent;
  const activeAgentId = activeAgentRef?.id ?? null;

  const settings = useSettings(sidebarPreferences);
  const pillarSettings = useSettings(pillarTabsSettings);
  const pendingPermissions = usePendingPermissions();

  const configuredPillars =
    pillarSettings.status === "ready" ? pillarSettings.values.pillars : EMPTY_PILLARS;
  const showOtherWhenEmpty =
    pillarSettings.status === "ready" ? pillarSettings.values.showOtherWhenEmpty : false;
  const allTabRow: 1 | 2 =
    pillarSettings.status === "ready" ? pillarSettings.values.allTabRow : 2;

  const routing = useMemo(
    () => createPillarRoutingIndex(configuredPillars),
    [configuredPillars],
  );

  const [localTab, setLocalTab] = useState<string | null>(null);
  const [localCollapsed, setLocalCollapsed] = useState<readonly string[] | null>(null);
  const [localTrayCollapsed, setLocalTrayCollapsed] = useState<boolean | null>(null);
  const [localReadLaterCollapsed, setLocalReadLaterCollapsed] = useState<boolean | null>(null);
  const lastSaveAttemptRef = useRef<string | null>(null);

  const defaultTabId = configuredPillars[0]?.id ?? ALL_TAB.id;
  const savedTab =
    settings.status === "ready" && settings.values.activeTab
      ? settings.values.activeTab
      : defaultTabId;
  const savedCollapsed =
    settings.status === "ready" ? settings.values.collapsedProjects : [];
  const savedTrayCollapsed =
    settings.status === "ready" ? settings.values.liveTrayCollapsed : false;
  const savedReadLaterCollapsed =
    settings.status === "ready" ? settings.values.readLaterTrayCollapsed : false;

  const desiredTab = localTab ?? savedTab;
  const effectiveCollapsed = localCollapsed ?? savedCollapsed;
  const effectiveTrayCollapsed = localTrayCollapsed ?? savedTrayCollapsed;
  const effectiveReadLaterCollapsed = localReadLaterCollapsed ?? savedReadLaterCollapsed;

  const agentsWithHandoffAttention = useAgents({
    where: (agent) => getHandoffAttentionKind(agent.metadata) !== null,
  });

  useEffect(() => {
    if (!activeAgentRef) return;
    const needsClear = agentsWithHandoffAttention.some(
      (ref) => ref.key === activeAgentRef.key || ref.id === activeAgentRef.id,
    );
    if (!needsClear) return;
    void paseo.agents.ref(activeAgentRef).setMetadata({
      [HANDOFF_ATTENTION_METADATA_KEY]: null,
    });
  }, [paseo, activeAgentRef, agentsWithHandoffAttention]);

  useEffect(() => {
    if (pillarSettings.status === "loading" || settings.status !== "ready" || settings.saving) {
      return;
    }
    const nextTab = localTab ?? settings.values.activeTab;
    const nextCollapsed = localCollapsed ?? settings.values.collapsedProjects;
    const nextTrayCollapsed = localTrayCollapsed ?? settings.values.liveTrayCollapsed;
    const nextReadLaterCollapsed =
      localReadLaterCollapsed ?? settings.values.readLaterTrayCollapsed;
    const tabChanged = nextTab !== settings.values.activeTab;
    const collapsedChanged = !sameStringArray(
      nextCollapsed,
      settings.values.collapsedProjects,
    );
    const trayChanged = nextTrayCollapsed !== settings.values.liveTrayCollapsed;
    const readLaterChanged =
      nextReadLaterCollapsed !== settings.values.readLaterTrayCollapsed;
    if (!tabChanged && !collapsedChanged && !trayChanged && !readLaterChanged) {
      lastSaveAttemptRef.current = null;
      return;
    }
    const attemptKey = `${settings.revision}::${nextTab}::${String(nextTrayCollapsed)}::${String(nextReadLaterCollapsed)}::${nextCollapsed.join("\u0000")}`;
    if (lastSaveAttemptRef.current === attemptKey) return;
    lastSaveAttemptRef.current = attemptKey;
    void settings.save(
      {
        activeTab: nextTab,
        collapsedProjects: [...nextCollapsed],
        liveTrayCollapsed: nextTrayCollapsed,
        readLaterTrayCollapsed: nextReadLaterCollapsed,
      },
      settings.revision,
    );
  }, [
    pillarSettings.status,
    settings,
    localTab,
    localCollapsed,
    localTrayCollapsed,
    localReadLaterCollapsed,
  ]);

  const projectGroups = useProjects({
    orderBy: routing.compareProjects,
    groupBy: (project) => [ALL_TAB.id, ...routing.resolvePillarIds(project.displayName)],
  });

  const workspacesByTabGroups = useWorkspaces({
    where: (workspace) => !workspace.background && !workspace.archivingAt,
    groupBy: (workspace) => [
      ALL_TAB.id,
      ...routing.resolvePillarIds(workspace.projectDisplayName),
    ],
  });

  const pendingAgentGroups = useAgents({
    where: (agent) =>
      !agent.background &&
      (pendingPermissions.byAgentId.has(agent.id) || agent.attentionReason === "permission"),
    orderBy: ["lastActivityAt", "desc"],
    groupBy: (agent) => agent.workspace.key,
  });

  const handoffFailedGroups = useAgents({
    where: (agent) =>
      isUndetachedHandoff(agent) &&
      agent.id !== activeAgentId &&
      getHandoffAttentionKind(agent.metadata) === "failed",
    orderBy: ["lastActivityAt", "desc"],
    groupBy: (agent) => agent.workspace.key,
  });

  const handoffAttentionGroups = useAgents({
    where: (agent) =>
      isUndetachedHandoff(agent) &&
      agent.id !== activeAgentId &&
      getHandoffAttentionKind(agent.metadata) === "finished",
    orderBy: ["lastActivityAt", "desc"],
    groupBy: (agent) => agent.workspace.key,
  });

  const handoffRunningGroups = useAgents({
    where: (agent) =>
      isUndetachedHandoff(agent) &&
      (agent.status === "running" ||
        agent.status === "initializing" ||
        (agent.backgroundWork?.count ?? 0) > 0),
    orderBy: ["lastActivityAt", "desc"],
    groupBy: (agent) => agent.workspace.key,
  });

  const failedAgentGroups = useAgents({
    where: (agent) =>
      isSurfacedSession(agent) &&
      ((agent.requiresAttention && agent.attentionReason === "error") ||
        (agent.id !== activeAgentId &&
          getHandoffAttentionKind(agent.metadata) === "failed")),
    orderBy: ["lastActivityAt", "desc"],
    groupBy: (agent) => agent.workspace.key,
  });

  const attentionAgentGroups = useAgents({
    where: (agent) =>
      isSurfacedSession(agent) &&
      (((agent.requiresAttention &&
        agent.attentionReason !== "error" &&
        agent.attentionReason !== "permission") ||
        agent.attentionReason === "finished") ||
        (agent.id !== activeAgentId &&
          getHandoffAttentionKind(agent.metadata) === "finished")),
    orderBy: ["lastActivityAt", "desc"],
    groupBy: (agent) => agent.workspace.key,
  });

  const runningAgentGroups = useAgents({
    where: (agent) =>
      isSurfacedSession(agent) &&
      (agent.status === "running" ||
        agent.status === "initializing" ||
        (agent.backgroundWork?.count ?? 0) > 0),
    orderBy: ["lastActivityAt", "desc"],
    groupBy: (agent) => agent.workspace.key,
  });

  const readLaterGroupsByWorkspace = useAgents({
    where: (agent) => !agent.background && isMarkedReadLater(agent.metadata),
    orderBy: compareReadLaterAgents,
    groupBy: (agent) => agent.workspace.key,
  });

  const pendingWorkspaceIds = useMemo(
    () => new Set(pendingPermissions.byWorkspaceId.keys()),
    [pendingPermissions.byWorkspaceId],
  );

  const pendingAgentByWorkspaceKey = useMemo(
    () => firstItemByGroupKey(pendingAgentGroups),
    [pendingAgentGroups],
  );
  const failedAgentByWorkspaceKey = useMemo(
    () => firstItemByGroupKey(failedAgentGroups),
    [failedAgentGroups],
  );
  const attentionAgentByWorkspaceKey = useMemo(
    () => firstItemByGroupKey(attentionAgentGroups),
    [attentionAgentGroups],
  );
  const runningAgentByWorkspaceKey = useMemo(
    () => firstItemByGroupKey(runningAgentGroups),
    [runningAgentGroups],
  );
  const readLaterAgentByWorkspaceKey = useMemo(
    () => firstItemByGroupKey(readLaterGroupsByWorkspace),
    [readLaterGroupsByWorkspace],
  );

  const handoffIndicatorByWorkspaceKey = useMemo(() => {
    const map = new Map<string, HandoffLiveIndicator>();
    for (const group of handoffFailedGroups) {
      if (group.items.length > 0) map.set(group.key, "failed");
    }
    for (const group of handoffAttentionGroups) {
      if (group.items.length > 0 && !map.has(group.key)) {
        map.set(group.key, "attention");
      }
    }
    for (const group of handoffRunningGroups) {
      if (group.items.length > 0 && !map.has(group.key)) {
        map.set(group.key, "running");
      }
    }
    return map;
  }, [handoffFailedGroups, handoffAttentionGroups, handoffRunningGroups]);

  const fallbackTargetByWorkspaceKey = useMemo(() => {
    const map = new Map<string, AgentRef>();
    const layers = [
      pendingAgentGroups,
      failedAgentGroups,
      attentionAgentGroups,
      runningAgentGroups,
      readLaterGroupsByWorkspace,
    ];
    for (const groups of layers) {
      for (const group of groups) {
        if (map.has(group.key)) continue;
        const first = group.items[0];
        if (first) map.set(group.key, first);
      }
    }
    return map;
  }, [
    pendingAgentGroups,
    failedAgentGroups,
    attentionAgentGroups,
    runningAgentGroups,
    readLaterGroupsByWorkspace,
  ]);

  const resolveTargetAgent: TargetAgentResolver = useCallback(
    (workspaceKey: string, indicator: EffectiveIndicator): AgentRef | null => {
      switch (indicator) {
        case "needs_input":
          return (
            pendingAgentByWorkspaceKey.get(workspaceKey) ??
            fallbackTargetByWorkspaceKey.get(workspaceKey) ??
            null
          );
        case "failed":
          return (
            failedAgentByWorkspaceKey.get(workspaceKey) ??
            fallbackTargetByWorkspaceKey.get(workspaceKey) ??
            null
          );
        case "attention":
          return (
            attentionAgentByWorkspaceKey.get(workspaceKey) ??
            fallbackTargetByWorkspaceKey.get(workspaceKey) ??
            null
          );
        case "running":
          return (
            runningAgentByWorkspaceKey.get(workspaceKey) ??
            fallbackTargetByWorkspaceKey.get(workspaceKey) ??
            null
          );
        case "read_later":
          return (
            readLaterAgentByWorkspaceKey.get(workspaceKey) ??
            fallbackTargetByWorkspaceKey.get(workspaceKey) ??
            null
          );
        case "done":
          return null;
      }
    },
    [
      pendingAgentByWorkspaceKey,
      failedAgentByWorkspaceKey,
      attentionAgentByWorkspaceKey,
      runningAgentByWorkspaceKey,
      readLaterAgentByWorkspaceKey,
      fallbackTargetByWorkspaceKey,
    ],
  );

  const readLaterWorkspaceKeys = useMemo(() => {
    const set = new Set<string>();
    for (const group of readLaterGroupsByWorkspace) {
      if (group.items.length > 0) set.add(group.key);
    }
    return set;
  }, [readLaterGroupsByWorkspace]);

  const statusGroups = useWorkspaces({
    where: (workspace) =>
      !workspace.background &&
      !workspace.archivingAt &&
      (workspace.indicator !== "done" ||
        pendingWorkspaceIds.has(workspace.id) ||
        pendingAgentByWorkspaceKey.has(workspace.ref.key) ||
        handoffIndicatorByWorkspaceKey.has(workspace.ref.key) ||
        readLaterWorkspaceKeys.has(workspace.ref.key)),
    groupBy: (workspace) =>
      routing.statusGroupKeysForWorkspace(
        workspace,
        pendingWorkspaceIds.has(workspace.id) ||
          pendingAgentByWorkspaceKey.has(workspace.ref.key),
        readLaterWorkspaceKeys.has(workspace.ref.key),
        handoffIndicatorByWorkspaceKey.get(workspace.ref.key) ?? null,
      ),
  });

  const openWorkspaceGroups = useWorkspaces({
    where: (workspace) => !workspace.background && !workspace.archivingAt,
    groupBy: (workspace) => workspace.project.key,
  });

  const rollups = useMemo(() => buildStatusRollups(statusGroups), [statusGroups]);

  const openCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const group of openWorkspaceGroups) {
      map.set(group.key, group.items.length);
    }
    return map;
  }, [openWorkspaceGroups]);

  const groupMap = useMemo(() => {
    const map = new Map<string, readonly ProjectRef[]>();
    for (const group of projectGroups) {
      map.set(group.key, group.items);
    }
    return map;
  }, [projectGroups]);

  const workspaceKeysByTab = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const group of workspacesByTabGroups) {
      map.set(group.key, new Set(group.items.map((item) => item.key)));
    }
    return map;
  }, [workspacesByTabGroups]);

  const otherProjects = groupMap.get(OTHER_TAB.id) ?? [];
  const showOtherTab =
    configuredPillars.length > 0 && (showOtherWhenEmpty || otherProjects.length > 0);

  const tabs: readonly TabItem[] = useMemo(() => {
    if (configuredPillars.length === 0) {
      return [
        {
          id: ALL_TAB.id,
          label: ALL_TAB.label,
          fullLabel: ALL_TAB.fullLabel,
          row: 1,
        },
      ];
    }
    return [
      ...configuredPillars,
      ...(showOtherTab
        ? [
            {
              id: OTHER_TAB.id,
              label: OTHER_TAB.label,
              fullLabel: OTHER_TAB.fullLabel,
              row: allTabRow,
            },
          ]
        : []),
      {
        id: ALL_TAB.id,
        label: ALL_TAB.label,
        fullLabel: ALL_TAB.fullLabel,
        row: allTabRow,
      },
    ];
  }, [configuredPillars, showOtherTab, allTabRow]);

  const tabRows = useMemo(
    () =>
      [tabs.filter((tab) => tab.row === 1), tabs.filter((tab) => tab.row === 2)].filter(
        (rowTabs) => rowTabs.length > 0,
      ),
    [tabs],
  );

  const activeTab = tabs.some((tab) => tab.id === desiredTab) ? desiredTab : defaultTabId;
  const visibleProjects = groupMap.get(activeTab) ?? [];
  const activeTabWorkspaceKeys = workspaceKeysByTab.get(activeTab);

  const compareLiveWorkspaces = useMemo(
    () =>
      createLiveWorkspaceComparator(
        (workspace) =>
          pendingWorkspaceIds.has(workspace.id) ||
          pendingAgentByWorkspaceKey.has(workspace.ref.key),
        (workspace) => handoffIndicatorByWorkspaceKey.get(workspace.ref.key) ?? null,
      ),
    [pendingWorkspaceIds, pendingAgentByWorkspaceKey, handoffIndicatorByWorkspaceKey],
  );

  const liveWorkspaces = useWorkspaces({
    where: (workspace) =>
      !workspace.background &&
      !workspace.archivingAt &&
      (workspace.indicator !== "done" ||
        pendingWorkspaceIds.has(workspace.id) ||
        pendingAgentByWorkspaceKey.has(workspace.ref.key) ||
        handoffIndicatorByWorkspaceKey.has(workspace.ref.key)) &&
      (activeTab === ALL_TAB.id ||
        routing.resolvePillarIds(workspace.projectDisplayName).includes(activeTab)),
    orderBy: compareLiveWorkspaces,
  });

  const readLaterAgents = useAgents({
    where: (agent) =>
      !agent.background &&
      isMarkedReadLater(agent.metadata) &&
      (activeTab === ALL_TAB.id ||
        (activeTabWorkspaceKeys?.has(agent.workspace.key) ?? false)),
    orderBy: compareReadLaterAgents,
  });

  const partitioned = useMemo(
    () => partitionProjectsByActivity(visibleProjects, openCounts, rollups),
    [visibleProjects, openCounts, rollups],
  );

  const collapsedSet = useMemo(() => new Set(effectiveCollapsed), [effectiveCollapsed]);

  const handleSelectTab = useCallback((tabId: string) => {
    setLocalTab(tabId);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, []);

  const handleToggleCollapse = useCallback(
    (projectKey: string) => {
      setLocalCollapsed((previous) => {
        const current = previous ?? savedCollapsed;
        return current.includes(projectKey)
          ? current.filter((item) => item !== projectKey)
          : [...current, projectKey];
      });
    },
    [savedCollapsed],
  );

  const handleToggleTray = useCallback(() => {
    setLocalTrayCollapsed((previous) => !(previous ?? savedTrayCollapsed));
  }, [savedTrayCollapsed]);

  const handleToggleReadLaterTray = useCallback(() => {
    setLocalReadLaterCollapsed((previous) => !(previous ?? savedReadLaterCollapsed));
  }, [savedReadLaterCollapsed]);

  if (pillarSettings.status === "loading") {
    return <View style={{ flex: 1 }} />;
  }

  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
          paddingVertical: layout.compact ? 8 : 6,
          paddingHorizontal: 8,
          gap: 5,
        }}
      >
        {tabRows.map((rowTabs, rowIndex) => (
          <View
            key={`row-${rowIndex}`}
            style={{
              flexDirection: "row",
              gap: 5,
              alignItems: "center",
            }}
          >
            {rowTabs.map((tab) => {
              const isSelected = tab.id === activeTab;
              const tabRollup = rollups.get(`tab:${tab.id}`) ?? EMPTY_ROLLUP;
              const rollupText = describeRollup(tabRollup);
              return (
                <Pressable
                  key={tab.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={
                    rollupText ? `${tab.fullLabel}, ${rollupText}` : tab.fullLabel
                  }
                  onPress={() => handleSelectTab(tab.id)}
                  style={({ pressed }) => ({
                    flex: 1,
                    minHeight: layout.compact ? 32 : 25,
                    paddingHorizontal: layout.compact ? 6 : 5,
                    paddingVertical: layout.compact ? 6 : 4,
                    borderRadius: 2,
                    borderWidth: 1,
                    borderColor: isSelected ? theme.colors.accent : theme.colors.border,
                    backgroundColor: isSelected
                      ? theme.colors.surface1
                      : pressed
                        ? theme.colors.surface2
                        : undefined,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 4,
                  })}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      fontFamily: sansFont,
                      color: isSelected
                        ? theme.colors.accent
                        : theme.colors.foregroundMuted,
                      fontSize: 10,
                      lineHeight: 14,
                      fontWeight: isSelected ? "700" : "600",
                      textTransform: "uppercase",
                      letterSpacing: 0.7,
                    }}
                  >
                    {tab.label}
                  </Text>
                  <RollupDots rollup={tabRollup} dots={dots} />
                </Pressable>
              );
            })}

            {configuredPillars.length === 0 && rowIndex === 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Configure pillar tabs in plugin settings"
                onPress={onOpenSettings}
                style={({ pressed }) => ({
                  minHeight: layout.compact ? 32 : 25,
                  paddingHorizontal: layout.compact ? 8 : 7,
                  paddingVertical: layout.compact ? 6 : 4,
                  borderRadius: 2,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: pressed ? theme.colors.surface2 : undefined,
                  alignItems: "center",
                  justifyContent: "center",
                })}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: sansFont,
                    color: theme.colors.foregroundMuted,
                    fontSize: 10,
                    lineHeight: 14,
                    fontWeight: "600",
                    textTransform: "uppercase",
                    letterSpacing: 0.6,
                  }}
                >
                  Configure tabs
                </Text>
              </Pressable>
            ) : null}
          </View>
        ))}
      </View>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingVertical: 6,
        }}
      >
        <LiveWorkspacesTray
          references={liveWorkspaces}
          collapsed={effectiveTrayCollapsed}
          onToggleCollapse={handleToggleTray}
          pendingWorkspaceIds={pendingWorkspaceIds}
          pendingAgentByWorkspaceKey={pendingAgentByWorkspaceKey}
          handoffIndicatorByWorkspaceKey={handoffIndicatorByWorkspaceKey}
          resolveTargetAgent={resolveTargetAgent}
          view={view}
          dots={dots}
          serifFont={serifFont}
          sansFont={sansFont}
        />

        <ReadLaterTray
          references={readLaterAgents}
          collapsed={effectiveReadLaterCollapsed}
          onToggleCollapse={handleToggleReadLaterTray}
          view={view}
          dots={dots}
          serifFont={serifFont}
          sansFont={sansFont}
        />

        {visibleProjects.length > 0 ? (
          <>
            {partitioned.active.map((projectRef) => (
              <ProjectSection
                key={projectRef.key}
                reference={projectRef}
                collapsed={collapsedSet.has(projectRef.key)}
                onToggleCollapse={handleToggleCollapse}
                rollup={rollups.get(`proj:${projectRef.key}`) ?? EMPTY_ROLLUP}
                pendingWorkspaceIds={pendingWorkspaceIds}
                pendingAgentByWorkspaceKey={pendingAgentByWorkspaceKey}
                handoffIndicatorByWorkspaceKey={handoffIndicatorByWorkspaceKey}
                resolveTargetAgent={resolveTargetAgent}
                readLaterWorkspaceKeys={readLaterWorkspaceKeys}
                view={view}
                dots={dots}
                serifFont={serifFont}
                sansFont={sansFont}
              />
            ))}

            {partitioned.active.length > 0 && partitioned.dormant.length > 0 ? (
              <View
                style={{
                  height: 1,
                  backgroundColor: theme.colors.border,
                  marginVertical: 6,
                  marginHorizontal: 12,
                }}
              />
            ) : null}

            {partitioned.dormant.map((projectRef) => (
              <ProjectSection
                key={projectRef.key}
                reference={projectRef}
                collapsed={collapsedSet.has(projectRef.key)}
                onToggleCollapse={handleToggleCollapse}
                rollup={rollups.get(`proj:${projectRef.key}`) ?? EMPTY_ROLLUP}
                pendingWorkspaceIds={pendingWorkspaceIds}
                pendingAgentByWorkspaceKey={pendingAgentByWorkspaceKey}
                handoffIndicatorByWorkspaceKey={handoffIndicatorByWorkspaceKey}
                resolveTargetAgent={resolveTargetAgent}
                readLaterWorkspaceKeys={readLaterWorkspaceKeys}
                view={view}
                dots={dots}
                serifFont={serifFont}
                sansFont={sansFont}
              />
            ))}
          </>
        ) : (
          <Text
            style={{
              fontFamily: sansFont,
              color: theme.colors.foregroundMuted,
              fontSize: 12,
              lineHeight: 16,
              paddingHorizontal: 12,
              paddingVertical: 12,
            }}
          >
            No projects in this tab.
          </Text>
        )}
      </ScrollView>
    </View>
  );
}
