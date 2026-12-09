import {
  type PluginSurfaceProps,
  useProjects,
  useSettings,
} from "@getpaseo/plugin/client";
import {
  Loading,
  SettingsAction,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  MAX_PILLARS,
  type PillarConfig,
  type PillarTabsSettings,
  parseProjectLines,
  pillarTabsSettings,
  pillarTabsSettingsSchema,
  slugifyTabId,
} from "../shared/pillars-settings";

interface DraftPillar {
  readonly id: string;
  readonly label: string;
  readonly fullLabel: string;
  readonly row: 1 | 2;
  readonly projectsText: string;
}

interface DraftState {
  readonly baseRevision: string;
  readonly pillars: readonly DraftPillar[];
  readonly showOtherWhenEmpty: boolean;
  readonly allTabRow: 1 | 2;
}

function toDraftState(values: PillarTabsSettings, revision: string): DraftState {
  return {
    baseRevision: revision,
    pillars: values.pillars.map((pillar) => ({
      id: pillar.id,
      label: pillar.label,
      fullLabel: pillar.fullLabel,
      row: pillar.row,
      projectsText: pillar.projects.join("\n"),
    })),
    showOtherWhenEmpty: values.showOtherWhenEmpty,
    allTabRow: values.allTabRow,
  };
}

function fromDraftPillar(draft: DraftPillar): PillarConfig {
  const label = draft.label.trim();
  const fullLabel = draft.fullLabel.trim() || label;
  return {
    id: draft.id.trim(),
    label,
    fullLabel,
    row: draft.row,
    projects: parseProjectLines(draft.projectsText),
  };
}

function sameSavedSettings(left: PillarTabsSettings, right: PillarTabsSettings): boolean {
  if (left.showOtherWhenEmpty !== right.showOtherWhenEmpty) return false;
  if (left.allTabRow !== right.allTabRow) return false;
  if (left.pillars.length !== right.pillars.length) return false;
  return left.pillars.every((item, index) => {
    const other = right.pillars[index];
    if (!other) return false;
    return (
      item.id === other.id &&
      item.label === other.label &&
      item.fullLabel === other.fullLabel &&
      item.row === other.row &&
      item.projects.length === other.projects.length &&
      item.projects.every((proj, pIdx) => proj === other.projects[pIdx])
    );
  });
}

const ROW_OPTIONS = [
  { label: "Row 1 (top)", value: "1" },
  { label: "Row 2 (bottom)", value: "2" },
] as const;

function SmallActionButton({
  label,
  onPress,
  disabled = false,
  tone = "neutral",
  theme,
}: {
  label: string;
  onPress(): void;
  disabled?: boolean;
  tone?: "neutral" | "accent" | "danger";
  theme: PluginSurfaceProps["theme"];
}) {
  const borderColor =
    tone === "accent"
      ? theme.colors.accent
      : tone === "danger"
        ? theme.colors.statusDanger
        : theme.colors.border;
  const backgroundColor =
    tone === "accent" ? theme.colors.accent : theme.colors.surface1;
  const textColor =
    tone === "accent"
      ? theme.colors.accentForeground
      : tone === "danger"
        ? theme.colors.statusDanger
        : theme.colors.foreground;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 6,
        borderWidth: 1,
        borderColor,
        backgroundColor:
          pressed && tone !== "accent" ? theme.colors.surface2 : backgroundColor,
        opacity: disabled ? 0.45 : pressed && tone === "accent" ? 0.88 : 1,
      })}
    >
      <Text
        style={{
          color: textColor,
          fontSize: 12,
          lineHeight: 16,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function PillarTabsSettingsScreen({ theme, host, layout }: PluginSurfaceProps) {
  const settings = useSettings(pillarTabsSettings);
  const toast = useToast();

  const hostProjectGroups = useProjects({
    where: (project) => project.hostId === host.id,
    orderBy: ["displayName", "asc"],
    groupBy: (project) => ({
      key: project.ref.key,
      title: project.displayName,
    }),
  });

  const hostProjectNames = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const group of hostProjectGroups) {
      const name = group.title?.trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      names.push(name);
    }
    return names;
  }, [hostProjectGroups]);

  const [draft, setDraft] = useState<DraftState | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (settings.status !== "ready") return;
    setDraft((current) => {
      if (!current || current.baseRevision !== settings.revision) {
        return toDraftState(settings.values, settings.revision);
      }
      return current;
    });
  }, [settings]);

  const effectiveDraft = useMemo(() => {
    if (draft) return draft;
    if (settings.status === "ready") {
      return toDraftState(settings.values, settings.revision);
    }
    return null;
  }, [draft, settings]);

  const candidateValues: PillarTabsSettings | null = useMemo(() => {
    if (!effectiveDraft) return null;
    return {
      pillars: effectiveDraft.pillars.map(fromDraftPillar),
      showOtherWhenEmpty: effectiveDraft.showOtherWhenEmpty,
      allTabRow: effectiveDraft.allTabRow,
    };
  }, [effectiveDraft]);

  const isDirty = useMemo(() => {
    if (settings.status !== "ready" || !candidateValues) return false;
    return !sameSavedSettings(settings.values, candidateValues);
  }, [settings, candidateValues]);

  const assignedSet = useMemo(() => {
    const set = new Set<string>();
    if (!candidateValues) return set;
    for (const pillar of candidateValues.pillars) {
      for (const proj of pillar.projects) {
        set.add(proj);
      }
    }
    return set;
  }, [candidateValues]);

  const unassignedHostProjects = useMemo(
    () => hostProjectNames.filter((name) => !assignedSet.has(name)),
    [hostProjectNames, assignedSet],
  );

  const updateDraft = useCallback(
    (updater: (current: DraftState) => DraftState) => {
      setValidationError(null);
      setDraft((previous) => {
        const base =
          previous ??
          (settings.status === "ready"
            ? toDraftState(settings.values, settings.revision)
            : null);
        return base ? updater(base) : null;
      });
    },
    [settings],
  );

  const handleAddTab = useCallback(() => {
    updateDraft((current) => {
      if (current.pillars.length >= MAX_PILLARS) return current;
      const taken = new Set(current.pillars.map((item) => item.id));
      const index = current.pillars.length + 1;
      const label = `Tab ${index}`;
      const id = slugifyTabId(label, taken);
      const nextRow: 1 | 2 = current.pillars.length < 2 ? 1 : 2;
      return {
        ...current,
        pillars: [
          ...current.pillars,
          {
            id,
            label,
            fullLabel: label,
            row: nextRow,
            projectsText: "",
          },
        ],
      };
    });
  }, [updateDraft]);

  const handleUpdatePillar = useCallback(
    (index: number, patch: Partial<DraftPillar>) => {
      updateDraft((current) => ({
        ...current,
        pillars: current.pillars.map((pillar, idx) =>
          idx === index ? { ...pillar, ...patch } : pillar,
        ),
      }));
    },
    [updateDraft],
  );

  const handleMovePillar = useCallback(
    (index: number, delta: -1 | 1) => {
      updateDraft((current) => {
        const target = index + delta;
        if (target < 0 || target >= current.pillars.length) return current;
        const copy = [...current.pillars];
        const [moved] = copy.splice(index, 1);
        if (!moved) return current;
        copy.splice(target, 0, moved);
        return { ...current, pillars: copy };
      });
    },
    [updateDraft],
  );

  const handleRemovePillar = useCallback(
    (index: number) => {
      updateDraft((current) => ({
        ...current,
        pillars: current.pillars.filter((_, idx) => idx !== index),
      }));
    },
    [updateDraft],
  );

  const handleToggleProjectChip = useCallback(
    (index: number, projectName: string) => {
      updateDraft((current) => {
        const pillar = current.pillars[index];
        if (!pillar) return current;
        const currentList = parseProjectLines(pillar.projectsText);
        const nextList = currentList.includes(projectName)
          ? currentList.filter((name) => name !== projectName)
          : [...currentList, projectName];
        return {
          ...current,
          pillars: current.pillars.map((item, idx) =>
            idx === index ? { ...item, projectsText: nextList.join("\n") } : item,
          ),
        };
      });
    },
    [updateDraft],
  );

  const handleDiscard = useCallback(() => {
    if (settings.status !== "ready") return;
    setValidationError(null);
    setDraft(toDraftState(settings.values, settings.revision));
  }, [settings]);

  const handleSave = useCallback(async () => {
    if (settings.status !== "ready" || !candidateValues) return;
    const parsed = pillarTabsSettingsSchema.safeParse(candidateValues);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const message = firstIssue?.message ?? "Invalid pillar tab configuration.";
      setValidationError(message);
      toast.error(message);
      return;
    }
    setValidationError(null);
    const saved = await settings.save(parsed.data, settings.revision);
    if (saved) {
      toast.show("Saved pillar tabs", { variant: "success" });
    }
  }, [settings, candidateValues, toast]);

  if (settings.status === "loading") {
    return <Loading />;
  }

  if (settings.status === "error") {
    return (
      <SettingsSection title="Pillar Tabs">
        <SettingsCard>
          <SettingsAction
            label="Could not load pillar tab settings"
            hint={settings.error}
            actionLabel="Reload"
            disabled={settings.saving}
            onPress={() => void settings.reload()}
          />
        </SettingsCard>
      </SettingsSection>
    );
  }

  if (settings.status === "invalid") {
    return (
      <SettingsSection title="Pillar Tabs">
        <SettingsCard>
          <SettingsAction
            label="Stored pillar settings failed validation"
            hint={settings.error}
            actionLabel="Reset to empty defaults"
            disabled={settings.saving}
            onPress={() => void settings.reset()}
          />
        </SettingsCard>
      </SettingsSection>
    );
  }

  if (!effectiveDraft) {
    return <Loading />;
  }

  const inputStyle = {
    color: theme.colors.foreground,
    backgroundColor: theme.colors.surface0,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
  } as const;

  return (
    <View style={{ gap: layout.compact ? 16 : 22 }}>
      {(isDirty || validationError || settings.saveError) ? (
        <SettingsCard>
          <View style={{ padding: 12, gap: 10 }}>
            {validationError || settings.saveError ? (
              <Text
                style={{
                  color: theme.colors.statusDanger,
                  fontSize: 12,
                  lineHeight: 17,
                  fontWeight: "500",
                }}
              >
                {validationError ?? settings.saveError}
              </Text>
            ) : (
              <Text
                style={{
                  color: theme.colors.foreground,
                  fontSize: 13,
                  lineHeight: 18,
                  fontWeight: "500",
                }}
              >
                You have unsaved changes to your pillar tabs.
              </Text>
            )}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <SmallActionButton
                label={settings.saving ? "Saving…" : "Save changes"}
                tone="accent"
                disabled={settings.saving || !isDirty}
                onPress={() => void handleSave()}
                theme={theme}
              />
              <SmallActionButton
                label="Discard edits"
                disabled={settings.saving || !isDirty}
                onPress={handleDiscard}
                theme={theme}
              />
            </View>
          </View>
        </SettingsCard>
      ) : null}

      <SettingsSection
        title={`Pillar tabs on ${host.label}`}
        trailing={
          <SmallActionButton
            label="Add pillar tab"
            disabled={settings.saving || effectiveDraft.pillars.length >= MAX_PILLARS}
            onPress={handleAddTab}
            theme={theme}
          />
        }
      >
        <View style={{ gap: 14 }}>
          <Text
            style={{
              color: theme.colors.foregroundMuted,
              fontSize: 12,
              lineHeight: 18,
            }}
          >
            Group your Paseo projects into up to two header rows. Tab configuration is saved locally on this Paseo host rather than in plugin source code. Any unassigned project still appears under Other and All.
          </Text>

          {effectiveDraft.pillars.length === 0 ? (
            <SettingsCard>
              <SettingsAction
                label="No pillar tabs configured yet"
                hint="The sidebar currently shows all projects under a single All tab. Add pillar tabs to group projects across row 1 and row 2."
                actionLabel="Add first tab"
                disabled={settings.saving}
                onPress={handleAddTab}
              />
            </SettingsCard>
          ) : (
            effectiveDraft.pillars.map((pillar, index) => {
              const selectedProjects = new Set(parseProjectLines(pillar.projectsText));
              return (
                <SettingsCard key={pillar.id}>
                  <View style={{ padding: 12, gap: 12 }}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: 8,
                      }}
                    >
                      <Text
                        style={{
                          color: theme.colors.foreground,
                          fontSize: 14,
                          lineHeight: 19,
                          fontWeight: "600",
                        }}
                      >
                        {`${index + 1}. ${pillar.label.trim() || "Untitled tab"} (${selectedProjects.size} ${selectedProjects.size === 1 ? "project" : "projects"})`}
                      </Text>
                      <View style={{ flexDirection: "row", gap: 6 }}>
                        <SmallActionButton
                          label="Up"
                          disabled={settings.saving || index === 0}
                          onPress={() => handleMovePillar(index, -1)}
                          theme={theme}
                        />
                        <SmallActionButton
                          label="Down"
                          disabled={
                            settings.saving || index === effectiveDraft.pillars.length - 1
                          }
                          onPress={() => handleMovePillar(index, 1)}
                          theme={theme}
                        />
                        <SmallActionButton
                          label="Remove"
                          tone="danger"
                          disabled={settings.saving}
                          onPress={() => handleRemovePillar(index)}
                          theme={theme}
                        />
                      </View>
                    </View>

                    <View
                      style={{
                        flexDirection: layout.compact ? "column" : "row",
                        gap: 10,
                      }}
                    >
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text
                          style={{
                            color: theme.colors.foregroundMuted,
                            fontSize: 11,
                            lineHeight: 15,
                            fontWeight: "600",
                          }}
                        >
                          Short tab label
                        </Text>
                        <TextInput
                          value={pillar.label}
                          editable={!settings.saving}
                          placeholder="e.g. Practice or W&H"
                          placeholderTextColor={theme.colors.foregroundMuted}
                          onChangeText={(text) => {
                            const syncFull =
                              !pillar.fullLabel.trim() ||
                              pillar.fullLabel.trim() === pillar.label.trim();
                            handleUpdatePillar(
                              index,
                              syncFull ? { label: text, fullLabel: text } : { label: text },
                            );
                          }}
                          style={inputStyle}
                        />
                      </View>

                      <View style={{ flex: 1, gap: 4 }}>
                        <Text
                          style={{
                            color: theme.colors.foregroundMuted,
                            fontSize: 11,
                            lineHeight: 15,
                            fontWeight: "600",
                          }}
                        >
                          Accessible full name
                        </Text>
                        <TextInput
                          value={pillar.fullLabel}
                          editable={!settings.saving}
                          placeholder="e.g. Wealth & Health"
                          placeholderTextColor={theme.colors.foregroundMuted}
                          onChangeText={(text) =>
                            handleUpdatePillar(index, { fullLabel: text })
                          }
                          style={inputStyle}
                        />
                      </View>
                    </View>

                    <SettingsSelect
                      label="Header row"
                      hint="Row 1 sits on the top bar; Row 2 sits directly underneath beside All."
                      value={String(pillar.row) as "1" | "2"}
                      options={ROW_OPTIONS}
                      disabled={settings.saving}
                      onValueChange={(val) =>
                        handleUpdatePillar(index, { row: val === "1" ? 1 : 2 })
                      }
                    />

                    <View style={{ gap: 6 }}>
                      <Text
                        style={{
                          color: theme.colors.foregroundMuted,
                          fontSize: 11,
                          lineHeight: 15,
                          fontWeight: "600",
                        }}
                      >
                        Assigned projects (one Paseo project name per line, in display order)
                      </Text>
                      <TextInput
                        value={pillar.projectsText}
                        editable={!settings.saving}
                        multiline
                        placeholder="Enter one project display name per line, or tap projects below"
                        placeholderTextColor={theme.colors.foregroundMuted}
                        onChangeText={(text) =>
                          handleUpdatePillar(index, { projectsText: text })
                        }
                        style={{
                          ...inputStyle,
                          minHeight: 76,
                          textAlignVertical: "top",
                        }}
                      />
                    </View>

                    {hostProjectNames.length > 0 ? (
                      <View style={{ gap: 6 }}>
                        <Text
                          style={{
                            color: theme.colors.foregroundMuted,
                            fontSize: 11,
                            lineHeight: 15,
                          }}
                        >
                          Tap to toggle projects detected on this host:
                        </Text>
                        <View
                          style={{
                            flexDirection: "row",
                            flexWrap: "wrap",
                            gap: 6,
                          }}
                        >
                          {hostProjectNames.map((projectName) => {
                            const active = selectedProjects.has(projectName);
                            return (
                              <Pressable
                                key={projectName}
                                accessibilityRole="button"
                                accessibilityState={{ selected: active, disabled: settings.saving }}
                                accessibilityLabel={`${active ? "Remove" : "Add"} ${projectName} in ${pillar.label || "tab"}`}
                                disabled={settings.saving}
                                onPress={() => handleToggleProjectChip(index, projectName)}
                                style={({ pressed }) => ({
                                  paddingHorizontal: 8,
                                  paddingVertical: 4,
                                  borderRadius: 4,
                                  borderWidth: 1,
                                  borderColor: active
                                    ? theme.colors.accent
                                    : theme.colors.border,
                                  backgroundColor: active
                                    ? theme.colors.surface1
                                    : pressed
                                      ? theme.colors.surface2
                                      : theme.colors.surface0,
                                })}
                              >
                                <Text
                                  style={{
                                    color: active
                                      ? theme.colors.accent
                                      : theme.colors.foregroundMuted,
                                    fontSize: 11,
                                    lineHeight: 15,
                                    fontWeight: active ? "600" : "400",
                                  }}
                                >
                                  {projectName}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    ) : null}
                  </View>
                </SettingsCard>
              );
            })
          )}
        </View>
      </SettingsSection>

      <SettingsSection title="Fallback tabs and unassigned projects">
        <SettingsCard>
          <SettingsSelect
            label="All tab row"
            hint="Which header row holds the All summary tab when pillars are configured."
            value={String(effectiveDraft.allTabRow) as "1" | "2"}
            options={ROW_OPTIONS}
            disabled={settings.saving}
            onValueChange={(val) =>
              updateDraft((current) => ({
                ...current,
                allTabRow: val === "1" ? 1 : 2,
              }))
            }
          />
          <SettingsSwitch
            label="Always show Other tab"
            hint="Keep the Other tab visible on Row 2 even when every project on this host is assigned to a pillar."
            value={effectiveDraft.showOtherWhenEmpty}
            disabled={settings.saving}
            onValueChange={(next) =>
              updateDraft((current) => ({
                ...current,
                showOtherWhenEmpty: next,
              }))
            }
          />
          <SettingsRow
            label="Unassigned projects on this host"
            hint={
              hostProjectNames.length === 0
                ? "No projects detected on this host yet."
                : unassignedHostProjects.length === 0
                  ? `All ${hostProjectNames.length} projects on this host are assigned to at least one pillar tab.`
                  : `${unassignedHostProjects.length} unassigned (${unassignedHostProjects.join(", ")}). These appear automatically under Other and All.`
            }
          />
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}
