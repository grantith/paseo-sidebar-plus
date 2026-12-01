# Sidebar+

**Your sidebar, organized. See every status at a glance.**

![Sidebar+ for Paseo: groups and subgroups, with status, pull requests, checks, diff stats, and services on every row](assets/00-thumbnail.png)

Sidebar+ puts your Paseo projects in groups and subgroups, and shows status, pull requests, checks, diff stats, and services on every workspace row.

https://github.com/user-attachments/assets/a758b9a0-15e9-418c-b2fd-41fc52a142db

- **Remember the branch, but forgot the workspace?** Search by branch, project, label, or host.
- **Too many projects?** Put them in groups and subgroups with colors and icons.
- **Collapsed a project?** Its status dot still tells you when a workspace needs input.
- **PRs merged?** Select those workspaces and archive them together.

![Sidebar+ grouped by project, with Pinned, status, pull requests, checks, and services](assets/01-hero.png)

## Get started

Requires Paseo 0.16.0 or later on the daemon and the app.

1. Turn on **Enable plugins** in **Settings > Plugins**.
2. From the fork checkout, review the commit you intend to install, then install that exact revision:

   ```bash
   paseo plugin add git:grantith/paseo-sidebar-plus --ref "$(git rev-parse HEAD)"
   ```

3. Choose **Sidebar+** in **Settings > Sidebar**.

You can switch back to the default sidebar in that same setting.

## Why Sidebar+

- **Stop clicking into workspaces.** PR state and checks sit right in the row.
- **Know what's running.** Services and ports, at a glance.
- **Keep each device organized its own way.** Groups and manual order stay on that device.
- **Make it fit.** Move fields, shrink rows, or go roomy.

## Organize

- **Groups and subgroups**, one level deep, each with a color and an icon or emoji.
- **Drag and drop** groups, subgroups, projects, and Pinned. Long-press on touch.
- **Manual order** for workspaces, saved per project.
- **Pinned** section with its own color and icon.
- **Collapse** groups and projects. They show a count, plus a status dot when work needs attention or is running.

![Group editor with colors, icons, and an emoji](assets/03-group-editor.png)

![Collapsed groups and projects with counts and status dots](assets/02-collapsed.png)

## See at a glance

- A slim accent bar and an inset, rounded background mark the open workspace. Faint dividers separate rows without adding height.
- An unread mark beside the title means there is new activity to see. Opening the workspace clears the mark, not an outstanding request for input.
- **Status** for running, needs input, attention, done, and failed.
- **Pull request** number and state: open, draft, merged, or closed. Press it to open the PR.
- **Checks** as passed, pending, or failed count.
- **Diff stats**, **running services** (with ports when available), and **labels**.
- **Last prompt:** by default, titles and timestamps get a little emphasis for 2 hours. On unselected, completed workspaces they soften after 7 days and soften further after 30 days. In **Display preferences**, enter whole numbers from 1 to 9999 for the three cutoffs (hours, days, days), then press **Save**. Each duration must be longer than the previous one; for example, 5 hours, 2 days, and 9 days. Invalid edits leave the saved cutoffs unchanged. Hiding timestamps does not change the title; these cutoffs do not affect Focus mode.
- **Compact rows** that shrink to one line when there is nothing more to show.

![Grouped by status, with pull requests, checks, diff stats, and services on each row](assets/05-group-by-status.png)

## Find

- **Search** by title, branch, project, label, or host.
- **Filters** by host, project, or label.
- **Activity:** expand the line below search to peek at unread and running workspaces without rearranging the project tree. New entries join at the bottom, and existing entries stay put while they qualify. Search and other filters apply. In Focus, recent agent activity can qualify an entry even when its last prompt is older. A workspace that is both unread and running counts toward both totals but appears once.
- Activity shortcuts show the age of their latest activity when **Show last activity** is enabled.
- **Focus mode:** press **Alt+Shift+J** (**Option+Shift+J** on Mac) or use the focus button to hide unpinned workspaces without a prompt in the last **2 days**. Pinned workspaces bypass the time cutoff but still respect search and other filters. Press again to restore the list. Set the cutoff in **Display preferences**. Nothing is archived.
- **Waiting outside Focus:** when only the time cutoff hides a workspace that needs input, a link below the search box opens it without disabling Focus. Press again to visit another waiting workspace. Your search and other filters still apply.
- **Jump to current** brings the open workspace back into view.
- **Sticky headings** on web and desktop.
- **Group by** project, status, or label.
- **Sort:** in project or label grouping, choose **Activity** for newest agent activity first, including activity from linked subagents, or **Prompt** for newest workspace prompt first. Pins and manual ordering keep their positions; status grouping keeps its status order.

![Search matching across groups, with Jump to current](assets/06-search.png)

## Act

- **Workspace menu:** copy path or branch, rename, pin, labels, archive.
- **Group menu:** edit, new subgroup, collapse or expand all, delete.
- **Project:** start a workspace with the **+** button. Open its menu to move or style the project, copy its path, or archive workspaces.

![Workspace menu](assets/07-workspace-menu.png)

![Labels picker](assets/08-labels-picker.png)

## Bulk archive

- **Quick picks:** Done, PR merged, Idle > 7 days, All, None.
- **Not selectable:** running, needs input, pinned, or currently open workspaces, workspaces with an open or draft PR, and workspaces whose protection status cannot be verified. Only visible workspaces matching the selection can be archived.
- **Live progress** with cancel and a failure summary.

![Bulk archive sheet](assets/09-bulk-archive.png)

## Multi-host

With projects on several hosts:

- **Ungrouped projects** split by host.
- **Host tags** on grouped projects, with a color per host.

## Your language, your theme

- **9 languages:** English, Chinese (Simplified), Japanese, Korean, Spanish, French, Portuguese (Brazil), Russian, and Arabic.
- **Theme colors** match Paseo in light and dark.

## What syncs

- **Shared through the Paseo host:** display preferences such as row fields, density, grouping mode, and sort mode.
- **Only on this device:** groups and project membership, manual project, workspace, and Pinned order, heading colors and icons, host tag colors, filters, and collapsed sections. Layouts stored only on the host by an older version are not imported.

## Settings

Open **Display preferences** with the sliders button to choose row fields, adjust density, or filter by host, project, or label.

![Display preferences](assets/04-display-preferences.png)

## Development

```bash
npm ci --ignore-scripts
npm run typecheck
paseo plugin install "$PWD" --id sidebar-plus
paseo plugin reload sidebar-plus
```

## License

[MIT](LICENSE)
