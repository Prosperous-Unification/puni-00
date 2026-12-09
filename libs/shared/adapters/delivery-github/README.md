# Shared GitHub delivery reader

Use this adapter for public GitHub pull requests. WBS wraps it in a delivery gate to share the anonymous provider quota across requests. [Reader](src/reader.ts) · [Transport and budgets](src/transport.ts) · [WBS composition](../../../../apps/wbs/be-01/src/app.ts) · [Delivery gate](../../../wbs/application/core/src/service/delivery-gate.ts)

[Reader cases](src/reader.test.ts) · [Transport cases](src/transport.test.ts) · [Nx targets](project.json)

`createGitHubReadTransport` shares bounded anonymous GETs with public GitHub readers. Each caller validates its own records and acceptance policy.
