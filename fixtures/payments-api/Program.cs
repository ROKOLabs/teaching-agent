using Npgsql;
using PaymentsApi.Payments;
using PaymentsApi.Workers;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton(NpgsqlDataSource.Create(builder.Configuration.GetConnectionString("Payments")!));
builder.Services.AddScoped<PaymentService>();
builder.Services.AddHostedService<SettlementWorker>();
builder.Services.AddProblemDetails();

var app = builder.Build();
app.UseExceptionHandler();

app.MapPost("/payments", async (CreatePayment request, HttpRequest http, PaymentService payments, CancellationToken ct) =>
{
    var key = http.Headers["Idempotency-Key"].ToString();
    if (string.IsNullOrEmpty(key)) return Results.Problem("Idempotency-Key header is required.", statusCode: 400);
    var payment = await payments.CreateAsync(key, request, ct);
    return Results.Ok(payment);
});

app.Run();
