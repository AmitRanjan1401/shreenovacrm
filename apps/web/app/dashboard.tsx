'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight, BarChart3, Bot, Building2, CalendarDays, Funnel, Handshake, KeyRound, MessageSquare, Plus, Target, UsersRound } from 'lucide-react';
import { api, chartDate, dateTime, errorText, label, number, type DashboardData, type LeadSummary } from './client';

export function StageBadge({ stage }: { stage: string }) {
  return <span className={'stage stage-' + stage.toLowerCase()}>{label(stage)}</span>;
}

function relativeActivity(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).valueOf()) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return minutes + ' min ago';
  if (minutes < 1440) return Math.floor(minutes / 60) + ' hr ago';
  return Math.floor(minutes / 1440) + ' d ago';
}

function LeadRow({ lead }: { lead: LeadSummary }) {
  return <tr>
    <td><div className="lead-name"><span className="initial">{lead.name.split(' ').slice(0, 2).map(word => word[0]).join('').toUpperCase()}</span>{lead.name}</div></td>
    <td>{lead.source}</td><td>{lead.owner?.name ?? 'Unassigned'}</td>
    <td><StageBadge stage={lead.stage} /></td><td><time dateTime={lead.updatedAt} title={dateTime.format(new Date(lead.updatedAt))}>{relativeActivity(lead.updatedAt)}</time></td>
  </tr>;
}

function SalesAssistant({ data }: { data: DashboardData }) {
  const [answer, setAnswer] = useState('');
  const options = [
    ['Summarize this period', `${number.format(data.total)} leads entered the CRM. ${number.format(data.qualified)} are at a qualified stage or later. ${number.format(data.bookings)} bookings were recorded.`],
    ['Show pending follow-ups', `${number.format(data.pending)} active leads have an overdue follow-up.`],
    ['Show upcoming visits', data.upcoming.length ? data.upcoming.map(visit => `${visit.lead.name} · ${dateTime.format(new Date(visit.startsAt))}`).join('\n') : 'No visits are scheduled.'],
  ];
  return <section className="assistant card">
    <div className="assistant-hero"><div className="assistant-icon"><Bot size={53} strokeWidth={1.45} /></div>
      <h2>AI Sales Assistant</h2><p>ShreeNova AI <span>·</span> Provider not connected</p>
    </div>
    <div className="assistant-actions">
      {options.map(([question, detail]) => <button type="button" key={question} onClick={() => setAnswer(detail)}><MessageSquare size={18} />{question}</button>)}
      {answer && <p className="assistant-answer" aria-live="polite">{answer}</p>}
    </div>
  </section>;
}

export default function Dashboard({ previewData }: { previewData?: DashboardData }) {
  const [liveData, setData] = useState<DashboardData>();
  const data = previewData ?? liveData;
  const [projects, setProjects] = useState<DashboardData['projects']>([]);
  const [project, setProject] = useState('');
  const [days, setDays] = useState(30);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    if (previewData) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ days: String(days) });
    if (project) params.set('project', project);
    async function refresh(initial: boolean) {
      try {
        const result = await api<DashboardData>('/dashboard?' + params, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setData(result);
        setProjects(result.projects);
        setError('');
      } catch (failure) {
        if (!controller.signal.aborted && initial) setError(errorText(failure));
      }
    }
    void refresh(true);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh(false);
    }, 30_000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [project, days, revision, previewData]);

  const reset = () => { setData(undefined); setError(''); };
  const dateLabel = (date: string) => chartDate.format(new Date(date + 'T00:00:00Z'));
  const conversion = data?.total ? (data.converted / data.total * 100).toFixed(1) : '0.0';
  return <>
    {!previewData && <div className="filters">
      <label><Building2 size={18} /><select aria-label="Project" value={project} onChange={event => { reset(); setProject(event.target.value); }}>
        <option value="">All Projects</option>{projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label><CalendarDays size={18} /><select aria-label="Date range" value={days} onChange={event => { reset(); setDays(Number(event.target.value)); }}>
        {[7, 30, 90].map(range => <option key={range} value={range}>Last {range} Days</option>)}
      </select></label>
    </div>}
    {error ? <section className="card empty" role="alert"><p>{error}</p><button onClick={() => { reset(); setRevision(value => value + 1); }}>Retry</button></section> :
      !data ? <section className="card empty" role="status">Loading dashboard…</section> : <>
        <div className="kpis">
          {([
            ['Total Leads', data.total, UsersRound, 'mint'], ['Qualified Leads', data.qualified, Target, 'gold'],
            ['Site Visits', data.visits, CalendarDays, 'lavender'], ['Bookings', data.bookings, KeyRound, 'aqua'],
          ] as const).map(([title, value, Icon, color]) =>
            <section key={title} className={'card kpi ' + color}><span className="kpi-icon"><Icon size={33} strokeWidth={1.8} /></span><div><h2>{title}</h2><strong>{number.format(value)}</strong></div></section>
          )}
        </div>
        <div className="dashboard-grid">
          <section className="card trend">
            <div className="card-header"><h2><BarChart3 />Lead Trend</h2><span className="subtle">Last {days} days</span></div>
            {!data.total ? <div className="chart-empty">No leads for this period.</div> : <div className="chart" aria-label="Daily lead volume">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.trend} margin={{ top: 12, left: -22, right: 10, bottom: 0 }}>
                  <defs><linearGradient id="trendFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#16a468" stopOpacity={0.4} /><stop offset="100%" stopColor="#16a468" stopOpacity={0.04} /></linearGradient></defs>
                  <CartesianGrid vertical={false} stroke="#e4ebe7" />
                  <XAxis dataKey="date" tickFormatter={dateLabel} minTickGap={22} tickLine={false} tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                  <Tooltip labelFormatter={value => dateLabel(String(value))} />
                  <Area type="monotone" dataKey="value" name="Leads" stroke="#07864e" strokeWidth={2.5} fill="url(#trendFill)" activeDot={{ r: 5 }} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>}
          </section>
          <section className="card funnel">
            <div className="card-header"><h2><Funnel />Lead Funnel</h2></div>
            <div className="funnel-content">
              <div aria-hidden="true" className="funnel-mark"><i /><i /><i /><i /></div>
              <dl>{[['Total Leads', data.total], ['Qualified', data.qualified], ['Leads with Visits', data.funnelVisits], ['Leads with Bookings', data.funnelBookings]].map(([title, value]) => <div key={title}><dt>{title}</dt><dd>{number.format(Number(value))}</dd></div>)}</dl>
            </div>
          </section>
          <SalesAssistant key={project + ':' + days} data={data} />
          <section className="card recent">
            <div className="card-header"><h2><UsersRound />Recent Leads</h2>{!previewData && <Link href="/leads">View All <ArrowRight size={16} /></Link>}</div>
            {data.recent.length ? <div className="table-scroll"><table><thead><tr><th>Lead Name</th><th>Source</th><th>Assigned To</th><th>Status</th><th>Last Activity</th></tr></thead><tbody>{data.recent.map(lead => <LeadRow key={lead.id} lead={lead} />)}</tbody></table></div> :
              <div className="empty">No leads for this period. <Link href="/leads">Open Leads & Enquiries</Link></div>}
          </section>
          <div className="stack">
            <section className="card overview">
              <div className="card-header"><h2><Handshake />Team &amp; CP Overview</h2>{!previewData && <Link href="/teams">View <ArrowRight size={15} /></Link>}</div>
              <dl>{[['Channel Partners', data.units.partners], ['Sales Teams', data.units.teams], ['Sales Executives', data.units.employees]].map(([title, value]) => <div key={title}><dt>{title}</dt><dd>{number.format(Number(value))}</dd></div>)}</dl>
            </section>
            <section className="card progress-card">
              <div className="card-header"><h2><Building2 />Project Progress</h2>{!previewData && <Link href="/projects">Projects <Plus size={15} /></Link>}</div>
              {data.projects.filter(item => !project || item.id === project).slice(0, 3).map(item => <div className="project-preview" key={item.id}>
                <div className="project-icon"><Building2 size={25} /></div><div><strong>{item.name}</strong><span>{item.location}</span><progress aria-label={item.name + ' progress'} value={item.progress} max={100} /></div><strong>{item.progress}%</strong>
              </div>)}
              {!data.projects.length && <div className="empty">Add a project to track progress.</div>}
            </section>
          </div>
        </div>
        <div className="secondary-grid">
          <section className="card overview"><div className="card-header"><h2><CalendarDays />Upcoming Site Visits</h2>{!previewData && <Link href="/visits">View <ArrowRight size={15} /></Link>}</div>
            {data.upcoming.length ? <dl>{data.upcoming.map(visit => <div key={visit.id}><dt>{visit.lead.name} · {visit.lead.project.name}</dt><dd>{dateTime.format(new Date(visit.startsAt))}</dd></div>)}</dl> : <div className="empty">No upcoming site visits.</div>}
          </section>
          <section className="card overview"><div className="card-header"><h2><BarChart3 />Additional Metrics</h2></div>
            <dl>{[['New Leads', data.newLeads], ['Assigned Stage', data.assigned], ['Pending Follow-ups', data.pending], ['Conversion Rate', conversion + '%'], ['Recorded Booking Amount', '₹' + data.revenue]].map(([title, value]) => <div key={title}><dt>{title}</dt><dd>{typeof value === 'number' ? number.format(value) : value}</dd></div>)}</dl>
          </section>
        </div>
      </>}
  </>;
}
