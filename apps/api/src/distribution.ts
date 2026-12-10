import type { Prisma } from '../../../packages/database/generated/index.js';

type Target = { partnerId: string; teamId: string; userId: string };

export function lockProject(tx: Prisma.TransactionClient, tenantId: string, projectId: string) {
  return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'assignment:' + tenantId + ':' + projectId}, 0))`;
}

async function choose(tx: Prisma.TransactionClient, tenantId: string, projectId: string, scope: string, ids: string[]) {
  const distinct = [...new Set(ids)];
  const [{ position }] = await tx.$queryRaw<{ position: bigint }[]>`
    INSERT INTO "DistributionCursor" ("tenantId", "projectId", scope, position)
    VALUES (${tenantId}::uuid, ${projectId}::uuid, ${scope}, 0)
    ON CONFLICT ("tenantId", "projectId", scope)
    DO UPDATE SET position = "DistributionCursor".position + 1
    RETURNING position
  `;
  return distinct[Number(position % BigInt(distinct.length))];
}

export async function distribute(tx: Prisma.TransactionClient, tenantId: string, projectId: string) {
  await lockProject(tx, tenantId, projectId);
  const targets = await tx.$queryRaw<Target[]>`
    SELECT target."partnerId", target."teamId", target."userId"
    FROM "AssignmentTarget" target
    JOIN "User" employee ON employee."tenantId" = target."tenantId" AND employee.id = target."userId"
    JOIN "OrganizationUnit" partner ON partner."tenantId" = target."tenantId" AND partner.id = target."partnerId"
    JOIN "OrganizationUnit" team ON team."tenantId" = target."tenantId" AND team.id = target."teamId"
    WHERE target."tenantId" = ${tenantId}::uuid AND target."projectId" = ${projectId}::uuid
      AND employee.active AND employee.role = 'SALES_EXECUTIVE'
      AND partner.active AND partner.kind = 'CHANNEL_PARTNER'
      AND team.active AND team.kind = 'TEAM' AND team."parentId" = partner.id
    ORDER BY target."partnerId", target."teamId", target."userId"
  `;
  if (!targets.length) return null;

  const partner = await choose(tx, tenantId, projectId, 'root', targets.map(target => target.partnerId));
  const teams = targets.filter(target => target.partnerId === partner);
  const team = await choose(tx, tenantId, projectId, 'partner:' + partner, teams.map(target => target.teamId));
  return choose(tx, tenantId, projectId, 'team:' + team, teams.filter(target => target.teamId === team).map(target => target.userId));
}
