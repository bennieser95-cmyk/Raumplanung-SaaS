-- Run only against a fresh, isolated development database.
begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select plan(34);

insert into auth.users(id,email,email_confirmed_at) values
 ('11000000-0000-4000-8000-000000000001','transfer-admin@example.invalid',now()),
 ('11000000-0000-4000-8000-000000000002','transfer-manager@example.invalid',now()),
 ('11000000-0000-4000-8000-000000000003','transfer-a@example.invalid',now()),
 ('11000000-0000-4000-8000-000000000004','transfer-b@example.invalid',now()),
 ('11000000-0000-4000-8000-000000000005','transfer-outside@example.invalid',now()),
 ('11000000-0000-4000-8000-000000000006','transfer-inactive@example.invalid',now()),
 ('11000000-0000-4000-8000-000000000007','transfer-foreign@example.invalid',now());
insert into public.profiles(id,display_name)
select id,'Transfer test' from auth.users where id::text like '11000000-0000-4000-8000-%';
insert into public.organizations(id,name,slug) values
 ('21000000-0000-4000-8000-000000000001','Transfer','transfer-test'),
 ('21000000-0000-4000-8000-000000000002','Foreign','transfer-foreign');
insert into public.memberships(org_id,user_id,role,active) values
 ('21000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000001','admin',true),
 ('21000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000002','manager',true),
 ('21000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000003','employee',true),
 ('21000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000004','employee',true),
 ('21000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000005','employee',true),
 ('21000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000006','employee',false),
 ('21000000-0000-4000-8000-000000000002','11000000-0000-4000-8000-000000000007','admin',true);
insert into public.locations(id,org_id,name,timezone) values
 ('41000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-000000000001','Transfer','UTC');
insert into public.floors(id,org_id,location_id,name) values
 ('51000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-000000000001','41000000-0000-4000-8000-000000000001','Floor');
insert into public.zones(id,org_id,floor_id,name) values
 ('61000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-000000000001','51000000-0000-4000-8000-000000000001','Team area');
insert into public.spaces(id,org_id,floor_id,zone_id,name,kind) values
 ('62000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-000000000001','51000000-0000-4000-8000-000000000001',null,'Desk','desk'),
 ('62000000-0000-4000-8000-000000000002','21000000-0000-4000-8000-000000000001','51000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000001','Team desk','desk');
insert into public.teams(id,org_id,name,manager_id) values
 ('81000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-000000000001','Managed','11000000-0000-4000-8000-000000000002'),
 ('81000000-0000-4000-8000-000000000002','21000000-0000-4000-8000-000000000001','Area',null);
insert into public.team_members(org_id,team_id,user_id) values
 ('21000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000003'),
 ('21000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000004'),
 ('21000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000002','11000000-0000-4000-8000-000000000003');
insert into public.team_areas(org_id,team_id,zone_id) values
 ('21000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000002','61000000-0000-4000-8000-000000000001');
insert into public.bookings(id,org_id,space_id,user_id,booked_by,starts_at,ends_at)
select ('71000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 '21000000-0000-4000-8000-000000000001','62000000-0000-4000-8000-000000000001',
 case when n=3 then '11000000-0000-4000-8000-000000000005'::uuid else '11000000-0000-4000-8000-000000000003'::uuid end,
 '11000000-0000-4000-8000-000000000001',now()+make_interval(days=>n+9),now()+make_interval(days=>n+9,mins=>30)
from generate_series(1,8) n;
insert into public.blackouts(org_id,location_id,starts_at,ends_at,reason) values
 ('21000000-0000-4000-8000-000000000001','41000000-0000-4000-8000-000000000001',now()+interval '25 days',now()+interval '25 days 1 hour','Test');
create function pg_temp.transfer(p_booking uuid,p_owner uuid,p_day integer,p_space uuid default '62000000-0000-4000-8000-000000000001') returns jsonb
language sql as $$
 select public.workspace_action('21000000-0000-4000-8000-000000000001','book',jsonb_strip_nulls(jsonb_build_object(
 'bookingId',p_booking,'userId',p_owner,'spaceId',p_space,'startsAt',now()+make_interval(days=>p_day),
 'endsAt',now()+make_interval(days=>p_day,mins=>30),'title','Changed')))
$$;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select lives_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000001','11000000-0000-4000-8000-000000000004',10)$$,'Manager transfers between managed members');
select is((select user_id from public.bookings where id='71000000-0000-4000-8000-000000000001'),'11000000-0000-4000-8000-000000000004'::uuid,'Transfer updates owner');
select is((select booked_by from public.bookings where id='71000000-0000-4000-8000-000000000001'),'11000000-0000-4000-8000-000000000001'::uuid,'Original booker preserved');
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000002','11000000-0000-4000-8000-000000000005',11)$$,'42501',null,'Manager cannot transfer to unrelated member');
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000003','11000000-0000-4000-8000-000000000004',12)$$,'42501',null,'Manager cannot transfer unrelated source booking');
select lives_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000007','11000000-0000-4000-8000-000000000002',16)$$,'Manager can transfer managed booking to self');
select lives_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000007','11000000-0000-4000-8000-000000000004',16)$$,'Manager can transfer own booking to managed member');
select is((select user_id from public.bookings where id='71000000-0000-4000-8000-000000000002'),'11000000-0000-4000-8000-000000000003'::uuid,'Denied transfer preserves owner');
select throws_ok($$update public.bookings set user_id='11000000-0000-4000-8000-000000000004' where id='71000000-0000-4000-8000-000000000002'$$,'42501',null,'Direct writes remain denied');

select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select is_empty($$select id from public.bookings where id='71000000-0000-4000-8000-000000000001'$$,'Old owner loses read access');
select is((select count(*)::integer from public.notifications where title='Buchung übertragen'),2,'Old owner is notified for each transfer');
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000002','11000000-0000-4000-8000-000000000004',11)$$,'42501',null,'Employee cannot transfer own booking');
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000003','11000000-0000-4000-8000-000000000003',12)$$,'42501',null,'Employee cannot take another member booking');
select lives_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000002',null,11)$$,'Employee can still edit own booking without target');
select is((select user_id from public.bookings where id='71000000-0000-4000-8000-000000000002'),'11000000-0000-4000-8000-000000000003'::uuid,'Omitted target preserves owner');

select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select is((select count(*)::integer from public.bookings where id='71000000-0000-4000-8000-000000000001'),1,'New owner can read booking');
select is((select count(*)::integer from public.notifications where title='Buchung bestätigt'),2,'New owner is notified');
select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select lives_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000003','11000000-0000-4000-8000-000000000004',12)$$,'Admin transfers unrelated member booking');
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000004','11000000-0000-4000-8000-000000000006',13)$$,'P0001',null,'Inactive target rejected');
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000004','11000000-0000-4000-8000-000000000007',13)$$,'P0001',null,'Foreign tenant target rejected');
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000004','11000000-0000-4000-8000-000000000099',13)$$,'P0001',null,'Unknown target rejected');
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000004','11000000-0000-4000-8000-000000000004',10)$$,'23P01',null,'Conflicting space rejects transfer');
select is((select user_id from public.bookings where id='71000000-0000-4000-8000-000000000004'),'11000000-0000-4000-8000-000000000003'::uuid,'Conflict rolls back owner change');
select is((select starts_at from public.bookings where id='71000000-0000-4000-8000-000000000004'),now()+interval '13 days','Conflict rolls back time change');
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000004','11000000-0000-4000-8000-000000000004',13,'62000000-0000-4000-8000-000000000002')$$,'P0001',null,'Target team-area eligibility checked');
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000004','11000000-0000-4000-8000-000000000004',25)$$,'P0001',null,'Location blackout rejects transfer');
reset role;
insert into public.booking_rules(org_id,location_id,max_active_per_user) values
 ('21000000-0000-4000-8000-000000000001','41000000-0000-4000-8000-000000000001',1);
set local role authenticated;
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000004','11000000-0000-4000-8000-000000000004',13)$$,'P0001',null,'Target active-booking limit checked');
reset role;
delete from public.booking_rules where org_id='21000000-0000-4000-8000-000000000001';
update public.bookings set status='checked_in' where id='71000000-0000-4000-8000-000000000005';
update public.bookings set starts_at=now()-interval '30 minutes',ends_at=now()+interval '30 minutes' where id='71000000-0000-4000-8000-000000000006';
update public.bookings set status='cancelled' where id='71000000-0000-4000-8000-000000000008';
set local role authenticated;
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000005','11000000-0000-4000-8000-000000000004',14)$$,'42501',null,'Checked-in booking cannot be transferred');
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000006','11000000-0000-4000-8000-000000000004',15)$$,'42501',null,'Started booking cannot be transferred');
select throws_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000008','11000000-0000-4000-8000-000000000004',17)$$,'42501',null,'Cancelled booking cannot be transferred');
select is((select user_id from public.bookings where id='71000000-0000-4000-8000-000000000004'),'11000000-0000-4000-8000-000000000003'::uuid,'Failed eligibility checks preserve owner');
select lives_ok($$select pg_temp.transfer('71000000-0000-4000-8000-000000000007',null,16)$$,'Admin edit without target preserves owner');
reset role;
select is((select count(*)::integer from public.notifications where org_id='21000000-0000-4000-8000-000000000001' and user_id='11000000-0000-4000-8000-000000000003' and title='Buchung übertragen'),2,'Rejected transfers add no old-owner notifications');
select is((select count(*)::integer from public.audit_log where org_id='21000000-0000-4000-8000-000000000001' and entity_id='71000000-0000-4000-8000-000000000004'),0,'Rejected transfers add no audit entry');
select * from finish();
rollback;
