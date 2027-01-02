import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractBookingPdfText, MAX_BOOKING_PDF_BYTES, plausiblePdfPhoto } from '../src/lib/pdf-confirmation.ts';
import { parseTravelDetails, importedPricing, importedStayCapacity, classifyTravelUrl } from '../src/lib/travel-import.ts';

// A real PDF with standards-compliant object offsets/xref and text drawing
// operators, generated in-memory. No real reservation or personal information.
function makePdf(pages) {
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const ids=[];
  for(const lines of pages){
    const pageId=objects.length+1,streamId=pageId+1;
    ids.push(pageId+' 0 R');
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents '+streamId+' 0 R >>');
    const esc=s=>s.replace(/[\\()]/g,'\\$&');
    const content=lines.map(([x,y,s])=>`BT /F1 12 Tf ${x} ${y} Td (${esc(s)}) Tj ET`).join('\n');
    objects.push('<< /Length '+Buffer.byteLength(content)+' >>\nstream\n'+content+'\nendstream');
  }
  objects[1]='<< /Type /Pages /Count '+ids.length+' /Kids ['+ids.join(' ')+'] >>';
  let data='%PDF-1.4\n';
  const offsets=[0];
  for(const [index,body] of objects.entries()){offsets.push(Buffer.byteLength(data));data+=(index+1)+' 0 obj\n'+body+'\nendobj\n';}
  const start=Buffer.byteLength(data);
  data+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';
  return new Uint8Array(Buffer.from(data));
}
const opts={assetBase:resolve('node_modules/pdfjs-dist')+'/',useWorkerFetch:false};
const reservation=[[
  [48,750,'Casa Azul - Example Villa'],[48,725,'Reservation details'],
  [48,700,'Check-in'],[300,700,'Checkout'],
  [48,680,'Fri, Jun 11'],[300,680,'Wed, Jun 16'],
  [48,660,'3:00 PM'],[300,660,'11:00 AM'],
  [48,630,'Getting there'],[48,610,'100 Example Street, Sample City'],
  [48,590,"Who's coming"],[48,570,'7 guests'],
  [48,540,'Bedrooms: 4'],[48,520,'Beds: 6'],[48,500,'Bathrooms: 2.5'],
  [48,470,'Payment info'],[48,450,'Total cost: USD 1,234.56'],
  [48,430,'Amount paid: USD 500'],[48,410,'Confirmation code: SAMPLE-ONLY'],
  [48,390,'Door code: 1234'],
]];

test('extract a real PDF text layer and parse visible two-column reservation details',async()=>{
  const result=await extractBookingPdfText(pdfjs,makePdf(reservation),opts);
  assert.equal(result.pageCount,1);
  assert.equal(result.ocrPages,0);
  const context={kind:'stay',year:2027,expectedCurrency:'USD'};
  const facts=parseTravelDetails(result.text,context);
  assert.deepEqual(facts,{name:'Casa Azul - Example Villa',location:'100 Example Street, Sample City',checkIn:'2027-06-11',checkOut:'2027-06-16',checkInTime:'15:00',checkOutTime:'11:00',bookedGuests:7,bedrooms:4,beds:6,bathrooms:2.5,price:1234.56,currency:'USD'});
  assert.equal(importedStayCapacity(result.text),undefined);
  assert.equal(importedPricing(result.text,facts,'stay').price,'1234.56');
  assert.equal(JSON.stringify(facts).includes('SAMPLE-ONLY'),false);
});

test('text-layer reader uses spatial rows across split labels and values',async()=>{
  const data=makePdf([[[40,740,'Property name'],[280,740,'Sample Hotel'],[40,715,'Location'],[280,715,'Sample City'],[40,690,'Total (USD)'],[280,690,'500.25'],[40,665,'Check-in date'],[280,665,'2027-06-11'],[40,640,'Checkout date'],[280,640,'2027-06-16']]]);
  const result=await extractBookingPdfText(pdfjs,data,opts);
  assert.deepEqual(parseTravelDetails(result.text,{kind:'stay'}),{name:'Sample Hotel',location:'Sample City',price:500.25,currency:'USD',checkIn:'2027-06-11',checkOut:'2027-06-16'});
});

test('sparse real PDF pages call the local scan reader rather than inventing values',async()=>{
  const data=makePdf([[],[[40,720,'Total: USD 400']]]);
  let scanned=0;
  const result=await extractBookingPdfText(pdfjs,data,{...opts,scanPages:async pages=>{scanned=pages.length;assert.equal(pages[0].pageNumber,1);return ['Property name: Test Stay','Total: USD 400'];}});
  assert.equal(scanned,2); assert.equal(result.ocrPages,2);
  assert.deepEqual(parseTravelDetails(result.text,{kind:'stay'}),{name:'Test Stay',price:400,currency:'USD'});
});

test('invalid, oversized, too-long, or unreadable PDFs fail safely',async()=>{
  await assert.rejects(extractBookingPdfText(pdfjs,new Uint8Array([1,2,3]),opts),/not a valid PDF/);
  await assert.rejects(extractBookingPdfText(pdfjs,new Uint8Array(MAX_BOOKING_PDF_BYTES+1),opts),/under 20 MB/);
  await assert.rejects(extractBookingPdfText(pdfjs,makePdf(Array.from({length:13},()=>[])),opts),/more than 12 pages/);
  await assert.rejects(extractBookingPdfText(pdfjs,makePdf([[]]),opts),/No readable text/);
  await assert.rejects(extractBookingPdfText(pdfjs,makePdf(Array.from({length:7},()=>[])),{...opts,scanPages:async()=>[]}),/more than six scanned pages/);
});

function imageAndLinksPdf() {
  const jpegLike = (width,height) => {
    const data='bbaabb'.repeat(width*height)+'>';
    return `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length ${data.length} >>\nstream\n${data}\nendstream`;
  };
  const content='BT /F1 12 Tf 48 748 Td (Property name: Example Villa) Tj ET\nBT /F1 12 Tf 48 724 Td (Location: Sample City, Country. Confirmation document.) Tj ET\n'+
    'q 480 0 0 300 48 380 cm /Cover Do Q\n'+
    'q 24 0 0 24 48 300 cm /Icon Do Q\n'+
    'q 612 0 0 792 0 0 cm /FullPage Do Q';
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [4 0 R] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> /XObject << /Cover 6 0 R /Icon 7 0 R /FullPage 8 0 R >> >> /Contents 5 0 R /Annots [9 0 R 10 0 R 11 0 R] >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,jpegLike(640,400),jpegLike(68,68),jpegLike(640,800),
    '<< /Type /Annot /Subtype /Link /Rect [40 40 100 80] /A << /S /URI /URI (https://www.airbnb.com/rooms/123?private_tracking=ignored) >> >>',
    '<< /Type /Annot /Subtype /Link /Rect [40 80 100 120] /A << /S /URI /URI (https://www.airbnb.com/rooms/123) >> >>',
    '<< /Type /Annot /Subtype /Link /Rect [40 120 100 160] /A << /S /URI /URI (https://www.airbnb.com/trips/v1/reservation-details/SECRET) >> >>',
  ];
  let data='%PDF-1.4\n';const offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(data));data+=`${i+1} 0 obj\n${obj}\nendobj\n`;}
  const start=Buffer.byteLength(data);data+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';
  return new Uint8Array(Buffer.from(data));
}

test('real PDF image operator extraction offers only a standalone photo, plus unique public listing link',async()=>{
  const result=await extractBookingPdfText(pdfjs,imageAndLinksPdf(),{...opts,
    resolveListing:raw=>{const c=classifyTravelUrl(raw);return c.kind==='airbnb-listing'?c.url:undefined;},
    encodePhoto:async(raster)=>{assert.equal(raster.width,640); assert.equal(raster.height,400); assert.equal(raster.data.length,640*400*3);return new File([raster.data],'local-test-only');},
  });
  assert.equal(result.photos.length,1);
  assert.equal(result.photos[0].pageNumber,1);
  assert.equal(result.listingUrl,'https://www.airbnb.com/rooms/123');
});

test('photo candidate filter excludes icon, avatar, full-page scan, and invalid size',()=>{
  assert.equal(plausiblePdfPhoto(960,640,572,381,612,792),true);
  assert.equal(plausiblePdfPhoto(68,68,24,24,612,792),false);
  assert.equal(plausiblePdfPhoto(225,225,90,90,612,792),false);
  assert.equal(plausiblePdfPhoto(1200,1550,608,789,612,792),false);
  assert.equal(plausiblePdfPhoto(6000,6000,500,500,612,792),false);
});

test('actual PDF text layer reads two flight segments, without retaining source or photos',async()=>{
  const {parseFlightImport}=await import('../src/lib/flight-import.ts');
  const segments=[
    ['Flight: AA 123','Airline: American Airlines','Departure: Dallas (DFW)','Departure date: 2027-08-05','Departure time: 9:15 AM','Departure terminal: D','Departure gate: D22','Arrival: Miami (MIA)','Arrival date: 2027-08-05','Arrival time: 1:25 PM','Arrival terminal: N','Arrival gate: A10','Booking reference: SAMPLE42'],
    ['Flight: AA 456','Airline: American Airlines','Departure: Miami (MIA)','Departure date: 2027-08-05','Departure time: 15:20','Arrival: Cartagena (CTG)','Arrival date: 2027-08-06','Arrival time: 00:05'],
  ];
  const data=makePdf(segments.map(rows=>rows.map((value,i)=>[48,740-i*24,value])));
  const result=await extractBookingPdfText(pdfjs,data,opts);
  assert.equal(result.photos.length,0);
  const flights=parseFlightImport(result.text);
  assert.equal(flights.length,2);assert.equal(flights[0].departureGate,'D22');assert.equal(flights[0].arrivalGate,'A10');assert.equal(flights[0].departureTime,'09:15');assert.equal(flights[1].arrivalDate,'2027-08-06');assert.equal(flights[1].arrivalGate,undefined);
});

test('real spatial-row PDF reads multi-leg ticket-detail cards, with overnight marker and no private code',async()=>{
  const {parseFlightImport}=await import('../src/lib/flight-import.ts');
  const pages=[[
    [48,748,'Turkish Airlines - Ticket Details'],[48,724,'Reservation code'],[48,704,'FAKE99'],
    [48,672,'Flight details'],[48,648,'Rome (FCO) - Ankara (ESB)'],
    [48,624,'17 February 2028 Thursday'],[360,624,'Economy Class'],
    [48,580,'22:15'],[190,580,'Direct flight'],
    [350,560,'03:00 Next'],[465,560,'Journey duration'],
    [48,540,'FCO'],[350,540,'ESB'],[420,540,'day'],
    [200,520,'TK876'],[465,520,'3h'],
    [48,470,'Refund / Cancellation'],
  ],[
    [48,710,'Ankara (ESB) - Rome (FCO)'],[48,686,'22 February 2028 Tuesday'],
    [48,650,'12:30'],[190,650,'Direct flight'],[350,630,'13:50'],[465,630,'Journey duration'],
    [48,610,'ESB'],[200,610,'TK877'],[350,610,'FCO'],[465,610,'3h'],
  ]];
  const result=await extractBookingPdfText(pdfjs,makePdf(pages),opts);
  const flights=parseFlightImport(result.text);
  assert.equal(result.pageCount,2);assert.equal(result.ocrPages,0);assert.equal(result.photos.length,0);
  assert.deepEqual(flights,[
    {flightNumber:'TK876',airline:'Turkish Airlines',origin:'FCO',destination:'ESB',departureDate:'2028-02-17',departureTime:'22:15',arrivalTime:'03:00',arrivalDate:'2028-02-18'},
    {flightNumber:'TK877',airline:'Turkish Airlines',origin:'ESB',destination:'FCO',departureDate:'2028-02-22',departureTime:'12:30',arrivalTime:'13:50',arrivalDate:'2028-02-22'},
  ]);
  assert.equal(JSON.stringify(flights).includes('FAKE99'),false);
});
