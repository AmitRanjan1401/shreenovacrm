# Architecture

The browser uses the Next.js workspace and same-origin /api routes. Next proxies these routes to NestJS. Nest owns session validation, role checks and tenant-scoped operations. PostgreSQL stores records and opaque session token digests. Each scoped Prisma transaction sets a local tenant context used by RLS. The runtime role requires explicit grants and cannot own tables or bypass RLS. Production needs HTTPS and a trusted reverse proxy.

Lead, visit, booking and project data power the date and project filters and dashboard summaries. Financial amounts are stored as decimals. Administrators operate inside their workspace. Sales executives can read their assigned leads and associated projects. Bootstrap and assignment provisioning use separate operator database credentials.

Redis queues, Socket.IO, provider adapters, AI retrieval, project-scoped permissions and the platform support console are planned expansion points.
