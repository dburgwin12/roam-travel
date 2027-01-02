import test from 'node:test';
import assert from 'node:assert/strict';
import { publicPageProvider, parsePublicActivityPage } from '../src/lib/public-page-provider.ts';
const nps='https://www.nps.gov/thingstodo/hike-kipukapuaulu.htm';
const doc='https://www.doc.govt.nz/parks-and-recreation/places-to-go/central-north-island/places/tongariro-national-park/things-to-do/tracks/tongariro-alpine-crossing/';
const npsHeader='<header class="ThingsToDo__Header"><p class="ThingsToDo__Kicker">Thing to Do</p><h1 class="page-title">Kīpukapuaulu Trail</h1><p class="RelatedParksSubtitle"><a>Hawaiʻi Volcanoes National Park</a></p></header>';
const field=(name,value)=>'<div class="InfoAccordian__Item__Title">'+name+'</div><div class="InfoAccordian__Item__Value">'+value+'</div>';
const npsBody=npsHeader+field('Duration','60-90 Minutes')+field('Activity Fee','No')+field('Location','Kipukapuaulu Trailhead');
const npsHtml=(body=npsBody,og=nps)=>'<html><head><meta content="Kīpukapuaulu Trail (U.S. National Park Service)" property="og:title"><meta property="og:url" content="'+og+'"></head><body>'+body+'</body></html>';
const docMeta='<meta property="og:url" content="'+doc+'"><meta property="og:title" content="Tongariro Alpine Crossing"><meta property="idio:_TypeShortName" content="TrackAndWalkProfilePage"><meta property="idio:Location" content="Central North Island">';
const docBody='<doc-page-title id="main-heading">Tongariro Alpine Crossing</doc-page-title><a class="where-park">Tongariro National Park</a>';
const docHtml=(extra='',body=docBody)=>'<html><head>'+docMeta+extra+'</head><body>'+body+'</body></html>';
const schema=(node)=>'<script type="application/ld+json">'+JSON.stringify(node)+'</script>';
test('only registered literal public hosts and activity paths can be fetched',()=>{
  assert.equal(publicPageProvider(nps).url,nps);
  assert.equal(publicPageProvider(doc.replace(/\/$/, '')).url,doc);
  assert.equal(publicPageProvider(nps.replace('www.','')).url,nps);
  for(const url of [
    'https://nps.gov.evil.com/thingstodo/a.htm',
    'https://www.nps.gov:443/thingstodo/a.htm',
    'https://www.nps.gov@127.0.0.1/thingstodo/a.htm',
    'https://www.nps.gov/thingstodo/x/../a.htm',
    'https://www.nps.gov/thingstodo/%61.htm',
    'https://www.nps.gov/thingstodo/a.htm?private=123',
    'https://www.nps.gov/thingstodo/a.htm#booking',
    'https://www.doc.govt.nz/api/resource',
    'https://www.nps.gov/robots.txt',
    'https://www.viator.com/tours/rome/a/d1-123',
    'https://169.254.169.254/thingstodo/a.htm',
    'file:///etc/passwd',
    'http://www.nps.gov/thingstodo/a.htm',
    'https://www.nps.gov/thingstodo/a.htm\\',
  ])assert.equal(publicPageProvider(url),null,url);
});
test('NPS extracts matching visible name, location, range and attribution, never equates no extra activity fee to free',()=>{
  const imported=parsePublicActivityPage(npsHtml(),nps);
  assert.equal(imported.details.name,'Kīpukapuaulu Trail');
  assert.equal(imported.details.location,'Kipukapuaulu Trailhead, Hawaiʻi Volcanoes National Park');
  assert.equal(imported.details.duration,'60–90 min');
  assert.equal(imported.details.price,undefined);
  assert.match(imported.details.description,/National Park Service/);
});
test('only matching visible activity page identity can populate details',()=>{
  assert.equal(parsePublicActivityPage(npsHtml(npsBody,nps.replace('hike-kipukapuaulu','different')),nps),null);
  assert.equal(parsePublicActivityPage(npsHtml('<p>Access denied</p>'),nps),null);
  assert.equal(parsePublicActivityPage(npsHtml('<script>var injected = '+JSON.stringify(npsBody)+'</script>'),nps),null);
  assert.equal(parsePublicActivityPage(npsHtml('<!--'+npsBody+'-->'),nps),null);
  assert.equal(parsePublicActivityPage(npsHtml().replace('</head>','<meta property="og:url" content="https://example.com/other"></head>'),nps),null);
});
test('NZ DOC exact duration via structured profile metadata',()=>{
  const imported=parsePublicActivityPage(docHtml('<meta property="idio:Completiontime" content="7–8 hr">'),doc);
  assert.equal(imported.details.name,'Tongariro Alpine Crossing');
  assert.equal(imported.details.location,'Tongariro National Park, Central North Island, New Zealand');
  assert.equal(imported.details.duration,'7–8 hr');
  assert.match(imported.details.description,/Department of Conservation \(NZ\), CC BY 4.0/);
  assert.equal(imported.details.price,undefined);
});
test('ambiguous NPS duration and generic category metadata are not inferred',()=>{
  assert.equal(parsePublicActivityPage(npsHtml(npsHeader+field('Duration','1-6 Hours')+field('Duration','7-8 Hours')),nps).details.duration,undefined);
  assert.equal(parsePublicActivityPage(docHtml('<meta property="idio:Duration" content="Over 4 hours">'),doc).details.duration,undefined);
});
test('only a unique matching JSON-LD activity can supply explicit duration and offer with currency',()=>{
  const node={'@type':'TouristTrip',url:doc,name:'Tongariro Alpine Crossing',duration:'PT7H30M',offers:{'@type':'Offer',price:'120.50',priceCurrency:'NZD',url:doc}};
  const imported=parsePublicActivityPage(docHtml(schema(node)),doc);
  assert.equal(imported.details.duration,'7 hr 30 min');
  assert.equal(imported.details.price,120.5);
  assert.equal(imported.details.currency,'NZD');
  assert.equal(imported.details.priceBasis,'unspecified');
  assert.equal(imported.details.priceQualifier,'exact');
  for(const bad of [
    {...node,url:'https://example.com/other'},
    {...node,name:'An unrelated experience'},
    {...node,offers:{...node.offers,url:'https://example.com/other'}},
    {...node,offers:{...node.offers,priceCurrency:undefined}},
    {...node,offers:{...node.offers,availability:'https://schema.org/SoldOut'}},
    {...node,offers:[node.offers,{...node.offers,price:'50'}]},
  ])assert.equal(parsePublicActivityPage(docHtml(schema(bad)),doc).details.price,undefined);
  assert.equal(parsePublicActivityPage(docHtml(schema([node,node])),doc).details.price,undefined);
});
test('aggregate prices are from prices, not guaranteed quotes',()=>{
  const node={'@type':'Product',url:doc,name:'Tongariro Alpine Crossing',offers:{'@type':'AggregateOffer',url:doc,lowPrice:42,priceCurrency:'NZD'}};
  assert.equal(parsePublicActivityPage(docHtml(schema(node)),doc).details.priceQualifier,'from');
});
