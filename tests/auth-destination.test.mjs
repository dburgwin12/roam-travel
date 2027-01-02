import test from 'node:test';
import assert from 'node:assert/strict';
import { safeAuthDestination, safeAuthCallbackDestination, pathWithAuthDestination } from '../src/lib/auth-destination.ts';

const invite = '/invite/123e4567-e89b-12d3-a456-426614174000';

test('login preserves only a valid trip invitation', () => {
  assert.equal(safeAuthDestination(invite), invite);
  for (const value of [null, '/', '/reset-password', '//evil.example', 'https://evil.example', '/invite/invalid', invite + '?extra=1']) {
    assert.equal(safeAuthDestination(value), '/dashboard');
  }
});

test('auth callback additionally allows exactly the recovery path', () => {
  assert.equal(safeAuthCallbackDestination('/reset-password'), '/reset-password');
  assert.equal(safeAuthCallbackDestination(invite), invite);
  for (const value of ['/reset-password?next=https://evil.example', '/reset-password/', '//evil.example', '/\\evil.example']) {
    assert.equal(safeAuthCallbackDestination(value), '/dashboard');
  }
});

test('recovery navigation preserves an invitation and rejects arbitrary destinations', () => {
  assert.equal(pathWithAuthDestination('/forgot-password', invite), '/forgot-password?next=' + encodeURIComponent(invite));
  assert.equal(pathWithAuthDestination('/login', 'https://evil.example'), '/login?next=%2Fdashboard');
});

test('only the exact lowercase opaque join-token route survives sign-in and recovery',()=>{
  const join='/join/'+'a1'.repeat(32);
  assert.equal(safeAuthDestination(join),join);
  assert.equal(safeAuthCallbackDestination(join),join);
  assert.equal(pathWithAuthDestination('/forgot-password',join),'/forgot-password?next='+encodeURIComponent(join));
  for(const path of ['/join/'+'a'.repeat(63),'/join/'+'a'.repeat(65),'/join/'+'A'.repeat(64),join+'/',join+'?next=/dashboard',join+'#x','//join/'+ 'a'.repeat(64),'/join/%61'+'a'.repeat(63),'/join/../dashboard','https://evil.example'+join])assert.equal(safeAuthDestination(path),'/dashboard');
});
