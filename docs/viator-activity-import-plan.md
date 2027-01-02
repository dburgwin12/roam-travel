# Viator activity import (staged, not released)

## Current status
Roam is preparing a free Viator Basic Affiliate API integration. No partner API key is configured, and no live partner calls, real import, price or photo delivery is claimed.

The staged adapter is deliberately not exposed to clients: `src/lib/viator-import.ts` resolves exact product codes from known Viator product links, calls only the official read-only products and availability endpoints with a server-provided key, matches response identity, resolves primary destination using the official taxonomy, preserves the provider's retail starting price and currency, and selects only an explicit cover candidate from the official API. No page scraping or booking action. All keys are server-only.

## Live benchmark candidates
Public product links were found in current provider search results. Exact URL identity is tested; live API and in-app field accuracy are **not tested** until a partner key is available.

| Location | Product type | Viator product code |
|---|---|---|
| Cartagena, Colombia | Rosario Islands boating | 366502P3 |
| Tokyo, Japan | Shinjuku food tour | 5507368P3 |
| Rome, Italy | Colosseum guided visit | 15932P15 |
| Rome, Italy | Ancient Rome guided/audio options | 3731COLOSSEUM |
| Rome, Italy | English Canadian locale link | 169766P7 |
| Paris, France | River and canal cruise | 3001CRUISE |
| Sydney, Australia | Blue Mountains nature excursion | 8129P1 |

The links are in `tests/viator-import.test.mjs`. Fixtures are intentionally synthetic and verify code identity, API response schema handling, rate/price/currency semantics, missing price, mismatched products, bad destinations, cover URL allowlist (both exact CDN hostnames documented in Viator’s examples, with strict paths and no query parameters; missing and ambiguous covers remain unset), fixed API origin, no redirects, no keys forwarded to public pages, and safe no-credential and denied-access outcomes.

## Before enabling
1. Finish the free affiliate setup with the owner. Confirm API Basic Access and content/storage requirements, especially photos, description and affiliate attribution. No credential sent in chat or committed.
2. Use separate Roam Vercel server-only environment variable, only in preview initially. Maintain destination taxonomy on the provider's recommended weekly refresh and verified missing-ID update, not every import. Use an authenticated same-origin route, hard payload/time/response limits, server-side per-user and project quota controls, and no raw secret URLs or API payload logs.
3. Preserve exact provider-returned affiliate link without exposing raw user query strings. Existing generic link storage strips query parameters, so make a separately validated affiliate link field or explicit partner-specific policy rather than blindly reusing generic canonicalization. Do not embed provider content permanently until verified with license/account terms; label price as an imported starting estimate, not a booking, live guarantee, or amount owed in Roam’s expense ledger. Basic access offers a schedule summary, not definitive availability/check quotes. Verify the exact-product cover URL and applicable content-use rules before displaying or retaining it.
4. Run each real URL through official API (exact product code) and compare name, primary destination, duration, starting currency/price, cover and source URL against public listing. Then run the actual add-activity preview UI as a disposable test traveler. Test blocked, unavailable, option/multiple price and unsupported URLs too.
5. Ship only after live authenticated tests, rights/attribution verification and review. None of this staged adapter is active in production.

References: [Viator Affiliate Basic Access](https://partnerresources.viator.com/travel-commerce/affiliate/), [official Partner API reference](https://docs.viator.com/partner-api/technical/), [Basic Access implementation path](https://partnerresources.viator.com/travel-commerce/affiliate/basic-access/golden-path/).
