-- Stay expense identity, amount, currency, payer and payment history remain
-- immutable. Only organizer-controlled equal shares may be revised.
alter table public.trip_money_expenses add column split_revision integer not null default 0 check(split_revision>=0);

create table public.trip_money_stay_revisions(
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  expense_id uuid not null references public.trip_money_expenses(id) on delete cascade,
  revision integer not null check(revision>0),
  changed_by uuid not null,
  changed_at timestamptz not null default clock_timestamp(),
  previous_shares jsonb not null check(jsonb_typeof(previous_shares)='array'),
  revised_shares jsonb not null check(jsonb_typeof(revised_shares)='array'),
  unique(expense_id,revision)
);
create index trip_money_stay_revisions_trip_idx on public.trip_money_stay_revisions(trip_id,changed_at);
alter table public.trip_money_stay_revisions enable row level security;
revoke all on public.trip_money_stay_revisions from public,anon,authenticated;
grant select on public.trip_money_stay_revisions to authenticated;
create policy "Current travelers read stay split revision history" on public.trip_money_stay_revisions
  for select to authenticated using(roam_private.money_member(trip_id));

-- Only an existing valid pending payment that was made unaffordable by a
-- re-split can receive this marker. It is not a credit and does not change
-- the report; its actual counterparty must still confirm it.
create table roam_private.money_resplit_pending_reviews(
  settlement_id uuid primary key references public.trip_money_settlements(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  revision_id uuid not null references public.trip_money_stay_revisions(id) on delete cascade
);
alter table roam_private.money_resplit_pending_reviews enable row level security;
revoke all on roam_private.money_resplit_pending_reviews from public,anon,authenticated;
grant select on roam_private.money_resplit_pending_reviews to authenticated;
create policy "Trip members read prior pending review markers" on roam_private.money_resplit_pending_reviews
  for select to authenticated using(roam_private.money_member(trip_id));

-- Clients must not choose the revision counter on newly recorded expenses.
revoke insert on public.trip_money_expenses from authenticated;
grant insert(id,trip_id,payer_id,title,kind,source_stay_id,currency,amount_cents,split_mode,shares) on public.trip_money_expenses to authenticated;

-- Confirmed credits apply on one pair/currency exactly once, regardless of
-- whether they are called deposits or general payments.
create function roam_private.money_pair_due(p_trip uuid,p_from uuid,p_to uuid,p_currency text,p_exclude uuid default null)
returns numeric language sql stable security invoker set search_path='' as $$
  select coalesce((select sum(case when e.payer_id=p_to and s.value->>'user_id'=p_from::text
    then (s.value->>'amount_cents')::numeric when e.payer_id=p_from and s.value->>'user_id'=p_to::text
    then -(s.value->>'amount_cents')::numeric else 0 end)
    from public.trip_money_expenses e cross join lateral pg_catalog.jsonb_array_elements(e.shares) s
    where e.trip_id=p_trip and e.currency=p_currency and e.payer_id in(p_from,p_to)),0)
    -coalesce((select sum(case when s.payer_id=p_from then s.amount_cents else -s.amount_cents end)
      from public.trip_money_settlements s where s.trip_id=p_trip and s.currency=p_currency and s.status='confirmed'
      and s.id is distinct from p_exclude and ((s.payer_id=p_from and s.recipient_id=p_to) or(s.payer_id=p_to and s.recipient_id=p_from))),0);
$$;
revoke all on function roam_private.money_pair_due(uuid,uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function roam_private.money_pair_due(uuid,uuid,uuid,text,uuid) to authenticated;

create function roam_private.money_stay_due(p_trip uuid,p_stay uuid,p_from uuid,p_to uuid,p_currency text,p_exclude uuid default null)
returns numeric language sql stable security invoker set search_path='' as $$
  select coalesce((select (s.value->>'amount_cents')::numeric from public.trip_money_expenses e
    cross join lateral pg_catalog.jsonb_array_elements(e.shares) s
    where e.trip_id=p_trip and e.source_stay_id=p_stay and e.kind='stay'
    and e.currency=p_currency and e.payer_id=p_to and s.value->>'user_id'=p_from::text),0)
    -coalesce((select sum(s.amount_cents) from public.trip_money_settlements s
      where s.trip_id=p_trip and s.source_stay_id=p_stay and s.purpose='deposit' and s.currency=p_currency
      and s.payer_id=p_from and s.recipient_id=p_to and s.status='confirmed' and s.id is distinct from p_exclude),0);
$$;
revoke all on function roam_private.money_stay_due(uuid,uuid,uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function roam_private.money_stay_due(uuid,uuid,uuid,uuid,text,uuid) to authenticated;

create function roam_private.resplit_stay(p_trip_id uuid,p_expense_id uuid,p_expected_revision integer,p_selected uuid[])
returns integer language plpgsql volatile security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  original public.trip_money_expenses%rowtype;
  next_shares jsonb;
  n integer;
  selected_id uuid;
  audit_id uuid;
  report public.trip_money_settlements%rowtype;
  old_share numeric;
  new_share numeric;
  old_due numeric;
  new_due numeric;
  existing_pending numeric;
  existing_stay_pending numeric;
  all_pending numeric;
  all_stay_pending numeric;
  delta numeric;
begin
  if actor is null or not roam_private.money_organizer(p_trip_id) then
    raise exception 'Only a current trip organizer may edit stay splits' using errcode='42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_trip_id::text,771203));
  -- Lock trip and current organizer membership against removal or role change.
  perform 1 from public.trips t where t.id=p_trip_id for share;
  if not found then raise exception 'Trip unavailable' using errcode='42501';end if;
  if not exists(select 1 from public.trips t where t.id=p_trip_id and t.owner_id=actor) then
    perform 1 from public.trip_members m where m.trip_id=p_trip_id and m.user_id=actor and m.role='co_organizer' for share;
    if not found then raise exception 'Only a current trip organizer may edit stay splits' using errcode='42501';end if;
  end if;
  select e.* into original from public.trip_money_expenses e where e.id=p_expense_id and e.trip_id=p_trip_id and e.kind='stay' for update;
  if not found then raise exception 'Stay split unavailable' using errcode='42501';end if;
  if original.split_revision is distinct from p_expected_revision then
    raise exception 'This stay split changed. Refresh Money and try again.' using errcode='40001';
  end if;
  perform 1 from public.trip_accommodations a where a.id=original.source_stay_id and a.trip_id=p_trip_id and a.status='confirmed' for share;
  if not found then raise exception 'The accommodation must still be confirmed' using errcode='22023';end if;
  n:=coalesce(cardinality(p_selected),0);
  if n<1 or n>100 or array_position(p_selected,null::uuid) is not null
    or (select count(distinct x) from unnest(p_selected) x)<>n then
    raise exception 'Select between one and 100 distinct paying travelers' using errcode='22023';
  end if;
  for selected_id in select x from unnest(p_selected) x order by x loop
    if not exists(select 1 from public.trips t where t.id=p_trip_id and t.owner_id=selected_id) then
      perform 1 from public.trip_members m where m.trip_id=p_trip_id and m.user_id=selected_id for share;
      if not found then raise exception 'Selected travelers must be current trip members' using errcode='22023';end if;
    end if;
  end loop;
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('user_id',s.user_id,'amount_cents',original.amount_cents/n+case when s.i<=original.amount_cents%n then 1 else 0 end) order by s.user_id)
    into next_shares from (select x as user_id,row_number()over(order by x) as i from unnest(p_selected) x) s;
  if next_shares=(select pg_catalog.jsonb_agg(v order by v->>'user_id') from pg_catalog.jsonb_array_elements(original.shares) v) then
    return original.split_revision;
  end if;
  insert into public.trip_money_stay_revisions(trip_id,expense_id,revision,changed_by,previous_shares,revised_shares)
    values(p_trip_id,original.id,original.split_revision+1,actor,original.shares,next_shares) returning id into audit_id;
  -- Compute precisely how the new shares affect already-reported payments.
  -- Only previously affordable reports, in chronological order, receive the
  -- exception. Earlier pending reports consume the old available capacity.
  for report in select s.* from public.trip_money_settlements s
    where s.trip_id=p_trip_id and s.currency=original.currency and s.status='pending'
      and (s.payer_id=original.payer_id or s.recipient_id=original.payer_id)
      order by s.created_at,s.id
  loop
    selected_id:=case when report.payer_id=original.payer_id then report.recipient_id else report.payer_id end;
    select coalesce((select (v->>'amount_cents')::numeric from pg_catalog.jsonb_array_elements(original.shares) v where v->>'user_id'=selected_id::text),0),
      coalesce((select (v->>'amount_cents')::numeric from pg_catalog.jsonb_array_elements(next_shares) v where v->>'user_id'=selected_id::text),0)
      into old_share,new_share;
    delta:=(new_share-old_share)*case when report.recipient_id=original.payer_id then 1 else -1 end;
    if delta>=0 then continue;end if;
    old_due:=roam_private.money_pair_due(p_trip_id,report.payer_id,report.recipient_id,report.currency,report.id);
    new_due:=old_due+delta;
    select coalesce(sum(s.amount_cents),0) into existing_pending from public.trip_money_settlements s
      where s.trip_id=p_trip_id and s.currency=report.currency and s.status='pending'
        and s.payer_id=report.payer_id and s.recipient_id=report.recipient_id
        and (s.created_at,s.id)<(report.created_at,report.id);
    select coalesce(sum(s.amount_cents),0) into all_pending from public.trip_money_settlements s
      where s.trip_id=p_trip_id and s.currency=report.currency and s.status='pending'
        and s.payer_id=report.payer_id and s.recipient_id=report.recipient_id and s.id<>report.id;
    new_due:=new_due-all_pending;
    if report.purpose='deposit' then
      select coalesce(sum(s.amount_cents),0) into existing_stay_pending from public.trip_money_settlements s
        where s.trip_id=p_trip_id and s.currency=report.currency and s.status='pending' and s.purpose='deposit'
          and s.source_stay_id=report.source_stay_id and s.payer_id=report.payer_id and s.recipient_id=report.recipient_id
          and (s.created_at,s.id)<(report.created_at,report.id);
      old_share:=roam_private.money_stay_due(p_trip_id,report.source_stay_id,report.payer_id,report.recipient_id,report.currency,report.id);
      select coalesce(sum(s.amount_cents),0) into all_stay_pending from public.trip_money_settlements s
        where s.trip_id=p_trip_id and s.currency=report.currency and s.status='pending' and s.purpose='deposit'
          and s.source_stay_id=report.source_stay_id and s.payer_id=report.payer_id and s.recipient_id=report.recipient_id and s.id<>report.id;
      new_share:=old_share+case when report.source_stay_id=original.source_stay_id then delta else 0 end-all_stay_pending;
      old_due:=least(old_due-existing_pending,old_share-existing_stay_pending);
      new_due:=least(new_due,new_share);
    else
      old_due:=old_due-existing_pending;
    end if;
    if report.amount_cents<=old_due and report.amount_cents>new_due then
      insert into roam_private.money_resplit_pending_reviews(settlement_id,trip_id,revision_id)
        values(report.id,p_trip_id,audit_id) on conflict(settlement_id)do nothing;
    end if;
  end loop;
  update public.trip_money_expenses set shares=next_shares,split_revision=original.split_revision+1 where id=original.id and trip_id=p_trip_id;
  return original.split_revision+1;
end $$;
revoke all on function roam_private.resplit_stay(uuid,uuid,integer,uuid[]) from public,anon,authenticated;
grant execute on function roam_private.resplit_stay(uuid,uuid,integer,uuid[]) to authenticated;
create function public.roam_resplit_stay(p_trip_id uuid,p_expense_id uuid,p_expected_revision integer,p_selected uuid[])
returns integer language sql volatile security invoker set search_path='' as $$
  select roam_private.resplit_stay(p_trip_id,p_expense_id,p_expected_revision,p_selected);
$$;
revoke all on function public.roam_resplit_stay(uuid,uuid,integer,uuid[]) from public,anon,authenticated;
grant execute on function public.roam_resplit_stay(uuid,uuid,integer,uuid[]) to authenticated;

-- The original validation guarantees immutable reports and two-party review.
-- Preserve those checks, with a limited exception for marked prior reports.
create or replace function roam_private.validate_money_settlement()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  outstanding numeric;
  stay_due numeric;
  pending_due numeric;
  pending_stay numeric;
begin
  if not roam_private.money_member(new.trip_id) or auth.uid() not in (new.payer_id,new.recipient_id) then
    raise exception 'Only payment parties who are current travelers can record or review a payment' using errcode='42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.trip_id::text,771203));

  if TG_OP='INSERT' then
    if new.created_by is distinct from auth.uid() or new.status is distinct from 'pending'
      or new.reviewed_by is not null or new.reviewed_at is not null
      or not roam_private.money_participant(new.trip_id,new.payer_id)
      or not roam_private.money_participant(new.trip_id,new.recipient_id) then
      raise exception 'New payment reports must be pending and involve two current travelers' using errcode='42501';
    end if;
    if new.payer_id=new.recipient_id or new.amount_cents is null or new.amount_cents not between 1 and 999999999999 then
      raise exception 'Enter a positive payment and another traveler';
    end if;
    new.created_at := pg_catalog.clock_timestamp();
    new.note := nullif(pg_catalog.btrim(new.note),'');
  else
    if old.status <> 'pending' or new.status not in ('confirmed','rejected','cancelled')
      or (new.id,new.trip_id,new.payer_id,new.recipient_id,new.created_by,new.purpose,new.source_stay_id,new.currency,new.amount_cents,new.note,new.created_at)
        is distinct from
        (old.id,old.trip_id,old.payer_id,old.recipient_id,old.created_by,old.purpose,old.source_stay_id,old.currency,old.amount_cents,old.note,old.created_at) then
      raise exception 'Only a pending payment may have its status reviewed';
    end if;
    if (new.status='cancelled' and auth.uid() is distinct from old.created_by)
      or (new.status in ('confirmed','rejected') and auth.uid()=old.created_by) then
      raise exception 'Only the other payment party can confirm or dispute; only the reporter can cancel' using errcode='42501';
    end if;
    if new.status='confirmed' and (
      not roam_private.money_participant(new.trip_id,new.payer_id)
      or not roam_private.money_participant(new.trip_id,new.recipient_id)
    ) then
      raise exception 'Both parties must still be current trip travelers to confirm';
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := pg_catalog.clock_timestamp();
    if new.status <> 'confirmed' then return new; end if;
  end if;

  -- A prior report marked by a revision has already passed the original
  -- aggregate obligation check. Only its untouched pending row and the actual
  -- counterparty can use the exception; it may now create a refund balance.
  if TG_OP='UPDATE' and new.status='confirmed' and exists(
    select 1 from roam_private.money_resplit_pending_reviews r where r.trip_id=new.trip_id and r.settlement_id=new.id
  ) then return new;end if;

  outstanding:=roam_private.money_pair_due(new.trip_id,new.payer_id,new.recipient_id,new.currency,new.id);
  if TG_OP='INSERT' then
    select coalesce(sum(s.amount_cents),0) into pending_due from public.trip_money_settlements s
      where s.trip_id=new.trip_id and s.currency=new.currency and s.status='pending'
        and s.payer_id=new.payer_id and s.recipient_id=new.recipient_id;
    outstanding:=outstanding-pending_due;
  end if;
  if new.purpose='deposit' then
    stay_due:=roam_private.money_stay_due(new.trip_id,new.source_stay_id,new.payer_id,new.recipient_id,new.currency,new.id);
    if TG_OP='INSERT' then
      select coalesce(sum(s.amount_cents),0) into pending_stay from public.trip_money_settlements s
        where s.trip_id=new.trip_id and s.currency=new.currency and s.status='pending' and s.purpose='deposit'
          and s.source_stay_id=new.source_stay_id and s.payer_id=new.payer_id and s.recipient_id=new.recipient_id;
      stay_due:=stay_due-pending_stay;
    end if;
    if new.amount_cents>stay_due or new.amount_cents>outstanding then
      raise exception 'Deposit exceeds the remaining stay share or current outstanding balance; refresh Money';
    end if;
  elsif new.purpose='payment' then
    if new.amount_cents>outstanding then
      raise exception 'Payment exceeds the current outstanding balance; refresh Money and enter the remaining amount';
    end if;
  else
    raise exception 'Invalid payment purpose';
  end if;
  return new;
end;
$$;

create or replace function public.roam_money_snapshot(p_trip_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select pg_catalog.jsonb_build_object(
    'people',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by r.user_id) from roam_private.money_roster(p_trip_id) r),'[]'::jsonb),
    'expenses',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(e) order by e.created_at desc,e.id) from public.trip_money_expenses e where e.trip_id=p_trip_id),'[]'::jsonb),
    'settlements',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s) order by s.created_at desc,s.id) from public.trip_money_settlements s where s.trip_id=p_trip_id),'[]'::jsonb),
    'revisions',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by r.changed_at desc,r.id) from public.trip_money_stay_revisions r where r.trip_id=p_trip_id),'[]'::jsonb),
    'revised_payment_ids',coalesce((select pg_catalog.jsonb_agg(r.settlement_id order by r.settlement_id) from roam_private.money_resplit_pending_reviews r where r.trip_id=p_trip_id),'[]'::jsonb)
  ) where roam_private.money_member(p_trip_id);
$$;
