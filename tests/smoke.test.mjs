import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

const origin = process.env.TEST_WEB_ORIGIN ?? 'http://localhost:3000';
const base = process.env.TEST_API_URL;

async function request(path, { method = 'GET', body, cookie, key, requestOrigin = origin } = {}) {
  const response = await fetch(base + '/api' + path, {
    method, headers: {
      origin: requestOrigin, 'x-nova-request': 'workspace', 'content-type': 'application/json',
      ...(cookie ? { cookie } : {}), ...(key ? { 'Idempotency-Key': key } : {}),
    }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
}

test('CRM API authorization, lead idempotency, hierarchy, visits, booking contention and session revocation', { skip: !base }, async () => {
  assert.equal((await request('/dashboard')).status, 401);
  const email = process.env.NOVA_ADMIN_EMAIL;
  const password = process.env.NOVA_ADMIN_PASSWORD;
  const auth = workspace => request('/auth/login', { method: 'POST', body: { workspace, email, password } });
  assert.equal((await request('/auth/login', {
    method: 'POST', body: { workspace: 'demo', email, password }, requestOrigin: 'https://untrusted.example',
  })).status, 403);
  const owner = await auth(process.env.TEST_OWNER_SLUG ?? 'shreenovatech');
  const other = await auth(process.env.TEST_OTHER_SLUG ?? 'demo');
  assert.equal(owner.status, 201);
  assert.equal(other.status, 201);
  assert.ok(owner.cookie);
  const partner = await request('/organization', { method: 'POST', cookie: owner.cookie, body: { name: 'Test Partner', kind: 'CHANNEL_PARTNER' } });
  assert.equal(partner.status, 201, JSON.stringify(partner.data));
  const team = await request('/organization', { method: 'POST', cookie: owner.cookie, body: { name: 'Test Team', kind: 'TEAM', parentId: partner.data.id } });
  assert.equal(team.status, 201, JSON.stringify(team.data));
  const move = { name: 'Test Partner', kind: 'CHANNEL_PARTNER', parentId: team.data.id };
  assert.equal((await request('/organization/' + partner.data.id, { method: 'PATCH', cookie: owner.cookie, body: move })).status, 409);
  assert.equal((await request('/organization/' + partner.data.id, { method: 'PATCH', cookie: other.cookie, body: move })).status, 404);
  const project = await request('/projects', { method: 'POST', cookie: owner.cookie, body: { name: randomUUID(), location: 'Test' } });
  assert.equal(project.status, 201, JSON.stringify(project.data));
  assert.equal((await request('/dashboard?project=' + project.data.id, { cookie: other.cookie })).status, 404);
  const body = { name: 'Test Customer', phone: '+910000000001', source: 'Test', projectId: project.data.id };
  assert.equal((await request('/leads', { method: 'POST', cookie: other.cookie, body })).status, 404);
  const key = randomUUID();
  const [lead, replay] = await Promise.all(Array.from({ length: 2 }, () =>
    request('/leads', { method: 'POST', cookie: owner.cookie, body, key })));
  assert.equal(lead.status, 201, JSON.stringify(lead.data));
  assert.equal(replay.status, 201, JSON.stringify(replay.data));
  assert.equal(replay.data.id, lead.data.id);
  assert.equal((await request('/leads', { method: 'POST', cookie: owner.cookie, body: { ...body, name: 'Changed' }, key })).status, 409);
  assert.equal((await request('/leads', { method: 'POST', cookie: owner.cookie, body })).status, 409);
  assert.equal((await request('/leads/' + lead.data.id, { method: 'PATCH', cookie: other.cookie, body })).status, 404);
  assert.equal((await request('/dashboard?project=' + project.data.id, { cookie: owner.cookie })).data.total, 1);
  const startsAt = new Date(Date.now() + 3_600_000).toISOString();
  const visitData = { leadId: lead.data.id, startsAt };
  const visit = await request('/visits', { method: 'POST', cookie: owner.cookie, body: visitData });
  assert.equal(visit.status, 201, JSON.stringify(visit.data));
  assert.equal((await request('/visits', { method: 'POST', cookie: owner.cookie, body: visitData })).status, 409);
  assert.equal((await request('/visits', { method: 'POST', cookie: other.cookie, body: visitData })).status, 404);
  const visitRange = new URLSearchParams({ from: new Date(Date.now()).toISOString(), to: new Date(Date.now() + 86_400_000).toISOString() });
  assert.ok((await request('/visits?' + visitRange, { cookie: owner.cookie })).data.some(item => item.id === visit.data.id));
  assert.ok((await request('/visits?' + visitRange, { cookie: other.cookie })).data.every(item => item.id !== visit.data.id));
  assert.equal((await request('/visits/' + visit.data.id, { method: 'PATCH', cookie: owner.cookie, body: { startsAt: new Date(Date.now() + 7_200_000).toISOString() } })).status, 200);
  assert.equal((await request('/visits/' + visit.data.id, { method: 'PATCH', cookie: other.cookie, body: { status: 'Cancelled' } })).status, 404);
  assert.equal((await request('/visits/' + visit.data.id, { method: 'PATCH', cookie: owner.cookie, body: { status: 'Cancelled' } })).status, 200);
  const unit = await request('/inventory', {
    method: 'POST', cookie: owner.cookie, body: { projectId: project.data.id, code: '101', unitType: '3 BHK' },
  });
  assert.equal(unit.status, 201, JSON.stringify(unit.data));
  const another = await request('/leads', { method: 'POST', cookie: owner.cookie, body: { ...body, phone: '+910000000002' } });
  assert.equal(another.status, 201, JSON.stringify(another.data));
  const book = (leadId, cookie) => request('/bookings', { method: 'POST', cookie, body: { leadId, unitId: unit.data.id, amount: '12345.67' } });
  assert.equal((await book(lead.data.id, other.cookie)).status, 404);
  const bookingResults = await Promise.all([book(lead.data.id, owner.cookie), book(another.data.id, owner.cookie)]);
  assert.deepEqual(bookingResults.map(result => result.status).sort(), [201, 409], JSON.stringify(bookingResults));
  const booking = bookingResults.find(result => result.status === 201);
  assert.equal(booking.data.amount, '12345.67');
  assert.equal((await request('/leads/' + booking.data.leadId, { method: 'DELETE', cookie: owner.cookie })).status, 409);
  assert.equal((await request('/dashboard?project=' + project.data.id, { cookie: owner.cookie })).data.revenue, '12345.67');
  assert.equal((await request('/bookings/' + booking.data.id + '/cancel', { method: 'POST', cookie: other.cookie })).status, 404);
  assert.equal((await request('/bookings/' + booking.data.id + '/cancel', { method: 'POST', cookie: owner.cookie })).status, 201);
  assert.equal((await request('/inventory?project=' + project.data.id, { cookie: owner.cookie })).data[0].status, 'Available');
  assert.equal((await request('/leads/' + another.data.id, { method: 'DELETE', cookie: owner.cookie })).status, 200);
  const patch = await request('/leads/' + lead.data.id, { method: 'PATCH', cookie: owner.cookie, body: { ...body, stage: 'QUALIFIED' } });
  assert.equal(patch.status, 200);
  assert.equal((await request('/dashboard?project=' + project.data.id, { cookie: owner.cookie })).data.qualified, 1);
  assert.equal((await request('/leads/' + lead.data.id, { method: 'DELETE', cookie: other.cookie })).status, 404);
  assert.equal((await request('/leads/' + lead.data.id, { method: 'DELETE', cookie: owner.cookie })).status, 200);
  assert.equal((await request('/dashboard?project=' + project.data.id, { cookie: owner.cookie })).data.total, 0);
  assert.equal((await request('/leads/' + lead.data.id + '/restore', { method: 'POST', cookie: other.cookie })).status, 404);
  assert.equal((await request('/leads/' + lead.data.id + '/restore', { method: 'POST', cookie: owner.cookie })).status, 201);
  assert.equal((await request('/dashboard?project=' + project.data.id, { cookie: owner.cookie })).data.total, 1);
  assert.equal((await request('/auth/logout', { method: 'POST', cookie: owner.cookie })).status, 201);
  assert.equal((await request('/auth/me', { cookie: owner.cookie })).status, 401);
});
