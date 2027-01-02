import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTravelDetails, importedPricing, importedStayCapacity } from '../src/lib/travel-import.ts';

test('currency-only or currency-ambiguous text cannot relabel a previous amount',()=>{
  assert.equal(importedPricing('Currency: USD',parseTravelDetails('Currency: USD'),'activity'),null);
  assert.equal(importedPricing('Price: $350',parseTravelDetails('Price: $350'),'activity'),null);
});
test('explicit per-person and total rates have distinct bases',()=>{
  const per='Price per person (COP): 350.000';
  assert.deepEqual(importedPricing(per,parseTravelDetails(per),'activity'),{price:'350000',currency:'COP',priceBasis:'per_person'});
  assert.equal(importedPricing(per,parseTravelDetails(per),'stay'),null);
  const total='Total: USD 2400';
  assert.deepEqual(importedPricing(total,parseTravelDetails(total),'stay'),{price:'2400',currency:'USD',priceBasis:'total'});
  assert.equal(importedPricing('Price: USD 2400',parseTravelDetails('Price: USD 2400'),'stay'),null);
});
test('reservation guest count is not the property maximum capacity',()=>{
  assert.equal(importedStayCapacity('Guest count: 6'),undefined);
  assert.equal(importedStayCapacity('Guest count: 6\nGuest capacity: 8'),8);
});

test('native From estimate with explicit per-person basis is not a stay total', () => {
  const text = 'Example Cove: Kayaking Tour\n4.8/5\nFrom\n$25.06\nper person\nCurrency: USD';
  const parsed = parseTravelDetails(text, { kind: 'activity' });
  assert.deepEqual(importedPricing(text, parsed, 'activity'), { price: '25.06', currency: 'USD', priceBasis: 'per_person' });
  assert.equal(importedPricing(text, parsed, 'stay'), null);
  const ambiguous = 'From\n$25.06\nper person';
  assert.equal(importedPricing(ambiguous, parseTravelDetails(ambiguous, { kind: 'activity' }), 'activity'), null);
});

test('unparseable total header cannot relabel a separate activity rate as a stay total', () => {
  const text = 'Total: USD 100–200\nPrice per person: USD 75';
  const parsed = parseTravelDetails(text, { kind: 'activity' });
  assert.equal(importedPricing(text, parsed, 'stay'), null);
  assert.deepEqual(importedPricing(text, parsed, 'activity'), { price: '75', currency: 'USD', priceBasis: 'per_person' });
});

test('joined OCR From rate and per-person suffix preserve estimate basis', () => {
  const text = 'From $75 per person\nCurrency: USD';
  const parsed = parseTravelDetails(text, { kind: 'activity' });
  assert.equal(parsed.priceIsFrom, true);
  assert.deepEqual(importedPricing(text, parsed, 'activity'), { price: '75', currency: 'USD', priceBasis: 'per_person' });
});

test('sold-out starting-price placeholders never become free activity prices',()=>{
  const text='Activity: Harbor Tour\nFrom\n$0.00\nSold out\nCurrency: USD';
  const details=parseTravelDetails(text,{kind:'activity',expectedCurrency:'USD'});
  assert.equal(importedPricing(text,details,'activity'),null);
});
