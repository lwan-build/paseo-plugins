import type {
  PluginClientContext,
  PluginSidebarViewProps,
} from "@getpaseo/plugin/client";
import {
  clearPendingPermissionsStore,
  setPendingPermissionsSnapshot,
} from "./client/pending-permissions-store";
import { ReadLaterComposerToggle, isMarkedReadLater } from "./client/read-later-control";
import { PillarTabsSettingsScreen } from "./client/settings-screen";
import { PillarTabsSidebarView } from "./client/sidebar-view";
import { warmPaperTheme } from "./client/theme";
import { READ_LATER_METADATA_KEY, pendingPermissionsWatch } from "./shared/permissions";

export default function contribute(client: PluginClientContext) {
  const stopPermissions = client.subscribe(
    pendingPermissionsWatch,
    {},
    (snapshot) => {
      setPendingPermissionsSnapshot(snapshot);
    },
    {
      onClosed: () => {
        clearPendingPermissionsStore();
      },
    },
  );

  const handleOpenSettings = () => {
    client.openSettings("pillars");
  };

  function ConfiguredSidebarView(props: PluginSidebarViewProps) {
    return (
      <PillarTabsSidebarView
        view={props}
        onOpenSettings={handleOpenSettings}
      />
    );
  }

  const removeView = client.addSidebarView({
    id: "pillar-tabs",
    title: "Pillar Tabs",
    description:
      "Configurable two-row pillar tabs, Read later session bookmarks, and quiet status indicators.",
    Component: ConfiguredSidebarView,
  });

  const removeSettings = client.addSettingsScreen({
    id: "pillars",
    title: "Pillar Tabs",
    icon: "PanelsTopLeft",
    Component: PillarTabsSettingsScreen,
  });

  const removeTheme = client.addTheme(warmPaperTheme);

  const removeComposerToggle = client.addComposerItem({
    id: "read-later",
    Component: ReadLaterComposerToggle,
  });

  const removeReadLaterCommand = client.addCommandCenterItem({
    id: "toggle-read-later",
    title: "Toggle Read later",
    icon: "Bookmark",
    keywords: ["bookmark", "later", "tiffany", "save"],
    context: "agent",
    async onSelect({ paseo, agent }) {
      const marked = isMarkedReadLater(agent.metadata);
      await paseo.agents.ref(agent.id).setMetadata({
        [READ_LATER_METADATA_KEY]: marked ? null : new Date().toISOString(),
      });
    },
  });

  const removeConfigureCommand = client.addCommandCenterItem({
    id: "configure-pillar-tabs",
    title: "Configure Pillar Tabs",
    icon: "SlidersHorizontal",
    keywords: ["pillars", "tabs", "sidebar", "projects"],
    context: "global",
    onSelect({ openSettings }) {
      openSettings("pillars");
    },
  });

  return () => {
    stopPermissions();
    clearPendingPermissionsStore();
    void removeConfigureCommand();
    void removeReadLaterCommand();
    void removeComposerToggle();
    void removeSettings();
    void removeView();
    void removeTheme();
  };
}
