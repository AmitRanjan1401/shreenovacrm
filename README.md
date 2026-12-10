# ShreeNovaTech AI Real Estate CRM

Manage Smarter. Sell Faster. Grow Together.

The workspace contains a Next.js frontend, NestJS REST API, Prisma schema, PostgreSQL migrations and local container configuration. Current feature coverage and verification are tracked in [PROGRESS.md](docs/PROGRESS.md).

## Windows development

Install Node.js 24 LTS and Docker with Compose. Run these commands in PowerShell from the repository root.

```powershell
Copy-Item .env.example .env
npm ci
npm run db:generate
docker compose up -d --wait db
npm run db:migrate
```

Set distinct local PostgreSQL passwords in `.env` before bringing the database up. Keep both URLs consistent with the passwords and use URL-safe characters for the example Compose configuration. The initial volume stores the database role credentials.

Create the first administrator. The password prompt masks input and the command clears the process environment variable when it finishes. Use a password of at least 16 characters.

```powershell
$env:NOVA_ADMIN_EMAIL = 'admin@your-company.example'
$novaSecret = Read-Host 'New administrator password' -AsSecureString
$novaPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($novaSecret)
try {
    $env:NOVA_ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($novaPointer)
    npm run setup:admin
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($novaPointer)
    Remove-Item Env:NOVA_ADMIN_PASSWORD -ErrorAction SilentlyContinue
}
```

The default workspace slug is `shreenovatech`. Set `NOVA_WORKSPACE_SLUG` and `NOVA_WORKSPACE_NAME` to change the workspace at creation. For optional sample data in the separate `demo` workspace, use `npm run db:seed` with the same credential setup. Both commands create a new workspace and fail if its slug already exists.

Start the API and web app in separate PowerShell sessions.

```powershell
npm run dev:api
npm run dev:web
```

Open http://localhost:3000. Keep `WEB_ORIGIN` aligned with the browser URL. Enable `SWAGGER_ENABLED=true` for local API documentation at http://localhost:4000/api/docs.

## Docker application

Apply the migration and bootstrap an account as above, then start the app profile.

```powershell
docker compose --profile app up --build -d
```

The Nginx endpoint is http://localhost:3000. Compose and its example HTTP settings are for local evaluation. Deploy behind TLS with secure cookies, runtime-only credentials, trusted proxy settings, backups, and monitored secrets rotation.

## Sales workflows

Create a project from Projects. From Teams & Hierarchy, add a channel partner and a direct child sales team. The administrator can retrieve their IDs with authenticated GET requests to `/api/projects` and `/api/organization`. Configure a sales executive for a project with the operator command below. Use a strong initial password in `NOVA_EMPLOYEE_PASSWORD` when creating the account. The command requires the migration/operator database connection and records an audit event.

```powershell
npm run setup:assignee -- shreenovatech <project-id> <partner-id> <team-id> sales@your-company.example "Sales Executive"
```

New leads in the `NEW` stage rotate through active, configured partners, teams and executives. A lead with no eligible executive stays in the New stage. Lead creation accepts an optional `Idempotency-Key` header. Reusing the key and the same validated payload returns the same lead. Reusing the key with a different payload returns HTTP 409.

Use Site Visits to schedule or manage lead visits. Inventory & Bookings creates project units and records or cancels bookings with exact decimal amounts. Dashboard date filters group records by UTC day. The funnel follows the lead cohort selected by those filters.

## Vercel frontend

In Vercel, select the Next.js preset and set the Root Directory to `apps/web`. Use the default build and output settings and select Node.js 24.x. Leave the monorepo source option enabled so Vercel can use the workspace lockfile.

Deploy the NestJS API separately with PostgreSQL. In the Vercel environment, set `INTERNAL_API_URL` to the hosted HTTPS API origin, without the `/api` suffix or a trailing slash. On the API host, set `WEB_ORIGIN` to the exact Vercel frontend origin, set `COOKIE_SECURE=true`, and configure `DATABASE_URL` for the restricted PostgreSQL runtime role. Apply migrations with the operator database connection and bootstrap the workspace before signing in.

The repository-root build compiles both applications and generates the Prisma client before compiling NestJS.

## Verification

```powershell
npm run lint
npm run check
npm run build
$env:TEST_API_URL = 'http://127.0.0.1:4000'
node --env-file=.env --test tests/*.test.mjs
```

For the requested distribution scenario, set `TEST_DISTRIBUTION=true` in the test process and start the disposable local API with `API_REQUEST_LIMIT=3000`. The test writes 2,000 executive accounts and more than 1,000 lead fixtures to the database.

The HTTP tests require both the administrator and demo workspaces, created with the same test email and password. Set these credentials in the test process environment. Tests write project and lead fixtures to the administrator workspace. Use a disposable database.

## Backup and recovery

Use `pg_dump --format=custom` under an operator credential and store the archive encrypted away from the application host. Back up role definitions and infrastructure configuration separately. Verify restores into an isolated PostgreSQL instance with pgvector installed, the runtime role provisioned, migration history intact, and the tenant-isolation tests passing. Apply retention rules to both primary data and backup copies.

## External services

The implemented CRM slice requires PostgreSQL credentials only. Future provider work requires an OpenAI project API key, authorized Meta app and WhatsApp Business assets, Google Ads OAuth credentials and Google Cloud project API access, telephony credentials, S3 endpoint and service credentials, Razorpay keys and webhook secret, and an email delivery account. Provider-specific permissions and approvals must be checked when each adapter is implemented.


For provider onboarding, verify Meta Lead Ads app review and business verification, Google Cloud Google Ads API access for production accounts, and Razorpay merchant activation for live billing. [Meta Lead Ads](https://developers.facebook.com/docs/marketing-api/guides/lead-ads/v2.9/) · [Google Ads API access](https://developers.google.com/google-ads/api/docs/api-policy/developer-token) · [Razorpay onboarding](https://cdn.razorpay.com/dashboard/GMAS_razorpay_guide.pdf#page=1)
