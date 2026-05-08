-- 面试语料向量检索（pgvector + 智谱 embedding-2 / 1024 维）
set search_path = public, extensions;

create extension if not exists vector with schema extensions;

create table public.interview_corpus (
  id uuid primary key default gen_random_uuid(),
  source_type text not null default '其他',
  title text,
  body text not null,
  metadata jsonb not null default '{}',
  embedding vector(1024) not null,
  created_at timestamptz not null default now()
);

comment on table public.interview_corpus is '面经、面试题、小林 coding 等语料；仅服务端/服务角色写入，登录用户只读检索';

create index interview_corpus_embedding_hnsw
  on public.interview_corpus
  using hnsw (embedding vector_cosine_ops);

create index interview_corpus_source_type_idx on public.interview_corpus (source_type);

alter table public.interview_corpus enable row level security;

create policy interview_corpus_select_authenticated
  on public.interview_corpus
  for select
  to authenticated
  using (true);

-- 向量相似度检索（SECURITY DEFINER：以定义者权限读表，避免 RLS 与 RPC 细节问题）
create or replace function public.match_interview_corpus(
  query_embedding vector(1024),
  match_count int default 6
)
returns table (
  id uuid,
  body text,
  source_type text,
  similarity double precision
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select
    c.id,
    c.body,
    c.source_type,
    (1 - (c.embedding <=> query_embedding))::double precision as similarity
  from public.interview_corpus c
  order by c.embedding <=> query_embedding
  limit greatest(1, least(coalesce(match_count, 6), 20));
$$;

revoke all on function public.match_interview_corpus(vector, int) from PUBLIC;
grant execute on function public.match_interview_corpus(vector, int) to authenticated;
