-- ПГАС · Общество / ИЛТ
-- Выполни весь файл в Supabase: SQL Editor -> New query -> Run.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  group_name text not null,
  course smallint not null check (course between 1 and 6),
  role text not null default 'student' check (role in ('student','admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null,
  title text not null,
  description text not null default '',
  points numeric(10,2) not null default 0 check (points >= 0),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.achievements enable row level security;

-- Служебная проверка роли администратора без рекурсивного обращения политик RLS.
create or replace function public.is_pgas_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

create policy "profiles_select_own_or_admin" on public.profiles
for select to authenticated
using (id = auth.uid() or public.is_pgas_admin());

create policy "profiles_insert_own" on public.profiles
for insert to authenticated
with check (id = auth.uid() and role = 'student');

create policy "profiles_update_own" on public.profiles
for update to authenticated
using (id = auth.uid())
with check (id = auth.uid() and role = 'student');

create policy "achievements_select_own_or_admin" on public.achievements
for select to authenticated
using (user_id = auth.uid() or public.is_pgas_admin());

create policy "achievements_insert_own" on public.achievements
for insert to authenticated
with check (user_id = auth.uid());

create policy "achievements_delete_own" on public.achievements
for delete to authenticated
using (user_id = auth.uid());

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, group_name, course, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', 'Студент'),
    coalesce(new.raw_user_meta_data ->> 'group_name', 'Не указана'),
    coalesce((new.raw_user_meta_data ->> 'course')::smallint, 1),
    'student'
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- После регистрации администратора найди его UUID в Authentication -> Users
-- и выполни отдельно:
-- update public.profiles set role = 'admin' where id = 'ВСТАВЬ_UUID_АДМИНИСТРАТОРА';
