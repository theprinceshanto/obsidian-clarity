import type { Planner } from '../../src/core/types';

/** Example planner shared by the tests. */
export const PROTO_PLANNER: Planner = {
  recurring: [
    { text: 'Process inbox', cadence: 'daily', time: '08:30' },
    { text: 'Write 300 words', cadence: 'daily' },
    { text: 'Weekly review', cadence: 'weekly', weekday: 6, time: '10:00' },
    { text: 'Call Mum', cadence: 'weekly', weekday: 0, time: '18:00' },
    { text: 'Pay studio invoices', cadence: 'monthly', dayOfMonth: 15 },
    { text: 'Back up the vault', cadence: 'monthly', dayOfMonth: 31 },
  ],
  habits: ['Read 20 minutes', 'Walk outside', 'Phone off by 22:00'],
};

/** Example habit history, plus today's state (2026-11-14: only reading done). */
export const PROTO_HISTORY: Record<string, string[]> = {
  '2026-11-08': ['Read 20 minutes', 'Walk outside', 'Phone off by 22:00'],
  '2026-11-09': ['Read 20 minutes', 'Walk outside'],
  '2026-11-10': ['Read 20 minutes', 'Walk outside', 'Phone off by 22:00'],
  '2026-11-11': ['Read 20 minutes'],
  '2026-11-12': ['Read 20 minutes', 'Walk outside', 'Phone off by 22:00'],
  '2026-11-13': ['Read 20 minutes', 'Walk outside'],
  '2026-11-14': ['Read 20 minutes'],
};

export const protoDoneOn = (date: string, name: string): boolean => (PROTO_HISTORY[date] ?? []).includes(name);
