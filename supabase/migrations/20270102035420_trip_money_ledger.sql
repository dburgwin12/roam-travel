-- Additive accounting ledger. No payment processor or monetary transfers.
-- Immutable expense snapshots retain historical shares even if a traveler later leaves.
-- A payment/deposit is effective only after both parties have acknowledged it.

create or replace function roam_private.money_member(p_trip_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.trips t where t.id = p_trip_id and (
      t.owner_id = auth.uid() or exists (
        select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = auth.uid()
      )
    )
  );
$$;
revoke all on function roam_private.money_member(uuid) from public, anon, authenticated;
grant execute on function roam_private.money_member(uuid) to authenticated;

create or replace function roam_private.money_participant(p_trip_id uuid, p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select roam_private.money_member(p_trip_id) and exists (
    select 1 from public.trips t where t.id = p_trip_id and (
      t.owner_id = p_user_id or exists (
        select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = p_user_id
      )
    )
  );
$$;
revoke all on function roam_private.money_participant(uuid,uuid) from public, anon, authenticated;
grant execute on function roam_private.money_participant(uuid,uuid) to authenticated;

create or replace function roam_private.money_organizer(p_trip_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.trips t where t.id = p_trip_id and (
      t.owner_id = auth.uid() or exists (
        select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = auth.uid() and m.role = 'co_organizer'
      )
    )
  );
$$;
revoke all on function roam_private.money_organizer(uuid) from public, anon, authenticated;
grant execute on function roam_private.money_organizer(uuid) to authenticated;

-- Only current trip members can look up the trip's display names; no emails,
-- private profile fields or global directory access. Owner is always included.
create or replace function roam_private.money_roster(p_trip_id uuid)
returns table(user_id uuid, display_name text)
language sql stable security definer set search_path = '' as $$
  select ids.user_id, coalesce(nullif(pg_catalog.btrim(p.display_name),''), '') from (
    select t.owner_id as user_id from public.trips t where t.id = p_trip_id
    union select m.user_id from public.trip_members m where m.trip_id = p_trip_id
  ) ids join public.profiles p on p.id = ids.user_id
  where roam_private.money_member(p_trip_id)
  order by ids.user_id;
$$;
revoke all on function roam_private.money_roster(uuid) from public, anon, authenticated;
grant execute on function roam_private.money_roster(uuid) to authenticated;

-- API-exposed wrapper deliberately uses invoker permissions.
create or replace function public.roam_money_roster(p_trip_id uuid)
returns table(user_id uuid, display_name text)
language sql stable security invoker set search_path = '' as $$
  select r.user_id, r.display_name from roam_private.money_roster(p_trip_id) r;
$$;
revoke all on function public.roam_money_roster(uuid) from public, anon, authenticated;
grant execute on function public.roam_money_roster(uuid) to authenticated;

create table public.trip_money_expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  payer_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  kind text not null check (kind in ('expense','stay')),
  -- This is a validated snapshot identifier, not a cascading pointer. Deleting
  -- a past accommodation must not silently delete its financial history.
  source_stay_id uuid,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount_cents bigint not null check (amount_cents between 1 and 999999999999),
  split_mode text not null check (split_mode in ('equal','custom')),
  shares jsonb not null check (jsonb_typeof(shares) = 'array'),
  created_at timestamptz not null default now(),
  check ((kind = 'stay') = (source_stay_id is not null)),
  check (kind <> 'stay' or split_mode = 'equal')
);
create index trip_money_expenses_trip_created_idx on public.trip_money_expenses(trip_id, created_at desc);
create unique index trip_money_one_split_per_stay_idx on public.trip_money_expenses(trip_id,source_stay_id)
  where source_stay_id is not null;

create table public.trip_money_settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  payer_id uuid not null,
  recipient_id uuid not null,
  created_by uuid not null,
  reviewed_by uuid,
  status text not null default 'pending' check (status in ('pending','confirmed','rejected','cancelled')),
  purpose text not null default 'payment' check (purpose in ('payment','deposit')),
  source_stay_id uuid,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount_cents bigint not null check (amount_cents between 1 and 999999999999),
  note text check (note is null or char_length(note) <= 160),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  check (payer_id <> recipient_id and created_by in (payer_id, recipient_id)),
  check ((status = 'pending' and reviewed_by is null and reviewed_at is null) or (status <> 'pending' and reviewed_by is not null and reviewed_at is not null)),
  check (reviewed_by is null or reviewed_by in (payer_id, recipient_id)),
  check (status not in ('confirmed','rejected') or reviewed_by <> created_by),
  check (status <> 'cancelled' or reviewed_by = created_by),
  check ((purpose = 'deposit') = (source_stay_id is not null))
);
create index trip_money_settlements_trip_created_idx on public.trip_money_settlements(trip_id,created_at desc);
create index trip_money_confirmed_pair_idx on public.trip_money_settlements(trip_id,currency,payer_id,recipient_id)
  where status = 'confirmed';

alter table public.trip_money_expenses enable row level security;
alter table public.trip_money_settlements enable row level security;
revoke all on public.trip_money_expenses,public.trip_money_settlements from public,anon,authenticated;
grant select,insert on public.trip_money_expenses,public.trip_money_settlements to authenticated;
grant update(status) on public.trip_money_settlements to authenticated;

create policy "Current travelers read ledger expenses" on public.trip_money_expenses for select to authenticated
using (roam_private.money_member(trip_id));
create policy "Current travelers record own expenses" on public.trip_money_expenses for insert to authenticated
with check (payer_id = (select auth.uid()) and roam_private.money_member(trip_id));
create policy "Current travelers read ledger settlements" on public.trip_money_settlements for select to authenticated
using (roam_private.money_member(trip_id));
create policy "Payment parties may report pending settlements" on public.trip_money_settlements for insert to authenticated
with check (created_by = (select auth.uid()) and created_by in (payer_id,recipient_id) and status='pending'
  and roam_private.money_participant(trip_id,payer_id) and roam_private.money_participant(trip_id,recipient_id));
create policy "Payment parties may review pending settlements" on public.trip_money_settlements for update to authenticated
using (status='pending' and (select auth.uid()) in (payer_id,recipient_id) and roam_private.money_member(trip_id))
with check ((select auth.uid()) in (payer_id,recipient_id) and roam_private.money_member(trip_id)
  and status in ('confirmed','rejected','cancelled'));

-- One statement returns a consistent ledger snapshot. Aggregation avoids silent
-- PostgREST row-count truncation, and all underlying reads still use member RLS.
create or replace function public.roam_money_snapshot(p_trip_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'people',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by r.user_id) from roam_private.money_roster(p_trip_id) r),'[]'::jsonb),
    'expenses',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(e) order by e.created_at desc,e.id) from public.trip_money_expenses e where e.trip_id=p_trip_id),'[]'::jsonb),
    'settlements',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s) order by s.created_at desc,s.id) from public.trip_money_settlements s where s.trip_id=p_trip_id),'[]'::jsonb)
  ) where roam_private.money_member(p_trip_id);
$$;
revoke all on function public.roam_money_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.roam_money_snapshot(uuid) to authenticated;

-- Serialize money writes per trip. This prevents simultaneous confirmations
-- from both crediting more than the debt/share that existed before either write.
-- A fixed transaction-scoped advisory namespace is used only for this ledger.
create or replace function roam_private.validate_money_expense()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  item jsonb;
  member_id uuid;
  member_ids uuid[] := array[]::uuid[];
  share_cents bigint;
  share_count integer;
  split_sum numeric := 0;
  expected bigint;
  sorted_index integer := 0;
  stay_price numeric;
  stay_currency text;
begin
  if new.payer_id is distinct from auth.uid() or not roam_private.money_member(new.trip_id) then
    raise exception 'Only current travelers may record their own expenses' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.trip_id::text, 771203));
  if new.amount_cents is null or new.amount_cents not between 1 and 999999999999
     or new.shares is null or pg_catalog.jsonb_typeof(new.shares) <> 'array' then
    raise exception 'A valid amount and selected traveler shares are required';
  end if;
  share_count := pg_catalog.jsonb_array_length(new.shares);
  if share_count < 1 or share_count > 100 then
    raise exception 'Select between one and 100 paying travelers';
  end if;

  for item in select value from pg_catalog.jsonb_array_elements(new.shares) loop
    if pg_catalog.jsonb_typeof(item) <> 'object' or not item ? 'user_id' or not item ? 'amount_cents' then
      raise exception 'Invalid traveler share';
    end if;
    if (select count(*) from pg_catalog.jsonb_object_keys(item)) <> 2
       or pg_catalog.jsonb_typeof(item->'user_id') <> 'string'
       or pg_catalog.jsonb_typeof(item->'amount_cents') <> 'number'
       or (item->>'user_id') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
       or (item->>'amount_cents') !~ '^[0-9]{1,12}$' then
      raise exception 'Invalid traveler share';
    end if;
    member_id := (item->>'user_id')::uuid;
    share_cents := (item->>'amount_cents')::bigint;
    if not roam_private.money_participant(new.trip_id,member_id) or member_id = any(member_ids) then
      raise exception 'Shares must belong to distinct current trip travelers';
    end if;
    if share_cents > 999999999999 or (new.split_mode='custom' and share_cents<1) then
      raise exception 'Invalid share amount';
    end if;
    member_ids := pg_catalog.array_append(member_ids,member_id);
    split_sum := split_sum + share_cents;
  end loop;

  if split_sum <> new.amount_cents then
    raise exception 'Traveler shares must add up to the total expense';
  end if;
  if new.split_mode='equal' then
    -- Match deterministic browser remainder distribution: UUID ascending.
    for item in select value from pg_catalog.jsonb_array_elements(new.shares) order by (value->>'user_id')::uuid loop
      expected := new.amount_cents / share_count + case when sorted_index < new.amount_cents % share_count then 1 else 0 end;
      if (item->>'amount_cents')::bigint <> expected then
        raise exception 'Equal shares must use the deterministic cent split';
      end if;
      sorted_index := sorted_index+1;
    end loop;
  end if;
  if new.kind='stay' then
    if new.split_mode is distinct from 'equal' or not roam_private.money_organizer(new.trip_id) then
      raise exception 'Only a trip organizer who paid may record the equal stay split' using errcode='42501';
    end if;
    select a.total_price,a.price_currency into stay_price,stay_currency
      from public.trip_accommodations a
      where a.id=new.source_stay_id and a.trip_id=new.trip_id and a.status='confirmed';
    if stay_price is null or stay_price * 100 <> new.amount_cents or stay_currency is distinct from new.currency then
      raise exception 'Stay split must match the confirmed accommodation price and currency';
    end if;
  end if;
  new.title := pg_catalog.btrim(new.title);
  new.created_at := pg_catalog.clock_timestamp();
  return new;
end;
$$;
revoke all on function roam_private.validate_money_expense() from public,anon,authenticated;
create trigger trip_money_expenses_validate before insert on public.trip_money_expenses
for each row execute function roam_private.validate_money_expense();

create or replace function roam_private.validate_money_settlement()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  share_amount bigint;
  credited numeric;
  outstanding numeric;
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

  if new.purpose='deposit' then
    -- Deposits apply to one recorded confirmed-stay snapshot. A traveler who
    -- wasn't selected in the expense split cannot create a deposit credit.
    select (s.value->>'amount_cents')::bigint into share_amount
      from public.trip_money_expenses e cross join lateral pg_catalog.jsonb_array_elements(e.shares) s
      where e.trip_id=new.trip_id and e.source_stay_id=new.source_stay_id and e.kind='stay'
        and e.currency=new.currency and e.payer_id=new.recipient_id and s.value->>'user_id'=new.payer_id::text;
    if share_amount is null or share_amount<1 then
      raise exception 'Deposit must credit a selected traveler toward a recorded stay split';
    end if;
    select coalesce(sum(s.amount_cents),0) into credited from public.trip_money_settlements s
      where s.trip_id=new.trip_id and s.source_stay_id=new.source_stay_id and s.purpose='deposit'
      and s.currency=new.currency and s.payer_id=new.payer_id and s.recipient_id=new.recipient_id
      and s.status='confirmed' and s.id<>new.id;
    if new.amount_cents > share_amount-credited then
      raise exception 'Deposit exceeds the selected traveler''s remaining stay share';
    end if;
  elsif new.purpose='payment' then
    -- Exact pairwise balance: debts in this direction, minus the reverse
    -- direction, minus confirmed payments/deposits, plus reverse payments.
    -- No transitive debt reassignment or currency conversion.
    select coalesce(sum(case when e.payer_id=new.recipient_id and s.value->>'user_id'=new.payer_id::text
      then (s.value->>'amount_cents')::numeric
      when e.payer_id=new.payer_id and s.value->>'user_id'=new.recipient_id::text
      then -(s.value->>'amount_cents')::numeric else 0 end),0)
    into outstanding from public.trip_money_expenses e cross join lateral pg_catalog.jsonb_array_elements(e.shares) s
      where e.trip_id=new.trip_id and e.currency=new.currency and e.payer_id in (new.payer_id,new.recipient_id);
    select outstanding - coalesce(sum(case when s.payer_id=new.payer_id then s.amount_cents else -s.amount_cents end),0)
    into outstanding from public.trip_money_settlements s
      where s.trip_id=new.trip_id and s.currency=new.currency and s.status='confirmed' and s.id<>new.id
      and ((s.payer_id=new.payer_id and s.recipient_id=new.recipient_id) or (s.payer_id=new.recipient_id and s.recipient_id=new.payer_id));
    if new.amount_cents > outstanding then
      raise exception 'Payment exceeds the current outstanding balance; refresh Money and enter the remaining amount';
    end if;
  else
    raise exception 'Invalid payment purpose';
  end if;
  return new;
end;
$$;
revoke all on function roam_private.validate_money_settlement() from public,anon,authenticated;
create trigger trip_money_settlements_validate before insert or update on public.trip_money_settlements
for each row execute function roam_private.validate_money_settlement();
