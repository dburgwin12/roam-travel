import test from 'node:test';
import assert from 'node:assert/strict';
import { importPublicActivity, wikipediaActivityRequest } from '../src/lib/public-activity-import.ts';

test('only a validated English Wikipedia article builds an official API URL', () => {
  const api = wikipediaActivityRequest('https://en.wikipedia.org/wiki/Rosario_Islands?token=private#section');
  assert.equal(api.origin, 'https://en.wikipedia.org');
  assert.equal(api.pathname, '/w/api.php');
  assert.equal(api.searchParams.get('titles'), 'Rosario Islands');
  assert.equal(api.searchParams.get('prop'), 'description');
  assert.equal(api.searchParams.get('origin'), '*');
  assert.equal(api.searchParams.has('token'), false);

  for (const url of [
    'https://en.wikipedia.org.evil.com/wiki/Rosario_Islands',
    'https://en.wikipedia.org@evil.com/wiki/Rosario_Islands',
    'https://secret:secret@en.wikipedia.org/wiki/Rosario_Islands',
    'https://en.wikipedia.org:8080/wiki/Rosario_Islands',
    'https://en.wikipedia.org/wiki/Special%3AUserLogin',
    'https://en.wikipedia.org/wiki/Rosario_Islands%7COther',
    'https://en.wikipedia.org/wiki/Rosario_Islands%2FOther',
    'https://en.wikipedia.org/wiki/Rosario_Islands%0A',
    'https://en.wikipedia.org/w/api.php',
    'https://www.viator.com/tours/Cartagena/123',
    'https://www.airbnb.com/trips/secret',
    'http://en.wikipedia.org/wiki/Rosario_Islands',
  ]) assert.equal(wikipediaActivityRequest(url), null, url);
});

test('public activity importer returns attributed metadata only and never follows redirects or sends credentials', async (t) => {
  let called = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    called++;
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://en.wikipedia.org');
    assert.equal(parsed.pathname, '/w/api.php');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.ok(options.signal instanceof AbortSignal);
    return new Response(JSON.stringify({ query: { pages: [{
      pageid: 987, ns: 0, title: 'Rosario Islands', description: 'Archipelago in Colombia',
      price: 99, images: ['https://unlicensed.example/image'],
    }] } }), { headers: { 'content-type': 'application/json' } });
  });
  assert.equal(await importPublicActivity('https://www.viator.com/tours/Cartagena/123'), null);
  assert.equal(called, 0);
  assert.deepEqual(await importPublicActivity('https://en.wikipedia.org/wiki/Rosario_Islands'), {
    name: 'Rosario Islands',
    description: 'Archipelago in Colombia\nSource: Wikipedia (CC BY-SA 4.0), https://en.wikipedia.org/wiki/Rosario_Islands',
  });
  assert.equal(called, 1);
});

test('missing articles or network errors return null, not invented content', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    query: { pages: [{ ns: 0, title: 'Missing page', missing: true }] },
  })));
  assert.equal(await importPublicActivity('https://en.wikipedia.org/wiki/Missing_page'), null);
  fetchMock.mock.mockImplementation(async () => { throw new TypeError('Offline'); });
  assert.equal(await importPublicActivity('https://en.wikipedia.org/wiki/Rosario_Islands'), null);
});
