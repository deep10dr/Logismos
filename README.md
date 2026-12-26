# Logismos — Family & Personal Expense Monitor

A security-first **Expense Monitor** built with **SvelteKit 3 / Svelte 5**, **Tailwind CSS v4**, and **Serverless Supabase** (Auth, Postgres with Role-Based Row Level Security, triggers, RPCs, and Deno Edge Functions), styled with a calm **Groww-inspired** dark/light color system (`#00D09C` / `#00B386` mint, `#5367FF` indigo, `#EB5B3C` coral, `#E5A93C` amber on `#121212` / `#1B1B1B`).

---

## Features at a Glance

- **Invite-Only Login & Greeting Flow**: Clean Login-only screen (no public Sign Up), automatic role detection from the user's account, and a time-based greeting page (`/welcome` — *"Good morning / afternoon / evening, Alex"*) with a **`Go →`** button to the dashboard.
- **Dashboard (`/dashboard`)**: Time-based greeting, unpaid regular-bill confirmation prompt, **This Month / This Quarter / This Year / Regular Bills** KPIs, switchable **Bar / Line / Pie / List** graphs, **Quarter Spend (This Year vs Last Year)** comparison, and Recent Expenses with **Contributor** and **Updates (`Paid` / `Paid?`)** columns.
- **Single Title-Bar Add Expense (`N`)**: One **Add expense** button in the top title bar (visible to Admin & Home Members only; hidden for Guests) with quick regular-bill templates (*Home Rent*, *EMI Bill*, *School Fee*, *Electricity Bill*, *Groceries*), Contributor selector, Payment Method (*Credit Card*, *Debit Card*, *Cash / Hand Money*, *UPI*, *Bank Transfer*, *Wallet*, *Other*), Recurring schedule, and Visibility scope.
- **Expenses (`/expenses`)**: Search, filter by Contributor / Regular Bills / Payment Method / Category / Date Range, inline **`Paid?` / `Paid`** toggles in the **Updates** column, Edit/Delete actions, and safe CSV export.
- **Custom History Tab (`/history`)**: Opens in a **new browser tab** — full-width customizable report with separate **Year**, **Quarter (`Q1–Q4`)**, and **Month (`Jan–Dec`)** selectors, column show/hide toggles, grouping with subtotals, row density, per-user saved view, CSV export, and Print/PDF. *(Available to Admin & Home Members.)*
- **Custom Analytics Studio (`/analytics-studio`)**: Opens in a **new browser tab** — toggle every chart panel & switch between **`Charts`**, **`Data`**, or **`Both`**, filter by Year/Quarter/Month/Category/Contributor/Method, save layout per user, and export summarized **CSV**, **raw CSV**, **JSON**, or **PDF**. *(Available to Admin & Home Members.)*
- **Family Members (`/family`)**: Only **Admin** can add, edit, remove members, and assign roles (`admin`, `member`, `guest`). Home Members can view the roster and contribution totals; Guests cannot access `/family`.
- **Profile (`/profile`)**: Click your avatar in the top title bar or sidebar footer to see your personal contributions, pending bills, role permissions checklist, and theme preferences.
- **Recovery & Redundancy (`/recovery`, Admin only)**: Soft-delete **Trash** (30-day retention + Restore / Purge), immutable **Audit Log**, offline retry queue, and **SHA-256 checksummed JSON Backup & Restore**.
- **Settings (`/settings`, Admin only)**: Update household currency, monthly budget, Trash retention window, theme, and **updatable categories** (rename, recolor, update monthly cap — renames propagate automatically to existing expenses).

---

## Database Schema & Table Relationships

All tables live in the `public` schema in Postgres with `ENABLE` + `FORCE ROW LEVEL SECURITY` enabled on every table.

```mermaid
erDiagram
    "auth.users" ||--|| user_profiles : "id (1:1 PK/FK, cascade)"
    "auth.users" ||--o{ family_members : "owner_user_id (1:N)"
    "auth.users" |o--o{ family_members : "member_user_id (optional login)"
    "auth.users" ||--o{ categories : "user_id (1:N)"
    "auth.users" ||--o{ expenses : "user_id (1:N)"
    "auth.users" ||--o{ expense_audit_log : "user_id (1:N)"
    categories |o--o{ expenses : "category_id (SET NULL on delete)"
    family_members |o--o{ expenses : "contributor_id (SET NULL on delete)"
    expenses ||--o{ expense_audit_log : "expense_id (trigger snapshots)"
```

### How Each Table Relates

| Table | Primary Key | Foreign Keys & Delete Behavior | Purpose |
| :--- | :--- | :--- | :--- |
| **`auth.users`** *(Supabase built-in)* | `id` (`uuid`) | — | Stores login credentials, hashed passwords, and JWT session identity. Public signup is disabled (`enable_signup = false`). |
| **`public.user_profiles`** | `id` (`uuid`) | `id → auth.users(id)` `ON DELETE CASCADE` | 1:1 user settings: `display_name`, `role` (`admin` / `member` / `guest`), `currency`, `monthly_budget`, `retention_days`, `theme`. Created automatically by the `on_auth_user_created` trigger. |
| **`public.family_members`** | `id` (`uuid`) | `owner_user_id → auth.users(id)` `ON DELETE CASCADE`<br>`member_user_id → auth.users(id)` `ON DELETE SET NULL` | Household member roster owned by the Admin (`display_name`, `relation`, `email`, `role`, `avatar_color`). Links invited login accounts to the household by `member_user_id` or case-insensitive `email`. |
| **`public.categories`** | `id` (`uuid`) | `user_id → auth.users(id)` `ON DELETE CASCADE` | Updatable spending categories (`name`, `color`, `icon`, `monthly_limit`, `is_default`). Unique per `(user_id, lower(name))`. Deleting a category sets `expenses.category_id` to `NULL` while preserving `expenses.category_name`. |
| **`public.expenses`** | `id` (`uuid`) | `user_id → auth.users(id)` `ON DELETE CASCADE`<br>`category_id → categories(id)` `ON DELETE SET NULL`<br>`contributor_id → family_members(id)` `ON DELETE SET NULL` | Main expense ledger. Stores snapshot labels (`category_name`, `contributor_name`) so historical reports never break if a category/member is renamed or removed. Includes `payment_method`, `is_recurring`, `recurring_frequency`, `due_day`, `last_paid_period` (`YYYY-MM`), `paid_by_name`, `paid_at`, `visibility`, `idempotency_key`, optimistic `version`, and soft-delete `deleted_at`. |
| **`public.expense_audit_log`** | `id` (`bigint`) | `user_id → auth.users(id)` `ON DELETE CASCADE` | Append-only immutable audit log written exclusively by the `trg_expenses_audit` (`SECURITY DEFINER`) trigger on every `INSERT`, `UPDATE`, `SOFT_DELETE`, `RESTORE`, and `HARD_DELETE`. No client `INSERT`/`UPDATE`/`DELETE` policies exist. |

### Key Postgres Helper Functions & Triggers
- **`private.get_member_role(p_owner_id uuid)`**: Lives in the non-exposed `private` schema and determines a signed-in user's role (`admin`, `member`, `guest`, or `null`) by checking if they are `owner_user_id` (`admin`) or matching a row in `family_members` via `member_user_id = auth.uid()` OR `lower(email) = lower(auth.jwt() ->> 'email')`.
- **`trg_expenses_before_update`**: Automatically updates `updated_at`, increments `version` (for optimistic concurrency checks), and prevents reassigning `user_id`.
- **`trg_expenses_audit`**: Writes before/after JSON snapshots to `expense_audit_log`.
- **`get_expense_summary(p_start, p_end)`**: Server-side aggregated category/total summary RPC.
- **`get_quarterly_comparison(p_year)`**: Server-side Q1–Q4 comparison (selected year vs previous year) RPC.
- **`export_user_snapshot()`**: Generates a portable JSON backup of profile, categories, expenses, and recent audit log.
- **`purge_expired_soft_deletes()`**: Service-role-only retention cleanup job for expired Trash items.

---

## How Login & Role Auto-Detection Work

There is **no public Sign Up** and **no manual role picker** in the UI. Every user enters only their **email and password**.

### Production Flow (Live Supabase)
1. User enters email & password on `/login` (`supabase.auth.signInWithPassword`).
2. `src/hooks.server.ts` verifies every request server-side with `supabase.auth.getUser()` (never trusting client cookies or `getSession()` alone) and redirects unauthenticated users from all protected routes back to `/login`.
3. `loadFromSupabase()` loads `user_profiles`, `family_members`, `categories`, and `expenses`.
   - If the signed-in user owns the household (`owner_user_id = user.id`), their role is **`admin`**.
   - If their email matches a `family_members` row added by the Admin, their role is automatically set to that row's **`member`** or **`guest`** role.
4. Postgres RLS enforces those exact permissions on every query — even if someone calls the API directly.
5. After login, the user lands on `/welcome` (time-based greeting + role badge + **`Go →`** button) and proceeds to `/dashboard`.

### Dev-Only Local Vault Flow (`pnpm dev` without `.env`)
- When `PUBLIC_SUPABASE_URL` / `PUBLIC_SUPABASE_ANON_KEY` are not set during local development (`dev === true`), the app runs in **Local Vault Mode** backed by `localStorage` with pre-seeded sample data.
- Entering one of the dev emails automatically detects the matching role (any 6+ character password works in dev; unlisted emails are rejected):
  - `alex.rivera@logismos.app` → `admin`
  - `priya.rivera@logismos.app` → `member`
  - `rohan.rivera@logismos.app` → `member`
  - `meera.guest@logismos.app` → `guest`
- **Production Safety**: In `pnpm run build` / production (`!dev`), all Local Vault login paths, seed data, and the dev email hint component (`DevVaultHint.svelte`) are **completely disabled and tree-shaken out of the production bundle**.

### Authorized Access Matrix

| Area / Table | Admin (`admin`) | Home Member (`member`) | Guest (`guest`) |
| :--- | :---: | :---: | :---: |
| **`expenses` (`admin_only`)** | Read / Write / Delete | Hidden | Hidden |
| **`expenses` (`family`)** | Read / Write / Delete | Read / Write / Soft-Delete | Hidden |
| **`expenses` (`guest_summary`)** | Read / Write / Delete | Read / Write / Soft-Delete | Read-Only |
| **Mark Regular Bills `Paid` / `Paid?`** | Yes | Yes | Read-Only |
| **Custom History (`/history`)** | Full (all visible rows) | Shared (`family` + `guest_summary`) | Restricted |
| **Custom Analytics (`/analytics-studio`)** | Full (all visible rows) | Shared (`family` + `guest_summary`) | Restricted |
| **`family_members` (`/family`)** | Read / Add / Edit / Remove | Read-Only (roster + totals) | Restricted |
| **`categories` (`/settings`)** | Read / Add / Rename / Edit / Delete | Read via dropdowns only | Read via labels only |
| **`expense_audit_log` & Trash (`/recovery`)** | Full access + Restore / Purge | Restricted | Restricted |
| **Permanent `HARD_DELETE`** | Yes | Blocked by RLS & UI | Blocked by RLS & UI |
| **Profile (`/profile`)** | Own name, theme & stats | Own name, theme & stats | Own name, theme & stats |

---

## How to Connect Live Serverless Supabase

### 1. Create a Supabase Project
Create a new project at https://supabase.com and copy your **Project URL** and **Anon Key** from **Project Settings → API**.

### 2. Run All 4 SQL Migrations in Order
Open **SQL Editor** in your Supabase Dashboard (or use the Supabase CLI `supabase db push`) and run these files **in exact order**:
1. `supabase/migrations/20261226000001_init_expense_monitor.sql` *(base tables, triggers, audit log, RLS)*
2. `supabase/migrations/20261226000002_hardening_and_backup_views.sql` *(summary & backup RPCs, retention cleanup)*
3. `supabase/migrations/20261226000003_family_rbac_recurring.sql` *(`family_members`, contributors, recurring bills, visibility, RBAC RLS, quarterly RPC)*
4. `supabase/migrations/20261226000004_recurring_payment_updates.sql` *(monthly `last_paid_period`, `paid_by_name`, `paid_at`)*

### 3. Configure `.env`
Copy `.env.example` to `.env` in the project root:
```env
PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
PUBLIC_SUPABASE_ANON_KEY=your-public-anon-key
ALLOWED_ORIGIN=http://localhost:5173
```
> **Security rule:** Never place your `service_role` key inside any `PUBLIC_` variable or frontend code.

### 4. Disable Public Signups & Create Users (Admin-Only)
1. In **Supabase Dashboard → Authentication → Sign In / Providers**, turn **OFF** *"Allow new users to sign up"*. *(Also set to `enable_signup = false` in `supabase/config.toml`.)*
2. Under **Authentication → Users → Add User**, create your **Admin** login (email + password). The `on_auth_user_created` trigger automatically creates their `user_profiles` row and default categories.
3. Log into Logismos as Admin, open **Family (`/family`)**, and add each family member or guest with their exact **email** and **role** (`member` or `guest`).
4. Create matching login credentials for those invited emails in **Supabase Dashboard → Authentication → Users → Add User**. When they sign in, `get_member_role()` and the app automatically detect their exact authorized role and tables.

### 5. Deploy Serverless Edge Functions *(Optional)*
```powershell
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy expenses
supabase functions deploy export-backup
supabase functions deploy health --no-verify-jwt
```
Enable **Point-in-Time Recovery (PITR)** / daily automated backups under **Database → Backups** for database-level redundancy.

---

## Project Structure

```text
├── .npmrc                              # Project-local pnpm store/cache isolation
├── .env.example                        # Public Supabase env template
├── vite.config.ts                      # SvelteKit 3, Tailwind v4, CSP nonces & Vitest
├── tsconfig.json                       # Extends $app/tsconfig
├── src/
│   ├── hooks.server.ts                 # Auth verification, prod route guard & security headers
│   ├── app.css                         # Groww-inspired theme tokens & print styles
│   ├── lib/
│   │   ├── components/                 # Charts, AppShell, ExpenseModal, DetailDrawer, Toasts
│   │   ├── data/seed.ts                # Dev-only sample data (tree-shaken in production)
│   │   ├── stores/                     # Svelte 5 rune stores (workspace, toast)
│   │   ├── supabase/                   # SSR & browser Supabase clients
│   │   ├── utils/                      # Security, retry backoff, formatting, analytics
│   │   └── validation.ts               # Shared Zod schemas
│   └── routes/
│       ├── login/                      # Invite-only Login screen (auto role detection)
│       ├── welcome/                    # Time-based greeting screen + Go → button
│       ├── history/                    # Full-width Custom Expense History tab
│       ├── analytics-studio/           # Full-width Custom Analytics Studio tab
│       └── (app)/                      # AppShell routes (dashboard, expenses, analytics, family, profile, recovery, settings)
└── supabase/
    ├── config.toml                     # Supabase local CLI config (enable_signup = false)
    ├── migrations/                     # 4 ordered SQL migrations (schema, RLS, RBAC, recurring paid)
    └── functions/                      # Deno Edge Functions (expenses, export-backup, health)
```

---

## Branching & Release Flow (`dev → test → main`)

All changes must flow strictly in order:

```text
feature/* (optional) → dev → test → main
```

- **`dev`**: Active development branch (commit work here or merge feature branches into `dev`).
- **`test`**: Staging/verification branch — **only** pull requests from `dev` may merge into `test`.
- **`main`**: Production branch — **only** pull requests from `test` may merge into `main`.

This rule is enforced automatically by:
1. **GitHub Actions** ([branch-flow.yml](.github/workflows/branch-flow.yml)), which validates the PR source/target branch and runs `pnpm run test` + `pnpm run build`.
2. **GitHub Branch Protection Rules** on `main` and `test` (PR required, required status checks, no force-push, no deletion, direct pushes blocked).

### Typical Promotion Commands
```powershell
# 1. Work on dev
git checkout dev
git add .
git commit -m "feat: your change"
git push origin dev

# 2. Promote dev -> test
gh pr create --base test --head dev --title "Promote dev to test"

# 3. After checks pass, merge test -> main
gh pr create --base main --head test --title "Release test to main"
```

---

## Scripts

```powershell
pnpm install   # Install dependencies (project-local store via .npmrc)
pnpm dev       # Start local dev server (http://localhost:5173)
pnpm test      # Run Vitest unit tests (security, validation, retry, analytics)
pnpm build     # Production build (strips dev-only Local Vault code)
pnpm preview   # Preview production build
pnpm check     # TypeScript check
```
