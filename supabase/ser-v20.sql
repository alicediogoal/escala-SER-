-- =====================================================================
-- Ser v20: 3 tabelas novas (período de ausência, em treinamento, acompanhantes)
-- Cole tudo no SQL Editor do projeto Ser e toque em Run. Pode rodar de novo sem estragar nada.
-- Rode ANTES de trocar o Codigo.gs. O Ser que está no ar continua funcionando igual depois deste SQL.
-- =====================================================================
create table if not exists public.ser_ausencias (ord bigserial primary key, id bigint, membro bigint, inicio text, fim text, criado text);
create table if not exists public.ser_treinos (ord bigserial primary key, membro bigint, cargo text);
create table if not exists public.ser_acompanha (ord bigserial primary key, data text, cargo text, membro bigint);

do $$ declare t text; begin
  foreach t in array array['ser_ausencias','ser_treinos','ser_acompanha'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
grant usage, select, update on sequence public.ser_ausencias_ord_seq, public.ser_treinos_ord_seq, public.ser_acompanha_ord_seq to service_role;

-- Cada pessoa vê o que é dela; líderes veem tudo; acompanhantes aparecem nas escalas publicadas
do $$ begin
  create policy "ser: ver ausencias" on public.ser_ausencias for select to authenticated
    using (membro = public.ser_eu() or public.ser_ve_tudo());
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "ser: ver treinos" on public.ser_treinos for select to authenticated
    using (membro = public.ser_eu() or public.ser_ve_tudo());
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "ser: ver acompanha" on public.ser_acompanha for select to authenticated
    using (public.ser_ve_tudo() or (public.ser_eu() is not null and public.ser_publicado(data)));
exception when duplicate_object then null; end $$;

-- As funções do servidor passam a conhecer as tabelas novas
create or replace function public.ser_nome_ok(t text) returns text language plpgsql immutable as $$
begin
  if t not in ('membros','eventos','disponibilidade','escala','enviados','reunioes','sugestoes','arquivos','avisos','aparelhos','recusas','trocas','checklist','repertorio','ausencias','treinos','acompanha')
  then raise exception 'tabela desconhecida: %', t; end if;
  return 'ser_' || t;
end $$;

create or replace function public.ser_conferir() returns jsonb language plpgsql stable set search_path = public as $$
declare t text; r jsonb := '{}'; q bigint; h text;
begin
  foreach t in array array['membros','eventos','disponibilidade','escala','enviados','reunioes','sugestoes','arquivos','avisos','aparelhos','recusas','trocas','checklist','repertorio','ausencias','treinos','acompanha'] loop
    execute format('select count(*), md5(coalesce(string_agg((to_jsonb(x) - ''ord'' - ''auth_id'')::text, ''|'' order by x.ord), '''')) from public.%I x', 'ser_' || t) into q, h;
    r := r || jsonb_build_object(t, jsonb_build_object('linhas', q, 'md5', h));
  end loop;
  return r;
end $$;

-- Resultado esperado: 17 tabelas
select count(*) as tabelas_do_ser from jsonb_object_keys(public.ser_conferir());
