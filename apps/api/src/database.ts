import { Prisma, PrismaClient } from '../../../packages/database/generated/index.js';
import { PrismaPg } from '@prisma/adapter-pg';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required');
export const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

export function scoped<T>(tenantId: string, run: (tx: Prisma.TransactionClient) => Promise<T>) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    return run(tx);
  });
}
