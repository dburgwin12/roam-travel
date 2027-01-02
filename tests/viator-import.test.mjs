import test from 'node:test';
import assert from 'node:assert/strict';
import {identifyViatorProduct,parseViatorProduct,importViatorActivity} from '../src/lib/viator-import.ts';

// Real URL identities from public Viator product pages; payloads below are
// synthetic schema fixtures, never represented as live prices or API results.
const fixtures=[
  ['https://www.viator.com/tours/Cartagena/Boat-Tour-in-the-Rosario-Islands-with-Lunch/d4498-366502P3','366502P3','4498','Cartagena'],
  ['https://www.viator.com/tours/Tokyo/Shinjuku-Authentic-Food-Experience-in-Tokyo/d334-5507368P3','5507368P3','334','Tokyo'],
  ['https://www.viator.com/tours/Rome/Rome-Colosseum-Roman-Forum-and-Palatine-Hill-Guided-Tour/d511-15932P15','15932P15','511','Rome'],
  ['https://www.viator.com/tours/Rome/Colosseum-and-Ancient-Rome-Tour-with-Roman-Forum-and-Palatine-Hill/d511-3731COLOSSEUM','3731COLOSSEUM','511','Rome'],
  ['https://www.viator.com/en-CA/tours/Rome/Rome-Colosseum-Guided-Tour-with-Roman-Forum-and-Palatine-Hill/d511-169766P7','169766P7','511','Rome'],
  ['https://www.viator.com/tours/Paris/Seine-River-Cruise-and-Paris-Canals-Tour/d479-3001CRUISE','3001CRUISE','479','Paris'],
  ['https://www.viator.com/tours/Sydney/Blue-Mountains-Day-Trip-from-Sydney-Including-Scenic-World/d357-8129P1','8129P1','357','Sydney'],
];
for(const [url,productCode,destinationId] of fixtures){
  test('extract exact real public link identity: '+productCode,()=>{
    assert.deepEqual(identifyViatorProduct(url+'?campaign=discard#fragment'),{productCode,destinationId,sourceUrl:url});
  });
}
for(const url of ['https://viator.com.evil.test/tours/Rome/x/d511-15932P15','https://www.viator.com@evil.test/tours/Rome/x/d511-15932P15','https://www.viator.com/tours/Rome/x/../d511-15932P15','https://www.viator.com/Tokyo-tours/Food-Tours/d334-g6-c80','https://www.viator.com/account/bookings/15932P15','https://www.viator.com:443/tours/Rome/x/d511-15932P15','http://www.viator.com/tours/Rome/x/d511-15932P15','https://www.viator.com/tours/Rome/x%2Fprivate/d511-15932P15']){
  test('reject unsafe or non-product input: '+url,()=>assert.equal(identifyViatorProduct(url),null));
}

const identity=identifyViatorProduct(fixtures[0][0]);
const product={
  status:'ACTIVE',productCode:identity.productCode,title:'Synthetic coastal boat excursion',
  productUrl:identity.sourceUrl+'?pid=example&medium=api',pricingInfo:{type:'PER_PERSON'},
  itinerary:{duration:{fixedDurationInMinutes:390}},
  destinations:[{ref:'4498',primary:true}],
  images:[{isCover:true,variants:[
    {url:'https://hare-media-cdn.tripadvisor.com/media/attractions-splice-spp-400x400/07/94/40/f3.jpg',width:400,height:400},
    {url:'https://hare-media-cdn.tripadvisor.com/media/attractions-splice-spp-720x480/07/94/40/f3.jpg',width:720,height:480},
  ]}]
};
const schedule={productCode:identity.productCode,currency:'COP',summary:{fromPrice:100000,partnerNetFromPrice:80000},bookableItems:[{productOptionCode:'test'}]};
const taxonomy={destinations:[{destinationId:4498,name:'Cartagena',type:'CITY',parentDestinationId:21},{destinationId:21,name:'Colombia',type:'COUNTRY'}]};
test('normalize exact official product, starting price, supplier currency, taxonomy and cover',()=>{
  const a=parseViatorProduct(identity,product,schedule,taxonomy);
  assert.deepEqual(a.details,{name:'Synthetic coastal boat excursion',duration:'6 hr 30 min',location:'Cartagena, Colombia',price:100000,currency:'COP',priceBasis:'per_person',priceQualifier:'from'});
  assert.equal(a.affiliateUrl,product.productUrl);
  assert.equal(a.coverCandidate.width,720);
});
test('documented Basic API cover CDN is recognized as a candidate, not downloaded',()=>{
  // Official Basic Access Golden Path documents this media-cdn hostname.
  // The payload remains synthetic; verify exact-product response and usage terms before enabling.
  const url='https://media-cdn.tripadvisor.com/media/attractions-splice-spp-540x360/07/94/40/f3.jpg';
  const a=parseViatorProduct(identity,{...product,images:[{isCover:true,variants:[{url,width:540,height:360}]}]},schedule,taxonomy);
  assert.deepEqual(a.coverCandidate,{url,width:540,height:360});
});
test('missing or ambiguous covers do not substitute another photo',()=>{
  const variants=product.images[0].variants;
  for(const images of [undefined,[],[{isCover:false,variants}],[{isCover:true,variants},{isCover:true,variants}]]){
    assert.equal(parseViatorProduct(identity,{...product,images},schedule,taxonomy).coverCandidate,undefined);
  }
});
test('documented hostname is still constrained to the explicit media path and safe URL',()=>{
  for(const url of [
    'https://media-cdn.tripadvisor.com.evil.test/media/attractions-splice-spp-540x360/07/94/40/f3.jpg',
    'https://media-cdn.tripadvisor.com@evil.test/media/attractions-splice-spp-540x360/07/94/40/f3.jpg',
    'https://media-cdn.tripadvisor.com/other/photo.jpg',
    'https://media-cdn.tripadvisor.com/media/attractions-splice-spp-540x360/07/94/40/f3.jpg?token=example',
    'http://media-cdn.tripadvisor.com/media/attractions-splice-spp-540x360/07/94/40/f3.jpg',
  ]){
    assert.equal(parseViatorProduct(identity,{...product,images:[{isCover:true,variants:[{url,width:540,height:360}]}]},schedule,taxonomy).coverCandidate,undefined);
  }
});
test('never mix another product or inactive record',()=>{
  assert.equal(parseViatorProduct(identity,{...product,productCode:'999P1'},schedule,taxonomy),null);
  assert.equal(parseViatorProduct(identity,{...product,status:'INACTIVE'},schedule,taxonomy),null);
  assert.equal(parseViatorProduct(identity,{...product,productUrl:fixtures[1][0]},schedule,taxonomy),null);
});
test('mismatched, missing, free placeholder or sold-out schedule leaves price unset',()=>{
  for(const bad of [undefined,{...schedule,productCode:'999P1'},{...schedule,summary:{fromPrice:0}},{...schedule,bookableItems:[]},{...schedule,currency:'$'}]){
    const a=parseViatorProduct(identity,product,bad,taxonomy);
    assert.equal(a.details.price,undefined);
    assert.equal(a.details.currency,undefined);
  }
});
test('uncertain unit, multiple destinations and malicious cover are not treated as facts',()=>{
  const a=parseViatorProduct(identity,{...product,pricingInfo:{type:'UNIT'},destinations:[{ref:'4498',primary:true},{ref:'21',primary:true}],images:[{isCover:true,variants:[{url:'https://hare-media-cdn.tripadvisor.com.evil.test/x.jpg',width:720,height:480}]}]},schedule,taxonomy);
  assert.equal(a.details.priceBasis,'unspecified');
  assert.equal(a.details.location,undefined);
  assert.equal(a.coverCandidate,undefined);
});
test('missing key never requests any URL',async()=>{
  let calls=0;
  assert.deepEqual(await importViatorActivity(identity.sourceUrl,{fetcher:async()=>{calls++;throw Error();}}),{ok:false,code:'not_configured'});
  assert.equal(calls,0);
});
test('exact official endpoint and exact code; no redirect, no raw URL or booking call',async()=>{
  const calls=[];
  const r=await importViatorActivity(identity.sourceUrl+'?secret=not-forwarded',{apiKey:'test-key',taxonomy,fetcher:async(url,init)=>{
    calls.push([url,init]);
    return Response.json(url.includes('/availability/')?schedule:product);
  }});
  assert.equal(r.ok,true);
  assert.deepEqual(calls.map(c=>c[0]),['https://api.viator.com/partner/products/366502P3','https://api.viator.com/partner/availability/schedules/366502P3']);
  for(const [,init] of calls){assert.equal(init.redirect,'error');assert.equal(init.headers['exp-api-key'],'test-key');}
});
test('stop on access denial and rate limiting, do not fall back to scraping',async()=>{
  for(const [status,code] of [[401,'denied'],[403,'denied'],[429,'rate_limited']]){
    let calls=0;
    const r=await importViatorActivity(identity.sourceUrl,{apiKey:'test-key',fetcher:async()=>{calls++;return new Response('',{status});}});
    assert.deepEqual(r,{ok:false,code}); assert.equal(calls,1);
  }
});
test('valid product still imports if schedule is unavailable, but no price invented',async()=>{
  const r=await importViatorActivity(identity.sourceUrl,{apiKey:'test-key',taxonomy,fetcher:async(url)=>url.includes('/availability/')?new Response('',{status:429}):Response.json(product)});
  assert.equal(r.ok,true);assert.equal(r.imported.details.price,undefined);
});
