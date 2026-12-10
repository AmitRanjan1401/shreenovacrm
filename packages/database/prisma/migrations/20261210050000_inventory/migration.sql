CREATE TABLE "InventoryUnit" (
  "id" uuid PRIMARY KEY,
  "tenantId" uuid NOT NULL,
  "projectId" uuid NOT NULL,
  "code" text NOT NULL,
  "unitType" text NOT NULL,
  "status" text NOT NULL DEFAULT 'Available' CHECK (status IN ('Available', 'Reserved', 'On Hold', 'Booked', 'Sold')),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY ("tenantId", "projectId") REFERENCES "Project"("tenantId", id),
  UNIQUE ("tenantId", id),
  UNIQUE ("tenantId", "projectId", code)
);

ALTER TABLE "Booking" ADD COLUMN "unitId" uuid;
ALTER TABLE "Booking" ADD COLUMN "status" text NOT NULL DEFAULT 'Confirmed' CHECK (status IN ('Confirmed', 'Cancelled'));
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_tenantId_unitId_fkey"
  FOREIGN KEY ("tenantId", "unitId") REFERENCES "InventoryUnit"("tenantId", id);
CREATE UNIQUE INDEX "Booking_active_unit" ON "Booking" ("tenantId", "unitId")
  WHERE "unitId" IS NOT NULL AND status = 'Confirmed';

ALTER TABLE "InventoryUnit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InventoryUnit" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON "InventoryUnit"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON "InventoryUnit" TO nova_runtime;
GRANT INSERT, UPDATE ON "Booking" TO nova_runtime;
