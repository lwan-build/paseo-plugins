Pillar Tabs replaces Paseo's sidebar list with a two-row pillar switcher, collapsible `Live & Unread` and `Read later` trays, a five-colour Monet Water Lilies and Tiffany Blue status palette, and an optional Warm Paper light theme on desktop, web, and mobile.

Each pillar tab filters the project list to your chosen group of projects while rolling up five distinct status dots across every workspace in that pillar: sessions waiting on Allow, failed turns, completed unread sessions ready to review, sessions saved to Read later, and actively running sessions. Clicking any coloured status row opens the exact matching session directly, while idle rows open the workspace where you left off. A local daemon listener tracks permission and turn hooks so un-detached `[Handoff]` sessions surface their Allow, Failed, Ready to review, and Running states immediately (while keeping ordinary non-handoff helper subagents quiet), clearing unread status as soon as you view the handoff tab.

## Setup

Requires Paseo 0.19.3 or newer on macOS, Linux, Windows, web, iOS, or Android. No external accounts, tokens, or command-line tools are required.

After enabling the plugin:

1. Open Settings, select Sidebar, and set Sidebar view to Pillar Tabs.
2. Open Settings, select Plugins, and open Pillar Tabs to define your pillar tabs across row 1 and row 2 and assign projects to each tab. Any unassigned project appears automatically under Other and All.
3. Optional: open Settings, select Appearance, and set Theme to Warm Paper to apply the cream paper, warm beige sidebar, soft black ink, and claret highlight palette tuned for the status dots. The status dots adapt automatically when Paseo uses a dark theme or another light theme.

## Capabilities and data

Pillar Tabs contributes a sidebar view, a plugin settings screen, a composer Read later toggle, Command Center actions (`Toggle Read later` and `Configure Pillar Tabs`), an optional light theme, and a local daemon hook listener.

- Pillar tab definitions and project mappings are stored locally on your Paseo host via host-scoped plugin settings, so they stay out of source control and sync across clients connected to that host.
- Active tab selection and collapsed folder or tray states are stored locally per client via device-scoped plugin settings.
- Read later bookmarks and un-detached `[Handoff]` unread turn indicators are stored on each agent's Paseo metadata (`pillar-tabs.readLater` and `pillar-tabs.handoffAttention`) so they persist across restarts and sync between desktop and mobile.
- The plugin makes no external network requests and sends no data outside Paseo.
