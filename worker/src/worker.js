import 'dotenv/config';
import amqp from 'amqplib';
import pg from 'pg';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
let connection;
let channel;

async function processMessage(message) {
  const payload = JSON.parse(message.content.toString());
  if (!Number.isInteger(Number(payload.orderId))) throw new Error('Message has invalid orderId');
  const orderId = Number(payload.orderId);
  console.log(`[worker] received order ${orderId}`);
  await pool.query(
    `UPDATE orders SET status = 'PROCESSING', updated_at = NOW()
     WHERE id = $1 AND status = 'PENDING'`, [orderId]
  );
  // Simulated asynchronous business processing.
  await new Promise(resolve => setTimeout(resolve, 1500));
  await pool.query(
    `UPDATE orders SET status = 'COMPLETED', updated_at = NOW()
     WHERE id = $1 AND status = 'PROCESSING'`, [orderId]
  );
  console.log(`[worker] completed order ${orderId}`);
}

async function start() {
  connection = await amqp.connect(process.env.RABBITMQ_URL || 'amqp://localhost');
  channel = await connection.createChannel();
  await channel.assertQueue('order.created', { durable: true });
  channel.prefetch(1);
  console.log('[worker] waiting for messages on order.created');
  channel.consume('order.created', async (message) => {
    if (!message) return;
    try {
      await processMessage(message);
      channel.ack(message);
    } catch (error) {
      console.error('[worker] processing failed:', error.message);
      // Requeue once for transient failures; a production system should use a DLQ/retry policy.
      channel.nack(message, false, true);
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  });
}

start().catch(error => {
  console.error('[worker] startup failed:', error.message);
  process.exit(1);
});

async function shutdown() {
  console.log('[worker] shutting down');
  await channel?.close().catch(() => {});
  await connection?.close().catch(() => {});
  await pool.end().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
