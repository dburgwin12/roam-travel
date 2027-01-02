import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanChatBody, cleanChatName, mergeChatMessages, isUnreadChatMessage, getTripChatMessages,
  getTripChatUnreadCount, markTripChatRead, postTripChatMessage, chatShareText, chatSmsLink, assertTripChatAccess,
} from '../src/lib/trip-chat.ts';

const trip='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const owner='11111111-1111-4111-8111-111111111111';
const member='22222222-2222-4222-8222-222222222222';
const nonce='33333333-3333-4333-8333-333333333333';
const message=(id,sequence,sender=owner,kind='message',body='Test')=>({
  id,trip_id:trip,sender_id:sender,client_nonce:nonce,sequence,kind,body,sender_name:'Traveler',sender_role:sender===owner?'owner':'member',created_at:'2027-01-02T00:00:00Z',
});

function mockClient(responses) {
  const calls=[];
  return {calls,from(table){
    let response=responses.shift();
    const query={};
    calls.push({table,action:'from',args:[]});
    for(const method of ['select','insert','update','upsert','eq','neq','gt','lt','order','limit','single','maybeSingle']){
      query[method]=(...args)=>{calls.push({table,action:method,args});return query;};
    }
    query.then=(resolve,reject)=>Promise.resolve(response).then(resolve,reject);
    return query;
  }};
}

test('chat message and display name validation',()=>{
  assert.equal(cleanChatBody('  Hi crew!\nSee you soon.  '),'Hi crew!\nSee you soon.');
  for(const invalid of ['', '   ', 'x'.repeat(2001), 'bad\x00message']) assert.throws(()=>cleanChatBody(invalid));
  assert.equal(cleanChatBody('🌴'.repeat(2000)), '🌴'.repeat(2000));
  assert.equal(cleanChatName('  Friendly   traveler '),'Friendly traveler');
  assert.throws(()=>cleanChatName('private@example.com'));
  assert.throws(()=>cleanChatName('<b>name</b>'));
});

test('message merge deduplicates re-fetched copies and orders by per-trip sequence',()=>{
  const a=message('a',1),b=message('b',2),c=message('c',3);
  assert.deepEqual(mergeChatMessages([b,a],[c,b]),[a,b,c]);
});

test('unread only counts other senders after this traveler cursor',()=>{
  assert.equal(isUnreadChatMessage(message('1',10,owner),9,member),true);
  assert.equal(isUnreadChatMessage(message('2',10,member),9,member),false);
  assert.equal(isUnreadChatMessage(message('3',8,owner),9,member),false);
});

test('chat pages fetch only the selected trip, cap at fifty and return chronological order',async()=>{
  const rows=Array.from({length:51},(_,i)=>message('m'+i,99-i));
  const db=mockClient([{data:rows,error:null}]);
  const page=await getTripChatMessages(db,trip,100);
  assert.equal(page.messages.length,50);
  assert.equal(page.hasOlder,true);
  assert.equal(page.messages[0].sequence,50);
  assert.equal(page.messages.at(-1).sequence,99);
  assert.ok(db.calls.some(call=>call.action==='eq'&&call.args[0]==='trip_id'&&call.args[1]===trip));
  assert.ok(db.calls.some(call=>call.action==='lt'&&call.args[0]==='sequence'&&call.args[1]===100));
});

test('persisted cursor and unread queries are scoped to trip and current user',async()=>{
  const db=mockClient([{data:{last_read_sequence:4},error:null},{count:3,error:null},{error:null}]);
  assert.equal(await getTripChatUnreadCount(db,trip,member),3);
  assert.ok(db.calls.some(call=>call.table==='trip_chat_read_cursors'&&call.action==='eq'&&call.args[0]==='user_id'&&call.args[1]===member));
  assert.ok(db.calls.some(call=>call.table==='trip_chat_messages'&&call.action==='gt'&&call.args[0]==='sequence'&&call.args[1]===4));
  assert.ok(db.calls.some(call=>call.table==='trip_chat_messages'&&call.action==='neq'&&call.args[0]==='sender_id'&&call.args[1]===member));
  await markTripChatRead(db,trip,member,8);
  assert.deepEqual(db.calls.find(call=>call.action==='upsert').args[0],{trip_id:trip,user_id:member,last_read_sequence:8});
});

test('new posts submit only allowed fields and return created=true',async()=>{
  const row=message('new',1,owner,'announcement','Time changed');
  const db=mockClient([{data:row,error:null}]);
  assert.deepEqual(await postTripChatMessage(db,trip,owner,' Time changed ','announcement',nonce),{message:row,created:true});
  const submitted=db.calls.find(call=>call.action==='insert').args[0];
  assert.deepEqual(submitted,{trip_id:trip,sender_id:owner,body:'Time changed',kind:'announcement',client_nonce:nonce});
  assert.equal('sender_role' in submitted,false);
  assert.equal('sequence' in submitted,false);
  assert.equal('created_at' in submitted,false);
});

test('ambiguous retry with duplicate nonce returns previously sent announcement as created=false',async()=>{
  const row=message('existing',4,owner,'announcement','Time changed');
  const db=mockClient([{data:null,error:{code:'23505',message:'unique'}},{data:row,error:null}]);
  assert.deepEqual(await postTripChatMessage(db,trip,owner,'Time changed','announcement',nonce),{message:row,created:false});
  const mismatched=mockClient([{data:null,error:{code:'23505'}},{data:row,error:null}]);
  await assert.rejects(postTripChatMessage(mismatched,trip,owner,'Different body','announcement',nonce),/previous draft/);
});

test('permission failures and revoked trip access are not reported as successful posts',async()=>{
  const denied=mockClient([{data:null,error:{code:'42501',message:'denied'}}]);
  await assert.rejects(postTripChatMessage(denied,trip,member,'Unauthorized update','announcement',nonce),{code:'42501'});
  const absent=mockClient([{data:null,error:null}]);
  await assert.rejects(assertTripChatAccess(absent,trip),/no longer have access/);
});

test('SMS/share link requires user action and includes only generic dashboard URL',()=>{
  const text=chatShareText('https://roam.example/trips/private-id?token=secret');
  assert.equal(text,'Check Roam for our latest trip updates: https://roam.example/dashboard');
  assert.ok(chatSmsLink('https://roam.example',true).startsWith('sms:&body='));
  assert.ok(chatSmsLink('https://roam.example').startsWith('sms:?body='));
  assert.ok(!chatSmsLink('https://roam.example/private').includes('private'));
  assert.throws(()=>chatShareText('javascript:alert(1)'));
});
