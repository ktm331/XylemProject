# EquiFlow V2.1 validation

The integration branch starts from draft PR head `1c6a49d3ede88a11c0cec0eb2c7723b9e2234331`. The clean original comparison uses `3c8da6d80f308eef51d4142c69a4611d6b3143e7`. Current data snapshot `a5c732f77491f35f70bd510bbc30058e6a7232c0eb6bd694ba9ce30f3c50809d`. No deployment, main-branch merge or model refit was performed.

## Baseline and replay

| Check | Draft PR baseline | Integration |
|---|---|---|
| Static app and V2 hashes | Pass | Pass |
| Historical allocation snapshot | 110 match | 110 match |
| Current blended snapshot | 5 match | 5 match |
| Effective scenario parity | Missing | 5 scenarios checked across browser JavaScript and Python, every candidate price and selected ID |
| Funding review, labels and domain | 13 pass, 3 fail | Original funding expectations pass on the original verified snapshot |
| Original three-system case study | Fails against current pricing | Exact output match against clean original main |
| Python historical and current tests | 117 pass, 3 skip, 2 fail | 120 pass, 3 skip, 2 fail. Two known provenance checks need the original archive and fingerprint |
| Portfolio solver | Bounded reference up to 20 | 30 comparisons with exhaustive reference, plus program, schedule, required, excluded and infeasibility cases |
| Stalled or failed maps | Not reported in draft | Three forced scenarios passed, preserving the current default allocation and CSV |
| Classic release browser suite | Pending browser QA | 23 Chromium checks pass. The 3D overlay check uses a deterministic synthetic basemap with terrain disabled. |
| Historical and current classic CSV parity | Historical fixture exports | 59 archived and freshly exported files independently checked in the Python optimizer |
| Accessibility automation | Existing suite | 15 pass, 1 fail in full run. No automated violations on default, expanded, Methods, and 320 px scans. Live 3D layout passed, but keyboard focus was not retained in the 3D budget check following the viewport sweep. A fresh attempt timed out while activating the live 3D control. |
| V2 browser smoke | Not reported in draft | Pass in Chromium and tested widths 1440, 1024, 768, 390 and 320 |
| Daggett and Terrace workflow | Missing | Pass in Chromium. Real evidence packet, cancellation, receipt export and reload, concurrent IndexedDB write, custom registry import through project creation, and corridor profile and GeoJSON export using synthetic input. |

One historical provenance assertion in the draft initially stopped at a stale UI receipt. The integration links the original evaluated app archive, the draft parent UI hash and the new sealed presentation. The same assertion now exposes the missing hash-bound `data/raw/2024risk.xlsx`. The separate calibration guard still reports a fingerprint mismatch because the preserved raw source set is unavailable. A newer download cannot stand in for the archived input bytes. Neither guard was removed or relaxed. [Preserved input requirements](../../SETUP.md)

## Reproduction

```sh
python tools/verify_static.py
python tools/v2_build.py
node tests/snapshot_parity.js
node tests/current_pricing_parity.js
node tests/project-pricing.cjs
node tests/current_effective_pricing.cjs
node --test tests/funding-review.test.cjs tests/system-labels.test.cjs tests/v2-domain.test.mjs tests/v2-imports.test.mjs tests/v2-portfolio.test.mjs tests/v21_case.test.mjs
python -m pytest tests -q
node audit/three-system-case-study/reproduce.cjs
node tools/evaluate_funding_review.cjs --current
python tests/v2_srf_preview_test.py
node tools/benchmark_v21.mjs
```

For Chromium QA, start the local app and set `XYLEM_QA_URL=http://127.0.0.1:3000`, `XYLEM_CHROMIUM=/usr/bin/chromium` and `XYLEM_QA_OUT` to an evidence directory outside the sealed app. Install Playwright for Python and Node as appropriate. For accessibility, point `XYLEM_AXE` at a local axe-core distribution and set `XYLEM_A11Y_OUT` to an evidence directory. Run the following. The offline option uses saved allocation data and a synthetic basemap for the 3D synchronization check. Live third-party terrain and imagery performance are not a release claim.

```sh
python tests/v2_browser_smoke.py
python tests/v21_browser.py
node tests/project-pricing-browser.cjs
node tests/release_map_failures.cjs
node tests/accessibility_browser.cjs
XYLEM_QA_OFFLINE_MAPS=1 node tests/release_browser.cjs
```

## Measured performance

The Chromium browser smoke recorded 1,067 ms from starting navigation to the visible system explorer, 63 ms from search entry to the filtered row, 92 ms from system-row click to the dossier, and 334 ms from solve submission to the Daggett result. These are individual Cloud measurements including test-driver overhead. [Browser timings](browser-measurements.json)

The synthetic Node/Linux portfolio benchmark solved 100, 500, 1,062 and 2,000 candidates in 708, 1,117, 1,904 and 4,190 ms respectively. All found proven optima under the stated fixtures, including two spending minimums. The 100-candidate measurement includes starting the WebAssembly runtime. These results describe the specified problems and environment. [Solver benchmark receipt](solver-bench.json)

## Screenshots

- Scenario lab before integration. [Desktop](screenshots/before-scenarios-1440.png) · [Mobile](screenshots/before-scenarios-390.png)
- Scenario lab after integration. [Desktop](screenshots/after-scenarios-1440.png) · [Mobile](screenshots/after-scenarios-390.png)
- Funding walkthrough before and after. [East Orosi on the draft](screenshots/before-funding.png) · [London on the integration branch](screenshots/after-funding.png)
- Daggett acceptance evidence. [Alternatives](screenshots/daggett-alternatives-desktop.png) · [Mobile report](screenshots/daggett-report-390.png) · [Saved run receipt](daggett-receipt.json)
- Map failure timings and CSV reconciliation. [Forced-failure receipt](map-failures.json)

[Classic Chromium check receipt](classic-browser-suite.json) · [Historical and current CSV verification](csv-python-parity.json)

[Accessibility full-run receipt](accessibility-checks.json) · [Live 3D control retry](accessibility-live-retry.json)
