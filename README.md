# Roam

A Cartagena group travel planning app, built independently from KitchenXP.

## Getting started

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. The discovery experience and in-memory itinerary work without Supabase credentials. Plans reset on refresh until persistence is connected.

## Stack

Next.js App Router, TypeScript, React, Supabase (planned auth and persistence), Vercel.

## Supabase

Create a **new** Supabase project for Roam. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` locally and in Vercel. Do not commit `.env.local`. A database schema and group invitations are planned next; the UI currently uses demo data.

## Deploy

Import `dburgwin12/roam-travel` as a **new** Vercel project, select Next.js, and add the same environment variables when the Supabase project is ready. Never reuse KitchenXP credentials or deployment settings.

## Status

Initial prototype: responsive landing page, experience discovery, category and text filters, favorites, itinerary add/remove, and invitation placeholder. Prices and experiences are illustrative, not live bookings. Photos are illustrative external Unsplash images.
