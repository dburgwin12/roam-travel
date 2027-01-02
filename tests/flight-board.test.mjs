import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFlightDraft, validFlightDate, flightMinute, localFlightTime, safeFlightName, groupFlightBoard, suggestPickupGroups } from '../src/lib/flight-board.ts';
const uuid='11111111-1111-4111-8111-111111111111';
const draft={
  id:uuid,direction:'arrival',airline:'Example Airline',flightNumber:'AA 123',origin:'dfw',destination:'ctg',
  departureDate:'2027-06-11',departureTime:'09:15',arrivalDate:'2027-06-11',arrivalTime:'15:45',
  terminal:'2',share:false,confirmationCode:'TEST42',
};
const flight=(id,traveler_id,time,{airport='CTG',date='2027-06-11',direction='arrival',share=true}={})=>({
  id,trip_id:'trip',traveler_id,direction,airline:'Example Airline',flight_number:'AA123',
  origin_iata:direction==='arrival'?'DFW':airport,destination_iata:direction==='arrival'?airport:'DFW',
  departure_date:date,departure_time:direction==='departure'?time:'07:00',arrival_date:date,arrival_time:direction==='arrival'?time:'19:00',
  terminal:null,share_with_group:share,created_at:'2027-01-02T00:00:00Z',updated_at:'2027-01-02T00:00:00Z',
});
test('flight input normalizes airports and number; uses local times even across date line',()=>{
  const value=validateFlightDraft(draft);
  assert.equal(value.flightNumber,'AA123');assert.equal(value.origin,'DFW');assert.equal(value.destination,'CTG');
  assert.equal(value.share,false);assert.equal(value.confirmationCode,'TEST42');
  assert.equal(validateFlightDraft({...draft,departureDate:'2027-06-12',arrivalDate:'2027-06-11'}).arrivalDate,'2027-06-11');
  assert.equal(validateFlightDraft({...draft,confirmationCode:''}).confirmationCode,'');
  for(const bad of [{origin:'XX'},{destination:'DFW'},{flightNumber:'not a flight'},{arrivalDate:'2027-02-30'},{arrivalTime:'24:00'},{confirmationCode:'private email@example.com'}])assert.throws(()=>validateFlightDraft({...draft,...bad}));
  assert.equal(validFlightDate('2028-02-29'),true);assert.equal(validFlightDate('2027-02-29'),false);
  assert.equal(flightMinute('15:30:00'),930);assert.equal(localFlightTime('00:30:00'),'12:30 AM');
  assert.equal(localFlightTime('12:30'),'12:30 PM');assert.equal(safeFlightName('person@example.invalid'),'');
});
test('arrivals and departures sort by relevant airport and local date/time',()=>{
  const flights=[flight('b','2','12:15'),flight('a','1','10:45'),flight('c','3','08:30',{direction:'departure'}),flight('d','4','07:00',{airport:'BOG'}),flight('e','5','09:00',{date:'2027-06-12'})];
  const result=groupFlightBoard(flights);
  assert.deepEqual(result.map(group=>[group.direction,group.airport,group.date,group.flights.map(f=>f.id)]),[
    ['arrival','BOG','2027-06-11',['d']],['arrival','CTG','2027-06-11',['a','b']],
    ['arrival','CTG','2027-06-12',['e']],['departure','CTG','2027-06-11',['c']],
  ]);
});
test('pickup windows use shared distinct-traveler arrivals, exact 90 min span, same airport and date',()=>{
  const flights=[
    flight('a','one','09:00'),flight('b','two','10:30'),flight('c','three','11:40'),
    flight('private','four','09:05',{share:false}),flight('different','five','09:05',{airport:'BOG'}),
    flight('next','six','09:30',{date:'2027-06-12'}),flight('depart','seven','09:15',{direction:'departure'}),
  ];
  const result=suggestPickupGroups(flights);
  assert.equal(result.length,1);assert.deepEqual(result[0].flights.map(f=>f.id),['a','b']);
  assert.equal(result[0].travelerCount,2);assert.equal(result[0].firstTime,'09:00');assert.equal(result[0].lastTime,'10:30');
});
test('one traveler’s multiple records are not another passenger; later overlapping possibilities remain eligible',()=>{
  const flights=[flight('a','one','09:00'),flight('b','one','10:20'),flight('c','two','10:35')];
  assert.deepEqual(suggestPickupGroups(flights)[0].flights.map(f=>f.id),['b','c']);
  assert.deepEqual(suggestPickupGroups(flights.slice(0,2)),[]);
  const midnight=[flight('late','one','23:45'),flight('early','two','00:15',{date:'2027-06-12'})];
  assert.deepEqual(suggestPickupGroups(midnight),[]);
});
