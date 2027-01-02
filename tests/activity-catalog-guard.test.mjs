import test from 'node:test';
import assert from 'node:assert/strict';
import {activityCatalogNeedsSelection,normalizedActivityOcrLabels,cleanActivityDuration} from '../src/lib/activity-catalog-guard.ts';
import {parseTravelDetails,importedPricing} from '../src/lib/travel-import.ts';

// Synthetic structural fixtures, based on independently observed real source
// layouts, but no operator text, artwork, pricing or identifying details copied.
const catalogFixtures=[
 ['multi-tour nested rows','Type of Tour Included Price per person\nDaily Harbor option $125\nType of Tour Included Price per person\nMuseum option $65\nTour: Harbor museum TERMS & CONDITIONS'],
 ['catalog table split across rows','ACTIVITIES & EXCURSIONS PRICE LIST\nMin. Max. Price per person\nActivity: Duration Person in USD\nExample Harbor tour 3 hours USD 41'],
 ['multi-price columns','DAILY TOURS\nBay Tour Mountain Tour\n$55 per person $62 per person\nPRIVATE TOURS'],
 ['conflicting explicit names','Activity name: Bay Tour\nActivity name: Mountain Tour\nDuration: 4 hours'],
 ['mixed columns','Tour: Bay Tour for the group Museum Option TERMS & CONDITIONS\nPrice: USD 45'],
];
test('catalog ambiguity blocks automatic single-activity selection',()=>{
 for(const [label,fixture] of catalogFixtures)assert.equal(activityCatalogNeedsSelection(fixture).needsSelection,true,label);
});

test('single activity with explicit facts or pricing tiers is not incorrectly flagged as a multi-activity catalog',()=>{
 for(const fixture of [
  'Activity name: Harbor walking tour\nLocation: Example City\nDuration: 4 hours\nPrice per person: USD 65',
  'Trip Details\nPrice\nMorning & afternoon:\nAdults: $55\nChildren: $35\nDuration\n3.5 hours',
  'Example Cove Kayaking Tour\n4.8/5\nFrom\nUSD 50\nper person\nDuration: 3 hours',
  'Example two-day walking tour\nDay 1: Walk\nDay 2: Boat\nDuration: 2 days\nPrice per person: USD 125',
 ])assert.equal(activityCatalogNeedsSelection(fixture).needsSelection,false,fixture);
});

test('clean adjacent duration columns without guessing multiple values',()=>{
 assert.equal(cleanActivityDuration('8 hours Departure: 9:00 am Arrival: 5:00 pm'),'8 hours');
 assert.equal(cleanActivityDuration('4 days / Kayaking Level: 3 / Physical Level: Moderate'),'4 days');
 assert.equal(cleanActivityDuration('2 hrs 30 minutes'),'2 hrs 30 minutes');
 assert.equal(cleanActivityDuration('3–4 hours'),'3–4 hours');
 assert.equal(cleanActivityDuration('About all day'),undefined);
 assert.equal(cleanActivityDuration('4 hours 7 hours'),undefined);
});

test('normalize exact OCR icon-prefixed headings while leaving tiered prices unguessed',()=>{
 const original='Trip Details\n[8] Price\nAdults: $75\nYouth: $45\nChildren: Free\n@® Meeting point\n100 Example Avenue, Sample City\nX Duration\n3.5 hours';
 const normalized=normalizedActivityOcrLabels(original);
 assert.equal(activityCatalogNeedsSelection(normalized).needsSelection,false);
 const parsed=parseTravelDetails(normalized,{kind:'activity',expectedCurrency:'USD'});
 assert.equal(parsed.duration,'3.5 hours');assert.equal(parsed.location,'100 Example Avenue, Sample City');
 assert.equal(importedPricing(normalized,parsed,'activity'),null);
 assert.equal(normalizedActivityOcrLabels('X Tour\n@ Email\n[8] Name'),'X Tour\n@ Email\n[8] Name');
});
