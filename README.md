# PantryPoll

> Gimme this, not that!

PantryPoll is a self-hosted catalogue and invitation app for household collections. The NestJS API owns validation, permissions, invitation access, and response rules. SvelteKit serves the admin and guest interfaces from one origin. PostgreSQL stores the relational data and template-defined JSONB item values; item photos live on a persistent local volume.

## Requirements

- Node.js 26 LTS, or another supported Node.js release meeting SvelteKit 3's minimum of 22.17
- npm 10 or newer
- PostgreSQL 18 for local development, or Docker Engine with Docker Compose plugin
- A reverse proxy with TLS for public deployment

## Local development

1. Copy `.env.example` to `.env` and set unique values for `POSTGRES_PASSWORD` and `ADMIN_PASSWORD`. The first administrator password must contain at least 14 characters.
2. Start PostgreSQL, or use an existing local PostgreSQL database matching `DATABASE_URL`. When local apps connect to the Compose database, make `DATABASE_URL` use the same credentials as `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB`.
3. Install the locked dependencies with `npm ci`.
4. Apply migrations with `npm run db:migrate:dev --workspace @pantrypoll/api`.
5. Start both applications with `npm run dev`.

The web app is at `http://localhost:3000`; the API is at `http://localhost:3001/api`. The API creates the first administrator from `ADMIN_USERNAME` and `ADMIN_PASSWORD` when the database has no administrator. Later starts do not replace the password from environment variables.

The TypeScript database schema is in `apps/api/src/db/schema.ts`. Versioned SQL migrations and the Drizzle migration journal are in `apps/api/drizzle`. For a schema change, add a new SQL migration and journal entry; do not edit a migration that has already been applied.

To run checks and unit tests:

```sh
npm run check
npm test
```

The PostgreSQL integration tests delete their fixture rows before each case. Use a separate database whose name ends in `_test`; the suite rejects other database names to avoid clearing application data:

```sh
createdb -U stocksy stocksy_test
DATABASE_URL=postgres://stocksy:your-password@localhost:5432/stocksy_test npm run db:migrate:dev --workspace @pantrypoll/api
STOCKSY_TEST_DATABASE_URL=postgres://stocksy:your-password@localhost:5432/stocksy_test npm run test:integration --workspace @pantrypoll/api
```

The integration suite covers invitation-scoped selection capacity, unlimited and unavailable quantities, quantity changes with existing claims, selection release, shared vote caps under concurrent requests, direction changes, vote removal, and database-enforced invitation/guest/item pairing.

## Docker Compose

1. Copy `.env.example` to `.env` and set `POSTGRES_PASSWORD`, `ADMIN_PASSWORD`, and the public `APP_ORIGIN`.
2. Start the stack:

```sh
docker compose up --build -d
```

The web container is bound to `127.0.0.1:3000` for an existing host reverse proxy. The API is only reachable on the private Compose network, and PostgreSQL is bound to loopback for local maintenance. The API applies pending Drizzle SQL migrations during startup after PostgreSQL passes its health check. Uploaded photos and PostgreSQL data use separate persistent volumes.

Configure the reverse proxy to send the public application origin to the bound web port. The application uses same-origin `/api` requests; the web container forwards those requests to NestJS. Do not configure request logs to retain invitation paths or sensitive cookies.

When a reverse proxy sits in front of the web container, set `ADDRESS_HEADER` and `XFF_DEPTH` in `.env` for the proxy header and trusted hop count (for example `x-forwarded-for` and `1`). Compose passes them to adapter-node. The web app resolves that address and replaces the forwarded chain before sending requests to the API. Only trust headers that the proxy overwrites or appends predictably.

## Backups and restore

Database and photo data are separate. Stop the API while taking a paired backup so item/photo references cannot change between snapshots:

```sh
docker compose stop api
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > pantrypoll.sql
docker run --rm -v pantrypoll_uploaded_photos:/data -v "$PWD":/backup alpine \
  tar -czf /backup/pantrypoll-photos.tar.gz -C /data .
docker compose start api
```

Restore the SQL dump into the configured database and the archive into the `uploaded_photos` volume, then start the API. For example, with the API stopped:

```sh
cat pantrypoll.sql | docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB"'
docker run --rm -v pantrypoll_uploaded_photos:/data -v "$PWD":/backup alpine \
  sh -c 'tar -xzf /backup/pantrypoll-photos.tar.gz -C /data'
docker compose up -d
```

Keep database and photo backups together and test restores before relying on them. Do not put `.env` or backup files in version control.

## Technical notes

- Admin sessions and guest browser credentials are opaque cookies; the database stores only their SHA-256 hashes. Admin passwords use Argon2id.
- Invitation tokens are random and stored in full so the admin can retrieve the link and QR code later. Do not log request paths containing invitation tokens.
- Guest photo routes require an active invitation and a joined guest participation. Admin photo routes require an admin session.
- The in-memory rate limiter is intended for the single API instance in this deployment. If the app is later run with multiple API instances, rate limiting will need a shared store.
- Selection capacity is guarded by a PostgreSQL item-row lock and an invitation-scoped count in a transaction. Vote mutations lock the invitation guest row before counting that guest's votes for the relevant template.

## Official framework references

- [SvelteKit adapters](https://svelte.dev/docs/kit/adapters)
- [NestJS documentation](https://docs.nestjs.com/)
- [Drizzle transactions](https://orm.drizzle.team/docs/transactions)
- [PostgreSQL explicit locking](https://www.postgresql.org/docs/current/explicit-locking.html)
- [PostgreSQL JSON types](https://www.postgresql.org/docs/current/datatype-json.html)
