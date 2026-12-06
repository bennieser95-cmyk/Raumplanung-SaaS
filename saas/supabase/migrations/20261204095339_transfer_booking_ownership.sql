create or replace function private.workspace_action(p_org uuid,p_action text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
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
    if nullif(p->>'bookingId','') is not null then
      select * into old_booking from public.bookings where org_id=p_org and id=(p->>'bookingId')::uuid for update;
      if not found or old_booking.status<>'confirmed' or old_booking.starts_at<=now() or
        (old_booking.user_id<>actor and actor_role<>'admin' and not private.manages(p_org,old_booking.user_id)) then
        raise exception 'forbidden' using errcode='42501';
      end if;
      v_id:=old_booking.id;
      target:=coalesce(nullif(p->>'userId','')::uuid,old_booking.user_id);
      if target<>old_booking.user_id and actor_role not in('admin','manager') then
        raise exception 'forbidden' using errcode='42501';
      end if;
    else
      target:=coalesce(nullif(p->>'userId','')::uuid,actor);
    end if;
    if target<>actor and actor_role<>'admin' and not private.manages(p_org,target) then raise exception 'forbidden' using errcode='42501'; end if;
    if not exists(select 1 from public.memberships where org_id=p_org and user_id=target and active) then raise exception 'inactive member'; end if;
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
      update public.bookings set space_id=sp.id,user_id=target,starts_at=b_start,ends_at=b_end,title=coalesce(p->>'title','') where id=v_id and org_id=p_org;
      if target<>old_booking.user_id then
        insert into public.notifications(org_id,user_id,title,body)
        values(p_org,old_booking.user_id,'Buchung übertragen',
          'Deine Buchung für '||(select name from public.spaces where org_id=p_org and id=old_booking.space_id)||
          ' ab '||to_char(old_booking.starts_at at time zone 'UTC','DD.MM.YYYY HH24:MI')||' UTC wurde einer anderen Person zugewiesen.');
      end if;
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
