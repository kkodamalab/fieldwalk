begin;
create table public.field_projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  owner uuid not null references auth.users(id),
  code uuid not null unique default gen_random_uuid()
);
create table public.field_members (
  project_id uuid references public.field_projects(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  role text not null check (role in ('pending','viewer','editor','admin')),
  label text not null default '',
  color text not null default '#087c69' check (color ~ '^#[0-9a-fA-F]{6}$'),
  primary key(project_id,user_id)
);
create table public.field_records (
  id uuid primary key,
  project_id uuid not null references public.field_projects(id) on delete cascade,
  owner uuid not null references auth.users(id),
  published boolean not null default false,
  payload jsonb not null check (jsonb_typeof(payload)='object')
);
create index field_records_project on public.field_records(project_id);
alter table public.field_projects enable row level security;
alter table public.field_members enable row level security;
alter table public.field_records enable row level security;

create function public.field_role(p uuid) returns text
language sql stable security definer set search_path='' as $$
  select role from public.field_members where project_id=p and user_id=auth.uid()
$$;
revoke execute on function public.field_role(uuid) from public,anon;
grant execute on function public.field_role(uuid) to authenticated;
revoke all on public.field_projects,public.field_members,public.field_records from anon,authenticated;
grant select(id,name,owner) on public.field_projects to authenticated;
grant select on public.field_members to authenticated;
grant select,insert,delete on public.field_records to authenticated;
grant update(payload,published) on public.field_records to authenticated;
create policy project_read on public.field_projects for select to authenticated
using (public.field_role(id) in ('viewer','editor','admin'));
create policy member_read on public.field_members for select to authenticated
using (user_id=auth.uid() or public.field_role(project_id)='admin' or
  (role <> 'pending' and public.field_role(project_id) in ('viewer','editor')));
create policy record_read on public.field_records for select to authenticated
using ((published and public.field_role(project_id) in ('viewer','editor','admin')) or
  (owner=auth.uid() and public.field_role(project_id)='editor') or public.field_role(project_id)='admin');
create policy record_write on public.field_records for insert to authenticated
with check (owner=auth.uid() and public.field_role(project_id) in ('editor','admin'));
create policy record_update on public.field_records for update to authenticated
using (public.field_role(project_id)='admin' or (owner=auth.uid() and public.field_role(project_id)='editor'))
with check (public.field_role(project_id)='admin' or (owner=auth.uid() and public.field_role(project_id)='editor'));
create policy record_delete on public.field_records for delete to authenticated
using (public.field_role(project_id)='admin' or (owner=auth.uid() and public.field_role(project_id)='editor'));

create function public.field_create(p_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare p uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  insert into public.field_projects(name,owner) values (trim(p_name),auth.uid()) returning id into p;
  insert into public.field_members(project_id,user_id,role) values(p,auth.uid(),'admin');
  return p;
end $$;
create function public.field_code(p_id uuid,p_rotate boolean default false) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if public.field_role(p_id) is distinct from 'admin' then raise exception 'Admin required'; end if;
  if p_rotate then update public.field_projects set code=gen_random_uuid() where id=p_id; end if;
  select code into result from public.field_projects where id=p_id;
  return result;
end $$;
create function public.field_join(p_code uuid,p_label text) returns void
language plpgsql security definer set search_path='' as $$
declare p uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select id into p from public.field_projects where code=p_code;
  if p is null then raise exception 'Invalid invitation'; end if;
  insert into public.field_members(project_id,user_id,role,label)
    values(p,auth.uid(),'pending',left(trim(coalesce(p_label,'')),100)) on conflict do nothing;
end $$;
create function public.field_member(p_id uuid,p_user uuid,p_role text,p_color text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if public.field_role(p_id) is distinct from 'admin' then raise exception 'Admin required'; end if;
  if exists(select 1 from public.field_projects where id=p_id and owner=p_user) and p_role is distinct from 'admin'
    then raise exception 'Project owner cannot be removed'; end if;
  if p_role='remove' then delete from public.field_members where project_id=p_id and user_id=p_user;
  else update public.field_members set role=p_role,color=p_color where project_id=p_id and user_id=p_user;
  end if;
end $$;
revoke execute on function public.field_create(text),public.field_code(uuid,boolean),public.field_join(uuid,text),public.field_member(uuid,uuid,text,text) from public,anon;
grant execute on function public.field_create(text),public.field_code(uuid,boolean),public.field_join(uuid,text),public.field_member(uuid,uuid,text,text) to authenticated;

insert into storage.buckets(id,name,public) values ('fieldwalk','fieldwalk',false)
on conflict(id) do update set public=false;
create function public.field_object_allowed(path text,write_access boolean) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.field_records r
    where r.project_id::text=split_part(path,'/',1) and r.id::text=split_part(path,'/',2)
      and (case when write_access
        then public.field_role(r.project_id)='admin' or (r.owner=auth.uid() and public.field_role(r.project_id)='editor')
        else (r.published and public.field_role(r.project_id) in ('viewer','editor','admin'))
          or public.field_role(r.project_id)='admin' or (r.owner=auth.uid() and public.field_role(r.project_id)='editor') end)
  )
$$;
revoke execute on function public.field_object_allowed(text,boolean) from public,anon;
grant execute on function public.field_object_allowed(text,boolean) to authenticated;
create policy fieldwalk_read on storage.objects for select to authenticated
using (bucket_id='fieldwalk' and public.field_object_allowed(name,false));
create policy fieldwalk_write on storage.objects for insert to authenticated
with check (bucket_id='fieldwalk' and public.field_object_allowed(name,true));
create policy fieldwalk_delete on storage.objects for delete to authenticated
using (bucket_id='fieldwalk' and public.field_object_allowed(name,true));
commit;
