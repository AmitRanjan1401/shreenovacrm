'use client';

import { useEffect, useState } from 'react';
import { Building2, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { api, errorText, type Project } from './client';
import LeadPicker from './lead-picker';

type Booking = { id: string; amount: string; lead: { name: string } };
type Unit = { id: string; code: string; unitType: string; status: string; bookings: Booking[] };
type Fields = { code: string; unitType: string; leadId: string; amount: string };
const unitTypes = ['1 BHK', '2 BHK', '3 BHK', '4 BHK', 'Penthouse', 'Villa', 'Plot', 'Commercial'];

function UnitForm({ projectId, unit, close, saved }: { projectId: string; unit: Unit | null; close: () => void; saved: () => void }) {
  const { register, setValue, handleSubmit, formState } = useForm<Fields>();
  const [error, setError] = useState('');
  return <form className="card record-form" onSubmit={handleSubmit(async values => {
    setError('');
    try {
      await api(unit ? '/bookings' : '/inventory', {
        method: 'POST', body: JSON.stringify(unit ? { unitId: unit.id, leadId: values.leadId, amount: values.amount } :
          { projectId, code: values.code, unitType: values.unitType }),
      });
      saved();
    } catch (failure) { setError(errorText(failure)); }
  })}>
    <h2>{unit ? 'Book Unit ' + unit.code : 'Add Inventory Unit'}</h2>
    {error && <p role="alert" className="error">{error}</p>}
    <div className="field-grid">
      {unit ? <>
        <LeadPicker field={register('leadId', { required: true })} select={id => setValue('leadId', id)} project={projectId} />
        <label>Booking amount (INR)<input {...register('amount', { required: true })} inputMode="decimal" maxLength={17} required /></label>
      </> : <>
        <label>Unit code<input {...register('code', { required: true })} maxLength={48} required /></label>
        <label>Type<select {...register('unitType')}>{unitTypes.map(type => <option key={type}>{type}</option>)}</select></label>
      </>}
    </div>
    <div className="actions"><button type="button" onClick={close}>Close</button><button className="primary" disabled={formState.isSubmitting}>{unit ? 'Confirm Booking' : 'Save Unit'}</button></div>
  </form>;
}

export default function Inventory() {
  const [projects, setProjects] = useState<Project[]>();
  const [projectId, setProjectId] = useState('');
  const [units, setUnits] = useState<Unit[]>();
  const [form, setForm] = useState<Unit | null>();
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<Project[]>('/projects', { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) {
        setProjects(result);
        setProjectId(current => current || result[0]?.id || '');
      }
    }).catch(failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    api<Unit[]>('/inventory?project=' + projectId, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setUnits(result);
    }).catch(failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  }, [projectId, revision]);

  function refresh() {
    setError('');
    setUnits(undefined);
    setForm(undefined);
    setRevision(value => value + 1);
  }
  async function cancel(booking: Booking) {
    if (!window.confirm('Cancel this booking and release the unit?')) return;
    setActionError('');
    setBusy(true);
    try { await api('/bookings/' + booking.id + '/cancel', { method: 'POST' }); refresh(); }
    catch (failure) { setActionError(errorText(failure)); }
    finally { setBusy(false); }
  }

  return <>
    <div className="records-toolbar">
      <Building2 size={20} />
      <select aria-label="Inventory project" value={projectId} onChange={event => {
        setProjectId(event.target.value); setUnits(undefined); setError(''); setForm(undefined);
      }} disabled={!projects?.length}>{!projects?.length && <option value="">Select project</option>}{projects?.map(project => <option value={project.id} key={project.id}>{project.name}</option>)}</select>
      <button className="primary" disabled={!units || !!error} onClick={() => setForm(null)}><Plus size={18} />Add Unit</button>
    </div>
    {actionError && <p className="error" role="alert">{actionError}</p>}
    {form !== undefined && <UnitForm key={form?.id ?? 'new'} projectId={projectId} unit={form} close={() => setForm(undefined)} saved={refresh} />}
    <section className="card">
      {error ? <div className="empty" role="alert"><p>{error}</p><button onClick={refresh}>Retry</button></div> :
        projects?.length === 0 ? <div className="empty">Add a project to manage inventory.</div> :
        !units ? <div className="empty" role="status">Loading inventory…</div> : !units.length ? <div className="empty">No units in this project yet.</div> :
          <div className="table-scroll"><table><thead><tr><th>Unit</th><th>Type</th><th>Status</th><th>Customer</th><th>Booking amount</th><th>Actions</th></tr></thead>
            <tbody>{units.map(unit => {
              const booking = unit.bookings[0];
              return <tr key={unit.id}><td>{unit.code}</td><td>{unit.unitType}</td><td>{unit.status}</td>
                <td>{booking?.lead.name ?? '—'}</td><td>{booking ? '₹' + booking.amount : '—'}</td>
                <td>{unit.status === 'Available' ? <button onClick={() => setForm(unit)}>Book unit</button> :
                  booking && <button disabled={busy} onClick={() => void cancel(booking)}>Cancel booking</button>}</td></tr>;
            })}</tbody></table></div>}
    </section>
  </>;
}
