// Domain model for Clarity notes. Pure types and constants; no Obsidian imports.

export type Cadence = 'daily' | 'weekly' | 'monthly' | 'once';

export interface RecurringItem {
  text: string;
  cadence: Cadence;
  /** 0 = Sunday … 6 = Saturday. Weekly items only. */
  weekday?: number;
  /** 1–31; clamps to the month's last day. Monthly items only. */
  dayOfMonth?: number;
  /** YYYY-MM-DD. One-time items only. */
  date?: string;
  /** 24-hour HH:MM. A timed item also seeds a reminder. */
  time?: string;
}

export interface Planner {
  recurring: RecurringItem[];
  habits: string[];
}

export interface Reminder {
  time: string;
  text: string;
}

export interface CheckItem {
  text: string;
  done: boolean;
  /** Absolute 0-based line index in the file. */
  line: number;
}

export interface DailyState {
  date: string;
  reminders: Reminder[];
  tasks: CheckItem[];
  habits: CheckItem[];
}

export type CardType = 'insight' | 'idea' | 'reference';
export type CardStatus = 'raw' | 'linked';

export type LinkDirection = 'none' | 'lateral' | 'downstream' | 'upstream';
export const LINK_DIRECTIONS: LinkDirection[] = ['none', 'lateral', 'downstream', 'upstream'];

export interface CardLink {
  target: string;
  direction: LinkDirection;
  reason: string;
}

export type ClarityType = 'daily' | 'planner' | CardType | 'area' | 'project' | 'action';

export const HEADINGS = {
  reminders: 'Reminders',
  tasks: 'Tasks',
  habits: 'Habits',
  notes: 'Notes',
  recurring: 'Reminder & Recurring Tasks',
  /** The planner section's name before it was renamed; still read, so older planners keep working. */
  recurringLegacy: 'Recurring',
  links: 'Links',
  sourceConnections: 'Source connections',
  nextActions: 'Next actions',
  proof: 'Proof',
  purpose: 'Purpose',
  research: 'Research & ideas',
  explanation: 'Short explanation',
  boundProjects: 'Bound projects',
  subAreas: 'Sub-areas',
  linkedNotes: 'Linked notes',
  description: 'Short description',
  possibleOutput: 'Possible output',
  connections: 'Connections',
  backlinks: 'Backlinks',
  outputs: 'Outputs',
  resources: 'Relevant resources',
} as const;
