-- =====================================================================
-- AGÜ Regulations Assistant — 3. migration (soruyu insana aktarma)
-- Supabase: SQL Editor > New query > bu dosyanın tamamını yapıştır > Run
-- 0002_improvements.sql daha önce çalıştırılmış olmalı. Tekrar çalıştırmak güvenlidir.
-- Mevcut kayıtları değiştirmez veya silmez.
-- =====================================================================

-- "Bir insana sor" istekleri answer_reports tablosunda 'needs_human' nedeniyle tutulur.
-- Bu kayıtlarda reviewer_note, ekibin öğrenciye yazdığı cevaptır.
alter table public.answer_reports drop constraint if exists answer_reports_reason_check;
alter table public.answer_reports add constraint answer_reports_reason_check
  check (reason in ('wrong_info', 'wrong_source', 'should_refuse', 'should_answer', 'outdated', 'other', 'needs_human'));

-- Aynı cevap için ikinci kez istek açılamaz.
create unique index if not exists answer_reports_one_handoff_idx
  on public.answer_reports (message_id) where reason = 'needs_human';
