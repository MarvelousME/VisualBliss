# VisualBliss POPIA Operational & Retention Policy

This document defines VisualBliss's operational controls for the **Protection of Personal Information Act 4 of 2013 (POPIA, South Africa)**.

## 1. Data Subject Rights & Implemented Endpoints

| POPIA Right | API Endpoint | Required Role | Behavior |
|---|---|---|---|
| Section 23 — Access & Portability | `GET /api/privacy/export` | Authenticated user (scoped to own tenant) | Exports profile, tenant metadata, projects, asset inventory, billing records and audit history (`Cache-Control: private, no-store`). Excludes password hashes and encrypted OAuth secrets. |
| Section 24 — Correction | `POST /api/privacy/correction` | Authenticated non-service user | Validates and updates personal profile email with uniqueness check and audit trail. |
| Section 24 — Deletion / Destruction | `POST /api/privacy/deletion` | Tenant `ADMIN` with explicit `confirm: "DELETE_TENANT_DATA"` | Deletes projects, revisions, asset links, asset metadata, disk asset files, capture jobs, library items, and OAuth tokens atomically. |

## 2. Statutory Legal Retention Exceptions

Per **POPIA Section 14(1)(a)-(b)**, certain records are retained for legally mandated durations after an erasure request:

1. **Financial & Payment Transaction Records (`PaymentWebhookEvent`)**:
   - **Legal Basis:** South African Tax Administration Act 28 of 2011 (Section 29) — mandatory 5-year (1,825-day) retention of financial records.
   - **Treatment:** Retained with transaction references only; operational website/media data is destroyed immediately.
2. **Compliance & Security Audit Trail (`AuditLog`, `PrivacyRequest`)**:
   - **Legal Basis:** POPIA accountability evidence & security incident forensics — retained for 365 days to verify that data-subject requests were lawfully authorized and completed.

## 3. Audit Evidence

Every export, correction, and deletion operation writes an immutable `PrivacyRequest` record and a corresponding `AuditLog` event (`privacy.popia.exported`, `privacy.popia.corrected`, `privacy.popia.deleted`).
