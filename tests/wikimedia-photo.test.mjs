import test from 'node:test';
import assert from 'node:assert/strict';
import { licensedCommonsPhoto, safePhotoAttribution, importWikipediaPhoto } from '../src/lib/wikimedia-photo.ts';
import { wikipediaActivityRequest } from '../src/lib/public-activity-import.ts';

const fixture=()=>({query:{pages:[{ns:6,title:'File:Karibiska havet i Colombia.jpg',imageinfo:[{mime:'image/jpeg',
  thumburl:'https://upload.wikimedia.org/wikipedia/commons/f/f9/Karibiska_havet_i_Colombia.jpg?utm_source=commons',
  descriptionurl:'https://commons.wikimedia.org/wiki/File:Karibiska_havet_i_Colombia.jpg',
  extmetadata:{Artist:{value:'<a href="//commons.wikimedia.org/wiki/User:Segab">Segab</a>'},LicenseShortName:{value:'Public domain'},Restrictions:{value:''}},
}]}]}});
test('Commons photo has explicit licensed source, artist and tracking-free link',()=>{
  const result=licensedCommonsPhoto(fixture());assert.equal(result.attribution.artist,'Segab');
  assert.equal(result.attribution.license,'Public domain');assert.equal(new URL(result.url).search,'');
  assert.deepEqual(safePhotoAttribution(result.attribution),result.attribution);
});
test('reject unlicensed, restricted, nonimage or arbitrary URLs',()=>{
  for(const tweak of [
    p=>p.extmetadata.LicenseShortName.value='All rights reserved',p=>p.extmetadata.Restrictions.value='noncommercial',
    p=>p.extmetadata.Artist.value='',p=>p.mime='image/svg+xml',p=>p.thumburl='https://upload.wikimedia.org.evil.test/wikipedia/commons/f/f9/photo.jpg',
    p=>p.descriptionurl='https://evil.test/wiki/File:photo.jpg',p=>p.thumburl='https://upload.wikimedia.org@evil.test/wikipedia/commons/f/f9/photo.jpg',
  ]){const f=fixture();tweak(f.query.pages[0].imageinfo[0]);assert.equal(licensedCommonsPhoto(f),null);}
  const credit=licensedCommonsPhoto(fixture()).attribution;
  assert.equal(safePhotoAttribution({...credit,licenseUrl:'javascript:alert(1)'}),null);
});
test('import requests only verified endpoints and returns bounded image with attribution',async t=>{
  const paths=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');assert.equal(options.referrerPolicy,'no-referrer');
    const u=new URL(url);paths.push(u.host);
    if(u.host==='en.wikipedia.org')return Response.json({query:{pages:[{ns:0,pageimage:'Karibiska_havet_i_Colombia.jpg'}]}});
    if(u.host==='commons.wikimedia.org')return Response.json(fixture());
    if(u.host==='upload.wikimedia.org')return new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'image/jpeg'}});
    throw Error('unexpected request');
  });
  assert.equal(await importWikipediaPhoto(new URL('https://evil.test/w/api.php?titles=A')),null);
  const photo=await importWikipediaPhoto(wikipediaActivityRequest('https://en.wikipedia.org/wiki/Rosario_Islands'));
  assert.deepEqual(paths,['en.wikipedia.org','commons.wikimedia.org','upload.wikimedia.org']);assert.equal(photo.file.size,3);
  assert.equal(photo.attribution.artist,'Segab');
});

test('verified legacy Creative Commons license and official thumbnail host',()=>{
 const f=fixture();const info=f.query.pages[0].imageinfo[0];
 info.extmetadata.LicenseShortName.value='CC BY-SA 3.0';info.extmetadata.LicenseUrl={value:'http://creativecommons.org/licenses/by-sa/3.0/'};
 info.thumburl='https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f9/Karibiska_havet_i_Colombia.jpg/960px-Karibiska_havet_i_Colombia.jpg';
 const p=licensedCommonsPhoto(f,'Karibiska_havet_i_Colombia.jpg');
 assert.equal(p.attribution.licenseUrl,'https://creativecommons.org/licenses/by-sa/3.0/');
 assert.equal(new URL(p.url).host,'thumb.wikimedia.org');
 assert.equal(licensedCommonsPhoto(f,'Another.jpg'),null);
 info.extmetadata.LicenseUrl.value='https://creativecommons.org/licenses/by-nc/3.0/';
 assert.equal(licensedCommonsPhoto(f),null);
});
