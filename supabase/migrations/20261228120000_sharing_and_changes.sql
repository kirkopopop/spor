-- Sharing that knows who is who, and edits you can take back. Safe to run twice.
--   1. Which traveller an account is ("Ekaterina" is Katya), so money and places count for them.
--   2. A role between edit and view: adds expenses, notes and photos, doesn't touch the plan.
--   3. What people who only view don't get: booking references, and the money unless the owner says so.
--   4. Invite links: one per trip, two weeks, switched off when someone is removed.
--   5. Skipped stops, and an undo for edits made in the app.

-- ── 1, 2. Travellers and roles ───────────────────────────────────────
-- null: not said yet; '': on the trip in tur, but not travelling.
alter table public.trip_members add column if not exists traveller text check (length(traveller) <= 60);
update public.trip_members m set traveller = (
  select p from public.trips t, unnest(t.people) p, public.profiles f
  where t.id = m.trip_id and f.user_id = m.user_id
    and lower(split_part(trim(p), ' ', 1)) = lower(split_part(trim(f.display_name), ' ', 1)) limit 1)
where traveller is null;
-- From now on, whoever joins a trip that lists their first name is that traveller straight away.
create or replace function private.guess_traveller() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.traveller is null then
    select split_part(trim(p), ' ', 1) into new.traveller from public.trips t, unnest(t.people) p, public.profiles f
      where t.id = new.trip_id and f.user_id = new.user_id
        and lower(split_part(trim(p), ' ', 1)) = lower(split_part(trim(f.display_name), ' ', 1))
        and not exists (select 1 from public.trip_members m where m.trip_id = new.trip_id and lower(m.traveller) = lower(split_part(trim(p), ' ', 1)))
      limit 1;
  end if;
  return new;
end $$;
drop trigger if exists trip_members_guess on public.trip_members;
create trigger trip_members_guess before insert on public.trip_members
  for each row execute function private.guess_traveller();
create unique index if not exists trip_members_one_traveller on public.trip_members (trip_id, lower(traveller)) where traveller <> '';

alter table public.trip_members drop constraint if exists trip_members_role_check;
alter table public.trip_members add constraint trip_members_role_check check (role in ('owner', 'editor', 'contributor', 'viewer'));
alter table public.trip_invites drop constraint if exists trip_invites_role_check;
alter table public.trip_invites add constraint trip_invites_role_check check (role in ('editor', 'contributor', 'viewer'));

alter table public.trips add column if not exists viewers_see_money boolean not null default false;

create or replace function private.can_join_in(t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trip_members where trip_id = t and user_id = (select auth.uid()) and role in ('owner', 'editor', 'contributor'));
$$;
create or replace function private.can_see_money(t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_join_in(t) or (private.can_access_trip(t) and (select viewers_see_money from public.trips where id = t));
$$;
grant execute on function private.can_join_in(uuid), private.can_see_money(uuid) to authenticated;

-- Whether viewers see the money is the owner's call.
create or replace function private.stamp_trip_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.owner_id := coalesce((select auth.uid()), new.owner_id);
  else
    new.owner_id := old.owner_id;
    if (select auth.uid()) is distinct from old.owner_id then new.viewers_see_money := old.viewers_see_money; end if;
  end if;
  return new;
end $$;

-- ── 3. Who reads and adds what ───────────────────────────────────────
drop policy if exists "trip members read" on public.expenses;
drop policy if exists "trip members read" on public.budget_lines;
drop policy if exists "who sees the money" on public.expenses;
drop policy if exists "who sees the money" on public.budget_lines;
create policy "who sees the money" on public.expenses for select to authenticated using (private.can_see_money(trip_id));
create policy "who sees the money" on public.budget_lines for select to authenticated using (private.can_see_money(trip_id));

drop policy if exists "trip editors add" on public.expenses;
drop policy if exists "trip editors change" on public.expenses;
drop policy if exists "trip editors remove" on public.expenses;
drop policy if exists "people joining in add" on public.expenses;
drop policy if exists "editors, or your own, change" on public.expenses;
drop policy if exists "editors, or your own, remove" on public.expenses;
create policy "people joining in add" on public.expenses for insert to authenticated with check (private.can_join_in(trip_id));
create policy "editors, or your own, change" on public.expenses for update to authenticated
  using (private.can_edit_trip(trip_id) or (created_by = (select auth.uid()) and private.can_join_in(trip_id)))
  with check (private.can_edit_trip(trip_id) or (created_by = (select auth.uid()) and private.can_join_in(trip_id)));
create policy "editors, or your own, remove" on public.expenses for delete to authenticated
  using (private.can_edit_trip(trip_id) or (created_by = (select auth.uid()) and private.can_join_in(trip_id)));

drop policy if exists "trip editors add notes" on public.notes;
drop policy if exists "people joining in add notes" on public.notes;
create policy "people joining in add notes" on public.notes for insert to authenticated with check (private.can_join_in(trip_id));

drop policy if exists "trip editors add" on public.trip_photos;
drop policy if exists "trip editors remove" on public.trip_photos;
drop policy if exists "people joining in add" on public.trip_photos;
drop policy if exists "editors, or your own, remove" on public.trip_photos;
create policy "people joining in add" on public.trip_photos for insert to authenticated with check (
  created_by = (select auth.uid()) and private.can_join_in(trip_id) and (stop_id is null or private.stop_on_trip(stop_id, trip_id)));
create policy "editors, or your own, remove" on public.trip_photos for delete to authenticated
  using (private.can_edit_trip(trip_id) or (created_by = (select auth.uid()) and private.can_join_in(trip_id)));
drop policy if exists "trip photos: editors add" on storage.objects;
drop policy if exists "trip photos: editors remove" on storage.objects;
drop policy if exists "trip photos: people joining in add" on storage.objects;
drop policy if exists "trip photos: editors, or your own, remove" on storage.objects;
create policy "trip photos: people joining in add" on storage.objects
  for insert to authenticated with check (private.can_join_in(private.photo_trip(bucket_id, name)));
create policy "trip photos: editors, or your own, remove" on storage.objects
  for delete to authenticated using (private.can_edit_trip(private.photo_trip(bucket_id, name))
    or (owner_id = (select auth.uid())::text and private.can_join_in(private.photo_trip(bucket_id, name))));

-- Booking references move to a table of their own that only people who can edit read. Anything
-- still written to bookings.private_ref lands there too.
create table if not exists public.booking_refs (
  booking_id uuid primary key references public.bookings (id) on delete cascade deferrable initially deferred,
  trip_id uuid not null references public.trips (id) on delete cascade,
  ref text not null check (length(ref) between 1 and 200)
);
create index if not exists booking_refs_trip on public.booking_refs (trip_id);
alter table public.booking_refs enable row level security;
revoke all on public.booking_refs from anon;
grant select, insert, update, delete on public.booking_refs to authenticated;
drop policy if exists "trip editors" on public.booking_refs;
create policy "trip editors" on public.booking_refs for all to authenticated using (private.can_edit_trip(trip_id))
  with check (private.can_edit_trip(trip_id) and exists (select 1 from public.bookings b where b.id = booking_id and b.trip_id = booking_refs.trip_id));

create or replace function private.keep_booking_ref() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if nullif(trim(new.private_ref), '') is not null then
    insert into public.booking_refs (booking_id, trip_id, ref) values (new.id, new.trip_id, left(trim(new.private_ref), 200))
      on conflict (booking_id) do update set ref = excluded.ref where public.booking_refs.trip_id = excluded.trip_id;
  end if;
  new.private_ref := null;
  return new;
end $$;
drop trigger if exists bookings_keep_ref on public.bookings;
-- Named to run last, after any trigger that could refuse the row.
create trigger bookings_keep_ref before insert or update on public.bookings
  for each row execute function private.keep_booking_ref();
update public.bookings set private_ref = private_ref where private_ref is not null;

-- ── 4. Joining ───────────────────────────────────────────────────────
create or replace function public.share_trip(p_trip uuid, p_email text, p_role text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  mail text := lower(trim(coalesce(p_email, '')));
  them uuid;
begin
  if not private.owns_trip(p_trip) then raise exception 'only the trip''s owner can share it'; end if;
  if p_role not in ('editor', 'contributor', 'viewer') then raise exception 'choose what they can do'; end if;
  if mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'that email doesn''t look right'; end if;
  select id into them from auth.users where lower(email) = mail and email_confirmed_at is not null limit 1;
  if them = (select auth.uid()) then raise exception 'that''s you'; end if;
  if them is not null then
    insert into public.profiles (user_id, display_name) values (them, split_part(mail, '@', 1)) on conflict do nothing;
    insert into public.trip_members (trip_id, user_id, role) values (p_trip, them, p_role)
      on conflict (trip_id, user_id) do update set role = excluded.role where public.trip_members.role <> 'owner';
    delete from public.trip_invites where trip_id = p_trip and email = mail;
    return 'added';
  end if;
  insert into public.trip_invites (trip_id, email, role, invited_by) values (p_trip, mail, p_role, (select auth.uid()))
    on conflict (trip_id, email) do update set role = excluded.role;
  return 'invited';
end $$;

create or replace function public.set_trip_role(p_trip uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.owns_trip(p_trip) then raise exception 'only the trip''s owner can change who it''s shared with'; end if;
  if p_role not in ('editor', 'contributor', 'viewer') then raise exception 'choose what they can do'; end if;
  update public.trip_members set role = p_role where trip_id = p_trip and user_id = p_user and role <> 'owner';
end $$;

-- One link per trip. The owner reads it back to send again; nobody else can.
create table if not exists public.trip_links (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  token text not null unique,
  role text not null check (role in ('editor', 'contributor', 'viewer')),
  created_by uuid references auth.users (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '14 days'
);
alter table public.trip_links enable row level security;
revoke all on public.trip_links from anon, authenticated;
grant select on public.trip_links to authenticated;
drop policy if exists "owners see their link" on public.trip_links;
create policy "owners see their link" on public.trip_links for select to authenticated using (private.owns_trip(trip_id));

-- The link for a role: the same one while it lasts, a new one after that or when the role changes.
create or replace function public.make_trip_link(p_trip uuid, p_role text) returns text
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if not private.owns_trip(p_trip) then raise exception 'only the trip''s owner can share it'; end if;
  if p_role not in ('editor', 'contributor', 'viewer') then raise exception 'choose what they can do'; end if;
  select token into t from public.trip_links where trip_id = p_trip and role = p_role and expires_at > now() + interval '1 day';
  if t is not null then return t; end if;
  delete from public.trip_links where trip_id = p_trip;
  insert into public.trip_links (trip_id, token, role, created_by)
    values (p_trip, replace(gen_random_uuid()::text, '-', ''), p_role, (select auth.uid())) returning token into t;
  return t;
end $$;

create or replace function public.end_trip_link(p_trip uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.owns_trip(p_trip) then raise exception 'only the trip''s owner can change who it''s shared with'; end if;
  delete from public.trip_links where trip_id = p_trip;
end $$;

-- Triggers run in name order, so claiming an invite ran before the profile it points to existed, and
-- someone invited by email couldn't sign up with Google. Claiming now makes the profile first.
create or replace function private.claim_trip_invites() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is null or new.email is null then return new; end if;
  insert into public.profiles (user_id, display_name)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
                                nullif(trim(new.raw_user_meta_data ->> 'name'), ''), nullif(split_part(new.email, '@', 1), ''), 'Traveller'), 80))
  on conflict do nothing;
  insert into public.trip_members (trip_id, user_id, role)
    select i.trip_id, new.id, i.role from public.trip_invites i where i.email = lower(new.email)
    on conflict do nothing;
  delete from public.trip_invites where email = lower(new.email);
  return new;
end $$;

-- A name is taken when someone said it's them, or hasn't said yet and shares it.
create or replace function private.is_taken(p_trip uuid, p_name text, p_except uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trip_members m join public.profiles f on f.user_id = m.user_id
    where m.trip_id = p_trip and m.user_id is distinct from p_except
      and lower(split_part(trim(p_name), ' ', 1)) = lower(coalesce(m.traveller, split_part(trim(f.display_name), ' ', 1))))
$$;

-- What a link opens: enough to know it's the right trip. Who is travelling only once signed in.
create or replace function public.trip_link_info(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'tripId', t.id, 'name', t.name, 'start', t.start_date, 'end', t.end_date, 'role', l.role,
    'by', split_part(trim(f.display_name), ' ', 1),
    'joined', exists (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid())),
    'free', case when (select auth.uid()) is null then '[]'::jsonb else coalesce((
      select jsonb_agg(p order by i) from unnest(t.people) with ordinality u(p, i)
      where not private.is_taken(t.id, p, null)), '[]') end)
  from public.trip_links l join public.trips t on t.id = l.trip_id join public.profiles f on f.user_id = t.owner_id
  where l.token = p_token and l.expires_at > now();
$$;

-- Says which traveller an account is. '' is "not travelling". A name not on the trip is added to it.
create or replace function private.set_traveller(p_trip uuid, p_user uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare n text := split_part(trim(coalesce(p_name, '')), ' ', 1);
begin
  if n <> '' and private.is_taken(p_trip, n, p_user) then
    raise exception '% is already someone else on this trip', n;
  end if;
  if n <> '' then
    if exists (select 1 from public.trips t, unnest(t.people) p where t.id = p_trip and lower(split_part(trim(p), ' ', 1)) = lower(n)) then
      select split_part(trim(p), ' ', 1) into n from public.trips t, unnest(t.people) p
        where t.id = p_trip and lower(split_part(trim(p), ' ', 1)) = lower(n) limit 1;
    else
      update public.trips set people = array_append(people, left(n, 60)) where id = p_trip;
    end if;
  end if;
  update public.trip_members set traveller = left(n, 60) where trip_id = p_trip and user_id = p_user;
end $$;
revoke execute on function private.set_traveller(uuid, uuid, text), private.is_taken(uuid, text, uuid) from public;

create or replace function public.set_traveller(p_trip uuid, p_user uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (private.owns_trip(p_trip) or (p_user = (select auth.uid()) and private.can_access_trip(p_trip))) then
    raise exception 'only the trip''s owner can say who that is';
  end if;
  -- Someone who only views can't add a traveller, only be one who's listed.
  if not private.can_join_in(p_trip) and trim(coalesce(p_name, '')) <> '' and not exists (
    select 1 from public.trips t, unnest(t.people) p
    where t.id = p_trip and lower(split_part(trim(p), ' ', 1)) = lower(split_part(trim(p_name), ' ', 1))) then
    raise exception 'that name isn''t on this trip';
  end if;
  perform private.set_traveller(p_trip, p_user, p_name);
end $$;

create or replace function public.join_trip(p_token text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare l public.trip_links;
begin
  if (select auth.uid()) is null then raise exception 'sign in first'; end if;
  select * into l from public.trip_links where token = p_token and expires_at > now();
  if not found then raise exception 'this link has ended, ask for a new one'; end if;
  -- Someone already on the trip keeps the access they have.
  insert into public.trip_members (trip_id, user_id, role) values (l.trip_id, (select auth.uid()), l.role) on conflict do nothing;
  if found then
    if l.role = 'viewer' and not exists (select 1 from public.trips t, unnest(t.people) p
      where t.id = l.trip_id and lower(split_part(trim(p), ' ', 1)) = lower(split_part(trim(coalesce(p_name, '')), ' ', 1))) then
      p_name := ''; -- someone who only views is one of the travellers listed, or none
    end if;
    perform private.set_traveller(l.trip_id, (select auth.uid()), p_name);
  end if;
  return l.trip_id;
end $$;

-- Leaving, or being removed: what they paid keeps their name, and a link can't bring them back.
create or replace function public.remove_from_trip(p_trip uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user = (select auth.uid()) then
    if private.owns_trip(p_trip) then raise exception 'you own this trip: delete it instead'; end if;
  elsif not private.owns_trip(p_trip) then
    raise exception 'only the trip''s owner can remove people';
  else
    delete from public.trip_links where trip_id = p_trip;
  end if;
  update public.expenses e set payer = coalesce(nullif(m.traveller, ''), split_part(trim(f.display_name), ' ', 1)), paid_by = null
    from public.trip_members m join public.profiles f on f.user_id = m.user_id
    where m.trip_id = p_trip and m.user_id = p_user and e.trip_id = p_trip and e.paid_by = p_user and e.payer is null
      and nullif(trim(f.display_name), '') is not null and m.role <> 'owner';
  delete from public.trip_members where trip_id = p_trip and user_id = p_user and role <> 'owner';
end $$;

revoke execute on function public.make_trip_link(uuid, text), public.end_trip_link(uuid), public.trip_link_info(text),
  public.set_traveller(uuid, uuid, text), public.join_trip(text, text) from public, anon;
grant execute on function public.make_trip_link(uuid, text), public.end_trip_link(uuid), public.trip_link_info(text),
  public.set_traveller(uuid, uuid, text), public.join_trip(text, text) to authenticated;
grant execute on function public.trip_link_info(text) to anon;

-- ── 5. Skipping, what changed, and undo ──────────────────────────────
alter table public.stops add column if not exists skipped_at timestamptz;
alter table public.activity_log add column if not exists prev jsonb;
alter table public.activity_log add column if not exists undoable boolean not null default false;
alter table public.activity_log add column if not exists undone_at timestamptz;

drop policy if exists "members read activity" on public.activity_log;
create policy "members read activity" on public.activity_log for select to authenticated
  using (private.can_access_trip(trip_id) and (kind !~ '(expense|budget)' or private.can_see_money(trip_id)));
drop policy if exists "editors log their own edits" on public.activity_log;
drop policy if exists "people joining in log their own edits" on public.activity_log;
create policy "people joining in log their own edits" on public.activity_log for insert to authenticated
  with check (private.can_join_in(trip_id) and actor = (select auth.uid()) and undone_at is null);

create or replace function public.apply_op(p_op_id uuid, p_trip_id uuid, p_kind text, p_target uuid, p_payload jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  bad text;
  before jsonb;
begin
  if not private.can_edit_trip(p_trip_id) then
    if not private.can_join_in(p_trip_id) then raise exception 'you can only view trip %', p_trip_id; end if;
    if p_kind not in ('note.add', 'note.delete', 'expense.add', 'expense.upsert', 'expense.delete') then
      raise exception 'you can add to this trip, not change its plan';
    end if;
    if p_kind like 'expense.%' and exists (
      select 1 from public.expenses e where e.id = p_target and e.created_by is distinct from (select auth.uid())) then
      raise exception 'only whoever added this expense, or an editor, can change it';
    end if;
  end if;

  -- The row as it was, so the edit can be taken back.
  if p_kind like 'stop.%' then
    select to_jsonb(s) into before from public.stops s where s.id = p_target and s.trip_id = p_trip_id;
  elsif p_kind like 'expense.%' then
    select to_jsonb(e) into before from public.expenses e where e.id = p_target and e.trip_id = p_trip_id;
  elsif p_kind like 'booking.%' then
    select to_jsonb(b) || jsonb_build_object('_stops', (select coalesce(jsonb_agg(s.id), '[]') from public.stops s where s.booking_id = b.id))
      into before from public.bookings b where b.id = p_target and b.trip_id = p_trip_id;
  end if;

  insert into public.activity_log (op_id, trip_id, actor, kind, target_id, patch, prev, undoable)
    values (p_op_id, p_trip_id, (select auth.uid()), p_kind, p_target, p_payload, before,
            p_kind not like 'note.%' and (before is not null or p_kind like '%.upsert' or p_kind like '%.add'))
    on conflict on constraint activity_log_op_id_key do nothing;
  if not found then return; end if; -- already applied

  case p_kind
  when 'stop.patch' then
    select key into bad from jsonb_object_keys(p_payload) key where key not in ('time', 'pickedOptionId', 'doneAt', 'skippedAt') limit 1;
    if bad is not null then raise exception 'field % cannot be edited by hand', bad; end if;
    update public.stops s set
      time = coalesce(p_payload ->> 'time', s.time),
      picked_option_id = case when p_payload ? 'pickedOptionId' then p_payload ->> 'pickedOptionId' else s.picked_option_id end,
      done_at = case when p_payload ? 'doneAt' then (p_payload ->> 'doneAt')::timestamptz else s.done_at end,
      skipped_at = case when p_payload ? 'skippedAt' then (p_payload ->> 'skippedAt')::timestamptz else s.skipped_at end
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

-- Takes back one edit made in the app: the row returns to how it was. Refused when something
-- changed the same thing since, so an undo never wipes out a newer edit.
create or replace function public.undo_change(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  l public.activity_log;
  tbl text;
  cols text;
  here boolean;
begin
  select * into l from public.activity_log where id = p_id for update;
  if not found or not private.can_edit_trip(l.trip_id) then raise exception 'only people who can edit the trip can undo'; end if;
  if l.undone_at is not null then return; end if;
  if not l.undoable then raise exception 'that can''t be undone here'; end if;
  if exists (select 1 from public.activity_log n where n.trip_id = l.trip_id and n.id > l.id and n.undone_at is null
             and (n.target_id = l.target_id or (n.kind like 'claude.%' and n.patch::text like '%' || l.target_id || '%'))) then
    raise exception 'it changed again since, undo the newer change first';
  end if;
  tbl := case split_part(l.kind, '.', 1) when 'stop' then 'stops' when 'expense' then 'expenses' when 'booking' then 'bookings' end;
  if tbl is null then raise exception 'that can''t be undone here'; end if;

  execute format('select exists (select 1 from public.%I where id = $1 and trip_id = $2)', tbl) into here using l.target_id, l.trip_id;
  if l.prev is null then
    execute format('delete from public.%I where id = $1 and trip_id = $2', tbl) using l.target_id, l.trip_id;
  elsif here then
    select string_agg(quote_ident(attname), ', ') into cols from pg_catalog.pg_attribute
      where attrelid = format('public.%I', tbl)::regclass and attnum > 0 and not attisdropped and attname not in ('id', 'trip_id', 'created_by', 'private_ref')
        and l.prev ? attname::text;
    execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where id = $2 and trip_id = $3', tbl, cols, cols, tbl)
      using l.prev, l.target_id, l.trip_id;
  elsif l.kind like '%.delete' then
    execute format('insert into public.%I select * from jsonb_populate_record(null::public.%I, $1)', tbl, tbl) using l.prev;
    if tbl = 'bookings' then
      update public.stops set booking_id = l.target_id
        where trip_id = l.trip_id and booking_id is null and id in (select v::uuid from jsonb_array_elements_text(l.prev -> '_stops') v);
    end if;
  else
    raise exception 'it was deleted since';
  end if;
  update public.activity_log set undone_at = now() where id = p_id;
end $$;
revoke execute on function public.undo_change(bigint) from public, anon;
grant execute on function public.undo_change(bigint) to authenticated;

-- The app and Claude read new columns and functions straight away.
notify pgrst, 'reload schema';
