# payments-api (test fixture)

A small ASP.NET Core payments service used by the learning plugin's tests. It is not a real
service and is never built or run. Tests copy this folder to a temp directory and create a
`.git` entry there, because the server looks for the nearest git repo.

- `src/Payments/PaymentService.cs` records a payment once per idempotency key, in one
  transaction (Npgsql).
- `src/Workers/SettlementWorker.cs` settles captured payments in the background.
- `.learning/project-graph.yaml` is the project graph the tests read.
