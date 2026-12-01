'use client';
import { useEffect, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
type Channel = { id: string; name: string; handle: string; available: boolean };
export const BufferChannelSelect = ({ identifier }: { identifier: string }) => {
  const fetch = useFetch();
  const { register } = useFormContext();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [configure, setConfigure] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [organizations, setOrganizations] = useState<Array<{id: string; name: string}>>([]);
  const [bufferOrganizationId, setBufferOrganizationId] = useState('');
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true); setError('');
    try {
      const response = await fetch('/integrations/buffer/settings', { method: 'POST',
        body: JSON.stringify({ apiKey, ...(bufferOrganizationId ? { bufferOrganizationId } : {}) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.message === 'string' ? data.message : 'Buffer connection could not be saved.');
      if (data.organizations) { setOrganizations(data.organizations); return; }
      if (data.configured !== true) throw new Error('Buffer connection could not be saved.');
      setApiKey(''); setConfigure(false); setOrganizations([]); setBufferOrganizationId(''); setRevision(r => r + 1);
    } catch (e) { setError(e instanceof Error ? e.message : 'Buffer connection could not be saved.'); }
    finally { setSaving(false); }
  };
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setChannels([]);
    fetch(`/integrations/buffer/channels/${identifier}`)
      .then(async response => { if (!response.ok) throw new Error(); return response.json(); })
      .then(data => {
        if (data?.configured === false) { if (active) setConfigure(true); return; }
        if (!Array.isArray(data)) throw new Error(); if (active) setChannels(data);
      })
      .catch(() => { if (active) setError('Buffer channels could not be loaded. Ask the administrator to check the server configuration.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [identifier, revision]);
  if (configure) return <div className="flex flex-col gap-3">
    <p>Connect your own Buffer account to this Postiz workspace.</p>
    <label>Buffer API key<input type="password" autoComplete="off" value={apiKey} onChange={e => { setApiKey(e.target.value); setOrganizations([]); setBufferOrganizationId(''); }} className="w-full bg-transparent border rounded p-2" /></label>
    {!!organizations.length && <label>Buffer organization<select value={bufferOrganizationId} onChange={e => setBufferOrganizationId(e.target.value)}>
      <option value="">Choose an organization</option>
      {organizations.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select></label>}
    <button type="button" disabled={saving || !apiKey || (!!organizations.length && !bufferOrganizationId)} onClick={save}>
      {saving ? 'Checking…' : 'Save Buffer connection'}
    </button>
    {error && <span role="alert">{error}</span>}
  </div>;
  return <label className="flex flex-col gap-2">Buffer channel
    <select {...register('channelId')} disabled={loading || !!error} required>
      <option value="">{loading ? 'Loading channels…' : 'Choose a channel'}</option>
      {channels.map(c => <option key={c.id} value={c.id} disabled={!c.available}>
        {c.name} (@{c.handle}){!c.available ? ' — unavailable' : ''}
      </option>)}
    </select>
    {error && <span role="alert">{error}</span>}
    {!loading && !error && !channels.length && <span>No authorized channels found. Check the server channel allowlist.</span>}
  </label>;
};
