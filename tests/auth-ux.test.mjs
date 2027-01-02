import test from 'node:test';
import assert from 'node:assert/strict';
import {authCallbackOrigin,signupCallbackUrl,recoveryCallbackUrl,passwordConfirmationError,remainingConfirmationSeconds,validResendEmail,ROAM_PRODUCTION_ORIGIN} from '../src/lib/auth-destination.ts';

test('signup preserves prior minimum and requires matching password',()=>{
  assert.equal(passwordConfirmationError('abc123','abc123'),null);
  assert.match(passwordConfirmationError('abc','abc'),/6 characters/);
  assert.match(passwordConfirmationError('abc123','xyz123'),/do not match/);
  assert.match(passwordConfirmationError('abc123','abc123',8),/8 characters/);
});
test('production confirmation and recovery links always use canonical origin',()=>{
  const preview='https://roam-travel-git-feat-roam-foundation-david-personal5.vercel.app';
  const invite='/invite/12345678-1234-1234-1234-123456789012';
  const signup=new URL(signupCallbackUrl(preview,invite,'production'));
  assert.equal(signup.origin,ROAM_PRODUCTION_ORIGIN);
  assert.equal(signup.pathname,'/auth/callback');assert.equal(signup.searchParams.get('next'),invite);
  const recovery=new URL(recoveryCallbackUrl(preview,invite,'production'));
  assert.equal(recovery.origin,ROAM_PRODUCTION_ORIGIN);
  assert.equal(recovery.searchParams.get('next'),'/reset-password');
  assert.equal(recovery.searchParams.get('returnTo'),invite);
});
test('preview can retain same-browser origin; unknown redirects rejected',()=>{
  const preview='https://roam-travel-git-feat-roam-foundation-david-personal5.vercel.app';
  const share='/join/'+ 'a'.repeat(64);
  assert.equal(authCallbackOrigin(preview,'preview'),preview);
  assert.equal(authCallbackOrigin('https://untrusted.example','preview'),ROAM_PRODUCTION_ORIGIN);
  assert.equal(authCallbackOrigin('https://roam-travel-eight.vercel.app.untrusted.example'),ROAM_PRODUCTION_ORIGIN);
  assert.equal(new URL(signupCallbackUrl(preview,share,'preview')).searchParams.get('next'),share);
  assert.equal(new URL(signupCallbackUrl(preview,'https://evil.example','preview')).searchParams.get('next'),'/dashboard');
});
test('confirmation cooldown bounded and email validation',()=>{
  assert.equal(remainingConfirmationSeconds(61_000,1_000),60);
  assert.equal(remainingConfirmationSeconds(1_001,1_000),1);
  assert.equal(remainingConfirmationSeconds(999,1_000),0);
  assert.equal(remainingConfirmationSeconds(NaN,1_000),0);
  assert.equal(remainingConfirmationSeconds(99999999,1_000),60);
  assert.equal(validResendEmail(' test+alias@example.com '),true);
  assert.equal(validResendEmail('invalid'),false);
});
