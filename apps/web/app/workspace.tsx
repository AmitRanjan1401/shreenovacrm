'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Building2, CalendarDays, KeyRound, LayoutDashboard, LogOut, Menu, Network, PanelLeftClose, UsersRound, X } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { ApiError, api, errorText, label, type Identity } from './client';
import Dashboard from './dashboard';
import Records from './records';
import Hierarchy from './hierarchy';
import Visits from './visits';
import Inventory from './inventory';

type Section = 'dashboard' | 'leads' | 'projects' | 'teams' | 'visits' | 'inventory';
const navigation = [
  { id: 'dashboard', href: '/', text: 'Dashboard', icon: LayoutDashboard },
  { id: 'leads', href: '/leads', text: 'Leads & Enquiries', icon: UsersRound },
  { id: 'teams', href: '/teams', text: 'Teams & Hierarchy', icon: Network },
  { id: 'projects', href: '/projects', text: 'Projects', icon: Building2 },
  { id: 'visits', href: '/visits', text: 'Site Visits', icon: CalendarDays },
  { id: 'inventory', href: '/inventory', text: 'Inventory & Bookings', icon: KeyRound },
] as const;

function Brand() {
  return <div className="brand"><Building2 size={44} strokeWidth={1.35} /><div><strong>ShreeNovaTech</strong><span>Real Estate CRM</span></div></div>;
}

function Login({ onLogin }: { onLogin: () => void }) {
  const { register, handleSubmit, formState } = useForm<{ workspace: string; email: string; password: string }>();
  const [error, setError] = useState('');
  return <main className="login"><form className="card login-card" onSubmit={handleSubmit(async input => {
    setError('');
    try {
      await api('/auth/login', { method: 'POST', body: JSON.stringify(input) });
      onLogin();
    } catch (failure) { setError(errorText(failure)); }
  })}>
    <Brand />
    <h1>Sign in to your workspace</h1>
    <p>Manage Smarter. Sell Faster. Grow Together.</p>
    {error && <p className="error" role="alert">{error}</p>}
    <label>Workspace<input {...register('workspace', { required: true })} required autoComplete="organization" /></label>
    <label>Email<input {...register('email', { required: true })} type="email" required autoComplete="username" /></label>
    <label>Password<input {...register('password', { required: true })} type="password" required autoComplete="current-password" /></label>
    <button className="primary" disabled={formState.isSubmitting}>{formState.isSubmitting ? 'Signing in…' : 'Sign in'}</button>
  </form></main>;
}

export default function Workspace({ section }: { section: Section }) {
  const [identity, setIdentity] = useState<Identity | null>();
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<Identity>('/auth/me', { signal: controller.signal }).then(setIdentity).catch(failure => {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) setIdentity(null);
      else setError(errorText(failure));
    });
    return () => controller.abort();
  }, [revision]);
  if (identity === undefined) {
    return <main className="center" aria-live="polite">{error ? <><p className="error">{error}</p><button onClick={() => { setError(''); setRevision(value => value + 1); }}>Retry</button></> : 'Loading your workspace…'}</main>;
  }
  if (!identity) return <Login onLogin={() => { setIdentity(undefined); setRevision(value => value + 1); }} />;
  async function logout() {
    try { await api('/auth/logout', { method: 'POST' }); setIdentity(null); }
    catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) setIdentity(null);
      else setError(errorText(failure));
    }
  }
  return <div className={collapsed ? 'shell collapsed' : 'shell'}>
    <aside id="workspace-navigation" className={drawer ? 'sidebar drawer-open' : 'sidebar'}>
      <div className="sidebar-top"><Brand /><button className="icon-button close-drawer" aria-label="Close navigation" onClick={() => setDrawer(false)}><X size={20} /></button></div>
      <nav aria-label="Workspace">
        {navigation.map(({ id, href, text, icon: Icon }) => <Link key={id} href={href} aria-current={section === id ? 'page' : undefined} title={text}><Icon size={21} /><span>{text}</span></Link>)}
      </nav>
      <div className="sidebar-bottom">
        <button type="button" className="nav-action collapse-toggle" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setCollapsed(value => !value)}><PanelLeftClose size={20} /><span>Collapse sidebar</span></button>
        <button type="button" className="nav-action" aria-label="Sign out" onClick={() => void logout()}><LogOut size={20} /><span>Sign out</span></button>
      </div>
      <div className="sidebar-detail" aria-hidden="true" />
    </aside>
    {drawer && <button className="backdrop" aria-label="Close navigation" onClick={() => setDrawer(false)} />}
    <main className={section === 'dashboard' ? 'main main-dashboard' : 'main'}>
      <header className="header">
        <button className="icon-button menu-toggle" aria-label="Open navigation" aria-expanded={drawer} aria-controls="workspace-navigation" onClick={() => setDrawer(true)}><Menu size={22} /></button>
        <div className="heading">
          <h1>{section === 'dashboard' ? 'Welcome, ' + identity.user.name.split(' ')[0] : section === 'leads' ? 'Leads & Enquiries' : section === 'teams' ? 'Teams & Hierarchy' : section === 'visits' ? 'Site Visits' : section === 'inventory' ? 'Inventory & Bookings' : 'Projects'}</h1>
          <p>{identity.tenant} | Real Estate CRM</p>
        </div>
        <div className="profile"><div className="avatar">{identity.user.name.split(' ').slice(0, 2).map(part => part[0]).join('').toUpperCase()}</div><div><strong>{identity.user.name}</strong><span>{label(identity.user.role)}</span></div></div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {section === 'dashboard' ? <Dashboard /> : section === 'teams' ? <Hierarchy /> : section === 'visits' ? <Visits /> : section === 'inventory' ? <Inventory /> : <Records section={section} canWrite={identity.user.role !== 'SALES_EXECUTIVE'} />}
    </main>
  </div>;
}
