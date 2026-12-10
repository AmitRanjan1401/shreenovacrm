import assert from 'node:assert/strict';
import { randomUUID, scryptSync } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';

const base = process.env.TEST_API_URL;
const enabled = !!base && process.env.TEST_DISTRIBUTION === 'true';
const headers = { origin: 'http://localhost:3000', 'x-nova-request': 'workspace', 'content-type': 'application/json' };

async function login(email, password) {
  const response = await fetch(base + '/api/auth/login', {
    method: 'POST', headers,
    body: JSON.stringify({ workspace: 'shreenovatech', email, password }),
  });
  assert.equal(response.status, 201, await response.clone().text());
  return response.headers.get('set-cookie').split(';')[0];
}

test('1,000 concurrent lead submissions distribute across 10 partners, 200 teams and 2,000 employees', { skip: !enabled, timeout: 180_000 }, async () => {
  const client = new pg.Client(process.env.MIGRATION_DATABASE_URL);
  await client.connect();
  const projectId = randomUUID();
  try {
    const { rows: [{ id: tenantId }] } = await client.query('SELECT id FROM "Tenant" WHERE slug = $1', ['shreenovatech']);
    await client.query('BEGIN');
    await client.query('INSERT INTO "Project" (id, "tenantId", name, location) VALUES ($1, $2, $3, $4)', [projectId, tenantId, 'Distribution test', 'Test']);
    const password = 'disposable-assignment-fixture';
    const hash = 'test-salt:' + scryptSync(password, 'test-salt', 64).toString('hex');
    const employees = await client.query(`
      WITH partners AS (
        INSERT INTO "OrganizationUnit" (id, "tenantId", name, kind)
        SELECT gen_random_uuid(), $1, 'Test Partner ' || partner, 'CHANNEL_PARTNER' FROM generate_series(1,10) partner
        RETURNING id, name
      ), teams AS (
        INSERT INTO "OrganizationUnit" (id, "tenantId", name, kind, "parentId")
        SELECT gen_random_uuid(), $1, partner.name || ' Team ' || team, 'TEAM', partner.id
        FROM partners partner CROSS JOIN generate_series(1,20) team
        RETURNING id, name, "parentId"
      ), identities AS MATERIALIZED (
        SELECT gen_random_uuid() AS id, team.id AS team, team."parentId" AS partner
        FROM teams team CROSS JOIN generate_series(1,10)
      ), users AS (
        INSERT INTO "User" (id, "tenantId", email, name, "passwordHash", role)
        SELECT id, $1, id::text || '@example.invalid', 'Test Executive', $3, 'SALES_EXECUTIVE' FROM identities
        RETURNING id, email
      ), targets AS (
        INSERT INTO "AssignmentTarget" ("tenantId", "projectId", "partnerId", "teamId", "userId")
        SELECT $1, $2, partner, team, identities.id FROM identities JOIN users USING (id)
      )
      SELECT id, email FROM users
    `, [tenantId, projectId, hash]);
    assert.equal(employees.rowCount, 2000);
    await client.query('COMMIT');
    const cookie = await login(process.env.NOVA_ADMIN_EMAIL, process.env.NOVA_ADMIN_PASSWORD);
    const leadRequest = index => fetch(base + '/api/leads', { method: 'POST', headers: { ...headers, cookie }, body: JSON.stringify({
      projectId, name: 'Test lead ' + index, source: 'Test', phone: '+91000' + String(index).padStart(7, '0'),
    }) });
    for (let batch = 0; batch < 1000; batch += 10) {
      const responses = await Promise.all(Array.from({ length: 10 }, (_, offset) => leadRequest(batch + offset)));
      for (const response of responses) assert.equal(response.status, 201, await response.text());
    }
    const duplicates = await Promise.all([leadRequest(1001), leadRequest(1001)]);
    for (const response of duplicates) await response.text();
    assert.deepEqual(duplicates.map(response => response.status).sort(), [201, 409]);
    const counts = await client.query(`
      SELECT count(*)::int AS total, count(DISTINCT l."ownerId")::int AS owners,
             count(DISTINCT t."partnerId")::int AS partners, count(DISTINCT t."teamId")::int AS teams
      FROM "Lead" l JOIN "AssignmentTarget" t ON t."tenantId" = l."tenantId" AND t."projectId" = l."projectId" AND t."userId" = l."ownerId"
      WHERE l."projectId" = $1
    `, [projectId]);
    assert.deepEqual(counts.rows[0], { total: 1001, owners: 1001, partners: 10, teams: 200 });
    const fairness = await client.query(`
      SELECT count(*)::int AS total FROM "Lead" l JOIN "AssignmentTarget" t
      ON t."tenantId" = l."tenantId" AND t."projectId" = l."projectId" AND t."userId" = l."ownerId"
      WHERE l."projectId" = $1 GROUP BY GROUPING SETS (("partnerId"), ("teamId")) ORDER BY total
    `, [projectId]);
    assert.deepEqual(fairness.rows.map(row => row.total), [...Array(199).fill(5), 6, ...Array(9).fill(100), 101]);
    const audit = await client.query(`
      SELECT count(*)::int AS total FROM "AuditLog" a JOIN "Lead" l
      ON a."tenantId" = l."tenantId" AND a."entityId" = l.id::text
      WHERE l."projectId" = $1 AND a.action = 'lead.assigned'
    `, [projectId]);
    assert.equal(audit.rows[0].total, 1001);
    const { rows: [owner] } = await client.query('SELECT email FROM "User" WHERE id = (SELECT "ownerId" FROM "Lead" WHERE "projectId" = $1 LIMIT 1)', [projectId]);
    const employeeCookie = await login(owner.email, password);
    const response = await fetch(base + '/api/leads', { headers: { cookie: employeeCookie } });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).total, 1);
    assert.equal((await fetch(base + '/api/dashboard', { headers: { cookie: employeeCookie } })).status, 403);
  } finally {
    await client.end();
  }
});
