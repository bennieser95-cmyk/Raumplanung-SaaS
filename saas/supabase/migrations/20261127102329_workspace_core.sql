-- SQL is authoritative. Apply only to an explicitly verified development target.
set search_path = public, extensions;
create extension if not exists btree_gist with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Platform grants are provisioned by trusted SQL only, never by tenant admins.
create table public.platform_admins (
  user_id uuid primary key references auth.users(id), created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from public,anon,authenticated;

create table public.organizations (
  id uuid primary key default gen_random_uuid(), name text not null check(length(name) between 1 and 120),
  slug text not null unique, default_timezone text not null default 'Europe/Berlin',
  created_at timestamptz not null default now()
);
create table public.profiles (
  id uuid primary key references auth.users(id), display_name text not null check(length(display_name)<=120),
  created_at timestamptz not null default now()
);
create table public.memberships (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id),
  user_id uuid not null references public.profiles(id), role text not null check(role in ('admin','manager','employee')),
  active boolean not null default true, created_at timestamptz not null default now(), unique(org_id,user_id), unique(org_id,id)
);
create index memberships_user on public.memberships(user_id,active);
create table public.locations (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id),
  name text not null check(length(name) between 1 and 120), address text not null default '',
  timezone text not null default 'Europe/Berlin', unique(org_id,id)
);
create table public.floors (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id),
  location_id uuid not null, name text not null check(length(name) between 1 and 120),
  sort_order integer not null default 0, scale_m_per_unit double precision not null default 1 check(scale_m_per_unit>0 and scale_m_per_unit<=100),
  floor_height_m double precision not null default 3 check(floor_height_m between 1 and 100),
  elevation_m double precision not null default 0 check(elevation_m between -1000 and 10000),
  geometry_version integer not null default 0, walls jsonb not null default '[]', openings jsonb not null default '[]',
  unique(org_id,id), foreign key(org_id,location_id) references public.locations(org_id,id)
);
create index floors_location on public.floors(org_id,location_id);
create table public.zones (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id),
  floor_id uuid not null, name text not null check(length(name) between 1 and 120),
  polygon jsonb not null default '[]' check(jsonb_typeof(polygon)='array' and jsonb_array_length(polygon)<=2000),
  restricted boolean not null default false, unique(org_id,id), unique(org_id,floor_id,id),
  foreign key(org_id,floor_id) references public.floors(org_id,id)
);
create table public.spaces (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id),
  floor_id uuid not null, zone_id uuid, name text not null check(length(name) between 1 and 120),
  kind text not null check(kind in ('desk','meeting_room','phone_booth')), capacity integer not null default 1 check(capacity between 1 and 1000),
  status text not null default 'active' check(status in ('active','cleaning','out_of_service')),
  polygon jsonb not null default '[]' check(jsonb_typeof(polygon)='array' and jsonb_array_length(polygon)<=2000),
  position jsonb not null default '{"x":0,"y":0}', amenities jsonb not null default '[]',
  unique(org_id,id), foreign key(org_id,floor_id) references public.floors(org_id,id),
  foreign key(org_id,floor_id,zone_id) references public.zones(org_id,floor_id,id)
);
create index spaces_floor on public.spaces(org_id,floor_id);
create table public.bookings (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id),
  space_id uuid not null, user_id uuid not null, booked_by uuid not null,
  starts_at timestamptz not null, ends_at timestamptz not null,
  period tstzrange generated always as (tstzrange(starts_at,ends_at,'[)')) stored,
  status text not null default 'confirmed' check(status in ('confirmed','cancelled','checked_in','no_show')),
  title text not null default '' check(length(title)<=200), checked_in_at timestamptz,
  check(ends_at>starts_at), check(ends_at-starts_at<=interval '31 days'),
  foreign key(org_id,space_id) references public.spaces(org_id,id),
  foreign key(org_id,user_id) references public.memberships(org_id,user_id),
  foreign key(org_id,booked_by) references public.memberships(org_id,user_id),
  exclude using gist(space_id with =,period with &&) where(status in ('confirmed','checked_in'))
);
create index bookings_org_space on public.bookings(org_id,space_id);
create index bookings_user_start on public.bookings(user_id,starts_at);
create index bookings_org_period on public.bookings using gist(org_id,period);
create table public.blackouts (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id),
  location_id uuid, space_id uuid, starts_at timestamptz not null, ends_at timestamptz not null,
  period tstzrange generated always as(tstzrange(starts_at,ends_at,'[)')) stored,
  reason text not null check(length(reason) between 1 and 200),
  check(ends_at>starts_at), check(num_nonnulls(location_id,space_id)=1),
  foreign key(org_id,location_id) references public.locations(org_id,id),
  foreign key(org_id,space_id) references public.spaces(org_id,id)
);
create index blackouts_period on public.blackouts using gist(org_id,period);
create index blackouts_location on public.blackouts(org_id,location_id);
create index blackouts_space on public.blackouts(org_id,space_id);
create table public.booking_rules (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id),
  location_id uuid, space_kind text check(space_kind in ('desk','meeting_room','phone_booth')),
  max_duration_minutes integer not null default 720 check(max_duration_minutes between 1 and 44640),
  min_lead_minutes integer not null default 0 check(min_lead_minutes between 0 and 44640),
  max_advance_days integer not null default 90 check(max_advance_days between 1 and 730),
  max_active_per_user integer not null default 20 check(max_active_per_user between 1 and 1000),
  bookable_start_hour integer not null default 0 check(bookable_start_hour between 0 and 23),
  bookable_end_hour integer not null default 24 check(bookable_end_hour between 1 and 24),
  check(bookable_end_hour>bookable_start_hour),
  foreign key(org_id,location_id) references public.locations(org_id,id)
);
create index rules_org on public.booking_rules(org_id);
create table public.teams (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id),
  name text not null check(length(name) between 1 and 120), manager_id uuid,
  unique(org_id,id), foreign key(org_id,manager_id) references public.memberships(org_id,user_id)
);
create table public.team_members (
  org_id uuid not null, team_id uuid not null, user_id uuid not null,
  primary key(team_id,user_id), foreign key(org_id,team_id) references public.teams(org_id,id) on delete cascade,
  foreign key(org_id,user_id) references public.memberships(org_id,user_id)
);
create index team_members_user on public.team_members(org_id,user_id);
create table public.team_areas (
  org_id uuid not null, team_id uuid not null, zone_id uuid not null,
  primary key(team_id,zone_id), foreign key(org_id,team_id) references public.teams(org_id,id) on delete cascade,
  foreign key(org_id,zone_id) references public.zones(org_id,id)
);
create index team_areas_zone on public.team_areas(org_id,zone_id);
create table public.notifications (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, user_id uuid not null,
  title text not null, body text not null, created_at timestamptz not null default now(), read_at timestamptz,
  foreign key(org_id,user_id) references public.memberships(org_id,user_id)
);
create index notifications_user on public.notifications(org_id,user_id,created_at desc);
create table public.audit_log (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id),
  actor_id uuid not null references auth.users(id), action text not null, entity text not null,
  entity_id uuid not null, at timestamptz not null default now()
);
create index audit_org_at on public.audit_log(org_id,at desc);
create index audit_actor_at on public.audit_log(org_id,actor_id,at desc);
create table public.invitations (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id),
  email text not null, role text not null check(role in ('admin','manager','employee')), token_hash text not null unique,
  expires_at timestamptz not null default now()+interval '7 days', accepted_at timestamptz,
  created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);
create index invitations_org on public.invitations(org_id);
create table public.calendar_feed_tokens (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, user_id uuid not null,
  token_hash text not null unique, created_at timestamptz not null default now(), revoked_at timestamptz,
  read_window_at timestamptz not null default now(), reads_in_window integer not null default 0,
  foreign key(org_id,user_id) references public.memberships(org_id,user_id)
);
create index calendar_tokens_user on public.calendar_feed_tokens(org_id,user_id);
create table public.floor_geometry_versions (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, floor_id uuid not null,
  version integer not null, walls jsonb not null, openings jsonb not null, created_at timestamptz not null default now(),
  unique(floor_id,version), foreign key(org_id,floor_id) references public.floors(org_id,id)
);

create function private.is_member(p_org uuid) returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(select 1 from public.memberships where org_id=p_org and user_id=auth.uid() and active)
$$;
create function private.is_platform_admin() returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(select 1 from public.platform_admins where user_id=auth.uid())
$$;
create function public.is_platform_admin() returns boolean language sql stable security invoker set search_path='' as $$select private.is_platform_admin()$$;
create function private.has_role(p_org uuid,p_role text) returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(select 1 from public.memberships where org_id=p_org and user_id=auth.uid() and active and role=p_role)
$$;
create function private.manages(p_org uuid,p_user uuid) returns boolean language sql stable security definer set search_path='' as $$
  select private.has_role(p_org,'manager') and exists(
    select 1 from public.teams t join public.team_members m on m.team_id=t.id and m.org_id=t.org_id
    where t.org_id=p_org and t.manager_id=auth.uid() and m.user_id=p_user)
$$;

do $$
declare t text;
begin
  foreach t in array array['organizations','profiles','memberships','locations','floors','zones','spaces','bookings','blackouts','booking_rules','teams','team_members','team_areas','notifications','audit_log','invitations','calendar_feed_tokens','floor_geometry_versions'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon, authenticated',t);
  end loop;
  foreach t in array array['locations','floors','zones','spaces','blackouts','booking_rules','teams','team_members','team_areas','floor_geometry_versions'] loop
    execute format('create policy member_read on public.%I for select to authenticated using ((select private.is_member(org_id)))',t);
    execute format('grant select on public.%I to authenticated',t);
  end loop;
end $$;
create policy org_read on public.organizations for select to authenticated using((select private.is_member(id)));
create policy membership_read on public.memberships for select to authenticated using((select private.is_member(org_id)));
create policy profile_read on public.profiles for select to authenticated using(
  id=(select auth.uid()) or exists(select 1 from public.memberships m where m.user_id=profiles.id and private.is_member(m.org_id)));
create policy booking_read on public.bookings for select to authenticated using(
  private.is_member(org_id) and (user_id=(select auth.uid()) or private.has_role(org_id,'admin') or private.manages(org_id,user_id)));
create policy notification_read on public.notifications for select to authenticated using(user_id=(select auth.uid()) and private.is_member(org_id));
create policy audit_read on public.audit_log for select to authenticated using(private.has_role(org_id,'admin'));
grant select on public.organizations,public.memberships,public.profiles,public.bookings,public.notifications,public.audit_log to authenticated;

-- Only this narrowly scoped bootstrap may grant the first admin membership.
-- Editable metadata supplies names only, never a role or an existing tenant ID.
create function private.bootstrap_workspace() returns uuid language plpgsql security definer set search_path='' as $$
declare u auth.users; o uuid; n text;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  select * into u from auth.users where id=auth.uid() and email_confirmed_at is not null;
  if not found then raise exception 'confirmed email required' using errcode='42501'; end if;
  select org_id into o from public.memberships where user_id=u.id order by created_at limit 1;
  if o is not null then return o; end if;
  n:=trim(u.raw_user_meta_data->>'organization_name');
  if n is null or length(n) not between 1 and 120 then raise exception 'invitation required' using errcode='42501'; end if;
  insert into public.profiles(id,display_name) values(u.id,left(coalesce(nullif(u.raw_user_meta_data->>'display_name',''),'Mitarbeiter'),120)) on conflict(id) do nothing;
  insert into public.organizations(name,slug) values(n,'org-'||gen_random_uuid()::text) returning id into o;
  insert into public.memberships(org_id,user_id,role) values(o,u.id,'admin');
  insert into public.booking_rules(org_id) values(o);
  insert into public.audit_log(org_id,actor_id,action,entity,entity_id) values(o,u.id,'register','organization',o);
  return o;
end $$;
create function public.bootstrap_workspace() returns uuid language sql security invoker set search_path='' as $$select private.bootstrap_workspace()$$;

create function private.accept_invitation(p_token text) returns uuid language plpgsql security definer set search_path='' as $$
declare i public.invitations; u auth.users;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  select * into u from auth.users where id=auth.uid() and email_confirmed_at is not null;
  if not found then raise exception 'confirmed email required' using errcode='42501'; end if;
  select * into i from public.invitations where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') for update;
  if not found or i.expires_at<=now() or i.accepted_at is not null or lower(i.email)<>lower(u.email) then
    raise exception 'invalid invitation' using errcode='42501';
  end if;
  insert into public.profiles(id,display_name) values(u.id,left(coalesce(nullif(u.raw_user_meta_data->>'display_name',''),'Mitarbeiter'),120)) on conflict(id) do nothing;
  insert into public.memberships(org_id,user_id,role) values(i.org_id,u.id,i.role);
  update public.invitations set accepted_at=now() where id=i.id;
  insert into public.audit_log(org_id,actor_id,action,entity,entity_id) values(i.org_id,u.id,'acceptInvitation','membership',u.id);
  return i.org_id;
end $$;
create function public.accept_invitation(p_token text) returns uuid language sql security invoker set search_path='' as $$select private.accept_invitation(p_token)$$;

create function private.get_occupancy(p_org uuid,p_from timestamptz,p_to timestamptz) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_member(p_org) then raise exception 'forbidden' using errcode='42501'; end if;
  if p_to<=p_from or p_to-p_from>interval '732 days' then raise exception 'invalid period'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',b.id,'spaceId',b.space_id,'userId',null,'bookedBy',null,'startsAt',b.starts_at,'endsAt',b.ends_at,
    'status',b.status,'title','','checkedInAt',null,'isOwn',b.user_id=auth.uid()))
    from public.bookings b where b.org_id=p_org and b.status in('confirmed','checked_in') and b.period && tstzrange(p_from,p_to,'[)')),'[]');
end $$;
create function public.get_occupancy(p_org uuid,p_from timestamptz,p_to timestamptz) returns jsonb language sql security invoker set search_path='' as $$select private.get_occupancy(p_org,p_from,p_to)$$;

create function public.workspace_snapshot(p_org uuid) returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_build_object(
 'organization',(select to_jsonb(o)-'created_at' from public.organizations o where id=p_org),
 'locations',coalesce((select jsonb_agg(to_jsonb(t)-'org_id') from public.locations t where org_id=p_org),'[]'),
 'floors',coalesce((select jsonb_agg(to_jsonb(t)-'org_id') from public.floors t where org_id=p_org),'[]'),
 'zones',coalesce((select jsonb_agg(to_jsonb(t)-'org_id') from public.zones t where org_id=p_org),'[]'),
 'spaces',coalesce((select jsonb_agg(to_jsonb(t)-'org_id') from public.spaces t where org_id=p_org),'[]'),
 'bookings',coalesce((select jsonb_agg((to_jsonb(t)-'org_id'-'period')||jsonb_build_object('isOwn',t.user_id=auth.uid())) from public.bookings t where org_id=p_org and starts_at>now()-interval '1 year' and starts_at<now()+interval '2 years'),'[]'),
 'occupancy',public.get_occupancy(p_org,now()-interval '1 day',now()+interval '730 days'),
 'blackouts',coalesce((select jsonb_agg(to_jsonb(t)-'org_id'-'period') from public.blackouts t where org_id=p_org),'[]'),
 'rules',coalesce((select jsonb_agg(to_jsonb(t)-'org_id') from public.booking_rules t where org_id=p_org),'[]'),
 'members',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'userId',m.user_id,'displayName',p.display_name,'role',m.role,'active',m.active)) from public.memberships m join public.profiles p on p.id=m.user_id where m.org_id=p_org),'[]'),
 'teams',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'managerId',t.manager_id,
   'memberIds',coalesce((select jsonb_agg(user_id) from public.team_members where team_id=t.id),'[]'),
   'zoneIds',coalesce((select jsonb_agg(zone_id) from public.team_areas where team_id=t.id),'[]'))) from public.teams t where org_id=p_org),'[]'),
 'notifications',coalesce((select jsonb_agg(to_jsonb(n)-'org_id'-'user_id') from (select * from public.notifications where org_id=p_org order by created_at desc limit 200) n),'[]'),
 'auditLog',coalesce((select jsonb_agg(to_jsonb(a)-'org_id') from (select * from public.audit_log where org_id=p_org order by at desc limit 200) a),'[]')
)
$$;

-- Both user writes and administrator changes serialize per tenant, preventing
-- races between a booking and a new blackout/rule/deactivated membership.
create function private.workspace_action(p_org uuid,p_action text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); actor_role text; v_id uuid; target uuid; old_booking public.bookings;
  sp public.spaces; fl public.floors; tz text; r public.booking_rules; b_start timestamptz; b_end timestamptz;
  cnt integer; token text; loc uuid; d date; local_start timestamp; local_end timestamp; v_version integer;
begin
  if actor is null then raise exception 'authentication required' using errcode='42501'; end if;
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>1048576 then raise exception 'invalid action payload'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
  select role into actor_role from public.memberships where org_id=p_org and user_id=actor and active for update;
  if actor_role is null then raise exception 'forbidden' using errcode='42501'; end if;
  if (select count(*) from public.audit_log where org_id=p_org and actor_id=actor and at>now()-interval '1 minute')>=60 then
    raise exception 'action rate limit' using errcode='54000';
  end if;
  if p_action not in('book','cancelBooking','checkIn','markNotificationRead') and actor_role<>'admin' then
    raise exception 'admin required' using errcode='42501';
  end if;
  v_id:=coalesce(nullif(p->>'id','')::uuid,gen_random_uuid());

  if p_action='book' then
    target:=coalesce(nullif(p->>'userId','')::uuid,actor);
    if target<>actor and actor_role<>'admin' and not private.manages(p_org,target) then raise exception 'forbidden' using errcode='42501'; end if;
    if not exists(select 1 from public.memberships where org_id=p_org and user_id=target and active) then raise exception 'inactive member'; end if;
    if nullif(p->>'bookingId','') is not null then
      select * into old_booking from public.bookings where org_id=p_org and id=(p->>'bookingId')::uuid for update;
      if not found or old_booking.status<>'confirmed' or old_booking.starts_at<=now() or
        (old_booking.user_id<>actor and actor_role<>'admin' and not private.manages(p_org,old_booking.user_id)) then
        raise exception 'forbidden' using errcode='42501';
      end if;
      v_id:=old_booking.id;
      target:=old_booking.user_id;
      if not exists(select 1 from public.memberships where org_id=p_org and user_id=target and active) then raise exception 'inactive member'; end if;
    end if;
    select * into sp from public.spaces where org_id=p_org and id=(p->>'spaceId')::uuid;
    if not found or sp.status<>'active' then raise exception 'space unavailable'; end if;
    if exists(select 1 from public.zones where org_id=p_org and id=sp.zone_id and restricted) then raise exception 'zone restricted'; end if;
    select * into fl from public.floors where org_id=p_org and id=sp.floor_id;
    select timezone into tz from public.locations where org_id=p_org and id=fl.location_id;
    b_start:=(p->>'startsAt')::timestamptz; b_end:=(p->>'endsAt')::timestamptz;
    if b_start is null or b_end is null or b_start<now() or b_end<=b_start or b_end-b_start>interval '31 days' then raise exception 'invalid booking time'; end if;
    if exists(select 1 from public.blackouts where org_id=p_org and (space_id=sp.id or location_id=fl.location_id) and period && tstzrange(b_start,b_end,'[)')) then raise exception 'blackout'; end if;
    if exists(select 1 from public.team_areas a where a.org_id=p_org and a.zone_id=sp.zone_id) and not exists(
      select 1 from public.team_areas a join public.team_members m on m.team_id=a.team_id and m.org_id=a.org_id
      where a.org_id=p_org and a.zone_id=sp.zone_id and m.user_id=target) then raise exception 'team area restricted'; end if;
    local_start:=b_start at time zone tz; local_end:=b_end at time zone tz;
    for r in select * from public.booking_rules where org_id=p_org and (location_id is null or location_id=fl.location_id) and (space_kind is null or space_kind=sp.kind) loop
      if b_end-b_start>make_interval(mins=>r.max_duration_minutes) or b_start<now()+make_interval(mins=>r.min_lead_minutes) or b_start>now()+make_interval(days=>r.max_advance_days) then raise exception 'booking rule'; end if;
      select count(*) into cnt from public.bookings where org_id=p_org and user_id=target and id<>v_id and status in('confirmed','checked_in') and ends_at>now();
      if cnt>=r.max_active_per_user then raise exception 'active booking limit'; end if;
      for d in select generate_series(local_start::date,(local_end-interval '1 microsecond')::date,interval '1 day')::date loop
        if greatest(local_start,d::timestamp)<d::timestamp+make_interval(hours=>r.bookable_start_hour)
           or least(local_end,(d+1)::timestamp)>d::timestamp+make_interval(hours=>r.bookable_end_hour) then raise exception 'outside bookable hours'; end if;
      end loop;
    end loop;
    if old_booking.id is not null then
      update public.bookings set space_id=sp.id,starts_at=b_start,ends_at=b_end,title=coalesce(p->>'title','') where id=v_id and org_id=p_org;
    else
      insert into public.bookings(id,org_id,space_id,user_id,booked_by,starts_at,ends_at,title)
      values(v_id,p_org,sp.id,target,actor,b_start,b_end,coalesce(p->>'title',''));
    end if;
    insert into public.notifications(org_id,user_id,title,body) values(p_org,target,'Buchung bestätigt',sp.name);
  elsif p_action in('cancelBooking','checkIn') then
    select * into old_booking from public.bookings where org_id=p_org and id=(p->>'bookingId')::uuid for update;
    if not found or (old_booking.user_id<>actor and actor_role<>'admin' and not private.manages(p_org,old_booking.user_id)) then raise exception 'forbidden' using errcode='42501'; end if;
    v_id:=old_booking.id;
    if p_action='checkIn' then
      if nullif(p->>'spaceId','') is not null and (p->>'spaceId')::uuid<>old_booking.space_id then
        raise exception 'booking space mismatch' using errcode='42501';
      end if;
      if old_booking.user_id<>actor or old_booking.status<>'confirmed' or now()<old_booking.starts_at-interval '15 minutes' or now()>=old_booking.ends_at then raise exception 'check-in unavailable'; end if;
      update public.bookings set status='checked_in',checked_in_at=now() where id=v_id;
    else
      if old_booking.status not in('confirmed','checked_in') then raise exception 'booking not active'; end if;
      update public.bookings set status='cancelled' where id=v_id;
      insert into public.notifications(org_id,user_id,title,body) values(p_org,old_booking.user_id,'Buchung storniert','Der Platz wurde freigegeben.');
    end if;
  elsif p_action='saveLocation' then
    if not exists(select 1 from pg_timezone_names where name=p->>'timezone') then raise exception 'invalid timezone'; end if;
    insert into public.locations(id,org_id,name,address,timezone) values(v_id,p_org,p->>'name',coalesce(p->>'address',''),p->>'timezone')
    on conflict(id) do update set name=excluded.name,address=excluded.address,timezone=excluded.timezone where locations.org_id=p_org;
    if not found then raise exception 'forbidden' using errcode='42501'; end if;
  elsif p_action='saveFloor' then
    insert into public.floors(id,org_id,location_id,name,sort_order,scale_m_per_unit,floor_height_m,elevation_m)
    values(v_id,p_org,(p->>'locationId')::uuid,p->>'name',(p->>'sortOrder')::integer,(p->>'scaleMPerUnit')::float8,(p->>'floorHeightM')::float8,(p->>'elevationM')::float8)
    on conflict(id) do update set location_id=excluded.location_id,name=excluded.name,sort_order=excluded.sort_order,scale_m_per_unit=excluded.scale_m_per_unit,floor_height_m=excluded.floor_height_m,elevation_m=excluded.elevation_m where floors.org_id=p_org;
    if not found then raise exception 'forbidden' using errcode='42501'; end if;
  elsif p_action='saveSpace' then
    insert into public.spaces(id,org_id,floor_id,zone_id,name,kind,capacity,status,polygon,position,amenities)
    values(v_id,p_org,(p->>'floorId')::uuid,nullif(p->>'zoneId','')::uuid,p->>'name',p->>'kind',(p->>'capacity')::int,p->>'status',p->'polygon',p->'position',p->'amenities')
    on conflict(id) do update set floor_id=excluded.floor_id,zone_id=excluded.zone_id,name=excluded.name,kind=excluded.kind,capacity=excluded.capacity,status=excluded.status,polygon=excluded.polygon,position=excluded.position,amenities=excluded.amenities where spaces.org_id=p_org;
    if not found then raise exception 'forbidden' using errcode='42501'; end if;
  elsif p_action='saveZone' then
    insert into public.zones(id,org_id,floor_id,name,polygon,restricted)
    values(v_id,p_org,(p->>'floorId')::uuid,p->>'name',p->'polygon',(p->>'restricted')::boolean)
    on conflict(id) do update set floor_id=excluded.floor_id,name=excluded.name,polygon=excluded.polygon,restricted=excluded.restricted where zones.org_id=p_org;
    if not found then raise exception 'forbidden' using errcode='42501'; end if;
  elsif p_action='saveGeometry' then
    v_id:=(p->>'floorId')::uuid;
    if jsonb_typeof(p->'walls')<>'array' or jsonb_typeof(p->'openings')<>'array' or jsonb_array_length(p->'walls')>2000 or jsonb_array_length(p->'openings')>4000 then raise exception 'invalid geometry'; end if;
    update public.floors set walls=p->'walls',openings=p->'openings',geometry_version=geometry_version+1
      where id=v_id and org_id=p_org and geometry_version=(p->>'geometryVersion')::int returning geometry_version into v_version;
    if not found then raise exception 'geometry conflict' using errcode='40001'; end if;
    insert into public.floor_geometry_versions(org_id,floor_id,version,walls,openings) values(p_org,v_id,v_version,p->'walls',p->'openings');
  elsif p_action='saveRule' then
    insert into public.booking_rules(id,org_id,location_id,space_kind,max_duration_minutes,min_lead_minutes,max_advance_days,max_active_per_user,bookable_start_hour,bookable_end_hour)
    values(v_id,p_org,nullif(p->>'locationId','')::uuid,nullif(p->>'spaceKind',''),(p->>'maxDurationMinutes')::int,(p->>'minLeadMinutes')::int,(p->>'maxAdvanceDays')::int,(p->>'maxActivePerUser')::int,(p->>'bookableStartHour')::int,(p->>'bookableEndHour')::int)
    on conflict(id) do update set location_id=excluded.location_id,space_kind=excluded.space_kind,max_duration_minutes=excluded.max_duration_minutes,min_lead_minutes=excluded.min_lead_minutes,max_advance_days=excluded.max_advance_days,max_active_per_user=excluded.max_active_per_user,bookable_start_hour=excluded.bookable_start_hour,bookable_end_hour=excluded.bookable_end_hour where booking_rules.org_id=p_org;
    if not found then raise exception 'forbidden' using errcode='42501'; end if;
  elsif p_action='saveBlackout' then
    b_start:=(p->>'startsAt')::timestamptz; b_end:=(p->>'endsAt')::timestamptz;
    loc:=nullif(p->>'locationId','')::uuid; target:=nullif(p->>'spaceId','')::uuid;
    if exists(select 1 from public.bookings b join public.spaces s on s.org_id=b.org_id and s.id=b.space_id join public.floors f on f.org_id=s.org_id and f.id=s.floor_id
       where b.org_id=p_org and b.status in('confirmed','checked_in') and (b.space_id=target or f.location_id=loc) and b.period && tstzrange(b_start,b_end,'[)')) then raise exception 'blackout conflicts with bookings'; end if;
    insert into public.blackouts(id,org_id,location_id,space_id,starts_at,ends_at,reason) values(v_id,p_org,loc,target,b_start,b_end,p->>'reason')
    on conflict(id) do update set location_id=excluded.location_id,space_id=excluded.space_id,starts_at=excluded.starts_at,ends_at=excluded.ends_at,reason=excluded.reason where blackouts.org_id=p_org;
    if not found then raise exception 'forbidden' using errcode='42501'; end if;
  elsif p_action='updateMember' then
    select user_id into target from public.memberships where org_id=p_org and id=(p->>'membershipId')::uuid;
    if not found or (target=actor and ((p->>'role')<>'admin' or not (p->>'active')::boolean)) then raise exception 'self admin removal forbidden' using errcode='42501'; end if;
    if exists(select 1 from public.memberships where org_id=p_org and user_id=target and role='admin' and active)
       and ((p->>'role')<>'admin' or not (p->>'active')::boolean)
       and (select count(*) from public.memberships where org_id=p_org and role='admin' and active)<=1 then raise exception 'last admin' using errcode='42501'; end if;
    update public.memberships set role=p->>'role',active=(p->>'active')::boolean where org_id=p_org and user_id=target returning id into v_id;
  elsif p_action='saveTeam' then
    insert into public.teams(id,org_id,name,manager_id) values(v_id,p_org,p->>'name',nullif(p->>'managerId','')::uuid)
    on conflict(id) do update set name=excluded.name,manager_id=excluded.manager_id where teams.org_id=p_org;
    if not found then raise exception 'forbidden' using errcode='42501'; end if;
    delete from public.team_members where org_id=p_org and team_id=v_id;
    delete from public.team_areas where org_id=p_org and team_id=v_id;
    insert into public.team_members(org_id,team_id,user_id) select p_org,v_id,value::uuid from jsonb_array_elements_text(p->'memberIds');
    insert into public.team_areas(org_id,team_id,zone_id) select p_org,v_id,value::uuid from jsonb_array_elements_text(p->'zoneIds');
  elsif p_action='inviteMember' then
    if (select count(*) from public.invitations where org_id=p_org and created_at>now()-interval '1 hour')>=30 then raise exception 'invitation rate limit'; end if;
    token:=encode(extensions.gen_random_bytes(32),'hex');
    insert into public.invitations(id,org_id,email,role,token_hash,created_by) values(v_id,p_org,lower(p->>'email'),p->>'role',encode(extensions.digest(token,'sha256'),'hex'),actor);
  elsif p_action='markNotificationRead' then
    update public.notifications set read_at=coalesce(read_at,now()) where org_id=p_org and user_id=actor and id=(p->>'notificationId')::uuid returning id into v_id;
    if not found then raise exception 'forbidden' using errcode='42501'; end if;
  else raise exception 'unknown action';
  end if;
  insert into public.audit_log(org_id,actor_id,action,entity,entity_id) values(p_org,actor,p_action,'workspace',v_id);
  return jsonb_strip_nulls(jsonb_build_object('id',v_id,'token',token,'geometryVersion',v_version));
end $$;
create function public.workspace_action(p_org uuid,p_action text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.workspace_action(p_org,p_action,p)$$;

-- Direct table writes stay denied even if a caller bypasses the application.
revoke all on all functions in schema private from public,anon,authenticated;
grant execute on function private.is_member(uuid),private.is_platform_admin(),private.has_role(uuid,text),private.manages(uuid,uuid),
 private.bootstrap_workspace(),private.accept_invitation(text),private.get_occupancy(uuid,timestamptz,timestamptz),
 private.workspace_action(uuid,text,jsonb) to authenticated;
revoke all on function public.bootstrap_workspace(),public.accept_invitation(text),public.get_occupancy(uuid,timestamptz,timestamptz),
 public.workspace_snapshot(uuid),public.workspace_action(uuid,text,jsonb),public.is_platform_admin() from public,anon;
grant execute on function public.bootstrap_workspace(),public.accept_invitation(text),public.get_occupancy(uuid,timestamptz,timestamptz),
 public.workspace_snapshot(uuid),public.workspace_action(uuid,text,jsonb),public.is_platform_admin() to authenticated;

create function private.validate_geometry(walls jsonb,openings jsonb,scale float8,floor_height float8)
returns void language plpgsql immutable set search_path='' as $$
begin
  if jsonb_typeof(walls) is distinct from 'array' or jsonb_typeof(openings) is distinct from 'array'
     or jsonb_array_length(walls)>2000 or jsonb_array_length(openings)>4000 then raise exception 'invalid geometry arrays'; end if;
  if exists(select 1 from jsonb_to_recordset(walls) as w(id uuid,x1 float8,y1 float8,x2 float8,y2 float8,"thicknessM" float8,"heightM" float8)
    where w.id is null or w.x1 is null or w.y1 is null or w.x2 is null or w.y2 is null
      or abs(w.x1)>100000 or abs(w.y1)>100000 or abs(w.x2)>100000 or abs(w.y2)>100000
      or w."thicknessM" is null or w."thicknessM" not between 0.01 and 2
      or (w."heightM" is not null and w."heightM" not between 0.1 and 20)
      or sqrt((w.x2-w.x1)^2+(w.y2-w.y1)^2)*scale<0.01) then raise exception 'invalid wall'; end if;
  if exists(select 1 from jsonb_to_recordset(openings) as o(id uuid,"wallId" uuid,kind text,"offsetM" float8,"widthM" float8,"heightM" float8,"sillHeightM" float8)
    left join jsonb_to_recordset(walls) as w(id uuid,x1 float8,y1 float8,x2 float8,y2 float8,"heightM" float8) on w.id=o."wallId"
    where o.id is null or w.id is null or o.kind is null or o.kind not in('door','window')
      or o."offsetM" is null or o."offsetM" not between 0 and 10000000
      or o."widthM" is null or o."widthM" not between 0.01 and 10000000
      or o."heightM" is null or o."heightM" not between 0.01 and 100
      or o."sillHeightM" is null or o."sillHeightM" not between 0 and 100
      or o."heightM"+o."sillHeightM">coalesce(w."heightM",floor_height)
      or o."offsetM"+o."widthM">sqrt((w.x2-w.x1)^2+(w.y2-w.y1)^2)*scale+0.00000001
    ) then raise exception 'invalid opening'; end if;
  if (select count(*) from (select value->>'id' from jsonb_array_elements(walls) union all select value->>'id' from jsonb_array_elements(openings)) s)
     <> (select count(distinct id::uuid) from (select value->>'id' id from jsonb_array_elements(walls) union all select value->>'id' from jsonb_array_elements(openings)) s)
     then raise exception 'duplicate geometry ids'; end if;
  if exists(select 1 from jsonb_to_recordset(openings) a(id uuid,"wallId" uuid,"offsetM" float8,"widthM" float8)
     join jsonb_to_recordset(openings) b(id uuid,"wallId" uuid,"offsetM" float8,"widthM" float8)
       on a.id<b.id and a."wallId"=b."wallId" and a."offsetM"<b."offsetM"+b."widthM"-0.00000001 and b."offsetM"<a."offsetM"+a."widthM"-0.00000001)
     then raise exception 'overlapping openings'; end if;
end $$;
create function private.validate_floor_trigger() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  perform private.validate_geometry(new.walls,new.openings,new.scale_m_per_unit,new.floor_height_m);
  if tg_op='UPDATE' then
    if new.scale_m_per_unit is distinct from old.scale_m_per_unit
       or new.floor_height_m is distinct from old.floor_height_m then
      new.geometry_version:=old.geometry_version+1;
    end if;
  end if;
  return new;
end $$;
create trigger validate_floor before insert or update on public.floors for each row execute function private.validate_floor_trigger();

create function private.validate_points_trigger() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if jsonb_typeof(new.polygon) is distinct from 'array' or jsonb_array_length(new.polygon)>2000 then raise exception 'invalid polygon'; end if;
  if exists(select 1 from jsonb_array_elements(new.polygon) as p(value) where
    jsonb_typeof(p.value) is distinct from 'object' or jsonb_typeof(p.value->'x') is distinct from 'number' or jsonb_typeof(p.value->'y') is distinct from 'number'
    or (p.value->>'x')::numeric not between -100000 and 100000 or (p.value->>'y')::numeric not between -100000 and 100000) then raise exception 'invalid polygon points'; end if;
  if tg_table_name='spaces' then
    if jsonb_typeof(new.position) is distinct from 'object' or jsonb_typeof(new.position->'x') is distinct from 'number'
      or jsonb_typeof(new.position->'y') is distinct from 'number' or (new.position->>'x')::numeric not between -100000 and 100000
      or (new.position->>'y')::numeric not between -100000 and 100000 then raise exception 'invalid position'; end if;
    if jsonb_typeof(new.amenities) is distinct from 'array' or jsonb_array_length(new.amenities)>50 then raise exception 'invalid amenities'; end if;
    if exists(select 1 from jsonb_array_elements(new.amenities) as a(value) where jsonb_typeof(a.value) is distinct from 'string' or length(a.value#>>'{}') not between 1 and 80) then raise exception 'invalid amenity'; end if;
  end if;
  return new;
end $$;
revoke all on function private.validate_points_trigger() from public,anon,authenticated;
create trigger validate_space_points before insert or update on public.spaces for each row execute function private.validate_points_trigger();
create trigger validate_zone_points before insert or update on public.zones for each row execute function private.validate_points_trigger();

create function private.rotate_calendar_token(p_org uuid,p_revoke boolean) returns text language plpgsql security definer set search_path='' as $$
declare token text;
begin
  if not private.is_member(p_org) then raise exception 'forbidden' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  if (select count(*) from public.calendar_feed_tokens where org_id=p_org and user_id=auth.uid() and created_at>now()-interval '1 minute')>=10 then
    raise exception 'token rate limit' using errcode='54000';
  end if;
  update public.calendar_feed_tokens set revoked_at=now() where org_id=p_org and user_id=auth.uid() and revoked_at is null;
  if not p_revoke then
    token:=encode(extensions.gen_random_bytes(32),'hex');
    insert into public.calendar_feed_tokens(org_id,user_id,token_hash) values(p_org,auth.uid(),encode(extensions.digest(token,'sha256'),'hex'));
  end if;
  return token;
end $$;
create function public.rotate_calendar_token(p_org uuid,p_revoke boolean default false) returns text language sql security invoker set search_path='' as $$select private.rotate_calendar_token(p_org,p_revoke)$$;
create function private.calendar_feed(p_token text) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare t public.calendar_feed_tokens;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then raise exception 'invalid token' using errcode='42501'; end if;
  select ct.* into t from public.calendar_feed_tokens ct join public.memberships m on m.org_id=ct.org_id and m.user_id=ct.user_id
    where ct.token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and ct.revoked_at is null and m.active for update of ct;
  if not found then raise exception 'invalid token' using errcode='42501'; end if;
  if t.read_window_at>now()-interval '1 minute' and t.reads_in_window>=30 then raise exception 'feed rate limit' using errcode='54000'; end if;
  update public.calendar_feed_tokens set
    reads_in_window=case when read_window_at<=now()-interval '1 minute' then 1 else reads_in_window+1 end,
    read_window_at=case when read_window_at<=now()-interval '1 minute' then now() else read_window_at end
    where id=t.id;
  return coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'startsAt',b.starts_at,'endsAt',b.ends_at,'title',b.title,'location',s.name))
    from (select * from public.bookings where org_id=t.org_id and user_id=t.user_id and status in('confirmed','checked_in')
      and starts_at>now()-interval '30 days' and starts_at<now()+interval '730 days' order by starts_at limit 1000) b
    join public.spaces s on s.org_id=b.org_id and s.id=b.space_id),'[]');
end $$;
create function public.calendar_feed(p_token text) returns jsonb language sql volatile security invoker set search_path='' as $$select private.calendar_feed(p_token)$$;
revoke all on function private.validate_geometry(jsonb,jsonb,float8,float8),private.validate_floor_trigger(),
 private.rotate_calendar_token(uuid,boolean),private.calendar_feed(text) from public,anon,authenticated;
grant execute on function private.rotate_calendar_token(uuid,boolean) to authenticated;
grant usage on schema private to anon;
grant execute on function private.calendar_feed(text) to anon,authenticated;
revoke all on function public.rotate_calendar_token(uuid,boolean),public.calendar_feed(text) from public,anon,authenticated;
grant execute on function public.rotate_calendar_token(uuid,boolean) to authenticated;
grant execute on function public.calendar_feed(text) to anon,authenticated;

-- A private floorplan bucket. Import parsing/recognition is not implemented by
-- this migration; no upload is treated as confirmed geometry automatically.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('floorplans','floorplans',false,20971520,array['application/pdf','image/svg+xml','application/dxf','image/vnd.dxf','image/png','image/jpeg'])
on conflict(id) do nothing;
create policy floorplan_read on storage.objects for select to authenticated using(
  bucket_id='floorplans' and exists(select 1 from public.memberships m where m.user_id=(select auth.uid()) and m.active and m.org_id::text=(storage.foldername(storage.objects.name))[1]));
create policy floorplan_insert on storage.objects for insert to authenticated with check(
  bucket_id='floorplans' and exists(select 1 from public.floors f where f.org_id::text=(storage.foldername(storage.objects.name))[1] and f.id::text=(storage.foldername(storage.objects.name))[2] and private.has_role(f.org_id,'admin')));
create policy floorplan_update on storage.objects for update to authenticated using(
  bucket_id='floorplans' and exists(select 1 from public.floors f where f.org_id::text=(storage.foldername(storage.objects.name))[1] and f.id::text=(storage.foldername(storage.objects.name))[2] and private.has_role(f.org_id,'admin')))
with check(bucket_id='floorplans' and exists(select 1 from public.floors f where f.org_id::text=(storage.foldername(storage.objects.name))[1] and f.id::text=(storage.foldername(storage.objects.name))[2] and private.has_role(f.org_id,'admin')));
create policy floorplan_delete on storage.objects for delete to authenticated using(
  bucket_id='floorplans' and exists(select 1 from public.floors f where f.org_id::text=(storage.foldername(storage.objects.name))[1] and f.id::text=(storage.foldername(storage.objects.name))[2] and private.has_role(f.org_id,'admin')));

create function private.broadcast_booking() returns trigger language plpgsql security definer set search_path='' as $$
declare f uuid;
begin
  select floor_id into f from public.spaces where id=new.space_id and org_id=new.org_id;
  perform realtime.send(jsonb_build_object('spaceId',new.space_id,'startsAt',new.starts_at,'endsAt',new.ends_at,'status',new.status),
    'occupancy','org:'||new.org_id::text||':floor:'||f::text,true);
  if tg_op='UPDATE' and old.space_id<>new.space_id then
    select floor_id into f from public.spaces where id=old.space_id and org_id=old.org_id;
    perform realtime.send(jsonb_build_object('spaceId',old.space_id,'startsAt',old.starts_at,'endsAt',old.ends_at,'status','cancelled'),
      'occupancy','org:'||old.org_id::text||':floor:'||f::text,true);
  end if;
  return new;
end $$;
revoke all on function private.broadcast_booking() from public,anon,authenticated;
create trigger booking_broadcast after insert or update on public.bookings for each row execute function private.broadcast_booking();
create policy occupancy_subscription on realtime.messages for select to authenticated using(
  extension='broadcast' and exists(select 1 from public.floors f where
    realtime.topic()='org:'||f.org_id::text||':floor:'||f.id::text and private.is_member(f.org_id)));