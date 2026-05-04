-- 竞技场打榜：允许简历所有者为自己简历写入 ranking_snapshots（原 schema 仅预留 service_role 写入）
create policy ranking_snapshots_insert_owner on public.ranking_snapshots
  for insert with check (
    exists (
      select 1 from public.resumes r
      where r.id = ranking_snapshots.resume_id
        and r.user_id = auth.uid()
    )
  );
