# EquiFlow V2.1 development candidate

Run `python -m http.server 3000 --bind 127.0.0.1 --directory app` from the repository root. Open [the workspace](http://127.0.0.1:3000/v2/), [the classic planner](http://127.0.0.1:3000/) or [funding review](http://127.0.0.1:3000/funding-review.html). Use the same browser profile and origin to reopen a local workspace. IndexedDB writes are local and the workspace can be exported as JSON.

## Pricing and comparison

| Revision or mode | $500M default systems | Reported population sum | Selected capital planning cost |
|---|---:|---:|---:|
| Original frozen model | 97 | 476,663 | $487,919,470 |
| Smoothed blended model from the draft PR | 76 | 366,486 | $490,434,387 |
| V2.1 effective default | 76 | 366,486 | $490,434,387 |

The controlled comparison uses zero small-system priority, equity weight 1, the saved diagnostic five-year weighting, no routes and multiplier 1. The Robbins published budget is $8M in the effective mode and $4,573,049 in blended mode. Robbins is outside both $500M default selections. Other budgets and settings can differ. The original frozen and current blended parity checks use different snapshot manifests. [Historical reproduction](audit/three-system-case-study/reproduce.cjs) · [Current run settings and results](audit/funding-review/current-scenarios.json)

The browser and Python share a versioned California policy input. Effective price precedence is an explicit scope benchmark, the matching published project budget, a cheaper viable approximate route, then the generic blended amount. Explicit scope selection represents a different planning scope. The sensitivity multiplier changes modeled prices and leaves published budgets fixed. The system-level route is a screening proxy. V2 scope portfolios use their own documented scope costs and reviewed net financing. Their exact estimate cannot be inferred from the system-level model. [Pricing policy](app/pricing-policy.json) · [Scope pricing](app/v2/scope-pricing.mjs)

At $500M with 30% priority, the current example sets aside London Community Services District. One system leaves and four enter. Removing East Orosi under the same controls produces no change because East Orosi is outside the starting plan. Historical East Orosi results remain reproducible, and original snapshot bytes are checked before that replay. The classic cost-simulation cache uses the price mode, scope overrides, control settings and policy version. Stored blended stability is visible only under compatible controls and unchanged input prices. [Funding review audit](audit/funding-review/README.md)

## Data model and persistence

| Record | Identity and relationships | Validation |
|---|---|---|
| Source snapshot and source versions | Immutable public California snapshot and separately versioned user imports | SHA-256 receipts. Registry refreshes record changed, added and missing IDs. Incomplete refreshes keep the active version. |
| Workspace | Stable workspace ID, name and revision in IndexedDB | Transactional compare-and-swap prevents concurrent replacement. The first open attempts a compatible legacy migration and retains the older localStorage copy. Backups restore into a new workspace. |
| Water system and boundary | Stable system ID joins registry, geometry, project scopes and matching queue | Published snapshot and imported records retain distinct provenance. GeoJSON accepts structurally valid WGS84 Polygon and MultiPolygon features. |
| Project scope and estimate | Workspace project ID, one or more beneficiary system IDs, separate optional estimate and alternatives | Evidence URL, review state, method, amount, price basis and scope. Missing bounds and lifecycle inputs remain unknown. |
| Financing agreement | Stable agreement ID, successive net balances, one or more scope allocations | Reviewed same-scope and comparable-year commitments reduce gap. Allocations cannot exceed net balance. Pending, unreviewed and mismatched evidence remain visible. |
| Fundable-list evidence | Project number, beneficiary system, applicant identity and listed amount | Kept outside the executed agreement ledger. The listed applicant is distinct from the project beneficiary. |
| Corridor and readiness | Workspace corridor ID, origin and receiving identity, source geometry and review notes | Preliminary geodesic length and optional elevation measurements. Consent, capacity, water rights, permits, access and other gates require evidence. |
| Scenario run and audit event | Stable scenario/input and result hashes. Audit records reviewer, rationale and change. | Checked on workspace load and restore. Report flags changes to candidates, model or price snapshot. |

The workspace supports California and custom registries. Custom records have unknown risk and costs until evidence is entered. IndexedDB data and reviewer names are local assertions. This schema does not yet provide authenticated shared access, a normalized organization registry, project-table ingestion, or a verified national compliance and beneficiary graph.

### Imports and source review

From **Data & methods**, choose **Stage dataset**. Upload a CSV or GeoJSON file, specify publisher and date, select mappings, inspect accepted and quarantined rows, and commit reviewed matches. Registry CSV requires an ID and name. Funding CSV requires an exact project ID and PWSID plus agreement identity, total, date, price year, currency, type, status and scope. Enter any partial allocation explicitly. Imported agreement balances start unverified. Use the funding ledger to review or record a superseding balance. Rows with existing agreement IDs are quarantined for amendment review.

For XLSX, inspect the publisher’s worksheet and header row first. Convert it to staging JSON with openpyxl installed, then upload the result.

```sh
python tools/v21_stage_xlsx.py input.xlsx staged.json --sheet 'Worksheet name' --header-row 1
```

The State Water Board's December 23, 2026 DWSRF Grant/PF workbook was verified for the case packet. **Grant-PF FL & CL** uses headers at row 11, with Daggett and Terrace on rows 50 and 49. The sheet’s Project Number column is a project identity, and its Estimated Grant/PF Project Costs column is a funding-list estimate. These fields should not be mapped to executed agreement ID and construction cost. SAFER and California boundaries use the existing snapshot contracts. EPA SDWIS/ECHO, EPA SRF, DWINSA, CDC SVI and CalEnviroScreen are source references until their new ingestion and QA contracts are completed. [Source dataset inventory](DataSets.md) · [California SRF publication page](https://waterboards.ca.gov/drinking_water/services/funding/SRF.html)

## Portfolio model

HiGHS 1.16.1 runs inside a Web Worker and loads on demand. Candidate costs are whole USD. A binary assignment chooses a project and, where configured, one eligible program. Global and annual program budgets, required and excluded projects, prerequisites, mutually exclusive groups, and spending minimums can be imposed. For a program-constrained run, the candidate needs an explicitly reviewed program ID and a schedule that sums to the modeled funding gap. The model uses a conservative one-scope-per-system overlap guard.

Presets use reported population, compliance-weighted population, population weighted by observed equity components, population per $1M of modeled gap, or the count of reviewed readiness entries. Compliance weights are 1 for Failing and 0.5 for At Risk; an unknown status contributes no compliance score. Custom objectives are linear combinations in the metrics' raw units. HiGHS returns mathematical status and a verified incumbent and gap when available. Greedy value per dollar and compliance-ranked comparators use the same variables and constraints and can fail to find a feasible solution. A selected portfolio requires professional review beyond the mathematical model.

Optional advanced settings are entered as JSON in the scenario form. Projects must reference matching program IDs and a documented year-to-USD schedule.

```json
{
  "required": ["your-project-id"],
  "excluded": [],
  "regionalMinimums": {"San Bernardino": 500000},
  "programs": [{"id": "reviewed-program", "annual": {"2026": 12000000}}],
  "weights": {"population": 1, "readiness": 50}
}
```

## Daggett and Terrace

1. Open **Data & methods → Daggett / Terrace case** in the California workspace. Create the separate case workspace.
2. Review Daggett’s five 2024 alternatives and readiness notes. Daggett’s 196 total connections include 184 residential and 12 commercial. The $11,038,500 capital estimate uses alternative 1 and a 2024 study-era basis for this demonstration. Comparable complete recurring O&M and defensible cost bounds are unknown. The proximity screen reports no receiver within three miles; the engineering study considered longer alternatives.
3. Open **Funding**. The December list links Daggett and Terrace to $16,000,000 and $34,466,327 in the Estimated Grant/PF Project Costs column. The June report lists $337,880 for operations agreement D2517009 in a distinct scope. The funding list and the operations agreement contribute zero to Daggett's capital commitment. Terrace's engineering estimate and comparable price basis remain unknown.
4. In **Scenarios**, set budget to **12000000**, price year **2024**, and case **base**. Run and save. The expected optimal selection includes Daggett capital only, with a conditional modeled gap of $11,038,500. In **Reports**, export CSV or JSON and reload to confirm receipt persistence.
5. Run `node --test tests/v21_case.test.mjs` for an intentionally synthetic second estimate isolated from the public evidence packet. This exercise shows the $12M budget choosing the Terrace test scope when maximizing reported population and $22M accommodating both projects.

[Daggett feasibility study](https://www.daggettcsd.org/final-consolidation-feasibility-study) · [June 2026 operations agreement report](https://www.waterboards.ca.gov/board_info/agendas/2026/jun/06022026-7edrpt.pdf) · [December 2026 fundable workbook](https://waterboards.ca.gov/drinking_water/services/funding/documents/srf/2026/dwsrf-iup-comprehensive-and-fundable-list.xlsx)

## Retained forecast model card

The saved California forecast ranks exploratory failure risk and supplies an optional diagnostic allocation weight. Training uses the 2024–2025 transition, and its calibration selection uses training-only folds. The previously examined 2025–2026 transition is diagnostic. Event dates and nominal year labels do not guarantee source availability before the scoring date. The independent publication-time holdout and annual calibration needed for prospective probability claims are unavailable. There was no refit for V2.1. Population sums describe reported system reach, and sensitivity frequency describes model selection under varied cost assumptions. [Original evaluation and metrics](PLANNER_EVALUATION.md) · [Feature-time policy](pipeline/HISTORICAL_FEATURES.md)

## Readiness

This branch is suitable for local evaluation of the documented California and custom-workspace workflows. Scientific release gates still require preserved raw model inputs and source vintages, engineering review, and independent verification of data, finance and geospatial claims.

- Implemented and verified on the tested workflow: historical and effective price parity, funding replays, IndexedDB edits and backup validation, mapped imports and registry refresh guards, portfolio solve and comparators, public-source Daggett case, report persistence and mobile coverage.
- Partial: estimate components and lifecycle inputs, candidate proximity and reviewed corridor overlays, fundable-list reconciliation, versioned manual registry refresh. The escalation and loan schedule helpers have mathematical tests and no dedicated workflow yet. Funding imports support balances and review; there is no cross-program award deduplication or transaction-level disbursement ledger. Source histories preserve reviewed uploads but do not schedule or probe publisher availability.
- Pending: full organization and compliance-event model, national publisher adapters, professionally reviewed road/DEM routing and hydraulic inputs, topology validation, evidence-supported beneficiary deduplication and same-system compatibility, split finance and endogenous schedule optimization, physical-device and assistive-technology QA, independent model holdout.
- Blocked by missing inputs: complete historical calibration and evaluation provenance replay, source archives and full engineering and financing evidence for Terrace.

[QA receipts, screenshots and replay commands](audit/v2.1/VALIDATION.md)
