-- Expenses name their people: who paid by first name (anyone, with the app or not), and a split among
-- named people, equally or by exact amounts, percentages or shares ({"mode": …, "parts": {name: n}}).
-- Each keeps the currency it was paid in; summaries convert at the day's rate in the app.
alter table public.expenses add column if not exists payer text check (length(payer) between 1 and 60);

create or replace function public.apply_op(p_op_id uuid, p_trip_id uuid, p_kind text, p_target uuid, p_payload jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare bad text;
begin
  if not private.can_edit_trip(p_trip_id) then raise exception 'you can only view trip %', p_trip_id; end if;

  insert into public.activity_log (op_id, trip_id, actor, kind, target_id, patch)
    values (p_op_id, p_trip_id, (select auth.uid()), p_kind, p_target, p_payload)
    on conflict on constraint activity_log_op_id_key do nothing;
  if not found then return; end if; -- already applied

  case p_kind
  when 'stop.patch' then
    select key into bad from jsonb_object_keys(p_payload) key where key not in ('time', 'pickedOptionId', 'doneAt') limit 1;
    if bad is not null then raise exception 'field % cannot be edited by hand', bad; end if;
    update public.stops s set
      time = coalesce(p_payload ->> 'time', s.time),
      picked_option_id = case when p_payload ? 'pickedOptionId' then p_payload ->> 'pickedOptionId' else s.picked_option_id end,
      done_at = case when p_payload ? 'doneAt' then (p_payload ->> 'doneAt')::timestamptz else s.done_at end
    where s.id = p_target and s.trip_id = p_trip_id;

  when 'stop.upsert' then
    insert into public.stops (id, trip_id, day_id, time, approx, name, kind, body, more, lat, lng)
    values (p_target, p_trip_id, (p_payload ->> 'dayId')::uuid, p_payload ->> 'time', false,
            p_payload ->> 'name', coalesce(p_payload ->> 'kind', 'normal'), p_payload ->> 'body', p_payload ->> 'more',
            (p_payload ->> 'lat')::double precision, (p_payload ->> 'lng')::double precision)
    on conflict (id) do update set
      day_id = excluded.day_id, time = excluded.time, name = excluded.name,
      kind = excluded.kind, body = excluded.body, more = excluded.more,
      lat = case when p_payload ? 'lat' then excluded.lat else public.stops.lat end,
      lng = case when p_payload ? 'lng' then excluded.lng else public.stops.lng end
    where public.stops.trip_id = p_trip_id;

  when 'stop.delete' then
    delete from public.stops where id = p_target and trip_id = p_trip_id;

  when 'note.add' then
    insert into public.notes (id, trip_id, stop_id, day_id, body)
    values (p_target, p_trip_id, (p_payload ->> 'stopId')::uuid, (p_payload ->> 'dayId')::uuid, p_payload ->> 'body')
    on conflict (id) do nothing;

  when 'note.delete' then
    delete from public.notes where id = p_target and trip_id = p_trip_id and author = (select auth.uid());

  when 'expense.add' then
    insert into public.expenses (id, trip_id, amount, currency, category, paid_by, stop_id, note, spent_at)
    values (p_target, p_trip_id, (p_payload ->> 'amount')::numeric, p_payload ->> 'currency', p_payload ->> 'category',
            coalesce((p_payload ->> 'paidBy')::uuid, (select auth.uid())), (p_payload ->> 'stopId')::uuid,
            p_payload ->> 'note', coalesce((p_payload ->> 'spentAt')::timestamptz, now()))
    on conflict (id) do nothing;

  -- Who paid is a first name (travellers without the app too); paid_by is their account, when they have one.
  when 'expense.upsert' then
    insert into public.expenses (id, trip_id, amount, currency, category, payer, paid_by, split, day, stop_id, note, spent_at)
    values (p_target, p_trip_id, (p_payload ->> 'amount')::numeric, p_payload ->> 'currency', p_payload ->> 'category',
            p_payload ->> 'payer',
            case when p_payload ? 'payer' then
              (select m.user_id from public.trip_members m where m.trip_id = p_trip_id and m.user_id = (p_payload ->> 'paidBy')::uuid)
            else coalesce((p_payload ->> 'paidBy')::uuid, (select auth.uid())) end,
            coalesce(p_payload -> 'split', '{"kind": "even"}'),
            (p_payload ->> 'day')::date, (p_payload ->> 'stopId')::uuid, p_payload ->> 'note',
            coalesce((p_payload ->> 'spentAt')::timestamptz, now()))
    on conflict (id) do update set
      amount = excluded.amount, currency = excluded.currency, category = excluded.category, payer = excluded.payer,
      paid_by = excluded.paid_by, split = excluded.split, day = excluded.day, note = excluded.note
    where public.expenses.trip_id = p_trip_id;

  when 'expense.delete' then
    delete from public.expenses where id = p_target and trip_id = p_trip_id;

  -- Bookings by hand: title, note, status and estimate. Reference, link and due date stay Claude's.
  when 'booking.upsert' then
    insert into public.bookings (id, trip_id, title, note, status, est_cost, sort)
    values (p_target, p_trip_id, p_payload ->> 'title', p_payload ->> 'note', coalesce(p_payload ->> 'status', 'to_book'),
            (p_payload ->> 'estCost')::numeric,
            (select coalesce(max(b.sort) + 1, 0) from public.bookings b where b.trip_id = p_trip_id))
    on conflict (id) do update set
      title = excluded.title, note = excluded.note, status = excluded.status, est_cost = excluded.est_cost
    where public.bookings.trip_id = p_trip_id;

  when 'booking.delete' then
    delete from public.bookings where id = p_target and trip_id = p_trip_id;

  else
    raise exception 'unknown edit %', p_kind;
  end case;
end $$;
