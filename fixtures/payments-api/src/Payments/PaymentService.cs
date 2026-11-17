using Npgsql;

namespace PaymentsApi.Payments;

public record CreatePayment(long OrderId, decimal Amount, string Currency);

public record Payment(long Id, long OrderId, decimal Amount, string Currency, string State);

// Records a payment once per idempotency key. A retried request with the same key gets the
// first payment back instead of a second charge.
public class PaymentService(NpgsqlDataSource dataSource)
{
    public async Task<Payment> CreateAsync(string key, CreatePayment request, CancellationToken ct)
    {
        await using var connection = await dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);

        await using (var claim = new NpgsqlCommand(
            "INSERT INTO idempotency_keys (key) VALUES ($1) ON CONFLICT (key) DO NOTHING", connection, transaction))
        {
            claim.Parameters.AddWithValue(key);
            if (await claim.ExecuteNonQueryAsync(ct) == 0)
            {
                await transaction.RollbackAsync(ct);
                return await FindByKeyAsync(key, ct);
            }
        }

        await using var insert = new NpgsqlCommand(
            "INSERT INTO payments (order_id, amount, currency, state, idempotency_key) " +
            "VALUES ($1, $2, $3, 'authorized', $4) RETURNING id", connection, transaction);
        insert.Parameters.AddWithValue(request.OrderId);
        insert.Parameters.AddWithValue(request.Amount);
        insert.Parameters.AddWithValue(request.Currency);
        insert.Parameters.AddWithValue(key);
        var id = (long)(await insert.ExecuteScalarAsync(ct))!;

        await transaction.CommitAsync(ct);
        return new Payment(id, request.OrderId, request.Amount, request.Currency, "authorized");
    }

    private async Task<Payment> FindByKeyAsync(string key, CancellationToken ct)
    {
        await using var command = dataSource.CreateCommand(
            "SELECT id, order_id, amount, currency, state FROM payments WHERE idempotency_key = $1");
        command.Parameters.AddWithValue(key);
        await using var reader = await command.ExecuteReaderAsync(ct);
        await reader.ReadAsync(ct);
        return new Payment(reader.GetInt64(0), reader.GetInt64(1), reader.GetDecimal(2), reader.GetString(3), reader.GetString(4));
    }
}
