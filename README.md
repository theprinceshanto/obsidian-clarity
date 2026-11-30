# Clarity for Obsidian

Clarity's workflow inside Obsidian, on desktop and mobile:

- Daily notes seeded from a planner: recurring tasks, timed reminders and habits.
- Insight, idea and reference cards. A card's links say where it leads and why; insights and ideas start **raw** and become **linked** once they have a link.
- Areas and projects. A note belongs to an area through its own `area` property, set from the note header. A note belongs to a project when the project links to it under Research & ideas or Outputs: picking a project in the header asks which section (research links go in today's entry), unticking it takes the link out, and links typed in the project show up in the header. A note can be in several projects at once. Type a name in the header's Action field and press Enter to link the note in that action; a new name creates a note in `Clarity/Knowledge/Actions`. The header appears on notes anywhere in the vault; a setting limits it to the Clarity folder.
- A Today view with reminders, tasks, habit streaks, the next 7 days, active projects and raw cards.
- AI access for Claude Code and Codex, so every model and session works from the same projects. You choose what stays hidden.

Everything is plain Markdown with YAML properties. Notes stay readable and editable with the plugin turned off.

## Screenshots

**Desktop.** A project note with its interactive header (status, priority, area and deadline are menus and a date picker), dated research entries you can fold, and the Today view in the sidebar:

![A project note beside the Today view](docs/screenshots/desktop-project.jpg)

**Insights and ideas** keep their short text, connections and an auto-filled Backlinks list. **Areas** can sit inside other areas (the **Inside** pill in an area's header sets its `parent`), and a project or note can belong to several areas (tick more than one in the **Area** pill). A project that grows into something ongoing (a product, say) can be **promoted to an area** from its Status pill or the *Promote project to area* command: it moves to the Areas folder inside its own area, keeps its purpose, research log, outputs and links, and gains Bound projects. Its Proof becomes Standards, since an area never finishes; proof already written moves to that day's research entry. It keeps working like a project (Research entry, research folding, notes linked from its sections), and its next action shows in Today's tasks. An area that has areas inside it gets a **Sub-areas** section listing them; its Bound projects show its own projects and those of every area below it, by priority, naming the sub-area a project comes through. In the file explorer, top-level areas come first, then a line, then the areas inside them:

| Insight | Area |
|---|---|
| ![An insight note](docs/screenshots/desktop-insight.jpg) | ![An area note](docs/screenshots/desktop-area.jpg) |

**Mobile.** The same plugin on a phone: the Today view and a project note.

<p>
  <img src="docs/screenshots/mobile-today.png" alt="The Today view on a phone" width="300">
  &nbsp;&nbsp;
  <img src="docs/screenshots/mobile-project.png" alt="A project note on a phone" width="300">
</p>

The accent colour follows your Obsidian accent colour (Settings, Appearance). The screenshots use the optional example content from **Clarity: Add example content**.

## Install

**Manual:** copy `main.js`, `manifest.json` and `styles.css` into `<your vault>/.obsidian/plugins/clarity/`, then enable **Clarity** in Settings → Community plugins.

**BRAT (beta):** install the [BRAT](https://github.com/TfTHacker/obsidian42-brat) plugin, choose "Add beta plugin" and enter `theprinceshanto/obsidian-clarity`.

**Manual from a release:** download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/theprinceshanto/obsidian-clarity/releases/latest).

Requires Obsidian 1.9 or later for the Bases views. The rest of the plugin works without them.

## First run

1. Run **Clarity: Create Clarity folders** from the command palette (or the button in Clarity's settings). It creates `Clarity/Planner.md`, templates in `Clarity/Templates` and three views in `Clarity/Views`. Existing files are never overwritten.
2. Optional: run **Clarity: Add example content** (or the button in settings) for a small connected sample set: three areas, three projects, insights, ideas, a reference, notes and a week of daily notes. Nothing is overwritten.
3. Edit `Clarity/Planner.md` with your recurring items and habits.
4. Run **Clarity: Open today** (or click the sun icon).

Optional: point the core **Daily notes** plugin at `Clarity/Daily` with date format `YYYY-MM-DD`, and the core **Templates** plugin at `Clarity/Templates`. Daily notes created by Obsidian are then seeded from the planner too.

## Planner syntax

```markdown
## Reminder & Recurring Tasks
- [daily] Write 300 words
- [daily 08:30] Process inbox
- [weekly:Sat 10:00] Weekly review
- [monthly:15] Pay invoices
- [once:2026-11-20 15:00] Call the dentist

## Habits
- Read 20 minutes
- Walk outside
```

Weekdays are `Sun` to `Sat`. A monthly item on day 29–31 runs on the last day of shorter months. `once:` sets an item for a single date. Items with a time also become reminders, so a one-time item with a time is a one-off reminder. In Live Preview each line is an editable row: pick Daily, Weekly, Monthly or One time, set the weekday, day or date, and the time. Notes made before the section was renamed from `## Recurring` still work. **Clarity: Open planner** reports lines it cannot read.

## Note formats

Every Clarity note has a `clarity` property: `daily`, `planner`, `insight`, `idea`, `reference`, `area` or `project`.

| Type | Properties | Sections |
|---|---|---|
| daily | `date`, `seeded` | Reminders (`- 08:30 text`), Tasks, Habits, Notes |
| insight | `id`, `status`, `created`, `updated` | Short explanation, Possible use, Connections, Backlinks |
| idea | `id`, `status`, `format`, `created`, `updated` | Short description, Context, Possible output, Source connections, Backlinks |
| reference | `id`, `category`, `created`, `updated` | None (free-form) |
| action | `id`, `created` | Linked notes |
| area | `id`, `parent` (optional) | Purpose, Standards, Observations, Open questions, Bound projects, Relevant resources |
| project | `id`, `status`, `priority`, `area` (one or a list), `deadline` | Purpose, Proof, Next actions, Research & ideas, Outputs, Relevant resources |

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
| Bind note to areas | Switches the active note's areas on or off |
| Complete project | Marks a project completed; asks for proof first |
| Promote project to area | Turns the active project into an area inside its own area |
| Open planner | Opens the planner and reports lines it cannot read |
| Create Clarity folders | Creates the planner, templates and views that are missing |
| Add example content | Adds a small sample set of areas, projects, cards, notes and daily notes; never overwrites |

## AI access (Claude Code, Codex)

Clarity includes an MCP server, so Claude Code and Codex can read and edit the vault. Projects then stay consistent when you switch models, sessions or tools: each session starts from the project note and logs its work back to it.

**Connect.** In Settings → Clarity → AI access, copy the command for your tool and run it once in a terminal (needs Node.js):

```bash
claude mcp add --scope user clarity -- node "<vault>/.obsidian/plugins/clarity/mcp-server.js"
codex mcp add clarity -- node "<vault>/.obsidian/plugins/clarity/mcp-server.js"
```

The plugin writes `mcp-server.js` next to itself on desktop. The server works on the vault files directly, so Obsidian does not have to be open.

**Link a code folder.** Put a `.clarity` file in the folder, or ask the AI to link it. `area: <area name>` suits a product repository that serves several projects over time: each session loads the active project the request is about (asking when unsure), and new projects in that area are included without relinking. `project: <project name>` ties the folder to one project. Sessions call `current_project` first and log what they did under today's date in that project's Research & ideas.

**Tools.** `current_project`, `link_folder`, `list_areas`, `set_area_parent`, `promote_project`, `add_to_area`, `bind_note_to_area`, `create_project`, `create_area`, `create_card` (insight, idea, reference), `create_action`, `create_daily_note`, `list_projects`, `get_project`, `add_research_entry`, `add_next_action`, `complete_next_action`, `link_output`, `get_today`, `add_task`, `search_notes`, `list_notes`, `read_note`, `write_note`, `replace_in_note`, `delete_note`.

**Privacy.** Everything is readable and writable by default. To hide notes, list folders or notes under **Hidden from AI** in settings, or use the **Visible to AI / Hidden from AI** switch in a note's header (it sets `ai-hidden: true`). Hidden applies to the AI only; Obsidian shows those notes as usual. For the AI, a hidden note does not exist: it is left out of search, lists and backlinks, reading or writing it fails as if it were missing, and links to it read `[[hidden note]]`.

**Safeguards.** Deleting moves a note to the vault's `.trash` folder. Replacing a whole note first saves the old text in `.obsidian/plugins/clarity/ai-backups`. A note that links to hidden notes can't be replaced in full, so those links are never lost.

Notes a model opens are sent to that model's provider (Anthropic for Claude, OpenAI for Codex) as part of the conversation. Hide anything that should not leave your computer.

## Limits

- Reminders only fire while Obsidian is open, and on mobile only while it is in the foreground.
- AI access works from a computer; phones cannot run the server.
- Clarity does not sync anything itself. Use Obsidian Sync or any sync you already use for the vault.

## Development

```bash
npm install
npm run dev        # watch build to main.js
npm test           # unit tests for src/core
npm run typecheck
npm run build      # production build
```

`src/core` holds all workflow logic with no Obsidian imports; `src/obsidian` wires it to commands, dialogs, the Today view and vault events; `src/mcp` is the MCP server, bundled into `main.js` and written out by the plugin.

To release: bump the version in `manifest.json`, `package.json` and `versions.json`, then push a tag with the same version (for example `0.1.1`). The release workflow builds the plugin and attaches `main.js`, `manifest.json` and `styles.css` to a draft release.

## License

[MIT](LICENSE)
