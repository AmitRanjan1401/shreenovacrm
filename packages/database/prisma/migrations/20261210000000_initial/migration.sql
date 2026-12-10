CREATE TYPE "Role" AS ENUM ('PLATFORM_ADMIN', 'COMPANY_ADMIN', 'SALES_EXECUTIVE');
CREATE TYPE "LeadStage" AS ENUM ('NEW','ASSIGNED','CONTACTED','INTERESTED','QUALIFIED','FOLLOW_UP','SITE_VISIT_SCHEDULED','SITE_VISIT_COMPLETED','NEGOTIATION','BOOKING','CONVERTED','NOT_INTERESTED','LOST','DUPLICATE');

CREATE TABLE "Tenant" ("id" uuid PRIMARY KEY, "slug" text NOT NULL UNIQUE, "name" text NOT NULL, "active" boolean NOT NULL DEFAULT true, "createdAt" timestamptz NOT NULL DEFAULT now());
CREATE TABLE "User" ("id" uuid PRIMARY KEY, "tenantId" uuid NOT NULL REFERENCES "Tenant"(id), "email" text NOT NULL, "name" text NOT NULL, "passwordHash" text NOT NULL, "role" "Role" NOT NULL, "active" boolean NOT NULL DEFAULT true, "createdAt" timestamptz NOT NULL DEFAULT now(), UNIQUE ("tenantId", email), UNIQUE ("tenantId", id));
CREATE TABLE "Session" ("digest" text PRIMARY KEY, "tenantId" uuid NOT NULL, "userId" uuid NOT NULL, "expiresAt" timestamptz NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now(), FOREIGN KEY ("tenantId","userId") REFERENCES "User"("tenantId",id) ON DELETE CASCADE);
CREATE TABLE "OrganizationUnit" ("id" uuid PRIMARY KEY, "tenantId" uuid NOT NULL REFERENCES "Tenant"(id), "parentId" uuid, "name" text NOT NULL, "kind" text NOT NULL, "active" boolean NOT NULL DEFAULT true, "createdAt" timestamptz NOT NULL DEFAULT now(), UNIQUE ("tenantId", id), FOREIGN KEY ("tenantId","parentId") REFERENCES "OrganizationUnit"("tenantId",id));
CREATE TABLE "Project" ("id" uuid PRIMARY KEY, "tenantId" uuid NOT NULL REFERENCES "Tenant"(id), "name" text NOT NULL, "location" text NOT NULL, "progress" integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100), "createdAt" timestamptz NOT NULL DEFAULT now(), UNIQUE ("tenantId",id));
CREATE TABLE "Lead" ("id" uuid PRIMARY KEY, "tenantId" uuid NOT NULL, "projectId" uuid NOT NULL, "ownerId" uuid, "name" text NOT NULL, "phone" text NOT NULL, "email" text, "source" text NOT NULL, "stage" "LeadStage" NOT NULL DEFAULT 'NEW', "budget" decimal(16,2), "consent" boolean NOT NULL DEFAULT false, "followUpAt" timestamptz, "deletedAt" timestamptz, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL, UNIQUE ("tenantId",id), UNIQUE ("tenantId","projectId",phone), FOREIGN KEY ("tenantId","projectId") REFERENCES "Project"("tenantId",id), FOREIGN KEY ("tenantId","ownerId") REFERENCES "User"("tenantId",id));
CREATE TABLE "SiteVisit" ("id" uuid PRIMARY KEY, "tenantId" uuid NOT NULL, "leadId" uuid NOT NULL, "startsAt" timestamptz NOT NULL, "status" text NOT NULL DEFAULT 'Scheduled', "createdAt" timestamptz NOT NULL DEFAULT now(), FOREIGN KEY ("tenantId","leadId") REFERENCES "Lead"("tenantId",id));
CREATE TABLE "Booking" ("id" uuid PRIMARY KEY, "tenantId" uuid NOT NULL, "leadId" uuid NOT NULL, "amount" decimal(16,2) NOT NULL CHECK (amount >= 0), "createdAt" timestamptz NOT NULL DEFAULT now(), FOREIGN KEY ("tenantId","leadId") REFERENCES "Lead"("tenantId",id));
CREATE TABLE "AuditLog" ("id" uuid PRIMARY KEY, "tenantId" uuid NOT NULL REFERENCES "Tenant"(id), "actorId" uuid, "action" text NOT NULL, "entityId" text NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now());

CREATE INDEX "Session_tenantId_expiresAt_idx" ON "Session" ("tenantId","expiresAt");
CREATE INDEX "OrganizationUnit_tenantId_parentId_idx" ON "OrganizationUnit" ("tenantId","parentId");
CREATE INDEX "Lead_tenantId_projectId_createdAt_idx" ON "Lead" ("tenantId","projectId","createdAt");
CREATE INDEX "SiteVisit_tenantId_startsAt_idx" ON "SiteVisit" ("tenantId","startsAt");
CREATE INDEX "Booking_tenantId_createdAt_idx" ON "Booking" ("tenantId","createdAt");
CREATE INDEX "AuditLog_tenantId_createdAt_idx" ON "AuditLog" ("tenantId","createdAt");

ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "User" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "User"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE "Session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Session" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "Session"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE "OrganizationUnit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrganizationUnit" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "OrganizationUnit"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE "Project" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Project" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "Project"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE "Lead" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Lead" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "Lead"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE "SiteVisit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SiteVisit" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "SiteVisit"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE "Booking" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Booking" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "Booking"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuditLog" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "AuditLog"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid);

GRANT SELECT ON "Tenant", "User", "OrganizationUnit", "SiteVisit", "Booking" TO nova_runtime;
GRANT SELECT, INSERT, UPDATE ON "Lead", "Project" TO nova_runtime;
GRANT SELECT, INSERT, DELETE ON "Session" TO nova_runtime;
GRANT INSERT, SELECT (id) ON "AuditLog" TO nova_runtime;
