begin;
-- Synthetic rollback-only regression, no actual payments.
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data)
select ('f9510000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'resplit-'||i||'@example.invalid',now(),'authenticated','authenticated','{}'
from generate_series(1,12) i;
insert into public.trips(id,owner_id,title,destination)values
('f9520000-0000-4000-8000-000000000001','f9510000-0000-4000-8000-000000000001','Synthetic stay resplit','Example'),
('f9520000-0000-4000-8000-000000000002','f9510000-0000-4000-8000-000000000012','Other synthetic trip','Example');
insert into public.trip_members(trip_id,user_id,role)
select 'f9520000-0000-4000-8000-000000000001',('f9510000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,case when i=10 then 'co_organizer' else 'member' end
from generate_series(2,10) i;
insert into public.trip_accommodations(id,trip_id,added_by,name,status,total_price,price_currency)
values('f9530000-0000-4000-8000-000000000001','f9520000-0000-4000-8000-000000000001','f9510000-0000-4000-8000-000000000001','Synthetic stay','confirmed',1000.01,'USD');
set local role authenticated;
do $qa$
declare
 host constant uuid:='f9510000-0000-4000-8000-000000000001';
 a constant uuid:='f9510000-0000-4000-8000-000000000002';
 b constant uuid:='f9510000-0000-4000-8000-000000000003';
 d constant uuid:='f9510000-0000-4000-8000-000000000005';
 c constant uuid:='f9510000-0000-4000-8000-000000000004';
 co constant uuid:='f9510000-0000-4000-8000-000000000010';
 newcomer constant uuid:='f9510000-0000-4000-8000-000000000011';
 outsider constant uuid:='f9510000-0000-4000-8000-000000000012';
 trip constant uuid:='f9520000-0000-4000-8000-000000000001';
 other constant uuid:='f9520000-0000-4000-8000-000000000002';
 stay constant uuid:='f9530000-0000-4000-8000-000000000001';
 split constant uuid:='f9540000-0000-4000-8000-000000000001';
 dep constant uuid:='f9550000-0000-4000-8000-000000000001';
 paid constant uuid:='f9550000-0000-4000-8000-000000000002';
 pending constant uuid:='f9550000-0000-4000-8000-000000000003';
 removed_dep constant uuid:='f9550000-0000-4000-8000-000000000004';
 pending_general constant uuid:='f9550000-0000-4000-8000-000000000005';
 ten uuid[]; eleven uuid[]; revised uuid[]; snap jsonb; denied boolean;
begin
 select array_agg(('f9510000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid order by i) into ten from generate_series(1,10) i;
 eleven:=array_append(ten,newcomer);
 revised:=array_remove(eleven,c);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',host,'role','authenticated')::text,true);
 insert into public.trip_money_expenses(id,trip_id,payer_id,title,kind,source_stay_id,currency,amount_cents,split_mode,shares)
 values(split,trip,host,'Synthetic stay split','stay',stay,'USD',100001,'equal',
   (select jsonb_agg(jsonb_build_object('user_id',x,'amount_cents',case when x=host then 10001 else 10000 end) order by x) from unnest(ten) x));
 if public.roam_save_stay_plan(trip,split,0,2000,'2027-02-01','2027-03-01')<>1 then raise exception 'Plan create failed';end if;
 insert into public.trip_money_settlements(id,trip_id,payer_id,recipient_id,created_by,purpose,source_stay_id,currency,amount_cents)
 values(dep,trip,a,host,host,'deposit',stay,'USD',8000),(removed_dep,trip,c,host,host,'deposit',stay,'USD',2000),(pending,trip,b,host,host,'deposit',stay,'USD',9500);
 insert into public.trip_money_settlements(id,trip_id,payer_id,recipient_id,created_by,purpose,currency,amount_cents)
 values(paid,trip,a,host,host,'payment','USD',1200),(pending_general,trip,d,host,host,'payment','USD',9500);
 denied:=false;begin insert into public.trip_money_settlements(trip_id,payer_id,recipient_id,created_by,purpose,source_stay_id,currency,amount_cents)values(trip,d,host,host,'deposit',stay,'USD',501);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'New deposit exceeded aggregate pending balance';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 update public.trip_money_settlements set status='confirmed' where id in(dep,paid);
 if (select count(*) from public.trip_money_settlements where id in(dep,paid) and status='confirmed')<>2 then raise exception 'Initial credits not confirmed';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 update public.trip_money_settlements set status='confirmed' where id=removed_dep;
 denied:=false;begin perform public.roam_resplit_stay(trip,split,0,ten);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Member resplit';end if;
 denied:=false;begin perform public.roam_save_stay_plan(trip,split,1,2000,null,null);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Member plan edit';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',host,'role','authenticated')::text,true);
 denied:=false;begin update public.trip_money_expenses set shares='[]' where id=split;exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Direct expense update allowed';end if;
 denied:=false;begin perform public.roam_resplit_stay(trip,split,0,eleven);exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'Unjoined traveler selected';end if;
 denied:=false;begin perform public.roam_save_stay_plan(trip,split,1,0,'2027-02-01','2027-03-01');exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'Date with no deposit accepted';end if;
 denied:=false;begin perform public.roam_save_stay_plan(trip,split,1,2000,'2027-03-01','2027-02-01');exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'Final due before deposit accepted';end if;
 denied:=false;begin perform public.roam_save_stay_plan(trip,split,1,10001,null,null);exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'Invalid deposit percent accepted';end if;
 insert into public.trip_members(trip_id,user_id,role)values(trip,newcomer,'member');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',co,'role','authenticated')::text,true);
 if public.roam_resplit_stay(trip,split,0,eleven)<>1 then raise exception 'Coorganizer resplit failed';end if;
 if not exists(select 1 from public.trip_money_expenses e where e.id=split and e.payer_id=host and e.amount_cents=100001 and e.currency='USD' and e.source_stay_id=stay and jsonb_array_length(e.shares)=11) then raise exception 'Original stay identity changed';end if;
 if (select sum((v->>'amount_cents')::bigint) from public.trip_money_expenses e cross join lateral jsonb_array_elements(e.shares) v where e.id=split)<>100001 then raise exception 'New cents not exact';end if;
 if roam_private.money_pair_due(trip,a,host,'USD',null)<>-109 or roam_private.money_pair_due(trip,newcomer,host,'USD',null)<>9091 then raise exception 'Credits or new share incorrect';end if;
 if (select count(*) from public.trip_money_settlements where trip_id=trip)<>5 then raise exception 'Payment history changed';end if;
 if (select count(*) from public.trip_money_stay_revisions where trip_id=trip)<>1 then raise exception 'Revision history missing';end if;
 snap:=public.roam_money_snapshot(trip);
 if not (snap->'revised_payment_ids' ? pending::text) or not(snap->'revised_payment_ids' ? pending_general::text) then raise exception 'Prior pending review marker missing';end if;
 if (snap->'plans'->0->>'deposit_bps')::integer<>2000 then raise exception 'Plan did not survive resplit';end if;
 denied:=false;begin perform public.roam_resplit_stay(trip,split,0,revised);exception when serialization_failure then denied:=true;end;
 if not denied then raise exception 'Stale split overwritten';end if;
 if public.roam_save_stay_plan(trip,split,1,2500,'2027-02-02','2027-04-01')<>2 then raise exception 'Coorganizer plan update failed';end if;
 denied:=false;begin perform public.roam_save_stay_plan(trip,split,1,3000,null,null);exception when serialization_failure then denied:=true;end;
 if not denied then raise exception 'Stale plan overwritten';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 update public.trip_money_settlements set status='confirmed' where id=pending;
 if not found or roam_private.money_pair_due(trip,b,host,'USD',null)<>-409 then raise exception 'Prior pending counterparty review failed';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',d,'role','authenticated')::text,true);
 update public.trip_money_settlements set status='confirmed' where id=pending_general;
 if not found or roam_private.money_pair_due(trip,d,host,'USD',null)<>-409 then raise exception 'Prior pending general payment review failed';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',host,'role','authenticated')::text,true);
 denied:=false;begin insert into public.trip_money_settlements(trip_id,payer_id,recipient_id,created_by,purpose,currency,amount_cents)values(trip,a,host,host,'payment','USD',1);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'New overpayment accepted';end if;
 if public.roam_resplit_stay(trip,split,1,revised)<>2 then raise exception 'Remove traveler split failed';end if;
 if roam_private.money_pair_due(trip,c,host,'USD',null)<>-2000 then raise exception 'Former selected traveler credit lost';end if;
 if (select count(*) from public.trip_money_settlements where trip_id=trip and status='confirmed')<>5 then raise exception 'Credits duplicated or erased';end if;
 if public.roam_resplit_stay(trip,split,2,revised)<>2 then raise exception 'No-op changed revision';end if;
 if public.roam_save_stay_plan(trip,split,2,null,null,'2027-05-01')<>3 then raise exception 'Final-date-only plan failed';end if;
 if (select deposit_bps from public.trip_money_stay_plans where expense_id=split) is not null or (select count(*) from public.trip_money_settlements where trip_id=trip)<>5 then raise exception 'Clearing deposit request erased actual payments';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
 if public.roam_money_snapshot(trip) is not null or exists(select 1 from public.trip_money_stay_revisions where trip_id=trip) or exists(select 1 from public.trip_money_stay_plans where trip_id=trip) then raise exception 'Outsider read money';end if;
 denied:=false;begin perform public.roam_resplit_stay(other,split,2,revised);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Cross-trip resplit';end if;
 denied:=false;begin perform public.roam_save_stay_plan(other,split,3,2000,null,null);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Cross-trip plan write';end if;
end $qa$;
select 'PASS: exact 10 to 11 resplit, immutable credits, prior pending review, role permissions, informational plans, stale writes and cross-trip isolation' as result;
rollback;
