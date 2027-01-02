import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalTripcomUrl, isPublicTripcomAddress, parseTripcomActivity, importTripcomActivity, importTripcomActivityDetailed, createPinnedTripcomLookup, classifyTripcomResponse } from '../src/lib/tripcom-import.ts';

const URL = 'https://us.trip.com/things-to-do/detail/123456';
function fixture({ id = 123456, name = 'Sample reef tour', unit = 'person', type = 'AggregateOffer', price = 35.06, sourceUrl = URL, currency = 'USD', location = 'Coral Bay', duration } = {}) {
  const graph = {
    '@graph': [
      { '@type': 'Organization', name: 'Trip.com' },
      { '@type': 'Product', sku: id, '@id': sourceUrl + '#product', name,
        image: 'https://example.test/never-import.jpg',
        description: 'Do not copy copyrighted marketing prose.',
        offers: { '@type': type, url: sourceUrl, lowPrice: price, price, priceCurrency: currency },
      },
    ],
  };
  const nextData = {
    props: { pageProps: { initialState: { __STATE_MAP__: { PageModel: { ds: { getProductInfo: [
      { productId: 999999, basicInfo: { duration: '8 hours' }, cityInfo: { destinationInfos: [{ enName: 'Unrelated location' }] }},
      { productId: id, priceInfo: { priceUnit: unit }, cityInfo: { destinationInfos: [{ enName: location }] }, basicInfo: { duration } },
    ] } } } } } },
  };
  return '<html><script type="application/ld+json">' + JSON.stringify(graph) + '</script><script id="__NEXT_DATA__" type="application/json">' + JSON.stringify(nextData) + '</script></html>';
}

test('strict canonical URL allowlist rejects private, lookalike, normalized and tokenized inputs', () => {
  assert.equal(canonicalTripcomUrl(URL), URL);
  for (const invalid of [
    'http://us.trip.com/things-to-do/detail/123456',
    'https://trip.com/things-to-do/detail/123456',
    'https://us.trip.com.evil.example/things-to-do/detail/123456',
    'https://user:secret@us.trip.com/things-to-do/detail/123456',
    'https://us.trip.com:443/things-to-do/detail/123456',
    'https://us.trip.com/things-to-do/other/../detail/123456',
    'https://us.trip.com/things-to-do/detail/%31',
    URL + '?eid=secret',
    URL + '#secret',
    URL + '/booking',
    'https://127.0.0.1/things-to-do/detail/123456',
    'https://[::1]/things-to-do/detail/123456',
    'https://us.trip.com/things-to-do/locales/en-US',
  ]) assert.equal(canonicalTripcomUrl(invalid), null, invalid);
});

test('explicit anticipated public IPv4 only', () => {
  assert.equal(isPublicTripcomAddress('93.184.216.34'), true);
  assert.equal(isPublicTripcomAddress('8.8.8.8'), true);
  for (const address of ['127.0.0.1', '10.0.0.1', '172.23.1.2', '192.168.0.1', '169.254.169.254', '100.64.0.2', '0.0.0.0', '224.0.0.1', '255.255.255.255', '192.0.2.1', '198.51.100.1', '203.0.113.1', '::1', '::ffff:127.0.0.1', '999.123.1.2']) {
    assert.equal(isPublicTripcomAddress(address), false, address);
  }
});

test('matches exact public product and parses only attributed facts', () => {
  const result = parseTripcomActivity(fixture({ duration: 'PT2H30M' }), URL);
  assert.deepEqual(result, {
    details: { name: 'Sample reef tour', price: 35.06, currency: 'USD', priceQualifier: 'from', priceBasis: 'per_person', location: 'Coral Bay', duration: '2 hr 30 min' },
    source: 'Trip.com', sourceUrl: URL,
  });
  assert.ok(!('image' in result.details));
  assert.ok(!('description' in result.details));
});

test('unknown basis and duration stay unknown; never use unrelated product', () => {
  const result = parseTripcomActivity(fixture({ unit: 'unknown', duration: '12:00:00' }), URL);
  assert.equal(result.details.priceBasis, 'unspecified');
  assert.equal(result.details.duration, undefined);
  assert.equal(result.details.location, 'Coral Bay');
});

test('explicit total and exact price qualifiers preserved', () => {
  const result = parseTripcomActivity(fixture({ type: 'Offer', unit: 'group', price: 150 }), URL);
  assert.equal(result.details.priceQualifier, 'exact');
  assert.equal(result.details.priceBasis, 'total');
  assert.equal(result.details.price, 150);
});

test('wrong ID, wrong source, script injection and malformed markup rejected', () => {
  assert.equal(parseTripcomActivity(fixture({ id: 999999 }), URL), null);
  assert.equal(parseTripcomActivity(fixture({ sourceUrl: 'https://example.test/private' }), URL), null);
  assert.equal(parseTripcomActivity(fixture({ name: '<script>alert(1)</script>' }), URL), null);
  assert.equal(parseTripcomActivity('<script type="application/ld+json">{not-json}</script>', URL), null);
  assert.equal(parseTripcomActivity('<h1>Unstructured challenge or login page</h1>', URL), null);
});

test('price without valid currency does not autofill', () => {
  const result = parseTripcomActivity(fixture({ currency: 'invalid' }), URL);
  assert.equal(result.details.price, undefined);
  assert.equal(result.details.priceBasis, undefined);
});

test('unsupported URL returns before network lookup', async () => {
  assert.equal(await importTripcomActivity('https://127.0.0.1/'), null);
});

test('pinned provider lookup supports single and all-address Node TLS callbacks', () => {
  const lookup = createPinnedTripcomLookup('93.184.216.34');
  lookup('us.trip.com', { family: 4 }, (error, address, family) => {
    assert.equal(error, null);
    assert.equal(address, '93.184.216.34');
    assert.equal(family, 4);
  });
  lookup('us.trip.com', { family: 4, all: true }, (error, addresses) => {
    assert.equal(error, null);
    assert.deepEqual(addresses, [{ address: '93.184.216.34', family: 4 }]);
  });
  lookup('evil.example', { all: true }, (error, addresses) => {
    assert.equal(error.code, 'ERR_INVALID_IP_ADDRESS');
    assert.deepEqual(addresses, []);
  });
  createPinnedTripcomLookup('127.0.0.1')('us.trip.com', { family: 4 }, (error, address) => {
    assert.equal(error.code, 'ERR_INVALID_IP_ADDRESS');
    assert.equal(address, '');
  });
});

test('bounded provider diagnostics distinguish denial, redirect, format and size', () => {
  const valid = { 'content-type': 'text/html; charset=utf-8', 'content-length': '100' };
  assert.equal(classifyTripcomResponse(200, valid), null);
  assert.deepEqual(classifyTripcomResponse(403, valid), { ok: false, code: 'provider_denied', upstreamStatus: 403 });
  assert.deepEqual(classifyTripcomResponse(429, valid), { ok: false, code: 'provider_rate_limited', upstreamStatus: 429 });
  assert.deepEqual(classifyTripcomResponse(302, valid), { ok: false, code: 'provider_redirect', upstreamStatus: 302 });
  assert.deepEqual(classifyTripcomResponse(503, valid), { ok: false, code: 'provider_http_error', upstreamStatus: 503 });
  assert.deepEqual(classifyTripcomResponse(200, { 'content-type': 'application/json' }), { ok: false, code: 'unsupported_content' });
  assert.deepEqual(classifyTripcomResponse(200, { ...valid, 'content-encoding': 'br' }), { ok: false, code: 'unsupported_content' });
  assert.deepEqual(classifyTripcomResponse(200, { ...valid, 'content-length': '1500001' }), { ok: false, code: 'response_too_large' });
});

test('invalid import yields only a safe diagnostic reason, with no private input', async () => {
  assert.deepEqual(await importTripcomActivityDetailed(URL + '?token=private'), { ok: false, code: 'invalid_url' });
});

test('redirect normalization is limited to exact product path on same HTTPS host', async ()=>{
  const {classifyTripcomRedirect}=await import('../src/lib/tripcom-import.ts');
  const source='https://us.trip.com/things-to-do/detail/12345';
  const path='/things-to-do/detail/12345';
  assert.deepEqual(classifyTripcomRedirect(source,path,path+'/'),{kind:'same_product_path_variant',safePath:path+'/'});
  assert.deepEqual(classifyTripcomRedirect(source,path,path),{kind:'same_product_loop'});
  assert.deepEqual(classifyTripcomRedirect(source,path,path+'?session=private'),{kind:'same_product_parameters'});
  assert.deepEqual(classifyTripcomRedirect(source,path,'/captcha/verify'),{kind:'provider_access_page'});
  assert.deepEqual(classifyTripcomRedirect(source,path,'/things-to-do/detail/54321'),{kind:'other_provider_page'});
  assert.deepEqual(classifyTripcomRedirect(source,path,'https://evil.test'+path),{kind:'external_destination'});
  assert.deepEqual(classifyTripcomRedirect(source,path,'https://us.trip.com@evil.test'+path),{kind:'external_destination'});
  assert.deepEqual(classifyTripcomRedirect(source,path,null),{kind:'missing_or_invalid'});
});

test('published WWW alternate redirect is followable only for a literal same-product HTTPS destination',async()=>{
  const {classifyTripcomRedirect}=await import('../src/lib/tripcom-import.ts');
  const path='/things-to-do/detail/123456';
  const www='https://www.trip.com'+path;
  assert.deepEqual(classifyTripcomRedirect(URL,path,www),{kind:'official_alternate_product',safeHost:'www.trip.com',safePath:path});
  assert.deepEqual(classifyTripcomRedirect(URL,path,www+'/'),{kind:'official_alternate_product',safeHost:'www.trip.com',safePath:path+'/'});
  assert.deepEqual(classifyTripcomRedirect(URL,path,www+'?session=private'),{kind:'same_product_parameters'});
  assert.deepEqual(classifyTripcomRedirect(URL,path,www+'#private'),{kind:'same_product_parameters'});
  assert.deepEqual(classifyTripcomRedirect(URL,path,'https://trip.com'+path),{kind:'official_host_unverified'});
  assert.deepEqual(classifyTripcomRedirect(URL,path,'https://www.trip.com/login?token=private'),{kind:'provider_access_page'});
  assert.deepEqual(classifyTripcomRedirect(URL,path,'https://www.trip.com/captcha/verify'),{kind:'provider_access_page'});
  assert.deepEqual(classifyTripcomRedirect(URL,path,'https://www.trip.com/things-to-do/detail/654321'),{kind:'other_provider_page'});
  assert.deepEqual(classifyTripcomRedirect(URL,path,'https://www.trip.com.evil.example'+path),{kind:'external_destination'});
  assert.deepEqual(classifyTripcomRedirect(URL,path,'https://www.trip.com@evil.example'+path),{kind:'external_destination'});
  assert.deepEqual(classifyTripcomRedirect(URL,path,'https://user:secret@www.trip.com'+path),{kind:'external_destination'});
  assert.deepEqual(classifyTripcomRedirect(URL,path,'//www.trip.com'+path),{kind:'missing_or_invalid'});
  assert.deepEqual(classifyTripcomRedirect(URL,path,'https://www.trip.com:443'+path),{kind:'missing_or_invalid'});
  assert.deepEqual(classifyTripcomRedirect(URL,path,'https://www.trip.com/things-to-do/a/../detail/123456'),{kind:'missing_or_invalid'});
  assert.deepEqual(classifyTripcomRedirect(URL,path,URL,'www.trip.com'),{kind:'same_product_loop'});
  assert.equal(canonicalTripcomUrl(www),null,'Do not broaden direct user inputs');
});

test('alternate product metadata must match the effective exact host, product ID, and attribution',()=>{
  const www='https://www.trip.com/things-to-do/detail/123456';
  const result=parseTripcomActivity(fixture({sourceUrl:www+'/',currency:'EUR',price:44.50}),URL,www);
  assert.deepEqual(result,{details:{name:'Sample reef tour',price:44.5,currency:'EUR',priceQualifier:'from',priceBasis:'per_person',location:'Coral Bay'},source:'Trip.com',sourceUrl:www+'/'});
  assert.equal(parseTripcomActivity(fixture({sourceUrl:www}),URL),null);
  assert.equal(parseTripcomActivity(fixture({sourceUrl:URL}),URL,www),null);
  assert.equal(parseTripcomActivity(fixture({sourceUrl:www,id:999999}),URL,www),null);
  assert.equal(parseTripcomActivity(fixture({sourceUrl:www}),URL,'https://trip.com/things-to-do/detail/123456'),null);
  assert.equal(parseTripcomActivity(fixture({sourceUrl:www}),URL,www+'?tracking=private'),null);
  assert.equal(parseTripcomActivity(fixture({sourceUrl:www}),URL,'https://www.trip.com/things-to-do/detail/999999'),null);
});

test('alternate HTTPS DNS lookup is pinned independently to precisely WWW host and vetted public address',()=>{
  const lookup=createPinnedTripcomLookup('93.184.216.34','www.trip.com');
  lookup('www.trip.com',{family:4,all:true},(error,addresses)=>{
    assert.equal(error,null);assert.deepEqual(addresses,[{address:'93.184.216.34',family:4}]);
  });
  lookup('us.trip.com',{family:4},(error,address)=>{
    assert.equal(error.code,'ERR_INVALID_IP_ADDRESS');assert.equal(address,'');
  });
  createPinnedTripcomLookup('169.254.169.254','www.trip.com')('www.trip.com',{all:true},(error,addresses)=>{
    assert.equal(error.code,'ERR_INVALID_IP_ADDRESS');assert.deepEqual(addresses,[]);
  });
});
