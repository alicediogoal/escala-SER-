// Teste da migração planilha -> Supabase: cópia, conferência, as 4 fases, falhas e volta atrás, e o envio ao Holyrics.
const M = require("./mock.cjs"), { mails, ctx, files } = M, post = b => M.post(b); const assert = require("assert"), vm = require("vm");
const run = js => vm.runInContext(js, ctx);
const ok = r => { assert(r.ok, JSON.stringify(r)); return r.data; };
const reg = (n, ph, mins) => post({ a: "register", name: n, phone: ph, birth: "1990-01-01", email: ph + "@x.com", ministries: mins, optin: true });
const login = ph => { ok(post({ a: "code", phone: ph })); const c = mails.at(-1).htmlBody.match(/>(\d{6})</)[1]; run(`CacheService.getScriptCache().remove("rl:${ph}")`); return ok(post({ a: "verify", phone: ph, code: c })).token; };
const logs = []; ctx.Logger.log = m => logs.push(String(m));
const banco = () => run("banco_()");
const sbCalls = () => global.__sbCalls.length;
const planilha = n => run(`readRows_(${JSON.stringify(n)})`);
const supa = n => run(`sbRpc_("ser_ler", { tabelas: [${JSON.stringify(n.toLowerCase())}] })`)[n.toLowerCase()];
const iguais = () => { logs.length = 0; return run("compara_()").length === 0; };
const b64 = s => Buffer.from(s).toString("base64");
const D = n => run(`today_(${n})`);

// Fase 0: tudo na planilha, nenhuma chamada ao Supabase
assert.strictEqual(banco(), "planilha");
ok(reg("Alice ADM", "11900000001", ["follow", "som"])); ok(reg("Ana", "11900000010", ["follow"])); ok(reg("Beto", "11900000011", ["som"]));
const T = { adm: login("11900000001"), ana: login("11900000010"), beto: login("11900000011") };
const ids = Object.fromEntries(planilha("Membros").map(m => [m.nome.split(" ")[0], m.id]));
const d1 = run("proximasDatas_(4, [])").filter(d => d > D(1))[0];
ok(post({ a: "avail.set", t: T.ana, dates: [d1] })); ok(post({ a: "avail.set", t: T.beto, dates: [d1] }));
ok(post({ a: "event.put", t: T.adm, date: d1, title: "Culto", note: "obs com acentuação e \"aspas\"", published: true, funcoes: "Projeção,Técnico de Som", scale: { "Projeção": ids.Ana, "Técnico de Som": ids.Beto } }));
ok(post({ a: "suggestion.add", t: T.ana, text: "sugestão anônima", anon: true }));
ok(post({ a: "troca.pedir", t: T.beto, date: d1, cargo: "Técnico de Som", motivo: "viagem" }));
const f0 = ok(post({ a: "file.upload", t: T.ana, name: "fundo.jpg", mime: "image/jpeg", data: b64("imagem-antiga") })).id;
ok(post({ a: "file.holyrics", t: T.adm, id: f0 }));
assert.strictEqual(sbCalls(), 0, "modo planilha não chama o Supabase");

// Fase 1: cópia + conferência
run("ativarSupabase()"); assert(logs.some(l => /Supabase ligado/.test(l)), logs.join("\n"));
run("copiarParaSupabase()");
assert.strictEqual(banco(), "duplo"); assert(logs.some(l => /Cópia completa e conferida/.test(l)), logs.join("\n"));
assert.deepStrictEqual(supa("Membros").map(m => m.nome), ["Alice ADM", "Ana", "Beto"]);
assert.strictEqual(supa("Sugestoes")[0].membro, null, "sugestão anônima fica sem membro");
assert.strictEqual(supa("Trocas")[0].para, null);
assert.strictEqual(supa("Eventos")[0].obs, "obs com acentuação e \"aspas\"");
// no duplo a planilha manda; tudo continua igual nas duas
ok(post({ a: "avail.set", t: T.ana, dates: [d1, run("proximasDatas_(6, [])").at(-1)] }));
assert(iguais(), logs.join("\n"));
// falha do Supabase no duplo: a ação funciona (planilha), a conferência acusa, e a cópia de novo resolve
global.__sbFalha = true; ok(post({ a: "suggestion.add", t: T.beto, text: "durante a falha" })); global.__sbFalha = false;
assert(!iguais(), "conferência devia acusar a diferença"); assert(logs.some(l => /✘ Sugestoes/.test(l)), logs.join("\n"));
assert.throws(() => run("usarSupabase()"), /diferentes em Sugestoes/);
run("copiarParaSupabase()"); assert(iguais());

// Fase 2: lê do Supabase, grava nas duas
run("usarSupabase()"); assert.strictEqual(banco(), "supabase+backup");
let c0 = sbCalls(); const st = ok(post({ a: "state", t: T.adm }));
assert.strictEqual(sbCalls() - c0, 1, "abrir o app = 1 chamada ao Supabase");
assert.strictEqual(st.events.find(e => e.date === d1).scale["Projeção"], ids.Ana);
ok(post({ a: "troca.assumir", t: T.adm, id: st.trocas[0].id })); assert.strictEqual(supa("Escala").find(s => s.cargo === "Técnico de Som").membro, ids.Alice, "ADM que assume já vale");
ok(post({ a: "escala.responder", t: T.ana, date: d1, resp: "ok" }));
assert(iguais(), logs.join("\n"));
// lê mesmo do Supabase: o que só existe lá aparece no app
run(`sbRpc_("ser_inserir", { tabela: "checklist", linha: { cargo: "Projeção", itens: "Ligar o projetor" } })`);
assert.deepStrictEqual(ok(post({ a: "state", t: T.ana })).checklist["Projeção"], ["Ligar o projetor"]);
run("copiarParaSupabase === undefined"); assert.throws(() => run("copiarParaSupabase()"), /só roda nos modos planilha ou duplo/);
run(`P_().setProperty("BANCO", "duplo")`); run("copiarParaSupabase()"); run("usarSupabase()");   // volta a ficar igual (checklist só existia no Supabase)
// falha do Supabase no modo supabase+backup: a ação falha inteira e a planilha não muda
const antes = JSON.stringify(planilha("Sugestoes"));
global.__sbFalha = true; const rf = post({ a: "suggestion.add", t: T.beto, text: "não pode ficar pela metade" }); global.__sbFalha = false;
assert(!rf.ok && /Supabase respondeu 503/.test(rf.erro), JSON.stringify(rf));
assert.strictEqual(JSON.stringify(planilha("Sugestoes")), antes); assert(iguais());

// Holyrics no Supabase: arquivo vai para o Drive e para a pasta do Holyrics, a lista fica no Supabase
const f1 = ok(post({ a: "file.upload", t: T.ana, name: "louvor.mp4", mime: "video/mp4", data: b64("video") })).id;
ok(post({ a: "file.holyrics", t: T.adm, id: f1 }));
const lin = supa("Arquivos").find(x => x.id === f1);
assert.strictEqual(lin.holyrics, "ok"); assert(files[lin.drive] && !files[lin.drive].trashed, "original no Drive");
assert(files[lin.holid] && files[lin.holid].name === f1 + "-louvor.mp4" && !files[lin.holid].trashed, "cópia na pasta do Holyrics");
const g = ok(post({ a: "file.get", t: T.beto, id: f1 })); assert(g.data || g.url || g, "baixar o arquivo");
// arquivo enviado ANTES da migração continua no Holyrics e na lista
const l0 = supa("Arquivos").find(x => x.id === f0); assert.strictEqual(l0.holyrics, "ok"); assert(files[l0.holid] && !files[l0.holid].trashed);
ok(post({ a: "file.del", t: T.ana, id: f1 })); assert(files[lin.drive].trashed && files[lin.holid].trashed);
assert(!supa("Arquivos").some(x => x.id === f1)); assert(iguais());

// Fase 3: só Supabase; a planilha fica parada
run("finalizarSupabase()"); assert.strictEqual(banco(), "supabase");
const congelada = JSON.stringify(planilha("Disponibilidade"));
ok(post({ a: "avail.set", t: T.beto, dates: [run("proximasDatas_(6, [])").at(-1)] }));
assert.strictEqual(JSON.stringify(planilha("Disponibilidade")), congelada, "planilha não muda mais");
assert(!iguais());
// Voltar atrás: traz tudo do Supabase para a planilha
run("voltarParaPlanilha()"); assert.strictEqual(banco(), "planilha");
run(`P_().setProperty("BANCO", "duplo")`); assert(iguais(), logs.join("\n"));
console.log("OK: migração planilha -> Supabase (cópia, conferência, 4 fases, falhas, volta atrás e Holyrics)");
