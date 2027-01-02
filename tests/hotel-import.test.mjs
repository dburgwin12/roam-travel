import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {parseTravelDetails,importedPricing,importedStayCapacityDetails,classifyAccommodationUrl,safeAccommodationListingUrl} from '../src/lib/travel-import.ts';
import {extractBookingPdfText} from '../src/lib/pdf-confirmation.ts';

const confirmation=[
  'Hotel booking confirmation','Hotel name: Sample Harbor Hotel','Hotel address: 12 Example Avenue',
  'Sample City, NY 12345','Hotel city: Sample City','Check-in: Fri, Jun 11, 2027 (from 3:00 PM)',
  'Checkout: Wed, Jun 16, 2027 (until 11:00 AM)','Rooms booked: 2','Guests: 2 adults, 1 child',
  'Total price: USD 1,250.55 (includes taxes and fees)','Paid today: USD 250','Confirmation number: SYNTHETIC-ONLY','PIN code: 1234',
].join('\n');
const expected={accommodationType:'hotel',name:'Sample Harbor Hotel',location:'12 Example Avenue, Sample City, NY 12345',city:'Sample City',checkIn:'2027-06-11',checkOut:'2027-06-16',checkInTime:'15:00',checkOutTime:'11:00',roomCount:2,bookedGuests:3,price:1250.55,currency:'USD'};

test('hotel confirmation separates rooms booked and booked guests from bedrooms or maximum occupancy',()=>{
  const result=parseTravelDetails(confirmation,{kind:'stay'});
  assert.deepEqual(result,expected);
  assert.deepEqual(importedPricing(confirmation,result,'stay'),{price:'1250.55',currency:'USD',priceBasis:'total'});
  assert.equal(importedStayCapacityDetails(confirmation,'hotel'),undefined);
  assert.equal(JSON.stringify(result).includes('SYNTHETIC-ONLY'),false);
});

test('native heading and date columns import explicit hotel facts, range is not guessed',()=>{
  const input=['Booking confirmation','Sample Bay Hotel','Address: 44 Sample Road, Test City',
    'Check-in Checkout','June 11, 2027 June 14, 2027','3:00 PM 11:00 AM','2 rooms, 3 nights',
    'Adults: 2','Children: 1','Total price: EUR 800.25'].join('\n');
  const facts=parseTravelDetails(input,{kind:'stay',accommodationType:'hotel'});
  assert.deepEqual(facts,{accommodationType:'hotel',name:'Sample Bay Hotel',location:'44 Sample Road, Test City',checkIn:'2027-06-11',checkOut:'2027-06-14',checkInTime:'15:00',checkOutTime:'11:00',roomCount:2,bookedGuests:3,price:800.25,currency:'EUR'});
  const interval=parseTravelDetails('Hotel name: Sample Hotel\nArrival: Jun 11, 2027 (15:00–22:00)\nDeparture: Jun 12, 2027\nCheck-in time: until 22:00',{kind:'stay'});
  assert.deepEqual(interval,{accommodationType:'hotel',name:'Sample Hotel',checkIn:'2027-06-11',checkOut:'2027-06-12'});
});

test('hotel importer does not use traveler identity, room options, deposit, nightly rate, ambiguous numeric dates or excluded-tax totals',()=>{
  const text=['Hotel booking confirmation','Guest name: Fictional Person','Name: Fictional Guest',
    'Billing information','Address: 123 Guest Street, Testville','Phone: +1 5550101234',
    'Room 1: Deluxe King','Room 2: Queen Suite','Maximum occupancy: 4 adults','Adults: 2',
    'Check-in: 06/07/2027','Checkout: 06/09/2027','Nightly rate: USD 120','Total paid: USD 100',
    'Total price: USD 400 excluding taxes','Confirmation code: TEST123','PIN code: 1234'].join('\n');
  const facts=parseTravelDetails(text,{kind:'stay'});
  assert.deepEqual(facts,{accommodationType:'hotel'});
  assert.equal(importedPricing(text,facts,'stay'),null);
  const conflict=parseTravelDetails('Hotel name: Sample Hotel\nRooms: 2\nRooms: 3\nTotal price: USD 500\nTotal price: EUR 450',{kind:'stay'});
  assert.equal(conflict.roomCount,undefined);assert.equal(conflict.price,undefined);assert.equal(conflict.currency,undefined);
});

test('unqualified dollar total needs explicit selected USD review, not a fabricated currency',()=>{
  const input='Hotel name: Sample Hotel\nTotal price: $450.50';
  const noCurrency=parseTravelDetails(input,{kind:'stay'});
  assert.equal(noCurrency.price,450.5);assert.equal(noCurrency.currency,undefined);
  assert.equal(importedPricing(input,noCurrency,'stay'),null);
  const selected=parseTravelDetails(input,{kind:'stay',expectedCurrency:'USD'});
  assert.equal(selected.currency,'USD');assert.equal(selected.currencyNeedsReview,true);
  assert.equal(importedPricing(input,selected,'stay').price,'450.5');
});

test('known public hotel paths are canonicalized; guest booking/secret links cannot become public links',()=>{
  const pairs=[
    ['https://www.booking.com/hotel/us/sample-hotel.en-us.html?utm_source=example','https://www.booking.com/hotel/us/sample-hotel.en-us.html'],
    ['https://www.marriott.com/en-us/hotels/abcxy-sample-hotel/overview/?tracking=1','https://www.marriott.com/en-us/hotels/abcxy-sample-hotel/overview/'],
    ['https://www.hilton.com/en/hotels/sample-hotel/','https://www.hilton.com/en/hotels/sample-hotel/'],
    ['https://www.hyatt.com/en-US/hotel/japan/sample-hotel/abc01','https://www.hyatt.com/en-US/hotel/japan/sample-hotel/abc01'],
    ['https://www.expedia.com/Sample-Hotels-Sample-Hotel.h123456.Hotel-Information','https://www.expedia.com/Sample-Hotels-Sample-Hotel.h123456.Hotel-Information'],
    ['https://www.trip.com/hotels/tokyo-hotel-detail-123456/sample-hotel/','https://www.trip.com/hotels/tokyo-hotel-detail-123456/sample-hotel/'],
  ];
  for(const [url,canonical] of pairs)assert.deepEqual(classifyAccommodationUrl(url,false),{kind:'hotel-listing',url:canonical});
  for(const url of ['https://www.booking.com/confirmation.en-us.html?token=secret','https://www.booking.com/hotel/us/sample.html?booking_id=secret','https://sample-hotel.example.com/reservation/SECRET','https://www.marriott.com/account/reservations','https://www.hotel.example.com/invite-token/secret']){
    assert.equal(classifyAccommodationUrl(url).kind,'private-reservation');assert.equal(safeAccommodationListingUrl(url,'hotel'),null);
  }
  for(const url of ['https://www.booking.com.evil.example/hotel/us/sample.html','https://www.booking.com@evil.example/hotel/us/sample.html','http://www.booking.com/hotel/us/sample.html','https://127.0.0.1/hotel/us/sample.html','https://www.booking.com/../hotel/us/sample.html','https://www.booking.com/']){
    assert.equal(safeAccommodationListingUrl(url,'hotel'),null,url);
  }
  assert.equal(safeAccommodationListingUrl('https://sample-hotel.example.com/','hotel'),'https://sample-hotel.example.com/');
  assert.equal(classifyAccommodationUrl('https://sample-hotel.example.com/',false).kind,'invalid','Never auto-select arbitrary PDF/footer homepage');
  assert.equal(safeAccommodationListingUrl(pairs[0][0],'airbnb'),null);
  assert.equal(safeAccommodationListingUrl('https://www.airbnb.com/rooms/123456?tracking=foo','airbnb'),'https://www.airbnb.com/rooms/123456');
  assert.equal(safeAccommodationListingUrl('https://www.airbnb.com/rooms/123456','hotel'),null);
});

function pdfFixture(){
  // A standards-compliant synthetic PDF with real text operators, a public
  // hotel property link annotation and a distinct private reservation link.
  const rows=[['Hotel booking confirmation',''],['Hotel name','Sample Harbor Hotel'],['Hotel address','12 Example Avenue'],['','Sample City, NY 12345'],['Hotel city','Sample City'],['Check-in','Fri, Jun 11, 2027 (from 3:00 PM)'],['Checkout','Wed, Jun 16, 2027 (until 11:00 AM)'],['Rooms booked','2'],['Guests','2 adults, 1 child'],['Total price','USD 1,250.55 (includes taxes and fees)'],['Paid today','USD 250'],['Confirmation number','SYNTHETIC-ONLY'],['PIN code','1234']];
  const escape=value=>value.replace(/[\\()]/g,'\\$&');
  const content=rows.map(([label,value],index)=>[label?BT(48,750-index*24,label):'',value?BT(260,750-index*24,value):''].join('\n')).join('\n');
  function BT(x,y,value){return `BT /F1 12 Tf ${x} ${y} Td (${escape(value)}) Tj ET`;}
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [4 0 R] >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R /Annots [6 0 R 7 0 R] >>','<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream','<< /Type /Annot /Subtype /Link /Rect [40 40 100 80] /A << /S /URI /URI (https://www.booking.com/hotel/us/sample-hotel.html?utm_source=fixture) >> >>','<< /Type /Annot /Subtype /Link /Rect [40 80 100 120] /A << /S /URI /URI (https://www.booking.com/confirmation?token=SYNTHETIC-ONLY) >> >>'];
  let data='%PDF-1.4\n';const offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(data));data+=`${i+1} 0 obj\n${obj}\nendobj\n`;}
  const start=Buffer.byteLength(data);data+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';
  return new Uint8Array(Buffer.from(data));
}
test('real hotel PDF text layer spatial labels and public property annotation import locally',async()=>{
  const result=await extractBookingPdfText(pdfjs,pdfFixture(),{
    assetBase:resolve('node_modules/pdfjs-dist')+'/',useWorkerFetch:false,
    resolveListing:raw=>{const link=classifyAccommodationUrl(raw,false);return link.kind==='hotel-listing'?link.url:undefined;},
  });
  assert.deepEqual(parseTravelDetails(result.text,{kind:'stay'}),expected);
  assert.equal(result.listingUrl,'https://www.booking.com/hotel/us/sample-hotel.html');
  assert.equal(result.photos.length,0);
});
