# Paseo Plugins

Open-source plugins for [Paseo](https://paseo.sh) on desktop, web, and mobile.

## Plugins

| Plugin | Folder | Summary |
| --- | --- | --- |
| Pillar Tabs | [`pillar-tabs`](./pillar-tabs/OVERVIEW.md) | Two-row pillar sidebar switcher with user-configurable tabs, collapsible `Live & Unread` and `Read later` trays, a five-colour Monet Water Lilies and Tiffany Blue status palette, full status surfacing (`Allow`, `Failed`, `Ready to review`, `Running`) for un-detached `[Handoff]` sessions, and an optional `Warm Paper` light theme. |

## Install

Requires Paseo `0.19.3` or newer with plugins enabled on your daemon (`Settings > Plugins`).

Install `pillar-tabs` directly from GitHub using Paseo's subfolder syntax:

```bash
paseo plugin add git:lwan-build/paseo-plugins:pillar-tabs
```

Then configure your sidebar and tabs inside Paseo:

1. Open `Settings > Sidebar` and set `Sidebar view` to `Pillar Tabs`.
2. Open `Settings > Plugins > Pillar Tabs` to add your pillar tabs (across row 1 and row 2) and assign Paseo projects to each tab. Any unassigned project appears automatically under `Other` and `All`.
3. Optional: open `Settings > Appearance` and select `Warm Paper` to apply the cream paper and warm stone light palette tuned for the status indicators.

## Local development

Clone this repository, install dependencies in the plugin subfolder you want to work on, typecheck, and install by local directory path:

```bash
cd pillar-tabs
npm install
npm run typecheck
paseo plugin install /absolute/path/to/paseo-plugins/pillar-tabs
```

Reload after source changes:

```bash
paseo plugin reload pillar-tabs
```

## Licence

MIT — see [LICENSE](./LICENSE).
