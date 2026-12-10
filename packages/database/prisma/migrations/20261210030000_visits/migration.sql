CREATE UNIQUE INDEX "SiteVisit_active_lead_slot" ON "SiteVisit" ("tenantId", "leadId", "startsAt") WHERE status = 'Scheduled';
GRANT INSERT, UPDATE ON "SiteVisit" TO nova_runtime;
