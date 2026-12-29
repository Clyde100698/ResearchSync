# ResearchSync

**AI-Assisted Centralized Research Title Checking and Adviser Communication System**
Central Philippines State University (CPSU) Main Campus

## What it does

| Objective (Chapter 1) | Where in the system |
| --- | --- |
| Centralized storage and management of existing research titles | **Research Repository** (each college's Department Staff imports its own titles from Excel/CSV) |
| AI-assisted checking for existing or similar titles | **Check a Title**: Sentence-BERT meaning match plus trigram wording match, with suggestions |
| Communication between advisers and advisees | **Messages** (realtime, with file attachments) and **Title Reviews** (approve, needs revision, not approved, with feedback) |
| Access to abstracts of previous studies | **Abstract viewer**: abstract only, never the full paper; each view is logged |
| Activity log of actions, feedback, revisions and responses | **Activity Log**: append-only, written by database triggers, filterable, exports to CSV |

Roles:

- **RDEC** (Research, Development and Extension Center; super admin): creates the **Department Staff** account of each college, reads the activity log of the whole campus, and runs Settings (AI levels, colleges, programs). It does not encode records itself.
- **Department Staff** (one per college, the college admin): encodes everything for the college: adviser and student group accounts, assigns **Program Coordinators**, sets each adviser's advisee limit and whether they are accepting groups, assigns or changes advisers, and keeps the college's research titles in the repository.
- **Program Coordinator**: an adviser assigned to one or more programs. A program can have one or several coordinators (e.g. CAS can have one per program, or one person for all three). The coordinator oversees the groups of their programs (advisers, requests, titles, activity), decides their change-of-adviser requests and can change their adviser. Programs without a coordinator are handled by the staff. Coordinators also advise groups.
- **Research Adviser**: accepts or declines group applications, reviews titles and messages advisees.
- **Student group**: one account per group, held by the project manager, who lists the other members. The group applies to an adviser and can request a change of adviser.

**Carry over:** when the adviser changes (approved request or the coordinator's direct change), every title of the group moves to the new adviser with its full history. Coordinator records belong to the program, not the person: when the staff removes or replaces a program's coordinator, the new one sees the program's full history, and a person left with no programs goes back to being a regular adviser (keeping their advisees).

**Completing a study:** there is no school-year cycle, because a study can run from 3rd to 4th year and colleges differ. When a group has finished and defended, its adviser (or the department staff / program coordinator) opens the approved title and clicks **Mark research as completed**, pasting the final abstract. The study goes into the Research Repository (so later groups are checked against it), the adviser's slot is freed, and the group account becomes read-only. Staff or the coordinator can reopen a group marked by mistake.

The AI never approves titles; only the group's current adviser does.

## Tech stack (all free tiers)

- **Next.js 16** (App Router, TypeScript, Tailwind CSS 4), hosted on **Vercel**
- **Supabase**: PostgreSQL with **pgvector** and **pg_trgm**, Auth, Realtime, Storage, Row-Level Security
- **AI**: `all-MiniLM-L6-v2` Sentence-BERT model (384-dimensional embeddings) run in the browser with
  **transformers.js** in a Web Worker. No API key and no cost. The model (~23 MB) downloads once and is then cached.

### How the similarity score works

1. The title is converted to a 384-number vector by Sentence-BERT (mean pooling, normalized).
2. `match_titles()` in Postgres finds the nearest titles by **cosine similarity** (HNSW index) and by
   **trigram similarity** (exact or near-exact wording).
3. Score = the higher of the two. The label comes from thresholds the RDEC can change in Settings:
   Possible duplicate ≥ 85%, Highly similar ≥ 70%, Related ≥ 50%, otherwise Unique.
4. Rule-based suggestions check the title length, vague openers, setting/respondents, acronyms, and the words it shares with the closest study.

## Setup

1. Create a free project at [supabase.com](https://supabase.com).
2. In the project, open **SQL Editor**, then paste and run [`supabase/schema.sql`](supabase/schema.sql). It already includes the API grants; [`supabase/grants.sql`](supabase/grants.sql) is the same grants block on its own, for a database created before they were added.
   Then run the migrations in order, **each as its own run**:
   1. [`supabase/migrations/001_coordinator_role.sql`](supabase/migrations/001_coordinator_role.sql) (adds the coordinator role; Postgres needs this committed before it is used)
   2. [`supabase/migrations/002_coordinator_flow.sql`](supabase/migrations/002_coordinator_flow.sql) (coordinators, applications, change requests, limits, carry over, group members)
   3. [`supabase/migrations/003_carry_over_access.sql`](supabase/migrations/003_carry_over_access.sql) (after a change of adviser, only the new adviser sees the titles)
   4. [`supabase/migrations/004_staff_role.sql`](supabase/migrations/004_staff_role.sql) (adds the staff role; run it alone)
   5. [`supabase/migrations/005_department_staff.sql`](supabase/migrations/005_department_staff.sql) (Department Staff permissions)
   6. [`supabase/migrations/006_program_coordinators.sql`](supabase/migrations/006_program_coordinators.sql) (first and last names; coordinators per program)
   7. [`supabase/migrations/007_group_completion.sql`](supabase/migrations/007_group_completion.sql) (marking a group's research as completed)
   8. [`supabase/migrations/008_student_program.sql`](supabase/migrations/008_student_program.sql) (every student group must belong to a program of its college)
3. **Authentication → Sign In / Providers → Email**: turn **off** "Confirm email" if you want students to sign in right away (recommended for pilot testing).
4. Copy `.env.example` to `.env.local` and fill in the values from **Project Settings → API**.
5. Install and run:
   ```bash
   npm install
   npm run dev
   ```
6. Create the first RDEC account: sign up at `/signup`, then run in the SQL Editor:
   ```sql
   update profiles set role = 'research_office' where email = 'you@example.com';
   ```
7. Sign in as the RDEC. In **Department Staff**, create the staff account of each college.
8. Each staff member signs in, creates the college's advisers in **My College**, assigns program coordinators in **Program coordinators**, and sets advisee limits.
   In **Research Repository → Import Excel/CSV** they upload their college's part of the data bank
   (or [`supabase/sample_titles.csv`](supabase/sample_titles.csv) for testing; a staff import is always filed under the staff's own college).
9. Student groups sign up, then apply to an adviser from **My Adviser**.

### Automated test

```bash
node --env-file=.env.local scripts/seed-test-accounts.mjs   # once: staff, coordinator and a second adviser (CCS)
node --env-file=.env.local scripts/e2e-test.mjs
```

## Deploy to Vercel

1. Push this folder to GitHub.
2. In Vercel, choose **New Project**, import the repository, and leave the framework preset as Next.js.
3. Add the three environment variables from `.env.local`.
4. Deploy. In Supabase, go to **Authentication → URL Configuration** and set the Site URL to the Vercel URL.

## Data bank import format

Excel (.xlsx) or CSV with a header row. Only `title` is required.

| title | abstract | authors | year | department | program | keywords |
| --- | --- | --- | --- | --- | --- | --- |

`department` can be the code (e.g., `CCS`) or the full college name. Duplicate titles are skipped.
