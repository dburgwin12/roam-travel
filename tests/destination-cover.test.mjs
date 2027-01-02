import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cityFromGeocode,parseCitySuggestions,citySearchRequest,destinationLabel,suggestTripName,normalizeDestination,
  isCartagenaColombiaDestination,coverMatchesDestination,cityWikiRequest,verifiedCityPage,commonsCityRequest,
  photographicFilename,licensedCityPhoto,safeCoverAttribution,validTripCoverPath,COVER_LICENSES,
} from '../src/lib/destination-cover-core.ts';

const france={id:2988507,name:'Paris',country:'France',country_code:'FR',admin1:'Île-de-France Region',feature_code:'PPLC',population:2138551,latitude:48.85341,longitude:2.3488};
const texas={id:4717560,name:'Paris',country:'United States',country_code:'US',admin1:'Texas',feature_code:'PPL',population:25000,latitude:33.6609,longitude:-95.5555};
const colombia={id:3687238,name:'Cartagena',country:'Colombia',country_code:'CO',admin1:'Departamento de Bolívar',feature_code:'PPLA',population:914552,latitude:10.39817,longitude:-75.49328};
const spain={id:2520058,name:'Cartagena',country:'Spain',country_code:'ES',admin1:'Murcia',feature_code:'PPLA3',population:211996,latitude:37.60197,longitude:-0.98397};
const paris=cityFromGeocode(france);
const file='Paris skyline photograph.jpg';
function article({...overrides}={}){
  return {pageid:123,ns:0,title:'Paris',pageimage:file,pageprops:{wikibase_item:'Q90','wikibase-shortdesc':'Capital city of France'},coordinates:[{primary:true,lat:48.8567,lon:2.3522,type:'city',country:'FR',globe:'earth'}],...overrides};
}
function commons(override={}){
  return {query:{pages:[{ns:6,title:'File:'+file,imageinfo:[{
    mime:'image/jpeg',thumbwidth:960,thumbheight:720,descriptionurl:'https://commons.wikimedia.org/wiki/File:Paris_skyline_photograph.jpg',
    thumburl:'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Paris_skyline_photograph.jpg/960px-Paris_skyline_photograph.jpg?utm_source=tracking',
    extmetadata:{LicenseShortName:{value:'CC BY-SA 3.0'},LicenseUrl:{value:'http://creativecommons.org/licenses/by-sa/3.0/'},Artist:{value:'<a href="https://example.invalid">Photographer</a>'},Restrictions:{value:''},ObjectName:{value:'Paris skyline photograph'}},
    ...override,
  }]}]}};
}

test('autocomplete queries only official geocoding and filters partial country locally',()=>{
  const request=citySearchRequest('Cartagena, Col');
  assert.equal(request.origin,'https://geocoding-api.open-meteo.com');
  assert.equal(request.searchParams.get('name'),'Cartagena');
  const chosen=parseCitySuggestions('Cartagena, Col',{results:[spain,colombia]});
  assert.equal(chosen.length,1);
  assert.equal(chosen[0].country,'Colombia');
  assert.equal(destinationLabel(chosen[0]),'Cartagena, Departamento de Bolívar, Colombia');
  assert.equal(citySearchRequest('123 Main Street, Dallas'),null);
  assert.equal(citySearchRequest('https://example.invalid/secret'),null);
  assert.equal(citySearchRequest('A'),null);
});
test('autocomplete distinguishes same city names and omits conflicting duplicate canonical labels',()=>{
  assert.deepEqual(parseCitySuggestions('Par',{results:[france,texas]}).map(city=>city.countryCode),['FR','US']);
  assert.deepEqual(parseCitySuggestions('Paris, Tex',{results:[france,texas]}).map(city=>city.countryCode),['US']);
  const duplicate={...texas,id:987,latitude:31,longitude:-95};
  assert.equal(parseCitySuggestions('Paris, Texas',{results:[texas,duplicate]}).length,0);
  assert.equal(cityFromGeocode({...france,feature_code:'PCLI'}),null);
});
test('canonical city label and editable trip title suggestion use travel date or current calendar year',()=>{
  assert.equal(suggestTripName(destinationLabel(paris),'2028-05-01',paris,2027),'Paris 2028');
  assert.equal(suggestTripName('Cartagena, Colombia',null,null,2027),'Cartagena 2027');
  assert.equal(suggestTripName('Japan',null,null,2027),'Japan 2027');
  assert.equal(suggestTripName('',null,null,2027),'');
});
test('only actual Cartagena Colombia uses bundled fallback; stale automatic cover stays hidden',()=>{
  assert.equal(isCartagenaColombiaDestination('Cartagena, Colombia'),true);
  assert.equal(isCartagenaColombiaDestination(destinationLabel(cityFromGeocode(colombia))),true);
  assert.equal(isCartagenaColombiaDestination('Cartagena'),false);
  assert.equal(isCartagenaColombiaDestination('Cartagena, Spain'),false);
  assert.equal(isCartagenaColombiaDestination('Cartagena, Magdalena, Colombia'),false);
  assert.equal(coverMatchesDestination({cover_mode:'automatic',cover_destination:'Paris, France',destination:'Tokyo, Japan'}),false);
  assert.equal(coverMatchesDestination({cover_mode:'automatic',cover_destination:'Paris, France',destination:' Paris , France '}),true);
  assert.equal(coverMatchesDestination({cover_mode:'manual',cover_destination:null,destination:'Tokyo, Japan'}),true);
  assert.equal(normalizeDestination('São Paulo, Brazil'),'sao paulo,brazil');
});
test('city article must match exact name, geocoded coordinates, country, and city-like metadata',()=>{
  assert.equal(cityWikiRequest(paris).origin,'https://en.wikipedia.org');
  assert.deepEqual(verifiedCityPage(paris,{query:{pages:[article()]}}),{title:'Paris',filename:file,wikidataId:'Q90'});
  assert.equal(verifiedCityPage(paris,{query:{pages:[article({title:'Paris, Texas',coordinates:[{primary:true,lat:33.6609,lon:-95.5555,type:'city',country:'US'}]})]}}),null);
  assert.equal(verifiedCityPage(paris,{query:{pages:[article({coordinates:[{primary:true,lat:48.85,lon:2.35,type:'city',country:'US'}]})]}}),null);
  assert.equal(verifiedCityPage(paris,{query:{pages:[article({pageprops:{wikibase_item:'Q90',disambiguation:''}})]}}),null);
  assert.equal(verifiedCityPage(paris,{query:{pages:[article({pageimage:'Flag_of_France.png'})]}}),null);
  assert.equal(verifiedCityPage(paris,{query:{pages:[article({title:'Louvre Museum'})]}}),null);
  assert.equal(verifiedCityPage(paris,{query:{pages:[article(),article({pageid:124})]}}),null);
});
test('Commons image request only uses verified photographic file title',()=>{
  assert.equal(commonsCityRequest(file).origin,'https://commons.wikimedia.org');
  assert.equal(commonsCityRequest('Flag_of_city.svg'),null);
  assert.equal(photographicFilename('Map_of_Paris.jpg'),false);
  assert.equal(photographicFilename('Paris logo.png'),false);
  assert.equal(photographicFilename('https://elsewhere.example/photo.jpg'),false);
});
test('licensed official thumbnail with correct title/source and canonical license is accepted without tracking',()=>{
  const result=licensedCityPhoto(file,commons());
  assert.equal(result.url,'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Paris_skyline_photograph.jpg/960px-Paris_skyline_photograph.jpg');
  assert.deepEqual(result.attribution,{title:file,artist:'Photographer',license:'CC BY-SA 3.0',source:'https://commons.wikimedia.org/wiki/File:Paris_skyline_photograph.jpg',licenseUrl:COVER_LICENSES['CC BY-SA 3.0']});
  assert.deepEqual(safeCoverAttribution(result.attribution),result.attribution);
  assert.equal(licensedCityPhoto(file,commons({thumburl:'https://evil.example/wikipedia/commons/thumb/a/ab/Paris_skyline_photograph.jpg/960px-Paris_skyline_photograph.jpg'})),null);
  assert.equal(licensedCityPhoto(file,commons({thumburl:'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Unrelated.jpg/960px-Unrelated.jpg'})),null);
  assert.equal(licensedCityPhoto(file,commons({descriptionurl:'https://commons.wikimedia.org/wiki/File:Unrelated.jpg'})),null);
  assert.equal(licensedCityPhoto(file,commons({thumbwidth:120,thumbheight:100})),null);
  const restricted=commons();restricted.query.pages[0].imageinfo[0].extmetadata.Restrictions.value='Unknown restrictions';
  assert.equal(licensedCityPhoto(file,restricted),null);
  const invalid=commons();invalid.query.pages[0].imageinfo[0].extmetadata.LicenseShortName.value='All rights reserved';
  assert.equal(licensedCityPhoto(file,invalid),null);
  const mismatched=commons();mismatched.query.pages[0].imageinfo[0].extmetadata.LicenseUrl.value='https://creativecommons.org/licenses/by/4.0/';
  assert.equal(licensedCityPhoto(file,mismatched),null);
});
test('cover-specific private path cannot reference another trip, owner, or ordinary uploaded activity image',()=>{
  const trip='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',owner='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const filename='cover-12345678-1234-4234-8234-123456789012.jpg';
  assert.equal(validTripCoverPath(trip+'/'+owner+'/'+filename,trip,owner),true);
  assert.equal(validTripCoverPath(trip+'/other/'+filename,trip,owner),false);
  assert.equal(validTripCoverPath(trip+'/'+owner+'/12345678-1234-4234-8234-123456789012.jpg',trip,owner),false);
  assert.equal(validTripCoverPath('https://upload.wikimedia.org/'+filename,trip,owner),false);
});
