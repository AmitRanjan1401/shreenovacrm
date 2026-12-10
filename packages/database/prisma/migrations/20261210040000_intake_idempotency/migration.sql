CREATE TABLE "LeadIntakeRequest" (
  "tenantId" uuid NOT NULL,
  "key" text NOT NULL,
  "payloadDigest" text NOT NULL,
  "leadId" uuid NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("tenantId", "key"),
  FOREIGN KEY ("tenantId", "leadId") REFERENCES "Lead"("tenantId", id)
);

ALTER TABLE "LeadIntakeRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LeadIntakeRequest" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "LeadIntakeRequest"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT ON "LeadIntakeRequest" TO nova_runtime;
