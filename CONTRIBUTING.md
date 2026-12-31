# Roam coding guidelines

Roam should be easy for a new developer to understand and change.

## Principles

1. Prefer readable code over clever code. Write for the next person reading it.
2. Give variables and functions descriptive names (`addExperienceToTrip`, not `toggle`).
3. Keep components focused on one responsibility. Extract components when a page becomes difficult to scan.
4. Put reusable UI in `src/components`, sample content and constants in `src/data`, shared types in `src/types`, and Supabase calls in `src/lib`.
5. Keep business logic separate from rendering. Prefer small named functions over long inline event handlers.
6. Use TypeScript interfaces/types for important domain objects; avoid `any` and unnecessary generics.
7. Use straightforward React state and props before introducing global state or new dependencies.
8. Add comments to explain non-obvious decisions and tradeoffs, not self-explanatory lines.
9. Handle loading, empty, and error states clearly. Never silently swallow errors.
10. Keep formatting consistent. Run `npm run lint`, `npm run typecheck`, and `npm run build` before merging when dependencies and CI are available.

## Naming

- React components: `ExperienceCard.tsx`, `TripPlanner.tsx`.
- Functions and variables: `camelCase`, with action-oriented function names.
- Domain types: `Experience`, `GroupTrip`, `TripMember`.
- Environment variables: uppercase; only `NEXT_PUBLIC_` values may be exposed in browser code.

## Pull request expectations

Describe what changed, why it changed, how it was tested, and any limitations. Keep changes focused. Avoid merging unverified work into `main`.

## Initial refactor priority

The first prototype intentionally began in one page file. Before adding substantial features, split `src/app/page.tsx` into small components (navigation, hero, filters, experience cards, itinerary, invitation dialog), extract sample experiences to `src/data`, and move shared types to `src/types`. Avoid changing behavior during this cleanup.
