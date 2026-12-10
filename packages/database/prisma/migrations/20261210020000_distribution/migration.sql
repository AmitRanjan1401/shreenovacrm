CREATE TABLE "AssignmentTarget" (
  "tenantId" uuid NOT NULL,
  "projectId" uuid NOT NULL,
  "partnerId" uuid NOT NULL,
  "teamId" uuid NOT NULL,
  "userId" uuid NOT NULL,
  PRIMARY KEY ("tenantId", "projectId", "userId"),
  FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", id),
  FOREIGN KEY ("tenantId", "partnerId") REFERENCES "OrganizationUnit"("tenantId", id),
  FOREIGN KEY ("tenantId", "teamId") REFERENCES "OrganizationUnit"("tenantId", id),
  FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", id)
);

CREATE TABLE "DistributionCursor" (
  "tenantId" uuid NOT NULL,
  "projectId" uuid NOT NULL,
  "scope" text NOT NULL,
  "position" bigint NOT NULL,
  PRIMARY KEY ("tenantId", "projectId", "scope"),
  FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", id)
);

ALTER TABLE "AssignmentTarget" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AssignmentTarget" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "AssignmentTarget"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE "DistributionCursor" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DistributionCursor" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "DistributionCursor"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "AssignmentTarget" TO nova_runtime;
GRANT SELECT, INSERT, UPDATE ON "DistributionCursor" TO nova_runtime;
