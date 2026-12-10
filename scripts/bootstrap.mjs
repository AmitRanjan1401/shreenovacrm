import { randomBytes, scryptSync } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../packages/database/generated/index.js';

const demo = process.argv.includes('--demo');
const { MIGRATION_DATABASE_URL: connectionString, NOVA_ADMIN_EMAIL, NOVA_ADMIN_PASSWORD, NOVA_WORKSPACE_SLUG, NOVA_WORKSPACE_NAME } = process.env;
const slug = NOVA_WORKSPACE_SLUG ?? (demo ? 'demo' : 'shreenovatech');
const name = NOVA_WORKSPACE_NAME ?? (demo ? 'ShreeNovaTech Demo' : 'ShreeNovaTech');
const email = NOVA_ADMIN_EMAIL?.trim().toLowerCase();
if (!connectionString || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !NOVA_ADMIN_PASSWORD || NOVA_ADMIN_PASSWORD.length < 16 || NOVA_ADMIN_PASSWORD.length > 256 ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 63 || !name.trim()) {
  throw new Error('Set MIGRATION_DATABASE_URL, NOVA_ADMIN_EMAIL and a 16–256 character NOVA_ADMIN_PASSWORD. Use a valid workspace slug.');
}

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
try {
  await db.$transaction(async tx => {
    const tenant = await tx.tenant.create({ data: { slug, name } });
    const salt = randomBytes(16).toString('hex');
    const passwordHash = salt + ':' + scryptSync(NOVA_ADMIN_PASSWORD, salt, 64).toString('hex');
    const owner = await tx.user.create({
      data: { tenantId: tenant.id, email, name: demo ? 'Demo Admin' : 'Super Admin', passwordHash, role: demo ? 'COMPANY_ADMIN' : 'PLATFORM_ADMIN' },
    });
    await tx.auditLog.create({ data: { tenantId: tenant.id, actorId: owner.id, action: 'workspace.bootstrapped', entityId: tenant.id } });
    if (demo) {
      const project = await tx.project.create({ data: { tenantId: tenant.id, name: 'Demo · Palm Residences', location: 'Noida Extension', progress: 76 } });
      await tx.organizationUnit.createMany({ data: [
        { tenantId: tenant.id, name: 'Demo Channel Partners', kind: 'CHANNEL_PARTNER' },
        { tenantId: tenant.id, name: 'Demo Sales Team', kind: 'TEAM' },
      ] });
      const samples = [
        ['Rahul Sharma', 'Website', 'SITE_VISIT_SCHEDULED'],
        ['Priya Gupta', 'Referral', 'INTERESTED'],
        ['Amit Kumar', 'Direct', 'FOLLOW_UP'],
        ['Neha Singh', 'Website', 'QUALIFIED'],
        ['Vikas Verma', 'Referral', 'NEW'],
      ];
      for (const [index, [customer, source, stage]] of samples.entries()) {
        const lead = await tx.lead.create({ data: {
          tenantId: tenant.id, projectId: project.id, name: customer, source, stage, phone: '00000000' + index,
          createdAt: new Date(Date.now() - index * 86_400_000), followUpAt: stage === 'FOLLOW_UP' ? new Date() : null,
        } });
        if (stage === 'SITE_VISIT_SCHEDULED') await tx.siteVisit.create({ data: { tenantId: tenant.id, leadId: lead.id, startsAt: new Date(Date.now() + 3_600_000) } });
      }
    }
  });
  console.log('Created workspace ' + slug + ' with administrator ' + email);
} finally {
  await db.$disconnect();
}
