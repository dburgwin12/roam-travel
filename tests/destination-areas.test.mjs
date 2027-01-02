import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {exactDestinationArea,searchDestinationAreas,areaLandscapeRequest,areaLandscapeCandidates} from '../src/lib/destination-areas.ts';

test('Japan and Europe appear as deterministic broad destination choices',()=>{
  assert.equal(searchDestinationAreas('Jap')[0].name,'Japan');
  assert.equal(searchDestinationAreas('Japan')[0].kind,'country');
  assert.equal(searchDestinationAreas('Euro')[0].name,'Europe');
  assert.equal(exactDestinationArea('Europe').kind,'region');
  assert.equal(exactDestinationArea('UK').name,'United Kingdom');
  assert.equal(exactDestinationArea('US').name,'United States');
  assert.equal(exactDestinationArea('Turkey').name,'Türkiye');
  assert.equal(exactDestinationArea('Japan, Tokyo'),null);
  assert.deepEqual(searchDestinationAreas('Tokyo, Japan'),[]);
});
test('generic destination photo lookup uses fixed official Commons category, not arbitrary URLs',()=>{
  const request=areaLandscapeRequest(exactDestinationArea('France'));
  assert.equal(request.origin,'https://commons.wikimedia.org');
  assert.equal(request.searchParams.get('cmtitle'),'Category:Landscapes of France');
  assert.deepEqual(areaLandscapeCandidates({query:{categorymembers:[{ns:6,title:'File:Mountain panorama.jpg'},{ns:6,title:'File:Old landscape painting.jpg'},{ns:14,title:'Category:Mountain landscape.jpg'},{ns:6,title:'File:Flag.jpg'}]}}),['Mountain panorama.jpg']);
});
test('bundled actual Japan and Europe photos and attributions exist as licensed JPEGs',()=>{
  const credits=fs.readFileSync(new URL('../public/destination-covers/ATTRIBUTION.txt',import.meta.url),'utf8');
  for(const [file,artist] of [['japan.jpg','Alpsdake'],['europe.jpg','Jacek Rużyczka']]){
    const data=fs.readFileSync(new URL('../public/destination-covers/'+file,import.meta.url));
    assert.equal(data[0],0xff);assert.equal(data[1],0xd8);assert.equal(data.at(-2),0xff);assert.equal(data.at(-1),0xd9);
    assert.ok(data.length>30000);
    assert.ok(credits.includes(artist));
  }
  assert.ok(credits.includes('https://creativecommons.org/licenses/by-sa/4.0/'));
});
