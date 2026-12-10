import assert from 'node:assert/strict';
import test from 'node:test';
import pg from 'pg';

test('runtime role cannot read records outside its PostgreSQL tenant context', { skip: !process.env.TEST_API_URL }, async () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const roles = await client.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user');
    assert.deepEqual(roles.rows[0], { rolsuper: false, rolbypassrls: false });
    const tenants = await client.query('SELECT id, slug FROM "Tenant"');
    const first = tenants.rows.find(tenant => tenant.slug === (process.env.TEST_OWNER_SLUG ?? 'shreenovatech'));
    const second = tenants.rows.find(tenant => tenant.slug === (process.env.TEST_OTHER_SLUG ?? 'demo'));
    assert.ok(first && second);
    assert.equal((await client.query('SELECT id FROM "User"')).rowCount, 0);
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [first.id]);
    const users = await client.query('SELECT "tenantId" FROM "User"');
    assert.ok(users.rowCount > 0);
    assert.ok(users.rows.every(user => user.tenantId === first.id));
    await assert.rejects(client.query('INSERT INTO "Project" (id, "tenantId", name, location) VALUES (gen_random_uuid(), $1, $2, $3)', [second.id, 'Invalid project', 'Test']), { code: '42501' });
    await client.query('ROLLBACK');
    assert.equal((await client.query('SELECT id FROM "User"')).rowCount, 0);
  } finally {
    await client.end();
  }
});
