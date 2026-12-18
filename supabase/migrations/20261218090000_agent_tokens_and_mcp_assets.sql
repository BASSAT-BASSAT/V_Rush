-- Scoped personal agent tokens, audit/quota accounting, and private MCP media handles.

create table if not exists public.agent_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  prefix text not null unique,
  token_hash text not null unique,
  scopes text[] not null default '{}',
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists agent_tokens_user_id_idx on public.agent_tokens(user_id);
create index if not exists agent_tokens_hash_active_idx
  on public.agent_tokens(token_hash) where revoked_at is null;

alter table public.agent_tokens enable row level security;
drop policy if exists "Users read own agent tokens" on public.agent_tokens;
create policy "Users read own agent tokens"
  on public.agent_tokens for select
  using (auth.uid() = user_id);

create table if not exists public.agent_audit_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  token_id uuid references public.agent_tokens(id) on delete set null,
  action text not null,
  scope text,
  resource_id text,
  status text not null check (status in ('allowed', 'denied', 'error')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists agent_audit_logs_user_created_idx
  on public.agent_audit_logs(user_id, created_at desc);
alter table public.agent_audit_logs enable row level security;
drop policy if exists "Users read own agent audit logs" on public.agent_audit_logs;
create policy "Users read own agent audit logs"
  on public.agent_audit_logs for select
  using (auth.uid() = user_id);

create table if not exists public.agent_daily_quotas (
  user_id uuid not null references auth.users(id) on delete cascade,
  quota_date date not null default current_date,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (user_id, quota_date)
);
alter table public.agent_daily_quotas enable row level security;

create or replace function public.consume_agent_quota(
  p_user_id uuid,
  p_limit integer default 1000
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare next_count integer;
begin
  insert into public.agent_daily_quotas(user_id, quota_date, request_count)
  values (p_user_id, current_date, 1)
  on conflict (user_id, quota_date) do update
    set request_count = public.agent_daily_quotas.request_count + 1
    where public.agent_daily_quotas.request_count < p_limit
  returning request_count into next_count;
  if next_count is null then
    raise exception 'agent daily quota exceeded' using errcode = 'P0001';
  end if;
  return next_count;
end;
$$;
revoke all on function public.consume_agent_quota(uuid, integer) from public, anon, authenticated;

create table if not exists public.mcp_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0),
  width integer,
  height integer,
  sha256 text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists mcp_assets_user_expiry_idx
  on public.mcp_assets(user_id, expires_at);
alter table public.mcp_assets enable row level security;
drop policy if exists "Users read own MCP assets" on public.mcp_assets;
create policy "Users read own MCP assets"
  on public.mcp_assets for select
  using (auth.uid() = user_id);

create table if not exists public.agent_annotation_projects (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  project jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.agent_annotation_projects enable row level security;
drop policy if exists "Users manage own agent annotation projects"
  on public.agent_annotation_projects;
create policy "Users manage own agent annotation projects"
  on public.agent_annotation_projects for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'mcp-assets',
  'mcp-assets',
  false,
  20971520,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users read own MCP storage objects" on storage.objects;
create policy "Users read own MCP storage objects"
  on storage.objects for select
  using (
    bucket_id = 'mcp-assets'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
