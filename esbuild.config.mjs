import esbuild from 'esbuild';
import { builtinModules } from 'node:module';

const prod = process.argv[2] === 'production';

// The MCP server for Claude Code and Codex runs under Node, outside Obsidian. It is built first and carried
// inside main.js as text; the plugin writes it next to itself (src/obsidian/ai-access.ts).
const buildServer = async () => {
  const out = await esbuild.build({
    entryPoints: ['src/mcp/server.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    minify: prod,
    write: false,
    logLevel: 'warning',
  });
  return out.outputFiles[0].text;
};

const mcpServer = {
  name: 'mcp-server',
  setup(build) {
    build.onResolve({ filter: /^virtual:mcp-server$/ }, () => ({ path: 'mcp-server', namespace: 'mcp-server' }));
    build.onLoad({ filter: /.*/, namespace: 'mcp-server' }, async () => ({ contents: await buildServer(), loader: 'text', watchFiles: [] }));
  },
};

const context = await esbuild.context({
  entryPoints: ['src/main.ts'],
  bundle: true,
  external: [
    'obsidian',
    'electron',
    '@codemirror/autocomplete',
    '@codemirror/collab',
    '@codemirror/commands',
    '@codemirror/language',
    '@codemirror/lint',
    '@codemirror/search',
    '@codemirror/state',
    '@codemirror/view',
    '@lezer/common',
    '@lezer/highlight',
    '@lezer/lr',
    ...builtinModules,
  ],
  format: 'cjs',
  target: 'es2020',
  logLevel: 'info',
  sourcemap: prod ? false : 'inline',
  treeShaking: true,
  minify: prod,
  outfile: 'main.js',
  plugins: [mcpServer],
});

if (prod) {
  await context.rebuild();
  await context.dispose();
} else {
  await context.watch();
}
