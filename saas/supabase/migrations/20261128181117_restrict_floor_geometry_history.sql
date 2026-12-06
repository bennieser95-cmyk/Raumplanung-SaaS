drop policy member_read on public.floor_geometry_versions;

create policy admin_read on public.floor_geometry_versions
  for select to authenticated
  using ((select private.has_role(org_id, 'admin')));