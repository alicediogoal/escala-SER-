\set ON_ERROR_STOP 1
set role service_role;
select ser_substituir('membros', '[{"id":1,"nome":"Ana","telefone":"11999990000","email":"a@x.com","funcao":"admin","ministerios":"follow","aceite":"1"},{"id":2,"nome":"Bia","funcao":"member","ministerios":"som","aceite":"1"},{"id":3,"nome":"Caio","funcao":"member","ministerios":"follow"}]');
select ser_substituir('eventos','[{"data":"2026-12-20","titulo":"Culto","publicado":"1"},{"data":"2026-12-27","titulo":"Culto","publicado":""}]');
select ser_substituir('escala','[{"data":"2026-12-20","cargo":"Projeção","membro":2,"status":"ok"},{"data":"2026-12-27","cargo":"Story","membro":3,"status":"pendente"},{"data":"2026-12-27","cargo":"Vídeo","membro":2}]');
select ser_substituir('disponibilidade','[{"membro":2,"data":"2026-12-20"},{"membro":3,"data":"2026-12-27"}]');
select ser_inserir('sugestoes','{"id":1,"texto":"oi","membro":null,"data":"2026-12-17"}');
select ser_inserir('reunioes','{"id":1,"titulo":"Geral","inicio":"2026-12-21T19:00","ministerio":"geral"}');
select ser_inserir('reunioes','{"id":2,"titulo":"Som","inicio":"2026-12-22T19:00","ministerio":"som"}');
select ser_ler(array['membros','escala','sugestoes']);
select ser_conferir()->'escala';
update ser_membros set auth_id = '00000000-0000-0000-0000-000000000002' where id=2;
update ser_membros set auth_id = '00000000-0000-0000-0000-000000000001' where id=1;
-- substituir membros preserva auth_id
select ser_substituir('membros', (select ser_ler(array['membros'])->'membros'));
select id, auth_id from ser_membros order by ord;
reset role;
-- Bia (member) logada
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select 'bia membros', count(*) from ser_membros;
select 'bia escala', data, cargo, membro from ser_escala order by ord;
select 'bia eventos', count(*) from ser_eventos;
select 'bia disp', count(*) from ser_disponibilidade;
select 'bia reunioes', string_agg(titulo, ',') from ser_reunioes;
insert into ser_disponibilidade (membro, data) values (2, '2026-12-27');
\set ON_ERROR_STOP 0
insert into ser_disponibilidade (membro, data) values (3, '2026-12-27');
select ser_ler(array['membros']);
update ser_escala set membro = 2;
\set ON_ERROR_STOP 1
reset role; reset request.jwt.claim.sub;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select 'ana membros', count(*) from ser_membros; select 'ana escala', count(*) from ser_escala; select 'ana disp', count(*) from ser_disponibilidade;
reset role; reset request.jwt.claim.sub;
set role anon;
\set ON_ERROR_STOP 0
select count(*) from ser_membros;
select ser_conferir();
