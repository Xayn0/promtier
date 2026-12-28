-- Promtier 2.0 schema: developer profiles, hashed API keys, persistent multi-turn
-- conversations, and request usage logs.
--
-- Security model:
-- - Row Level Security (RLS) is enabled on every table so direct user-JWT access can
--   only see/manage rows belonging to auth.uid().
-- - The FastAPI backend connects via HTTPS PostgREST with the service_role key
--   (never exposed to browsers) AND still filters every query by owner_id.
-- - Transactional RPC functions are executable ONLY by service_role.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Helper trigger for updated_at
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Developer guideline profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  description text not null default '' check (char_length(description) <= 500),
  guideline text not null check (char_length(guideline) between 1 and 32000),
  output_mode text not null default 'instruction'
    check (output_mode in ('instruction', 'structured_prompt')),
  language_mode text not null default 'preserve'
    check (language_mode in ('preserve', 'english', 'guideline')),
  default_tier text not null default 'balanced'
    check (default_tier in ('fast', 'balanced', 'quality')),
  max_context_tokens integer not null default 128000
    check (max_context_tokens between 4000 and 1000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists profiles_owner_updated_idx
  on public.profiles (owner_id, updated_at desc);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;

create policy profiles_owner_select on public.profiles
  for select using (auth.uid() = owner_id);
create policy profiles_owner_insert on public.profiles
  for insert with check (auth.uid() = owner_id);
create policy profiles_owner_update on public.profiles
  for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy profiles_owner_delete on public.profiles
  for delete using (auth.uid() = owner_id);

-- ---------------------------------------------------------------------------
-- 2. Hashed developer API keys (raw key is returned once and never stored)
-- ---------------------------------------------------------------------------
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  profile_id uuid null references public.profiles(id) on delete set null,
  name text not null check (char_length(name) between 1 and 100),
  key_prefix text not null check (char_length(key_prefix) between 8 and 32),
  key_hash text not null unique check (char_length(key_hash) = 64),
  rate_limit_per_minute integer not null default 60
    check (rate_limit_per_minute between 1 and 10000),
  last_used_at timestamptz null,
  revoked_at timestamptz null,
  created_at timestamptz not null default now()
);

create index if not exists api_keys_owner_created_idx
  on public.api_keys (owner_id, created_at desc);
create index if not exists api_keys_active_hash_idx
  on public.api_keys (key_hash) where revoked_at is null;

alter table public.api_keys enable row level security;

create policy api_keys_owner_select on public.api_keys
  for select using (auth.uid() = owner_id);
create policy api_keys_owner_insert on public.api_keys
  for insert with check (
    auth.uid() = owner_id
    and (
      profile_id is null
      or exists (
        select 1 from public.profiles p
        where p.id = profile_id and p.owner_id = auth.uid()
      )
    )
  );
create policy api_keys_owner_update on public.api_keys
  for update using (auth.uid() = owner_id) with check (
    auth.uid() = owner_id
    and (
      profile_id is null
      or exists (
        select 1 from public.profiles p
        where p.id = profile_id and p.owner_id = auth.uid()
      )
    )
  );
create policy api_keys_owner_delete on public.api_keys
  for delete using (auth.uid() = owner_id);

-- Deleting a profile must revoke any API keys pinned to it so they never widen to account-wide scope.
create or replace function public.revoke_pinned_api_keys_on_profile_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.api_keys
  set revoked_at = coalesce(revoked_at, now())
  where profile_id = old.id;
  return old;
end;
$$;

drop trigger if exists profiles_revoke_pinned_api_keys on public.profiles;
create trigger profiles_revoke_pinned_api_keys
  before delete on public.profiles
  for each row execute function public.revoke_pinned_api_keys_on_profile_delete();

-- ---------------------------------------------------------------------------
-- 3. Persistent multi-turn conversations
-- ---------------------------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  external_id text null
    check (external_id is null or char_length(external_id) between 1 and 200),
  title text null check (title is null or char_length(title) <= 200),
  summary text null,
  summary_through_seq integer not null default 0 check (summary_through_seq >= 0),
  turn_count integer not null default 0 check (turn_count >= 0),
  message_count integer not null default 0 check (message_count >= 0),
  total_tokens_est integer not null default 0 check (total_tokens_est >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists conversations_owner_profile_external_uidx
  on public.conversations (owner_id, profile_id, external_id)
  where external_id is not null;

create index if not exists conversations_owner_updated_idx
  on public.conversations (owner_id, updated_at desc);

create index if not exists conversations_owner_profile_updated_idx
  on public.conversations (owner_id, profile_id, updated_at desc);

drop trigger if exists conversations_set_updated_at on public.conversations;
create trigger conversations_set_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

alter table public.conversations enable row level security;

create policy conversations_owner_select on public.conversations
  for select using (auth.uid() = owner_id);
create policy conversations_owner_insert on public.conversations
  for insert with check (
    auth.uid() = owner_id
    and exists (
      select 1 from public.profiles p
      where p.id = profile_id and p.owner_id = auth.uid()
    )
  );
create policy conversations_owner_update on public.conversations
  for update using (auth.uid() = owner_id) with check (
    auth.uid() = owner_id
    and exists (
      select 1 from public.profiles p
      where p.id = profile_id and p.owner_id = auth.uid()
    )
  );
create policy conversations_owner_delete on public.conversations
  for delete using (auth.uid() = owner_id);

-- ---------------------------------------------------------------------------
-- 4. Conversation messages (ordered per conversation by monotonic seq)
-- ---------------------------------------------------------------------------
create table if not exists public.conversation_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  seq integer not null check (seq >= 1),
  role text not null check (role in ('user', 'assistant')),
  raw_content text not null,
  rewritten_content text null,
  context_json jsonb null,
  metadata_json jsonb null,
  token_est integer not null default 0 check (token_est >= 0),
  created_at timestamptz not null default now(),
  unique (conversation_id, seq)
);

create index if not exists conversation_messages_conv_seq_idx
  on public.conversation_messages (conversation_id, seq asc);

alter table public.conversation_messages enable row level security;

create policy conversation_messages_owner_select on public.conversation_messages
  for select using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.owner_id = auth.uid()
    )
  );
create policy conversation_messages_owner_insert on public.conversation_messages
  for insert with check (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.owner_id = auth.uid()
    )
  );
create policy conversation_messages_owner_delete on public.conversation_messages
  for delete using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.owner_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- 5. API usage / audit logs (never stores raw user prompts or API keys)
-- ---------------------------------------------------------------------------
create table if not exists public.api_usage_logs (
  request_id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  api_key_id uuid null references public.api_keys(id) on delete set null,
  profile_id uuid null references public.profiles(id) on delete set null,
  conversation_id uuid null references public.conversations(id) on delete set null,
  endpoint text not null,
  tier text null,
  provider text null,
  model text null,
  prompt_tokens integer null,
  completion_tokens integer null,
  latency_ms integer not null default 0,
  status_code integer not null,
  error_code text null,
  created_at timestamptz not null default now()
);

create index if not exists api_usage_logs_owner_created_idx
  on public.api_usage_logs (owner_id, created_at desc);

alter table public.api_usage_logs enable row level security;

create policy api_usage_logs_owner_select on public.api_usage_logs
  for select using (auth.uid() = owner_id);

-- ---------------------------------------------------------------------------
-- Transactional RPC functions (service_role ONLY)
-- ---------------------------------------------------------------------------

-- Atomically append one or more messages to an owned conversation.
create or replace function public.append_conversation_messages(
  p_conversation_id uuid,
  p_owner_id uuid,
  p_messages jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conv public.conversations%rowtype;
  v_next_seq integer;
  v_item jsonb;
  v_row public.conversation_messages%rowtype;
  v_inserted jsonb := '[]'::jsonb;
  v_added_user integer := 0;
  v_added_msgs integer := 0;
  v_added_tokens integer := 0;
  v_role text;
  v_tok integer;
begin
  if jsonb_typeof(p_messages) <> 'array' then
    raise exception 'p_messages must be a JSON array';
  end if;

  select * into v_conv
  from public.conversations
  where id = p_conversation_id and owner_id = p_owner_id
  for update;

  if not found then
    return null;
  end if;

  select coalesce(max(seq), 0) + 1 into v_next_seq
  from public.conversation_messages
  where conversation_id = p_conversation_id;

  for v_item in select value from jsonb_array_elements(p_messages)
  loop
    v_role := v_item->>'role';
    v_tok := greatest(0, coalesce((v_item->>'token_est')::integer, 0));

    insert into public.conversation_messages (
      conversation_id,
      seq,
      role,
      raw_content,
      rewritten_content,
      context_json,
      metadata_json,
      token_est
    )
    values (
      p_conversation_id,
      v_next_seq,
      v_role,
      coalesce(v_item->>'raw_content', ''),
      nullif(v_item->>'rewritten_content', ''),
      case when jsonb_typeof(v_item->'context_json') = 'object' then v_item->'context_json' else null end,
      case when jsonb_typeof(v_item->'metadata_json') = 'object' then v_item->'metadata_json' else null end,
      v_tok
    )
    returning * into v_row;

    v_inserted := v_inserted || jsonb_build_array(to_jsonb(v_row));
    v_next_seq := v_next_seq + 1;
    v_added_msgs := v_added_msgs + 1;
    v_added_tokens := v_added_tokens + v_tok;
    if v_role = 'user' then
      v_added_user := v_added_user + 1;
    end if;
  end loop;

  update public.conversations
  set
    turn_count = turn_count + v_added_user,
    message_count = message_count + v_added_msgs,
    total_tokens_est = total_tokens_est + v_added_tokens,
    updated_at = now()
  where id = p_conversation_id
  returning * into v_conv;

  return jsonb_build_object(
    'conversation', to_jsonb(v_conv),
    'messages', v_inserted
  );
end;
$$;

-- Atomically clear all messages and rolling summary from an owned conversation.
create or replace function public.reset_conversation_messages(
  p_conversation_id uuid,
  p_owner_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform 1
  from public.conversations
  where id = p_conversation_id and owner_id = p_owner_id
  for update;

  if not found then
    return false;
  end if;

  delete from public.conversation_messages
  where conversation_id = p_conversation_id;

  update public.conversations
  set
    summary = null,
    summary_through_seq = 0,
    turn_count = 0,
    message_count = 0,
    total_tokens_est = 0,
    updated_at = now()
  where id = p_conversation_id;

  return true;
end;
$$;

-- Monotonically advance a conversation's rolling compaction summary.
create or replace function public.update_conversation_summary(
  p_conversation_id uuid,
  p_owner_id uuid,
  p_summary text,
  p_summary_through_seq integer
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform 1
  from public.conversations
  where id = p_conversation_id and owner_id = p_owner_id
  for update;

  if not found then
    return false;
  end if;

  update public.conversations
  set
    summary = p_summary,
    summary_through_seq = p_summary_through_seq,
    updated_at = now()
  where id = p_conversation_id
    and p_summary_through_seq > summary_through_seq;

  return true;
end;
$$;

-- Atomically revoke an existing API key and insert its replacement.
create or replace function public.rotate_api_key(
  p_key_id uuid,
  p_owner_id uuid,
  p_new_prefix text,
  p_new_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old public.api_keys%rowtype;
  v_new public.api_keys%rowtype;
begin
  select * into v_old
  from public.api_keys
  where id = p_key_id and owner_id = p_owner_id and revoked_at is null
  for update;

  if not found then
    return null;
  end if;

  update public.api_keys
  set revoked_at = now()
  where id = p_key_id;

  insert into public.api_keys (
    owner_id,
    profile_id,
    name,
    key_prefix,
    key_hash,
    rate_limit_per_minute
  )
  values (
    v_old.owner_id,
    v_old.profile_id,
    v_old.name,
    p_new_prefix,
    p_new_hash,
    v_old.rate_limit_per_minute
  )
  returning * into v_new;

  return to_jsonb(v_new);
end;
$$;

-- Lock down RPC execution strictly to service_role.
revoke execute on function public.append_conversation_messages(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.append_conversation_messages(uuid, uuid, jsonb) to service_role;

revoke execute on function public.reset_conversation_messages(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reset_conversation_messages(uuid, uuid) to service_role;

revoke execute on function public.update_conversation_summary(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.update_conversation_summary(uuid, uuid, text, integer) to service_role;

revoke execute on function public.rotate_api_key(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.rotate_api_key(uuid, uuid, text, text) to service_role;
