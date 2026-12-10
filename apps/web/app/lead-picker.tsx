'use client';

import { useState } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';
import { api, errorText, type Lead } from './client';

export default function LeadPicker({ field, select, project }: { field: UseFormRegisterReturn; select: (id: string) => void; project?: string }) {
  const [search, setSearch] = useState('');
  const [leads, setLeads] = useState<Lead[]>();
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');

  async function find() {
    setSearching(true);
    setError('');
    try {
      const params = new URLSearchParams({ search: search.trim() });
      if (project) params.set('project', project);
      const result = await api<{ rows: Lead[] }>('/leads?' + params);
      setLeads(result.rows);
      select(result.rows[0]?.id ?? '');
    } catch (failure) { setError(errorText(failure)); }
    finally { setSearching(false); }
  }

  return <>
    <div>
      <div className="search"><input aria-label="Search customer" placeholder="Search by name or phone" value={search} onChange={event => setSearch(event.target.value)} maxLength={100} />
        <button type="button" onClick={() => void find()} disabled={searching}>{searching ? 'Searching…' : 'Find Lead'}</button></div>
      {error && <p className="error" role="alert">{error}</p>}
      {leads && !leads.length && <p role="status">No matching leads.</p>}
    </div>
    <label>Lead<select required {...field}><option value="">Select a lead</option>
      {leads?.map(lead => <option key={lead.id} value={lead.id}>{lead.name} · {lead.project.name}</option>)}</select></label>
  </>;
}
