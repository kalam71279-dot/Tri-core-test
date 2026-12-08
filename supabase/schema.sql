-- Run this once in the Supabase SQL Editor before deploying the application.
create table if not exists public.notebooks (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  document jsonb not null,
  modified_at timestamptz not null default now()
);

create index if not exists notebooks_user_modified_idx
  on public.notebooks (user_id, modified_at desc);

alter table public.notebooks enable row level security;

drop policy if exists "Users can read their own notebooks" on public.notebooks;
drop policy if exists "Users can create their own notebooks" on public.notebooks;
drop policy if exists "Users can update their own notebooks" on public.notebooks;
drop policy if exists "Users can delete their own notebooks" on public.notebooks;

create policy "Users can read their own notebooks"
  on public.notebooks for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can create their own notebooks"
  on public.notebooks for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update their own notebooks"
  on public.notebooks for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own notebooks"
  on public.notebooks for delete
  to authenticated
  using (auth.uid() = user_id);
