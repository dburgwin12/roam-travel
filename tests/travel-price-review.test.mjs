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
