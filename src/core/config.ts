// Plugin settings model. Kept free of Obsidian imports so core code and tests can use it.

export interface ClaritySettings {
  root: string;
  dailyFolder: string;
  plannerPath: string;
  insightsFolder: string;
  ideasFolder: string;
  referenceFolder: string;
  actionsFolder: string;
  areasFolder: string;
  projectsFolder: string;
  templatesFolder: string;
  viewsFolder: string;
  reminders: boolean;
  openTodayOnStartup: boolean;
  /** Notes outside the Clarity folder get the note header too. */
  headerOnAllNotes: boolean;
  /** Notes and folders Claude and Codex cannot see. Everything else is open to them. */
  aiHidden: string[];
}

export const DEFAULT_SETTINGS: ClaritySettings = {
  root: 'Clarity',
  dailyFolder: 'Clarity/Daily',
  plannerPath: 'Clarity/Planner.md',
  insightsFolder: 'Clarity/Knowledge/Insights',
  ideasFolder: 'Clarity/Knowledge/Ideas',
  referenceFolder: 'Clarity/Knowledge/Reference',
  actionsFolder: 'Clarity/Knowledge/Actions',
  areasFolder: 'Clarity/Areas',
  projectsFolder: 'Clarity/Projects',
  templatesFolder: 'Clarity/Templates',
  viewsFolder: 'Clarity/Views',
  reminders: true,
  openTodayOnStartup: true,
  headerOnAllNotes: true,
  aiHidden: [],
};

/** Rewrites every default path that sits under the old root to sit under a new root. */
export function withRoot(s: ClaritySettings, root: string): ClaritySettings {
  const move = (p: string): string => (p === s.root || p.startsWith(`${s.root}/`) ? root + p.slice(s.root.length) : p);
  return {
    ...s,
    root,
    dailyFolder: move(s.dailyFolder),
    plannerPath: move(s.plannerPath),
    insightsFolder: move(s.insightsFolder),
    ideasFolder: move(s.ideasFolder),
    referenceFolder: move(s.referenceFolder),
    actionsFolder: move(s.actionsFolder),
    areasFolder: move(s.areasFolder),
    projectsFolder: move(s.projectsFolder),
    templatesFolder: move(s.templatesFolder),
    viewsFolder: move(s.viewsFolder),
    aiHidden: s.aiHidden.map(move),
  };
}
