import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFlightImport} from '../src/lib/flight-import.ts';
const itinerary=`Flight: AA 123
Airline: American Airlines
Departure
Dallas (DFW)
Thu, August 5, 2027
9:15 AM
Terminal D
Gate D22
Arrival
Miami (MIA)
August 5, 2027
1:25 PM
Terminal N
Gate A10
Confirmation code: SAMPLE42
Passenger: Example Traveler
Ticket number: 0000000000000`;
test('explicit origin and destination airport schedules, gates and terminals, no PII',()=>{
  assert.deepEqual(parseFlightImport(itinerary),[{flightNumber:'AA123',airline:'American Airlines',origin:'DFW',departureDate:'2027-08-05',departureTime:'09:15',departureTerminal:'D',departureGate:'D22',destination:'MIA',arrivalDate:'2027-08-05',arrivalTime:'13:25',arrivalTerminal:'N',arrivalGate:'A10',confirmationCode:'SAMPLE42'}]);
});
test('multiple flight legs are kept separate, no cross-segment gate/date guessing',()=>{
  const results=parseFlightImport(itinerary+'\nFlight: AA 456\nAirline: American Airlines\nDeparture: MIA\nDeparture date: 2027-08-05\nDeparture time: 15:20\nArrival: CTG\nArrival date: 2027-08-06\nArrival time: 00:05');
  assert.equal(results.length,2);assert.equal(results[0].arrivalGate,'A10');assert.equal(results[1].origin,'MIA');assert.equal(results[1].arrivalDate,'2027-08-06');assert.equal(results[1].arrivalGate,undefined);assert.equal(results[1].departureGate,undefined);
});
test('ambiguous dates, contradictory times and TBD gate stay blank',()=>{
  const [r]=parseFlightImport('Example Airlines AB123\nDepart: DFW\nDate: 8/5/27\nTime: 9:15\nGate TBD\nArrival: CTG\nDate: Aug 5\nTime: 13:00\nTime: 14:00');
  assert.equal(r.departureDate,undefined);assert.equal(r.arrivalDate,undefined);assert.equal(r.departureTime,undefined);assert.equal(r.arrivalTime,undefined);assert.equal(r.departureGate,undefined);
});
test('duplicate screenshots deduped; private standalone booking codes not counted as flight numbers',()=>{
  assert.equal(parseFlightImport(itinerary+'\n'+itinerary).length,1);
  assert.equal(parseFlightImport('Booking reference\nAB123\nPassenger name\nJane Doe').length,0);
});
test('unrelated document and unsafe fake flight identifier do not become booking rows',()=>{
  assert.deepEqual(parseFlightImport('Hotel confirmation\n123 North Street\nGate TBD'),[]);
});
