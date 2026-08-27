F37_R1_ACCEPTANCE=INVALID
F37_PILOT_GATE_CLOSED=NO

# F37 Round 1 — orchestrator acceptance

Round 1 is preserved on branch `feature/f37-pilot-capacity` at `2b207b2`; it
was not merged. Its queue, terminal-time, percentile, reconciliation and
machine-hygiene controls were independently rerun during acceptance. The
instrument mechanics were materially useful, but its submit workload does not
represent a state the product can produce.

The fixture created 64 extra CASHFLOW submissions by cycling only `PARENT`,
`UNIT_B` and `UNIT_C` at one template/period coordinate. Those rows were
`is_current = false`; a five-request wave could contain two versions of the
same logical submission. Users cannot create that concurrent state. It also
concentrated newly inserted facts into three coordinates instead of spreading
them across five or seventeen member units, so the measured latency cannot be
called either a pilot lower bound or a pilot failure.

The reported C1 detail observations remain diagnostic evidence for the
18-entity hierarchy. C2, C3 and C4 are invalid as capacity evidence and must
not motivate a product optimisation or threshold change.

Founder authorization on 2026-08-27 permits Round 2 to prepare neutral source
facts in a private test database for all measurement entities. These rows must
obey the existing INSERT-only, tenant, native-currency and registered-component
rules. No product source, schema, migration, demo seed or frozen PoC artefact
may change.
