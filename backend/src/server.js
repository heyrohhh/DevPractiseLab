import dotenv from 'dotenv';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import pg from 'pg';
import { createClient } from 'redis';
import amqp from 'amqplib';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({
  path: path.resolve(__dirname, '../.env')
});
const app = express();
const port = Number(process.env.PORT || 4000);
if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is missing');
}

const dbUrl = new URL(process.env.DATABASE_URL);

if (!dbUrl.password) {
  throw new Error('PostgreSQL password is missing from DATABASE_URL');
}

console.log('[postgres] Configuration loaded:', {
  host: dbUrl.hostname,
  port: dbUrl.port,
  database: dbUrl.pathname,
  username: dbUrl.username,
  passwordPresent: Boolean(dbUrl.password)
});
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 3000 });
const redis = createClient({ url: process.env.REDIS_URL });
redis.on('error', (err) => console.error('[redis] client error:', err.message));
let rabbitConnection;
let rabbitChannel;

app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:5173' }));
app.use(express.json({ limit: '32kb' }));
app.use((req, _res, next) => {
  req.requestId = randomUUID();
  console.log(JSON.stringify({ level: 'info', event: 'http_request', requestId: req.requestId, method: req.method, path: req.path }));
  next();
});

async function connectDependencies() {
  await redis.connect();
  rabbitConnection = await amqp.connect(process.env.RABBITMQ_URL);
  rabbitChannel = await rabbitConnection.createConfirmChannel();
  await rabbitChannel.assertQueue('order.created', { durable: true });
}

app.get('/health', async (_req, res) => {
  const checks = {};
  try { await pool.query('SELECT 1'); checks.postgres = 'up'; } catch (e) { checks.postgres = `down: ${e.message}`; }
  try { await redis.ping(); checks.redis = 'up'; } catch (e) { checks.redis = `down: ${e.message}`; }
  try { await rabbitChannel.checkQueue('order.created'); checks.rabbitmq = 'up'; } catch (e) { checks.rabbitmq = `down: ${e.message}`; }
  const healthy = Object.values(checks).every(v => v === 'up');
  res.status(healthy ? 200 : 503).json({ status: healthy ? 'healthy' : 'degraded', checks, time: new Date().toISOString() });
});

app.get('/api/items', async (_req, res) => {
  try {
    const cached = await redis.get('catalog:v1');
    if (cached) return res.json({ source: 'redis', items: JSON.parse(cached) });
  } catch (error) {
    console.warn('[cache] Redis read failed; falling back to PostgreSQL:', error.message);
  }
  try {
    const { rows } = await pool.query('SELECT id, name, price, stock FROM items ORDER BY id');
    try { await redis.setEx('catalog:v1', 30, JSON.stringify(rows)); } catch (error) {
      console.warn('[cache] Redis write failed:', error.message);
    }
    res.json({ source: 'postgres', items: rows });
  } catch (error) {
    console.error('[postgres] catalog query failed:', error.message);
    res.status(503).json({ error: 'Catalog database unavailable' });
  }
});

app.post('/api/orders', async (req, res) => {
  const { customerName, itemId, quantity } = req.body ?? {};
  if (typeof customerName !== 'string' || !customerName.trim() || !Number.isInteger(Number(itemId)) || !Number.isInteger(Number(quantity)) || Number(quantity) < 1 || Number(quantity) > 20) {
    return res.status(400).json({ error: 'customerName, valid itemId and quantity (1–20) are required' });
  }
  let order;
  try {
    const result = await pool.query(
  `INSERT INTO orders (customer_name, item_id, quantity, total)
   SELECT $1, id, $3::integer, price * $3::integer
   FROM items
   WHERE id = $2::integer
     AND stock >= $3::integer
   RETURNING id, customer_name, item_id, quantity, total, status, created_at`,
  [customerName.trim(), Number(itemId), Number(quantity)]
);
    if (!result.rowCount) return res.status(409).json({ error: 'Item not found or insufficient stock' });
    order = result.rows[0];
  } catch (error) {
    console.error('[postgres] order insert failed:', error.message);
    return res.status(503).json({ error: 'Order database unavailable' });
  }

  try {
    rabbitChannel.sendToQueue('order.created', Buffer.from(JSON.stringify({ orderId: order.id })), { persistent: true, contentType: 'application/json' });
    await rabbitChannel.waitForConfirms();
    res.status(201).json({ order, message: 'Order accepted for processing' });
  } catch (error) {
    // Intentionally demonstrates a dual-write consistency problem for the lab.
    console.error('[rabbitmq] publish failed; order remains PENDING:', error.message, 'orderId=', order.id);
    res.status(503).json({ error: 'Order saved but processing queue unavailable', orderId: order.id, status: 'PENDING' });
  }
});




app.get('/api/orders/:id', async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid order id' });
  try {
    const { rows } = await pool.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Order not found' });
    res.json({ order: rows[0] });
  } catch (error) {
    console.error('[postgres] order lookup failed:', error.message);
    res.status(503).json({ error: 'Order database unavailable' });
  }
});

app.use((err, req, res, _next) => {
  console.error(JSON.stringify({ level: 'error', requestId: req.requestId, message: err.message }));
  res.status(500).json({ error: 'Internal server error', requestId: req.requestId });
});

try {
  await connectDependencies();
  app.listen(port, '0.0.0.0', () => console.log(`OpsLab API listening on :${port}`));
} catch (error) {
  console.error('Startup dependency connection failed:', error.message);
  process.exit(1);
}

async function shutdown() {
  console.log('Shutting down API...');
  await pool.end().catch(() => {});
  await redis.quit().catch(() => {});
  await rabbitChannel?.close().catch(() => {});
  await rabbitConnection?.close().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
