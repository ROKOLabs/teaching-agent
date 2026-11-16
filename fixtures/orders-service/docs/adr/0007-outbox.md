# ADR 0007: Transactional outbox for order events

**Status:** accepted

**Context.** Other services need an `order.created` event for every order. Publishing to the
broker after the database commit loses events when the process stops between the two steps.

**Decision.** The order transaction also inserts the event into the `outbox` table. A relay
publishes unsent rows and marks them sent. Delivery is at least once, so consumers deduplicate
by `eventId`.

**Consequences.** Events arrive a little later (the relay interval). The outbox table needs
cleanup of old sent rows.
