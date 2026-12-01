import { readFileSync } from 'node:fs';
import { BadBody } from '../social.abstract';
import { readBufferWorkspace } from './buffer.workspace';

export const isBufferProvider = (id: string) => ['x-buffer', 'tiktok-buffer'].includes(id);

export async function assertBufferWorkspace(organizationId: string) {
  if (!organizationId || (organizationId !== process.env.BUFFER_POSTIZ_ORGANIZATION_ID && !(await readBufferWorkspace(organizationId)))) {
    throw new BadBody('buffer', '{}', '{}', 'Buffer is not enabled for this workspace.');
  }
}

export type BufferChannel = {
  id: string; name: string; displayName?: string; service: string; avatar: string;
  organizationId: string; isDisconnected: boolean; isLocked: boolean; isQueuePaused: boolean;
  allowedActions: string[];
};

export class BufferClient {
  constructor(private readonly request: typeof fetch = fetch) {}

  private async credentials(workspaceId?: string) {
    if (workspaceId && workspaceId !== process.env.BUFFER_POSTIZ_ORGANIZATION_ID) {
      const settings = await readBufferWorkspace(workspaceId);
      if (!settings) throw new Error('Buffer is not configured for this workspace.');
      return settings;
    }
    const apiKey = process.env.BUFFER_API_KEY_FILE
      ? readFileSync(process.env.BUFFER_API_KEY_FILE, 'utf8').trim()
      : process.env.BUFFER_API_KEY?.trim();
    return { apiKey, organizationId: process.env.BUFFER_ORGANIZATION_ID };
  }

  async configured(workspaceId: string) {
    if (workspaceId === process.env.BUFFER_POSTIZ_ORGANIZATION_ID) return true;
    return !!(await readBufferWorkspace(workspaceId));
  }

  async organizations(apiKey: string): Promise<Array<{ id: string; name: string }>> {
    const result = await this.queryWithKey<{ account: { organizations: Array<{id: string; name: string}> } }>(
      'query { account { organizations { id name } } }', {}, apiKey);
    return result.account.organizations;
  }

  async query<T>(query: string, variables: Record<string, unknown> = {}, workspaceId?: string): Promise<T> {
    return this.queryWithKey<T>(query, variables, (await this.credentials(workspaceId)).apiKey);
  }

  private async queryWithKey<T>(query: string, variables: Record<string, unknown>, key?: string): Promise<T> {
    if (!key) throw new Error('Buffer key is not configured on the server.');
    // Fixed endpoint, no redirects, no automatic mutation retries, no remote bodies in errors.
    const response = await this.request('https://api.buffer.com', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    if (!response.ok) throw new Error(`Buffer HTTP ${response.status}`);
    const body = await response.json();
    if (body.errors?.length || !body.data) throw new Error('Buffer rejected the GraphQL request.');
    return body.data as T;
  }

  async channels(workspaceId?: string): Promise<BufferChannel[]> {
    const { organizationId, apiKey } = await this.credentials(workspaceId);
    if (!organizationId) throw new Error('Buffer organization is not configured.');
    const { channels } = await this.queryWithKey<{ channels: BufferChannel[] }>(
      `query Channels($input: ChannelsInput!) { channels(input: $input) {
        id name displayName service avatar organizationId isDisconnected isLocked isQueuePaused allowedActions
      } }`, { input: { organizationId } }, apiKey);
    const allowed = (process.env.BUFFER_CHANNEL_IDS || '').split(',').map(x => x.trim()).filter(Boolean);
    // Explicit allowlist prevents accidental publication on additional accounts.
    return channels.filter(c => c.organizationId === organizationId &&
      (workspaceId && workspaceId !== process.env.BUFFER_POSTIZ_ORGANIZATION_ID || allowed.includes(c.id)));
  }

  async channel(id: string, service: string, workspaceId?: string) {
    const channel = (await this.channels(workspaceId)).find(c => c.id === id && c.service === service);
    if (!channel || channel.isDisconnected || channel.isLocked || channel.isQueuePaused || !channel.allowedActions?.includes('scheduleUpdates')) {
      throw new Error('Buffer channel is unavailable, disconnected, locked or paused.');
    }
    return channel;
  }
}
