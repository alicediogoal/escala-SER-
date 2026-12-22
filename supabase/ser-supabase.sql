-- =====================================================================
-- Ser: tabelas no Supabase (cole tudo no SQL Editor e toque em Run)
-- Pode rodar de novo sem estragar nada: só cria o que ainda não existe.
-- Todas as tabelas começam com ser_ para não misturar com as do Eixo.
-- Colunas com os mesmos nomes das abas da planilha.
-- "ord" guarda a ordem das linhas, igual à planilha.
-- =====================================================================

create table if not exists public.ser_membros (
  ord bigserial primary key,
  id bigint not null unique,
  nome text, telefone text, email text, nascimento text,
  funcao text, ministerios text, aceite text,
  auth_id uuid unique            -- vazio por enquanto: liga a pessoa a um login do Supabase no futuro
);
create table if not exists public.ser_eventos (ord bigserial primary key, data text, titulo text, publicado text, obs text, funcoes text);
create table if not exists public.ser_disponibilidade (ord bigserial primary key, membro bigint, data text);
create table if not exists public.ser_escala (ord bigserial primary key, data text, cargo text, membro bigint, status text, convidado text, lembrado text);
create table if not exists public.ser_enviados (ord bigserial primary key, data text, membro bigint, tipo text);
create table if not exists public.ser_reunioes (ord bigserial primary key, id bigint, titulo text, inicio text, ministerio text);
create table if not exists public.ser_sugestoes (ord bigserial primary key, id bigint, texto text, membro bigint, data text);
create table if not exists public.ser_arquivos (ord bigserial primary key, id bigint, nome text, tipo text, kb bigint, membro bigint, data text, drive text, holyrics text, holid text);
create table if not exists public.ser_avisos (ord bigserial primary key, chave text, membro bigint, tipo text, data text, titulo text, criado text, email text, visto text, push text);
create table if not exists public.ser_aparelhos (ord bigserial primary key, membro bigint, endpoint text, p256dh text, auth text, aparelho text, criado text, ultimo text, status text);
create table if not exists public.ser_recusas (ord bigserial primary key, data text, cargo text, membro bigint, quando text, motivo text, tipo text);
create table if not exists public.ser_trocas (ord bigserial primary key, id bigint, data text, cargo text, de bigint, para bigint, status text, criado text, motivo text);
create table if not exists public.ser_checklist (ord bigserial primary key, cargo text, itens text);
create table if not exists public.ser_repertorio (ord bigserial primary key, data text, texto text, membro bigint, atualizado text, versao text);
create table if not exists public.ser_ausencias (ord bigserial primary key, id bigint, membro bigint, inicio text, fim text, criado text);
create table if not exists public.ser_treinos (ord bigserial primary key, membro bigint, cargo text);
create table if not exists public.ser_acompanha (ord bigserial primary key, data text, cargo text, membro bigint);

create index if not exists ser_escala_data on public.ser_escala (data);
create index if not exists ser_disp_membro on public.ser_disponibilidade (membro, data);
create index if not exists ser_avisos_membro on public.ser_avisos (membro);
create index if not exists ser_aparelhos_membro on public.ser_aparelhos (membro);

-- ---------- Quem é a pessoa logada (para as políticas por usuário) ----------
create or replace function public.ser_eu() returns bigint
language sql stable security definer set search_path = public as $$
  select id from public.ser_membros where auth_id = auth.uid() and funcao <> 'inativo' limit 1 $$;
create or replace function public.ser_funcao() returns text
language sql stable security definer set search_path = public as $$
  select funcao from public.ser_membros where auth_id = auth.uid() and funcao <> 'inativo' limit 1 $$;
create or replace function public.ser_ve_tudo() returns boolean   -- todos menos "member" (igual ao app hoje)
language sql stable security definer set search_path = public as $$
  select coalesce(public.ser_funcao() <> 'member', false) $$;
create or replace function public.ser_meus_ministerios() returns text[]
language sql stable security definer set search_path = public as $$
  select string_to_array(coalesce(ministerios, ''), ',') from public.ser_membros where auth_id = auth.uid() limit 1 $$;
create or replace function public.ser_publicado(d text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.ser_eventos where data = d and publicado = '1') $$;

-- ---------- Row Level Security: ligado em TODAS as tabelas ----------
do $$ declare t text; begin
  foreach t in array array['ser_membros','ser_eventos','ser_disponibilidade','ser_escala','ser_enviados','ser_reunioes','ser_sugestoes','ser_arquivos','ser_avisos','ser_aparelhos','ser_recusas','ser_trocas','ser_checklist','ser_repertorio','ser_ausencias','ser_treinos','ser_acompanha'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);           -- visitante sem login: nada
    execute format('grant select, insert, update, delete on public.%I to service_role', t);  -- o servidor do Ser
  end loop;
end $$;
grant usage, select, update on all sequences in schema public to service_role;

-- Políticas por usuário (valem para quem entrar com login do Supabase; hoje o app ainda entra pelo servidor)
grant select on public.ser_membros, public.ser_eventos, public.ser_disponibilidade, public.ser_escala, public.ser_reunioes,
  public.ser_sugestoes, public.ser_arquivos, public.ser_avisos, public.ser_aparelhos, public.ser_recusas, public.ser_trocas,
  public.ser_checklist, public.ser_repertorio, public.ser_ausencias, public.ser_treinos, public.ser_acompanha to authenticated;
grant insert, delete on public.ser_disponibilidade to authenticated;
grant insert on public.ser_sugestoes to authenticated;
grant usage, select on sequence public.ser_disponibilidade_ord_seq, public.ser_sugestoes_ord_seq to authenticated;

drop policy if exists "ser: ver membros" on public.ser_membros;
create policy "ser: ver membros" on public.ser_membros for select to authenticated
  using (id = public.ser_eu() or public.ser_ve_tudo());
drop policy if exists "ser: ver eventos" on public.ser_eventos;
create policy "ser: ver eventos" on public.ser_eventos for select to authenticated
  using (public.ser_eu() is not null and (publicado = '1' or public.ser_ve_tudo()));
drop policy if exists "ser: ver escala" on public.ser_escala;
create policy "ser: ver escala" on public.ser_escala for select to authenticated
  using (public.ser_ve_tudo() or (public.ser_eu() is not null and public.ser_publicado(data)));   -- membro só vê escala publicada (igual ao app)
drop policy if exists "ser: ver disponibilidade" on public.ser_disponibilidade;
create policy "ser: ver disponibilidade" on public.ser_disponibilidade for select to authenticated
  using (membro = public.ser_eu() or public.ser_ve_tudo());
drop policy if exists "ser: marcar minha data" on public.ser_disponibilidade;
create policy "ser: marcar minha data" on public.ser_disponibilidade for insert to authenticated
  with check (membro = public.ser_eu());
drop policy if exists "ser: desmarcar minha data" on public.ser_disponibilidade;
create policy "ser: desmarcar minha data" on public.ser_disponibilidade for delete to authenticated
  using (membro = public.ser_eu());
drop policy if exists "ser: ver reunioes" on public.ser_reunioes;
create policy "ser: ver reunioes" on public.ser_reunioes for select to authenticated
  using (public.ser_ve_tudo() or (public.ser_eu() is not null and (ministerio = 'geral' or ministerio = any (public.ser_meus_ministerios()))));
drop policy if exists "ser: ver sugestoes" on public.ser_sugestoes;
create policy "ser: ver sugestoes" on public.ser_sugestoes for select to authenticated
  using (public.ser_ve_tudo() or membro = public.ser_eu());
drop policy if exists "ser: enviar sugestao" on public.ser_sugestoes;
create policy "ser: enviar sugestao" on public.ser_sugestoes for insert to authenticated
  with check (public.ser_eu() is not null and (membro is null or membro = public.ser_eu()));
drop policy if exists "ser: ver arquivos" on public.ser_arquivos;
create policy "ser: ver arquivos" on public.ser_arquivos for select to authenticated
  using (public.ser_eu() is not null);
drop policy if exists "ser: meus avisos" on public.ser_avisos;
create policy "ser: meus avisos" on public.ser_avisos for select to authenticated
  using (membro = public.ser_eu());
drop policy if exists "ser: meus aparelhos" on public.ser_aparelhos;
create policy "ser: meus aparelhos" on public.ser_aparelhos for select to authenticated
  using (membro = public.ser_eu());
drop policy if exists "ser: ver recusas" on public.ser_recusas;
create policy "ser: ver recusas" on public.ser_recusas for select to authenticated
  using (membro = public.ser_eu() or public.ser_ve_tudo());
drop policy if exists "ser: ver trocas" on public.ser_trocas;
create policy "ser: ver trocas" on public.ser_trocas for select to authenticated
  using (de = public.ser_eu() or para = public.ser_eu() or public.ser_ve_tudo());
drop policy if exists "ser: ver checklist" on public.ser_checklist;
create policy "ser: ver checklist" on public.ser_checklist for select to authenticated
  using (public.ser_eu() is not null);
drop policy if exists "ser: ver repertorio" on public.ser_repertorio;
create policy "ser: ver repertorio" on public.ser_repertorio for select to authenticated
  using (public.ser_ve_tudo() or (public.ser_eu() is not null and public.ser_publicado(data)));
drop policy if exists "ser: ver ausencias" on public.ser_ausencias;
create policy "ser: ver ausencias" on public.ser_ausencias for select to authenticated
  using (membro = public.ser_eu() or public.ser_ve_tudo());
drop policy if exists "ser: ver treinos" on public.ser_treinos;
create policy "ser: ver treinos" on public.ser_treinos for select to authenticated
  using (membro = public.ser_eu() or public.ser_ve_tudo());
drop policy if exists "ser: ver acompanha" on public.ser_acompanha;
create policy "ser: ver acompanha" on public.ser_acompanha for select to authenticated
  using (public.ser_ve_tudo() or (public.ser_eu() is not null and public.ser_publicado(data)));
-- ser_enviados: sem política = só o servidor lê e grava.

-- ---------- Funções que só o servidor do Ser pode chamar ----------
create or replace function public.ser_nome_ok(t text) returns text language plpgsql immutable as $$
begin
  if t not in ('membros','eventos','disponibilidade','escala','enviados','reunioes','sugestoes','arquivos','avisos','aparelhos','recusas','trocas','checklist','repertorio','ausencias','treinos','acompanha')
  then raise exception 'tabela desconhecida: %', t; end if;
  return 'ser_' || t;
end $$;

-- Lê várias tabelas de uma vez (uma chamada só por abertura do app)
create or replace function public.ser_ler(tabelas text[]) returns jsonb language plpgsql stable set search_path = public as $$
declare t text; r jsonb := '{}'; v jsonb;
begin
  foreach t in array tabelas loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) - ''ord'' - ''auth_id'' order by x.ord), ''[]'') from public.%I x', public.ser_nome_ok(t)) into v;
    r := r || jsonb_build_object(t, v);
  end loop;
  return r;
end $$;

-- Troca o conteúdo inteiro de uma tabela (o mesmo que o servidor faz na planilha), tudo ou nada
create or replace function public.ser_substituir(tabela text, linhas jsonb) returns integer language plpgsql set search_path = public as $$
declare n text := public.ser_nome_ok(tabela); qtd integer;
begin
  if tabela = 'membros' then   -- guarda o auth_id de quem já tiver
    create temp table if not exists _ser_auth (id bigint, auth_id uuid) on commit drop;
    insert into _ser_auth select id, auth_id from public.ser_membros where auth_id is not null;
  end if;
  execute format('delete from public.%I where true', n);   -- "where true": o Supabase bloqueia DELETE sem WHERE
  execute format('insert into public.%1$I select (jsonb_populate_record(null::public.%1$I, e.value || jsonb_build_object(''ord'', e.ordinality))).* from jsonb_array_elements(coalesce($1, ''[]'')) with ordinality e', n) using linhas;
  get diagnostics qtd = row_count;
  perform setval(pg_get_serial_sequence('public.' || n, 'ord'), greatest(qtd, 1), qtd > 0);
  if tabela = 'membros' then
    update public.ser_membros m set auth_id = a.auth_id from _ser_auth a where a.id = m.id;
  end if;
  return qtd;
end $$;

-- Acrescenta uma linha no fim (o mesmo que "add" na planilha)
create or replace function public.ser_inserir(tabela text, linha jsonb) returns void language plpgsql set search_path = public as $$
begin
  execute format('insert into public.%1$I select (jsonb_populate_record(null::public.%1$I, $1 || jsonb_build_object(''ord'', nextval(pg_get_serial_sequence(''public.%1$I'', ''ord''))))).*', public.ser_nome_ok(tabela)) using linha;
end $$;

-- Confere a cópia: quantas linhas e uma "impressão digital" de cada tabela
create or replace function public.ser_conferir() returns jsonb language plpgsql stable set search_path = public as $$
declare t text; r jsonb := '{}'; q bigint; h text;
begin
  foreach t in array array['membros','eventos','disponibilidade','escala','enviados','reunioes','sugestoes','arquivos','avisos','aparelhos','recusas','trocas','checklist','repertorio','ausencias','treinos','acompanha'] loop
    execute format('select count(*), md5(coalesce(string_agg((to_jsonb(x) - ''ord'' - ''auth_id'')::text, ''|'' order by x.ord), '''')) from public.%I x', 'ser_' || t) into q, h;
    r := r || jsonb_build_object(t, jsonb_build_object('linhas', q, 'md5', h));
  end loop;
  return r;
end $$;

-- Ninguém além do servidor usa essas funções
revoke all on function public.ser_ler(text[]), public.ser_substituir(text, jsonb), public.ser_inserir(text, jsonb), public.ser_conferir() from public, anon, authenticated;
grant execute on function public.ser_ler(text[]), public.ser_substituir(text, jsonb), public.ser_inserir(text, jsonb), public.ser_conferir() to service_role;
revoke all on function public.ser_eu(), public.ser_funcao(), public.ser_ve_tudo(), public.ser_meus_ministerios(), public.ser_publicado(text) from public, anon;
grant execute on function public.ser_eu(), public.ser_funcao(), public.ser_ve_tudo(), public.ser_meus_ministerios(), public.ser_publicado(text) to authenticated, service_role;
grant execute on function public.ser_nome_ok(text) to service_role;
