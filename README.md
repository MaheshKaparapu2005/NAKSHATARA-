# NAKSHATARA AI

**Enterprise Agentic Recruitment Automation Platform** by Nakshatara IT Solutions Pvt. Ltd.  
*Smarter Hiring. Intelligent Decisions. Better Talent.*

## Architecture Overview

NAKSHATARA AI is implemented as a full-stack TypeScript application running Express + Vite on port 3000 with three strictly isolated portals:

- **Public Website** (`/`, `/features`, `/solutions`, `/how-it-works`, `/pricing`, `/about`, `/contact`, `/login`)
- **Admin Portal** (`/login/admin`, `/admin/*`) — organisation governance, HR accounts, RBAC matrix, controlled two-approver Admin provisioning, policies, AI agent policy, ATS adapters, security monitoring, and audit logs.
- **HR Portal** (`/login/hr`, `/hr/*`) — command center, AI job description builder, authorised candidate sourcing & duplicate checks, resume parsing with side-by-side evidence, deterministic rule-based matching, Kanban/Table pipeline, interviews, assessments, offers, communications, 10 AI agents, workflow builder, and CSV exports.
- **Candidate Portal** (`/login/candidate`, `/candidate/*`) — personal profile, resume upload, job discovery, application stage tracking, interviews, assessments, released offers, AI career assistant, and privacy/consent controls.

## Security & Access Control

Frontend navigation hiding is **presentation only**. Every protected endpoint enforces authentication, portal isolation, and granular RBAC permissions server-side in `server/security.ts` and `server.ts`:

- **Passwords**: hashed with `crypto.scryptSync` + per-user random 16-byte salt, verified with `crypto.timingSafeEqual`.
- **Sessions**: random Bearer tokens validated server-side with expiry (8h default, 7d remember me). Tokens stay strictly in React memory (never persisted in `localStorage` or `sessionStorage`).
- **Account Lockout & 2FA**: 5 failed attempts trigger automatic 15-minute lockout and security alert generation. OTP two-factor verification is supported per account.
- **Admin Provisioning Governance**:
  - Public self-registration is enabled **only** for Candidates.
  - HR accounts are created by Admin only.
  - Existing Admins may send **Direct Admin Invites** immediately without approval.
  - **Controlled Admin Provisioning** requires a **second distinct Admin** to approve before activation (enforced in code and mirrored as a PostgreSQL `CHECK` constraint in `db/schema.sql`).
- **Candidate Data Boundary**: `toCandidateSelfView` and `toCandidateApplicationView` strip internal HR notes, duplicate flags, match scores, AI recommendations, and protected attributes before responses leave the server.
- **Fair Deterministic Matching**: `server/matching.ts` strips protected characteristics (`age`, `dateOfBirth`, `gender`, `religion`, `ethnicity`, `race`, `nationality`, `maritalStatus`, `disability`, `politicalAffiliation`) before evaluating HR-weighted rules. Gemini (`server/gemini.ts`) may summarize existing deterministic evidence in plain language, never set or alter scores.

## Folder Structure

```
shared/types.ts                  # Shared typed interfaces for all entities
server.ts                        # Express API + Vite dev middleware
server/security.ts               # scrypt hashing, sessions, OTP, RBAC, candidate boundaries
server/matching.ts               # Deterministic rule-based matching engine
server/gemini.ts                 # Server-side @google/genai Interactions API helpers
server/ats/connector.ts          # Typed ATSConnector interface + reference webhook adapter
server/repositories/store.ts     # Typed repository interface + seeded dev store
db/schema.sql                    # PostgreSQL DDL migration reference
tests/core.test.ts               # Vitest suite (RBAC, 2-approver rule, data boundary, fairness)
src/components/                  # Logo, Hero SVG, PortalShell, DataTable, Toast, Dialog, StateViews
src/context/                     # AuthContext (in-memory Bearer), RouterContext
src/pages/                       # PublicSite, PortalAuth, AdminPortal, HrPortal, CandidatePortal
```

## Running Locally & Tests

```bash
npm run dev     # Starts Express + Vite on http://localhost:3000
npm test        # Runs Vitest governance & fairness tests
npm run build   # Builds production frontend bundle into dist/
npm run lint    # Runs TypeScript type-check (tsc --noEmit)
```

### Demo Seed Accounts (Local Development)

Configure via `DEV_SEED_PASSWORD` environment variable (default preview seed phrase is `Nakshatara@2026`):

- Admin (Primary): `admin@nakshatara.ai`
- Admin (Second Approver): `admin2@nakshatara.ai`
- HR Director (Full lifecycle): `hr@nakshatara.ai`
- Recruiter (Limited HR permissions): `recruiter@nakshatara.ai`
- Candidate: `candidate@nakshatara.ai`

### Connecting Production Backends

1. **Database**: Apply `db/schema.sql` to PostgreSQL and swap `createSeedRepository()` in `server/repositories/store.ts` with a Prisma or `pg` implementation of the same repository interface.
2. **Gemini AI**: Set `GEMINI_API_KEY` via **Settings > Secrets** (never exposed to browser code).
3. **ATS Backends**: Implement `ATSConnector` in `server/ats/connector.ts` for Greenhouse, Lever, Workday, or Zoho Recruit and bind it inside `createATSConnector()`.
