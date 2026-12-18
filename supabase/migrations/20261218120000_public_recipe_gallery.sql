-- Public recipe gallery: signed-in users publish pipeline recipes; anyone signed in can
-- browse, star, and fork them. Star counts are maintained by a trigger and cannot be
-- written by clients (column-level grants below).

create table if not exists public.public_recipes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  author_name text not null default 'Anonymous' check (char_length(author_name) between 1 and 60),
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  steps jsonb not null check (
    jsonb_typeof(steps) = 'array'
    and jsonb_array_length(steps) between 1 and 100
    and pg_column_size(steps) <= 65536
  ),
  tags text[] not null default '{}' check (coalesce(array_length(tags, 1), 0) <= 8),
  mode text not null default 'classical' check (mode in ('classical', 'ml')),
  star_count integer not null default 0 check (star_count >= 0),
  fork_of uuid references public.public_recipes(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists public_recipes_created_idx on public.public_recipes(created_at desc);
create index if not exists public_recipes_stars_idx on public.public_recipes(star_count desc, created_at desc);
create index if not exists public_recipes_owner_idx on public.public_recipes(owner_id);

alter table public.public_recipes enable row level security;

drop policy if exists "Signed-in users read public recipes" on public.public_recipes;
create policy "Signed-in users read public recipes"
  on public.public_recipes for select
  to authenticated
  using (true);

drop policy if exists "Users publish own recipes" on public.public_recipes;
create policy "Users publish own recipes"
  on public.public_recipes for insert
  to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "Users update own recipes" on public.public_recipes;
create policy "Users update own recipes"
  on public.public_recipes for update
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "Users delete own recipes" on public.public_recipes;
create policy "Users delete own recipes"
  on public.public_recipes for delete
  to authenticated
  using (owner_id = auth.uid());

-- Clients may only write content columns; owner_id comes from the default, star_count from the trigger.
revoke all on public.public_recipes from anon, authenticated;
grant select, delete on public.public_recipes to authenticated;
grant insert (author_name, name, description, steps, tags, mode, fork_of) on public.public_recipes to authenticated;
grant update (author_name, name, description, steps, tags, mode, updated_at) on public.public_recipes to authenticated;

create table if not exists public.recipe_stars (
  recipe_id uuid not null references public.public_recipes(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (recipe_id, user_id)
);

create index if not exists recipe_stars_user_idx on public.recipe_stars(user_id);
alter table public.recipe_stars enable row level security;

drop policy if exists "Users read own stars" on public.recipe_stars;
create policy "Users read own stars"
  on public.recipe_stars for select
  to authenticated
  using (user_id = auth.uid());

revoke all on public.recipe_stars from anon, authenticated;
grant select on public.recipe_stars to authenticated;

create or replace function public.sync_recipe_star_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.public_recipes set star_count = star_count + 1 where id = new.recipe_id;
  elsif tg_op = 'DELETE' then
    update public.public_recipes set star_count = greatest(0, star_count - 1) where id = old.recipe_id;
  end if;
  return null;
end;
$$;

drop trigger if exists recipe_stars_sync on public.recipe_stars;
create trigger recipe_stars_sync
  after insert or delete on public.recipe_stars
  for each row execute function public.sync_recipe_star_count();

-- Star / unstar atomically; returns the new state so the UI does not need a second query.
create or replace function public.toggle_recipe_star(p_recipe_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_starred boolean;
  v_count integer;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.public_recipes where id = p_recipe_id) then
    raise exception 'recipe not found' using errcode = 'P0002';
  end if;
  delete from public.recipe_stars where recipe_id = p_recipe_id and user_id = v_user;
  if found then
    v_starred := false;
  else
    insert into public.recipe_stars (recipe_id, user_id) values (p_recipe_id, v_user);
    v_starred := true;
  end if;
  select star_count into v_count from public.public_recipes where id = p_recipe_id;
  return jsonb_build_object('starred', v_starred, 'star_count', v_count);
end;
$$;

revoke all on function public.toggle_recipe_star(uuid) from public, anon;
grant execute on function public.toggle_recipe_star(uuid) to authenticated;
revoke all on function public.sync_recipe_star_count() from public, anon, authenticated;
