// Files created by "Create Clarity folders": planner, templates for the core Templates plugin, and Bases views.

import { newCardNote } from './cards';
import type { ClaritySettings } from './config';
import { yamlFrontmatter } from './notes';
import { newAreaNote, newProjectNote } from './projects';
import { PLANNER_TEMPLATE } from './recurrence';

const ID = '{{date:YYYYMMDD-HHmm}}';
const TODAY = '{{date:YYYY-MM-DD}}';

function templates(): Record<string, string> {
  const card = (type: 'insight' | 'idea' | 'reference'): string => {
    const n = newCardNote(type, { title: '', body: '' }, ID, TODAY);
    return yamlFrontmatter(n.props) + n.body;
  };
  const area = newAreaNote('', ID);
  const project = newProjectNote({ title: '' }, ID);
  return {
    Daily: `${yamlFrontmatter({ clarity: 'daily', date: TODAY })}## Reminders\n\n## Tasks\n\n## Habits\n\n## Notes\n`,
    Insight: card('insight'),
    Idea: card('idea'),
    Reference: card('reference'),
    Area: `${yamlFrontmatter(area.props)}${area.body}`,
    Project: `${yamlFrontmatter(project.props)}${project.body}`,
  };
}

const PROJECT_COLUMNS = ['file.name', 'status', 'priority', 'area', 'deadline'];
const sortBy = (pairs: [string, 'ASC' | 'DESC'][]): string[] => ['    sort:', ...pairs.flatMap(([p, d]) => [`      - property: ${p}`, `        direction: ${d}`])];
const order = (cols: string[]): string[] => ['    order:', ...cols.map((c) => `      - ${c}`)];
const view = (name: string, cols: string[], sort: [string, 'ASC' | 'DESC'][], filter?: string): string[] => [
  '  - type: table',
  `    name: ${name}`,
  ...(filter ? ['    filters:', '      and:', `        - ${filter}`] : []),
  ...order(cols),
  ...sortBy(sort),
];

function bases(templatesFolder: string): Record<string, string> {
  const knowledgeCols = ['file.name', 'clarity', 'status', 'format', 'category', 'created'];
  const knowledgeSort: [string, 'ASC' | 'DESC'][] = [['status', 'DESC'], ['created', 'DESC']];
  // Templates carry clarity properties too; keep them out of every view.
  const notTemplate = `    - '!file.inFolder(${JSON.stringify(templatesFolder)})'`;
  return {
    Projects: [
      'filters:', '  and:', '    - clarity == "project"', notTemplate,
      'views:',
      ...view('Active', PROJECT_COLUMNS, [['deadline', 'ASC']], 'status == "active"'),
      ...view('All', PROJECT_COLUMNS, [['deadline', 'ASC']]),
      '',
    ].join('\n'),
    Knowledge: [
      'filters:', '  and:', '    - or:', '        - clarity == "insight"', '        - clarity == "idea"', '        - clarity == "reference"', notTemplate,
      'views:',
      ...view('All', knowledgeCols, knowledgeSort),
      ...view('Raw', knowledgeCols, [['created', 'DESC']], 'status == "raw"'),
      ...view('Insights', knowledgeCols, knowledgeSort, 'clarity == "insight"'),
      ...view('Ideas', knowledgeCols, knowledgeSort, 'clarity == "idea"'),
      ...view('Reference', knowledgeCols, [['created', 'DESC']], 'clarity == "reference"'),
      '',
    ].join('\n'),
    Areas: ['filters:', '  and:', '    - clarity == "area"', notTemplate, 'views:', ...view('Areas', ['file.name'], [['file.name', 'ASC']]), ''].join('\n'),
  };
}

export function scaffoldFiles(s: ClaritySettings): { path: string; content: string }[] {
  return [
    { path: s.plannerPath, content: PLANNER_TEMPLATE },
    ...Object.entries(templates()).map(([name, content]) => ({ path: `${s.templatesFolder}/${name}.md`, content })),
    ...Object.entries(bases(s.templatesFolder)).map(([name, content]) => ({ path: `${s.viewsFolder}/${name}.base`, content })),
  ];
}
