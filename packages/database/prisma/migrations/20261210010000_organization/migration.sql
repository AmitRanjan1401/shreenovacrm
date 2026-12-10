ALTER TABLE "OrganizationUnit"
  ADD CONSTRAINT "OrganizationUnit_parent_not_self" CHECK ("parentId" IS DISTINCT FROM id);
GRANT INSERT, UPDATE ON "OrganizationUnit" TO nova_runtime;
