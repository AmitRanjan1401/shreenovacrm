import Link from 'next/link';
import { Building2, LayoutDashboard } from 'lucide-react';
import Dashboard from '../dashboard';
import type { DashboardData, LeadSummary, Project, Stage } from '../client';

const project: Project = { id: 'sample-project', name: 'Palm Residences', location: 'Noida Extension', progress: 76 };
const stages: Stage[] = ['SITE_VISIT_SCHEDULED', 'INTERESTED', 'FOLLOW_UP', 'QUALIFIED', 'NEW'];
const sources = ['Website', 'Referral', 'Direct'];
const anchor = Date.UTC(2026, 11, 10);
const day = 86_400_000;
const recent: LeadSummary[] = stages.map((stage, index) => ({
  id: 'sample-' + index, name: 'Sample Lead ' + (index + 1), stage,
  source: sources[index % sources.length], updatedAt: new Date(anchor - index * day).toISOString(),
  owner: null, project,
}));
const trend = Array.from({ length: 30 }, (_, index) => {
  const date = new Date(anchor - (29 - index) * day).toISOString().slice(0, 10);
  return { date, value: recent.filter(lead => lead.updatedAt.startsWith(date)).length };
});
const visits = recent.filter(lead => lead.stage === 'SITE_VISIT_SCHEDULED').map(lead => ({
  id: 'visit-' + lead.id, startsAt: new Date(anchor + day).toISOString(),
  lead: { name: lead.name, project: { name: project.name } },
}));
const preview: DashboardData = {
  total: recent.length, qualified: recent.filter(lead => ['QUALIFIED', 'SITE_VISIT_SCHEDULED'].includes(lead.stage)).length,
  visits: visits.length, bookings: 0, funnelVisits: visits.length, funnelBookings: 0,
  newLeads: recent.filter(lead => lead.stage === 'NEW').length, assigned: 0,
  pending: recent.filter(lead => lead.stage === 'FOLLOW_UP').length, converted: 0,
  revenue: '0.00', recent, projects: [project], trend, units: { partners: 0, teams: 0, employees: 0 }, upcoming: visits,
};

export default function PreviewPage() {
  return <div className="shell preview-shell">
    <aside className="sidebar">
      <div className="brand"><Building2 size={44} /><div><strong>ShreeNovaTech</strong><span>Real Estate CRM</span></div></div>
      <nav aria-label="Preview"><Link href="/preview" aria-current="page"><LayoutDashboard size={21} /><span>Dashboard Preview</span></Link></nav>
      <div className="sidebar-detail" aria-hidden="true" />
    </aside>
    <main className="main">
      <header className="header">
        <div className="heading"><h1>Dashboard Preview</h1><p>Read-only preview with sample records.</p></div>
        <Link href="/">Live workspace</Link>
      </header>
      <Dashboard previewData={preview} />
    </main>
  </div>;
}
