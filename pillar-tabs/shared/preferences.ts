import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const sidebarPreferences = defineSettings({
  id: "layout",
  scope: "device",
  version: 1,
  schema: z.object({
    activeTab: z.string().default(""),
    collapsedProjects: z.array(z.string()).default([]),
    liveTrayCollapsed: z.boolean().default(false),
    readLaterTrayCollapsed: z.boolean().default(false),
  }),
});
