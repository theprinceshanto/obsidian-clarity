// "Relevant resources" for a project: notes bound to it, notes it links to, and notes that link to it.
// Pure grouping logic; the Obsidian layer supplies the paths.

export interface ResourceInput {
  /** Notes whose `project` property points at this project. */
  bound: string[];
  /** Notes this project links to, outside its Outputs section. */
  outgoing: string[];
  /** Notes that link to this project. */
  incoming: string[];
  /** Never listed: the project itself, its area, and everything already linked in Outputs. */
  exclude: string[];
}

export interface ResourceGroups {
  bound: string[];
  outgoing: string[];
  incoming: string[];
}

/** Each note appears once, in the first group that has it: bound, then outgoing, then incoming. */
export function groupResources(input: ResourceInput): ResourceGroups {
  const seen = new Set(input.exclude);
  const take = (paths: string[]): string[] => {
    const out: string[] = [];
    for (const p of [...new Set(paths)].sort((a, b) => a.localeCompare(b))) {
      if (seen.has(p)) continue;
      seen.add(p);
      out.push(p);
    }
    return out;
  };
  const bound = take(input.bound);
  const outgoing = take(input.outgoing);
  const incoming = take(input.incoming);
  return { bound, outgoing, incoming };
}
