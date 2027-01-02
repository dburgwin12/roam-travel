import test from 'node:test';
import assert from 'node:assert/strict';
import {exactTripName,validatedTripPhotoPaths,deleteOwnedTrip} from '../src/lib/trip-deletion.ts';
const id='aaaa1111-bbbb-4222-8333-ccccdddd9999';
const path=id+'/other-member/photo.jpg';
test('exact title confirmation and exact UUID prefix',()=>{
  assert.ok(exactTripName('My trip','My trip'));
  assert.equal(exactTripName('My trip','my trip'),false);
  assert.equal(exactTripName('My trip','My trip '),false);
  assert.deepEqual(validatedTripPhotoPaths(id,[path,path]),[path]);
  for(const p of [id+'-another/x.jpg',id+'/../x.jpg',id+'/',id+'/nested//x.jpg','other/x.jpg',id+'/bad\\x.jpg'])assert.throws(()=>validatedTripPhotoPaths(id,[p]));
});
function mocked(pages,{removeError=false,finishError=false}={}){
  const calls=[];
  return {calls,client:{
    rpc:async(name,args)=>{calls.push([name,args]);if(name==='roam_begin_trip_deletion')return {data:pages.shift(),error:null};
      return {data:id,error:finishError?true:null};},
    storage:{from:bucket=>({remove:async paths=>{calls.push(['remove',bucket,paths]);return {error:removeError?true:null};}})}
  }};
}
test('removes all exact trip pages via API then finalizes exact trip',async()=>{
  const {client,calls}=mocked([[path],[id+'/second/another.jpg'],[]]);
  await deleteOwnedTrip(client,id,'My trip','My trip');
  assert.deepEqual(calls.map(c=>c[0]),['roam_begin_trip_deletion','remove','roam_begin_trip_deletion','remove','roam_begin_trip_deletion','roam_finish_trip_deletion']);
  assert.deepEqual(calls[1],['remove','roam-trip-photos',[path]]);
  assert.deepEqual(calls.at(-1)[1],{p_trip_id:id,p_title:'My trip'});
});
test('failure or malformed paths stop safely without final deletion',async()=>{
  for(const [pages,config] of [[[[path]],{removeError:true}],[[['other/photo.jpg']],{}],[[[path],[path]],{}]]){
    const {client,calls}=mocked(pages,config);
    await assert.rejects(deleteOwnedTrip(client,id,'My trip','My trip'));
    assert.equal(calls.some(c=>c[0]==='roam_finish_trip_deletion'),false);
  }
});
test('incorrect confirmation does not call server',async()=>{
  const {client,calls}=mocked([]);
  await assert.rejects(deleteOwnedTrip(client,id,'My trip','wrong'));
  assert.equal(calls.length,0);
});
