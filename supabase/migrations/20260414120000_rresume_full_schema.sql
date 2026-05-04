-- rresume — 完整库表（与 AGENTS.md 功能对齐）
-- 在 Supabase SQL Editor 中整文件执行，或使用 CLI: supabase db push
--
-- 文件与文本策略:
--   - 简历/JD/对话附件：原始文件字节存入 bytea（file_bytes）；大文件注意 Postgres/连接超时，建议单文件例如 ≤20MB（按你方基础设施调整）
--   - extracted_text：解析后的纯文本，供检索与作为 AI 上下文（对话侧优先用此字段喂模型）
--   - VIP 展示的脱敏简历：仅存 Markdown 文本（redacted_markdown），由前端做 Markdown 渲染
--
-- 可选 Storage：若仍有个别类型走对象存储，可保留 storage_path 为可空；本库默认以 DB 为主
--
-- 说明:
--   - 排行榜「Top 1%」由定时任务写入 ranking_snapshots.is_top_one_percentile（或仅用 percentile 字段判断）
--   - 分享链接通过 RPC get_share_target 校验 token，避免 anon 扫全表
--   - VIP: subscription_plans.slug = 'vip' + user_subscriptions；脱敏正文见 resume_redacted_exports.redacted_markdown
--   - 普通用户限额: 默认未开放对「他人脱敏简历」的 RLS；若产品上要「非 VIP 每月可看 N 份」，
--     建议在 Edge Function（service_role）中根据 subscription_plans.limits与
--     top_resume_view_events 按月 count 后再返回内容并插入一条 view事件

-- ---------------------------------------------------------------------------
-- 扩展（Supabase 默认已启用 pgcrypto 时 gen_random_uuid 可用；无则取消下一行注释）
-- create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- 枚举类约束（用 TEXT + CHECK，便于以后加值而无需 M个 ALTER TYPE）

-- ---------------------------------------------------------------------------
-- profiles：业务用户档案（与 auth.users 1:1）
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  avatar_url text,
  default_resume_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is '业务用户档案；id 等于 auth.users.id';

-- ---------------------------------------------------------------------------
-- 简历主表（原始文件入库 + 解析文本供 AI）
create table public.resumes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null default '未命名简历',
  file_name text,
  mime_type text,
  file_bytes bytea not null,
  extracted_text text,
  storage_path text,
  is_public_ranking boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint resumes_file_bytes_non_empty check (octet_length(file_bytes) > 0)
);

create index resumes_user_id_idx on public.resumes (user_id);
create index resumes_created_at_idx on public.resumes (created_at desc);

comment on column public.resumes.file_bytes is '用户上传的简历原始文件，存于数据库';
comment on column public.resumes.extracted_text is '从 file_bytes 解析出的纯文本；对话与 AI 上下文应优先使用本字段（解析完成后再开启相关功能）';
comment on column public.resumes.storage_path is '可选：若个别环境仍走对象存储，与 file_bytes 二选一或并存由应用约定';
comment on column public.resumes.is_public_ranking is '用户是否允许简历进入公开展示/排行池（与 ranking_entries 配合）';

-- 多标签（前端/后端等）
create table public.resume_tags (
  id uuid primary key default gen_random_uuid(),
  resume_id uuid not null references public.resumes (id) on delete cascade,
  tag text not null,
  created_at timestamptz not null default now(),
  constraint resume_tags_resume_tag_unique unique (resume_id, tag)
);

create index resume_tags_tag_idx on public.resume_tags (tag);
create index resume_tags_resume_id_idx on public.resume_tags (resume_id);

-- 外键：默认简历（在 resumes 之后追加）
alter table public.profiles
  add constraint profiles_default_resume_id_fkey
  foreign key (default_resume_id) references public.resumes (id) on delete set null;

-- ---------------------------------------------------------------------------
-- 职位描述（JD）：粘贴文本、上传文件字节或可选 Storage 路径，至少一种
create table public.job_descriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null default '未命名 JD',
  content text,
  extracted_text text,
  file_name text,
  mime_type text,
  file_bytes bytea,
  storage_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint jd_payload_present check (
    (content is not null and btrim(content) <> '')
    or (file_bytes is not null and octet_length(file_bytes) > 0)
    or (storage_path is not null and btrim(storage_path) <> '')
  )
);

create index job_descriptions_user_id_idx on public.job_descriptions (user_id);

comment on column public.job_descriptions.content is '用户粘贴的 JD 全文；与 file_bytes/extracted_text 择一或组合由业务决定';
comment on column public.job_descriptions.extracted_text is '供 AI 使用的 JD 纯文本：来自解析 file_bytes 或与 content 同步';

-- ---------------------------------------------------------------------------
-- 通用附件（对话上传等）：默认 file_bytes 入库；可选 storage_path
create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null default 'chat'
    check (kind in ('resume', 'jd', 'chat', 'export', 'other')),
  file_name text,
  mime_type text,
  file_bytes bytea,
  extracted_text text,
  storage_path text,
  byte_length bigint,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now(),
  constraint attachments_bytes_or_storage check (
    (file_bytes is not null and octet_length(file_bytes) > 0)
    or (storage_path is not null and btrim(storage_path) <> '')
  )
);

create index attachments_user_id_idx on public.attachments (user_id);

comment on column public.attachments.extracted_text is '若附件需进模型上下文，解析后的文本放此字段';

create or replace function public.attachments_set_byte_length()
returns trigger
language plpgsql
as $$
begin
  if new.file_bytes is not null then
    new.byte_length := octet_length(new.file_bytes);
  end if;
  return new;
end;
$$;

create trigger attachments_before_write_set_byte_length
  before insert or update on public.attachments
  for each row execute function public.attachments_set_byte_length();

-- ---------------------------------------------------------------------------
-- AI 对话
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text,
  resume_id uuid references public.resumes (id) on delete set null,
  jd_id uuid references public.job_descriptions (id) on delete set null,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index conversations_user_id_idx on public.conversations (user_id);
create index conversations_resume_id_idx on public.conversations (resume_id);

comment on table public.conversations is '关联 resume_id / jd_id 时，服务端拼 prompt 应使用 resumes.extracted_text 与 job_descriptions（content 或 extracted_text）';

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null default '',
  metadata jsonb not null default '{}',
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index messages_conversation_sort_idx
  on public.messages (conversation_id, sort_order, created_at);

comment on column public.messages.metadata is '如 attachment_ids、token用量、模型名等';

-- ---------------------------------------------------------------------------
-- AI 结构化分析结果（匹配 JD / 考题 / 润色 / 发展建议 / 排行打分等）
create table public.ai_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  resume_id uuid not null references public.resumes (id) on delete cascade,
  jd_id uuid references public.job_descriptions (id) on delete set null,
  conversation_id uuid references public.conversations (id) on delete set null,
  analysis_type text not null
    check (analysis_type in (
      'jd_match',
      'interview_questions',
      'resume_polish',
      'career_advice',
      'ranking_score',
      'other'
    )),
  payload jsonb not null default '{}',
  model text,
  created_at timestamptz not null default now()
);

create index ai_analyses_resume_id_idx on public.ai_analyses (resume_id);
create index ai_analyses_user_id_idx on public.ai_analyses (user_id);
create index ai_analyses_type_idx on public.ai_analyses (analysis_type);

comment on column public.ai_analyses.payload is '各 analysis_type 对应的结构化结果；新增类型时先扩展 CHECK 或改为宽校验';

-- ---------------------------------------------------------------------------
-- 排行：用户同意参与 + 快照多维度分数
create table public.ranking_entries (
  id uuid primary key default gen_random_uuid(),
  resume_id uuid not null references public.resumes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  consent_at timestamptz not null default now(),
  is_active boolean not null default true,
  constraint ranking_entries_resume_unique unique (resume_id)
);

create index ranking_entries_active_idx on public.ranking_entries (is_active) where is_active = true;

create table public.ranking_snapshots (
  id uuid primary key default gen_random_uuid(),
  resume_id uuid not null references public.resumes (id) on delete cascade,
  snapshot_at timestamptz not null default now(),
  dimensions jsonb not null default '{}',
  total_score numeric,
  rank_position int,
  cohort_size int,
  percentile numeric,
  is_top_one_percentile boolean not null default false,
  meta jsonb not null default '{}'
);

create index ranking_snapshots_resume_snapshot_idx
  on public.ranking_snapshots (resume_id, snapshot_at desc);
create index ranking_snapshots_top1_idx
  on public.ranking_snapshots (is_top_one_percentile, snapshot_at desc)
  where is_top_one_percentile = true;

comment on column public.ranking_snapshots.dimensions is '各维度分数，如 {"impact":8,"clarity":7,...}';
comment on column public.ranking_snapshots.percentile is '0–100，越大表示相对排名越好；Top1% 可由定时任务写 is_top_one_percentile';

-- ---------------------------------------------------------------------------
-- 脱敏简历（供 VIP 浏览）：仅存 Markdown 文本，前端渲染；原文/二进制仍在 resumes
create table public.resume_redacted_exports (
  id uuid primary key default gen_random_uuid(),
  resume_id uuid not null references public.resumes (id) on delete cascade,
  redacted_markdown text not null,
  meta jsonb not null default '{}',
  generated_at timestamptz not null default now(),
  model text,
  constraint resume_redacted_markdown_nonempty check (btrim(redacted_markdown) <> '')
);

create index resume_redacted_resume_id_idx on public.resume_redacted_exports (resume_id, generated_at desc);

comment on table public.resume_redacted_exports is 'Top 池简历的脱敏展示，Markdown 字符串；VIP 可读，前端 Markdown 渲染';
comment on column public.resume_redacted_exports.redacted_markdown is '脱敏后的简历全文（Markdown），不含对象存储';
comment on column public.resume_redacted_exports.meta is '可选：章节结构、生成参数、校验和等';

-- ---------------------------------------------------------------------------
-- 订阅 / VIP
create table public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  limits jsonb not null default '{}',
  created_at timestamptz not null default now()
);

comment on column public.subscription_plans.limits is '如 {"top_resume_views_per_month": 3} 表示非 VIP 限额，VIP 在应用层视为 unlimited';

insert into public.subscription_plans (slug, name, description, limits)
values
  ('free', '免费版', '默认计划', '{"top_resume_views_per_month": 5}'::jsonb),
  ('vip', 'VIP', '可查看 Top1% 脱敏简历等', '{"top_resume_views_per_month": null}'::jsonb);

create table public.user_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  plan_id uuid not null references public.subscription_plans (id),
  status text not null default 'active'
    check (status in ('active', 'trialing', 'canceled', 'past_due', 'incomplete')),
  provider text default 'manual',
  external_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index user_subscriptions_user_id_idx on public.user_subscriptions (user_id);
create index user_subscriptions_status_idx on public.user_subscriptions (status);

-- 每个用户一条「当前有效」订阅由应用层维护；如需 DB 层唯一可改为 partial unique index

-- ---------------------------------------------------------------------------
-- 分享链接
create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  resource_type text not null
    check (resource_type in ('resume', 'conversation', 'ai_analysis', 'redacted_resume')),
  resource_id uuid not null,
  token text not null unique,
  expires_at timestamptz,
  revoked_at timestamptz,
  max_views int,
  view_count int not null default 0,
  created_at timestamptz not null default now()
);

create index share_links_token_idx on public.share_links (token);

-- ---------------------------------------------------------------------------
-- 普通用户浏览 Top池脱敏简历的审计与限额（VIP 可记日志或不记，由产品决定）
create table public.top_resume_view_events (
  id uuid primary key default gen_random_uuid(),
  viewer_id uuid not null references public.profiles (id) on delete cascade,
  resume_id uuid not null references public.resumes (id) on delete cascade,
  redacted_export_id uuid references public.resume_redacted_exports (id) on delete set null,
  viewed_at timestamptz not null default now()
);

create index top_resume_view_events_viewer_month_idx
  on public.top_resume_view_events (viewer_id, viewed_at desc);

-- ---------------------------------------------------------------------------
-- updated_at 触发器
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger resumes_updated_at
  before update on public.resumes
  for each row execute function public.set_updated_at();

create trigger job_descriptions_updated_at
  before update on public.job_descriptions
  for each row execute function public.set_updated_at();

create trigger conversations_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

create trigger user_subscriptions_updated_at
  before update on public.user_subscriptions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 注册后自动创建 profile
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url'
  );
  insert into public.user_subscriptions (user_id, plan_id, status, provider)
  select new.id, p.id, 'active', 'signup_default'
  from public.subscription_plans p
  where p.slug = 'free'
  limit 1;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 分享：通过 token 解析资源（供 Edge Function 或 RPC 调用）
create or replace function public.get_share_target(p_token text)
returns table (
  resource_type text,
  resource_id uuid,
  owner_id uuid,
  expired boolean,
  revoked boolean,
  max_views int,
  view_count int
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select
    sl.resource_type,
    sl.resource_id,
    sl.user_id,
    coalesce(sl.expires_at is not null and sl.expires_at <= now(), false),
    sl.revoked_at is not null,
    sl.max_views,
    sl.view_count
  from public.share_links sl
  where sl.token = p_token
  limit 1;
end;
$$;

comment on function public.get_share_target is '校验分享 token；应用层根据 expired/revoked 与 max_views 决定是否展示';

-- 可选：原子增加 view_count（成功展示时由服务端调用）
create or replace function public.increment_share_link_view(p_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  updated int;
begin
  update public.share_links  set view_count = view_count + 1
  where token = p_token
    and revoked_at is null
    and (expires_at is null or expires_at > now())
    and (max_views is null or view_count < max_views);
  get diagnostics updated = row_count;
  return updated > 0;
end;
$$;

-- ---------------------------------------------------------------------------
-- 辅助：当前用户是否为 VIP（RLS 与业务层可用）
create or replace function public.is_vip(p_user_id uuid default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_subscriptions s
    join public.subscription_plans p on p.id = s.plan_id
    where s.user_id = coalesce(p_user_id, auth.uid())
      and p.slug = 'vip'
      and s.status in ('active', 'trialing')
      and (s.current_period_end is null or s.current_period_end > now())
  );
$$;

-- ---------------------------------------------------------------------------
-- RLS
alter table public.profiles enable row level security;
alter table public.resumes enable row level security;
alter table public.resume_tags enable row level security;
alter table public.job_descriptions enable row level security;
alter table public.attachments enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.ai_analyses enable row level security;
alter table public.ranking_entries enable row level security;
alter table public.ranking_snapshots enable row level security;
alter table public.resume_redacted_exports enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.user_subscriptions enable row level security;
alter table public.share_links enable row level security;
alter table public.top_resume_view_events enable row level security;

-- profiles
create policy profiles_select_own on public.profiles
  for select using (id = auth.uid());
create policy profiles_update_own on public.profiles
  for update using (id = auth.uid());
create policy profiles_insert_own on public.profiles
  for insert with check (id = auth.uid());

-- resumes
create policy resumes_select_own on public.resumes
  for select using (user_id = auth.uid());
create policy resumes_insert_own on public.resumes
  for insert with check (user_id = auth.uid());
create policy resumes_update_own on public.resumes
  for update using (user_id = auth.uid());
create policy resumes_delete_own on public.resumes
  for delete using (user_id = auth.uid());

-- resume_tags
create policy resume_tags_all_own on public.resume_tags
  for all using (
    exists (select 1 from public.resumes r where r.id = resume_tags.resume_id and r.user_id = auth.uid())
  )
 with check (
    exists (select 1 from public.resumes r where r.id = resume_tags.resume_id and r.user_id = auth.uid())
  );

-- job_descriptions
create policy jd_select_own on public.job_descriptions
  for select using (user_id = auth.uid());
create policy jd_insert_own on public.job_descriptions
  for insert with check (user_id = auth.uid());
create policy jd_update_own on public.job_descriptions
  for update using (user_id = auth.uid());
create policy jd_delete_own on public.job_descriptions
  for delete using (user_id = auth.uid());

-- attachments
create policy attachments_all_own on public.attachments
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- conversations + messages
create policy conversations_all_own on public.conversations
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy messages_all_via_conversation on public.messages
  for all using (
    exists (select 1 from public.conversations c where c.id = messages.conversation_id and c.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.conversations c where c.id = messages.conversation_id and c.user_id = auth.uid())
  );

-- ai_analyses
create policy ai_analyses_all_own on public.ai_analyses
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ranking_entries
create policy ranking_entries_all_own on public.ranking_entries
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- 排行榜公开读：仅已同意且简历允许公开的快照
create policy ranking_snapshots_public_read on public.ranking_snapshots
  for select using (
    exists (
      select 1
      from public.ranking_entries e
      join public.resumes r on r.id = e.resume_id
      where e.resume_id = ranking_snapshots.resume_id
        and e.is_active = true
        and r.is_public_ranking = true
    )
  );

-- 排行快照：简历所有者也可读自己的全部快照
create policy ranking_snapshots_select_owner on public.ranking_snapshots
  for select using (
    exists (select 1 from public.resumes r where r.id = ranking_snapshots.resume_id and r.user_id = auth.uid())
  );

-- ranking_snapshots 写入建议仅 service_role；若需用户侧插入可再加 policy

-- resume_redacted_exports：仅简历所有者管理；VIP 读见下
create policy resume_redacted_owner_all on public.resume_redacted_exports
  for all using (
    exists (select 1 from public.resumes r where r.id = resume_redacted_exports.resume_id and r.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.resumes r where r.id = resume_redacted_exports.resume_id and r.user_id = auth.uid())
  );

create policy resume_redacted_vip_select on public.resume_redacted_exports
  for select using (
    public.is_vip(auth.uid())
    and exists (
      select 1
      from public.resumes r
      join public.ranking_entries e on e.resume_id = r.id and e.is_active = true
      join public.ranking_snapshots s on s.resume_id = r.id and s.is_top_one_percentile = true
      where r.id = resume_redacted_exports.resume_id
        and r.is_public_ranking = true
    )
  );

-- subscription_plans 全员可读
create policy subscription_plans_select_all on public.subscription_plans
  for select using (true);

-- user_subscriptions：本人只读；开通/续费由 Stripe等 webhook（service_role）或 SECURITY DEFINER 写入
create policy user_subscriptions_select_own on public.user_subscriptions
  for select using (user_id = auth.uid());

-- share_links：仅所有者
create policy share_links_all_own on public.share_links
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- top_resume_view_events
create policy top_resume_views_select_own on public.top_resume_view_events
  for select using (viewer_id = auth.uid());
create policy top_resume_views_insert_own on public.top_resume_view_events
  for insert with check (viewer_id = auth.uid());

-- ---------------------------------------------------------------------------
--  grants（RPC）
grant execute on function public.get_share_target(text) to anon, authenticated;
grant execute on function public.increment_share_link_view(text) to service_role;
-- 若希望前端直接调用 increment，可改为: grant ... to authenticated;
grant execute on function public.is_vip(uuid) to authenticated;
