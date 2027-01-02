import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCityStops,moveCityStop,cityRouteLabel,chronologicalStays } from '../src/lib/trip-city-stops.ts';
const paris={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',city:' Paris, France ',start_date:'2027-06-01',end_date:'2027-06-04'};
const rome={id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',city:'Rome, Italy',start_date:'2027-06-04',end_date:null};
test('multi-country route and blank dates are preserved in selected order',()=>{
  assert.deepEqual(normalizeCityStops([paris,rome]),[{...paris,city:'Paris, France'},rome]);
  assert.deepEqual(normalizeCityStops([]),[]);
  assert.equal(cityRouteLabel(normalizeCityStops([paris,rome])),'Paris → Rome');
  assert.equal(cityRouteLabel(undefined),'');
});
test('invalid city, duplicate id, reversed or impossible dates are rejected',()=>{
  for(const stop of [{...paris,city:' '},{...paris,start_date:'2027-02-30'},{...paris,end_date:'2027-05-31'},{...paris,id:'not-id'}])assert.throws(()=>normalizeCityStops([stop]));
  assert.throws(()=>normalizeCityStops([paris,{...rome,id:paris.id.toUpperCase()}]));
  assert.throws(()=>normalizeCityStops(Array(21).fill(paris)));
});
test('manual ordering and repeat visits remain deterministic',()=>{
  assert.deepEqual(moveCityStop([paris,rome],1,-1),[rome,paris]);
  assert.deepEqual(moveCityStop([paris,rome],0,-1),[paris,rome]);
  assert.equal(normalizeCityStops([paris,{...rome,city:paris.city}]).length,2);
});
test('all confirmed lodging records remain; order is chronological without overwrites',()=>{
  const late={id:'3',status:'confirmed',check_in:'2027-06-05',check_out:'2027-06-08'};
  const early={id:'1',status:'confirmed',check_in:'2027-06-01',check_out:'2027-06-04'};
  const suggested={id:'2',status:'suggested',check_in:'2027-06-01',check_out:'2027-06-04'};
  const undated={id:'4',status:'confirmed',check_in:null,check_out:null};
  assert.deepEqual(chronologicalStays([late,suggested,early,undated]),[early,late,undated,suggested]);
});

test('money snapshots for two confirmed stays keep deposits tied to each property', async()=>{
  const {stayDepositSummary,buildMoneyLedger}=await import('../src/lib/money-ledger.ts');
  const stay=(id)=>({id,trip_id:'trip',payer_id:'owner',title:id,amount_cents:10000,shares:[{user_id:'guest',amount_cents:10000}],currency:'USD',kind:'stay',source_stay_id:id,split_mode:'equal',created_at:'2027-01-02T00:00:00Z'});
  const deposit={id:'dep',trip_id:'trip',payer_id:'guest',recipient_id:'owner',amount_cents:3000,currency:'USD',purpose:'deposit',source_stay_id:'paris',status:'confirmed',created_by:'guest',reviewed_by:'owner',reviewed_at:'2027-01-02T00:00:00Z',created_at:'2027-01-02T00:00:00Z',note:null};
  assert.equal(stayDepositSummary(stay('paris'),[deposit])[0].remainder_cents,7000);
  assert.equal(stayDepositSummary(stay('rome'),[deposit])[0].remainder_cents,10000);
  assert.equal(buildMoneyLedger([stay('paris'),stay('rome')],[deposit])[0].amount_cents,17000);
});
