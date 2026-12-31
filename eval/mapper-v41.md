# Mapper V4.1 release evidence

The synthetic SME holdout contains 61 PDFs from six suppliers and two layouts excluded from development. The frozen standalone mapper matched 4,873 of 4,911 scored checks (99.23%). All scored checks matched on 45/46 digital and 8/15 scanned documents. The score includes header, party, summary, row-count and expected line-field comparisons. Absent summary amounts default to zero. The test counts repeated invoice scenarios. This measures printed values, including intentional discrepancies, independently of payment decisions.

On these same PDFs the backend hybrid first pass returned 17 locally validated invoices, 10 Gemini fallback requests and 34 manual reviews. The backend cannot safely represent all discounts and free goods. Review is not automation. Synthetic PDFs were submitted to Gemini 2.5 Flash on Vertex AI outside the production database. Replaying the first responses against the backend validation checks at 0.85 gave 4/10 passing fallbacks. One live corrective request per failed case recovered none. Validation can reject faithfully extracted discrepancies. Provider rate limits and retries preclude a production latency or cost savings claim.

## Matching benchmark

From backend in PowerShell with the existing Python dependencies, run

    $env:PYTHONPATH = "."
    .venv/Scripts/python.exe ../eval/sme_matching.py <dataset-folder>

The existing matcher evaluated 275 nonduplicate synthetic orders and 2,034 lines across the development and holdout splits with reference invoice values, supplied PO links and receipts. It flagged 15/15 gross price overcharges above 2% and 15/15 quantity overages with no false positives in those two categories. Ten orders had unmatched lines. The benchmark excludes duplicate detection, inferred PO selection, GST (missing from reference orders), discount-adjusted payables and final approval decisions.

## Rollout

The backend must run with EXTRACTOR=hybrid. No migration is required. Confirm the value on the serving revision and smoke-test a digital invoice, a scan and a discounted order before enabling public traffic. The local reader caps PDFs at ten pages. Buyer comparison uses available local extraction evidence and cannot verify a missing buyer. The original mapper remains available for legacy single-page text layouts. Keep review enabled for unsupported adjustments.
