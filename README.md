# City Council AI Invoice Verification: Manish

**Live Demo:** https://council-invoice-verification.vercel.app

## The problem, in my words

City Council Accounts Payable teams process supplier invoices arriving as PDFs and scanned images. Reviewing them manually is slow and error-prone: clerks have to re-key vendor details, bank numbers, line items, and totals while catching subtle risks such as:

- **Duplicate file submissions** (the exact same PDF emailed twice).
- **Duplicate invoice records** (a re-exported or slightly altered copy of an already-paid invoice from the same vendor, or a near-duplicate amount within a short window).
- **Arithmetic errors** where line items do not sum to the subtotal or `subtotal + tax != total`.
- **OCR / scan ambiguities** where a faint BSB, ABN, or digit could silently divert council funds.
- **Compliance & auditability gaps** when clerks edit values or approve risky invoices without leaving a verifiable record.

The goal is a full-stack application that speeds up invoice intake with AI **without ever letting the AI approve a payment or do financial math on its own**—pairing structured Gemini extraction with deterministic Python guardrails, a human-in-the-loop split-screen verification UI, and an immutable audit trail.

---

## Questions I asked (and the answers), and questions I'd still ask

### Questions answered during design & build
- **How should the system handle a brand-new launch with no prior invoice history?**
  Start with an empty database (`invoices`, `trusted_history`, `audit_logs`) and display a persistent **Cold-Start Mode** banner reminding clerks that historical checks only cover invoices processed since launch—while still enforcing SHA-256 deduplication and active-session duplicate checks. Provide an Admin **Import Trusted History** CSV flow to seed legacy data safely with row-by-row validation before committing.
- **Where should mathematical and duplicate checks live?**
  In pure Python (`Decimal` with `±0.01` tolerance), never delegated to the LLM. Every clerk edit re-runs the deterministic guardrails before approval.
- **Should clerks ever need to use Swagger / `/docs`?**
  No. Clerks only use the Next.js web UI at `http://localhost:3000`. FastAPI's `/docs` endpoint is strictly for developers, testers, and ERP integrations.
- **SQLite vs. PostgreSQL—which is better?**
  SQLite is ideal for zero-setup local development and demos (`backend/council_invoices.db`). PostgreSQL is strongly recommended for real council production (concurrent multi-clerk writes, strict `NUMERIC`/`JSONB` types, role-based access, backups). The SQLAlchemy 2.0 layer supports both via `DATABASE_URL` in `backend/.env`.
- **Which Gemini model should be used?**
  Originally specified as `gemini-2.5-flash` (now deprecated and auto-routed). During live testing, `gemini-helium` timed out in this environment even on short prompts, while **`gemini-3.5-flash-lite`** via the `google-genai` Interactions API (`thinking_level: "minimal"`, `timeout: 120s`) extracted structured invoice JSON reliably and accurately.

### Questions I'd still ask the City Council Accounts Team
- **Approval thresholds & dual authorization:** Should invoices above a dollar threshold (e.g., `$10,000` or `$50,000`) require a second senior approver or department manager sign-off?
- **Purchase Order (PO) 3-way matching:** Do invoices need automated matching against approved POs and goods-received notes (GRNs)?
- **Bank account change detection:** Should any mismatch between an invoice's printed BSB/account number and the vendor's master-file bank details trigger a hard fraud block?
- **ERP / AP integration format:** Which exact bank/ERP payment batch schema (e.g., ABA file format for Australian councils, TechnologyOne, SAP, or Oracle) should replace the standardized JSON/CSV export?
- **Retention & privacy requirements:** How long must uploaded PDFs and audit logs be retained, and which PII/bank fields need encryption at rest or masking in UI logs?
- **Authentication & RBAC:** How should Clerk vs. Admin vs. Auditor roles authenticate (e.g., council SSO / Entra ID / OIDC)?

---

## Assumptions I made

- **Currency & tax defaults:** Invoice values and exports are formatted in **AUD** with standard 2-decimal precision (`ROUND_HALF_UP`, tolerance `±0.01`). Tax/GST is extracted strictly as printed.
- **Local file storage & single-user demo identity:** Uploaded documents are stored under `backend/uploads/` with UUID filenames, and the UI defaults the actor identifier to `accounts_clerk` / `council_admin` (editable inline during review) in place of full SSO authentication.
- **Fuzzy duplicate heuristic:** Defined as matching `total_amount` (within `±0.01`), normalized vendor name similarity `>= 0.82` (combining `SequenceMatcher` and token Jaccard similarity after stripping legal suffixes like `Pty Ltd`, `Inc`, `Corp`), and `invoice_date` within `±14 days`.
- **Single-page / standard invoice layouts:** Sample invoices and default extraction prompts assume standard vendor tax invoices in English (PDF, PNG, JPEG, or WEBP up to 20 MB).
- **CSV seeding schema:** Historical import expects UTF-8 CSV files containing `vendor_name`, `invoice_number`, `invoice_date` (ISO `YYYY-MM-DD` recommended), and `total_amount`.
- **Secrets stay out of Git:** `backend/.env` (API keys), `backend/council_invoices.db`, `backend/uploads/*`, `node_modules/`, `.next/`, and `backend/.venv/` are ignored via `.gitignore`.

---

## What I built and how to run it

### Architecture & Design Choices

```text
council-invoice-verification/
├── backend/                     # FastAPI, Python 3.11+, Pydantic v2, SQLAlchemy 2.0
│   ├── app/
│   │   ├── config.py            # Environment settings (DB URL, Gemini model, tolerances)
│   │   ├── database.py          # SQLite dev / PostgreSQL-ready engine & empty Cold-Start init
│   │   ├── models.py            # Invoice, TrustedHistory, AuditLog ORM models
│   │   ├── schemas.py           # Gemini structured output schema & REST API contracts
│   │   ├── main.py              # FastAPI app, CORS, lifespan init, /, /health
│   │   ├── routers/             # invoices.py, history.py, audit.py
│   │   └── services/
│   │       ├── storage.py       # MIME/magic-byte checks, SHA-256 hash, UUID disk storage
│   │       ├── gemini_extractor.py  # google-genai Interactions API structured extraction
│   │       ├── guardrails.py    # Pure-Python Decimal math & exact/fuzzy duplicate engine
│   │       ├── csv_importer.py  # Row-by-row CSV validator & atomic DB commit
│   │       ├── exporter.py      # Standardized JSON & CSV payment batch generators
│   │       └── audit.py         # Append-only compliance audit logger
│   ├── requirements.txt
│   ├── .env.example
│   └── Dockerfile
├── frontend/                    # Next.js 14 (App Router), TypeScript, Tailwind CSS, Lucide
│   └── src/
│       ├── app/
│       │   ├── page.tsx             # Dashboard, KPIs, 4-stage Upload Dropzone, Queue, Batch Export
│       │   ├── invoices/[id]/page.tsx # Split-Screen Clerk Verification Workspace
│       │   ├── admin/import/page.tsx  # Admin "Import Trusted History" CSV validator & seeder
│       │   └── audit/page.tsx         # Filterable Compliance Audit Log Explorer
│       ├── components/          # AppShell, ColdStartBanner, DocumentViewer, VerificationForm, StatusBadge
│       ├── lib/                 # Typed API client & formatters
│       └── types/               # Shared TypeScript interfaces
├── sample_test_data/            # Ready-to-upload test PDFs & invalid CSV (+ generator script)
├── trusted_history_template.csv # Clean 5-row historical CSV template
└── docker-compose.yml           # PostgreSQL 16 + Backend + Frontend deployment config
```

#### Key Design Choices
1. **4-Stage Verification Pipeline (`POST /api/invoices/process`):**
   - **Step 1 — SHA-256 File Hash:** Exact duplicate files are rejected immediately (`HTTP 409 Conflict`) before spending any Gemini API tokens, and logged as `DUPLICATE_FILE_REJECTED`.
   - **Step 2 — AI Structured Extraction:** Sends inline base64 PDF/image bytes to `gemini-3.5-flash-lite` via `client.interactions.create(...)` with a Pydantic JSON schema. Instructs the model to **preserve printed values verbatim** (never silently "fix" math) and report per-field `low_confidence_fields` plus `confidence_notes`.
   - **Step 3 — Deterministic Guardrails (Pure Python `Decimal`):**
     - Verifies `sum(line_totals) == subtotal` and `subtotal + tax_amount == total_amount` (`±0.01`).
     - Queries both `trusted_history` and `invoices` (excluding rejected/self) for **exact** normalized `(vendor_name, invoice_number)` matches and **fuzzy** matches (same total, vendor similarity `>= 0.82`, within `±14 days`).
   - **Step 4 — Immutable Audit Logging:** Logs every `AI_EXTRACTION_COMPLETED`, `RISK_FLAG_RAISED`, `CLERK_FIELD_EDIT` (with exact before/after diffs), `INVOICE_APPROVED` / `INVOICE_APPROVED_WITH_OVERRIDE`, `INVOICE_REJECTED`, `TRUSTED_HISTORY_IMPORTED`, and `PAYMENT_BATCH_EXPORTED` event with UTC timestamps.
2. **Split-Screen Clerk Verification Workspace (`/invoices/[id]`):**
   - Left pane: embedded PDF viewer or zoomable/rotatable image viewer streaming from `GET /api/invoices/{id}/file`.
   - Right pane: editable risk-coded form with **Red Alert Banner** (requiring a `>= 10`-character override reason to approve), **Amber Highlights** with reason tooltips on low-confidence fields, **Green Badge** when checks pass, live client-side math indicator, `Save Changes & Re-verify`, `Approve & Commit to Trusted Ledger`, and standardized JSON/CSV payment batch export.
3. **Offline-safe Frontend Build:** Uses a clean system sans font stack (no build-time Google Fonts network dependency) so Docker and air-gapped council builds succeed cleanly.

### How to Run It

#### Option A: Local Development (SQLite)

**1. Backend (Terminal 1)**
```bash
cd backend
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS/Linux:        source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # Windows: copy .env.example .env
# Edit backend/.env and set GEMINI_API_KEY=<your_key>
uvicorn app.main:app --reload --port 8000
```

**2. Frontend (Terminal 2)**
```bash
cd frontend
cp .env.local.example .env.local   # Windows: copy .env.local.example .env.local
npm install
npm run dev
```

- **Web App:** http://localhost:3000
- **API Status / Health:** http://127.0.0.1:8000/health
- **Interactive API Docs (developers/testers):** http://127.0.0.1:8000/docs

#### Option B: Docker Compose (PostgreSQL 16 + API + Web)
```bash
export GEMINI_API_KEY=your_key_here   # PowerShell: $env:GEMINI_API_KEY="your_key_here"
docker compose up --build
```

### Sample Test Data Included
- `trusted_history_template.csv` — 5 valid historical records for seeding `/admin/import`.
- `sample_test_data/01_clean_invoice.pdf` — passes all checks (`Coastal Electrical Group`, `$440.00`).
- `sample_test_data/02_math_mismatch_invoice.pdf` — intentional subtotal mismatch (`$450` lines vs `$480` printed).
- `sample_test_data/03_fuzzy_duplicate_invoice.pdf` — fuzzy duplicate of CSV row 1 (`Metro Civil Works`, `$18,450.00`, 6 days apart).
- `sample_test_data/04_exact_duplicate_of_history.pdf` — exact duplicate of CSV row 2 (`CivicFleet Maintenance Services`, `CF-88219`).
- `sample_test_data/05_invalid_history_sample.csv` — intentionally broken CSV to verify pre-commit validation errors.

---

## How I checked it works

1. **Frontend Build & Type Safety:**
   - Verified `tsc --noEmit` and `npm run build` (`next build`) pass cleanly across all routes (`/`, `/admin/import`, `/audit`, `/invoices/[id]`) with zero TypeScript or lint errors.
2. **Automated Backend End-to-End Smoke Test (isolated temp SQLite DB):**
   - Verified cold-start empty schema (`cold_start_mode: true`, all counts `0`).
   - Verified CSV template download, blocking validation on malformed CSV rows, atomic import of `trusted_history_template.csv`, and duplicate flagging on re-import.
   - Verified the 4-stage pipeline: SHA-256 duplicate rejection (`HTTP 409`), math mismatch detection, fuzzy duplicate matching (`100%` vendor similarity within `6 days`), normalized exact duplicate detection across both `trusted_history` and `invoices`, `HTTP 400` blocking approval of flagged invoices without override reason, `PATCH` edit diff logging + guardrail re-evaluation, `APPROVED` and `APPROVED_OVERRIDE` commits to `trusted_history`, inline PDF streaming, single & batch JSON/CSV payment exports, and completeness of all audit event types.
3. **Live Browser Verification:**
   - Checked the running Next.js app connected to FastAPI across `/`, `/admin/import`, and `/audit` (confirming the **Cold-Start Mode** header pill, amber banner, empty states, and clean console/UI).
4. **Live Gemini PDF Extraction Test:**
   - Verified `gemini-3.5-flash-lite` via the real `GEMINI_API_KEY` against `sample_test_data/01_clean_invoice.pdf`: accurately extracted `Coastal Electrical Group`, `CEG-2026-501`, `$440.00`, and `2` line items.

### Known Limits
- **AI latency:** Depending on Gemini API load/tier, PDF extraction can take 15–90+ seconds (configured with a 120s timeout). Even on `gemini-3.5-flash-lite`, one live test took ~97s.
- **No authentication / RBAC yet:** Clerk/admin actions rely on an editable `actor` string instead of SSO/JWT authentication.
- **No real-time multi-user locking / SQLite write contention:** Local SQLite is suited for development; PostgreSQL is required for concurrent multi-clerk production usage.
- **Local disk storage:** Uploaded PDFs live in `backend/uploads/` rather than encrypted object storage (S3/GCS/Azure Blob).
- **No automated bank master-file check or PO 3-way matching yet.**
- **No background job queue:** `POST /api/invoices/process` currently executes Gemini extraction synchronously inside the HTTP request.
- **No automated CI test suite committed yet:** End-to-end verification was run via an isolated smoke script during development rather than pytest/Playwright in GitHub Actions.

---

## How I used AI tools

- **AI Coding Assistant (Antigravity):** Used iteratively to scaffold the Next.js 14 and FastAPI architecture, generate SQLAlchemy models, Pydantic v2 schemas, pure-Python deterministic guardrail logic, CSV validation/import flow, split-screen verification UI, sample PDF generator script, and run automated smoke tests and live browser checks.
- **Manual Review & Verification:**
  - Inspected generated code and caught subtle issues (e.g., invalid Tailwind `h-4.5`/`w-4.5` classes, `Content-Disposition` filename sanitization, Docker `COPY` syntax, and replacing build-time Google Fonts with an offline-safe stack).
  - Read current `google-genai` SDK documentation and switched from deprecated `gemini-2.5-flash` to `gemini-helium`, then diagnosed live API timeouts (`HTTP 403` free-tier billing error on the first project and `gemini-helium` request timeouts on the second) and switched to **`gemini-3.5-flash-lite`**, verifying actual PDF extraction output.
  - Double-checked `.gitignore` and verified no real API keys, local databases, or uploaded documents are committed to version control.
- **Runtime AI inside the app (`google-genai`):** Strictly scoped to structured document extraction (`gemini-3.5-flash-lite`) with JSON schema constraints and low-confidence flagging. All math checks, duplicate detection, override enforcement, ledger commits, and audit logging are deterministic Python code.

---

## What I'd do next with more time

1. **Async processing queue & progress updates:** Move Gemini extraction to a background worker (Celery / ARQ / FastAPI BackgroundTasks + WebSocket or polling) so large invoice batches never block HTTP requests.
2. **Real authentication & Role-Based Access Control (RBAC):** Integrate council SSO (Entra ID / OIDC) with separate `Clerk`, `Senior Approver`, `Admin`, and `Auditor` roles plus dual-approval thresholds.
3. **Production infrastructure:** Switch to PostgreSQL with Alembic migrations, move uploaded PDFs to encrypted cloud object storage (S3/GCS/Azure Blob), and add structured observability/logging.
4. **Deeper fraud & ERP controls:** Add vendor master-file bank-detail change detection, PO / GRN 3-way matching, ABN checksum validation, and council-specific payment batch formats (e.g., Australian ABA).
5. **Automated test suite & CI:** Commit `pytest` unit/integration tests for guardrails and API routes, Playwright E2E tests for the split-screen clerk workflow, and a GitHub Actions pipeline.
6. **Multi-page & scanned-document benchmark:** Evaluate extraction accuracy, low-confidence calibration, and latency across noisy, rotated, handwritten, and multi-page real-world invoices, with optional fallback model routing.
