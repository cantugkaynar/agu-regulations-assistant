-- Kurulumdan sonra kontrol için SQL Editor'de çalıştırabileceğiniz sorgular.

-- Kayıtlı kullanıcılar (e-postalar Supabase Auth'un kendi tablosunda):
select id, email, created_at, last_sign_in_at from auth.users order by created_at desc;

-- Uygulama profilleri ve KVKK onayları:
select email, kvkk_accepted_at, created_at from public.profiles order by created_at desc;

-- Yüklenen belgeler ve parça sayıları:
select slug, title, chunk_count, ingested_at from public.documents order by slug;

-- Örnek parçalar (madde numarasıyla):
select d.slug, c.article, c.heading, left(c.content, 120) as icerik
from public.chunks c join public.documents d on d.id = c.document_id
order by d.slug, c.chunk_index limit 30;

-- Sohbet geçmişi istatistikleri:
select count(*) as sohbet from public.chat_sessions;
select role, refused, count(*) from public.messages group by role, refused;

-- Son değerlendirme sonuçları:
select created_at, model, metrics from public.eval_runs order by created_at desc limit 5;
