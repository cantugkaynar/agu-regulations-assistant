-- =====================================================================
-- AGÜ Regulations Assistant — 2. migration (iyileştirmeler)
-- Supabase: SQL Editor > New query > bu dosyanın tamamını yapıştır > Run
-- 0001_init.sql daha önce çalıştırılmış olmalı. Tekrar çalıştırmak güvenlidir.
-- =====================================================================

-- 1) "Yanlış cevap bildir" raporları (insan incelemesi / HITL) -----------
create table if not exists public.answer_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.messages (id) on delete set null,
  user_id uuid references auth.users (id) on delete cascade,
  question text,                       -- rapor anındaki soru (sohbet silinse de inceleme için)
  answer text,                         -- rapor anındaki cevap
  citations jsonb not null default '[]'::jsonb,
  reason text not null check (reason in ('wrong_info', 'wrong_source', 'should_refuse', 'should_answer', 'outdated', 'other')),
  comment text,
  status text not null default 'open' check (status in ('open', 'reviewed', 'fixed', 'rejected')),
  reviewer_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists answer_reports_status_idx on public.answer_reports (status, created_at desc);

alter table public.answer_reports enable row level security;

drop policy if exists "reports_insert_own" on public.answer_reports;
create policy "reports_insert_own" on public.answer_reports
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "reports_select_own" on public.answer_reports;
create policy "reports_select_own" on public.answer_reports
  for select to authenticated using (user_id = auth.uid());

grant select, insert on public.answer_reports to authenticated;
grant all on public.answer_reports to service_role;

-- 2) Sohbet saklama süresi: 30 günden eski sohbetler otomatik silinir ----
create or replace function public.purge_old_chats(retention_days int default 30)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted int;
begin
  delete from public.chat_sessions
  where updated_at < now() - make_interval(days => retention_days);
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

revoke all on function public.purge_old_chats(int) from public, anon, authenticated;
grant execute on function public.purge_old_chats(int) to service_role;

-- pg_cron ile her gece 03:00'te (UTC) çalıştır.
-- (Supabase'de pg_cron eklentisi ücretsiz planda da vardır.)
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;

select cron.unschedule(jobid) from cron.job where jobname = 'purge-old-chats';
select cron.schedule('purge-old-chats', '0 3 * * *', $$select public.purge_old_chats(30);$$);

-- 3) Günlük soru limiti için hızlı sayım indeksi ------------------------
create index if not exists messages_user_day_idx on public.messages (user_id, created_at) where role = 'user';
