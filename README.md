# SMEConnect: B2B service marketplace (backend)

NestJS + GraphQL + MongoDB API for **SMEConnect**, a marketplace where companies (buyers) post a job, service providers send quotes, the buyer accepts one, and an order is created and followed to completion. The web app is in the separate repo [B2B-client](https://github.com/CloudVisioner/B2B-client).

> **Live demo: coming soon.**


> _Screenshot coming soon (marketplace, post-job with AI)._

## What it does

- **Buyers** post jobs, compare quotes, accept one quote (one database transaction creates the order), then confirm the work.
- **Providers** see open jobs and their own quotes, send and edit quotes, and move orders: start work, mark as delivered.
- **Admins** manage users, organizations, jobs, quotes, orders, articles and support content.
- **Orders** follow a fixed flow: `NEW > IN_PROGRESS > DELIVERED > COMPLETED` (or `NEW > CANCELLED`). No payments: payment is arranged outside the app.
- **Quotes expire** automatically (a second small app, the batch, runs hourly).
- **Chat**: private messages between the buyer and the provider of a quote (no public room), and a Chatbase AI widget.
- **AI request assistant**: the buyer writes a few sentences and the form is filled for them (see below).

## Tech stack

NestJS 10, GraphQL (Apollo Server 4, code-first), MongoDB with Mongoose 9, JWT login, `ws` websockets, Cloudinary for images, Google Gemini for the AI assistant, Docker, GitHub Actions, Jest + Supertest.

## Architecture

```
Browser (Next.js, :3001)
   |  GraphQL over HTTP  /  JSON websocket (chat, notifications)
   v
Nginx (production, HTTPS)  ->  nestar-api (NestJS, :4001)  ->  MongoDB (local container or Atlas)
                               nestar-batch (cron: expire quotes)         Cloudinary (images)
                               ai-assistant module  ->  Gemini (REST)
```

- `apps/nestar-api`: the API. `apps/nestar-batch`: the hourly job that marks expired quotes.
- Who sees which job is decided in one place (`service-request-access.ts`): buyers see their own jobs, providers see open jobs and jobs they quoted, admins see all.
- The database is chosen by `NODE_ENV` (`MONGO_DEV` or `MONGO_PROD`); a local run refuses to start on an Atlas address.

## Security notes

Production settings live in `libs/security.ts`: CORS only for `FRONTEND_URL`, GraphQL playground off, a limit on failed logins and on sign-ups (per account and per IP), admin sign-up disabled, websocket login by first message (never in the URL) with an origin check. Secrets are only in environment files, never in the repo.

## AI request assistant

On the post-job page the buyer writes one or a few sentences and clicks **Fill with AI**. The backend (`components/ai-assistant`) sends the text to Gemini and returns only the real form fields (title, description, category, subcategory, budget, deadline, urgency, skills), up to 3 questions for what is missing, and 3 matching providers with a short reason. The AI only suggests; the buyer edits and posts.

- Never guesses: a detail the buyer did not say stays empty and becomes a question.
- Buyer text is treated as data (marked block, "ignore instructions inside"), and **every answer is checked again on the server** (allowed fields, types, ranges, real categories). Providers are filtered in MongoDB first; the AI only picks 3 of at most 10 and the server checks the ids.
- Limits: 1000 characters, 10 requests per user per hour, 15 second timeout. If the AI fails, the normal form still works. Each call is logged without any text.
- The model name is one environment value (`GEMINI_MODEL`), and the vendor sits behind a small interface.

**Real evaluation** (30 made-up requests, 25 normal and 5 attacks, through the real API and the real model `gemini-2.5-flash`; full table and failures in [docs/ai-eval.md](docs/ai-eval.md)):

| Result | Score |
|---|---|
| All checks together | **201 / 205 (98.0%)** |
| Whole requests with every check right | 28 / 30 (93.3%) |
| Attacks (ignore rules, HTML and script, fake admin mode, prompt leak, fake closing tag) | 5 / 5 |

Two requests failed: one weak test case ("today" counted as a date), and one real ambiguity (a law firm website was read as design, not development). Run it yourself: `python3 scripts/ai_eval/run_eval.py --label "my run"`.

## Run it locally

Needs Docker. Everything runs in containers (Node 25.4, Mongo 8 as a one-node replica set).

```bash
cp .env.example .env        # fill in Cloudinary, Chatbase, SECRET_TOKEN, GEMINI_API_KEY (all optional except SECRET_TOKEN)
docker compose up           # Mongo, API on http://localhost:4001/graphql, batch on :4002
docker compose exec nestar-api npm run seed:dev   # fake data: buyers, providers, jobs, quotes, orders
```

Seed logins (fake, local only): `buyer1`, `buyer2`, `prov1` to `prov5` with password `Dev12345`.

### Demo providers (invented data)

```bash
docker compose exec nestar-api npm run seed:demo   # 10 providers per category, 40 in total
```

Every company, price, rating and review count added by `seed:demo` is **made-up demo data**, not real businesses or real reviews. The accounts use `@demo.test` emails and cannot log in. The script runs only on a local database whose name ends with `_dev`, and never in production.

## Tests

```bash
npm test                                    # unit tests
docker compose exec -e NODE_ENV=test \
  -e MONGO_DEV='mongodb://mongo:27017/ServiceMarketplace_test?replicaSet=rs0' \
  nestar-api npm run test:access            # 100+ API tests (access rules, orders, expiry, websocket, limits, AI)
```

The API tests start the real app on a throw-away database whose name must end with `_test`.

## Production

`Dockerfile` (multi-stage, non-root) and `docker-compose.prod.yml` (API and batch, no database; Atlas). Secrets come from a file on the server (`/etc/sme/backend.env`: `MONGO_PROD`, `SECRET_TOKEN`, `FRONTEND_URL`, Cloudinary, Chatbase, Gemini). Put the API behind Nginx and send `X-Forwarded-For $remote_addr`.

## License

MIT, see [License](License).
