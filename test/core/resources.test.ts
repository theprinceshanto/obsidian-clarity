import { expect, test } from 'vitest';
import { groupResources } from '../../src/core/resources';

test('groupResources lists each note once, bound first, then outgoing, then incoming', () => {
  const g = groupResources({
    bound: ['b.md', 'a.md'],
    outgoing: ['a.md', 'c.md'],
    incoming: ['c.md', 'd.md', 'b.md'],
    exclude: [],
  });
  expect(g).toEqual({ bound: ['a.md', 'b.md'], outgoing: ['c.md'], incoming: ['d.md'] });
});

test('groupResources drops the area, the project itself and anything linked in Outputs', () => {
  const g = groupResources({
    bound: ['n.md'],
    outgoing: ['Areas/Writing.md', 'Out.md', 'Proj.md', 'x.md'],
    incoming: ['Out.md', 'y.md'],
    exclude: ['Areas/Writing.md', 'Out.md', 'Proj.md'],
  });
  expect(g).toEqual({ bound: ['n.md'], outgoing: ['x.md'], incoming: ['y.md'] });
});

test('groupResources handles nothing', () => {
  expect(groupResources({ bound: [], outgoing: [], incoming: [], exclude: [] })).toEqual({ bound: [], outgoing: [], incoming: [] });
});
