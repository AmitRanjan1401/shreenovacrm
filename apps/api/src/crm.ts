import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { LeadStage, Prisma } from '../../../packages/database/generated/index.js';
import { actor, admin, loginSchema, signIn, signOut } from './auth.js';
import { distribute } from './distribution.js';
import { db, scoped } from './database.js';

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new BadRequestException(result.error.issues.map(issue => issue.path.join('.') + ' ' + issue.message).join('; '));
  return result.data;
}

const uuid = z.uuid();
const stage = z.enum(LeadStage);
const filters = z.object({ project: uuid.optional(), days: z.coerce.number().int().min(1).max(365).default(30) });
const leadInput = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(32).transform(value => value.replace(/[\s()-]/g, ''))
    .pipe(z.string().regex(/^\+?[0-9]{8,15}$/)),
  email: z.email().max(254).transform(value => value.toLowerCase()).nullable().optional(),
  source: z.string().trim().min(1).max(80),
  projectId: uuid,
  stage: stage.default('NEW'),
  consent: z.boolean().default(false),
});
const listInput = z.object({
  search: z.string().trim().max(100).optional(),
  project: uuid.optional(),
  stage: stage.optional(),
  archived: z.enum(['true', 'false']).default('false'),
  page: z.coerce.number().int().min(1).max(10000).default(1),
});
const orgInput = z.object({
  name: z.string().trim().min(2).max(120),
  parentId: uuid.nullable().default(null),
  kind: z.enum(['CHANNEL_PARTNER', 'TEAM', 'DEPARTMENT']),
  active: z.boolean().default(true),
});
const inventoryInput = z.object({
  projectId: uuid,
  code: z.string().trim().min(1).max(48),
  unitType: z.enum(['1 BHK', '2 BHK', '3 BHK', '4 BHK', 'Penthouse', 'Villa', 'Plot', 'Commercial']),
});
const bookingInput = z.object({
  leadId: uuid, unitId: uuid,
  amount: z.string().regex(/^(?:0|[1-9][0-9]{0,13})(?:\.[0-9]{1,2})?$/),
});
const visitInput = z.object({ leadId: uuid, startsAt: z.iso.datetime() });
const visitChange = z.union([
  z.object({ startsAt: z.iso.datetime() }).strict(),
  z.object({ status: z.enum(['Completed', 'Cancelled']) }).strict(),
]);
const visitSummary = {
  id: true, startsAt: true, status: true,
  lead: { select: { id: true, name: true, project: { select: { name: true } } } },
} satisfies Prisma.SiteVisitSelect;
const projectInput = z.object({
  name: z.string().trim().min(2).max(120),
  location: z.string().trim().min(2).max(120),
  progress: z.number().int().min(0).max(100).default(0),
});

const leadSummary = {
  id: true, name: true, source: true, stage: true, updatedAt: true,
  owner: { select: { name: true } },
  project: { select: { id: true, name: true } },
} satisfies Prisma.LeadSelect;

async function audit(tx: Prisma.TransactionClient, identity: Awaited<ReturnType<typeof admin>>, action: string, entityId: string) {
  await tx.auditLog.create({ data: { tenantId: identity.tenantId, actorId: identity.user.id, action, entityId }, select: { id: true } });
}

async function lockLead(tx: Prisma.TransactionClient, tenantId: string, leadId: string) {
  const [lead] = await tx.$queryRaw<{ projectId: string }[]>`
    SELECT "projectId" FROM "Lead"
    WHERE "tenantId" = ${tenantId}::uuid AND id = ${leadId}::uuid AND "deletedAt" IS NULL
    FOR UPDATE
  `;
  if (!lead) throw new NotFoundException('Lead not found');
  return lead;
}

async function projectExists(tx: Prisma.TransactionClient, tenantId: string, id: string) {
  if (!await tx.project.findUnique({ where: { tenantId_id: { tenantId, id } }, select: { id: true } })) {
    throw new NotFoundException('Project not found');
  }
}

function handleDuplicate(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw new ConflictException('This phone number already exists in the project, including archived leads');
  }
  throw error;
}

@ApiTags('CRM')
@Controller()
export class CrmController {
  @Get('health')
  async health() {
    await db.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  }

  @Post('auth/login')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  login(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return signIn(parse(loginSchema, body), res);
  }

  @Post('auth/logout')
  @ApiCookieAuth()
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return signOut(req, res);
  }

  @Get('auth/me')
  @ApiCookieAuth()
  async me(@Req() req: Request) {
    const { user, tenant } = await actor(req);
    return { user, tenant };
  }

  @Get('dashboard')
  @ApiCookieAuth()
  async dashboard(@Req() req: Request, @Query() query: unknown) {
    const identity = await admin(req);
    const { project, days } = parse(filters, query);
    const { tenantId } = identity;
    const now = new Date();
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const day = 86_400_000;
    const start = new Date(today - day * (days - 1));
    const end = new Date(today + day);
    return scoped(tenantId, async (tx) => {
      if (project) await projectExists(tx, tenantId, project);
      const base = { tenantId, deletedAt: null, ...(project ? { projectId: project } : {}) };
      const date = { gte: start, lt: end };
      const where = { ...base, createdAt: date };
      const [stages, recent, visits, bookings, revenue, upcoming, projects, units, employees, pending, trend, funnelVisits, funnelBookings] = await Promise.all([
        tx.lead.groupBy({ by: ['stage'], where, _count: { _all: true } }),
        tx.lead.findMany({ where, select: leadSummary, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], take: 5 }),
        tx.siteVisit.count({ where: { tenantId, lead: base, startsAt: date, status: { not: 'Cancelled' } } }),
        tx.booking.count({ where: { tenantId, lead: base, createdAt: date, status: 'Confirmed' } }),
        tx.booking.aggregate({ where: { tenantId, lead: base, createdAt: date, status: 'Confirmed' }, _sum: { amount: true } }),
        tx.siteVisit.findMany({
          where: { tenantId, lead: base, startsAt: { gte: now }, status: 'Scheduled' },
          orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take: 5,
          select: { id: true, startsAt: true, lead: { select: { name: true, project: { select: { name: true } } } } },
        }),
        tx.project.findMany({ where: { tenantId }, select: { id: true, name: true, location: true, progress: true }, orderBy: { name: 'asc' } }),
        tx.organizationUnit.groupBy({ by: ['kind'], where: { tenantId, active: true }, _count: { _all: true } }),
        tx.user.count({ where: { tenantId, active: true, role: 'SALES_EXECUTIVE' } }),
        tx.lead.count({ where: { ...base, followUpAt: { lte: now }, stage: { notIn: ['CONVERTED', 'LOST', 'NOT_INTERESTED', 'DUPLICATE'] } } }),
        tx.$queryRaw<{ date: string; value: number }[]>`
          SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date, count(*)::int AS value
          FROM "Lead"
          WHERE "tenantId" = ${tenantId}::uuid AND "deletedAt" IS NULL AND "createdAt" >= ${start} AND "createdAt" < ${end}
          ${project ? Prisma.sql`AND "projectId" = ${project}::uuid` : Prisma.empty}
          GROUP BY 1 ORDER BY 1
        `,
        tx.lead.count({ where: { ...where, visits: { some: { status: { not: 'Cancelled' } } } } }),
        tx.lead.count({ where: { ...where, bookings: { some: { status: 'Confirmed' } } } }),
      ]);
      const count = (key: LeadStage) => stages.find(row => row.stage === key)?._count._all ?? 0;
      const qualified: LeadStage[] = ['QUALIFIED', 'SITE_VISIT_SCHEDULED', 'SITE_VISIT_COMPLETED', 'NEGOTIATION', 'BOOKING', 'CONVERTED'];
      const total = stages.reduce((sum, row) => sum + row._count._all, 0);
      const trendByDay = new Map(trend.map(row => [row.date, row.value]));
      return {
        total, qualified: qualified.reduce((sum, key) => sum + count(key), 0), visits, bookings, funnelVisits, funnelBookings, recent, upcoming, projects,
        newLeads: count('NEW'), assigned: count('ASSIGNED'), pending, converted: count('CONVERTED'),
        revenue: revenue._sum.amount?.toFixed(2) ?? '0.00',
        trend: Array.from({ length: days }, (_, index) => {
          const date = new Date(start.valueOf() + index * day).toISOString().slice(0, 10);
          return { date, value: trendByDay.get(date) ?? 0 };
        }),
        units: {
          partners: units.find(row => row.kind === 'CHANNEL_PARTNER')?._count._all ?? 0,
          teams: units.find(row => row.kind === 'TEAM')?._count._all ?? 0, employees,
        },
      };
    });
  }

  @Get('leads')
  @ApiCookieAuth()
  async leads(@Req() req: Request, @Query() query: unknown) {
    const { tenantId, user } = await actor(req);
    const { search, stage, page, archived, project } = parse(listInput, query);
    const where: Prisma.LeadWhereInput = {
      tenantId, projectId: project, ...(user.role === 'SALES_EXECUTIVE' ? { ownerId: user.id } : {}), deletedAt: archived === 'true' ? { not: null } : null, stage,
      ...(search ? { OR: [
        { name: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search } },
      ] } : {}),
    };
    return scoped(tenantId, async (tx) => ({
      rows: await tx.lead.findMany({
        where, select: { ...leadSummary, phone: true, email: true, consent: true },
        take: 25, skip: (page - 1) * 25, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      }),
      total: await tx.lead.count({ where }),
    }));
  }

  @Post('leads')
  @ApiCookieAuth()
  async createLead(@Req() req: Request, @Body() body: unknown) {
    const identity = await admin(req);
    const data = parse(leadInput, body);
    const key = parse(z.string().min(16).max(128).regex(/^[A-Za-z0-9_-]+$/).optional(), req.get('Idempotency-Key'));
    const payloadDigest = createHash('sha256').update(JSON.stringify(data)).digest('hex');
    try {
      return await scoped(identity.tenantId, async (tx) => {
        const tenantId = identity.tenantId;
        if (key) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'intake:' + tenantId + ':' + key}, 0))`;
          const [existing] = await tx.$queryRaw<{ leadId: string; payloadDigest: string }[]>`
            SELECT "leadId", "payloadDigest" FROM "LeadIntakeRequest" WHERE "tenantId" = ${tenantId}::uuid AND key = ${key}
          `;
          if (existing) {
            if (existing.payloadDigest !== payloadDigest) throw new ConflictException('This idempotency key was already used for a different request');
            return tx.lead.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: existing.leadId } }, select: leadSummary });
          }
        }
        await projectExists(tx, tenantId, data.projectId);
        const ownerId = data.stage === 'NEW' ? await distribute(tx, tenantId, data.projectId) : null;
        const lead = await tx.lead.create({
          data: { ...data, tenantId, ownerId, stage: ownerId ? 'ASSIGNED' : data.stage }, select: leadSummary,
        });
        await audit(tx, identity, 'lead.created', lead.id);
        if (ownerId) await audit(tx, identity, 'lead.assigned', lead.id);
        if (key) {
          await tx.$executeRaw`
            INSERT INTO "LeadIntakeRequest" ("tenantId", key, "payloadDigest", "leadId")
            VALUES (${tenantId}::uuid, ${key}, ${payloadDigest}, ${lead.id}::uuid)
          `;
        }
        return lead;
      });
    } catch (error) {
      handleDuplicate(error);
    }
  }

  @Patch('leads/:id')
  @ApiCookieAuth()
  async updateLead(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const identity = await admin(req);
    const leadId = parse(uuid, id);
    const data = parse(leadInput, body);
    try {
      return await scoped(identity.tenantId, async (tx) => {
        await projectExists(tx, identity.tenantId, data.projectId);
        const current = await lockLead(tx, identity.tenantId, leadId);
        if (current.projectId !== data.projectId && await tx.booking.count({ where: { tenantId: identity.tenantId, leadId, status: 'Confirmed' } })) {
          throw new ConflictException('Cancel the confirmed booking before changing this lead’s project');
        }
        const updated = await tx.lead.updateMany({ where: { id: leadId, tenantId: identity.tenantId, deletedAt: null }, data });
        if (!updated.count) throw new NotFoundException('Lead not found');
        await audit(tx, identity, 'lead.updated', leadId);
        return { ok: true };
      });
    } catch (error) {
      handleDuplicate(error);
    }
  }

  @Delete('leads/:id')
  @ApiCookieAuth()
  async archiveLead(@Req() req: Request, @Param('id') id: string) {
    const identity = await admin(req);
    const leadId = parse(uuid, id);
    return scoped(identity.tenantId, async (tx) => {
      await lockLead(tx, identity.tenantId, leadId);
      if (await tx.booking.count({ where: { tenantId: identity.tenantId, leadId, status: 'Confirmed' } })) {
        throw new ConflictException('Cancel the confirmed booking before archiving this lead');
      }
      const updated = await tx.lead.updateMany({
        where: { id: leadId, tenantId: identity.tenantId, deletedAt: null }, data: { deletedAt: new Date() },
      });
      if (!updated.count) throw new NotFoundException('Lead not found');
      await audit(tx, identity, 'lead.archived', leadId);
      return { ok: true };
    });
  }

  @Post('leads/:id/restore')
  @ApiCookieAuth()
  async restoreLead(@Req() req: Request, @Param('id') id: string) {
    const identity = await admin(req);
    const leadId = parse(uuid, id);
    return scoped(identity.tenantId, async (tx) => {
      const updated = await tx.lead.updateMany({
        where: { id: leadId, tenantId: identity.tenantId, deletedAt: { not: null } }, data: { deletedAt: null },
      });
      if (!updated.count) throw new NotFoundException('Archived lead not found');
      await audit(tx, identity, 'lead.restored', leadId);
      return { ok: true };
    });
  }

  @Get('inventory')
  async inventory(@Req() req: Request, @Query('project') project: string) {
    const { tenantId } = await admin(req);
    const projectId = parse(uuid, project);
    return scoped(tenantId, async (tx) => {
      await projectExists(tx, tenantId, projectId);
      return tx.inventoryUnit.findMany({
        where: { tenantId, projectId }, orderBy: { code: 'asc' },
        include: { bookings: {
          where: { status: 'Confirmed' }, select: { id: true, amount: true, lead: { select: { name: true } } },
        } },
      });
    });
  }

  @Post('inventory')
  async createUnitInventory(@Req() req: Request, @Body() body: unknown) {
    const identity = await admin(req);
    const { tenantId } = identity;
    const data = parse(inventoryInput, body);
    try {
      return await scoped(tenantId, async (tx) => {
        await projectExists(tx, tenantId, data.projectId);
        const unit = await tx.inventoryUnit.create({ data: { tenantId, ...data } });
        await audit(tx, identity, 'inventory.created', unit.id);
        return unit;
      });
    } catch (failure) {
      if (failure instanceof Prisma.PrismaClientKnownRequestError && failure.code === 'P2002') throw new ConflictException('This unit code is already in use');
      throw failure;
    }
  }

  @Post('bookings')
  async bookUnit(@Req() req: Request, @Body() body: unknown) {
    const identity = await admin(req);
    const { tenantId } = identity;
    const { unitId, leadId, amount } = parse(bookingInput, body);
    return scoped(tenantId, async (tx) => {
      const lead = await lockLead(tx, tenantId, leadId);
      const unit = await tx.inventoryUnit.findUnique({ where: { tenantId_id: { tenantId, id: unitId } } });
      if (!unit || lead.projectId !== unit.projectId) throw new NotFoundException('Lead and unit must be in the same project');
      const updated = await tx.inventoryUnit.updateMany({
        where: { tenantId, id: unitId, status: 'Available' }, data: { status: 'Booked' },
      });
      if (!updated.count) throw new ConflictException('This unit is no longer available');
      const booking = await tx.booking.create({ data: { tenantId, unitId, leadId, amount } });
      await audit(tx, identity, 'booking.confirmed', booking.id);
      return booking;
    });
  }

  @Post('bookings/:id/cancel')
  async cancelBooking(@Req() req: Request, @Param('id') id: string) {
    const identity = await admin(req);
    const { tenantId } = identity;
    const bookingId = parse(uuid, id);
    return scoped(tenantId, async (tx) => {
      const booking = await tx.booking.findFirst({ where: { tenantId, id: bookingId } });
      if (!booking?.unitId) throw new NotFoundException('Booking not found');
      const updated = await tx.booking.updateMany({ where: { tenantId, id: bookingId, status: 'Confirmed' }, data: { status: 'Cancelled' } });
      if (!updated.count) throw new ConflictException('This booking is already cancelled');
      const released = await tx.inventoryUnit.updateMany({ where: { tenantId, id: booking.unitId, status: 'Booked' }, data: { status: 'Available' } });
      if (!released.count) throw new ConflictException('This unit cannot be released');
      await audit(tx, identity, 'booking.cancelled', booking.id);
      return { ok: true };
    });
  }

  @Get('visits')
  async visits(@Req() req: Request, @Query() query: unknown) {
    const { tenantId } = await admin(req);
    const { from, to } = parse(z.object({ from: z.iso.datetime(), to: z.iso.datetime() }), query);
    const start = new Date(from);
    const end = new Date(to);
    if (end <= start || end.valueOf() - start.valueOf() > 32 * 86_400_000) throw new BadRequestException('Choose a date range up to 32 days');
    return scoped(tenantId, (tx) => tx.siteVisit.findMany({
      where: { tenantId, startsAt: { gte: start, lt: end }, lead: { deletedAt: null } }, select: visitSummary,
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take: 500,
    }));
  }

  @Post('visits')
  async scheduleVisit(@Req() req: Request, @Body() body: unknown) {
    const identity = await admin(req);
    const { tenantId } = identity;
    const { leadId, startsAt } = parse(visitInput, body);
    if (new Date(startsAt) <= new Date()) throw new BadRequestException('Choose a future visit time');
    try {
      return await scoped(tenantId, async (tx) => {
        const lead = await tx.lead.findFirst({ where: { tenantId, id: leadId, deletedAt: null }, select: { id: true } });
        if (!lead) throw new NotFoundException('Lead not found');
        const visit = await tx.siteVisit.create({ data: { tenantId, leadId, startsAt: new Date(startsAt) }, select: visitSummary });
        await audit(tx, identity, 'visit.scheduled', visit.id);
        return visit;
      });
    } catch (failure) {
      if (failure instanceof Prisma.PrismaClientKnownRequestError && failure.code === 'P2002') throw new ConflictException('A visit already exists for this lead at that time');
      throw failure;
    }
  }

  @Patch('visits/:id')
  async changeVisit(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const identity = await admin(req);
    const { tenantId } = identity;
    const visitId = parse(uuid, id);
    const change = parse(visitChange, body);
    const data = 'startsAt' in change ? { startsAt: new Date(change.startsAt) } : change;
    if ('startsAt' in data && data.startsAt <= new Date()) throw new BadRequestException('Choose a future visit time');
    try {
      return await scoped(tenantId, async (tx) => {
        const result = await tx.siteVisit.updateMany({
          where: { tenantId, id: visitId, status: 'Scheduled', lead: { deletedAt: null } }, data,
        });
        if (!result.count) throw new NotFoundException('Scheduled visit not found');
        await audit(tx, identity, 'startsAt' in change ? 'visit.rescheduled' : 'visit.' + change.status.toLowerCase(), visitId);
        return { ok: true };
      });
    } catch (failure) {
      if (failure instanceof Prisma.PrismaClientKnownRequestError && failure.code === 'P2002') throw new ConflictException('A visit already exists for this lead at that time');
      throw failure;
    }
  }

  @Get('organization')
  @ApiCookieAuth()
  async organization(@Req() req: Request) {
    const { tenantId } = await admin(req);
    return scoped(tenantId, (tx) => tx.organizationUnit.findMany({ where: { tenantId }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }));
  }

  @Post('organization')
  @ApiCookieAuth()
  createUnit(@Req() req: Request, @Body() body: unknown) {
    return this.saveUnit(req, body);
  }

  @Patch('organization/:id')
  @ApiCookieAuth()
  updateUnit(@Req() req: Request, @Body() body: unknown, @Param('id') id: string) {
    return this.saveUnit(req, body, parse(uuid, id));
  }

  private async saveUnit(req: Request, body: unknown, id?: string) {
    const identity = await admin(req);
    const { tenantId } = identity;
    const data = parse(orgInput, body);
    return scoped(tenantId, async (tx) => {
      // Serialize edits to a tenant's tree so two valid moves cannot create a cycle together.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'org:' + tenantId}, 0))`;
      if (data.parentId) {
        const ancestors = await tx.$queryRaw<{ id: string }[]>`
          WITH RECURSIVE ancestors AS (
            SELECT id, "parentId" FROM "OrganizationUnit"
            WHERE "tenantId" = ${tenantId}::uuid AND id = ${data.parentId}::uuid
            UNION
            SELECT unit.id, unit."parentId" FROM "OrganizationUnit" unit
            JOIN ancestors ON ancestors."parentId" = unit.id
            WHERE unit."tenantId" = ${tenantId}::uuid
          )
          SELECT id FROM ancestors
        `;
        if (!ancestors.length) throw new NotFoundException('Parent unit not found');
        if (id && ancestors.some(ancestor => ancestor.id === id)) throw new ConflictException('This move would create a cycle');
      }
      if (id) {
        const result = await tx.organizationUnit.updateMany({ where: { id, tenantId }, data });
        if (!result.count) throw new NotFoundException('Organization unit not found');
        await audit(tx, identity, 'organization.updated', id);
        return { id };
      }
      const unit = await tx.organizationUnit.create({ data: { ...data, tenantId }, select: { id: true } });
      await audit(tx, identity, 'organization.created', unit.id);
      return unit;
    });
  }

  @Get('projects')
  @ApiCookieAuth()
  async projects(@Req() req: Request) {
    const { tenantId, user } = await actor(req);
    return scoped(tenantId, (tx) => tx.project.findMany({
      where: { tenantId, ...(user.role === 'SALES_EXECUTIVE' ? { leads: { some: { ownerId: user.id, deletedAt: null } } } : {}) },
      orderBy: { name: 'asc' },
    }));
  }

  @Post('projects')
  @ApiCookieAuth()
  async createProject(@Req() req: Request, @Body() body: unknown) {
    const identity = await admin(req);
    const data = parse(projectInput, body);
    return scoped(identity.tenantId, async (tx) => {
      const project = await tx.project.create({ data: { ...data, tenantId: identity.tenantId } });
      await audit(tx, identity, 'project.created', project.id);
      return project;
    });
  }
}
