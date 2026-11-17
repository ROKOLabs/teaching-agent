using Npgsql;

namespace PaymentsApi.Workers;

// Every minute, moves captured payments to settled in batches of 100.
public class SettlementWorker(NpgsqlDataSource dataSource, ILogger<SettlementWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await using var command = dataSource.CreateCommand(
                    "UPDATE payments SET state = 'settled' WHERE id IN " +
                    "(SELECT id FROM payments WHERE state = 'captured' ORDER BY id LIMIT 100)");
                var settled = await command.ExecuteNonQueryAsync(stoppingToken);
                logger.LogInformation("Settled {Count} payments", settled);
            }
            catch (Exception error) when (error is not OperationCanceledException)
            {
                logger.LogError(error, "Settlement batch failed");
            }
        }
    }
}
