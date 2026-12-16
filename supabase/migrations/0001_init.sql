-- =====================================================================
-- AGÜ Regulations Assistant — veritabanı şeması
-- Supabase panelinde: SQL Editor > New query > bu dosyanın tamamını
-- yapıştır > Run. Birden fazla kez çalıştırmak güvenlidir.
-- =====================================================================

-- 1) Eklentiler --------------------------------------------------------
create extension if not exists vector with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- 2) Kullanıcı profili ------------------------------------------------
-- Kayıt olan kullanıcıların e-postası Supabase Auth tarafından
-- auth.users tablosunda tutulur. Burada sadece uygulamaya özel
-- bilgiler (KVKK onayı, rol) public.profiles tablosunda saklanır.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  kvkk_accepted_at timestamptz,
  created_at timestamptz not null default now()
);

-- Yeni kullanıcı kayıt olunca profili otomatik oluştur
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, kvkk_accepted_at)
  values (
    new.id,
    new.email,
    new.raw_user_meta_data ->> 'full_name',
    case when (new.raw_user_meta_data ->> 'kvkk_accepted') = 'true' then now() else null end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 3) Bilgi tabanı: belgeler ve parçalar (RAG) -------------------------
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,            -- ör. "lisans-yonetmeligi"
  title text not null,                  -- ör. "AGÜ Lisans Eğitim Öğretim ve Sınav Yönetmeliği"
  source_url text,                      -- resmi kaynak linki
  doc_type text not null default 'regulation', -- regulation | directive | calendar | faq
  language text not null default 'tr',  -- tr | en
  published_at text,                    -- ör. "RG 21.12.2020 / 31341"
  char_count int not null default 0,
  chunk_count int not null default 0,
  ingested_at timestamptz not null default now()
);

create table if not exists public.chunks (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.documents (id) on delete cascade,
  chunk_index int not null,
  article text,                         -- ör. "MADDE 19" / "Fall 2026"
  heading text,                         -- madde başlığı
  content text not null,
  embedding extensions.vector(768),
  fts tsvector generated always as (to_tsvector('simple', coalesce(article, '') || ' ' || coalesce(heading, '') || ' ' || content)) stored,
  created_at timestamptz not null default now()
);

create index if not exists chunks_document_idx on public.chunks (document_id);
create index if not exists chunks_fts_idx on public.chunks using gin (fts);
create index if not exists chunks_embedding_idx on public.chunks
  using hnsw (embedding extensions.vector_cosine_ops);

-- 4) Sohbet geçmişi ---------------------------------------------------
create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'Yeni sohbet',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists chat_sessions_user_idx on public.chat_sessions (user_id, updated_at desc);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  citations jsonb not null default '[]'::jsonb,
  refused boolean not null default false,
  refusal_reason text,
  latency_ms int,
  created_at timestamptz not null default now()
);
create index if not exists messages_session_idx on public.messages (session_id, created_at);

-- Kullanıcı geri bildirimi (👍 / 👎) — Round 2 raporu için faydalı
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  rating smallint not null check (rating in (-1, 1)),
  comment text,
  created_at timestamptz not null default now(),
  unique (message_id, user_id)
);

-- 5) Değerlendirme sonuçları -----------------------------------------
create table if not exists public.eval_runs (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references auth.users (id) on delete set null,
  model text,
  total int not null default 0,
  metrics jsonb not null default '{}'::jsonb,
  results jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- 6) Row Level Security (RLS) ----------------------------------------
alter table public.profiles      enable row level security;
alter table public.documents     enable row level security;
alter table public.chunks        enable row level security;
alter table public.chat_sessions enable row level security;
alter table public.messages      enable row level security;
alter table public.feedback      enable row level security;
alter table public.eval_runs     enable row level security;

-- Profil: herkes sadece kendi profilini görür/günceller
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using (id = auth.uid());

-- Belgeler ve parçalar: giriş yapmış herkes okuyabilir, yazma sadece
-- service_role (ingestion) ile yapılır (service_role RLS'i bypass eder).
drop policy if exists "documents_read" on public.documents;
create policy "documents_read" on public.documents
  for select to authenticated using (true);
drop policy if exists "chunks_read" on public.chunks;
create policy "chunks_read" on public.chunks
  for select to authenticated using (true);

-- Sohbetler: herkes sadece kendi sohbetlerini görür/yazar/siler
drop policy if exists "sessions_own" on public.chat_sessions;
create policy "sessions_own" on public.chat_sessions
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "messages_own" on public.messages;
create policy "messages_own" on public.messages
  for all to authenticated using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.chat_sessions s where s.id = session_id and s.user_id = auth.uid())
  );

drop policy if exists "feedback_own" on public.feedback;
create policy "feedback_own" on public.feedback
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Değerlendirme sonuçları: giriş yapmış herkes okuyabilir (şeffaflık);
-- yazma sadece sunucu (service_role) tarafından.
drop policy if exists "eval_read" on public.eval_runs;
create policy "eval_read" on public.eval_runs
  for select to authenticated using (true);

-- 7) Hibrit arama fonksiyonu (vektör + anahtar kelime, RRF) ------------
create or replace function public.match_chunks(
  query_embedding extensions.vector(768),
  query_text text,
  match_count int default 8,
  rrf_k int default 50
)
returns table (
  id bigint,
  document_id uuid,
  doc_slug text,
  doc_title text,
  source_url text,
  article text,
  heading text,
  content text,
  similarity float,
  score float
)
language sql
stable
set search_path = public, extensions
as $$
  with semantic as (
    select c.id,
           1 - (c.embedding <=> query_embedding) as similarity,
           row_number() over (order by c.embedding <=> query_embedding) as rank_ix
    from public.chunks c
    where c.embedding is not null
    order by c.embedding <=> query_embedding
    limit match_count * 3
  ),
  keyword as (
    select c.id,
           row_number() over (order by ts_rank_cd(c.fts, q) desc) as rank_ix
    from public.chunks c,
         websearch_to_tsquery('simple', query_text) q
    where c.fts @@ q
    order by ts_rank_cd(c.fts, q) desc
    limit match_count * 3
  ),
  fused as (
    select coalesce(s.id, k.id) as id,
           coalesce(s.similarity, 0) as similarity,
           coalesce(1.0 / (rrf_k + s.rank_ix), 0) + coalesce(1.0 / (rrf_k + k.rank_ix), 0) as score
    from semantic s
    full outer join keyword k on s.id = k.id
  )
  select c.id, c.document_id, d.slug, d.title, d.source_url, c.article, c.heading, c.content,
         f.similarity, f.score
  from fused f
  join public.chunks c on c.id = f.id
  join public.documents d on d.id = c.document_id
  order by f.score desc
  limit match_count;
$$;

grant execute on function public.match_chunks(extensions.vector, text, int, int) to authenticated, service_role;

-- 8) Data API yetkileri (RLS politikaları yine de geçerlidir) ----------
grant usage on schema public to anon, authenticated, service_role;
grant select on public.documents, public.chunks, public.eval_runs to authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.chat_sessions, public.messages, public.feedback to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
