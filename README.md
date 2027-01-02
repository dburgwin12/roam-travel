# Roam

A Cartagena group travel planning app, built independently from KitchenXP.

## Getting started

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. The illustrative landing-page discovery works without Supabase credentials. Signed-in trips use Supabase for real persistence.

## Stack

Next.js App Router, TypeScript, React, Supabase auth, database and private photo storage, Vercel.

## Supabase

Create a **new** Supabase project for Roam. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` locally and in Vercel. Do not commit `.env.local`. The feature preview uses the dedicated Roam database, secure invitations and role-based access.

## Deploy

Import `dburgwin12/roam-travel` as a **new** Vercel project, select Next.js, and add the same environment variables when the Supabase project is ready. Never reuse KitchenXP credentials or deployment settings.

## Status

The signed-in preview supports real group trips, secure invitations, organizer approvals, activity voting, accommodations, password recovery, and deterministic [travel imports](docs/travel-imports.md). Landing-page prices and experiences are illustrative, not live bookings. No production launch or paid services are assumed.
