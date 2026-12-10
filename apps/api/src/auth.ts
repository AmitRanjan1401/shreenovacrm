import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { Request, Response } from 'express';
import { db, scoped } from './database.js';

const derive = promisify(scrypt);
const cookieName = 'nova_session';
const sessionTtl = 8 * 60 * 60 * 1000;
const cookieOptions = { httpOnly: true, sameSite: 'strict' as const, secure: process.env.COOKIE_SECURE !== 'false', path: '/api' };
const tokenPattern = /^([0-9a-f-]{36})\.([0-9a-f]{64})$/;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export const loginSchema = z.object({
  workspace: z.string().trim().max(63).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  email: z.email().max(254).transform((email) => email.toLowerCase()),
  password: z.string().min(1).max(256),
});

export async function signIn(input: z.infer<typeof loginSchema>, res: Response) {
  const tenant = await db.tenant.findUnique({ where: { slug: input.workspace } });
  const user = tenant?.active ? await scoped(tenant.id, (tx) =>
    tx.user.findUnique({ where: { tenantId_email: { tenantId: tenant.id, email: input.email } } }),
  ) : null;
  const [salt, key] = (user?.passwordHash ?? '').split(':');
  const expected = Buffer.from(key || '0'.repeat(128), 'hex');
  const actual = await derive(input.password, salt || 'nova-login-padding', 64) as Buffer;
  if (!user?.active || expected.length !== 64 || !timingSafeEqual(actual, expected)) {
    throw new UnauthorizedException('Invalid workspace or credentials');
  }
  const token = user.tenantId + '.' + randomBytes(32).toString('hex');
  await scoped(user.tenantId, async (tx) => {
    await tx.session.create({ data: { digest: digest(token), userId: user.id, tenantId: user.tenantId, expiresAt: new Date(Date.now() + sessionTtl) } });
    await tx.auditLog.create({ data: { tenantId: user.tenantId, actorId: user.id, action: 'session.created', entityId: user.id }, select: { id: true } });
  });
  res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionTtl });
  return { ok: true };
}

export async function actor(req: Request) {
  const token: unknown = req.cookies?.[cookieName];
  const match = typeof token === 'string' && tokenPattern.exec(token);
  if (!match || typeof token !== 'string' || !z.uuid().safeParse(match[1]).success) throw new UnauthorizedException();
  const tenantId = match[1];
  const tenant = await db.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant?.active) throw new UnauthorizedException();
  const session = await scoped(tenantId, (tx) => tx.session.findUnique({
    where: { digest: digest(token) },
    include: { user: { select: { id: true, name: true, role: true, active: true } } },
  }));
  if (!session?.user.active || session.expiresAt <= new Date()) throw new UnauthorizedException();
  return { tenantId, tenant: tenant.name, user: session.user, digest: session.digest };
}

export async function admin(req: Request) {
  const identity = await actor(req);
  if (identity.user.role === 'SALES_EXECUTIVE') throw new ForbiddenException();
  return identity;
}

export async function signOut(req: Request, res: Response) {
  const identity = await actor(req);
  await scoped(identity.tenantId, (tx) => tx.session.deleteMany({ where: { digest: identity.digest } }));
  res.clearCookie(cookieName, cookieOptions);
  return { ok: true };
}
