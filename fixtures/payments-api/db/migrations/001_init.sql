CREATE TABLE idempotency_keys (
  key        text        PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payments (
  id              bigserial PRIMARY KEY,
  order_id        bigint        NOT NULL,
  amount          numeric(12,2) NOT NULL CHECK (amount > 0),
  currency        char(3)       NOT NULL,
  state           text          NOT NULL CHECK (state IN ('authorized', 'captured', 'settled', 'refunded', 'failed')),
  idempotency_key text          NOT NULL UNIQUE REFERENCES idempotency_keys (key),
  created_at      timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX payments_captured ON payments (id) WHERE state = 'captured';
