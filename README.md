# EXAMIFY — Online Examination and Assessment Platform

EXAMIFY is a full-stack online examination and assessment platform built for colleges, training institutes, and organizations requiring calm candidate testing sessions, versioned exam snapshots, server-authoritative timers, protected answer keys, automated scoring, manual short-answer reviews, and institutional analytics.

## Runtime Architecture (AI Studio Deployment)

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Recharts
- **Backend:** Express (`server.ts`, `src/server/api-routes.ts`)
- **Database:** Cloud SQL for PostgreSQL managed via Drizzle ORM (`src/db/schema.ts`)
- **Authentication:** Firebase Authentication (Google Sign-In) with server-side ID token verification (`firebase-admin`)
- **Isolated Demo Mode:** HMAC-SHA256 signed sandbox sessions scoped strictly to `is_demo = true` records

> **Stack Note:** The live preview in AI Studio runs on React + Vite + Express + Cloud SQL PostgreSQL + Firebase Auth rather than Angular CLI and hosted Supabase. A PostgreSQL/RLS reference migration file is included in `supabase/migrations/001_examify_schema.sql`.

## Key Features Implemented

- **Protected Answer Keys:** `private_answer_keys` and `exam_versions.private_keys_json` are strictly server-side and never returned in candidate-facing endpoints.
- **Versioned Exam Snapshots:** Publishing an exam freezes its questions, marks, negative-marking policy, and answer keys inside `exam_versions`.
- **Server-Authoritative Timers:** Every attempt stores `started_at` and `deadline_at` on PostgreSQL; refreshes restore the exact same session and reject late writes (`HTTP 409`) after expiry.
- **Question Bank (110 Original Demo Questions):**
  - 30 JavaScript questions
  - 30 HTML/CSS questions
  - 30 Angular questions
  - 20 Git questions
- **3 Sample Published Exams** with fictional candidates, completed attempts, pending short-answer manual reviews, and analytics.
- **Reporting & CSV Export:** Topic-wise accuracy charts, difficulty tier analysis, completion/pass rates, result filtering, and authenticated CSV export.

## Demo Access

Click **Try Candidate Demo**, **Enter as Examiner**, or **Enter as Admin** directly from the landing page to explore each role inside the isolated `Northbridge Institute of Technology` practice sandbox.

## Commands

```bash
npm run dev      # Start Express + Vite full-stack server on port 3000
npm run build    # Build production Vite bundle
npm run lint     # TypeScript type-check (tsc --noEmit)
npm test         # Run automated EXAMIFY unit tests
```
