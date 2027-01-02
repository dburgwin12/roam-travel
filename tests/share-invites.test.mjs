import test from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import {isShareInviteToken,shareInvitePath,shareInviteUrl,normalizeSharePhone,shareInviteSmsHref,normalizeShareName,createShareInvite,listShareInvites,getShareInviteStatus,requestShareInvite,decideShareInvite,revokeShareInvite} from '../src/lib/share-invites.ts';
const token='a1'.repeat(32),origin='https://roam.example',link=origin+'/join/'+token;
const trip='8b111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa',id='8b222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const date='2027-01-09T12:00:00.000Z';

test('opaque link is exact HTTPS origin and lowercase hex capability without query',()=>{
  assert.equal(isShareInviteToken(token),true);assert.equal(shareInvitePath(token),'/join/'+token);
  assert.equal(shareInviteUrl(origin,token),link);
  for(const bad of ['a'.repeat(63),'A'.repeat(64),token+'?x=secret','../'+token])assert.throws(()=>shareInvitePath(bad));
  for(const bad of ['http://roam.example','https://roam.example/path','https://user@roam.example','https://roam.example?x=y'])assert.throws(()=>shareInviteUrl(bad,token));
});

test('phone number is optional, explicitly international, and cannot inject SMS recipients or headers',()=>{
  assert.equal(normalizeSharePhone(''),'');
  assert.equal(normalizeSharePhone('+1 (555) 010-1234'),'+15550101234');
  assert.equal(normalizeSharePhone('+44 7700 900123'),'+447700900123');
  for(const bad of ['5550101234','+05550101234','+15550101234;+15550000000','+15550101234?body=override','+15550101234\r\n','+12','+1234567890123456','+1abc5550101234','+1,5550101234'])assert.equal(normalizeSharePhone(bad),null,bad);
  const href=shareInviteSmsHref('+1 (555) 010-1234',link);
  assert.ok(href.startsWith('sms:+15550101234?body='));
  assert.match(decodeURIComponent(href.split('?body=')[1]),/private Roam trip/);
  assert.ok(decodeURIComponent(href.split('?body=')[1]).endsWith(link));
  assert.ok(shareInviteSmsHref('',link).startsWith('sms:?body='));
  assert.equal(shareInviteSmsHref('+1?body=oops',link),null);
  assert.equal(shareInviteSmsHref('',link+'?query=private'),null);
  assert.equal(shareInviteSmsHref('','javascript:alert(1)'),null);
});
test('display name supports normal Unicode text but rejects control and directional spoofing',()=>{
  assert.equal(normalizeShareName('  Alex   María  '),'Alex María');
  assert.equal(normalizeShareName('旅人'),'旅人');
  for(const val of ['', ' ', 'a'.repeat(81),'Name\u202e','Name\r\n'])assert.equal(normalizeShareName(val),null);
});
test('pinned QR encoder creates local PNG for exact opaque join URI',async()=>{
  const qr=QRCode.create(link,{errorCorrectionLevel:'M'});
  assert.ok(qr.modules.size>21);
  const dataUrl=await QRCode.toDataURL(link,{width:224,margin:4,errorCorrectionLevel:'M'});
  assert.ok(dataUrl.startsWith('data:image/png;base64,'));
  const bytes=Buffer.from(dataUrl.split(',')[1],'base64');
  assert.deepEqual([...bytes.subarray(0,8)],[137,80,78,71,13,10,26,10]);
});
test('guest client strips all pre-approval trip identifiers and sends only token and chosen display name',async()=>{
  let seen;
  const client={rpc:async(name,args)=>{seen={name,args};return {data:[{status:'pending',approved_trip_id:trip}],error:null};}};
  assert.deepEqual(await requestShareInvite(client,token,' Alex '),{status:'pending',approved_trip_id:null});
  assert.deepEqual(seen,{name:'request_trip_share_invite',args:{p_token:token,p_display_name:'Alex'}});
  assert.deepEqual(await getShareInviteStatus(client,token),{status:'pending',approved_trip_id:null});
  assert.deepEqual(seen,{name:'get_trip_share_invite_status',args:{p_token:token}});
  const approved={rpc:async()=>({data:[{status:'approved',approved_trip_id:trip}],error:null})};
  assert.deepEqual(await getShareInviteStatus(approved,token),{status:'approved',approved_trip_id:trip});
  assert.deepEqual(await getShareInviteStatus(approved,'bad'),{status:'unavailable',approved_trip_id:null});
});
test('owner list whitelists requester status fields and ignores raw tokens/hashes',async()=>{
  const fake={rpc:async()=>({data:[{id,status:'pending',created_at:date,expires_at:date,requested_at:date,requester_name:'Alex',requester_email:'alex@example.invalid',decided_at:null,token,token_hash:'not-ui-data',phone:'not-ui-data'}],error:null})};
  const result=await listShareInvites(fake,trip);
  assert.deepEqual(result,[{id,status:'pending',created_at:date,expires_at:date,requested_at:date,requester_name:'Alex',requester_email:'alex@example.invalid',decided_at:null}]);
});
test('owner create only receives raw token once; decisions and revocation send IDs, never phone or token',async()=>{
  let calls=[];
  const client={rpc:async(name,args)=>{
    calls.push({name,args});
    return {data:name==='create_trip_share_invite'?[{id,token,expires_at:date}]:name==='decide_trip_share_invite'?'approved':'revoked',error:null};
  }};
  assert.deepEqual(await createShareInvite(client,trip),{id,token,expires_at:date});
  assert.equal(await decideShareInvite(client,trip,id,true),'approved');
  assert.equal(await revokeShareInvite(client,trip,id),'revoked');
  assert.deepEqual(calls,[{name:'create_trip_share_invite',args:{p_trip:trip}},
    {name:'decide_trip_share_invite',args:{p_trip:trip,p_invite:id,p_approve:true}},
    {name:'revoke_trip_share_invite',args:{p_trip:trip,p_invite:id}}]);
});
