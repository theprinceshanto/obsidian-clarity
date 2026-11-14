// Fires today's reminders while Obsidian is open. Plugins cannot schedule OS alarms, so nothing fires when the app is closed.

import { Notice, TFile, type App } from 'obsidian';
import type { ClaritySettings } from '../core/config';
import { parseDaily } from '../core/daily';
import { toDateKey } from '../core/dates';
import { dueReminders, reminderKey } from '../core/reminders';
import { dailyPath } from './daily-engine';

const TICK_MS = 30_000;

export class ReminderScheduler {
  private timer: number | null = null;
  private readonly fired = new Set<string>();

  constructor(private readonly app: App, private readonly settings: () => ClaritySettings) {}

  start(): void {
    if (this.timer !== null) return;
    this.timer = window.setInterval(() => void this.tick(), TICK_MS);
    void this.tick();
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  private async tick(): Promise<void> {
    const s = this.settings();
    if (!s.reminders) return;
    const now = new Date();
    const today = toDateKey(now);
    const file = this.app.vault.getAbstractFileByPath(dailyPath(s, today));
    if (!(file instanceof TFile)) return;
    const { reminders } = parseDaily(await this.app.vault.cachedRead(file), today);
    for (const r of dueReminders(reminders, today, now.getHours() * 60 + now.getMinutes(), this.fired)) {
      this.fired.add(reminderKey(today, r));
      new Notice(`Reminder: ${r.text}`, 10_000);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification('Clarity reminder', { body: `${r.time} ${r.text}` });
        } catch {
          // Some platforms expose Notification but refuse to construct it; the Notice above is enough.
        }
      }
    }
  }
}
