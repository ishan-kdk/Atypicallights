# ATYPICAL LIGHTS

Nature photography portfolio and admin application. The React frontend is built
to `web/dist`; in production the Express API serves that frontend and the API
from the same origin.

Use Node.js 22 or newer for both packages.

The admin area at `/admin/login` provides routes for photographs and uploads,
categories, collections, media, inbox messages, website content, SEO, and site
settings. Uploads can be selected from the computer or dropped onto the upload
area. Cover and SEO images are uploaded from the computer or by drag-and-drop;
external social links must use HTTPS.

## Local development

1. Copy `api/.env.example` to `api/.env`.
2. Set `DATABASE_URL=file:./dev.db`, `JWT_SECRET` to a random value, and set
   `ADMIN_EMAIL` and `ADMIN_PASSWORD` (at least 12 characters).
3. In `api`, run `npm ci`, `npm run db:deploy`, `npm run db:seed`, and
   `npm run dev`.
4. In `web`, run `npm ci` and `npm run dev`.

The local Vite server runs at `http://localhost:5173` and proxies API and image
requests to `http://localhost:4000`.

## Production deployment

This app can run on a Node.js host or VPS that supports a **persistent writable
volume**. SQLite data and uploaded originals/derivatives are stored on disk;
ephemeral filesystems will lose them on redeploy or restart. Mount persistent
storage and set `DATABASE_URL` and `UPLOAD_DIR` to paths on that volume. Back up
the database and uploads together. For multiple app instances or hosts without
persistent local storage, use PostgreSQL and durable object storage instead;
the current Prisma schema is configured for SQLite and must be adapted before
switching database providers.

### Build and start

From the project root, install each package and build both applications:

```sh
cd web && npm ci && npm run build
cd ../api && npm ci && npm run build
```

Configure the service to build from the repository root and start with
`node api/dist/index.js`. Keeping the repository root as the working directory
lets the API find `web/dist` for production static files. Provide these
environment variables in the host's secrets/configuration panel (do not commit
production secrets):

- `NODE_ENV=production`
- `PORT` to the port provided by the host
- `DATABASE_URL=file:/absolute/path/on/persistent-volume/atypical-lights.db`
- `UPLOAD_DIR=/absolute/path/on/persistent-volume/uploads`
- `JWT_SECRET` to a unique random value with at least 32 characters
- `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` with at least 12 characters
- `TRUST_PROXY=1` when the service is behind a trusted reverse proxy
- `WEB_ORIGIN` to the allowed frontend origin(s), comma-separated if needed

Before starting the service for the first time, run these from the `api`
directory with the production environment loaded:

```sh
npm run db:deploy
npm run db:seed
```

`db:seed` creates the initial admin only when that email does not already exist.
Change or securely store its password before exposing the admin page. The API
serves `web/dist` in production; keep the built web folder at the project root
alongside `api`, or set `WEB_DIST_DIR` to its absolute path.

### Domain and HTTPS

Point the domain's DNS `A`/`AAAA` records (or provider-prescribed `CNAME`) at
the host, attach the domain in the hosting control panel, and enable its
managed TLS certificate. For a VPS, configure the reverse proxy to forward the
domain to the Node API port and terminate HTTPS there. Because the frontend,
API, and uploads use one origin, the site does not need a separate frontend
server. Check `https://your-domain/api/health` after deployment; it returns
`{"status":"ok"}` only when the database is reachable.

The repository does not include DNS credentials or a hosting-provider
configuration, so domain registration, DNS changes, volume provisioning, and
TLS activation must be completed in the selected provider's control panel.
