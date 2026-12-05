# OpsLab — build-it-yourself distributed application

A small order-management application deliberately built from source for infrastructure and failure-injection practice. It is **not** a prebuilt demo stack. The first milestone runs directly on a Linux VM without Docker or Kubernetes.

## Architecture

```text
Browser
  | HTTP :5173 (Vite dev server)
  v
React frontend  -- HTTP :4000 --> Node/Express API
                                      |-- PostgreSQL :5432 (orders, items)
                                      |-- Redis :6379 (catalog cache, health)
                                      `-- RabbitMQ :5672 (order.created queue)
                                                   ^
                                                   | consume
                                            Node worker
```

The API creates an order in PostgreSQL, then publishes `order.created` to RabbitMQ. A worker consumes the message and changes the order status to `PROCESSING`, then `COMPLETED`. Redis caches the item catalog. The API exposes dependency health for troubleshooting.

## Stack

- Frontend: React + Vite
- API: Node.js + Express
- Database: PostgreSQL
- Cache: Redis
- Message broker: RabbitMQ
- Worker: Node.js + `amqplib`

## 1. Install prerequisites (Ubuntu/Debian VM)

Install Node.js 20+ and npm, PostgreSQL, Redis, and RabbitMQ using your distribution's supported packages. Start and enable the services with systemd. For RabbitMQ, enable the management plugin:

```bash
sudo rabbitmq-plugins enable rabbitmq_management
```

Management UI: `http://<vm-ip>:15672` (default local development login is typically `guest`/`guest`; do not expose this account to an untrusted network).

Create the database and role:

```bash
sudo -u postgres psql
```

```sql
CREATE USER opslab WITH PASSWORD 'change-this-password';
CREATE DATABASE opslab OWNER opslab;
\q
```

## 2. Configure and start the API

```bash
cd backend
cp .env.example .env
# Edit .env and set a strong local password.
npm install
npm run db:migrate
npm run dev
```

API listens on `http://localhost:4000`.

## 3. Start the worker (second terminal)

```bash
cd worker
cp .env.example .env
# Keep the same RabbitMQ URL as the backend.
npm install
npm run dev
```

## 4. Start the frontend (third terminal)

```bash
cd frontend
npm install
npm run dev -- --host 0.0.0.0
```

Open `http://<vm-ip>:5173`. Allow inbound ports only from your own IP while practising. The API is configured for the Vite development origin; update `CORS_ORIGIN` if you change it.

## Useful API endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | API + PostgreSQL + Redis + RabbitMQ checks |
| GET | `/api/items` | Read item catalog (Redis cache) |
| POST | `/api/orders` | Create an order and publish a message |
| GET | `/api/orders/:id` | Read order state |

Example:

```bash
curl http://localhost:4000/health
curl http://localhost:4000/api/items
curl -X POST http://localhost:4000/api/orders \
  -H 'Content-Type: application/json' \
  -d '{"customerName":"Lab User","itemId":1,"quantity":2}'
```

## Lab sequence — do not skip the baseline

1. Run all five components and place an order. Confirm it reaches `COMPLETED`.
2. Stop Redis: `sudo systemctl stop redis-server` (service may be named `redis`). Reload catalog; observe cache fallback and health degradation.
3. Start Redis, then stop RabbitMQ: `sudo systemctl stop rabbitmq-server`. Submit an order; the API should return an error after the DB write. Inspect the resulting `PENDING` record. This deliberate publish-after-commit design exposes a real consistency gap; later improve it with the transactional outbox pattern.
4. Restore RabbitMQ and restart API/worker. Inspect queue depth and message delivery in the management UI.
5. Stop PostgreSQL and inspect API health and request behaviour.
6. Kill the worker while leaving RabbitMQ running. Submit orders and observe queue depth rise. Restart worker and watch messages drain.
7. Break a connection string / port deliberately, capture logs, identify the failing dependency, restore it, and verify recovery.

**Safety:** use disposable lab data. Do not expose PostgreSQL, Redis, or RabbitMQ ports publicly. Do not use production credentials or production systems for failure injection.

## Known deliberate limitations (future exercises)

- No authentication or payment handling.
- API writes the order before publishing; a broker outage can leave a `PENDING` order. This is an intentional reliability exercise, not a production pattern.
- The worker is at-least-once; the status update is idempotent for this simple example, but real side effects need idempotency keys.
- No containers, Kubernetes, CI/CD, TLS, dashboards, or distributed tracing in milestone 1. Add those only after you can explain the application and diagnose its failures.
