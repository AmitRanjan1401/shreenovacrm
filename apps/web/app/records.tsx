'use client';

import { useEffect, useRef, useState } from 'react';
import { Building2, Plus, Search } from 'lucide-react';
import { getCoreRowModel, flexRender, useReactTable, createColumnHelper } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import { api, errorText, label, number, stages, type Lead, type Project, type Stage } from './client';
import { StageBadge } from './dashboard';

type LeadFields = { name: string; phone: string; email: string; source: string; projectId: string; stage: Stage; consent: boolean };
type ProjectFields = Pick<Project, 'name' | 'location' | 'progress'>;

function LeadForm({ lead, projects, close, saved }: { lead: Lead | null; projects: Project[]; close: () => void; saved: () => void }) {
  const { register, handleSubmit, formState } = useForm<LeadFields>({
    defaultValues: lead ? { ...lead, email: lead.email ?? '', projectId: lead.project.id } : { stage: 'NEW', projectId: projects[0]?.id },
  });
  const [error, setError] = useState('');
  const submission = useRef<{ body: string; key: string } | null>(null);
  return <form className="card record-form" onSubmit={handleSubmit(async values => {
    setError('');
    try {
      const body = JSON.stringify({ ...values, email: values.email || null });
      if (!lead && submission.current?.body !== body) {
        submission.current = { body, key: globalThis.crypto.randomUUID() };
      }
      await api(lead ? '/leads/' + lead.id : '/leads', {
        method: lead ? 'PATCH' : 'POST', body,
        headers: submission.current ? { 'Idempotency-Key': submission.current.key } : undefined,
      });
      saved();
    } catch (failure) { setError(errorText(failure)); }
  })}>
    <h2>{lead ? 'Edit Lead' : 'Add Lead'}</h2>
    {error && <p role="alert" className="error">{error}</p>}
    <div className="field-grid">
      <label>Customer name<input {...register('name', { required: true })} required maxLength={120} /></label>
      <label>Phone<input {...register('phone', { required: true })} type="tel" required maxLength={32} /></label>
      <label>Email<input {...register('email')} type="email" maxLength={254} /></label>
      <label>Source<input {...register('source', { required: true })} required maxLength={80} placeholder="Website, referral, direct enquiries" /></label>
      <label>Project<select {...register('projectId', { required: true })} required>{projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
      <label>Stage<select {...register('stage')}>{stages.map(stage => <option key={stage} value={stage}>{label(stage)}</option>)}</select></label>
    </div>
    <label className="checkbox"><input type="checkbox" {...register('consent')} /> Contact consent recorded</label>
    <div className="actions"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={formState.isSubmitting}>{formState.isSubmitting ? 'Saving…' : 'Save Lead'}</button></div>
  </form>;
}

function ProjectForm({ close, saved }: { close: () => void; saved: () => void }) {
  const { register, handleSubmit, formState } = useForm<ProjectFields>({ defaultValues: { progress: 0 } });
  const [error, setError] = useState('');
  return <form className="card record-form" onSubmit={handleSubmit(async values => {
    setError('');
    try {
      await api('/projects', { method: 'POST', body: JSON.stringify(values) });
      saved();
    } catch (failure) { setError(errorText(failure)); }
  })}>
    <h2>Add Project</h2>
    {error && <p role="alert" className="error">{error}</p>}
    <div className="field-grid">
      <label>Name<input {...register('name', { required: true })} required maxLength={120} /></label>
      <label>Location<input {...register('location', { required: true })} required maxLength={120} /></label>
      <label>Progress (%)<input {...register('progress', { valueAsNumber: true })} type="number" min={0} max={100} required /></label>
    </div>
    <div className="actions"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={formState.isSubmitting}>{formState.isSubmitting ? 'Saving…' : 'Save Project'}</button></div>
  </form>;
}

const column = createColumnHelper<Lead>();
const columns = [
  column.accessor('name', { header: 'Customer' }),
  column.accessor('phone', { header: 'Phone', cell: info => <a href={'tel:' + info.getValue()}>{info.getValue()}</a> }),
  column.accessor('project.name', { header: 'Project' }),
  column.accessor('source', { header: 'Source' }),
  column.accessor('stage', { header: 'Stage', cell: info => <StageBadge stage={info.getValue()} /> }),
];

function LeadTable({ rows, edit, archive, busy, archived, canWrite }: { rows: Lead[]; edit: (lead: Lead) => void; archive: (lead: Lead) => void; busy: boolean; archived: boolean; canWrite: boolean }) {
  const table = useReactTable({ data: rows, columns, getCoreRowModel: getCoreRowModel(), getRowId: row => row.id });
  return <div className="table-scroll"><table className="lead-table">
    <thead>{table.getHeaderGroups().map(group => <tr key={group.id}>{group.headers.map(header => <th key={header.id}>{flexRender(header.column.columnDef.header, header.getContext())}</th>)}{canWrite && <th>Actions</th>}</tr>)}</thead>
    <tbody>{table.getRowModel().rows.map(row => <tr key={row.id}>{row.getVisibleCells().map(cell => <td key={cell.id} data-field={String(cell.column.columnDef.header)}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}
      {canWrite && <td data-field="Actions"><div className="row-actions">{!archived && <button onClick={() => edit(row.original)}>Edit</button>}<button disabled={busy} onClick={() => archive(row.original)}>{archived ? 'Restore' : 'Archive'}</button></div></td>}
    </tr>)}</tbody>
  </table></div>;
}

export default function Records({ section, canWrite }: { section: 'leads' | 'projects'; canWrite: boolean }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [results, setResults] = useState<{ rows: Lead[]; total: number }>({ rows: [], total: 0 });
  const [form, setForm] = useState<Lead | null>();
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('');
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const query = new URLSearchParams({ page: String(page), archived: String(archived) });
    if (search) query.set('search', search);
    if (stage) query.set('stage', stage);
    Promise.all([
      api<Project[]>('/projects', options),
      section === 'leads' ? api<{ rows: Lead[]; total: number }>('/leads?' + query, options) : Promise.resolve({ rows: [], total: 0 }),
    ]).then(([projectData, leadData]) => {
      if (controller.signal.aborted) return;
      setProjects(projectData);
      setResults(leadData);
      if (page > 1 && !leadData.rows.length) setPage(Math.max(1, Math.ceil(leadData.total / 25)));
      else { setError(''); setLoading(false); }
    }).catch(failure => {
      if (!controller.signal.aborted) { setError(errorText(failure)); setLoading(false); }
    });
    return () => controller.abort();
  }, [section, search, stage, page, revision, archived]);
  const refresh = () => { setLoading(true); setRevision(value => value + 1); };
  const saved = () => { setForm(undefined); refresh(); };
  async function archive(lead: Lead) {
    if (!archived && !window.confirm('Archive ' + lead.name + '?')) return;
    setBusy(true);
    setActionError('');
    try { await api('/leads/' + lead.id + (archived ? '/restore' : ''), { method: archived ? 'POST' : 'DELETE' }); refresh(); }
    catch (failure) { setActionError(errorText(failure)); }
    finally { setBusy(false); }
  }
  const isLeads = section === 'leads';
  return <>
    <div className="records-toolbar">
      {isLeads && <form className="search" onSubmit={event => {
        event.preventDefault();
        if (search !== searchDraft.trim() || page !== 1) { setLoading(true); setPage(1); setSearch(searchDraft.trim()); }
      }}><Search size={18} /><input aria-label="Search by name or phone" placeholder="Search name or phone" value={searchDraft} onChange={event => setSearchDraft(event.target.value)} maxLength={100} /><button>Search</button></form>}
      {isLeads && <select aria-label="Filter by stage" value={stage} onChange={event => { setLoading(true); setPage(1); setStage(event.target.value); }}>
        <option value="">All stages</option>{stages.map(value => <option key={value} value={value}>{label(value)}</option>)}
      </select>}
      {isLeads && <button type="button" aria-pressed={archived} onClick={() => { setForm(undefined); setLoading(true); setPage(1); setArchived(value => !value); }}>{archived ? 'Show active' : 'Show archived'}</button>}
      {canWrite && <button className="primary" disabled={loading || !!error || (isLeads && (!projects.length || archived))} onClick={() => setForm(null)}><Plus size={18} />{isLeads ? 'Add Lead' : 'Add Project'}</button>}
    </div>
    {actionError && <p className="error" role="alert">{actionError}</p>}
    {form !== undefined && (isLeads ? <LeadForm key={form?.id ?? 'new'} lead={form} projects={projects} saved={saved} close={() => setForm(undefined)} /> :
      <ProjectForm saved={saved} close={() => setForm(undefined)} />)}
    {loading ? <div className="card empty" role="status">Loading records…</div> : error ?
      <div className="card empty" role="alert"><p>{error}</p><button onClick={refresh}>Retry</button></div> : isLeads ?
      <section className="card">
        {results.rows.length ? <LeadTable rows={results.rows} edit={setForm} archive={lead => void archive(lead)} busy={busy} archived={archived} canWrite={canWrite} /> :
          <div className="empty">{projects.length ? 'No leads match this view.' : 'Create a project before adding your first lead.'}</div>}
        <div className="pagination"><span>{number.format(results.total)} leads</span><button disabled={page <= 1} onClick={() => { setLoading(true); setPage(value => value - 1); }}>Previous</button>
          <button disabled={page * 25 >= results.total} onClick={() => { setLoading(true); setPage(value => value + 1); }}>Next</button></div>
      </section> :
      <div className="project-grid">
        {projects.map(project => <section className="card project-panel" key={project.id}><div className="project-icon"><Building2 /></div><h2>{project.name}</h2><p>{project.location}</p><progress aria-label="Project progress" value={project.progress} max="100" /><strong>{project.progress}% complete</strong></section>)}
        {!projects.length && <div className="card empty">No projects yet.</div>}
      </div>}
  </>;
}
