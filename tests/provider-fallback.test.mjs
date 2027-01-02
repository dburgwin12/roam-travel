import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyTravelUrl, parseTravelDetails, importedPricing } from '../src/lib/travel-import.ts';
import { canonicalTripcomUrl, importTripcomActivity } from '../src/lib/tripcom-import.ts';
import { wikipediaActivityRequest, importPublicActivity } from '../src/lib/public-activity-import.ts';

// Representative public activity facts observed in provider search results.
// These are labeled, traveler-entered facts, not remotely scraped pages.
const cases = [
  {
    provider: 'Viator',
    url: 'https://www.viator.com/tours/Cartagena/Boat-Tour-in-the-Rosario-Islands-with-Lunch/d4498-366502P3',
    text: 'Activity name: Rosario Islands Boat Tour\nLocation: Cartagena, Colombia\nFrom: USD 110.00',
    details: { name: 'Rosario Islands Boat Tour', location: 'Cartagena, Colombia', price: 110, priceIsFrom: true, currency: 'USD' },
    pricing: { price: '110', currency: 'USD', priceBasis: 'unspecified' },
  },
  {
    provider: 'GetYourGuide',
    url: 'https://www.getyourguide.com/cartagena-l362/tour-of-the-5-best-islands-of-the-rosary-bioluminescent-pl-t481807/',
    text: 'Activity name: 5 Island Boat Tour with Night Bioluminescent Stop\nLocation: Cartagena, Colombia\nDuration: 13 hours',
    details: { name: '5 Island Boat Tour with Night Bioluminescent Stop', location: 'Cartagena, Colombia', duration: '13 hours' },
    pricing: null,
  },
  {
    provider: 'Klook',
    url: 'https://www.klook.com/activity/107805-tour-from-cartagena-to-baru-islands-plankton/',
    text: 'Activity name: Cartagena Oceanarium & Playa Blanca Day Tour\nLocation: Cartagena, Colombia\nPrice: US$ 85.75',
    details: { name: 'Cartagena Oceanarium & Playa Blanca Day Tour', location: 'Cartagena, Colombia', price: 85.75, currency: 'USD' },
    pricing: { price: '85.75', currency: 'USD', priceBasis: 'unspecified' },
  },
];

for (const item of cases) {
  test(`${item.provider} link is preserved for reference without direct provider fetch`, async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('External fetch not permitted'); });
    assert.deepEqual(classifyTravelUrl(item.url + '?token=removed#tracking'), { kind: 'public', url: item.url });
    assert.equal(canonicalTripcomUrl(item.url), null);
    assert.equal(wikipediaActivityRequest(item.url), null);
    assert.equal(await importTripcomActivity(item.url), null);
    assert.equal(await importPublicActivity(item.url), null);
    assert.equal(fetch.mock.callCount(), 0);
  });

  test(`${item.provider} locally pasted facts are editable, with no inferred price basis`, () => {
    const parsed = parseTravelDetails(item.text, { kind: 'activity' });
    assert.deepEqual(parsed, item.details);
    assert.deepEqual(importedPricing(item.text, parsed, 'activity'), item.pricing);
  });
}
