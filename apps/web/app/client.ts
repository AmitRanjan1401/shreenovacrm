export type Identity = { tenant: string; user: { name: string; role: string } };
export type Project = { id: string; name: string; location: string; progress: number };
export const stages = ['NEW', 'ASSIGNED', 'CONTACTED', 'INTERESTED', 'QUALIFIED', 'FOLLOW_UP', 'SITE_VISIT_SCHEDULED', 'SITE_VISIT_COMPLETED', 'NEGOTIATION', 'BOOKING', 'CONVERTED', 'NOT_INTERESTED', 'LOST', 'DUPLICATE'] as const;
export type Stage = typeof stages[number];
export type LeadSummary = { id: string; name: string; source: string; stage: Stage; updatedAt: string; owner: { name: string } | null; project: { id: string; name: string } };
export type Lead = LeadSummary & { phone: string; email: string | null; consent: boolean };
export type DashboardData = {
  total: number; qualified: number; visits: number; bookings: number; funnelVisits: number; funnelBookings: number; newLeads: number; assigned: number; pending: number; converted: number; revenue: string;
  recent: LeadSummary[]; projects: Project[]; trend: { date: string; value: number }[];
  units: { partners: number; teams: number; employees: number };
  upcoming: { id: string; startsAt: string; lead: { name: string; project: { name: string } } }[];
};

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api' + path, {
    ...init, cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'x-nova-request': 'workspace', ...init?.headers },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const message = response.status === 503 && payload?.code === 'CRM_API_UNAVAILABLE'
      ? 'The CRM API is not connected. Contact your workspace administrator.'
      : response.status >= 500 ? 'The CRM service is unavailable. Please try again.' : payload?.message;
    throw new ApiError(typeof message === 'string' ? message : 'The request could not be completed.', response.status);
  }
  return response.json();
}

export const number = new Intl.NumberFormat('en-IN');
export const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
export const chartDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export function label(stage: string) {
  return stage.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, character => character.toUpperCase());
}
export function errorText(error: unknown) {
  return error instanceof ApiError && error.status === 403 ? 'Your account does not have permission to open this workspace view.' :
    error instanceof Error ? error.message : 'Something went wrong.';
}
