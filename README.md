# VeriLedger

VeriLedger is a multi-tenant accounts payable platform that automates invoice extraction, three-way matching and approval workflows.

## Key features

- **Invoice extraction** — Read PDFs and scanned invoices with Docling and RapidOCR, with Gemini as a fallback.
- **Three-way matching** — Compare supplier invoices against purchase orders and goods receipts.
- **Discrepancy detection** — Flag duplicate invoices and differences in prices, quantities and GST.
- **Automated approvals** — Approve eligible matches and route exceptions to managers for review.
- **Company workspaces** — Isolate each company's records and manage access by role.
- **Payment tracking** — Monitor payment status and review decisions through dashboards and audit trails.

## Tech stack

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript, Tailwind CSS |
| Backend | Python, FastAPI |
| AI & OCR | Google ADK, Gemini on Vertex AI, Docling, RapidOCR |
| Database & authentication | Firestore, Firebase Authentication |
| Infrastructure | Google Cloud Run, Cloud Tasks, Docker |

## Documentation

[Project guide](PROJECT_GUIDE.md) · [Local setup](PROJECT_GUIDE.md#run-locally) · [Tests](PROJECT_GUIDE.md#tests) · [Deployment](PROJECT_GUIDE.md#deploy) · [Company isolation](docs/company-isolation.md)
