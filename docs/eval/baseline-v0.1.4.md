# Evaluation report: baseline-v0.1.4

Harness status: **ok**. Generated 2026-12-12T18:40:30.180Z by app v0.1.5. Stub mode only (PIPE-008): 0 provider requests.

## Run

| Item | Value |
| --- | --- |
| Database | neon-prod (remote) |
| Masters before / after | 87480 / 87480 |
| Seeded masters used | 87476 |
| Masters fingerprint | 92fd282d57e31b9d |
| Batch | dirty_v1 |
| Seed | 20261210 |
| Volume | 1000 (920 real, 80 fake) |
| Generator | dirty-gen-1 |
| Strong threshold | 0.90 |
| Middle threshold | 0.70 |
| Weights | street_number 0.3, street_name 0.3, postal_code 0.15, unit 0.1, street_type 0.05, direction 0.05, city 0.05 |
| Evaluation run id | c2eda767-72b9-4bc6-b69c-3fcd77189ab5 |

## Scorecard

| Measure | Value |
| --- | --- |
| Correct auto-links | 500 |
| Wrong auto-links (false merges) | 4 (4 real records, 0 fake records) |
| Review-band rate | 38.3% (383 records) |
| Missed matches (real record in the low band) | 109 |
| New masters created from unverified input | 0 |
| Match latency p50 / p95 / max | 88.98 ms / 149.6 ms / 247.4 ms |

## Acceptance

| Requirement | Check | Result | Detail |
| --- | --- | --- | --- |
| EVAL-001 | Same seed and masters give the same records | PASS | Regenerated 1000 records from the batch seed; all match the stored rows. |
| EVAL-001 | Volume is 500 to 2000 | PASS | Batch volume is 1000. |
| EVAL-002 | Fake records have no expected master and is_fake true; real records have an existing expected master | PASS | 0 fake with a master, 0 real without one, 0 pointing at a missing master. |
| EVAL-003 | Report has a row per band and a row per mutation type | PASS | 3 band rows, 16 mutation rows, 1000 evaluation_result rows written. |
| EVAL-004 | Report has the threshold grid and a recommended pair | PASS | 231 grid cells; recommended strong 0.85, middle 0.60. |
| PIPE-008 | Stub mode: no provider request | PASS | 0 provider requests. |
| EVAL-003 | No master created from unverified input | PASS | 0 new masters during the run. |
| EVAL-003 | Evaluation opens no review rows | PASS | 0 review_queue rows for this batch's evaluation sources. |
| SCORECARD | No fake record is auto-linked | PASS | 0 of 80 fake records were auto-linked to a real master. |
| SCORECARD | Strong band precision at least 0.98 | PASS | Strong band precision is 99.2% (target is a proposal, SPEC EVAL-004). |

## Precision and recall per band

| Band | Records | Correct | Precision | Recall |
| --- | --- | --- | --- | --- |
| strong | 504 | 500 | 99.2% | 54.3% |
| middle | 383 | 198 | 51.7% | 21.5% |
| low | 113 | 4 | 3.5% | 5.0% |

Strong: correct means auto-linked to the expected master. Middle: correct means the suggestion is the expected master. Low: correct means a fake record was rejected. Recall is over the real records (strong, middle) or the fake records (low).

## Per mutation type

| Mutation | Records | Auto-linked correctly | Wrong auto-links | Strong precision | Strong recall | Review rate | Missed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| abbrev_swap | 165 | 113 | 1 | 99.1% | 68.5% | 25.5% | 9 |
| dropped_postal | 128 | 88 | 1 | 98.9% | 68.8% | 17.2% | 17 |
| wrong_postal | 67 | 1 | 0 | 100.0% | 1.5% | 82.1% | 11 |
| wrong_postal_same_fsa | 70 | 1 | 0 | 100.0% | 1.4% | 68.6% | 21 |
| typo | 135 | 26 | 0 | 100.0% | 19.3% | 65.9% | 20 |
| transposed_numbers | 79 | 0 | 1 | 0.0% | 0.0% | 58.2% | 32 |
| alias_city | 128 | 97 | 0 | 100.0% | 75.8% | 16.4% | 10 |
| unit_format | 82 | 61 | 1 | 98.4% | 74.4% | 15.9% | 7 |
| missing_unit | 46 | 0 | 0 | n/a | 0.0% | 93.5% | 3 |
| wrong_unit | 36 | 0 | 3 | 0.0% | 0.0% | 77.8% | 5 |
| punctuation_spacing | 102 | 69 | 0 | 100.0% | 67.6% | 24.5% | 8 |
| casing | 94 | 58 | 0 | 100.0% | 61.7% | 29.8% | 8 |
| fr_en_variant | 65 | 46 | 0 | 100.0% | 70.8% | 24.6% | 3 |
| field_order | 82 | 43 | 0 | 100.0% | 52.4% | 17.1% | 25 |
| noise | 82 | 31 | 0 | 100.0% | 37.8% | 12.2% | 41 |
| fake | 80 | 0 | 0 | n/a | n/a | 95.0% | 0 |

A record with more than one mutation counts in each of its mutation rows. For fake records the recall columns are not meaningful; read the `fake` row for wrong auto-links.

## Threshold grid

Strong 0.85 to 0.95, middle 0.60 to 0.80, step 0.01 (231 cells in the JSON). Each cell re-bands the stored top candidate with the pipeline's own unit guard.

Recommended pair (strong precision at least 98%, then the highest strong recall): **strong 0.85, middle 0.60**.

Strong band by strong threshold (the middle threshold does not change it):

| Strong | Strong records | Correct | Wrong | Precision | Recall |
| --- | --- | --- | --- | --- | --- |
| 0.85 | 630 | 625 | 5 | 99.2% | 67.9% |
| 0.86 | 527 | 523 | 4 | 99.2% | 56.8% |
| 0.87 | 516 | 512 | 4 | 99.2% | 55.7% |
| 0.88 | 509 | 505 | 4 | 99.2% | 54.9% |
| 0.89 | 506 | 502 | 4 | 99.2% | 54.6% |
| 0.90 | 504 | 500 | 4 | 99.2% | 54.3% |
| 0.91 | 492 | 488 | 4 | 99.2% | 53.0% |
| 0.92 | 479 | 475 | 4 | 99.2% | 51.6% |
| 0.93 | 388 | 385 | 3 | 99.2% | 41.8% |
| 0.94 | 383 | 383 | 0 | 100.0% | 41.6% |
| 0.95 | 381 | 381 | 0 | 100.0% | 41.4% |

Review and low bands by middle threshold, at strong 0.85:

| Middle | Review records | Review rate | Review precision | Low records | Missed matches |
| --- | --- | --- | --- | --- | --- |
| 0.60 | 293 | 29.3% | 27.0% | 77 | 77 |
| 0.61 | 289 | 28.9% | 27.3% | 81 | 81 |
| 0.62 | 288 | 28.8% | 27.4% | 82 | 82 |
| 0.63 | 282 | 28.2% | 28.0% | 88 | 88 |
| 0.64 | 272 | 27.2% | 28.3% | 98 | 94 |
| 0.65 | 270 | 27.0% | 28.5% | 100 | 96 |
| 0.66 | 267 | 26.7% | 28.5% | 103 | 99 |
| 0.67 | 264 | 26.4% | 28.8% | 106 | 102 |
| 0.68 | 261 | 26.1% | 29.1% | 109 | 105 |
| 0.69 | 259 | 25.9% | 28.6% | 111 | 107 |
| 0.70 | 257 | 25.7% | 28.4% | 113 | 109 |
| 0.71 | 139 | 13.9% | 46.0% | 231 | 156 |
| 0.72 | 135 | 13.5% | 47.4% | 235 | 157 |
| 0.73 | 133 | 13.3% | 48.1% | 237 | 157 |
| 0.74 | 132 | 13.2% | 47.7% | 238 | 158 |
| 0.75 | 131 | 13.1% | 48.1% | 239 | 159 |
| 0.76 | 125 | 12.5% | 48.0% | 245 | 165 |
| 0.77 | 122 | 12.2% | 47.5% | 248 | 168 |
| 0.78 | 119 | 11.9% | 46.2% | 251 | 171 |
| 0.79 | 113 | 11.3% | 44.2% | 257 | 177 |
| 0.80 | 111 | 11.1% | 43.2% | 259 | 179 |

