# Men Kada? (مين قدا؟)

> **مين قدا؟** — لعبة وتطبيق تفاعلي جماعي باللغة العربية يعتمد على التحديات والأسئلة التنافسية بين الأصدقاء مع نظام غرف مباشر ولوحة تحكم متكاملة.

A real-time multiplayer Arabic trivia and challenge game platform built with a modern frontend workspace and Supabase backend (PostgreSQL, Edge Functions, and Realtime).

---

## Tech Stack

![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript)
![Supabase](https://img.shields.io/badge/Supabase-Postgres_%26_Edge_Functions-3ECF8E?style=flat-square&logo=supabase)
![Deno](https://img.shields.io/badge/Deno-Edge_Runtime-000000?style=flat-square&logo=deno)
![pnpm](https://img.shields.io/badge/pnpm-Workspaces-F69220?style=flat-square&logo=pnpm)
![Vercel](https://img.shields.io/badge/Vercel-Deployment-000000?style=flat-square&logo=vercel)

---

## Key Features

- **Real-Time Multiplayer Rooms:** Live game state synchronization powered by Supabase Realtime.
- **Edge Functions API:** Secure server-side question management and admin authorization running on Deno.
- **Database Schema & Seeding:** Structured PostgreSQL schema (`supabase_schema.sql`) and seed scripts (`supabase_seed.js`).
- **Automated Verification:** Includes Deno edge tests, real Postgres tests, red-team security checks, and production config auditing.

---

## Project Structure

```text
men_kada/
├── frontend/             # Web application workspace
├── supabase/             # Supabase Edge Functions and configuration
├── scripts/              # Database, security, and production audit scripts
├── supabase_schema.sql   # PostgreSQL database schema
├── supabase_seed.js      # Initial seed data script
├── vercel.json           # Vercel deployment configuration
└── package.json          # Workspace scripts and dependencies
```

---

## Installation & Running Locally

1. **Clone the repository:**
   ```bash
   git clone https://github.com/aboudx77/men-kada.git
   cd men-kada
   ```

2. **Install dependencies:**
   ```bash
   pnpm install
   ```

3. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Add your Supabase URL and keys to `.env`.

4. **Start the development server:**
   ```bash
   pnpm dev
   ```
