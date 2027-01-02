import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeActivitySchedule,activityTimeLabel,activityAttendees,groupActivities,attendeeName} from '../src/lib/activity-schedule.ts';
const people=[{user_id:'one',display_name:'David'},{user_id:'two',display_name:'Sarah'},{user_id:'three',display_name:'Johnny'},{user_id:'four',display_name:'Another'},{user_id:'five',display_name:'private@email.example'}];
const dinner=(id,status,date,time,votes)=>({id,status,scheduled_date:date,scheduled_start_time:time,experience_votes:votes.map(([user_id,choice])=>({user_id,choice}))});
const a=dinner('a','approved','2027-06-01','19:00',[['one','yes'],['two','yes'],['three','maybe'],['removed','yes']]);
const b=dinner('b','approved','2027-06-01','19:00',[['four','yes'],['three','no']]);
const c=dinner('c','suggested',null,null,[['three','yes']]);
const rejected=dinner('d','rejected','2027-06-01','19:00',[['one','yes']]);
test('local activity time supports arbitrary city and optional date/time',()=>{
  assert.deepEqual(normalizeActivitySchedule(' Rome, Italy ','2027-06-01','19:00','20:45'),{city:'Rome, Italy',scheduled_start_time:'19:00',scheduled_end_time:'20:45'});
  assert.deepEqual(normalizeActivitySchedule(),{city:null,scheduled_start_time:null,scheduled_end_time:null});
  assert.equal(activityTimeLabel('19:00:00'),'7:00 PM');
  assert.equal(activityTimeLabel('00:05'),'12:05 AM');
});
test('no orphan, invalid or reversed schedule times',()=>{
  for(const args of [['Rome',null,'19:00','20:00'],['Rome','2027-06-01',null,'20:00'],['Rome','2027-06-01','25:00'],['Rome','2027-06-01','20:00','19:00']])assert.throws(()=>normalizeActivitySchedule(...args));
});
test('same-time groups remain separate; reject excluded, undated tentative separate',()=>{
  const groups=groupActivities([b,c,a,rejected]);
  assert.deepEqual(groups,[{date:'2027-06-01',activities:[a,b]},{date:null,activities:[c]}]);
  assert.deepEqual(groupActivities([a,b,c,rejected],'three'),[{date:'2027-06-01',activities:[a]},{date:null,activities:[c]}]);
  assert.deepEqual(groupActivities([a,b,c],'two'),[{date:'2027-06-01',activities:[a]}]);
});
test('attendees reflect own explicit yes/maybe only and exclude departed members; emails not displayed',()=>{
  assert.deepEqual(activityAttendees(a,people,'yes'),people.slice(0,2));
  assert.deepEqual(activityAttendees(a,people,'maybe'),[people[2]]);
  assert.deepEqual(activityAttendees(b,people,'yes'),[people[3]]);
  assert.equal(attendeeName(people[0],'one'),'David (you)');
  assert.equal(attendeeName(people[4],'one'),'Traveler five');
});
