begin;
-- Synthetic, local/transactional fixtures only. Roll back even on success.
insert into auth.users(id,email,email_confirmed_at,role,aud,raw_user_meta_data) values
('78100000-0000-4000-8000-000000000001','money-owner@example.invalid',now(),'authenticated','authenticated','{}'),
('78100000-0000-4000-8000-000000000002','money-traveler-one@example.invalid',now(),'authenticated','authenticated','{}'),
('78100000-0000-4000-8000-000000000003','money-traveler-two@example.invalid',now(),'authenticated','authenticated','{}'),
('78100000-0000-4000-8000-000000000004','money-outsider@example.invalid',now(),'authenticated','authenticated','{}');
insert into public.trips(id,owner_id,title) values('78110000-0000-4000-8000-000000000001','78100000-0000-4000-8000-000000000001','Money QA');
insert into public.trip_members(trip_id,user_id,role) values
('78110000-0000-4000-8000-000000000001','78100000-0000-4000-8000-000000000002','member'),
('78110000-0000-4000-8000-000000000001','78100000-0000-4000-8000-000000000003','member');
insert into public.trip_accommodations(id,trip_id,added_by,name,status,total_price,price_currency) values
('78120000-0000-4000-8000-000000000001','78110000-0000-4000-8000-000000000001','78100000-0000-4000-8000-000000000001','Synthetic accommodation','confirmed',100.01,'USD');
set local role authenticated;
do $qa$
declare
  host_id constant uuid := '78100000-0000-4000-8000-000000000001';
  alice constant uuid := '78100000-0000-4000-8000-000000000002';
  bob constant uuid := '78100000-0000-4000-8000-000000000003';
  outsider constant uuid := '78100000-0000-4000-8000-000000000004';
  trip constant uuid := '78110000-0000-4000-8000-000000000001';
  stay constant uuid := '78120000-0000-4000-8000-000000000001';
  deposit_id constant uuid := '78130000-0000-4000-8000-000000000001';
  payment_id constant uuid := '78130000-0000-4000-8000-000000000002';
  received_id constant uuid := '78130000-0000-4000-8000-000000000003';
  n integer;
  denied boolean;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',host_id,'role','authenticated')::text,true);
  select count(*) into n from public.roam_money_roster(trip);
  if n<>3 then raise exception 'FAIL owner included in roster'; end if;
  -- 100.01 divided 3 ways; lower UUID gets the two extra cents.
  insert into public.trip_money_expenses(trip_id,payer_id,title,kind,source_stay_id,currency,amount_cents,split_mode,shares)
  values(trip,host_id,'Synthetic stay','stay',stay,'USD',10001,'equal',jsonb_build_array(
    jsonb_build_object('user_id',host_id,'amount_cents',3334),
    jsonb_build_object('user_id',alice,'amount_cents',3334),
    jsonb_build_object('user_id',bob,'amount_cents',3333)));
  denied := false;
  begin
    insert into public.trip_money_expenses(trip_id,payer_id,title,kind,source_stay_id,currency,amount_cents,split_mode,shares)
    select trip,host_id,title,kind,stay,currency,amount_cents,split_mode,shares from public.trip_money_expenses where source_stay_id=stay;
  exception when unique_violation then denied:=true; end;
  if not denied then raise exception 'FAIL duplicate stay split'; end if;
  -- Exact split, non-member and invalid total rejection.
  denied:=false;
  begin
    insert into public.trip_money_expenses(trip_id,payer_id,title,kind,currency,amount_cents,split_mode,shares)
    values(trip,host_id,'Invalid split','expense','USD',100,'equal',jsonb_build_array(
      jsonb_build_object('user_id',alice,'amount_cents',99)));
  exception when raise_exception then denied:=true; end;
  if not denied then raise exception 'FAIL sum mismatch accepted'; end if;
  denied:=false;
  begin
    insert into public.trip_money_expenses(trip_id,payer_id,title,kind,currency,amount_cents,split_mode,shares)
    values(trip,host_id,'Invalid traveler','expense','USD',100,'custom',jsonb_build_array(
      jsonb_build_object('user_id',outsider,'amount_cents',100)));
  exception when raise_exception then denied:=true; end;
  if not denied then raise exception 'FAIL outsider share accepted'; end if;

  insert into public.trip_money_expenses(trip_id,payer_id,title,kind,currency,amount_cents,split_mode,shares)
  values(trip,host_id,'Shared dinner','expense','USD',9000,'equal',jsonb_build_array(
    jsonb_build_object('user_id',alice,'amount_cents',4500),
    jsonb_build_object('user_id',bob,'amount_cents',4500)));

  perform set_config('request.jwt.claims',jsonb_build_object('sub',alice,'role','authenticated')::text,true);
  select count(*) into n from public.roam_money_roster(trip);
  if n<>3 then raise exception 'FAIL member roster'; end if;
  insert into public.trip_money_expenses(trip_id,payer_id,title,kind,currency,amount_cents,split_mode,shares)
  values(trip,alice,'Shared taxi','expense','USD',1000,'custom',jsonb_build_array(
    jsonb_build_object('user_id',host_id,'amount_cents',1000)));
  insert into public.trip_money_settlements(id,trip_id,payer_id,recipient_id,created_by,purpose,source_stay_id,currency,amount_cents)
  values(deposit_id,trip,alice,host_id,alice,'deposit',stay,'USD',2000);
  if not exists(select 1 from public.trip_money_settlements where id=deposit_id and status='pending') then raise exception 'FAIL payment pending'; end if;
  denied:=false;
  begin
    update public.trip_money_settlements set status='confirmed' where id=deposit_id;
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'FAIL self-confirmed deposit'; end if;
  denied:=false;
  begin
    insert into public.trip_money_settlements(trip_id,payer_id,recipient_id,created_by,status,purpose,currency,amount_cents)
    values(trip,alice,host_id,alice,'confirmed','payment','USD',500);
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'FAIL forged confirmed settlement'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',bob,'role','authenticated')::text,true);
  update public.trip_money_settlements set status='confirmed' where id=deposit_id;
  if found then raise exception 'FAIL third party confirmed deposit'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',host_id,'role','authenticated')::text,true);
  update public.trip_money_settlements set status='confirmed' where id=deposit_id;
  if not found then raise exception 'FAIL counterparty confirmation'; end if;
  if not exists(select 1 from public.trip_money_settlements where id=deposit_id and status='confirmed' and reviewed_by=host_id and reviewed_at is not null)
  then raise exception 'FAIL confirmation audit'; end if;
  update public.trip_money_settlements set status='confirmed' where id=deposit_id;
  if found then raise exception 'FAIL confirmed record mutable'; end if;

  -- Alice owes host USD 68.34 before deposits; after USD 20 deposit USD 48.34.
  -- Recipient can report payment received, but payer confirms.
  insert into public.trip_money_settlements(id,trip_id,payer_id,recipient_id,created_by,purpose,currency,amount_cents)
  values(received_id,trip,alice,host_id,host_id,'payment','USD',1000);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',alice,'role','authenticated')::text,true);
  update public.trip_money_settlements set status='confirmed' where id=received_id;
  if not found then raise exception 'FAIL payer confirmation of received payment'; end if;
  insert into public.trip_money_settlements(id,trip_id,payer_id,recipient_id,created_by,purpose,currency,amount_cents)
  values(payment_id,trip,alice,host_id,alice,'payment','USD',3834);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',host_id,'role','authenticated')::text,true);
  update public.trip_money_settlements set status='confirmed' where id=payment_id;
  if not found then raise exception 'FAIL partial payment confirmation'; end if;
  denied:=false;
  begin
    insert into public.trip_money_settlements(trip_id,payer_id,recipient_id,created_by,purpose,currency,amount_cents)
    values(trip,alice,host_id,host_id,'payment','USD',1);
  exception when raise_exception then denied:=true; end;
  if not denied then raise exception 'FAIL overpayment accepted'; end if;
  denied:=false;
  begin
    insert into public.trip_money_settlements(trip_id,payer_id,recipient_id,created_by,purpose,currency,amount_cents)
    values(trip,bob,host_id,host_id,'payment','EUR',1);
  exception when raise_exception then denied:=true; end;
  if not denied then raise exception 'FAIL currency netted with USD'; end if;
  if public.roam_money_snapshot(trip) is null then raise exception 'FAIL snapshot inaccessible'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
  if public.roam_money_snapshot(trip) is not null or exists(select 1 from public.roam_money_roster(trip))
    or exists(select 1 from public.trip_money_expenses where trip_id=trip)
    or exists(select 1 from public.trip_money_settlements where trip_id=trip) then
    raise exception 'FAIL outsider ledger disclosure';
  end if;
  denied:=false;
  begin
    insert into public.trip_money_expenses(trip_id,payer_id,title,kind,currency,amount_cents,split_mode,shares)
    values(trip,outsider,'Unauthorized','expense','USD',100,'custom',jsonb_build_array(jsonb_build_object('user_id',outsider,'amount_cents',100)));
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'FAIL outsider expense write'; end if;
  raise notice 'PASS: trip money RLS, exact splits, duplicate stay protection, recipient/payer confirmations, overpayment rejection, separate currency, snapshot';
end $qa$;
select 'PASS: Money RLS, cent-exact splits, duplicate stays, two-party confirmations, overpayment rejection, currency isolation, snapshot' as result;
rollback;
