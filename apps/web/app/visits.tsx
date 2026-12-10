'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { api, dateTime, errorText } from './client';
import LeadPicker from './lead-picker';

type Visit = { id: string; startsAt: string; status: string; lead: { id: string; name: string; project: { name: string } } };
type VisitFields = { startsAt: string; leadId: string };

function localTime(value: string) {
  const date = new Date(value);
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function Schedule({ visit, close, saved }: { visit: Visit | null; close: () => void; saved: () => void }) {
  const { register, handleSubmit, formState, setValue } = useForm<VisitFields>({
    defaultValues: { startsAt: visit ? localTime(visit.startsAt) : '', leadId: visit?.lead.id ?? '' },
  });
  const [error, setError] = useState('');
  return <form className="record-form card" onSubmit={handleSubmit(async values => {
    setError('');
    try {
      const startsAt = new Date(values.startsAt).toISOString();
      await api(visit ? '/visits/' + visit.id : '/visits', {
        method: visit ? 'PATCH' : 'POST', body: JSON.stringify(visit ? { startsAt } : { ...values, startsAt }),
      });
      saved();
    } catch (failure) { setError(errorText(failure)); }
  })}>
    <h2>{visit ? 'Reschedule Visit' : 'Schedule Visit'}</h2>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="field-grid">
      {visit ? <p>{visit.lead.name} · {visit.lead.project.name}</p> : <LeadPicker field={register('leadId', { required: true })} select={id => setValue('leadId', id)} />}
      <label>Date and time<input type="datetime-local" {...register('startsAt', { required: true })} required /></label>
    </div>
    <div className="actions"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={formState.isSubmitting}>Save Visit</button></div>
  </form>;
}

export default function Visits() {
  const [visits, setVisits] = useState<Visit[]>();
  const [form, setForm] = useState<Visit | null>();
  const [month, setMonth] = useState(() => localTime(new Date().toISOString()).slice(0, 7));
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const [year, monthIndex] = month.split('-').map(Number);
    const query = new URLSearchParams({
      from: new Date(year, monthIndex - 1, 1).toISOString(),
      to: new Date(year, monthIndex, 1).toISOString(),
    });
    api<Visit[]>('/visits?' + query, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setVisits(result);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(errorText(failure));
    });
    return () => controller.abort();
  }, [month, revision]);
  function refresh() {
    setForm(undefined);
    setError('');
    setVisits(undefined);
    setRevision(value => value + 1);
  }
  async function changeStatus(visit: Visit, status: 'Completed' | 'Cancelled') {
    setActionError('');
    setBusy(true);
    try {
      await api('/visits/' + visit.id, { method: 'PATCH', body: JSON.stringify({ status }) });
      refresh();
    } catch (failure) { setActionError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <>
    <div className="records-toolbar">
      <CalendarDays size={20} />
      <input aria-label="Visit month" type="month" value={month} onChange={event => { if (event.target.value) { setError(''); setVisits(undefined); setMonth(event.target.value); } }} />
      <button className="primary" onClick={() => setForm(null)} disabled={!visits}><Plus size={18} />Schedule Visit</button>
    </div>
    {actionError && <p className="error" role="alert">{actionError}</p>}
    {form !== undefined && <Schedule key={form?.id ?? 'new'} visit={form} close={() => setForm(undefined)} saved={refresh} />}
    {visits?.length === 500 && <p>Showing up to 500 visits this month.</p>}
    <section className="card">
      {error ? <div className="empty" role="alert"><p>{error}</p><button onClick={refresh}>Retry</button></div> :
        !visits ? <div className="empty" role="status">Loading visits…</div> : !visits.length ? <div className="empty">No site visits this month.</div> :
          <div className="table-scroll"><table><thead><tr><th>Customer</th><th>Project</th><th>Date and time</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>{visits.map(visit => <tr key={visit.id}><td>{visit.lead.name}</td><td>{visit.lead.project.name}</td><td>{dateTime.format(new Date(visit.startsAt))}</td><td>{visit.status}</td>
              <td>{visit.status === 'Scheduled' && <div className="row-actions"><button onClick={() => setForm(visit)}>Reschedule</button><button disabled={busy} onClick={() => void changeStatus(visit, 'Completed')}>Complete</button><button disabled={busy} onClick={() => void changeStatus(visit, 'Cancelled')}>Cancel visit</button></div>}</td>
            </tr>)}</tbody></table></div>}
    </section>
  </>;
}
