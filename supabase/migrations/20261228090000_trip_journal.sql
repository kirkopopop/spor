-- The trip journal: stars and a comment per place, award picks, and photos. Everyone on a trip
-- reads them; each person writes only their own stars and picks; photos are added and removed by
-- people who can edit the trip. Safe to run twice.

create table if not exists public.ratings (
  trip_id uuid not null references public.trips(id) on delete cascade,
  stop_id uuid not null references public.stops(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  comment text check (length(comment) <= 1000),
  updated_at timestamptz not null default now(),
  primary key (stop_id, user_id)
);
create index if not exists ratings_trip on public.ratings (trip_id);

create table if not exists public.awards (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  award text not null check (award in ('meal', 'drink', 'moment', 'surprise', 'never')),
  stop_id uuid not null references public.stops(id) on delete cascade,
  primary key (trip_id, user_id, award)
);

create table if not exists public.trip_photos (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  day date not null,
  stop_id uuid references public.stops(id) on delete set null,
  taken_at timestamptz,
  star boolean not null default false,
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists trip_photos_trip on public.trip_photos (trip_id, day);

-- A stop named in a rating, a pick or a photo is one of that trip's own.
create or replace function private.stop_on_trip(p_stop uuid, p_trip uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.stops s where s.id = p_stop and s.trip_id = p_trip)
$$;
revoke execute on function private.stop_on_trip(uuid, uuid) from public;
grant execute on function private.stop_on_trip(uuid, uuid) to authenticated;

alter table public.ratings enable row level security;
alter table public.awards enable row level security;
alter table public.trip_photos enable row level security;
revoke all on public.ratings, public.awards, public.trip_photos from anon;
grant select, insert, update, delete on public.ratings, public.awards, public.trip_photos to authenticated;

do $$
declare t text;
begin
  foreach t in array array['ratings', 'awards'] loop
    execute format('drop policy if exists "people on the trip read" on public.%I', t);
    execute format('drop policy if exists "your own, add" on public.%I', t);
    execute format('drop policy if exists "your own, change" on public.%I', t);
    execute format('drop policy if exists "your own, remove" on public.%I', t);
    execute format('create policy "people on the trip read" on public.%I for select to authenticated using (private.can_access_trip(trip_id))', t);
    execute format('create policy "your own, add" on public.%I for insert to authenticated with check (user_id = (select auth.uid()) and private.can_access_trip(trip_id) and private.stop_on_trip(stop_id, trip_id))', t);
    execute format('create policy "your own, change" on public.%I for update to authenticated using (user_id = (select auth.uid()) and private.can_access_trip(trip_id)) with check (user_id = (select auth.uid()) and private.can_access_trip(trip_id) and private.stop_on_trip(stop_id, trip_id))', t);
    execute format('create policy "your own, remove" on public.%I for delete to authenticated using (user_id = (select auth.uid()) and private.can_access_trip(trip_id))', t);
  end loop;
end $$;

drop policy if exists "people on the trip read" on public.trip_photos;
drop policy if exists "trip editors add" on public.trip_photos;
drop policy if exists "trip editors change" on public.trip_photos;
drop policy if exists "trip editors remove" on public.trip_photos;
create policy "people on the trip read" on public.trip_photos
  for select to authenticated using (private.can_access_trip(trip_id));
create policy "trip editors add" on public.trip_photos
  for insert to authenticated with check (
    created_by = (select auth.uid()) and private.can_edit_trip(trip_id) and (stop_id is null or private.stop_on_trip(stop_id, trip_id)));
create policy "trip editors change" on public.trip_photos
  for update to authenticated using (private.can_edit_trip(trip_id))
  with check (private.can_edit_trip(trip_id) and (stop_id is null or private.stop_on_trip(stop_id, trip_id)));
create policy "trip editors remove" on public.trip_photos
  for delete to authenticated using (private.can_edit_trip(trip_id));

-- The pictures: a private bucket, "<trip id>/<photo id>.jpg" and "<trip id>/<photo id>-small.jpg".
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('trip-photos', 'trip-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The trip a picture belongs to, from its path; null for anything that isn't one.
create or replace function private.photo_trip(p_bucket text, p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case when p_bucket = 'trip-photos'
    and p_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-z-]+\.jpg$'
    then split_part(p_name, '/', 1)::uuid end
$$;
revoke execute on function private.photo_trip(text, text) from public;
grant execute on function private.photo_trip(text, text) to authenticated;

drop policy if exists "trip photos: people on the trip see" on storage.objects;
drop policy if exists "trip photos: editors add" on storage.objects;
drop policy if exists "trip photos: editors remove" on storage.objects;
create policy "trip photos: people on the trip see" on storage.objects
  for select to authenticated using (private.can_access_trip(private.photo_trip(bucket_id, name)));
create policy "trip photos: editors add" on storage.objects
  for insert to authenticated with check (private.can_edit_trip(private.photo_trip(bucket_id, name)));
create policy "trip photos: editors remove" on storage.objects
  for delete to authenticated using (private.can_edit_trip(private.photo_trip(bucket_id, name)));
