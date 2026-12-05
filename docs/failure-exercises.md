# Failure injection workbook

For each experiment, record: timestamp, injected fault, user symptom, health endpoint output, relevant API/worker logs, database row/queue state, root cause, recovery action, and time to recover.

## Exercise A — Redis outage
- Baseline: fetch `/api/items` twice. First request should read PostgreSQL; second should report `source: redis`.
- Inject: stop Redis.
- Expected: API catalog endpoint falls back to PostgreSQL; health is degraded.
- Observe: API logs show Redis cache read/write failure. Explain why this is a cache failure rather than a total application outage.

## Exercise B — RabbitMQ outage and dual-write gap
- Inject: stop RabbitMQ, then submit an order.
- Expected: API responds 503 with an order ID; PostgreSQL retains a `PENDING` row.
- Observe: no queue message could be published. Restore RabbitMQ, then reason about why simply retrying the HTTP request can create duplicate orders.
- Improvement task: implement the transactional outbox pattern and a publisher process.

## Exercise C — Worker unavailable
- Keep RabbitMQ up; stop the worker; submit multiple orders.
- Expected: orders remain PENDING and queue depth increases.
- Restart worker; observe queue drain and status transitions.

## Exercise D — PostgreSQL outage
- Stop PostgreSQL and test `/health`, `/api/items`, order creation, and lookup.
- Expected: database-dependent operations return controlled 503 responses. Redis may still contain a catalog cache entry, but the current implementation deliberately checks PostgreSQL after a cache miss.

## Exercise E — Bad configuration
- Change one service URL to an unused port and restart the relevant process.
- Capture the startup error. Identify whether the fault is DNS, TCP connectivity, authentication, or application protocol. Restore the correct URL.
