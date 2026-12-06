-- Prepared for a fresh, isolated development database only. Never production.
begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select plan(61);
create temporary table calendar_test_token(token text);
grant select,insert on calendar_test_token to authenticated;

insert into auth.users(id,email,email_confirmed_at) values
 ('10000000-0000-4000-8000-000000000001','admin-a@example.invalid',now()),
 ('10000000-0000-4000-8000-000000000002','employee-a@example.invalid',now()),
 ('10000000-0000-4000-8000-000000000003','other-a@example.invalid',now()),
 ('10000000-0000-4000-8000-000000000004','admin-b@example.invalid',now()),
 ('10000000-0000-4000-8000-000000000005','manager-a@example.invalid',now());
insert into public.profiles(id,display_name) values
 ('10000000-0000-4000-8000-000000000001','Test'),
 ('10000000-0000-4000-8000-000000000002','Test'),
 ('10000000-0000-4000-8000-000000000003','Test'),
 ('10000000-0000-4000-8000-000000000004','Test'),
 ('10000000-0000-4000-8000-000000000005','Test');
insert into public.organizations(id,name,slug) values
 ('20000000-0000-4000-8000-000000000001','A','test-a'),
 ('20000000-0000-4000-8000-000000000002','B','test-b');
insert into public.memberships(id,org_id,user_id,role) values
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','admin'),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','employee'),
 ('30000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','employee'),
 ('30000000-0000-4000-8000-000000000004','20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000004','admin'),
 ('30000000-0000-4000-8000-000000000005','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000005','manager');
insert into public.locations(id,org_id,name) values
 ('40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','A'),
 ('40000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','B');
insert into public.floors(id,org_id,location_id,name) values
 ('50000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','A'),
 ('50000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000002','B');
insert into public.floor_geometry_versions(org_id,floor_id,version,walls,openings) values
 ('20000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001',0,'[]','[]'),
 ('20000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000002',0,'[]','[]');
insert into public.spaces(id,org_id,floor_id,name,kind) values
 ('60000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','A','desk'),
 ('60000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000002','B','desk');
insert into public.booking_rules(org_id,max_duration_minutes) values('20000000-0000-4000-8000-000000000001',60);
insert into public.bookings(id,org_id,space_id,user_id,booked_by,starts_at,ends_at) values
 ('70000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001',now()+interval '1 day',now()+interval '1 day 1 hour');
insert into public.blackouts(org_id,space_id,starts_at,ends_at,reason) values
 ('20000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001',now()+interval '2 days',now()+interval '2 days 1 hour','Test');
insert into public.teams(id,org_id,name,manager_id) values
 ('80000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Team','10000000-0000-4000-8000-000000000005');
insert into public.team_members(org_id,team_id,user_id) values
 ('20000000-0000-4000-8000-000000000001','80000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002');

set local role anon;
select throws_ok($$select * from public.floor_geometry_versions$$,'42501',null,'Anonymous users cannot read geometry history');
select throws_ok($$select public.workspace_snapshot('20000000-0000-4000-8000-000000000001')$$,'42501',null,'Anonymous workspace denied');
select throws_ok($$select public.calendar_feed(repeat('0',64))$$,'42501',null,'Unknown calendar bearer denied');
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated","user_metadata":{"role":"admin"}}',true);
select is_empty($$select * from public.floor_geometry_versions$$,'Employees cannot read geometry history, even with forged metadata');
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select is_empty($$select * from public.floor_geometry_versions$$,'Managers cannot read geometry history');
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select results_eq($$select floor_id from public.floor_geometry_versions$$,array['50000000-0000-4000-8000-000000000001'::uuid],'Admin reads only own tenant geometry history');
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select results_eq($$select floor_id from public.floor_geometry_versions$$,array['50000000-0000-4000-8000-000000000002'::uuid],'Another tenant admin reads only their own history');
reset role;
update public.memberships set active=false where user_id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is_empty($$select * from public.floor_geometry_versions$$,'Deactivated admin cannot read geometry history');
reset role;
update public.memberships set active=true where user_id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated","user_metadata":{"role":"admin"}}',true);
select is((select count(*)::integer from public.locations),1,'Only own tenant locations');
select is(public.is_platform_admin(),false,'Editable metadata cannot grant platform privileges');
select throws_ok($$insert into public.platform_admins(user_id) values(auth.uid())$$,'42501',null,'Platform privileges cannot be self-provisioned');
select is_empty($$select * from public.bookings$$,'Employees cannot read colleague booking details');
reset role;
insert into public.bookings(id,org_id,space_id,user_id,booked_by,starts_at,ends_at) values
 ('70000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',now()+interval '1 minute',now()+interval '8 minutes'),
 ('70000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',now()+interval '8 minutes',now()+interval '14 minutes');
set local role authenticated;
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','checkIn','{"bookingId":"70000000-0000-4000-8000-000000000002","spaceId":"60000000-0000-4000-8000-000000000002"}')$$,'42501',null,'Check-in rejects a QR code for another space');
select is((select status from public.bookings where id='70000000-0000-4000-8000-000000000002'),'confirmed','Rejected check-in leaves the booking unchanged');
select lives_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','checkIn','{"bookingId":"70000000-0000-4000-8000-000000000002","spaceId":"60000000-0000-4000-8000-000000000001"}')$$,'Check-in accepts the matching QR space');
select lives_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','checkIn','{"bookingId":"70000000-0000-4000-8000-000000000003"}')$$,'Check-in without a space remains compatible');
select is((select count(*)::integer from public.bookings where id in('70000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000003') and status='checked_in'),2,'Both accepted check-ins update their bookings');
reset role;
update public.bookings set status='cancelled' where id in('70000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000003');
set local role authenticated;
select is(jsonb_array_length(public.get_occupancy('20000000-0000-4000-8000-000000000001',now(),now()+interval '7 days')),1,'Anonymous occupancy available within tenant');
select ok(not ((public.get_occupancy('20000000-0000-4000-8000-000000000001',now(),now()+interval '7 days')->0->>'userId') is not null),'Occupancy never exposes another user ID');
select throws_ok($$select public.workspace_snapshot('20000000-0000-4000-8000-000000000002')$$,'42501',null,'Foreign tenant snapshot denied');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','saveLocation','{"name":"Forged","address":"","timezone":"Europe/Berlin"}')$$,'42501',null,'Metadata admin cannot grant admin rights');
select throws_ok($$insert into public.locations(org_id,name) values('20000000-0000-4000-8000-000000000001','Bypass')$$,'42501',null,'Direct writes denied');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','cancelBooking','{"bookingId":"70000000-0000-4000-8000-000000000001"}')$$,'42501',null,'Colleague cancellation denied');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','book',jsonb_build_object('spaceId','60000000-0000-4000-8000-000000000002','startsAt',now()+interval '3 days','endsAt',now()+interval '3 days 1 hour'))$$,'P0001',null,'Foreign space booking denied');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','book',jsonb_build_object('spaceId','60000000-0000-4000-8000-000000000001','userId','10000000-0000-4000-8000-000000000003','startsAt',now()+interval '3 days','endsAt',now()+interval '3 days 1 hour'))$$,'42501',null,'Forged booking owner denied');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','book',jsonb_build_object('spaceId','60000000-0000-4000-8000-000000000001','startsAt',now()+interval '1 day','endsAt',now()+interval '1 day 1 hour'))$$,'23P01',null,'Exclusion constraint rejects overlapping booking');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','book',jsonb_build_object('spaceId','60000000-0000-4000-8000-000000000001','startsAt',now()+interval '2 days','endsAt',now()+interval '2 days 1 hour'))$$,'P0001',null,'Blackout rejects booking');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','book',jsonb_build_object('spaceId','60000000-0000-4000-8000-000000000001','startsAt',now()+interval '3 days','endsAt',now()+interval '3 days 2 hours'))$$,'P0001',null,'Duration rule rejects booking');
select lives_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','book',jsonb_build_object('spaceId','60000000-0000-4000-8000-000000000001','startsAt',now()+interval '1 day 1 hour','endsAt',now()+interval '1 day 2 hours'))$$,'Adjacent half-open booking succeeds');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','book',jsonb_build_object('bookingId',(select id from public.bookings where user_id=auth.uid() and status='confirmed'),'spaceId','60000000-0000-4000-8000-000000000001','startsAt',now()+interval '1 day','endsAt',now()+interval '1 day 1 hour'))$$,'23P01',null,'Atomic rescheduling rejects collision');
select is((select starts_at from public.bookings where user_id=auth.uid() and status='confirmed'),now()+interval '1 day 1 hour','Failed rescheduling preserves original booking');
insert into calendar_test_token values(public.rotate_calendar_token('20000000-0000-4000-8000-000000000001'));
select is(length((select token from calendar_test_token)),64,'Calendar token issued');
select is(jsonb_array_length(public.calendar_feed((select token from calendar_test_token))),1,'Calendar feed contains only own booking, not colleague booking');
select throws_ok($$select * from public.calendar_feed_tokens$$,'42501',null,'Token hashes not readable through API');
select is(public.rotate_calendar_token('20000000-0000-4000-8000-000000000001',true),null::text,'Revocation emits no replacement token');
select throws_ok($$select public.calendar_feed((select token from calendar_test_token))$$,'42501',null,'Revoked calendar token rejected');
select throws_ok($$select public.accept_invitation(repeat('0',64))$$,'42501',null,'Forged invitation rejected');
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select lives_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','book',jsonb_build_object('spaceId','60000000-0000-4000-8000-000000000001','userId','10000000-0000-4000-8000-000000000002','startsAt',now()+interval '4 days','endsAt',now()+interval '4 days 1 hour'))$$,'Manager can book for team member');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','book',jsonb_build_object('spaceId','60000000-0000-4000-8000-000000000001','userId','10000000-0000-4000-8000-000000000003','startsAt',now()+interval '5 days','endsAt',now()+interval '5 days 1 hour'))$$,'42501',null,'Manager cannot book for unrelated member');
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','saveLocation','{"id":"40000000-0000-4000-8000-000000000002","name":"Overwrite","address":"","timezone":"Europe/Berlin"}')$$,'42501',null,'Admin cannot overwrite another tenant location');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','saveSpace','{"floorId":"50000000-0000-4000-8000-000000000002","name":"Foreign","kind":"desk","capacity":1,"status":"active","polygon":[],"position":{"x":0,"y":0},"amenities":[]}')$$,'23503',null,'Composite foreign key rejects cross-tenant floor');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','saveGeometry','{"floorId":"50000000-0000-4000-8000-000000000001","geometryVersion":0,"walls":[],"openings":[{"id":"90000000-0000-4000-8000-000000000001","wallId":"90000000-0000-4000-8000-000000000002","kind":"door","offsetM":0,"widthM":1,"heightM":2,"sillHeightM":0}]}')$$,'P0001',null,'Direct RPC cannot store opening without wall');
select lives_ok($$insert into storage.objects(bucket_id,name) values('floorplans','20000000-0000-4000-8000-000000000001/50000000-0000-4000-8000-000000000001/a.pdf')$$,'Admin can create an object for their own floor');
with moved as (
  update storage.objects set name='20000000-0000-4000-8000-000000000001/50000000-0000-4000-8000-000000000001/b.pdf'
  where bucket_id='floorplans' and name='20000000-0000-4000-8000-000000000001/50000000-0000-4000-8000-000000000001/a.pdf' returning id
)
select is((select count(*)::integer from moved),1,'Admin can update an object for their own floor');
select lives_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','saveFloor','{"id":"50000000-0000-4000-8000-000000000001","locationId":"40000000-0000-4000-8000-000000000001","name":"A","sortOrder":0,"scaleMPerUnit":2,"floorHeightM":3,"elevationM":0}')$$,'Floor scale change succeeds');
select is((select geometry_version from public.floors where id='50000000-0000-4000-8000-000000000001'),1,'Scale change increments the geometry version');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','saveGeometry','{"floorId":"50000000-0000-4000-8000-000000000001","geometryVersion":0,"walls":[],"openings":[]}')$$,'40001',null,'Stale geometry is rejected after scale change');
select lives_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','saveFloor','{"id":"50000000-0000-4000-8000-000000000001","locationId":"40000000-0000-4000-8000-000000000001","name":"20000000-0000-4000-8000-000000000001/50000000-0000-4000-8000-000000000001/fake.pdf","sortOrder":1,"scaleMPerUnit":2,"floorHeightM":3,"elevationM":2}')$$,'Non-geometry floor changes succeed');
select is((select geometry_version from public.floors where id='50000000-0000-4000-8000-000000000001'),1,'Unchanged scale and height leave the geometry version unchanged');
select throws_ok($$insert into storage.objects(bucket_id,name) values('floorplans','20000000-0000-4000-8000-000000000002/50000000-0000-4000-8000-000000000002/foreign.pdf')$$,'42501',null,'A floor name resembling a path cannot authorize another tenant upload');
select throws_ok($$update storage.objects set name='20000000-0000-4000-8000-000000000002/50000000-0000-4000-8000-000000000002/foreign.pdf' where bucket_id='floorplans' and name='20000000-0000-4000-8000-000000000001/50000000-0000-4000-8000-000000000001/b.pdf'$$,'42501',null,'Admin cannot move an object into another tenant floor');
select lives_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','saveFloor','{"id":"50000000-0000-4000-8000-000000000001","locationId":"40000000-0000-4000-8000-000000000001","name":"A","sortOrder":0,"scaleMPerUnit":2,"floorHeightM":4,"elevationM":0}')$$,'Floor height change succeeds');
select is((select geometry_version from public.floors where id='50000000-0000-4000-8000-000000000001'),2,'Height change increments the geometry version');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','saveGeometry','{"floorId":"50000000-0000-4000-8000-000000000001","geometryVersion":1,"walls":[],"openings":[]}')$$,'40001',null,'Stale geometry is rejected after height change');
select lives_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','saveFloor','{"id":"50000000-0000-4000-8000-000000000001","locationId":"40000000-0000-4000-8000-000000000001","name":"A","sortOrder":0,"scaleMPerUnit":3,"floorHeightM":5,"elevationM":0}')$$,'Changing scale and height together succeeds');
select is((select geometry_version from public.floors where id='50000000-0000-4000-8000-000000000001'),3,'Changing both geometry settings increments the version only once');
select lives_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','saveGeometry','{"floorId":"50000000-0000-4000-8000-000000000001","geometryVersion":3,"walls":[],"openings":[]}')$$,'Current geometry version can be saved');
select is((select geometry_version from public.floors where id='50000000-0000-4000-8000-000000000001'),4,'Successful geometry save increments the version');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','updateMember','{"membershipId":"30000000-0000-4000-8000-000000000001","role":"employee","active":true}')$$,'42501',null,'Own and last admin demotion denied');
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','saveBlackout',jsonb_build_object('spaceId','60000000-0000-4000-8000-000000000001','startsAt',now()+interval '1 day','endsAt',now()+interval '1 day 1 hour','reason','Conflict'))$$,'P0001',null,'Blackout cannot invalidate existing booking');
reset role;
update public.memberships set active=false where user_id='10000000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select public.workspace_action('20000000-0000-4000-8000-000000000001','book',jsonb_build_object('spaceId','60000000-0000-4000-8000-000000000001','startsAt',now()+interval '6 days','endsAt',now()+interval '6 days 1 hour'))$$,'42501',null,'Deactivation takes effect without JWT refresh');
reset role;
select * from finish();
rollback;
