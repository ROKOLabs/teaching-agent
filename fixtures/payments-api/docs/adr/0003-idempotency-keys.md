# ADR 0003: Idempotency keys for payment requests

**Status:** accepted

**Context.** Clients retry `POST /payments` after a timeout. Without protection, a retry
after a slow but successful request charges the customer twice.

**Decision.** Every `POST /payments` carries an `Idempotency-Key` header. The service inserts
the key and the payment in one transaction. When the key already exists, it returns the
first payment instead of creating a new one.

**Consequences.** Clients must generate one key per payment attempt and reuse it on retries.
The `idempotency_keys` table grows and needs cleanup of old keys.
