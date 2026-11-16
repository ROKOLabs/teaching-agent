// Publishes unsent outbox rows. Runs on a timer. A row can be published twice if the process
// stops between publish() and the UPDATE, so consumers must deduplicate by event id.
export async function relayOnce(pool, broker, batchSize = 100) {
  const { rows } = await pool.query(
    'SELECT id, topic, payload FROM outbox WHERE sent_at IS NULL ORDER BY id LIMIT $1',
    [batchSize],
  );
  for (const row of rows) {
    await broker.publish(row.topic, { eventId: row.id, ...JSON.parse(row.payload) });
    await pool.query('UPDATE outbox SET sent_at = now() WHERE id = $1', [row.id]);
  }
  return rows.length;
}
