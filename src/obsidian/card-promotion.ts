// Marks an insight or idea as linked as soon as it has a link line, including links typed by hand.

import type { Plugin } from 'obsidian';
import { cardLinks, statusAfterLinks } from '../core/cards';
import type { CardType } from '../core/types';
import { reportError } from './daily-engine';
import { setProps } from './vault-io';

export function registerCardPromotion(plugin: Plugin): void {
  const { app } = plugin;
  plugin.registerEvent(
    app.metadataCache.on('changed', (file, data, cache) => {
      const fm = cache.frontmatter;
      const type = fm?.clarity as CardType | undefined;
      if (type !== 'insight' && type !== 'idea') return;
      const current = typeof fm?.status === 'string' ? fm.status : undefined;
      const next = statusAfterLinks(type, current, cardLinks(data, type).length);
      if (!next || next === current) return;
      setProps(app, file, (props) => { props.status = next; }).catch((e) => reportError(`update ${file.path}`, e));
    }),
  );
}
