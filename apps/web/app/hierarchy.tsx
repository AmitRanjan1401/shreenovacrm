'use client';

import { useEffect, useState } from 'react';
import { Network, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { api, errorText } from './client';

type OrgUnit = { id: string; parentId: string | null; name: string; kind: string; active: boolean };
type Fields = { name: string; parentId: string; kind: string; active: boolean };
const kinds = { CHANNEL_PARTNER: 'Channel partner', TEAM: 'Sales team', DEPARTMENT: 'Department' };

function UnitForm({ unit, units, close, saved }: { unit: OrgUnit | null; units: OrgUnit[]; close: () => void; saved: () => void }) {
  const { register, handleSubmit, formState } = useForm<Fields>({
    defaultValues: { name: unit?.name ?? '', parentId: unit?.parentId ?? '', kind: unit?.kind ?? 'TEAM', active: unit?.active ?? true },
  });
  const [error, setError] = useState('');
  const excluded = new Set(unit ? [unit.id] : []);
  const children = new Map<string, string[]>();
  for (const item of units) {
    if (item.parentId) children.set(item.parentId, [...(children.get(item.parentId) ?? []), item.id]);
  }
  for (const excludedId of excluded) for (const child of children.get(excludedId) ?? []) excluded.add(child);
  return <form className="record-form card" onSubmit={handleSubmit(async values => {
    try {
      await api(unit ? '/organization/' + unit.id : '/organization', {
        method: unit ? 'PATCH' : 'POST', body: JSON.stringify({ ...values, parentId: values.parentId || null }),
      });
      saved();
    } catch (failure) { setError(errorText(failure)); }
  })}>
    <h2>{unit ? 'Edit Organization Unit' : 'Add Organization Unit'}</h2>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="field-grid">
      <label>Name<input {...register('name', { required: true })} required maxLength={120} /></label>
      <label>Type<select {...register('kind')}>{Object.entries(kinds).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
      <label>Parent<select {...register('parentId')}><option value="">Workspace root</option>{units.filter(item => !excluded.has(item.id)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    </div>
    <label className="checkbox"><input type="checkbox" {...register('active')} /> Active</label>
    <div className="actions"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={formState.isSubmitting}>Save Unit</button></div>
  </form>;
}

export default function Hierarchy() {
  const [units, setUnits] = useState<OrgUnit[]>();
  const [form, setForm] = useState<OrgUnit | null>();
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api<OrgUnit[]>('/organization', { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setUnits(result);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(errorText(failure));
    });
    return () => controller.abort();
  }, [revision]);
  const byParent = new Map<string | null, OrgUnit[]>();
  for (const item of units ?? []) {
    const siblings = byParent.get(item.parentId);
    if (siblings) siblings.push(item);
    else byParent.set(item.parentId, [item]);
  }
  const queue = (byParent.get(null) ?? []).map(unit => ({ unit, depth: 0 })).reverse();
  const flattened: typeof queue = [];
  while (queue.length) {
    const entry = queue.pop()!;
    flattened.push(entry);
    const children = byParent.get(entry.unit.id) ?? [];
    for (let i = children.length - 1; i >= 0; i--) queue.push({ unit: children[i], depth: entry.depth + 1 });
  }
  function refresh() {
    setError('');
    setUnits(undefined);
    setRevision(value => value + 1);
  }
  return <>
    <div className="records-toolbar"><button className="primary" onClick={() => setForm(null)} disabled={!units}><Plus size={18} />Add Unit</button></div>
    {units && form !== undefined && <UnitForm key={form?.id ?? 'new'} unit={form} units={units} close={() => setForm(undefined)} saved={() => { setForm(undefined); refresh(); }} />}
    <section className="card">
      {error ? <div className="empty" role="alert"><p>{error}</p><button onClick={refresh}>Retry</button></div> :
        !units ? <div className="empty" role="status">Loading organization…</div> : !units.length ? <div className="empty">No organization units yet.</div> :
          <ul className="org-list">{flattened.map(({ unit, depth }) => <li key={unit.id}>
            <div style={{ paddingInlineStart: Math.min(depth, 8) * 12 }}><Network size={18} /><span>{unit.name}<small>{kinds[unit.kind as keyof typeof kinds]} · {unit.active ? 'Active' : 'Inactive'}</small></span></div>
            <button onClick={() => setForm(unit)}>Edit</button>
          </li>)}</ul>}
    </section>
  </>;
}
