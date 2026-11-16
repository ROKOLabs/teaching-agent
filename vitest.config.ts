import { defineConfig } from 'vitest/config';
import plugin from './plugins/learning/.claude-plugin/plugin.json' with { type: 'json' };

export default defineConfig({
  define: { __PLUGIN_VERSION__: JSON.stringify(plugin.version) },
  test: { include: ['server/test/**/*.test.ts'] },
});
