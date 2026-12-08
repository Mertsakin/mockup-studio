/* The nightly clean-up (services/cleanup/): projects that have been in the trash longer than the given time go for
   good (their R2 files first, then the row; project_media goes with it by cascade), then media no project uses
   (orphan_media / forget_media, 20261018120000_accounts.sql). Service role only, like those two. */
create function public.purgeable_projects(p_older_than interval default '30 days')
returns table (id uuid, owner uuid) language sql security definer set search_path = '' as $$
  select p.id, p.owner from public.projects p
  where p.deleted_at is not null and p.deleted_at < now() - p_older_than;
$$;
create function public.purge_project(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.projects where id = p_id and deleted_at is not null;
$$;
revoke execute on function public.purgeable_projects, public.purge_project from public, anon, authenticated;
