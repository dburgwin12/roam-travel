import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyTravelUrl, parseTravelDetails, importedStayCapacityDetails, importedPricing } from '../src/lib/travel-import.ts';

test('public Airbnb listings are canonicalized without booking or tracking parameters', () => {
  assert.deepEqual(
    classifyTravelUrl('https://www.airbnb.com/rooms/123456789?check_in=2027-06-01&invite_token=secret#fragment'),
    { kind: 'airbnb-listing', url: 'https://www.airbnb.com/rooms/123456789' },
  );
  assert.deepEqual(classifyTravelUrl('https://airbnb.co.uk/rooms/123/'), {
    kind: 'airbnb-listing', url: 'https://www.airbnb.co.uk/rooms/123',
  });
});

test('Airbnb reservation and invitation paths are recognized without returning private tokens', () => {
  for (const url of [
    'https://www.airbnb.com/trips/v1/reservation-details/secret',
    'https://www.airbnb.com/reservation/secret?access_token=secret',
    'https://www.airbnb.com/slink/private-code',
    'https://www.airbnb.com/receipt/secret',
    'https://abnb.me/share-token',
  ]) {
    assert.deepEqual(classifyTravelUrl(url), { kind: 'airbnb-reservation' }, url);
  }
});

test('public activity links preserve the page path but strip parameters and fragments', () => {
  assert.deepEqual(classifyTravelUrl('https://www.viator.com/tours/Cartagena/Boat-Day/d4498-100P1?email=qa%40example.com#hash'), {
    kind: 'public', url: 'https://www.viator.com/tours/Cartagena/Boat-Day/d4498-100P1',
  });
});

test('malicious, private, credential-bearing and malformed URLs are refused', () => {
  for (const url of [
    '',
    'http://www.airbnb.com/rooms/123',
    'javascript:alert(1)',
    'data:text/html,test',
    'https://airbnb.com.evil.com/rooms/123',
    'https://evil.airbnb.com/rooms/123',
    'https://airbnb.fake/rooms/123',
    'https://airbnb.com@evil.com/rooms/123',
    'https://user:secret@www.viator.com/tours/123',
    'https://www.airbnb.com./rooms/123',
    'https://www.airbnb.com:8443/rooms/123',
    'https://www.airbnb.com/rooms%2f123',
    'https://abnb.me.evil.com/path',
    'https://localhost/trips',
    'https://127.0.0.1/trips',
    'https://2130706433/trips',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/path',
    'https://backend.internal/metadata',
    'https://provider.com/account/invite',
    'https://provider.com/checkout/confirmation',
    'https://provider.com/tour/booking-confirmation/code',
    'https://provider.com/tour/invalid%ZZ',
    'https://provider.com\\evil',
    'https://provider.com/tour\n/path',
  ]) {
    assert.deepEqual(classifyTravelUrl(url), { kind: 'invalid' }, url);
  }
});

test('extract explicitly labeled accommodation confirmation fields with no raw text or secrets', () => {
  const input = [
    'Property name: Casa Verde',
    'Location: Cartagena, Colombia',
    'Guest name: A private person',
    'Check-in: Fri, Jun 11, 2027',
    'Check-out',
    'Wed, Jun 16, 2027 at 11:00 AM',
    '8 guests · 4 bedrooms · 2.5 baths',
    'Nightly rate: USD 250',
    'Grand total: USD 1,450.25',
    'Amount paid: USD 500',
    'Confirmation code: A123456',
    'Door code: 1234',
    'Email: private@example.com',
    'Check-in instructions: use PIN 4321',
  ].join('\n');
  assert.deepEqual(parseTravelDetails(input), {
    name: 'Casa Verde', location: 'Cartagena, Colombia', checkIn: '2027-06-11',
    checkOut: '2027-06-16', bedrooms: 4, bathrooms: 2.5, guests: 8,
    price: 1450.25, currency: 'USD',
  });
});

test('support labeled activity details, currencies, dates and blank fields', () => {
  assert.deepEqual(parseTravelDetails([
    'Activity name',
    'Islands boat tour',
    'Price per person (COP): 350.000',
    'Duration: 8 hours',
    'Meeting point: Cartagena marina',
    'Description: Morning boat tour with lunch.',
  ].join('\n')), {
    name: 'Islands boat tour', location: 'Cartagena marina', duration: '8 hours',
    description: 'Morning boat tour with lunch.', price: 350000, currency: 'COP',
  });
  assert.deepEqual(parseTravelDetails('Total — 1 234,50 EUR\nCheck-in: 15 May 2027\nCheck-out: 2027-05-20'), {
    checkIn: '2027-05-15', checkOut: '2027-05-20', price: 1234.5, currency: 'EUR',
  });
  assert.deepEqual(parseTravelDetails('Price: $75'), { price: 75 });
  assert.deepEqual(parseTravelDetails('Price: US$75.50 per person'), { price: 75.5, currency: 'USD' });
  assert.deepEqual(parseTravelDetails('Price: 0\nCurrency: EUR'), { price: 0, currency: 'EUR' });
});

test('avoid guessing ambiguous date formats, relative dates, conflicting amounts or currencies', () => {
  assert.deepEqual(parseTravelDetails('Check-in: 06/07/2027\nCheck-out: June 9'), {});
  assert.deepEqual(parseTravelDetails('Check-in: February 30, 2027\nCheck-out: 2027-13-01'), {});
  assert.deepEqual(parseTravelDetails('Check-in: 2027-06-10\nCheck-out: 2027-06-09'), {});
  assert.deepEqual(parseTravelDetails('Check-in: 13/06/2027\nCheck-out: 06/15/2027'), { checkIn: '2027-06-13', checkOut: '2027-06-15' });
  assert.deepEqual(parseTravelDetails('Price: USD 100–200\nNightly rate: USD 25\nSubtotal: USD 90'), {});
  const result = parseTravelDetails('Total: USD 50\nTotal: USD 60');
  assert.ok(result.price === undefined);
  assert.equal(result.currency, 'USD');
  assert.deepEqual(parseTravelDetails('Price: USD 75\nCurrency: EUR'), {});
  assert.deepEqual(parseTravelDetails('Bedrooms: 2\nBedrooms: 3\nGuests: 0'), {});
});

test('reject sensitive content even if accidentally included in an editable field', () => {
  assert.deepEqual(parseTravelDetails([
    'Name: example@gmail.com',
    'Location: private https://example.com/reservation/abc',
    'Description: door code 4321',
    'Description: password hunter2',
    'Duration: See https://evil.com',
    'Check-in instructions: Use lockbox 1234',
    'Some arbitrary text 6 guests',
    'Guest name: Private guest',
  ].join('\n')), {});
});

test('native reservation text extracts year-qualified stay, times, booked count and a reviewed USD default', () => {
  const input = [
    'Casa Azul Boutique Villa',
    'Reservation details',
    'Check-in',
    'Fri, Jun 11',
    '3:00 PM',
    'Checkout',
    'Wed, Jun 16',
    '11:00 AM',
    'Getting there',
    '100 Example Street, Sample City',
    'Copy address',
    'Get directions',
    'Who’s coming',
    '7 guests',
    'Payment info',
    'Payment details',
    'Total cost: $1,234.56',
    'Manage payment',
  ].join('\n');
  assert.deepEqual(parseTravelDetails(input, {
    kind: 'stay', tripStartDate: '2027-06-11', tripEndDate: '2027-06-16', expectedCurrency: 'USD',
  }), {
    name: 'Casa Azul Boutique Villa',
    location: '100 Example Street, Sample City',
    checkIn: '2027-06-11', checkOut: '2027-06-16',
    checkInTime: '15:00', checkOutTime: '11:00',
    bookedGuests: 7, price: 1234.56, currency: 'USD', currencyNeedsReview: true,
  });
  const noContext = parseTravelDetails(input, { kind: 'stay' });
  assert.equal(noContext.checkIn, undefined);
  assert.equal(noContext.checkOut, undefined);
  assert.equal(noContext.currency, undefined);
  assert.equal(noContext.guests, undefined);
  assert.equal(noContext.bookedGuests, 7);
  assert.equal(noContext.price, 1234.56);
});

test('native room preview separates the destination and specific nearby property title', () => {
  const input = 'Villa in Sample City · ★New · 4 bedrooms · 5 beds · 2.5 baths\nCasa Azul Boutique Villa';
  assert.deepEqual(parseTravelDetails(input, { kind: 'stay' }), {
    name: 'Casa Azul Boutique Villa', location: 'Sample City', bedrooms: 4, beds: 5, bathrooms: 2.5,
  });
  assert.deepEqual(parseTravelDetails('Villa in Sample City · ★New · 4 bedrooms · 5 beds · 2.5 baths', { kind: 'stay' }), {
    name: 'Villa in Sample City', location: 'Sample City', bedrooms: 4, beds: 5, bathrooms: 2.5,
  });
});

test('yearless date inference checks weekdays and explicit trip windows; OCR columns parse row-wise', () => {
  const rows = 'Check-in Checkout\nFri, Jun 11 Wed, Jun 16\n3:00 PM 11:00 AM';
  assert.deepEqual(parseTravelDetails(rows, { kind: 'stay', year: 2027 }), {
    checkIn: '2027-06-11', checkOut: '2027-06-16', checkInTime: '15:00', checkOutTime: '11:00',
  });
  assert.deepEqual(parseTravelDetails(rows, { kind: 'stay', year: 2028 }), {
    checkInTime: '15:00', checkOutTime: '11:00',
  });
  assert.deepEqual(parseTravelDetails('Check-in: Dec 31\nCheckout: Jan 2', {
    kind: 'stay', tripStartDate: '2027-12-30', tripEndDate: '2028-01-04',
  }), { checkIn: '2027-12-31', checkOut: '2028-01-02' });
  assert.deepEqual(parseTravelDetails('Check-in: Jan 3\nCheckout: Jan 5', {
    kind: 'stay', tripStartDate: '2027-08-01', tripEndDate: '2027-08-08',
  }), {});
  assert.deepEqual(parseTravelDetails('Check-in: Tue, Jun 11, 2027'), {});
  assert.deepEqual(parseTravelDetails('Getting there\nCopy address\nGet directions', { kind: 'stay' }), {});
});

test('native activity provider price and title from anchored rating and From rate', () => {
  const text = 'Example Cove: Kayaking Tour with Snorkeling\n4.8/5\nFrom\n$25.06\nper person\nCurrency: USD';
  assert.deepEqual(parseTravelDetails(text, { kind: 'activity' }), {
    name: 'Example Cove: Kayaking Tour with Snorkeling',
    price: 25.06, currency: 'USD', priceIsFrom: true,
  });
  assert.deepEqual(parseTravelDetails('From\n$25.06\nper person', { kind: 'stay', expectedCurrency: 'USD' }), {});
  assert.deepEqual(parseTravelDetails('Price: $75', { kind: 'activity', expectedCurrency: 'USD' }), {
    price: 75, currency: 'USD', currencyNeedsReview: true,
  });
  assert.deepEqual(parseTravelDetails('Price: $75', { kind: 'activity', expectedCurrency: 'CAD' }), { price: 75 });
  assert.deepEqual(parseTravelDetails('Price: CAD 75', { kind: 'activity', expectedCurrency: 'USD' }), {
    price: 75, currency: 'CAD',
  });
});

test('native property header captures real listing-like room facts rather than checkout picker guests', () => {
  const text='2 Bedroom Seaside Apartment\nShare\nSave\nShow all photos\nEntire rental unit in Coastal City, Colombia\n· 4 guests ·\n· 2 bedrooms ·\n· 3 beds ·\n· 2 baths\nAdd your travel dates for exact pricing\nGuests\n1 guest';
  const parsed=parseTravelDetails(text,{kind:'stay'});
  assert.equal(parsed.name,'2 Bedroom Seaside Apartment');
  assert.equal(parsed.location,'Coastal City, Colombia');
  assert.equal(parsed.guests,4);
  assert.equal(parsed.bedrooms,2);
  assert.equal(parsed.beds,3);
  assert.equal(parsed.bathrooms,2);
  assert.equal(parsed.price,undefined);
});

test('printed Airbnb overview resolves repeated short and complete matching address, not conflicting addresses',()=>{
  const input='Getting there\n12 Example Avenue\nGetting there\n12 Example Avenue, Sample City, Region 12345, Country\nCopy address';
  assert.equal(parseTravelDetails(input,{kind:'stay'}).location,'12 Example Avenue, Sample City, Region 12345, Country');
  const conflict='Getting there\n12 Example Avenue, Sample City\nGetting there\n13 Example Avenue, Sample City';
  assert.equal(parseTravelDetails(conflict,{kind:'stay'}).location,undefined);
});

test('printed Trip.com activity facts use Product ID and location breadcrumb, with no guessed costs',()=>{
  const text=['Example harbor tour | Trip.com','Home','Sample City local experience','Example harbor tour with snorkeling','Product ID',':','123456','View all 11 photos','Example harbor tour with snorkeling','Join-in tour','Highlights'].join('\n');
  const parsed=parseTravelDetails(text,{kind:'activity'});
  assert.equal(parsed.name,'Example harbor tour with snorkeling');
  assert.equal(parsed.location,'Sample City');
  assert.equal(parsed.price,undefined);
  const priced=parseTravelDetails(text+'\nFrom US$45.50 per person\nDuration: 4 hours',{kind:'activity'});
  assert.equal(priced.price,45.5);
  assert.equal(priced.currency,'USD');
  assert.equal(priced.priceIsFrom,true);
  assert.equal(priced.duration,'4 hours');
  assert.equal(parseTravelDetails('Random recommendation\nProduct ID: 123456',{kind:'activity'}).name,undefined);
});


test('native room summary honors OCR hyphens, canonical bullets and lost separators',()=>{
  for(const separator of [' - ',' · ',' • ',' — ',' ']){
    const text='Entire villa in Sample City, Example Country\n'+['16+ guests','10 bedrooms','10 beds','11.5 baths'].join(separator);
    const details=parseTravelDetails(text,{kind:'stay'});
    assert.deepEqual({guests:details.guests,guestCapacityAtLeast:details.guestCapacityAtLeast,bedrooms:details.bedrooms,beds:details.beds,bathrooms:details.bathrooms},
      {guests:16,guestCapacityAtLeast:true,bedrooms:10,beds:10,bathrooms:11.5},separator);
    assert.deepEqual(importedStayCapacityDetails(text),{value:16,atLeast:true},separator);
  }
});

test('wrapped room facts retain fractional bathrooms and lower-bound occupancy; picker does not overwrite',()=>{
  const text='Entire villa in Sample City\n16+ guests\n10 bedrooms\n10 beds\n11.5 baths\nAdd dates for exact pricing\nGuests\n1 guest';
  const details=parseTravelDetails(text,{kind:'stay'});
  assert.equal(details.bathrooms,11.5);
  assert.equal(details.bedrooms,10);
  assert.equal(details.beds,10);
  assert.equal(details.guests,16);
  assert.equal(details.guestCapacityAtLeast,true);
  assert.deepEqual(importedStayCapacityDetails(text),{value:16,atLeast:true});
});

test('repeated and overlapping listing OCR deduplicates; missing plus never turns lower bound into exact max',()=>{
  const full='Entire villa in Sample City\n16+ guests - 10 bedrooms - 10 beds - 11.5 baths';
  const repeated=full+'\nGuest favorite\nEntire villa in Sample City\n16 guests · 10 bedrooms · 10 beds';
  const parsed=parseTravelDetails(repeated,{kind:'stay'});
  assert.equal(parsed.bathrooms,11.5);
  assert.equal(parsed.bedrooms,10);
  assert.equal(parsed.beds,10);
  assert.deepEqual(importedStayCapacityDetails(repeated),{value:16,atLeast:true});
  assert.equal(parsed.guestCapacityAtLeast,true);
  // An unrelated stale room-like fragment is not given priority over the
  // specific property header.
  const stale='3 guests · 2 bedrooms · 3 beds · 2 baths\n'+full;
  assert.equal(parseTravelDetails(stale,{kind:'stay'}).bedrooms,10);
});

test('conflicting listing OCR facts stay blank rather than last-write-wins',()=>{
  const a='Entire villa in Sample City\n16+ guests · 10 bedrooms · 10 beds · 11.5 baths';
  const b='Entire villa in Sample City\n12 guests · 8 bedrooms · 10 beds · 11.5 baths';
  const combined=a+'\n'+b;
  const facts=parseTravelDetails(combined,{kind:'stay'});
  assert.equal(facts.guests,undefined);
  assert.equal(facts.guestCapacityAtLeast,undefined);
  assert.equal(facts.bedrooms,undefined);
  assert.equal(facts.beds,10);
  assert.equal(facts.bathrooms,11.5);
  assert.equal(importedStayCapacityDetails(combined),undefined);
  const wrongProperty=a+'\nEntire apartment in Other City\n2 guests · 1 bedroom · 1 bed';
  assert.equal(parseTravelDetails(wrongProperty,{kind:'stay'}).beds,undefined);
  assert.equal(importedStayCapacityDetails(wrongProperty),undefined);
});

test('capacity qualifiers are explicit and reservation guest counts are not capacity',()=>{
  assert.deepEqual(importedStayCapacityDetails('Guest capacity: 16+'),{value:16,atLeast:true});
  assert.deepEqual(importedStayCapacityDetails('Max guests: 16'),{value:16,atLeast:false});
  assert.equal(importedStayCapacityDetails('Reservation details\nWho’s coming\n16 guests'),undefined);
  assert.equal(importedStayCapacityDetails('16+ guests · 10 bedrooms · 10 beds'),undefined);
  assert.equal(importedStayCapacityDetails('Guest capacity: 16+\nGuest capacity: 12'),undefined);
  assert.equal(importedStayCapacityDetails('Entire villa in Sample City\n16+ guests · 10 beds\nMax guests: 12'),undefined);
});

test('anchored room OCR does not disturb reservation total, private booked count or complete address',()=>{
  const text=['Property name: Example Villa','Getting there','99 Example Avenue, Sample City',
    'Check-in: 2027-06-11','Check-out: 2027-06-16','Who’s coming','7 guests','Total: USD 1234.56',
    'Entire villa in Sample City','16+ guests - 10 bedrooms - 10 beds - 11.5 baths'].join('\n');
  const parsed=parseTravelDetails(text,{kind:'stay'});
  assert.deepEqual(parsed,{
    name:'Example Villa', location:'99 Example Avenue, Sample City',checkIn:'2027-06-11',checkOut:'2027-06-16',
    guests:16,guestCapacityAtLeast:true,bedrooms:10,beds:10,bathrooms:11.5,bookedGuests:7,
    price:1234.56,currency:'USD',
  });
});

test('printed Trip.com PDF header and breadcrumb survive private-use font glyphs and multi-column prices',()=>{
  const source=[
    '1/1/27, 10:26 PM Example Reef and Bird Sanctuary Tour | Trip.com',
    'Hote\uE050s & Homes Attractions & Activities',
    'Home \u{F133D} Sample City \u{F133D} Experiences \u{F133D} Examp\uE050e Reef and Bird Sanctuary Tour Product ID\uE092 123456',
    'View a\uE050\uE050 20 photos',
    'Examp\uE050e Reef and Bird Sanctuary  From $73.00',
    'Se\uE050ect package','per person','Tour','Package and price',
    'Local time Currency: USD Prices shown are the lowest prices for the current date',
    'A single attraction 1 hour','Lunch voucher $30,000 COP',
    '1/1/27, 10:26 PM Example Reef and Bird Sanctuary Tour | Trip.com',
  ].join('\n');
  const parsed=parseTravelDetails(source,{kind:'activity',expectedCurrency:'USD'});
  assert.deepEqual(parsed,{name:'Example Reef and Bird Sanctuary Tour',location:'Sample City',price:73,priceIsFrom:true,currency:'USD'});
  assert.deepEqual(importedPricing(source,parsed,'activity'),{price:'73',currency:'USD',priceBasis:'per_person'});
});
test('printed Trip.com PDF does not invent price from package exclusions or a conflicting product header',()=>{
  const source='1/1/27, 10:26 PM Sample Reef Tour | Trip.com\nHome › Sample City › Experiences › Sample Reef Tour Product ID: 123456\nProduct details\nVoucher $30000 COP\n1 hour in museum';
  const parsed=parseTravelDetails(source,{kind:'activity'});
  assert.equal(parsed.name,'Sample Reef Tour');assert.equal(parsed.location,'Sample City');assert.equal(parsed.price,undefined);assert.equal(parsed.duration,undefined);
  assert.equal(parseTravelDetails('Some Browser Tab | Trip.com\nFrom $73.00',{kind:'activity'}).name,undefined);
});
test('a single excursion brochure can use a clear uppercase title above its day-trip subtitle',()=>{
  const text='Funded by a public program\nEXAMPLE MONASTERY AND FOREST TRAIL WALK\nDAY TRIP FROM SAMPLE CITY\nOperation months: summer\nPrice per person: EUR 70\nDuration: 8 hours';
  const result=parseTravelDetails(text,{kind:'activity'});
  assert.equal(result.name,'EXAMPLE MONASTERY AND FOREST TRAIL WALK');
  assert.equal(result.location,undefined);
  assert.equal(result.price,70);
});
test('font icon glyphs in generic marketing headings must not become imported excursion names',()=>{
  assert.equal(parseTravelDetails('Tour: \uF00C Expert Tours for the Entire Region',{kind:'activity'}).name,undefined);
});
