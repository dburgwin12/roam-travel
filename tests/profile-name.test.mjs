import test from 'node:test';
import assert from 'node:assert/strict';
import {validProfileName,profileNameError,requiresProfileName} from '../src/lib/profile-name-core.ts';
test('explicit chosen names normalize whitespace and accept international names',()=>{
  assert.equal(validProfileName('  Alex   Morgan  '),'Alex Morgan');
  assert.equal(validProfileName('María O’Connor'),'María O’Connor');
  assert.equal(validProfileName('김민수'),'김민수');
  assert.equal(validProfileName('dburgwin12'),'dburgwin12'); // a valid explicitly chosen name
});
test('blank, email addresses, markup, control characters and excess length are excluded',()=>{
  for(const value of ['',null,'David@example.com','<b>David</b>','David\nMorgan','a'.repeat(61),'\u202eAlice','12345'])assert.equal(validProfileName(value),null);
  assert.match(profileNameError('name@example.com'),/not an email/);
  assert.equal(profileNameError('Alex'),null);
});
test('protected entry paths gate in place while auth callback and recovery stay untouched',()=>{
  for(const value of ['/dashboard','/trips/uuid','/invite/uuid','/join/'+'a'.repeat(64)])assert.equal(requiresProfileName(value),true);
  for(const value of [null,'/','/login','/profile','/auth/callback','/forgot-password','/reset-password','/dashboard-fake'])assert.equal(requiresProfileName(value),false);
});
