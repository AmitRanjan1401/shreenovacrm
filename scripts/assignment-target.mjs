import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import pg from 'pg';

const [workspace, projectId, partnerId, teamId, rawEmail, name] = process.argv.slice(2);
const { MIGRATION_DATABASE_URL, NOVA_EMPLOYEE_PASSWORD: password } = process.env;
const email = rawEmail?.trim().toLowerCase();
if (!MIGRATION_DATABASE_URL || !workspace || !projectId || !partnerId || !teamId ||
    !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name?.trim()) {
  throw new Error('Usage: npm run setup:assignee -- <workspace> <project-id> <partner-id> <team-id> <email> "<name>"');
}

const client = new pg.Client(MIGRATION_DATABASE_URL);
await client.connect();
try {
  await client.query('BEGIN');
  const { rows: [tenant] } = await client.query('SELECT id FROM "Tenant" WHERE slug = $1 AND active', [workspace]);
  if (!tenant) throw new Error('Workspace does not exist or is suspended');
  const tenantId = tenant.id;
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ['assignment:' + tenantId + ':' + projectId]);
  const { rowCount } = await client.query(`
    SELECT project.id FROM "Project" project
    JOIN "OrganizationUnit" partner ON partner."tenantId" = project."tenantId"
    JOIN "OrganizationUnit" team ON team."tenantId" = project."tenantId" AND team."parentId" = partner.id
    WHERE project."tenantId" = $1 AND project.id = $2 AND partner.id = $3 AND team.id = $4
      AND partner.kind = 'CHANNEL_PARTNER' AND team.kind = 'TEAM'
  `, [tenantId, projectId, partnerId, teamId]);
  if (!rowCount) throw new Error('Project, channel partner or sales team is invalid for this workspace');
  let { rows: [user] } = await client.query('SELECT id, role FROM "User" WHERE "tenantId" = $1 AND email = $2', [tenantId, email]);
  if (user && user.role !== 'SALES_EXECUTIVE') throw new Error('Account must be a sales executive');
  if (!user) {
    if (!password || password.length < 16 || password.length > 256) {
      throw new Error('Set NOVA_EMPLOYEE_PASSWORD to a 16–256 character password for the new account.');
    }
    const salt = randomBytes(16).toString('hex');
    const hash = salt + ':' + scryptSync(password, salt, 64).toString('hex');
    user = { id: randomUUID() };
    await client.query('INSERT INTO "User" (id, "tenantId", email, name, "passwordHash", role) VALUES ($1, $2, $3, $4, $5, $6)',
      [user.id, tenantId, email, name, hash, 'SALES_EXECUTIVE']);
  }
  await client.query(`
    INSERT INTO "AssignmentTarget" ("tenantId", "projectId", "partnerId", "teamId", "userId")
    VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT ("tenantId", "projectId", "userId")
    DO UPDATE SET "partnerId" = EXCLUDED."partnerId", "teamId" = EXCLUDED."teamId"
  `, [tenantId, projectId, partnerId, teamId, user.id]);
  await client.query('INSERT INTO "AuditLog" (id, "tenantId", action, "entityId") VALUES ($1, $2, $3, $4)',
    [randomUUID(), tenantId, 'assignment.target_configured', user.id]);
  await client.query('COMMIT');
  console.log('Configured assignment target for ' + email + ' in ' + workspace);
} finally {
  await client.end();
}
