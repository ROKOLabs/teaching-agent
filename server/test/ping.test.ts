import { afterEach, describe, expect, it } from 'vitest';
import plugin from '../../plugins/learning/.claude-plugin/plugin.json' with { type: 'json' };
import { type Connected, connect, type Era, textOf } from './helpers';

describe.each<Era>(['legacy', 'modern'])('ping over the %s era', (era) => {
  let conn: Connected | undefined;

  afterEach(async () => {
    await conn?.close();
    conn = undefined;
  });

  it('negotiates the expected era', async () => {
    conn = await connect(era);
    expect(conn.client.getProtocolEra()).toBe(era);
  });

  it('reports the plugin version', async () => {
    conn = await connect(era);
    expect(conn.client.getServerVersion()).toMatchObject({ name: 'learning', version: plugin.version });
  });

  it('lists ping', async () => {
    conn = await connect(era);
    const { tools } = await conn.client.listTools();
    expect(tools.map((t) => t.name)).toContain('ping');
  });

  it('returns pong without arguments', async () => {
    conn = await connect(era);
    const result = await conn.client.callTool({ name: 'ping', arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toBe('pong');
  });

  it('echoes a message', async () => {
    conn = await connect(era);
    const result = await conn.client.callTool({ name: 'ping', arguments: { message: 'hello' } });
    expect(textOf(result)).toBe('hello');
  });

  it('returns a tool error for invalid input', async () => {
    conn = await connect(era);
    const result = await conn.client.callTool({ name: 'ping', arguments: { message: 42 } });
    expect(result.isError).toBe(true);
  });
});
