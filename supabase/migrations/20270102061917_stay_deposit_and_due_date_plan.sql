-- Informational stay requests: no expense or payment is created. Percent
-- follows the current equal share automatically when a traveler joins.
create table public.trip_money_stay_plans(
  expense_id uuid primary key references public.trip_money_expenses(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  deposit_bps integer check(deposit_bps is null or deposit_bps between 1 and 10000),
  deposit_due date check(deposit_due is null or deposit_due between date '1900-01-01' and date '2200-12-31'),
  final_due date check(final_due is null or final_due between date '1900-01-01' and date '2200-12-31'),
  revision integer not null default 1 check(revision>0),
  updated_by uuid not null,
  updated_at timestamptz not null default clock_timestamp(),
  check(deposit_bps is not null or deposit_due is null),
  check(deposit_due is null or final_due is null or final_due>=deposit_due)
);
create index trip_money_stay_plans_trip_idx on public.trip_money_stay_plans(trip_id);
alter table public.trip_money_stay_plans enable row level security;
revoke all on public.trip_money_stay_plans from public,anon,authenticated;
grant select on public.trip_money_stay_plans to authenticated;
create policy "Current travelers read stay payment due dates" on public.trip_money_stay_plans for select to authenticated
using(roam_private.money_member(trip_id));

create function roam_private.save_stay_plan(
  p_trip_id uuid,p_expense_id uuid,p_expected_revision integer,p_deposit_bps integer,p_deposit_due date,p_final_due date
) returns integer language plpgsql volatile security definer set search_path='' as $$
declare actor uuid:=auth.uid(); source_id uuid; prior integer; saved integer;
begin
  if actor is null or not roam_private.money_organizer(p_trip_id) then
    raise exception 'Only a current organizer can set payment due dates' using errcode='42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_trip_id::text,771203));
  perform 1 from public.trips where id=p_trip_id for share;
  if not found then raise exception 'Trip unavailable' using errcode='42501';end if;
  if not exists(select 1 from public.trips t where t.id=p_trip_id and t.owner_id=actor) then
    perform 1 from public.trip_members m where m.trip_id=p_trip_id and m.user_id=actor and m.role='co_organizer' for share;
    if not found then raise exception 'Only a current organizer can set payment due dates' using errcode='42501';end if;
  end if;
  select e.source_stay_id into source_id from public.trip_money_expenses e where e.id=p_expense_id and e.trip_id=p_trip_id and e.kind='stay' for share;
  if not found then raise exception 'Stay split unavailable' using errcode='42501';end if;
  perform 1 from public.trip_accommodations a where a.id=source_id and a.trip_id=p_trip_id and a.status='confirmed' for share;
  if not found then raise exception 'The accommodation must still be confirmed' using errcode='22023';end if;
  if p_deposit_bps is not null and p_deposit_bps not between 0 and 10000 then
    raise exception 'Deposit percent must be between 0 and 100' using errcode='22023';end if;
  if coalesce(p_deposit_bps,0)=0 and p_deposit_due is not null then
    raise exception 'A deposit date requires a requested deposit' using errcode='22023';end if;
  if p_deposit_due is not null and p_final_due is not null and p_final_due<p_deposit_due then
    raise exception 'Final payment date cannot precede deposit date' using errcode='22023';end if;
  select revision into prior from public.trip_money_stay_plans where expense_id=p_expense_id and trip_id=p_trip_id for update;
  if coalesce(prior,0) is distinct from p_expected_revision then
    raise exception 'Payment plan changed. Refresh Money and try again.' using errcode='40001';end if;
  insert into public.trip_money_stay_plans(expense_id,trip_id,deposit_bps,deposit_due,final_due,updated_by)
    values(p_expense_id,p_trip_id,nullif(p_deposit_bps,0),p_deposit_due,p_final_due,actor)
    on conflict(expense_id) do update set deposit_bps=excluded.deposit_bps,deposit_due=excluded.deposit_due,final_due=excluded.final_due,
      revision=public.trip_money_stay_plans.revision+1,updated_by=excluded.updated_by,updated_at=pg_catalog.clock_timestamp()
    where public.trip_money_stay_plans.trip_id=p_trip_id returning revision into saved;
  if saved is null then raise exception 'Stay plan unavailable' using errcode='42501';end if;
  return saved;
end $$;
revoke all on function roam_private.save_stay_plan(uuid,uuid,integer,integer,date,date) from public,anon,authenticated;
grant execute on function roam_private.save_stay_plan(uuid,uuid,integer,integer,date,date) to authenticated;
create function public.roam_save_stay_plan(p_trip_id uuid,p_expense_id uuid,p_expected_revision integer,p_deposit_bps integer,p_deposit_due date,p_final_due date)
returns integer language sql volatile security invoker set search_path='' as $$
  select roam_private.save_stay_plan(p_trip_id,p_expense_id,p_expected_revision,p_deposit_bps,p_deposit_due,p_final_due);
$$;
revoke all on function public.roam_save_stay_plan(uuid,uuid,integer,integer,date,date) from public,anon,authenticated;
grant execute on function public.roam_save_stay_plan(uuid,uuid,integer,integer,date,date) to authenticated;
create or replace function public.roam_money_snapshot(p_trip_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select pg_catalog.jsonb_build_object(
    'people',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by r.user_id) from roam_private.money_roster(p_trip_id) r),'[]'::jsonb),
    'expenses',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(e) order by e.created_at desc,e.id) from public.trip_money_expenses e where e.trip_id=p_trip_id),'[]'::jsonb),
    'settlements',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s) order by s.created_at desc,s.id) from public.trip_money_settlements s where s.trip_id=p_trip_id),'[]'::jsonb),
    'revisions',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by r.changed_at desc,r.id) from public.trip_money_stay_revisions r where r.trip_id=p_trip_id),'[]'::jsonb),
    'revised_payment_ids',coalesce((select pg_catalog.jsonb_agg(r.settlement_id order by r.settlement_id) from roam_private.money_resplit_pending_reviews r where r.trip_id=p_trip_id),'[]'::jsonb),
    'plans',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(p) order by p.expense_id) from public.trip_money_stay_plans p where p.trip_id=p_trip_id),'[]'::jsonb)
  ) where roam_private.money_member(p_trip_id);
$$;
