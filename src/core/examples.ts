// Optional example content: a small connected set of areas, projects, knowledge cards, notes and daily notes,
// so a new vault has something to explore. Dates are relative to `today`, so the examples always look current.
// Nothing here is created automatically; the "Add example content" command writes it, skipping files that exist.

import type { ClaritySettings } from './config';
import { shiftDateKey } from './dates';
import { yamlFrontmatter } from './notes';
import { BACKLINKS_BLOCK_MD } from './cards';
import { PROJECTS_BLOCK_MD, RESOURCES_BLOCK_MD } from './projects';

export interface ExampleFile { path: string; content: string }

const section = (heading: string, body = ''): string => `## ${heading}\n${body ? `${body}\n` : ''}`;
const note = (props: Record<string, unknown>, sections: string[]): string => `${yamlFrontmatter(props)}${sections.join('\n')}`;

/** Habits ticked on each of the six days before today, newest last. Matches the starter planner's habits. */
const HABIT_HISTORY: boolean[][] = [[true, true], [true, true], [true, false], [true, true], [false, true], [true, true]];

export function exampleFiles(s: ClaritySettings, today: string): ExampleFile[] {
  const d = (n: number): string => shiftDateKey(today, n);
  const files: ExampleFile[] = [];
  const add = (path: string, content: string): void => { files.push({ path, content }); };

  // ---- areas
  const area = (name: string, id: string, purpose: string, standards: string[]): void => {
    add(`${s.areasFolder}/${name}.md`, note({ clarity: 'area', id }, [
      section('Purpose', purpose),
      section('Standards', standards.map((x) => `- ${x}`).join('\n')),
      section('Observations'),
      section('Open questions'),
      section('Bound projects', PROJECTS_BLOCK_MD),
      section('Relevant resources', RESOURCES_BLOCK_MD),
    ]));
  };
  area('Writing', 'example-area-1', 'Publish one useful piece every week.', ['Draft before research', 'Ship on Thursdays']);
  area('Studio', 'example-area-2', 'Keep the print studio busy and paid on time.', ['Quote within 24 hours', 'Invoice on delivery']);
  area('Health', 'example-area-3', 'Stay strong enough to enjoy the rest.', ['Walk every day', 'Sleep before midnight']);

  // ---- projects
  const project = (title: string, props: Record<string, unknown>, sections: string[]): void => {
    add(`${s.projectsFolder}/${title}.md`, note({ clarity: 'project', ...props }, sections));
  };
  project('Newsletter relaunch', { id: 'example-project-1', status: 'active', priority: 'high', area: '[[Writing]]', deadline: d(16) }, [
    section('Purpose', 'Restart the newsletter with a weekly rhythm.'),
    section('Proof'),
    section('Next actions', '- [x] Write issue #1 outline\n- [ ] Pick a new header image\n- [ ] Import the subscriber list'),
    section('Research & ideas', [
      `### ${today}`, '- Open strong: see [[Readers decide in the first line]].', '- Test a one-line promise at the top of every issue.', '',
      `### ${d(-2)}`, '- A two-colour riso header could carry over to the studio posters.', '',
      `### ${d(-4)}`, '- Fixed issue length keeps a weekly rhythm realistic.', '- Subscribers asked for shorter issues, not fewer.', '',
    ].join('\n')),
    section('Outputs', '- [[Thread - why daily notes fail]]'),
    section('Relevant resources', RESOURCES_BLOCK_MD),
  ]);
  project('Portfolio site', { id: 'example-project-2', status: 'active', priority: 'medium', area: '[[Studio]]', deadline: d(28) }, [
    section('Purpose', 'Show six recent print jobs before open day.'),
    section('Proof'),
    section('Next actions', '- [ ] Choose six case studies\n- [ ] Photograph the posters'),
    section('Research & ideas'),
    section('Outputs'),
    section('Relevant resources', RESOURCES_BLOCK_MD),
  ]);
  project('Half-marathon training', { id: 'example-project-3', status: 'completed', priority: 'low', area: '[[Health]]', deadline: d(-27) }, [
    section('Purpose', 'Finish under two hours.'),
    section('Proof', 'Finished in 1:58:40.'),
    section('Next actions', '- [x] Race day'),
    section('Research & ideas'),
    section('Outputs'),
    section('Relevant resources', RESOURCES_BLOCK_MD),
  ]);

  // ---- knowledge
  add(`${s.insightsFolder}/Constraints make writing faster.md`, note(
    { clarity: 'insight', id: 'example-insight-1', status: 'raw', created: d(-2), updated: d(-2) },
    [
      section('Short explanation', 'A word limit removes the decision of when to stop, so drafts actually finish.'),
      section('Possible use', 'Opening argument for issue #1 of [[Newsletter relaunch]].'),
      section('Connections'),
      section('Backlinks', BACKLINKS_BLOCK_MD),
    ],
  ));
  add(`${s.insightsFolder}/Readers decide in the first line.md`, note(
    { clarity: 'insight', id: 'example-insight-2', status: 'linked', created: d(-11), updated: d(-11) },
    [
      section('Short explanation', 'If the first sentence does not make a promise, nobody reads the second.'),
      section('Possible use', 'Checklist item for every draft.'),
      section('Connections', '- [[Thread - why daily notes fail]] · downstream · Gives the thread its opening hook'),
      section('Backlinks', BACKLINKS_BLOCK_MD),
    ],
  ));
  add(`${s.ideasFolder}/Thread - why daily notes fail.md`, note(
    { clarity: 'idea', id: 'example-idea-1', status: 'raw', format: 'thread', created: d(-4), updated: d(-4) },
    [
      section('Short description', 'Most daily notes are write-only. Show the review loop that fixes it.'),
      section('Context', 'Three weeks of my own notes that I never reread.'),
      section('Possible output', 'X thread, newsletter section'),
      section('Source connections'),
      section('Backlinks', BACKLINKS_BLOCK_MD),
    ],
  ));
  add(`${s.ideasFolder}/Poster series for studio open day.md`, note(
    { clarity: 'idea', id: 'example-idea-2', status: 'linked', format: 'post', created: d(-16), updated: d(-16) },
    [
      section('Short description', 'Six posters, one rule each, printed in two colours.'),
      section('Context', 'Open day is coming up.'),
      section('Possible output', 'Posters, Instagram carousel'),
      section('Source connections', '- [[Constraints make writing faster]] · upstream · Same idea: one hard rule per piece'),
      section('Backlinks', BACKLINKS_BLOCK_MD),
    ],
  ));
  add(`${s.referenceFolder}/Weekly review checklist.md`, note(
    { clarity: 'reference', id: 'example-reference-1', category: 'checklist', created: d(-73), updated: d(-73) },
    [section('Content', 'Empty the inbox. Review every active project. Pick three outcomes for next week.')],
  ));

  // ---- plain notes bound to an area or project
  add(`${s.root}/Notes/Header image ideas.md`, `${yamlFrontmatter({ area: '[[Writing]]', project: '[[Newsletter relaunch]]' })}Riso texture, two colours, the issue number set large.\n`);
  add(`${s.root}/Notes/Meeting with the print shop.md`, `${yamlFrontmatter({ area: '[[Studio]]' })}Proofs arrive Tuesday. Ask about the uncoated stock price.\n`);
  add(`${s.root}/Notes/Reading notes - Deep Work.md`, 'Shallow work expands to fill the day unless the day is planned.\n');

  // ---- daily notes: six past days of habits, plus today
  const daily = (date: string, tasks: string, habits: string, notes = ''): void => {
    add(`${s.dailyFolder}/${date}.md`, `${yamlFrontmatter({ clarity: 'daily', date, seeded: true })}${[
      section('Reminders', '- 08:30 Process inbox'), section('Tasks', tasks), section('Habits', habits), section('Notes', notes),
    ].join('\n')}`);
  };
  HABIT_HISTORY.forEach(([read, walk], i) => {
    const date = d(i - HABIT_HISTORY.length);
    daily(date, '- [x] Process inbox\n- [x] Write 300 words', `- [${read ? 'x' : ' '}] Read 20 minutes\n- [${walk ? 'x' : ' '}] Walk outside`);
  });
  daily(today, '- [x] Process inbox\n- [ ] Write 300 words\n- [ ] Reply to the print shop about proofs', '- [x] Read 20 minutes\n- [ ] Walk outside',
    'Proofs for the poster series came back too dark. Lighten the second colour by 10%.');

  return files;
}
