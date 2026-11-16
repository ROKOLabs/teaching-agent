// Creates an order and records an OrderCreated event in the outbox, in one transaction.
export async function createOrder(pool, { customerId, items }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      "INSERT INTO orders (customer_id, state) VALUES ($1, 'pending') RETURNING id",
      [customerId],
    );
    const orderId = rows[0].id;
    for (const item of items) {
      await client.query('INSERT INTO order_items (order_id, sku, quantity) VALUES ($1, $2, $3)', [
        orderId,
        item.sku,
        item.quantity,
      ]);
    }
    await client.query("INSERT INTO outbox (topic, payload) VALUES ('order.created', $1)", [
      JSON.stringify({ orderId, customerId }),
    ]);
    await client.query('COMMIT');
    return orderId;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
