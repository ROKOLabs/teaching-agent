# orders-service (test fixture)

A small Node orders service used by the learning plugin's tests. It is not a real service and
is never run. Tests copy this folder to a temp directory and create a `.git` entry there,
because the server looks for the nearest git repo.

- `src/orders/service.js` writes an order and an outbox row in one transaction.
- `src/outbox/relay.js` publishes outbox rows to the message broker.
- `.learning/project-graph.yaml` is the project graph the tests read.
