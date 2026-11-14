# Clarity for Obsidian

Clarity's workflow inside Obsidian, on desktop and mobile:

- Daily notes seeded from a planner: recurring tasks, timed reminders and habits.
- Insight, idea and reference cards. A card's links say where it leads and why; insights and ideas start **raw** and become **linked** once they have a link.
- Areas and projects. A note belongs to an area or project through its own `area` / `project` property.
- A Today view with reminders, tasks, habit streaks, the next 7 days, active projects and raw cards.

Everything is plain Markdown with YAML properties. Notes stay readable and editable with the plugin turned off.

## Install

**Manual:** copy `main.js`, `manifest.json` and `styles.css` into `<your vault>/.obsidian/plugins/clarity/`, then enable **Clarity** in Settings → Community plugins.

**BRAT (beta):** install the [BRAT](https://github.com/TfTHacker/obsidian42-brat) plugin, choose "Add beta plugin" and enter `theprinceshanto/obsidian-clarity`.

**Manual from a release:** download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/theprinceshanto/obsidian-clarity/releases/latest).

Requires Obsidian 1.9 or later for the Bases views. The rest of the plugin works without them.

## First run

1. Run **Clarity: Create Clarity folders** from the command palette (or the button in Clarity's settings). It creates `Clarity/Planner.md`, templates in `Clarity/Templates` and three views in `Clarity/Views`. Existing files are never overwritten.
2. Edit `Clarity/Planner.md` with your recurring items and habits.
3. Run **Clarity: Open today** (or click the sun icon).

Optional: point the core **Daily notes** plugin at `Clarity/Daily` with date format `YYYY-MM-DD`, and the core **Templates** plugin at `Clarity/Templates`. Daily notes created by Obsidian are then seeded from the planner too.

## Planner syntax

```markdown
## Recurring
- [daily] Write 300 words
- [daily 08:30] Process inbox
- [weekly:Sat 10:00] Weekly review
- [monthly:15] Pay invoices

## Habits
- Read 20 minutes
- Walk outside
```

Weekdays are `Sun` to `Sat`. A monthly item on day 29–31 runs on the last day of shorter months. Items with a time also become reminders. **Clarity: Open planner** reports lines it cannot read.

## Note formats

Every Clarity note has a `clarity` property: `daily`, `planner`, `insight`, `idea`, `reference`, `area` or `project`.

| Type | Properties | Sections |
|---|---|---|
| daily | `date`, `seeded` | Reminders (`- 08:30 text`), Tasks, Habits, Notes |
| insight | `id`, `status`, `created`, `updated` | Short explanation, Possible use, Connections, Backlinks |
| idea | `id`, `status`, `format`, `created`, `updated` | Short description, Context, Possible output, Source connections, Backlinks |
| reference | `id`, `category`, `created`, `updated` | Content |
| area | `id` | Purpose, Standards, Observations, Open questions, Bound projects, Relevant resources |
| project | `id`, `status`, `priority`, `area`, `deadline` | Purpose, Proof, Next actions, Research & ideas, Outputs, Relevant resources |

A card link is one line in the Connections (insight) or Source connections (idea) section:

```markdown
- [[Target note]] · downstream · Gives the thread its opening hook
```

Directions: `none`, `lateral`, `downstream`, `upstream`. Typing a link line by hand marks the card linked. Backlinks, Bound projects and Relevant resources are filled in by the plugin.

## Commands

| Command | What it does |
|---|---|
| Open today | Opens today's note (creating and seeding it if needed) and the Today view |
| Add task to today | Adds a task to today's note |
| Create insight card / idea card / reference card | Creates a card in its folder |
| Create area / Create project | Creates an area or project note |
| Bind note to area or project | Sets the active note's `area` / `project` property |
| Complete project | Marks a project completed; asks for proof first |
| Open planner | Opens the planner and reports lines it cannot read |
| Create Clarity folders | Creates the planner, templates and views that are missing |

## Limits

- Reminders only fire while Obsidian is open, and on mobile only while it is in the foreground.
- Clarity does not sync anything itself. Use Obsidian Sync or any sync you already use for the vault.

## Development

```bash
npm install
npm run dev        # watch build to main.js
npm test           # unit tests for src/core
npm run typecheck
npm run build      # production build
```

`src/core` holds all workflow logic with no Obsidian imports; `src/obsidian` wires it to commands, dialogs, the Today view and vault events.

To release: bump the version in `manifest.json`, `package.json` and `versions.json`, then push a tag with the same version (for example `0.1.1`). The release workflow builds the plugin and attaches `main.js`, `manifest.json` and `styles.css` to a draft release.

## License

[MIT](LICENSE)
