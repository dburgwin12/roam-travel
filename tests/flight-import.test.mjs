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

test('ticket-details route cards preserve separated columns and explicit next-day indicators',()=>{
  const raw=`Subject: Turkish Airlines - Ticket Details
Reservation code
FAKE99
Flight details
London (LHR) - Istanbul (IST)
15 March 2028 Wednesday Economy Class
21:35 Direct flight
04:40 Next Journey duration
LHR IST day
TK432 4h
Refund / Cancellation
Unrelated ticket fare rule 19:00
Istanbul (IST) – London (LHR)
22 March 2028 Wednesday
13:05 Direct flight
14:15 Journey duration
IST TK433 LHR 4h
Refund / Cancellation`;
  assert.deepEqual(parseFlightImport(raw),[
    {flightNumber:'TK432',airline:'Turkish Airlines',origin:'LHR',destination:'IST',departureDate:'2028-03-15',departureTime:'21:35',arrivalTime:'04:40',arrivalDate:'2028-03-16'},
    {flightNumber:'TK433',airline:'Turkish Airlines',origin:'IST',destination:'LHR',departureDate:'2028-03-22',departureTime:'13:05',arrivalTime:'14:15',arrivalDate:'2028-03-22'}
  ]);
  assert.ok(!JSON.stringify(parseFlightImport(raw)).includes('FAKE99'));
});
test('generic two-column cards support explicit next-day offset, 12-hour clocks and side-qualified gates',()=>{
  const raw=`Delta Air Lines
New York (JFK) → London (LHR)
March 10, 2028
Departure Arrival
8:15 PM 8:30 AM +1
JFK DL432 LHR
Departure Terminal: 4
Arrival Terminal: 3
Departure Gate: B42
Arrival Gate: TBD`;
  assert.deepEqual(parseFlightImport(raw),[{flightNumber:'DL432',airline:'Delta Air Lines',origin:'JFK',destination:'LHR',departureDate:'2028-03-10',departureTime:'20:15',arrivalTime:'08:30',arrivalDate:'2028-03-11',departureTerminal:'4',arrivalTerminal:'3',departureGate:'B42'}]);
});
test('unmarked generic arrivals remain undated and carrier is not guessed',()=>{
  const raw=`Paris (CDG) — Frankfurt (FRA)
4 September 2028
Departure Arrival
07:05 08:30
CDG LH432 FRA`;
  const [r]=parseFlightImport(raw);
  assert.ok(r);assert.equal(r.flightNumber,'LH432');assert.equal(r.arrivalDate,undefined);assert.equal(r.airline,undefined);
});
test('independent vertical airline layouts preserve explicit dates and terminals',()=>{
  const raw=`United Airlines UA 789
Depart: San Francisco (SFO)
Date: September 7, 2028
Time: 10:25 PM
Terminal: 3
Arrive: Newark (EWR)
Date: 8 September 2028
Time: 6:45 AM
Terminal: C
Flight: LH 432
Airline: Lufthansa
Departure: Frankfurt (FRA)
Departure date: 2028-09-09
Departure time: 14:50
Arrival: Madrid (MAD)
Arrival date: 2028-09-09
Arrival time: 17:30`;
  const r=parseFlightImport(raw);assert.equal(r.length,2);assert.equal(r[0].flightNumber,'UA789');assert.equal(r[0].departureTime,'22:25');assert.equal(r[0].arrivalTime,'06:45');assert.equal(r[0].arrivalTerminal,'C');assert.equal(r[1].airline,'Lufthansa');
});
test('ambiguous table times or designators and incidental booking codes do not become dates or legs',()=>{
  const prefix='Chicago (ORD) - Vancouver (YVR)\nAugust 7, 2028\nDeparture Arrival\n';
  assert.equal(parseFlightImport(prefix+'08:00 10:00 11:00\nORD UA432 YVR').length,0);
  assert.equal(parseFlightImport(prefix+'08:00 10:00\nORD UA432 AC555 YVR').length,0);
  assert.equal(parseFlightImport(prefix+'08:00 10:00\nORD YVR\nReservation code\nUA432').length,0);
});
