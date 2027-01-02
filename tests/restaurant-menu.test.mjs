import test from 'node:test';
import assert from 'node:assert/strict';
import { safeRestaurantMenuUrl } from '../src/lib/travel-import.ts';

test('public restaurant menu page, PDF and language query are preserved',()=>{
  assert.equal(safeRestaurantMenuUrl('https://restaurant.com/menu'),'https://restaurant.com/menu');
  assert.equal(safeRestaurantMenuUrl('https://restaurant.com/files/dinner.pdf?lang=en#dinner'),'https://restaurant.com/files/dinner.pdf?lang=en#dinner');
  assert.equal(safeRestaurantMenuUrl('https://restaurant.com/menu?id=123&utm_source=chatgpt'),'https://restaurant.com/menu?id=123');
});
test('optional menu can be cleared and rejects dangerous or private links',()=>{
  for(const value of ['',null,undefined,'javascript:alert(1)','http://restaurant.com/menu','https://user:pass@restaurant.com/menu','https://localhost/menu','https://127.0.0.1/menu','https://airbnb.com/trips/private','https://restaurant.com/account/menu','https://restaurant.com/menu?token=private','https://restaurant.com/menu?email=private','https://restaurant.com/menu#access_token=private'])assert.equal(safeRestaurantMenuUrl(value),null,value);
});
