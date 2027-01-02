import test from 'node:test';
import assert from 'node:assert/strict';
import { safePushDestination,genericAnnouncementPayload } from '../src/lib/push-notifications.ts';
const sub={endpoint:'https://fcm.googleapis.com/fcm/send/'+'a'.repeat(30),p256dh:'B'+'a'.repeat(86),auth_key:'a'.repeat(22)};
test('only approved push provider HTTPS paths and subscription key shapes',()=>{
 assert.deepEqual(safePushDestination(sub),sub);
 for(const endpoint of [
 'https://fcm.googleapis.com.evil.test/fcm/send/'+'a'.repeat(30),
 'https://fcm.googleapis.com@evil.test/fcm/send/'+'a'.repeat(30),
 'http://fcm.googleapis.com/fcm/send/'+'a'.repeat(30),
 'https://fcm.googleapis.com:8080/fcm/send/'+'a'.repeat(30),
 'https://fcm.googleapis.com/admin/'+'a'.repeat(30),
 'https://127.0.0.1/fcm/send/'+'a'.repeat(30),
 'https://fcm.googleapis.com/fcm/send/'+'a'.repeat(30)+'?url=http://localhost',
 ])assert.equal(safePushDestination({...sub,endpoint}),null);
 assert.equal(safePushDestination({...sub,p256dh:'a'}),null);
});
test('push payload deliberately excludes sender, trip title and announcement text',()=>{
 assert.deepEqual(genericAnnouncementPayload('12345678-1234-1234-1234-123456789abc'),{title:'Roam',body:'A new trip announcement is ready to read.',path:'/trips/12345678-1234-1234-1234-123456789abc?tab=chat'});
 assert.throws(()=>genericAnnouncementPayload('../private'));
});
