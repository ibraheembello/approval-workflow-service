# Approval Workflow Service

A service for departmental requests and the reviewers who decide them. A
request is submitted, an authorised reviewer approves it, rejects it, or
returns it for correction, and every step is recorded in a history that cannot
be edited or deleted.

Built with NestJS, TypeScript and PostgreSQL.

---

## Contents

- [What it does](#what-it-does)
- [Quick start](#quick-start)
- [Seeded accounts](#seeded-accounts)
- [API reference](#api-reference)
- [Walkthrough](#walkthrough)
- [Response format](#response-format)
- [Error catalogue](#error-catalogue)
- [Architecture](#architecture)
- [Data model](#data-model)
- [How correctness is protected](#how-correctness-is-protected)
- [Verified behaviour](#verified-behaviour)
- [Testing](#testing)
- [Configuration](#configuration)
- [Operations](#operations)
- [Assumptions](#assumptions)
- [Trade-offs and known limits](#trade-offs-and-known-limits)
- [Deferred work](#deferred-work)
- [AI use disclosure](#ai-use-disclosure)

---

## What it does

A request moves through four states. Approved and rejected are final. Returned
is not: it exists so a reviewer can send something back and the requester can
correct it and try again.

```
                    submit
                       │
                       ▼
                ┌─────────────┐   approve    ┌──────────┐
                │  SUBMITTED  │─────────────▶│ APPROVED │  final
                │             │   reject     ├──────────┤
                │             │─────────────▶│ REJECTED │  final
                └─────────────┘              └──────────┘
                   │       ▲
            return │       │ resubmit
                   ▼       │ (with corrections)
                ┌─────────────┐
                │  RETURNED   │
                └─────────────┘

comment: allowed in any state, including after a decision. Never moves the request.
```

Three roles decide who can do what:

| Role        | Can do                                                             |
| ----------- | ------------------------------------------------------------------ |
| `REQUESTER` | Submit requests, see their own, resubmit their own returned ones   |
| `REVIEWER`  | Everything above, plus decide requests **in their own department** |
| `ADMIN`     | Everything above, plus decide requests in **any** department       |

Two rules apply to everybody, admins included:

- **Nobody decides a request they raised themselves.** An admin approving their
  own request is still nobody reviewing it.
- **Only the original requester can resubmit.** Correction means the requester
  answering the reviewer's objection, and nobody speaks for them in a record
  meant to be attributable.

---

## Quick start

You need Docker and Node 20 or newer. Everything else is installed by pnpm.
The [walkthrough](#walkthrough) further down also uses [jq](https://jqlang.org)
to read JSON responses, which is worth having but is not needed to run the
service.

```bash
# 1. Install dependencies
corepack enable
pnpm install

# 2. Create your environment file
cp .env.example .env

# 3. Start PostgreSQL (development and test databases)
docker compose up -d postgres postgres-test

# 4. Create the schema
pnpm migration:run

# 5. Create the demo accounts
pnpm seed

# 6. Run it
pnpm start:dev
```

The service starts on <http://localhost:3000>.

| Where                               | What                          |
| ----------------------------------- | ----------------------------- |
| <http://localhost:3000/api/v1/docs> | Interactive API documentation |
| <http://localhost:3000/health>      | Health check                  |

> **On database ports.** The containers publish on **15432** and **15433**
> rather than 5432. Developer machines very often already run PostgreSQL, and
> binding a port that is taken looks like it works and then fails later with a
> confusing authentication error against the wrong server. Change
> `DATABASE_PORT` in `.env` if those ports are busy for you.

### Running the API in a container

The usual loop runs the service on your machine against the database
containers. To run everything in Docker instead:

```bash
docker compose --profile app up --build
```

The image builds in two stages so development dependencies never reach the
runtime layer, runs as an unprivileged user, and applies migrations before it
starts serving.

---

## Seeded accounts

`pnpm seed` creates six accounts. They all share the password `ChangeMe123!`,
which is why the script refuses to run when `NODE_ENV` is `production`.

The accounts are chosen so every permission rule can be tried by hand.

| Email                           | Role      | Department | Why it exists                               |
| ------------------------------- | --------- | ---------- | ------------------------------------------- |
| `grace.requester@example.com`   | REQUESTER | FINANCE    | Raises finance requests                     |
| `tunde.requester@example.com`   | REQUESTER | TECHNOLOGY | Cannot see Grace's requests                 |
| `amina.reviewer@example.com`    | REVIEWER  | FINANCE    | Decides finance requests only               |
| `peter.reviewer@example.com`    | REVIEWER  | TECHNOLOGY | Refused on finance requests                 |
| `sade.admin@example.com`        | ADMIN     | OPERATIONS | Decides anywhere, but not her own           |
| `inactive.reviewer@example.com` | REVIEWER  | FINANCE    | Deactivated. Correct password still refused |

The seed is safe to run more than once. Existing accounts are skipped, never
updated or deleted.

---

## API reference

Every endpoint except sign in and health requires a bearer token:

```
Authorization: Bearer <accessToken>
```

| Method | Path                                | Who                   | Purpose                                   |
| ------ | ----------------------------------- | --------------------- | ----------------------------------------- |
| `POST` | `/api/v1/auth/login`                | public                | Exchange email and password for a token   |
| `POST` | `/api/v1/requests`                  | any signed in user    | Submit a request                          |
| `GET`  | `/api/v1/requests`                  | any signed in user    | List requests you may see                 |
| `GET`  | `/api/v1/requests/:id`              | any signed in user    | View one request with its full history    |
| `POST` | `/api/v1/requests/:id/decision`     | REVIEWER, ADMIN       | Approve, reject, or return for correction |
| `POST` | `/api/v1/requests/:id/resubmission` | the requester         | Correct a returned request and resubmit   |
| `POST` | `/api/v1/requests/:id/comments`     | anyone who can see it | Add a note without changing the request   |
| `GET`  | `/health`                           | public                | Liveness and database reachability        |

### Listing

`GET /api/v1/requests` accepts:

| Parameter    | Default | Notes                                                            |
| ------------ | ------- | ---------------------------------------------------------------- |
| `page`       | `1`     |                                                                  |
| `limit`      | `20`    | Maximum 100. A larger value is **rejected**, not quietly reduced |
| `status`     | none    | `SUBMITTED`, `RETURNED`, `APPROVED`, `REJECTED`                  |
| `department` | none    | Narrows results. It can never widen them                         |
| `sortOrder`  | `DESC`  | By submission time                                               |

What you see depends on your role: a requester sees their own requests, a
reviewer additionally sees their department, an admin sees everything. The
`department` filter narrows that set and cannot reach outside it.

### Retry safety

`POST /api/v1/requests` and `POST /api/v1/requests/:id/decision` accept an
optional header:

```
Idempotency-Key: <8 to 200 characters of A-Z a-z 0-9 _ . : ->
```

Send the same key again and you get the original response back, with
`Idempotency-Replayed: true` on it, instead of the operation happening twice.
See [repeat request safety](#4-repeat-request-safety) for what this does and
does not cover.

---

## Walkthrough

The full lifecycle, start to finish. Copy and paste it.

```bash
API=http://localhost:3000/api/v1

# Sign in as the requester, the finance reviewer, and a technology reviewer
GRACE=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"grace.requester@example.com","password":"ChangeMe123!"}' \
  | jq -r .data.accessToken)

AMINA=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"amina.reviewer@example.com","password":"ChangeMe123!"}' \
  | jq -r .data.accessToken)

PETER=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"peter.reviewer@example.com","password":"ChangeMe123!"}' \
  | jq -r .data.accessToken)
```

**1. Grace submits a request.**

```bash
ID=$(curl -s -X POST $API/requests \
  -H "Authorization: Bearer $GRACE" -H 'Content-Type: application/json' \
  -d '{
        "title": "Monitoring subscription for the payments team",
        "description": "Annual subscription covering alerting and uptime checks.",
        "department": "FINANCE",
        "amount": 4500.50
      }' | jq -r .data.id)
```

**2. Peter, a technology reviewer, cannot even see it.**

```bash
curl -s $API/requests/$ID -H "Authorization: Bearer $PETER"
# 404 REQUEST_NOT_FOUND, not 403. See "hiding what you cannot see" below.
```

**3. Amina returns it for correction. A reason is required.**

```bash
curl -s -X POST $API/requests/$ID/decision \
  -H "Authorization: Bearer $AMINA" -H 'Content-Type: application/json' \
  -d '{"outcome":"RETURN","note":"Costs exceed the quarterly budget. Reduce the scope."}'
# status RETURNED, decidedAt still null, version 2
```

**4. Amina cannot decide it again, and cannot resubmit it either.**

```bash
curl -s -X POST $API/requests/$ID/decision \
  -H "Authorization: Bearer $AMINA" -H 'Content-Type: application/json' \
  -d '{"outcome":"APPROVE"}'
# 422 REQUEST_INVALID_TRANSITION

curl -s -X POST $API/requests/$ID/resubmission \
  -H "Authorization: Bearer $AMINA" -H 'Content-Type: application/json' -d '{}'
# 403 REQUEST_NOT_OWNER
```

**5. Grace corrects it and puts it back into review.**

```bash
curl -s -X POST $API/requests/$ID/resubmission \
  -H "Authorization: Bearer $GRACE" -H 'Content-Type: application/json' \
  -d '{"title":"Reduced monitoring subscription","amount":3200,"note":"Cut to two environments."}'
# status SUBMITTED, title and amount updated, version 3
```

**6. Amina approves it. A reason is optional here.**

```bash
curl -s -X POST $API/requests/$ID/decision \
  -H "Authorization: Bearer $AMINA" -H 'Content-Type: application/json' \
  -d '{"outcome":"APPROVE"}'
# status APPROVED, decidedAt set
```

**7. A comment after the decision is allowed and changes nothing.**

```bash
curl -s -X POST $API/requests/$ID/comments \
  -H "Authorization: Bearer $GRACE" -H 'Content-Type: application/json' \
  -d '{"note":"Invoice received, thank you."}'
```

**8. The history reads exactly as it happened.**

```bash
curl -s $API/requests/$ID -H "Authorization: Bearer $AMINA" \
  | jq -r '.data.activities[] | "\(.type)  \(.actor.fullName)  \(.fromStatus // "-") -> \(.toStatus // "-")  \(.note // "")"'
```

```
SUBMITTED    Grace Adeyemi   - -> SUBMITTED
RETURNED     Amina Yusuf     SUBMITTED -> RETURNED    Costs exceed the quarterly budget. Reduce the scope.
RESUBMITTED  Grace Adeyemi   RETURNED -> SUBMITTED    Cut to two environments.
APPROVED     Amina Yusuf     SUBMITTED -> APPROVED
COMMENTED    Grace Adeyemi   - -> -                   Invoice received, thank you.
```

---

## Response format

Every success has the same shape, so a client can parse any endpoint the same
way.

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Request retrieved.",
  "data": { "...": "..." },
  "requestId": "3f1c8d2e-4b5a-4c6d-8e9f-0a1b2c3d4e5f"
}
```

Lists add pagination in `meta`:

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Operation completed successfully.",
  "data": ["..."],
  "meta": { "page": 1, "limit": 20, "total": 45, "totalPages": 3 },
  "requestId": "..."
}
```

Every failure has the same shape too:

```json
{
  "success": false,
  "statusCode": 422,
  "code": "REQUEST_INVALID_TRANSITION",
  "message": "This request is APPROVED and cannot move to REJECTED. It has reached a final state and cannot change again.",
  "requestId": "01J9F2K7QW8H3N4M5P6R7S8T9V",
  "timestamp": "2026-08-09T10:14:22.913Z",
  "path": "/api/v1/requests/.../decision"
}
```

Validation failures add a `details` array naming each field.

**Branch on `code`, never on `message`.** Messages get reworded. Codes do not.

---

## Error catalogue

| Code                              | Status | Meaning                                                                   | What to do                                                    |
| --------------------------------- | ------ | ------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `VALIDATION_FAILED`               | 400    | A field is missing, malformed, or not allowed                             | Read `details` and fix the request                            |
| `AUTH_TOKEN_MISSING`              | 401    | No bearer token                                                           | Send `Authorization: Bearer <token>`                          |
| `AUTH_TOKEN_INVALID`              | 401    | Expired, malformed, wrongly signed, or naming a user who no longer exists | Sign in again                                                 |
| `AUTH_INVALID_CREDENTIALS`        | 401    | Email or password is wrong                                                | Check both. The response is deliberately identical either way |
| `AUTH_ACCOUNT_INACTIVE`           | 403    | The account is deactivated                                                | Contact an administrator                                      |
| `AUTH_INSUFFICIENT_ROLE`          | 403    | Your role never performs this action                                      | A reviewer or admin has to do it                              |
| `REQUEST_NOT_FOUND`               | 404    | No such request, **or** it belongs to a department you cannot see         | Check the id, or ask someone who can see it                   |
| `REQUEST_DECISION_NOT_PERMITTED`  | 403    | Your role does not decide requests                                        |                                                               |
| `REQUEST_DIFFERENT_DEPARTMENT`    | 403    | A reviewer acting outside their department                                |                                                               |
| `REQUEST_SELF_DECISION`           | 403    | You raised this request                                                   | Someone else has to decide it                                 |
| `REQUEST_NOT_OWNER`               | 403    | Only the original requester may resubmit                                  |                                                               |
| `REQUEST_INVALID_TRANSITION`      | 422    | The request is not in a state this action applies to                      | Re-read the request. The message names what is possible now   |
| `IDEMPOTENCY_KEY_INVALID`         | 400    | The key is malformed                                                      | 8 to 200 characters of `A-Z a-z 0-9 _ . : -`                  |
| `IDEMPOTENCY_KEY_REUSED`          | 409    | That key was used for a different request                                 | Use a new key for a new operation                             |
| `IDEMPOTENCY_REQUEST_IN_PROGRESS` | 409    | The first request with this key is still running                          | Retry shortly                                                 |
| `RATE_LIMIT_EXCEEDED`             | 429    | Too many requests                                                         | Slow down                                                     |
| `HEALTH_DATABASE_UNAVAILABLE`     | 503    | The service is up but cannot reach its database                           | Check the database                                            |
| `INTERNAL_ERROR`                  | 500    | Something unhandled                                                       | Quote the `requestId` when reporting it                       |

### Hiding what you cannot see

A request that does not exist and one belonging to another department both
return the same `404 REQUEST_NOT_FOUND`. A `403` on an invisible request would
confirm the id is real, which is enough to map out another department's
requests by trying ids. Once you can already see a request, refusals become
`403` and say exactly which rule stopped you.

---

## Architecture

### Layers

```
 HTTP        controllers/     thin. shape in, shape out, no rules
   │
   ▼
 rules       domain/          pure functions. no framework, no database
   │                          the state machine and the permission policy
   ▼
 orchestration services/      transactions, policy checks, history writes
   │
   ▼
 data        actions/         every query lives here. services never touch a repository
   │
   ▼
 PostgreSQL                   constraints and a trigger holding the same rules
```

The domain layer is the part worth pointing at. `request-state-machine.ts` and
`decision-policy.ts` are plain functions over plain data with no dependencies
at all, so every rule can be read on its own and tested with no mocks. That is
where most of the test value is: 85 tests covering all 16 ordered state pairs
and every role against every department, running in milliseconds.

### Module layout

```
src/
├── bootstrap.ts              global config shared by main.ts and the test suite
├── common/                   cross cutting only, seven files, all in use
│   ├── decorators/           @CurrentUser, @Roles, @Public
│   ├── filters/              one exception filter for every error
│   ├── guards/               authentication, roles, rate limiting
│   └── interceptors/         one response shape for every success
├── config/                   the only place that reads process.env
├── constants/                every user facing string
├── database/                 migrations and seeds
└── modules/
    ├── auth/                 sign in, tokens, password hashing
    ├── users/                user records and lookups
    ├── requests/             the workflow
    ├── idempotency/          retry safety
    └── health/               liveness and database reachability
```

### One path for every change

Deciding, returning, resubmitting and commenting all go through a single
private method, `executeRequestCommand`. In one transaction it:

1. locks the request row
2. confirms the caller may see it
3. confirms the caller may perform this particular action
4. confirms the state machine allows the move
5. applies the change
6. appends exactly one history entry

Writing that once rather than four times is the point. The dangerous
duplication was never the typing, it was that one path could forget the lock or
the history entry and leave a hole in the audit trail. Now there is no other
way to change a request.

---

## Data model

```
┌─────────────────┐          ┌──────────────────────┐
│     users       │          │      requests        │
├─────────────────┤          ├──────────────────────┤
│ id              │◀────────┐│ id                   │
│ email    unique │         ││ title                │
│ full_name       │         ││ description          │
│ password_hash   │         ││ department           │
│ role            │         ││ amount     numeric   │
│ department      │         └┤ requester_id         │
│ is_active       │          │ status               │
└─────────────────┘          │ version              │
        ▲                    │ decided_at           │
        │                    └──────────────────────┘
        │                                ▲
        │                                │
        │           ┌────────────────────┴─────────┐
        └───────────┤     request_activities       │
                    ├──────────────────────────────┤
                    │ id                           │
                    │ request_id                   │   APPEND ONLY
                    │ actor_id                     │   no UPDATE
                    │ type                         │   no DELETE
                    │ from_status / to_status      │   enforced by a trigger
                    │ note                         │
                    │ created_at                   │
                    └──────────────────────────────┘

┌──────────────────────────────┐
│    idempotency_records       │
├──────────────────────────────┤
│ (user_id, key)  unique       │
│ endpoint                     │
│ request_fingerprint          │
│ status, response_body        │
└──────────────────────────────┘
```

### Constraints that hold rules, not just types

Every one of these is also enforced in the application. They exist in the
database as well so the rule survives a bug in the service, a script run by
hand, or anyone at a `psql` prompt.

| Constraint                                       | What it prevents                                                |
| ------------------------------------------------ | --------------------------------------------------------------- |
| `trg_request_activities_append_only`             | History being edited or deleted                                 |
| `chk_requests_decided_at_matches_status`         | A request claiming to be approved with no record of when        |
| `chk_request_activities_transition_matches_type` | A comment carrying a state change, or a decision recording none |
| `chk_users_email_lowercase`                      | Two accounts differing only by capitalisation                   |
| `chk_requests_amount_non_negative`               | Negative amounts                                                |
| `chk_idempotency_records_completed_state`        | A finished record with nothing to replay                        |

### Indexes

Six, each serving a named query and nothing speculative.

| Index                                         | Query it serves                                      |
| --------------------------------------------- | ---------------------------------------------------- |
| `requests (department, status, created_at)`   | The reviewer queue. The hottest query in the service |
| `requests (requester_id, created_at)`         | A requester listing their own                        |
| `request_activities (request_id, created_at)` | Reading one request's history                        |
| `users (email)` unique                        | Sign in, and uniqueness                              |
| `idempotency_records (user_id, key)` unique   | Claiming a key. This index _is_ the mechanism        |
| `idempotency_records (created_at)`            | The hourly retention sweep, which deletes by age     |

---

## How correctness is protected

Four mechanisms, each answering a different failure.

### 1. The state machine

Every legal move is listed explicitly, so adding a state without deciding how
it connects is a visible omission rather than an accidental dead end. Lookups
are defensive, because the current status comes from the database and a value
this build does not recognise reads as "no moves allowed" rather than throwing.

### 2. The permission policy

Roles alone cannot answer whether an action is allowed. It also depends on the
department and on who raised the request. The route guard is the coarse filter
("is this the kind of user who ever does this"), and the policy answers the
specific question with the request in hand. Both have to pass.

### 3. Row locking

A decision takes a `SELECT ... FOR UPDATE` lock on the request row and holds it
until the transaction commits. Two decisions arriving at the same instant do
not both read `SUBMITTED`: the second waits, sees the first already applied,
and the state machine rejects it.

This is tested, not assumed. Six approvals fired at one request simultaneously:

```
statuses: 200 422 422 422 422 422
final status:      APPROVED
version:           2      (one increment)
decision entries:  1      (exactly one)
```

An approval, a rejection and a return sent together produce one winner, and the
stored state always matches the single entry in the history.

### 4. Repeat request safety

The lock stops two decisions from both being applied. It cannot help a reviewer
whose connection dropped **after** the decision succeeded: that client retries,
finds the request already decided, and gets a `422` it has no way to tell apart
from a real refusal.

So `Idempotency-Key` covers that second case. The two together:

| Failure                                    | Caught by                | Result                                        |
| ------------------------------------------ | ------------------------ | --------------------------------------------- |
| Double clicked button (two different keys) | State machine + row lock | Second attempt gets `422`                     |
| Network retry (same key)                   | Idempotency record       | Original `200` replayed                       |
| Two identical requests at once (same key)  | Unique index             | One runs, the other gets `409`, retry shortly |
| Key reused for a different request         | Request fingerprint      | `409`, refused rather than replayed           |
| Request that failed                        | Claim released           | A retry is free to run                        |

The fingerprint covers the **path parameters** as well as the body. Two
decisions on two different requests are the same method, the same route and the
same body, differing only by the id in the path. Fingerprinting the body alone
let one request's key replay its answer for another, so a caller was told a
request had been approved while it sat untouched. There is a regression test
for exactly that.

### 5. The append only history

`request_activities` refuses `UPDATE` and `DELETE` through a database trigger.
Tests attack the table directly with SQL, bypassing the application, because
that is the threat the trigger answers. One test checks the trigger is
installed at all: without it, every other test in that file would pass by
accident if a migration dropped it, since a table with no trigger simply allows
the writes.

---

## Verified behaviour

Every image below is a real capture from a running service, not an
illustration. They were taken against a freshly migrated and seeded database
and can be reproduced with the commands shown in them.

### The API surface

All eight endpoints. The padlocks mark the routes that require a token, which
is every route except sign in and health.

![Swagger UI showing the eight endpoints](docs/images/swagger-overview.png)

### Approving a request

A reviewer approves an open request. The response carries the updated request,
its new version, the decision time, and the full history.

![Swagger UI approving a request, 200](docs/images/swagger-approve-200.png)

### The same call again

The state machine refuses it. The message names the current state and what is
possible from it, and the `requestId` in the body matches the `x-request-id`
header, which is how an operator ties a user's report to a log line.

![Swagger UI refusing a second decision, 422](docs/images/swagger-approve-422.png)

### The append only history

Reading a decided request returns every step it went through, oldest first.

![Swagger UI showing a request and its full history](docs/images/swagger-history.png)

### The whole workflow over HTTP

Submitted, hidden from another department's reviewer, returned for correction,
refused a second decision, refused a resubmission by the wrong person,
corrected by its owner, approved, then commented on after the decision.

![The full workflow run with curl](docs/images/walkthrough.png)

### Six approvals at the same instant

The row lock in action. One call succeeds, five are refused, the version moves
once, and exactly one decision is recorded.

![Six simultaneous approvals, one winner](docs/images/concurrency.png)

### The database refusing invalid writes

These statements bypass the API entirely and go straight at the tables, which
is the threat the trigger and the check constraints exist to answer.

![The database refusing tampering](docs/images/database-guarantees.png)

### Migrations and seed

![Migrations and seed output](docs/images/migrations.png)

### Format, lint, build and unit tests

![Format, lint, build and unit tests all passing](docs/images/gates.png)

### Integration tests against a real PostgreSQL

![Ninety integration tests passing](docs/images/e2e.png)

---

## Testing

```bash
pnpm test          # unit tests
pnpm test:cov      # unit tests with coverage thresholds enforced
pnpm test:e2e      # integration tests against a real PostgreSQL
pnpm test:all      # both
```

`pnpm test:e2e` needs the test database running:

```bash
docker compose up -d postgres-test
```

**327 tests.** 237 unit, 90 integration.

| Layer       | What it covers                              | Notes                                                               |
| ----------- | ------------------------------------------- | ------------------------------------------------------------------- |
| Domain      | State machine, permission policy            | Zero mocks. All 16 state pairs, every role against every department |
| Service     | Orchestration, rollback, connection release | Mocked data access                                                  |
| Integration | The whole service over HTTP                 | Real database, real migrations                                      |

The integration suite runs against the schema the **migrations** produce, not
one generated from the entities. The trigger, the check constraints and the
indexes exist only in the migrations, and a generated schema would quietly test
a database with none of the guarantees the real one has.

Its database stores data in memory and is discarded with its container, so
every run starts from an empty schema and can never touch development data.

Coverage thresholds are scoped to where the logic lives (100% on the domain,
95% on services, 85% on guards) rather than set as one global number, which
would average real coverage together with framework wiring and mean very
little.

---

## Configuration

Every variable is validated at startup. A missing password or a malformed port
stops the process immediately with every problem listed at once, instead of
surfacing later as a confusing runtime failure.

`process.env` is read in exactly one function. Everything else takes settings
from `ConfigService`.

| Variable                             | Default            | Notes                                    |
| ------------------------------------ | ------------------ | ---------------------------------------- |
| `NODE_ENV`                           | `development`      | `development`, `test` or `production`    |
| `PORT`                               | `3000`             |                                          |
| `API_PREFIX`                         | `api/v1`           | Applies to everything except `/health`   |
| `LOG_LEVEL`                          | `info`             | `fatal` to `trace`                       |
| `CORS_ORIGINS`                       | empty              | Empty means **no** cross origin access   |
| `DATABASE_*`                         | see `.env.example` | Host, port, user, password, name         |
| `JWT_SECRET`                         | **required**       | Minimum 32 characters. No default        |
| `JWT_EXPIRES_IN`                     | `1h`               | `30s`, `15m`, `1h`, `7d`                 |
| `SEED_PASSWORD`                      | `ChangeMe123!`     | Seeding refuses to run in production     |
| `IDEMPOTENCY_RETENTION_HOURS`        | `24`               | Records older than this are swept hourly |
| `THROTTLE_ENABLED`                   | `true`             | Only the literal `false` disables it     |
| `THROTTLE_TTL_MS` / `THROTTLE_LIMIT` | `60000` / `100`    | The general limit                        |

Sign in carries its own, far tighter limit of 5 attempts per minute. It is
fixed in the route rather than configurable, because it is a security control
rather than a capacity setting.

### Secure defaults

- Every route requires a token unless it is explicitly marked public, so a new
  endpoint whose author forgets about access ends up closed rather than open.
- Unknown fields in a request body are **rejected**, not ignored. Silently
  dropping them hides client bugs.
- Cross origin access is denied unless an allow list is configured.
- API documentation is not served in production.
- Password hashes are excluded from queries by default and never leave the
  service.
- `helmet` sets the standard security headers.
- Install scripts are denied by default in `pnpm-workspace.yaml`. Each
  exception is a reviewed decision.
- A 5xx tells the client nothing about internals. The real cause goes to the
  log against the request id.

---

## Operations

### Health

`GET /health` reports whether the service can do useful work, not merely
whether the process is running. It returns `503` when the database is
unreachable, because a service that cannot reach its database is up but
useless, and an orchestrator needs to tell those apart.

It sits outside the versioned prefix and is never rate limited. Monitoring that
stops working under load is worse than no monitoring.

### Diagnosing a failed request

Every request carries a correlation id. It appears on **every log line** for
that request, in the response body as `requestId`, and in the `x-request-id`
response header.

So the whole procedure is:

1. The user quotes the `requestId` from the error they saw.
2. You search the logs for it.

```bash
docker compose logs api | grep "01J9F2K7QW8H3N4M5P6R7S8T9V"
```

You get the request line, the failure with its cause and stack, and the
response. If a caller supplies its own `x-request-id`, that value is kept, so a
trace started at a gateway survives into these logs.

Logs are newline delimited JSON in production and human readable in
development. `authorization` and `cookie` headers are stripped. Health checks
are not access logged, because polling them buries the lines that matter.

### Consistency choices

- Every change to a request happens in **one transaction**. A state change and
  its history entry commit together or not at all.
- The transaction contains database work and nothing else. The row lock is held
  until commit, so anything slow inside it is time other decisions spend
  waiting.
- Permissions are read from the database on **every request**, never from token
  claims. That costs one primary key lookup, and in exchange deactivating a
  user or moving their department takes effect on the very next request rather
  than whenever their token expires.
- Reads are not locked. A list can be a moment out of date; a decision cannot.

---

## Assumptions

Documented because the brief left them open.

1. **No draft state.** The brief's verb is submit, so a request exists only
   once it has been put forward.
2. **Returned requests can be corrected and resubmitted.** Otherwise "return
   for correction" would be a rejection with a nicer name.
3. **Decisions are final.** A decision that could be revisited is not a
   decision.
4. **Comments are allowed in any state**, including after a decision, and never
   move the request. Later notes are often the most useful part of an audit
   trail.
5. **Departments are a fixed list.** The permission rules compare departments
   directly, and a fixed list makes those comparisons total and exhaustively
   testable.
6. **A resubmission cannot change the department.** Moving it would take the
   request away from the reviewer handling it and hand it to people who have
   not seen the history.
7. **All amounts are one currency.** No currency field, no conversion.
8. **Accounts are seeded, not registered.** The brief asks for a reviewer
   permission model, not a user management system.
9. **A reason is required to reject or return, optional to approve.** Someone
   told no is owed an explanation; someone told yes is not.

---

## Trade-offs and known limits

**Pessimistic locking over optimistic.** `SELECT ... FOR UPDATE` serialises
decisions on the same request. Under heavy contention on one request that
queues callers. Optimistic locking would fail fast and make the client retry.
Decisions are rare, human paced events, and a caller waiting briefly is better
than one that has to handle a retry loop. The `version` field is returned so
clients can still detect that a request moved under them.

**Offset pagination over keyset.** Deep offsets scan and skip, and pages can
shift under concurrent inserts. Neither bites until roughly six figures of
rows. Keyset pagination is the documented next step, and it would change the
response contract.

**Enum types in PostgreSQL.** Strongly typed and self documenting, at the cost
of needing an `ALTER TYPE` migration to add a value. Acceptable for a fixed
vocabulary.

**A trigger blocks `UPDATE` and `DELETE`, but not `TRUNCATE`,** which bypasses
row level triggers entirely. The correct production control is not granting
`TRUNCATE` on that table to the application role. It is left possible on purpose
so the integration suite can reset between tests.

**The retention sweep runs on every instance.** Harmless, because the delete is
by age and a second instance simply finds nothing left. A leader election would
be machinery with no problem to solve.

**Idempotency records live in the same database as the requests.** An external
store could not take part in the same transaction, which would open a window
where the decision commits and the record does not.

**No caching anywhere.** Deliberate. Request reads are single indexed lookups,
and a cache over request state would need invalidating on every decision, which
is where cache bugs come from.

**Two startup warnings.** Nest prints `Unsupported route path: "/api/v1/*"`
twice. It comes from `setGlobalPrefix`, not from anything configured here. Nest
auto-converts the pattern and every route resolves correctly. The only way to
remove it is to drop the global prefix and repeat `api/v1` in every controller,
which is worse.

**Pinned major versions.** Fresh installs resolve TypeScript 7, ESLint 10 and
TypeORM 1.x. This project holds TypeScript at 5.9, ESLint at 9 and TypeORM at
0.3, which are the versions the NestJS 11 ecosystem targets. `argon2` was the
first choice for password hashing and was dropped after its native binding
segfaulted on Node 23; scrypt from Node's standard library replaced it, with no
native build and no install script.

---

## Deferred work

Deliberately not built, and why.

| Deferred                                             | Reason                                                                     |
| ---------------------------------------------------- | -------------------------------------------------------------------------- |
| Withdrawing or cancelling a request                  | Not in the brief. One extra state and two transitions                      |
| Multi step or multi approver chains                  | A much larger domain than the brief describes                              |
| Reviewer reassignment or delegation                  | Not required to demonstrate the permission model                           |
| SLA timers and auto expiry on stale requests         | Needs a scheduling story of its own                                        |
| Registration, password reset, refresh token rotation | The brief asks for a permission model, not user management                 |
| Attachments on requests                              | Storage, scanning and access control are a project in themselves           |
| Notifications on decisions                           | Needs a delivery channel and a retry story                                 |
| A human readable reference like `REQ-2026-0001`      | Needs a sequence and a uniqueness story                                    |
| Keyset pagination                                    | Not needed at this data volume, and it changes the contract                |
| Activity history pagination                          | Capped rather than paginated. A request has tens of entries, not thousands |
| Caching                                              | Premature. See the trade-offs above                                        |

---

## AI use disclosure

The assessment permits AI assistance and asks that material use be disclosed.

An AI coding assistant was used throughout this build: for scaffolding, writing
implementation code and tests, and reviewing the work in progress.

The engineering decisions were mine. Before any code was written I worked
through a structured review of the architecture, code quality, testing and
performance, and chose each option deliberately: the state model, how the
history is stored and protected, where the permission rules live, the locking
strategy, the approach to repeat request safety, the indexing plan, and what to
leave out. Those choices are recorded in the commit history and explained
throughout this README.

Every claim here was verified by running it. The concurrency results, the
constraint violations, the append only refusals and the retry behaviour are all
covered by tests in this repository, and can be reproduced with `pnpm test:all`.

---

## Licence

MIT. See [LICENSE](LICENSE).
