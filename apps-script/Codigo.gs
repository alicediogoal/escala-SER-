/**
 * Ser: servidor no Google Apps Script.
 * Dados no Supabase (com a planilha de backup durante a troca; veja a propriedade BANCO), arquivos no Google Drive, código de login por e-mail.
 * Avisos e lembretes: notificação no celular (Web Push, grátis) e e-mail para quem não ativou.
 * Como instalar: veja GUIA-PASSO-A-PASSO.md
 */
const TZ = "America/Sao_Paulo";
const SHEETS = {
  Membros: ["id", "nome", "telefone", "email", "nascimento", "funcao", "ministerios", "aceite"],
  Eventos: ["data", "titulo", "publicado", "obs", "funcoes"],   // funcoes: vazio = todas; "nenhum" = sem culto; ou lista de funções
  Disponibilidade: ["membro", "data"],
  Escala: ["data", "cargo", "membro", "status", "convidado", "lembrado"],   // status: "" = escalado entre disponíveis; "pendente" = sugerido, falta confirmar; "ok" = confirmou
  Enviados: ["data", "membro", "tipo"],
  Reunioes: ["id", "titulo", "inicio", "ministerio"],
  Sugestoes: ["id", "texto", "membro", "data"],
  Arquivos: ["id", "nome", "tipo", "kb", "membro", "data", "drive", "holyrics", "holid"],
  Avisos: ["chave", "membro", "tipo", "data", "titulo", "criado", "email", "visto", "push"],
  Aparelhos: ["membro", "endpoint", "p256dh", "auth", "aparelho", "criado", "ultimo", "status"],
  Recusas: ["data", "cargo", "membro", "quando", "motivo", "tipo"],   // tipo: sugestao (recusou o convite) | saida (não vou poder ir) | troca
  Trocas: ["id", "data", "cargo", "de", "para", "status", "criado", "motivo"],   // status: aberta | aguardando (alguém assumiu, falta o líder) | aprovada | cancelada
  Checklist: ["cargo", "itens"],   // itens: um por linha
  Repertorio: ["data", "texto", "membro", "atualizado", "versao"],   // ser-v18: músicas do culto (coladas do LouveApp); membro = quem salvou
  Ausencias: ["id", "membro", "inicio", "fim", "criado"],   // ser-v20: período em que a pessoa não pode servir
  Treinos: ["membro", "cargo"],   // ser-v20: quem está aprendendo qual função (não entra como titular nela)
  Acompanha: ["data", "cargo", "membro"],   // ser-v20: quem acompanha o titular em cada dia (em treinamento, não ocupa a vaga)
};
const CARGOS = { "Projeção": "follow", "Fotografia": "follow", "Vídeo": "follow", "Story": "follow", "Técnico de Som": "som", "Técnico de Iluminação": "ilum", "Foto e Vídeo": "follow" };
// ser-v23: funções que saíram das opções de escala. Quem já estava escalado continua; para voltar, tire da lista (aqui e no index.html)
const FORA = ["Técnico de Som"], naEscala_ = c => !FORA.includes(c);
// ser-v24: no dia comum, uma pessoa só faz "Foto e Vídeo". No dia marcado, são duas vagas: Fotografia e Vídeo.
// Fica em Eventos.funcoes: a lista com Fotografia ou Vídeo = separados; vazio = todas as funções, com foto e vídeo juntos.
const FV_JUNTO = true;   // false = volta a ter sempre as duas vagas separadas
const FV = "Foto e Vídeo", FVS = ["Fotografia", "Vídeo"], ehFV_ = c => c === FV || FVS.includes(c);
const MINS = ["follow", "som", "ilum"];
const minOn_ = k => Object.keys(CARGOS).some(c => CARGOS[c] === k && naEscala_(c));   // ministério sem função na escala some do cadastro e das reuniões (quem é dele continua guardado)
// Líder de área (ser-v19): escala, aprova trocas e escreve o checklist só das funções da área dele.
const AREAS = { lider_story: ["Story"], lider_fv: ["Fotografia", "Vídeo", "Foto e Vídeo"], lider_proj: ["Projeção"], lider_som: ["Técnico de Som"], lider_ilum: ["Técnico de Iluminação"] };
const ROLES = ["admin", "pastor", "lider", "member", "ver", "inativo"].concat(Object.keys(AREAS));   // inativo = cadastro desativado pelo ADM; ver = entra no app só para ver as escalas finalizadas (ser-v31)
const NOVAS = ["Ausencias", "Treinos", "Acompanha"];   // tabelas da ser-v20 (no Supabase: rode o ser-v20.sql)
const NUM = ["id", "membro", "kb", "de", "para"];
const DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

// ---------- Instalação (rode a função setup uma vez) ----------
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("Abra o script pela planilha: Extensões > Apps Script.");
  P_().setProperty("SSID", ss.getId());
  Object.keys(SHEETS).forEach(n => {
    const h = SHEETS[n], s = ss.getSheetByName(n) || ss.insertSheet(n);
    s.getRange(1, 1, s.getMaxRows(), h.length).setNumberFormat("@");
    s.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight("bold");
    s.setFrozenRows(1);
  });
  ["Sheet1", "Página1", "Planilha1"].forEach(n => { const s = ss.getSheetByName(n); if (s && ss.getSheets().length > 1) ss.deleteSheet(s); });
  secret_();
  if (!P_().getProperty("DIR_ARQ")) P_().setProperty("DIR_ARQ", DriveApp.createFolder("Ser - Arquivos").getId());
  if (!P_().getProperty("DIR_HOL")) {
    const f = DriveApp.createFolder("Ser - Holyrics");
    ["Imagens", "Vídeos", "Áudios"].forEach(n => f.createFolder(n));
    P_().setProperty("DIR_HOL", f.getId());
  }
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("lembreteD1").timeBased().atHour(9).everyDays(1).inTimezone(TZ).create();
  ScriptApp.newTrigger("lembreteD0").timeBased().atHour(7).everyDays(1).inTimezone(TZ).create();
  ScriptApp.newTrigger("avisosAuto").timeBased().everyHours(1).create();
  Logger.log("Pronto! Agora publique: Implantar > Nova implantação > App da Web.");
}

// ---------- Entrada da API ----------
function doGet() { return ContentService.createTextOutput("Ser: servidor ativo"); }
function doPost(e) {
  let out;
  try { out = { ok: true, data: route_(JSON.parse(e.postData.contents)) }; }
  catch (err) { out = { ok: false, erro: err.message, status: err.status || 500 }; if (!err.status) console.error(err.stack || err); }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function route_(r) {
  switch (r.a) {
    case "register": return register_(r);
    case "code": return code_(r);
    case "verify": return verify_(r);
  }
  const me = who_(r.t);
  if (!me) fail_("Sessão inválida. Entre de novo.", 401);
  if (me.funcao === "ver" && !["state", "push.unsub"].includes(r.a)) fail_("Seu acesso é só para ver as escalas.", 403);   // vale para qualquer ação, também as que forem criadas depois
  switch (r.a) {
    case "state": return state_(me);
    case "avail.set": return locked_(() => availSet_(me, r));
    case "event.put": return locked_(() => eventPut_(me, r));
    case "event.del": return locked_(() => eventDel_(me, r));
    case "member.role": return locked_(() => memberRole_(me, r));
    case "member.min": return locked_(() => memberMin_(me, r));
    case "member.sabe": return locked_(() => memberSabe_(me, r));
    case "member.auto": return locked_(() => memberAuto_(me, r));
    case "me.update": return locked_(() => meUpdate_(me, r));
    case "meeting.add": return locked_(() => meetingAdd_(me, r));
    case "suggestion.add": return locked_(() => suggestionAdd_(me, r));
    case "file.upload": return fileUpload_(me, r);
    case "file.get": return fileGet_(me, r);
    case "file.avisar": return locked_(() => ({ avisados: arqAvisa_([me.id]) }));
    case "file.holyrics": return locked_(() => fileHolyrics_(me, r));
    case "file.del": return locked_(() => fileDel_(me, r));
    case "avisos.lidos": return locked_(() => avisosLidos_(me, r));
    case "avisos.registro": return avisosRegistro_(me);
    case "push.sub": return locked_(() => pushSub_(me, r));
    case "push.unsub": return locked_(() => pushUnsub_(me, r));
    case "push.test": return locked_(() => pushTeste_(me));
    case "escala.auto": return locked_(() => escalaAuto_(me, r));
    case "escala.sair": return locked_(() => escalaSair_(me, r));
    case "meeting.edit": return locked_(() => meetingEdit_(me, r));
    case "meeting.del": return locked_(() => meetingDel_(me, r));
    case "convite.set": return locked_(() => conviteSet_(me, r));
    case "escala.responder": return locked_(() => escalaResponder_(me, r));
    case "troca.pedir": return locked_(() => trocaPedir_(me, r));
    case "troca.assumir": return locked_(() => trocaAssumir_(me, r));
    case "troca.decidir": return locked_(() => trocaDecidir_(me, r));
    case "troca.cancelar": return locked_(() => trocaCancelar_(me, r));
    case "checklist.set": return locked_(() => checklistSet_(me, r));
    case "participacao": return participacao_(me, r);
    case "repertorio.set": return locked_(() => repertorioSet_(me, r));
    case "ausencia.add": return locked_(() => ausenciaAdd_(me, r));
    case "ausencia.del": return locked_(() => ausenciaDel_(me, r));
    case "treino.set": return locked_(() => treinoSet_(me, r));
    case "acompanha.set": return locked_(() => acompanhaSet_(me, r));
    case "mes.finalizar": return locked_(() => mesFinalizar_(me, r));
    case "backup.agora": return backupAgora_(me);
  }
  fail_("Ação desconhecida", 400);
}

// ---------- Utilitários ----------
const P_ = () => PropertiesService.getScriptProperties();
function fail_(msg, status) { const e = new Error(msg); e.status = status; throw e; }
function locked_(fn) { const l = LockService.getScriptLock(); l.waitLock(20000); try { return fn(); } finally { l.releaseLock(); } }
function need_(me, roles) { if (!roles.includes(me.funcao)) fail_("Sem permissão", 403); }
function today_(add) { return Utilities.formatDate(new Date(Date.now() + (add || 0) * 864e5), TZ, "yyyy-MM-dd"); }
function phone_(v) { return String(v || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, ""); }
function mask_(e) { const [u, d] = e.split("@"); return u.slice(0, 1) + "***@" + d; }
function fmtBr_(d) { const x = new Date(d + "T12:00:00"); return DIAS[x.getDay()] + ", " + x.getDate() + " de " + MESES[x.getMonth()]; }
function kindOf_(n) { return /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(n) ? "Vídeos" : /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(n) ? "Áudios" : /\.(png|jpe?g|gif|webp|heic|bmp)$/i.test(n) ? "Imagens" : null; }
const validDate_ = d => /^\d{4}-\d{2}-\d{2}$/.test(d || "");
const validEmail_ = e => /^\S+@\S+\.\S+$/.test(String(e || "").trim());
const serveAqui_ = m => m.funcao !== "inativo" && m.funcao !== "ver";   // quem só vê a escala não serve: não é escalado nem avisado
const ativos_ = mem => mem.filter(serveAqui_);
const ve_ = m => serveAqui_(m) && m.funcao !== "member";                 // ADM, pastor, líder e líderes de área: veem os dados da equipe
const minsDe_ = m => String(m.ministerios || "").split(",").filter(x => !/^[a-z]:/.test(x));
// ser-v27: funções que o ADM marcou que a pessoa sabe fazer. Ficam junto dos ministérios ("follow,f:Projeção"), sem coluna nova. Nada marcado = todas do ministério
const sabeDe_ = m => String(m.ministerios || "").split(",").filter(x => x.indexOf("f:") === 0).map(x => x.slice(2)).filter(c => CARGOS[c]);
const sabe_ = (m, c) => { const l = sabeDe_(m).filter(x => CARGOS[x] === CARGOS[c]); return !l.length || (c === FV ? FVS.every(x => l.includes(x)) : l.includes(c)); };   // "Foto e Vídeo" pede as duas
// ser-v30: "x:auto" no mesmo campo = o ADM deixou a pessoa fora da escala automática. Ela entra no app, marca disponibilidade e pode ser escolhida à mão
const foraAuto_ = m => String(m.ministerios || "").split(",").includes("x:auto");
const grupos_ = (mins, sabe, fora) => mins.concat(sabe.map(c => "f:" + c), fora ? ["x:auto"] : []).join(",");
const serve_ = (m, c) => minsDe_(m).includes(CARGOS[c]) && sabe_(m, c);
const geral_ = m => ["admin", "lider"].includes(m.funcao);                      // ADM e líder geral: mexem em tudo
const areaDe_ = m => geral_(m) ? Object.keys(CARGOS) : (AREAS[m.funcao] || []);  // funções que a pessoa pode escalar
const podeCargo_ = (m, c) => areaDe_(m).includes(c);
function needEscala_(me) { if (!areaDe_(me).length) fail_("Sem permissão", 403); }
// Funções que a data precisa: [] = sem culto; vazio na planilha = todas (com foto e vídeo juntos).
// sc = escala: data antiga que já tinha alguém em Fotografia ou Vídeo continua com as duas vagas.
function cargosDo_(ev, sc) {
  const f = String((ev && ev.funcoes) || "");
  if (f === "nenhum") return [];
  const l = f.split(",").filter(c => CARGOS[c]);
  if (l.length) return l.filter(naEscala_);
  const separado = !FV_JUNTO || (sc || []).some(s => s.data === ev.data && FVS.includes(s.cargo));
  return Object.keys(CARGOS).filter(c => naEscala_(c) && (!ehFV_(c) || (c === FV) !== separado));
}
// Período de ausência e treinamento (ser-v20)
const ausente_ = (id, d, aus) => (aus || rows_("Ausencias")).some(a => a.membro === id && a.inicio <= d && d <= a.fim);
const emTreino_ = (id, c, tre) => (tre || rows_("Treinos")).some(t => t.membro === id && (t.cargo === c || (c === FV && FVS.includes(t.cargo))));   // quem ainda aprende foto ou vídeo não faz os dois sozinho
const diasEntre_ = (a, b) => Math.round(Math.abs(Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);

// Cache só durante uma chamada (acelera: abre a planilha uma vez e lê cada aba uma vez)
let SS_ = null; const SH_ = {}, MEMO_ = {};
function sh_(n) {
  if (!SS_) SS_ = SpreadsheetApp.openById(P_().getProperty("SSID"));
  if (!SH_[n]) {
    SH_[n] = SS_.getSheetByName(n);
    if (!SH_[n]) { SH_[n] = SS_.insertSheet(n); const h = SHEETS[n]; SH_[n].getRange(1, 1, 1, h.length).setValues([h]); }   // aba nova criada sozinha
  }
  return SH_[n];
}
const nowStr_ = () => Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd HH:mm");
const h_ = t => String(t).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
function rows_(n) {
  if (!MEMO_[n]) { if (lePlanilha_()) MEMO_[n] = readRows_(n); else sbCarrega_(MEMO_.__sb ? [n] : Object.keys(SHEETS)); }   // Supabase: tudo numa chamada só
  return MEMO_[n].map(o => Object.assign({}, o));
}
function readRows_(n) { return linhas_(sh_(n)); }
function linhas_(s) {
  const v = s.getDataRange().getValues(), h = v.shift() || [];
  return v.filter(r => r.some(c => c !== "")).map(r => {
    const o = {};
    h.forEach((k, i) => {
      let x = r[i];
      if (x instanceof Date) x = Utilities.formatDate(x, TZ, "yyyy-MM-dd");
      o[k] = NUM.includes(k) ? (x === "" ? "" : Number(x)) : String(x);
    });
    return o;
  });
}
function fit_(s, n) { if (n > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), n - s.getMaxRows() + 200); }
function write_(n, objs) {
  delete MEMO_[n];
  grava_(n, () => sbRpc_("ser_substituir", { tabela: sbNome_(n), linhas: objs.map(o => paraSb_(n, o)) }), () => {
    const s = sh_(n), h = SHEETS[n];
    const out = [h].concat(objs.map(o => h.map(k => (o[k] === undefined || o[k] === null) ? "" : String(o[k]))));
    fit_(s, out.length);
    s.clearContents();
    s.getRange(1, 1, out.length, h.length).setNumberFormat("@").setValues(out);
  });
}
function add_(n, o) {
  delete MEMO_[n];
  grava_(n, () => sbRpc_("ser_inserir", { tabela: sbNome_(n), linha: paraSb_(n, o) }), () => {
    const s = sh_(n), h = SHEETS[n], r = s.getLastRow() + 1;
    fit_(s, r);
    s.getRange(r, 1, 1, h.length).setNumberFormat("@").setValues([h.map(k => (o[k] === undefined || o[k] === null) ? "" : String(o[k]))]);
  });
}

// ---------- Supabase (dados) com a planilha de backup ----------
// Propriedades do script: SUPABASE_URL, SUPABASE_KEY (chave secreta sb_secret_...) e BANCO:
//   "planilha" (ou vazio) = como antes | "duplo" = lê a planilha e grava nas duas
//   "supabase+backup" = lê o Supabase e grava nas duas | "supabase" = só Supabase
const banco_ = () => P_().getProperty("BANCO") || "planilha";
const lePlanilha_ = () => ["planilha", "duplo"].includes(banco_());
function grava_(n, noSupabase, naPlanilha) {
  const b = banco_();
  if (b === "planilha") return naPlanilha();
  if (b === "duplo") {   // a planilha ainda manda: se o Supabase falhar, fica no registro e a conferência acusa
    naPlanilha();
    try { noSupabase(); } catch (e) { console.error("Supabase (" + n + "): " + e.message); }
    return;
  }
  noSupabase();   // o Supabase manda: se falhar, a ação falha inteira e nada fica pela metade
  if (b === "supabase+backup") try { naPlanilha(); } catch (e) { console.error("Backup na planilha (" + n + "): " + e.message); }
}
const sbNome_ = n => n.toLowerCase();
// Mesmo formato que a planilha devolve: números nas colunas de número, texto no resto, vazio = ""
function deSb_(n, r) { const o = {}; SHEETS[n].forEach(k => { const x = r[k]; o[k] = NUM.includes(k) ? (x === null || x === undefined || x === "" ? "" : Number(x)) : (x === null || x === undefined ? "" : String(x)); }); return o; }
function paraSb_(n, o) { const r = {}; SHEETS[n].forEach(k => { const x = o[k]; r[k] = NUM.includes(k) ? (x === "" || x === null || x === undefined || isNaN(Number(x)) ? null : Number(x)) : (x === null || x === undefined ? "" : String(x)); }); return r; }
function sbRpc_(fn, body) {
  const url = P_().getProperty("SUPABASE_URL"), key = P_().getProperty("SUPABASE_KEY");
  if (!url || !key) throw new Error("Faltam SUPABASE_URL e SUPABASE_KEY nas Propriedades do script.");
  const headers = { apikey: key };
  if (/^eyJ/.test(key)) headers.Authorization = "Bearer " + key;   // chave antiga (service_role)
  const res = UrlFetchApp.fetch(url.replace(/\/+$/, "") + "/rest/v1/rpc/" + fn, { method: "post", contentType: "application/json", headers, payload: JSON.stringify(body), muteHttpExceptions: true });
  const code = res.getResponseCode(), txt = res.getContentText();
  if (code >= 300) throw new Error("Supabase respondeu " + code + ": " + String(txt).slice(0, 300));
  return txt ? JSON.parse(txt) : null;
}
function sbCarrega_(nomes) {
  let d;
  try { d = sbRpc_("ser_ler", { tabelas: nomes.map(sbNome_) }); }
  catch (e) {   // o ser-v20.sql ainda não rodou: o app segue como na v19, sem as novidades
    if (!/tabela desconhecida/.test(e.message)) throw e;
    d = sbRpc_("ser_ler", { tabelas: nomes.filter(n => !NOVAS.includes(n)).map(sbNome_) });
    MEMO_.__semV20 = true;
  }
  nomes.forEach(n => { MEMO_[n] = (d[sbNome_(n)] || []).map(r => deSb_(n, r)); });
  MEMO_.__sb = true;
}
function soPlanilha_(n) { return readRows_(n).map(o => paraSb_(n, o)); }
// Compara planilha x Supabase, aba por aba. Devolve a lista de diferenças (vazia = tudo igual)
function compara_() {
  const sb = sbRpc_("ser_ler", { tabelas: Object.keys(SHEETS).map(sbNome_) }), dif = [];
  Object.keys(SHEETS).forEach(n => {
    const a = soPlanilha_(n), b = (sb[sbNome_(n)] || []).map(r => paraSb_(n, deSb_(n, r)));
    let linha = -1;
    for (let i = 0; i < Math.max(a.length, b.length); i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) { linha = i; break; }
    if (linha < 0) Logger.log("✔ " + n + ": " + a.length + " linhas, tudo igual");
    else { dif.push(n); Logger.log("✘ " + n + ": planilha " + a.length + " linhas, Supabase " + b.length + ". Primeira diferença na linha " + (linha + 2) + " da aba."); }
  });
  return dif;
}

// ----- Funções para rodar no editor (Executar), uma por vez, na ordem -----
// 1) Testa a ligação com o Supabase e autoriza o acesso à internet
function ativarSupabase() {
  const t0 = Date.now(), d = sbRpc_("ser_conferir", {});
  Logger.log("Supabase ligado (" + (Date.now() - t0) + " ms). Tabelas encontradas: " + Object.keys(d).length + " de " + Object.keys(SHEETS).length + ". Modo atual: " + banco_());
  if (Object.keys(d).length !== Object.keys(SHEETS).length) throw new Error("Faltam tabelas no Supabase: rode o ser-v20.sql (ou o ser-supabase.sql completo) no SQL Editor.");
}
// 2) Copia todas as abas para o Supabase e passa a gravar nas duas (modo "duplo")
function copiarParaSupabase() {
  locked_(() => {
    if (!["planilha", "duplo"].includes(banco_())) throw new Error("O modo atual é " + banco_() + ": a cópia só roda nos modos planilha ou duplo.");
    Object.keys(SHEETS).forEach(n => { const q = sbRpc_("ser_substituir", { tabela: sbNome_(n), linhas: soPlanilha_(n) }); Logger.log(n + ": " + q + " linhas copiadas"); });
    P_().setProperty("BANCO", "duplo");
    const dif = compara_();
    Logger.log(dif.length ? "ATENÇÃO: diferenças em " + dif.join(", ") + ". Mande um print para o Claude." : "Cópia completa e conferida. Modo agora: duplo (a planilha continua mandando).");
  });
}
// 3) Confere planilha x Supabase (pode rodar quantas vezes quiser)
function conferirSupabase() {
  const dif = locked_(() => compara_());
  Logger.log(dif.length ? "ATENÇÃO: diferenças em " + dif.join(", ") + "." : "Tudo igual nas " + Object.keys(SHEETS).length + " tabelas. Modo atual: " + banco_());
}
// 4) O app passa a ler do Supabase; a planilha continua recebendo tudo como backup
function usarSupabase() {
  locked_(() => {
    if (banco_() !== "duplo") throw new Error("Rode antes copiarParaSupabase (modo atual: " + banco_() + ").");
    const dif = compara_();
    if (dif.length) throw new Error("Planilha e Supabase estão diferentes em " + dif.join(", ") + ". Rode copiarParaSupabase de novo.");
    P_().setProperty("BANCO", "supabase+backup");
    Logger.log("Pronto: o Ser agora lê do Supabase e grava também na planilha (backup).");
  });
}
// 5) Só depois da sua confirmação: para de gravar na planilha (ela fica guardada como está)
function finalizarSupabase() {
  locked_(() => {
    if (banco_() !== "supabase+backup") throw new Error("Rode antes usarSupabase (modo atual: " + banco_() + ").");
    P_().setProperty("BANCO", "supabase");
    Logger.log("Pronto: o Ser usa só o Supabase. A planilha ficou guardada como estava hoje.");
  });
}
// Voltar atrás: o Ser volta a usar só a planilha. Se ela estava parada, primeiro traz tudo do Supabase para ela.
function voltarParaPlanilha() {
  locked_(() => {
    if (banco_() === "supabase") {
      const sb = sbRpc_("ser_ler", { tabelas: Object.keys(SHEETS).map(sbNome_) });
      P_().setProperty("BANCO", "planilha");
      Object.keys(SHEETS).forEach(n => write_(n, (sb[sbNome_(n)] || []).map(r => deSb_(n, r))));
    }
    P_().setProperty("BANCO", "planilha");
    Logger.log("Pronto: o Ser voltou a usar só a planilha.");
  });
}

// ---------- Login por código enviado ao e-mail ----------
function secret_() { let s = P_().getProperty("SECRET"); if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); P_().setProperty("SECRET", s); } return s; }
function sign_(t) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(t, secret_())); }
function token_(id) { const p = id + "." + (Date.now() + 30 * 864e5); return p + "." + sign_(p); }
function who_(tok) {
  const [id, exp, sig] = String(tok || "").split(".");
  if (!id || !exp || !sig || sig !== sign_(id + "." + exp) || Date.now() > Number(exp)) return null;
  const m = rows_("Membros").find(m => m.id === Number(id));
  if (!m || m.funcao === "inativo") return null;   // cadastro desativado: sai do app
  m._exp = Number(exp);
  return m;
}
function register_(r) {
  return locked_(() => {
    const phone = phone_(r.phone), name = String(r.name || "").trim(), email = String(r.email || "").trim().toLowerCase();
    const mins = (r.ministries || []).filter(minOn_);
    if (!name || phone.length < 10 || !mins.length) fail_("Dados incompletos", 400);
    if (!validDate_(r.birth) || r.birth < "1900-01-01" || r.birth > today_()) fail_("Data de nascimento inválida", 400);
    if (!validEmail_(email)) fail_("E-mail inválido", 400);
    if (!r.optin) fail_("É preciso aceitar receber as mensagens", 400);
    const mem = rows_("Membros");
    if (mem.some(m => m.telefone === phone)) fail_("Número já cadastrado", 409);
    const conv = P_().getProperty("CONVITE");   // cadastro só com o código de convite (quando o líder ligou)
    if (mem.length && conv && String(r.convite || "").trim().toUpperCase() !== conv) fail_("Código de convite inválido. Peça o código ao líder.", 403);
    const id = mem.reduce((a, m) => Math.max(a, m.id), 0) + 1;
    add_("Membros", { id, nome: name, telefone: phone, email, nascimento: r.birth, funcao: mem.length ? "member" : "admin", ministerios: mins.join(","), aceite: "1" });
    return true;
  });
}
function code_(r) {
  const phone = phone_(r.phone), m = rows_("Membros").find(x => x.telefone === phone);
  if (!m) fail_("Número não cadastrado", 404);
  if (m.funcao === "inativo") fail_("Seu cadastro está desativado. Fale com o líder.", 403);
  const c = CacheService.getScriptCache(), kc = "cd:" + phone, pedidos = Number(c.get(kc) || 0);
  if (c.get("rl:" + phone)) fail_("Aguarde 1 minuto para pedir outro código", 429);
  if (pedidos >= 5) fail_("Você já pediu 5 códigos. Espere algumas horas ou fale com o líder.", 429);
  const code = String(parseInt(Utilities.getUuid().replace(/-/g, "").slice(0, 8), 16) % 900000 + 100000);
  c.put("rl:" + phone, "1", 60); c.put(kc, String(pedidos + 1), 21600);   // no máximo 5 códigos a cada 6 horas
  try {
    MailApp.sendEmail({ to: m.email, name: "Ser", subject: "Seu código de acesso ao Ser", body: "Olá, " + m.nome.split(" ")[0] + "! Seu código de acesso ao Ser é " + code + ". Ele vale por 10 minutos. Se não foi você, ignore este e-mail.", htmlBody: "<p>Olá, " + m.nome.split(" ")[0] + "!</p><p>Seu código de acesso ao Ser é <b style='font-size:22px'>" + code + "</b>.</p><p>Ele vale por 10 minutos. Se não foi você, ignore este e-mail.</p>" });
  } catch (e) { console.error(e.message); fail_("Não foi possível enviar o e-mail com o código (" + e.message + ").", 502); }
  c.put("code:" + phone, code, 600); c.remove("try:" + phone);   // só vale depois que o e-mail saiu
  return { email: mask_(m.email) };
}
function verify_(r) {
  const phone = phone_(r.phone), c = CacheService.getScriptCache();
  const tries = Number(c.get("try:" + phone) || 0), erros = Number(c.get("tf:" + phone) || 0);
  if (erros >= 10) fail_("Muitas tentativas erradas. Espere algumas horas.", 429);
  if (tries >= 5) fail_("Muitas tentativas. Peça outro código.", 429);
  const code = c.get("code:" + phone);
  if (!code || code !== String(r.code || "").trim()) { c.put("try:" + phone, String(tries + 1), 600); c.put("tf:" + phone, String(erros + 1), 21600); fail_("Código inválido ou vencido", 401); }
  c.remove("code:" + phone);
  const m = rows_("Membros").find(x => x.telefone === phone);
  return { token: token_(m.id) };
}

// ---------- Avisos dentro do app (calculados na hora, sem enviar nada) ----------
// Datas do calendário: domingos, quartas, Natal, Ano Novo e eventos extras
function proximasDatas_(n, eventos) {
  const extras = {}, sem = {};
  eventos.forEach(e => { if (e.titulo) extras[e.data] = true; if (e.funcoes === "nenhum") sem[e.data] = true; });
  const out = [];
  for (let i = 0; i < 90 && out.length < n; i++) {
    const d = today_(i), md = d.slice(5), wd = new Date(d + "T12:00:00").getDay();
    if (sem[d]) continue;   // dia marcado como "sem culto"
    if (wd === 0 || wd === 3 || md === "12-25" || md === "01-01" || extras[d]) out.push(d);
  }
  return out;
}
const horaBr_ = t => { const m = String(t || "").match(/T(\d{2}):(\d{2})/); return m ? m[1] + "h" + (m[2] === "00" ? "" : m[2]) : ""; };
function notifs_(me, mem, eventos, scale, av) {
  mem = ativos_(mem);
  const see = ve_(me), hoje = today_(), amanha = today_(1), fim = today_(14), meus = minsDe_(me), out = [];
  const seeVagas = see && !AREAS[me.funcao];   // líder de área: vagas da área dele e do ministério dele (como voluntário)
  // 0) convite: o líder (ou a escala automática) sugeriu a pessoa sem ela ter marcado disponibilidade. Vale mesmo em rascunho.
  const convs = {};
  scale.filter(x => x.membro === me.id && x.status === "pendente" && x.data >= hoje).forEach(x => (convs[x.data] = convs[x.data] || []).push(x));
  Object.keys(convs).sort().forEach(d => {
    const l = convs[d], e = eventos.find(x => x.data === d) || {}, ide = "conv:" + d + ":" + (l[0].convidado || "");
    out.push({ id: ide, k: ide, type: "convite", level: "alerta", date: d, act: "confirmar", title: "Você foi escalado(a)",
      text: fmtBr_(d) + (e.titulo ? " · " + e.titulo : "") + ": " + l.map(x => x.cargo).join(", ") + ". Confirme sua participação." });
  });
  // 1) escala finalizada em que a pessoa serve (próximos 14 dias)
  eventos.filter(e => e.publicado === "1" && e.data >= hoje && e.data <= fim).forEach(e => {
    const rs = scale.filter(x => x.data === e.data && x.membro === me.id && x.status !== "pendente"), cg = rs.map(x => x.cargo);
    if (!cg.length) return;
    const nivel = e.data === hoje ? "hoje" : e.data === amanha ? "amanha" : "info";
    const ide = "esc:" + e.data + ":" + cg.slice().sort().join("+");
    out.push({ id: ide, k: ide, type: "escala", level: nivel, date: e.data, act: rs.every(x => x.status === "ok") ? "" : "confirmar",
      title: nivel === "hoje" ? "Hoje você serve" : nivel === "amanha" ? "Amanhã você serve" : "Você está na escala",
      text: fmtBr_(e.data) + (e.titulo ? " · " + e.titulo : "") + ": " + cg.join(", ") + "." + (e.obs ? " Observação do líder: " + e.obs : "") });
  });
  // 1b) em treinamento: acompanha o titular numa escala finalizada
  const acomp = rows_("Acompanha"), treinos = rows_("Treinos"), aus = rows_("Ausencias");
  acomp.filter(x => x.membro === me.id && x.data >= hoje && x.data <= fim).forEach(x => {
    const e = eventos.find(y => y.data === x.data && y.publicado === "1");
    if (!e) return;
    const ide = "tre:" + x.data + ":" + x.cargo;
    out.push({ id: ide, k: ide, type: "escala", level: x.data === hoje ? "hoje" : x.data === amanha ? "amanha" : "info", date: x.data, act: "", title: "Você acompanha na escala",
      text: fmtBr_(x.data) + (e.titulo ? " · " + e.titulo : "") + ": " + rotuloTreino_(x, scale, mem) + "." + (e.obs ? " Observação do líder: " + e.obs : "") });
  });
  // 2) funções sem ninguém disponível nas 2 próximas datas (líderes veem todas; membros, as do seu ministério)
  proximasDatas_(2, eventos).forEach(d => {
    const abertas = cargosDo_(eventos.find(e => e.data === d) || { data: d }, scale).filter(c => {
      if (scale.some(x => x.data === d && x.cargo === c)) return false;
      return !mem.some(m => serve_(m, c) && !emTreino_(m.id, c, treinos) && av.some(a => a.membro === m.id && a.data === d));
    }).filter(c => seeVagas || serve_(me, c) || podeCargo_(me, c));
    if (!abertas.length || (!seeVagas && ausente_(me.id, d, aus))) return;
    const euDisp = av.some(a => a.membro === me.id && a.data === d);
    out.push({ id: "vaga:" + d + ":" + abertas.join("+"), k: "vaga:" + d + (d <= amanha ? ":urgente" : ":aviso"), type: "vaga", level: "alerta", date: d, act: (!seeVagas && !euDisp) ? "disp" : "",
      title: "Sem pessoas disponíveis",
      text: fmtBr_(d) + ": ninguém disponível para " + abertas.join(", ") + "." + (seeVagas || euDisp ? "" : " Pode ajudar? Marque sua disponibilidade.") });
  });
  // 3) reuniões: marcada (próximos 14 dias) e no dia
  rows_("Reunioes").filter(x => see || x.ministerio === "geral" || meus.includes(x.ministerio)).forEach(x => {
    const d = String(x.inicio).slice(0, 10), txt = fmtBr_(d) + (horaBr_(x.inicio) ? ", às " + horaBr_(x.inicio) : "") + ": " + x.titulo + ".";
    if (d === hoje) out.push({ id: "reu:" + x.id + ":hoje", k: "reu:" + x.id + ":hoje", type: "reuniao", level: "hoje", date: d, title: "Reunião hoje", text: txt });
    else if (d > hoje && d <= fim) out.push({ id: "reu:" + x.id, k: "reu:" + x.id, type: "reuniao", level: "info", date: d, title: "Reunião marcada", text: txt });
  });
  // 4) a partir do dia 25: marcar a disponibilidade do próximo mês
  if (Number(hoje.slice(8)) >= 25 && meus.some(minOn_)) {
    const y = Number(hoje.slice(0, 4)), mo = Number(hoje.slice(5, 7)), ym = (mo === 12 ? y + 1 : y) + "-" + String(mo === 12 ? 1 : mo + 1).padStart(2, "0");
    if (!av.some(a => a.membro === me.id && a.data.slice(0, 7) === ym) && !aus.some(a => a.membro === me.id && a.inicio <= ym + "-01" && a.fim >= ym + "-28"))
      out.push({ id: "disp:" + ym, k: "disp:" + ym, type: "disp", level: "info", date: ym + "-01", act: "disp", title: "Marque sua disponibilidade",
        text: "Já dá para marcar as datas de " + MESES[Number(ym.slice(5)) - 1] + ". Assim o líder monta a escala com tempo." });
  }
  // 5) ADM e líder (e líder de área, só a área dele): sugeridos que ainda não confirmaram, a 2 dias ou menos do culto
  if (areaDe_(me).length) {
    const lim = today_(2), pend = {};
    scale.filter(x => x.status === "pendente" && x.data >= hoje && x.data <= lim && podeCargo_(me, x.cargo)).forEach(x => (pend[x.data] = pend[x.data] || []).push(x));
    Object.keys(pend).forEach(d => {
      const l = pend[d], nm = id => ((mem.find(m => m.id === id) || {}).nome || "?").split(" ")[0];
      const ide = "pend:" + d + ":" + l.map(x => x.membro).sort().join("+");
      out.push({ id: ide, k: ide, type: "pendente", level: "alerta", date: d, title: "Falta confirmar",
        text: fmtBr_(d) + ": " + l.map(x => nm(x.membro) + " (" + x.cargo + ")").join(", ") + " ainda não confirmou. Fale com a pessoa ou escolha outra." });
    });
  }
  // 6) trocas: quem pode assumir vê o pedido; ADM e líder veem o que falta aprovar
  rows_("Trocas").filter(t => t.data >= hoje && (t.status === "aberta" || t.status === "aguardando")).forEach(t => {
    const nm = id => ((mem.find(m => m.id === id) || {}).nome || "?").split(" ")[0], e = eventos.find(x => x.data === t.data) || {};
    const quando = fmtBr_(t.data) + (e.titulo ? " · " + e.titulo : "");
    if (t.status === "aberta" && podeAssumir_(me, t, scale))
      out.push({ id: "troca:" + t.id, k: "troca:" + t.id, type: "troca", level: "alerta", date: t.data, act: "assumir", tid: t.id, title: "Pedido de troca",
        text: nm(t.de) + " precisa de alguém para " + t.cargo + " em " + quando + "." + (t.motivo ? " Motivo: " + t.motivo + "." : "") + " Você pode assumir?" });
    if (t.status === "aguardando" && podeCargo_(me, t.cargo))
      out.push({ id: "troca:" + t.id + ":ok", k: "troca:" + t.id + ":ok", type: "troca", level: "alerta", date: t.data, act: "aprovar", tid: t.id, title: "Troca para aprovar",
        text: nm(t.para) + " quer assumir " + t.cargo + " no lugar de " + nm(t.de) + " em " + quando + "." });
  });
  // 7) repertório do culto: quem está na Projeção de uma escala finalizada (próximos 14 dias). Nova versão = novo aviso.
  const reps = rows_("Repertorio");
  eventos.filter(e => e.publicado === "1" && e.data >= hoje && e.data <= fim).forEach(e => {
    const rp = reps.find(x => x.data === e.data);
    if (!rp || !String(rp.texto || "").trim()) return;
    if (!scale.some(x => x.data === e.data && x.cargo === "Projeção" && x.membro === me.id && x.status !== "pendente")) return;
    const ide = "rep:" + e.data + ":" + (rp.versao || "1");
    out.push({ id: ide, k: ide, type: "repertorio", level: e.data === hoje ? "hoje" : e.data === amanha ? "amanha" : "info", date: e.data,
      title: Number(rp.versao || 1) > 1 ? "Repertório atualizado" : "Repertório do culto",
      text: fmtBr_(e.data) + (e.titulo ? " · " + e.titulo : "") + ": " + linhasRep_(rp.texto).join(" · ") });
  });
  const ordem = { hoje: 0, amanha: 1, alerta: 2, info: 3 };
  return out.sort((a, b) => ordem[a.level] - ordem[b.level] || (a.date < b.date ? -1 : 1));
}

// ---------- Avisos automáticos por e-mail + registro de quem foi avisado ----------
function avisosAuto() { locked_(() => { limpeza_(); avisosAuto_(false); lembretePendentes_(); }); arquivosAuto_(); backupSemanal_(); }   // gatilho de hora em hora (avisos só das 7h às 21h)
function emailAviso_(m, n) {
  const link = P_().getProperty("APP_URL"), nome = m.nome.split(" ")[0];
  const assunto = n.type === "escala" ? "Ser: você está na escala (" + fmtBr_(n.date) + ")"
    : n.type === "convite" ? "Ser: você foi escalado(a), confirme (" + fmtBr_(n.date) + ")"
    : n.type === "vaga" ? (m.funcao === "member" ? "Ser: precisamos de você (" : "Ser: faltam voluntários (") + fmtBr_(n.date) + ")"
    : "Ser: " + n.title.toLowerCase();
  MailApp.sendEmail({ to: m.email, name: "Ser", subject: assunto, body: "Olá, " + nome + "! " + n.text + (link ? " Abra o Ser: " + link : ""),
    htmlBody: "<p>Olá, " + h_(nome) + "!</p><p>" + h_(n.text) + "</p>" + (link ? "<p><a href='" + link + "'>Abrir o Ser</a></p>" : "") });
}
// forcar: ignora o horário. dataAlvo: escala que acabou de ser finalizada (modo "agora": só os avisos dessa escala).
// filtro: opcional, manda agora só os avisos que passarem (ex.: reunião que acabou de ser marcada).
function avisosAuto_(forcar, dataAlvo, filtro) {
  const hh = Number(Utilities.formatDate(new Date(), TZ, "H"));
  if (!forcar && (hh < 7 || hh >= 21)) return;
  const mem = rows_("Membros"), ev = rows_("Eventos"), scale = rows_("Escala"), av = rows_("Disponibilidade"), log = rows_("Avisos");
  const base = P_().getProperty("AUTO_BASE") !== "ok";   // 1ª vez: registra o que já existe sem mandar e-mails de uma vez
  const feitos = new Set(log.map(l => l.membro + "|" + l.chave)), novos = [], agora = nowStr_();
  let cota = MailApp.getRemainingDailyQuota();
  ativos_(mem).forEach(m => notifs_(m, mem, ev, scale, av).forEach(n => {
    if (feitos.has(m.id + "|" + n.k)) return;
    if (!base && dataAlvo && !(n.type === "escala" && n.date === dataAlvo)) return;   // ao finalizar: só os desta escala; o resto sai na rodada de hora em hora
    if (!base && filtro && !filtro(n)) return;
    let st, ps = "";
    if (base && !(dataAlvo && n.type === "escala" && n.date === dataAlvo)) st = "base";
    else if (n.type === "escala" && n.level !== "info") st = "via lembrete";   // hoje/amanhã saem pelos lembretes
    else {
      const p = pushPara_(m.id, pushMsg_(m, n));   // 1º: notificação no celular
      ps = p.st;
      if (p.n) st = "via push";                     // chegou no celular: não precisa de e-mail
      else if (m.aceite !== "1" || !m.email) st = "sem e-mail";
      else if (cota <= 15) st = "falha: cota diária de e-mails quase no fim";
      else { try { emailAviso_(m, n); cota--; st = "enviado"; } catch (e) { st = "falha: " + e.message; } }
    }
    novos.push({ chave: n.k, membro: m.id, tipo: n.type, data: n.date, titulo: n.title, criado: agora, email: st, visto: "", push: ps });
    feitos.add(m.id + "|" + n.k);
  }));
  if (novos.length) write_("Avisos", log.concat(novos));
  if (base) P_().setProperty("AUTO_BASE", "ok");
}
// Aviso direto para algumas pessoas: notificação no celular; se não chegou, e-mail; e fica no Registro de avisos.
// msg: { title, body, tag, url } ou uma função que recebe o id e devolve a mensagem da pessoa
function avisa_(ids, msg, tipo, data) {
  const mem = rows_("Membros"), link = P_().getProperty("APP_URL"), agora = nowStr_();
  const novos = [], deQuem = msg;
  let cota = MailApp.getRemainingDailyQuota();
  ids.forEach(id => {
    const m = mem.find(x => x.id === id);
    if (!m || !serveAqui_(m)) return;
    const msg = typeof deQuem === "function" ? deQuem(id) : deQuem;
    const p = pushPara_(m.id, msg);
    let st = "via push";
    if (!p.n) {
      if (m.aceite !== "1" || !m.email || cota <= 15) st = "sem e-mail";
      else {
        const nome = m.nome.split(" ")[0];
        try { MailApp.sendEmail({ to: m.email, name: "Ser", subject: "Ser: " + msg.title.toLowerCase() + (data ? " (" + fmtBr_(data) + ")" : ""), body: "Olá, " + nome + "! " + msg.body + (link ? " Abra o Ser: " + link : ""),
          htmlBody: "<p>Olá, " + h_(nome) + "!</p><p>" + h_(msg.body) + "</p>" + (link ? "<p><a href='" + link + "'>Abrir o Ser</a></p>" : "") }); cota--; st = "enviado"; }
        catch (e) { st = "falha: " + e.message; }
      }
    }
    novos.push({ chave: msg.tag, membro: m.id, tipo, data: data || "", titulo: msg.title, criado: agora, email: st, visto: "", push: p.st });
  });
  if (novos.length === 1) add_("Avisos", novos[0]);
  else if (novos.length) write_("Avisos", rows_("Avisos").concat(novos));   // várias pessoas: grava uma vez só
}
// Sugerido que não respondeu em 24 horas: recebe um lembrete (uma vez). Roda no gatilho de hora em hora.
function lembretePendentes_() {
  const hh = Number(Utilities.formatDate(new Date(), TZ, "H"));
  if (hh < 7 || hh >= 21) return;
  const hoje = today_(), limite = Utilities.formatDate(new Date(Date.now() - 864e5), TZ, "yyyy-MM-dd HH:mm");
  const all = rows_("Escala"), por = {};
  all.filter(x => x.status === "pendente" && !x.lembrado && x.data >= hoje && x.convidado && x.convidado <= limite)
    .forEach(x => { const k = x.membro + "|" + x.data; (por[k] = por[k] || []).push(x); });
  if (!Object.keys(por).length) return;
  const evs = rows_("Eventos");
  Object.keys(por).forEach(k => {
    const l = por[k], d = l[0].data, e = evs.find(x => x.data === d) || {};
    avisa_([l[0].membro], { title: "Falta confirmar sua escala", body: fmtBr_(d) + (e.titulo ? " · " + e.titulo : "") + ": " + l.map(x => x.cargo).join(", ") + ". Toque para confirmar ou dizer que não pode.", tag: "conv-lembrete:" + d, url: "./?aba=avisos" }, "convite", d);
    l.forEach(x => { x.lembrado = "1"; });
  });
  write_("Escala", all);
}
function pushMsg_(m, n) {
  return { title: n.type === "escala" ? n.k.indexOf("tre:") === 0 ? n.title : "Você está na escala" : n.type !== "vaga" ? n.title : m.funcao === "member" ? "Precisamos de você" : "Faltam voluntários",
    body: n.text.length > 400 ? n.text.slice(0, 397) + "..." : n.text, tag: n.k, url: n.type === "reuniao" ? "./?aba=reunioes" : n.type === "disp" ? "./?aba=datas" : "./?aba=avisos" };
}
function avisosLidos_(me, r) {   // a pessoa abriu ou dispensou o aviso no app
  const ks = (r.ks || []).slice(0, 50).map(String), agora = nowStr_(), log = rows_("Avisos");
  let mud = false;
  ks.forEach(k => {
    const l = log.find(x => x.membro === me.id && x.chave === k);
    if (l) { if (!l.visto) { l.visto = agora; mud = true; } }
    else { const p = k.split(":"); log.push({ chave: k, membro: me.id, tipo: p[0], data: p[1] || "", titulo: "", criado: agora, email: "", visto: agora }); mud = true; }
  });
  if (mud) write_("Avisos", log);
  return true;
}
function avisosRegistro_(me) {   // ADM e líder: quem recebeu e quem viu
  need_(me, ["admin", "lider"]);
  const mem = rows_("Membros"), log = rows_("Avisos"), aps = rows_("Aparelhos"), nome = id => (mem.find(m => m.id === id) || {}).nome || "?";
  return {
    cota: MailApp.getRemainingDailyQuota(),
    pessoas: mem.map(m => { const l = log.filter(x => x.membro === m.id);
      return { id: m.id, nome: m.nome, total: l.length, enviados: l.filter(x => x.email === "enviado").length,
        aparelhos: aps.filter(s => s.membro === m.id).length, pushs: l.filter(x => String(x.push || "").indexOf("enviado") === 0).length,
        falhas: l.filter(x => x.email.indexOf("falha") === 0).length, vistos: l.filter(x => x.visto).length, ultimo: l.length ? l[l.length - 1].criado : "" }; }),
    recentes: log.slice(-80).reverse().map(x => ({ nome: nome(x.membro), tipo: x.tipo, titulo: x.titulo, data: x.data, criado: x.criado, email: x.email, visto: x.visto, push: x.push || "" })),
  };
}

// ---------- Estado completo (uma chamada só) ----------
function stateVer_(me) {   // só vê: escalas finalizadas de hoje em diante, com os nomes de quem serve. Nada mais sai do servidor
  const hoje = today_(), evs = rows_("Eventos").filter(e => e.data >= hoje), pubs = new Set(evs.filter(e => e.publicado === "1").map(e => e.data));
  const sc = rows_("Escala").filter(s => pubs.has(s.data)), ac = rows_("Acompanha").filter(x => pubs.has(x.data)), ids = new Set(sc.concat(ac).map(x => x.membro));
  return {
    me: { id: me.id, name: me.nome, role: "ver", ministries: minsDe_(me).filter(Boolean) },
    token: me._exp && me._exp - Date.now() < 15 * 864e5 ? token_(me.id) : undefined,
    soVer: true, fv: FV_JUNTO,
    members: rows_("Membros").filter(m => ids.has(m.id)).map(m => ({ id: m.id, name: m.nome, role: "member", ministries: [] })),
    events: evs.map(e => ({ date: e.data, title: e.titulo, published: pubs.has(e.data), note: "", funcoes: e.funcoes || "", status: {}, scale: Object.fromEntries(sc.filter(s => s.data === e.data).map(s => [s.cargo, s.membro])) })),
    acompanha: ac.map(x => ({ date: x.data, cargo: x.cargo, membro: x.membro })),
    notifs: [], recusas: [], trocas: [], reps: [], checklist: {}, treinos: [], mine: [], availability: [], meetings: [], files: [], suggestions: [],
  };
}
function state_(me) {
  if (me.funcao === "ver") return stateVer_(me);
  const see = ve_(me), today = today_(), adm = ["admin", "lider"].includes(me.funcao);
  const todos = rows_("Membros"), mem = adm ? todos : ativos_(todos), scale = rows_("Escala"), av = rows_("Disponibilidade"), mins = minsDe_(me);
  const evAll = rows_("Eventos");
  const nome = id => (todos.find(m => m.id === id) || {}).nome || "";
  const mins_ = m => minsDe_(m).filter(Boolean);
  const full = m => ({ id: m.id, name: m.nome, role: m.funcao, ministries: mins_(m), sabe: sabeDe_(m), foraAuto: see ? foraAuto_(m) : undefined, phone: m.telefone, email: m.email, birth: m.nascimento });
  const basic = m => ({ id: m.id, name: m.nome, role: m.funcao, ministries: mins_(m), sabe: see ? sabeDe_(m) : undefined });
  return {
    me: full(me),
    token: me._exp && me._exp - Date.now() < 15 * 864e5 ? token_(me.id) : undefined,   // renova o login sozinho
    convite: adm ? (P_().getProperty("CONVITE") || "") : undefined,
    canHol: canHol_(me),
    soVer: true,   // ser-v31: o servidor já tem o acesso "Só ver"
    fv: FV_JUNTO,   // ser-v24: foto e vídeo juntos no dia comum
    holAuto: true,   // ser-v22: todo arquivo enviado vai sozinho para a pasta do Holyrics
    push: { key: vapid_().pub, aparelhos: rows_("Aparelhos").filter(s => s.membro === me.id).length },
    notifs: notifs_(me, todos, evAll, scale, av),
    members: mem.map(see ? full : basic),
    events: evAll.filter(e => e.data >= today).map(e => {
      const open = see || e.publicado === "1";
      return { date: e.data, title: e.titulo, published: e.publicado === "1", note: open ? e.obs : "", funcoes: e.funcoes || "",
        scale: open ? Object.fromEntries(scale.filter(s => s.data === e.data).map(s => [s.cargo, s.membro])) : {},
        status: open ? Object.fromEntries(scale.filter(s => s.data === e.data && s.status).map(s => [s.cargo, s.status])) : {} };
    }),
    recusas: see ? rows_("Recusas").filter(x => x.data >= today).map(x => ({ date: x.data, cargo: x.cargo, membro: x.membro, motivo: x.motivo, tipo: x.tipo })) : [],
    trocas: rows_("Trocas").filter(t => t.data >= today && (t.status === "aberta" || t.status === "aguardando") && (podeCargo_(me, t.cargo) || t.de === me.id || t.para === me.id || podeAssumir_(me, t, scale)))
      .map(t => ({ id: t.id, date: t.data, cargo: t.cargo, de: t.de, deName: nome(t.de), para: t.para || null, paraName: t.para ? nome(t.para) : "", status: t.status, motivo: t.motivo, posso: t.status === "aberta" && podeAssumir_(me, t, scale) })),
    reps: rows_("Repertorio").filter(x => x.data >= today && String(x.texto || "").trim() && (see || evAll.some(e => e.data === x.data && e.publicado === "1")))
      .map(x => ({ date: x.data, text: x.texto, by: nome(x.membro), at: x.atualizado, v: Number(x.versao || 1) })),
    checklist: Object.fromEntries(rows_("Checklist").filter(c => CARGOS[c.cargo]).map(c => [c.cargo, String(c.itens || "").split("\n").map(x => x.trim()).filter(Boolean)])),
    ausencias: MEMO_.__semV20 ? undefined : rows_("Ausencias").filter(a => a.fim >= today && (see || a.membro === me.id)).sort((a, b) => a.inicio < b.inicio ? -1 : 1).map(a => ({ id: a.id, membro: a.membro, ini: a.inicio, fim: a.fim })),
    treinos: rows_("Treinos").filter(t => CARGOS[t.cargo] && (see || t.membro === me.id)).map(t => ({ membro: t.membro, cargo: t.cargo })),
    acompanha: rows_("Acompanha").filter(x => x.data >= today && (see || evAll.some(e => e.data === x.data && e.publicado === "1"))).map(x => ({ date: x.data, cargo: x.cargo, membro: x.membro })),
    backup: me.funcao === "admin" ? { ultimo: P_().getProperty("BACKUP_ULTIMO") || "", erro: P_().getProperty("BACKUP_ERRO") || "" } : undefined,
    mine: av.filter(a => a.membro === me.id).map(a => a.data),
    availability: see ? av.filter(a => a.data >= today).map(a => ({ membro: a.membro, data: a.data })) : [],
    meetings: rows_("Reunioes").filter(x => String(x.inicio).slice(0, 10) >= today && (see || x.ministerio === "geral" || mins.includes(x.ministerio)))
      .sort((a, b) => a.inicio < b.inicio ? -1 : 1).map(x => ({ id: x.id, title: x.titulo, date: x.inicio, min: x.ministerio })),
    files: rows_("Arquivos").map(f => ({ id: f.id, name: f.nome, kind: f.tipo, kb: f.kb, by: nome(f.membro), mid: f.membro, holyrics: f.holyrics })),
    suggestions: see ? rows_("Sugestoes").map(s => ({ text: s.texto, by: s.membro === "" ? null : nome(s.membro) })) : [],
  };
}

// ---------- Ações ----------
function availSet_(me, r) {
  const today = today_(), dates = [...new Set((r.dates || []).filter(d => validDate_(d) && d >= today))].filter(d => !ausente_(me.id, d));   // dentro do período de ausência não vale
  const keep = rows_("Disponibilidade").filter(a => !(a.membro === me.id && a.data >= today));
  write_("Disponibilidade", keep.concat(dates.map(d => ({ membro: me.id, data: d }))));
  return true;
}
function eventPut_(me, r) {
  needEscala_(me);
  const d = r.date;
  if (!validDate_(d)) fail_("Data inválida", 400);
  const area = !geral_(me), evAntes = rows_("Eventos").find(e => e.data === d);
  if (area) {   // líder de área: só as funções da área dele; título, observação, funções do dia e finalizar ficam como estão
    if (d < today_()) fail_("Data inválida", 400);
    const e = evAntes || { titulo: "", publicado: "", obs: "", funcoes: "" };
    r = Object.assign({}, r, { title: e.titulo, published: e.publicado === "1", note: e.obs, funcoes: e.funcoes });
  }
  const fs = String(r.funcoes || ""), funcoes = fs === "nenhum" ? "nenhum" : fs.split(",").filter(c => CARGOS[c]).join(",");
  // alguém juntou ou separou foto e vídeo enquanto esta tela estava aberta: não grava por cima
  if (FV_JUNTO && funcoes && Object.keys(r.scale || {}).some(c => ehFV_(c) && r.scale[c] && podeCargo_(me, c) && !cargosDo_({ funcoes }).includes(c)))
    fail_("As funções deste dia mudaram. Confira a escala e tente de novo.", 409);
  const mem = rows_("Membros"), todas = rows_("Escala"), antes = todas.filter(s => s.data === d), sc = todas.filter(s => s.data !== d);
  if (area) antes.filter(s => !podeCargo_(me, s.cargo)).forEach(s => sc.push(s));   // as outras áreas não mudam
  const av = rows_("Disponibilidade"), agora = nowStr_(), aus = rows_("Ausencias"), tre = rows_("Treinos");
  let convites = 0;
  Object.keys(r.scale || {}).forEach(c => {
    if (!CARGOS[c] || !r.scale[c] || !podeCargo_(me, c)) return;
    const m = mem.find(x => x.id === Number(r.scale[c]));
    if (!m || !serveAqui_(m) || !minsDe_(m).includes(CARGOS[c])) fail_("Pessoa inválida para " + c + ". Atualize o app e tente de novo.", 400);
    const igual = antes.find(s => s.cargo === c && s.membro === m.id), outro = !igual && ehFV_(c) && antes.find(s => ehFV_(s.cargo) && s.membro === m.id);
    const velho = igual || (outro ? Object.assign({}, outro, { cargo: c }) : null);   // separou ou juntou foto e vídeo: a pessoa continua, com a mesma confirmação
    if (!velho && !naEscala_(c)) fail_(c + " não faz mais parte da escala. Atualize o app.", 400);
    if (!velho && ausente_(m.id, d, aus)) fail_(m.nome + " marcou ausência neste período. Escolha outra pessoa.", 400);
    if (!velho && emTreino_(m.id, c, tre)) fail_(m.nome + " está em treinamento em " + c + ": entra só como acompanhante.", 400);
    if (velho) sc.push(velho);   // mesma pessoa na mesma função: mantém a confirmação
    else if (av.some(a => a.membro === m.id && a.data === d)) sc.push({ data: d, cargo: c, membro: m.id, status: "" });
    else {   // sem disponibilidade marcada: vira sugestão e a pessoa recebe o convite para confirmar
      const ja = sc.find(s => s.data === d && s.membro === m.id && s.status === "pendente");
      sc.push({ data: d, cargo: c, membro: m.id, status: "pendente", convidado: ja ? ja.convidado : agora });
      if (!ja) convites++;
    }
  });
  const evs = rows_("Eventos").filter(e => e.data !== d);
  evs.push({ data: d, titulo: String(r.title || ""), publicado: r.published ? "1" : "", obs: String(r.note || ""), funcoes });
  write_("Eventos", evs);
  write_("Escala", sc);
  const usa = cargosDo_({ data: d, funcoes }, sc);
  mudaFV_(d, sc, usa, tre);
  limpaAcomp_(d, sc, usa.concat(FORA.filter(c => sc.some(s => s.data === d && s.cargo === c))));
  if (convites) avisosAuto_(true, null, n => n.type === "convite" && n.date === d);   // convite sai na hora
  if (r.published && area) avisosAuto_(true, d);   // líder de área mudou escala já finalizada: quem entrou recebe na hora
  if (r.published && !area) {   // escala finalizada depois do horário padrão: avisa na hora
    const h = Number(Utilities.formatDate(new Date(), TZ, "H"));
    if (d === today_(1) && h >= 9) remind_(1, "D-1");
    if (d === today_() && h >= 7) remind_(0, "D0");
    avisosAuto_(true, d);   // "Você está na escala" para quem entrou, na hora (os outros avisos saem na rodada de hora em hora)
    avisosAuto_(true, null, n => n.type === "repertorio" && n.date === d);   // repertório já salvo: a Projeção recebe junto
  }
  return true;
}
// Foto e vídeo separados ou juntos de novo: pedidos de troca e acompanhantes do dia vão para a função nova
function mudaFV_(d, sc, usa, tre) {
  const tr = rows_("Trocas"), ac = rows_("Acompanha"); let mt = false, ma = false;
  tr.filter(t => t.data === d && ehFV_(t.cargo) && (t.status === "aberta" || t.status === "aguardando")).forEach(t => {
    const l = sc.filter(s => s.data === d && s.membro === t.de && ehFV_(s.cargo));
    if (l.length && !l.some(s => s.cargo === t.cargo)) { t.cargo = l[0].cargo; mt = true; }
  });
  ac.filter(x => x.data === d && ehFV_(x.cargo) && !usa.includes(x.cargo)).forEach(x => {
    const c = usa.find(u => ehFV_(u) && emTreino_(x.membro, u, tre) && !ac.some(y => y.data === d && y.cargo === u));
    if (c) { x.cargo = c; ma = true; }
  });
  if (mt) write_("Trocas", tr);
  if (ma) write_("Acompanha", ac);
}
function eventDel_(me, r) {
  need_(me, ["admin", "lider"]);
  const d = r.date, md = String(d).slice(5), wd = new Date(d + "T12:00:00").getDay();
  if (wd === 0 || wd === 3 || md === "12-25" || md === "01-01") {
    write_("Eventos", rows_("Eventos").map(e => e.data === d ? Object.assign(e, { titulo: "" }) : e));
  } else {
    write_("Eventos", rows_("Eventos").filter(e => e.data !== d));
    write_("Escala", rows_("Escala").filter(s => s.data !== d));
    write_("Disponibilidade", rows_("Disponibilidade").filter(a => a.data !== d));
    limpaAcomp_(d, [], []);
  }
  return true;
}
function memberRole_(me, r) {
  need_(me, ["admin"]);
  if (!ROLES.includes(r.role)) fail_("Função inválida", 400);
  if (Number(r.id) === me.id) fail_("Você não pode mudar a sua própria função", 400);
  write_("Membros", rows_("Membros").map(m => m.id === Number(r.id) ? Object.assign(m, { funcao: r.role }) : m));
  if (r.role === "inativo" || r.role === "ver") {   // desativado ou só vê: sai das escalas e disponibilidades futuras (as vagas aparecem para o líder)
    const hoje = today_(), id = Number(r.id);
    write_("Escala", rows_("Escala").filter(x => !(x.membro === id && x.data >= hoje)));
    write_("Disponibilidade", rows_("Disponibilidade").filter(x => !(x.membro === id && x.data >= hoje)));
    const ac = rows_("Acompanha"), fica = ac.filter(x => !(x.membro === id && x.data >= hoje));
    if (fica.length < ac.length) write_("Acompanha", fica);
    const tr = rows_("Trocas"); let mt = false;   // trocas em aberto: a que a pessoa pediu acaba; a que ela ia assumir volta a procurar alguém
    tr.filter(t => t.data >= hoje && (t.status === "aberta" || t.status === "aguardando")).forEach(t => {
      if (t.de === id) { t.status = "cancelada"; mt = true; } else if (t.para === id) { t.para = ""; t.status = "aberta"; mt = true; }
    });
    if (mt) write_("Trocas", tr);
  }
  return true;
}
function memberMin_(me, r) {
  need_(me, ["admin", "lider"]);
  const alvo = rows_("Membros").find(x => x.id === Number(r.id)), m = (r.ministries || []).filter(x => minOn_(x) || (MINS.includes(x) && alvo && minsDe_(alvo).includes(x)));
  if (!m.length) fail_("Informe ao menos um ministério", 400);
  const fs = alvo ? sabeDe_(alvo).filter(c => m.includes(CARGOS[c])) : [];   // mudar o ministério não apaga o que a pessoa sabe fazer
  write_("Membros", rows_("Membros").map(x => x.id === Number(r.id) ? Object.assign(x, { ministerios: grupos_(m, fs, foraAuto_(x)) }) : x));
  return true;
}
function memberSabe_(me, r) {   // só o ADM
  need_(me, ["admin"]);
  const mem = rows_("Membros"), alvo = mem.find(x => x.id === Number(r.id));
  if (!alvo) fail_("Pessoa não encontrada", 404);
  const mins = minsDe_(alvo), fs = [...new Set(r.funcoes || [])].filter(c => CARGOS[c] && c !== FV && mins.includes(CARGOS[c]));
  write_("Membros", mem.map(x => x.id === alvo.id ? Object.assign(x, { ministerios: grupos_(mins, fs, foraAuto_(x)) }) : x));
  return true;
}
function meUpdate_(me, r) {   // o membro NÃO altera os próprios ministérios
  const name = String(r.name || "").trim(), email = String(r.email || "").trim().toLowerCase();
  if (!name) fail_("Informe o nome", 400);
  if (!validDate_(r.birth) || r.birth < "1900-01-01" || r.birth > today_()) fail_("Data de nascimento inválida", 400);
  if (!validEmail_(email)) fail_("E-mail inválido", 400);
  write_("Membros", rows_("Membros").map(m => m.id === me.id ? Object.assign(m, { nome: name, nascimento: r.birth, email }) : m));
  return true;
}
function meetingAdd_(me, r) {
  need_(me, ["admin", "lider", "pastor"]);
  const min = r.min || "geral";
  if (!String(r.title || "").trim() || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(r.date || "") || !(min === "geral" || minOn_(min))) fail_("Dados incompletos", 400);
  const id = rows_("Reunioes").reduce((a, x) => Math.max(a, x.id), 0) + 1;
  add_("Reunioes", { id, titulo: String(r.title).trim().slice(0, 200), inicio: r.date, ministerio: min });
  avisosAuto_(true, null, n => n.k === "reu:" + id || n.k === "reu:" + id + ":hoje");   // avisa quem participa, na hora
  return true;
}
function meetingEdit_(me, r) {
  need_(me, ["admin", "lider", "pastor"]);
  const min = r.min || "geral";
  if (!String(r.title || "").trim() || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(r.date || "") || !(min === "geral" || MINS.includes(min))) fail_("Dados incompletos", 400);
  const all = rows_("Reunioes");
  if (!all.some(x => x.id === Number(r.id))) fail_("Reunião não encontrada", 404);
  if (min !== "geral" && !minOn_(min) && !all.some(x => x.id === Number(r.id) && x.ministerio === min)) fail_("Dados incompletos", 400);
  write_("Reunioes", all.map(x => x.id === Number(r.id) ? Object.assign(x, { titulo: String(r.title).trim().slice(0, 200), inicio: r.date, ministerio: min }) : x));
  return true;
}
function meetingDel_(me, r) {
  need_(me, ["admin", "lider", "pastor"]);
  write_("Reunioes", rows_("Reunioes").filter(x => x.id !== Number(r.id)));
  return true;
}
// Código de convite para o cadastro (ADM e líder). Vazio = cadastro livre para quem tem o link.
function conviteSet_(me, r) {
  need_(me, ["admin", "lider"]);
  let c = r.gerar ? Utilities.getUuid().replace(/[^A-Z0-9]/gi, "").slice(0, 6).toUpperCase() : String(r.codigo || "").trim().toUpperCase();
  if (c && !/^[A-Z0-9]{4,12}$/.test(c)) fail_("Use de 4 a 12 letras ou números", 400);
  if (c) P_().setProperty("CONVITE", c); else P_().deleteProperty("CONVITE");
  return { convite: c };
}
function suggestionAdd_(me, r) {
  const t = String(r.text || "").trim();
  if (!t) fail_("Escreva a sugestão", 400);
  add_("Sugestoes", { id: rows_("Sugestoes").reduce((a, x) => Math.max(a, x.id), 0) + 1, texto: t.slice(0, 2000), membro: r.anon ? "" : me.id, data: today_() });
  return true;
}

function memberAuto_(me, r) {   // só o ADM: a pessoa entra ou não na escala automática
  need_(me, ["admin"]);
  const mem = rows_("Membros"), alvo = mem.find(x => x.id === Number(r.id));
  if (!alvo) fail_("Pessoa não encontrada", 404);
  write_("Membros", mem.map(x => x.id === alvo.id ? Object.assign(x, { ministerios: grupos_(minsDe_(x), sabeDe_(x), !r.entra) }) : x));
  return true;
}
// ---------- Escala automática (rascunho para o líder revisar) ----------
// Preenche só as funções vazias de datas ainda não finalizadas, entre quem marcou disponibilidade e é do ministério.
// Prioridade (rodízio): quem serviu menos nos últimos 6 meses, sem passar de umas 3 vezes a mais que os outros no mês; depois quem está há mais tempo sem servir;
// evita a mesma pessoa em cultos seguidos (até 4 dias) e procura variar a função; 1 função por pessoa no dia.
function escalaAuto_(me, r) {
  needEscala_(me);   // líder de área: só preenche as funções da área dele
  const hoje = today_(), desde = today_(-180);
  const datas = [...new Set((r.dates || []).filter(d => validDate_(d) && d >= hoje))].sort().slice(0, 40);
  const mem = ativos_(rows_("Membros")).filter(m => !foraAuto_(m)), av = rows_("Disponibilidade");   // sem quem o ADM deixou fora da automática
  let evs = rows_("Eventos"); const sc = rows_("Escala");
  const pubs = new Set(evs.filter(e => e.publicado === "1").map(e => e.data));
  const aus = rows_("Ausencias"), tre = rows_("Treinos"), acomp = rows_("Acompanha"), novosAc = [];
  const hist = {};
  const h_of = id => hist[id] || (hist[id] = { n: 0, datas: [], cargos: {} });
  const conta = (id, d, c) => { const h = h_of(id); h.n++; h.datas.push(d); [c].concat(c === FV ? FVS : FVS.includes(c) ? [FV] : []).forEach(k => { h.cargos[k] = (h.cargos[k] || 0) + 1; }); };
  // histórico: escalas finalizadas dos últimos 6 meses + o que já está montado daqui para frente
  sc.filter(s => s.data >= desde && (pubs.has(s.data) || s.data >= hoje)).forEach(s => conta(s.membro, s.data, s.cargo));
  const ultima = (id, d) => h_of(id).datas.filter(x => x < d).sort().pop() || "";
  const perto = (id, d) => h_of(id).datas.some(x => x !== d && diasEntre_(x, d) <= 4);
  const mistura = (id, d) => { let h = 0; const t = id + d; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % 9973; return h; };   // desempate que muda a cada data
  const novos = [], resumo = [], recusou = rows_("Recusas"), agora = nowStr_();
  let sugeridos = 0;
  datas.forEach(d => {
    let ev = evs.find(e => e.data === d);
    if (ev && ev.publicado === "1") return;   // escala finalizada não é mexida
    const precisa = cargosDo_(ev || { data: d }, sc);
    if (!precisa.length) return;               // sem culto
    const usados = new Set(sc.concat(novos, acomp).filter(s => s.data === d).map(s => s.membro));
    const livres = precisa.filter(c => podeCargo_(me, c) && !sc.concat(novos).some(s => s.data === d && s.cargo === c));
    const cand = c => mem.filter(m => serve_(m, c) && !usados.has(m.id) && !emTreino_(m.id, c, tre) && av.some(a => a.membro === m.id && a.data === d));
    // sem ninguém disponível: sugere alguém do ministério (menos quem já recusou esta data); a pessoa confirma pelo app
    const sugest = c => mem.filter(m => serve_(m, c) && !usados.has(m.id) && !emTreino_(m.id, c, tre) && !ausente_(m.id, d, aus) && !recusou.some(x => x.membro === m.id && x.data === d));
    livres.sort((a, b) => cand(a).length - cand(b).length);   // a função mais difícil de preencher primeiro
    const feitos = [], faltou = [];
    livres.sort((a, b) => (cand(a).length ? 0 : 1) - (cand(b).length ? 0 : 1));   // primeiro quem marcou disponibilidade; sugestões por último
    livres.forEach(c => {
      let l = cand(c), sug = false;
      if (!l.length && r.sugerir) { l = sugest(c); sug = true; }
      if (!l.length) { faltou.push(c); return; }
      // vezes neste mês + vantagem do histórico, limitada: quem chegou agora não fica com o mês quase todo
      const noMes = m => h_of(m.id).datas.filter(x => x.slice(0, 7) === d.slice(0, 7)).length, passado = m => h_of(m.id).n - noMes(m);
      const fez = m => h_of(m.id).cargos[c] || 0, menor = Math.min(...l.map(passado)), menorC = Math.min(...l.map(fez));
      const nota = m => (noMes(m) + Math.min(passado(m) - menor, 3)) * 10 + (perto(m.id, d) ? 25 : 0) + Math.min(fez(m) - menorC, 3) * 3;
      l.sort((a, b) => nota(a) - nota(b) || (ultima(a.id, d) < ultima(b.id, d) ? -1 : ultima(a.id, d) > ultima(b.id, d) ? 1 : 0) || mistura(a.id, d) - mistura(b.id, d));
      const m = l[0];
      novos.push(sug ? { data: d, cargo: c, membro: m.id, status: "pendente", convidado: agora } : { data: d, cargo: c, membro: m.id, status: "" });
      usados.add(m.id); conta(m.id, d, c); feitos.push(c + ": " + m.nome + (sug ? " (a confirmar)" : "")); if (sug) sugeridos++;
    });
    // em treinamento: acompanha o titular (uma pessoa por função), se marcou disponibilidade; dá a vez a quem acompanhou menos
    precisa.filter(c => podeCargo_(me, c)).forEach(c => {
      const todosAc = acomp.concat(novosAc);
      if (!sc.concat(novos).some(s => s.data === d && s.cargo === c) || todosAc.some(x => x.data === d && x.cargo === c)) return;
      const vezes = m => todosAc.filter(x => x.membro === m.id && x.data >= desde).length;
      const l = mem.filter(m => minsDe_(m).includes(CARGOS[c]) && emTreino_(m.id, c, tre) && !usados.has(m.id) && !todosAc.some(x => x.data === d && x.membro === m.id) && av.some(a => a.membro === m.id && a.data === d));
      l.sort((a, b) => vezes(a) - vezes(b) || mistura(a.id, d) - mistura(b.id, d));
      if (l.length) novosAc.push({ data: d, cargo: c, membro: l[0].id });
    });
    if (feitos.length && !ev) { ev = { data: d, titulo: "", publicado: "", obs: "", funcoes: "" }; evs = evs.concat([ev]); }
    resumo.push({ date: d, feitos, faltou });
  });
  if (novos.length) { write_("Escala", sc.concat(novos)); write_("Eventos", evs); }
  if (novosAc.length) write_("Acompanha", acomp.concat(novosAc));
  if (sugeridos) avisosAuto_(true, null, n => n.type === "convite");   // convites saem na hora
  return { total: novos.length, sugeridos, treinando: novosAc.length, datas: resumo };
}
// Membro avisa que não vai poder servir (ou recusa a sugestão): sai da escala do dia e o líder recebe na hora
function escalaSair_(me, r) {
  const d = r.date, all = rows_("Escala"), meus = all.filter(s => s.data === d && s.membro === me.id);
  if (!validDate_(d) || d < today_()) fail_("Data inválida", 400);
  const ac = rows_("Acompanha"), meuAc = ac.filter(x => x.data === d && x.membro === me.id);
  if (!meus.length && !meuAc.length) fail_("Você não está na escala deste dia", 400);
  if (meuAc.length) write_("Acompanha", ac.filter(x => !meuAc.includes(x)));
  if (!meus.length) {   // só acompanhava (em treinamento): a vaga do titular não muda
    const mot = String(r.motivo || "").trim().slice(0, 300);
    write_("Disponibilidade", rows_("Disponibilidade").filter(a => !(a.data === d && a.membro === me.id)));
    avisa_(ativos_(rows_("Membros")).filter(m => m.id !== me.id && meuAc.some(x => podeCargo_(m, x.cargo))).map(m => m.id),
      { title: "Treinamento", body: me.nome + " (em treinamento) não vai poder acompanhar em " + fmtBr_(d) + " (" + meuAc.map(x => x.cargo).join(", ") + ")." + (mot ? " Motivo: " + mot : ""), tag: "saida:" + d + ":" + me.id, url: "./?aba=escala" }, "saida", d);
    return true;
  }
  write_("Escala", all.filter(s => !(s.data === d && s.membro === me.id)));
  write_("Disponibilidade", rows_("Disponibilidade").filter(a => !(a.data === d && a.membro === me.id)));
  const sugestao = meus.some(s => s.status === "pendente"), agora = nowStr_();
  const motivo = String(r.motivo || "").trim().slice(0, 300), cargos = meus.map(s => s.cargo).join(", ");
  meus.forEach(s => add_("Recusas", { data: d, cargo: s.cargo, membro: me.id, quando: agora, motivo, tipo: sugestao ? "sugestao" : "saida" }));
  // pedidos de troca dessa pessoa nesse dia perdem o sentido
  const tr = rows_("Trocas"), velhas = tr.filter(t => t.data === d && t.de === me.id && (t.status === "aberta" || t.status === "aguardando"));
  if (velhas.length) write_("Trocas", tr.map(t => velhas.includes(t) ? Object.assign(t, { status: "cancelada" }) : t));
  const texto = me.nome + (sugestao ? " recusou a sugestão para " : " não vai poder servir em ") + fmtBr_(d) + " (" + cargos + ")." + (motivo ? " Motivo: " + motivo : "") + (meus.some(s => naEscala_(s.cargo)) ? " Escolha outra pessoa na escala." : "");
  const lideres = ativos_(rows_("Membros")).filter(m => m.id !== me.id && meus.some(s => podeCargo_(m, s.cargo))).map(m => m.id);   // ADM, líder e líder da área
  avisa_(lideres, { title: sugestao ? "Sugestão recusada" : "Troca na escala", body: texto, tag: "saida:" + d + ":" + me.id, url: "./?aba=escala" }, "saida", d);
  return true;
}
// Resposta ao convite (ou confirmação de quem já estava escalado): sim = confirma; não = sai da escala
function escalaResponder_(me, r) {
  const d = r.date;
  if (!validDate_(d) || d < today_()) fail_("Data inválida", 400);
  const all = rows_("Escala"), meus = all.filter(s => s.data === d && s.membro === me.id);
  if (!meus.length) fail_("Você não está mais na escala deste dia. Atualize o app.", 400);
  if (!r.sim) return escalaSair_(me, r);
  write_("Escala", all.map(s => s.data === d && s.membro === me.id ? Object.assign(s, { status: "ok" }) : s));
  const av = rows_("Disponibilidade");
  if (!av.some(a => a.membro === me.id && a.data === d) && !ausente_(me.id, d)) add_("Disponibilidade", { membro: me.id, data: d });
  return true;
}

// ---------- Troca de escala: quem está escalado pede, alguém do ministério assume, o líder aprova ----------
function podeAssumir_(me, t, scale) {
  return serveAqui_(me) && me.id !== t.de && serve_(me, t.cargo) && !ausente_(me.id, t.data) && !emTreino_(me.id, t.cargo) && !scale.some(s => s.data === t.data && s.membro === me.id);
}
function trocaPedir_(me, r) {
  const d = r.date, c = r.cargo, all = rows_("Escala");
  if (!validDate_(d) || d < today_() || !CARGOS[c]) fail_("Data inválida", 400);
  if (!all.some(s => s.data === d && s.cargo === c && s.membro === me.id)) fail_("Você não está escalado nesta função neste dia", 400);
  const tr = rows_("Trocas");
  if (tr.some(t => t.data === d && t.cargo === c && t.de === me.id && (t.status === "aberta" || t.status === "aguardando"))) fail_("Você já pediu troca para este dia. Aguarde alguém assumir.", 409);
  const id = tr.reduce((a, x) => Math.max(a, x.id), 0) + 1, t = { id, data: d, cargo: c, de: me.id, para: "", status: "aberta", criado: nowStr_(), motivo: String(r.motivo || "").trim().slice(0, 200) };
  add_("Trocas", t);
  const cands = ativos_(rows_("Membros")).filter(m => podeAssumir_(m, t, all));
  avisosAuto_(true, null, n => n.k === "troca:" + id);   // quem pode assumir recebe na hora
  return { id, avisados: cands.length };
}
function trocaAssumir_(me, r) {
  const tr = rows_("Trocas"), t = tr.find(x => x.id === Number(r.id));
  if (!t || t.status !== "aberta" || t.data < today_()) fail_("Este pedido de troca não está mais aberto.", 409);
  if (!podeAssumir_(me, t, rows_("Escala"))) fail_("Você não pode assumir esta troca (é de outro ministério ou você já serve neste dia).", 403);
  if (podeCargo_(me, t.cargo)) { t.para = me.id; aplicaTroca_(t, tr); return { aprovada: true }; }   // líder (ou líder da área) assumindo: já vale
  write_("Trocas", tr.map(x => x.id === t.id ? Object.assign(x, { para: me.id, status: "aguardando" }) : x));
  avisosAuto_(true, null, n => n.k === "troca:" + t.id + ":ok");   // ADM, líder e líder da área recebem para aprovar
  return { aprovada: false };
}
function aplicaTroca_(t, tr) {
  const all = rows_("Escala"), row = all.find(s => s.data === t.data && s.cargo === t.cargo && s.membro === t.de);
  if (!row) { write_("Trocas", tr.map(x => x.id === t.id ? Object.assign(x, { status: "cancelada" }) : x)); fail_("A escala deste dia mudou e a troca não vale mais.", 409); }
  if (all.some(s => s.data === t.data && s.membro === t.para)) fail_("Essa pessoa já está escalada neste dia.", 409);
  write_("Escala", all.map(s => s === row ? Object.assign(s, { membro: t.para, status: "ok", convidado: "", lembrado: "" }) : s));
  const av = rows_("Disponibilidade").filter(a => !(a.data === t.data && a.membro === t.de && !all.some(s => s !== row && s.data === t.data && s.membro === t.de)));
  if (!av.some(a => a.membro === t.para && a.data === t.data)) av.push({ membro: t.para, data: t.data });
  write_("Disponibilidade", av);
  limpaAcomp_(t.data, all);
  write_("Trocas", tr.map(x => x.id === t.id ? Object.assign(x, { para: t.para, status: "aprovada" }) : x));
  add_("Recusas", { data: t.data, cargo: t.cargo, membro: t.de, quando: nowStr_(), motivo: t.motivo, tipo: "troca" });
  const mem = rows_("Membros"), nm = id => ((mem.find(m => m.id === id) || {}).nome || "?").split(" ")[0], quando = fmtBr_(t.data);
  avisa_([t.para], { title: "Troca aprovada", body: "Agora você serve como " + t.cargo + " em " + quando + ", no lugar de " + nm(t.de) + ".", tag: "trocaok:" + t.id, url: "./?aba=inicio" }, "troca", t.data);
  avisa_([t.de], { title: "Troca aprovada", body: nm(t.para) + " vai servir como " + t.cargo + " em " + quando + " no seu lugar. Você saiu da escala deste dia.", tag: "trocaok:" + t.id, url: "./?aba=inicio" }, "troca", t.data);
  if (t.cargo === "Projeção") avisosAuto_(true, null, n => n.type === "repertorio" && n.date === t.data);   // quem assumiu a Projeção recebe o repertório
}
function trocaDecidir_(me, r) {   // ADM, líder e líder da área: aprovar ou não
  const tr = rows_("Trocas"), t = tr.find(x => x.id === Number(r.id));
  if (!t || t.status !== "aguardando") fail_("Esta troca não está aguardando aprovação.", 409);
  if (!podeCargo_(me, t.cargo)) fail_("Sem permissão", 403);
  if (r.aprovar) { aplicaTroca_(t, tr); return true; }
  write_("Trocas", tr.map(x => x.id === t.id ? Object.assign(x, { para: "", status: "aberta" }) : x));   // volta a ficar aberta para outra pessoa
  avisa_([t.para], { title: "Troca não aprovada", body: "O líder não aprovou você assumir " + t.cargo + " em " + fmtBr_(t.data) + ". Obrigado pela disposição!", tag: "trocano:" + t.id + ":" + t.para, url: "./?aba=inicio" }, "troca", t.data);
  return true;
}
function trocaCancelar_(me, r) {
  const tr = rows_("Trocas"), t = tr.find(x => x.id === Number(r.id));
  if (!t || (t.status !== "aberta" && t.status !== "aguardando")) fail_("Este pedido já foi encerrado.", 409);
  if (t.de !== me.id && !podeCargo_(me, t.cargo)) fail_("Sem permissão", 403);
  write_("Trocas", tr.map(x => x.id === t.id ? Object.assign(x, { status: "cancelada" }) : x));
  return true;
}

// ---------- Checklist por função (ADM, líder e líder da área escrevem; quem serve marca no próprio celular) ----------
function checklistSet_(me, r) {
  if (!CARGOS[r.cargo] || r.cargo === FV) fail_("Função inválida", 400);   // quem faz Foto e Vídeo vê as listas das duas
  if (!podeCargo_(me, r.cargo)) fail_("Sem permissão", 403);   // líder de área: só o das funções dele
  const itens = (r.itens || []).map(x => String(x).trim().slice(0, 150)).filter(Boolean).slice(0, 30);
  const all = rows_("Checklist").filter(c => c.cargo !== r.cargo);
  if (itens.length) all.push({ cargo: r.cargo, itens: itens.join("\n") });
  write_("Checklist", all);
  return true;
}

// ---------- Repertório do culto (ser-v18): ADM e líder colam a lista do LouveApp; a Projeção do dia recebe ----------
function linhasRep_(t) {
  return String(t || "").split(/\r?\n/).map(x => x.replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim()).filter(Boolean);
}
function repertorioSet_(me, r) {
  if (!podeCargo_(me, "Projeção")) fail_("Sem permissão", 403);   // ADM, líder e líder de Projeção
  const d = r.date;
  if (!validDate_(d) || d < today_()) fail_("Data inválida", 400);
  const texto = String(r.texto || "").replace(/\r/g, "").trim().slice(0, 3000);
  const all = rows_("Repertorio"), velho = all.find(x => x.data === d), outros = all.filter(x => x.data !== d);
  if (!texto) { if (velho) write_("Repertorio", outros); return { avisados: 0 }; }
  if (velho && String(velho.texto).trim() === texto) return { avisados: 0, igual: true };
  const versao = velho ? Number(velho.versao || 1) + 1 : 1;
  write_("Repertorio", outros.concat([{ data: d, texto, membro: me.id, atualizado: nowStr_(), versao: String(versao) }]));
  const ev = rows_("Eventos").find(e => e.data === d);
  if (!ev || ev.publicado !== "1") return { avisados: 0, rascunho: true };   // sai quando a escala for finalizada
  const antes = rows_("Avisos").length;
  avisosAuto_(true, null, n => n.type === "repertorio" && n.date === d);
  return { avisados: rows_("Avisos").length - antes };
}

// ---------- Período de ausência (ser-v20): cada pessoa marca o seu ----------
function ausenciaAdd_(me, r) {
  const ini = r.ini, fim = r.fim, hoje = today_();
  if (!validDate_(ini) || !validDate_(fim)) fail_("Informe o primeiro e o último dia", 400);
  if (fim < ini) fail_("O último dia precisa ser depois do primeiro", 400);
  if (fim < hoje) fail_("Este período já passou", 400);
  if (diasEntre_(ini, fim) > 366) fail_("O período pode ter no máximo 1 ano", 400);
  const all = rows_("Ausencias");
  if (all.filter(a => a.membro === me.id && a.fim >= hoje).length >= 20) fail_("Você já tem 20 períodos marcados. Apague algum antes.", 400);
  const id = all.reduce((a, x) => Math.max(a, x.id), 0) + 1;
  add_("Ausencias", { id, membro: me.id, inicio: ini, fim, criado: nowStr_() });
  const dentro = a => a.membro === me.id && a.data >= hoje && a.data >= ini && a.data <= fim;
  const av = rows_("Disponibilidade"), fica = av.filter(a => !dentro(a));
  if (fica.length < av.length) write_("Disponibilidade", fica);   // as datas do período deixam de contar como disponíveis
  // já estava na escala nestes dias: o app pergunta se quer sair (nada sai sozinho)
  const evs = rows_("Eventos"), ve = ve_(me);
  const datas = rows_("Escala").filter(x => dentro(x) && (ve || x.status === "pendente" || evs.some(e => e.data === x.data && e.publicado === "1")))
    .concat(rows_("Acompanha").filter(x => dentro(x) && (ve || evs.some(e => e.data === x.data && e.publicado === "1")))).map(x => x.data);
  return { id, escalado: [...new Set(datas)].sort() };
}
function ausenciaDel_(me, r) {
  const all = rows_("Ausencias"), fica = all.filter(a => !(a.id === Number(r.id) && a.membro === me.id));
  if (fica.length === all.length) fail_("Período não encontrado", 404);
  write_("Ausencias", fica);
  return true;
}

// ---------- Voluntário em treinamento (ser-v20): ADM, líder e líder da área definem ----------
const rotuloTreino_ = (x, scale, mem) => {
  const t = scale.find(s => s.data === x.data && s.cargo === x.cargo), m = t && mem.find(y => y.id === t.membro);
  return x.cargo + " (em treinamento" + (m ? ", junto com " + m.nome.split(" ")[0] : "") + ")";
};
// Tira do dia quem virou titular ou acompanhava uma função que não existe mais no dia
function limpaAcomp_(d, scale, cargos) {
  const all = rows_("Acompanha"), fica = all.filter(x => x.data !== d || (!(cargos && !cargos.includes(x.cargo)) && !scale.some(s => s.data === d && s.membro === x.membro)));
  if (fica.length < all.length) write_("Acompanha", fica);
}
function treinoSet_(me, r) {   // liga ou desliga "em treinamento" de uma pessoa em uma função
  const c = r.cargo, id = Number(r.id), m = ativos_(rows_("Membros")).find(x => x.id === id);
  if (!CARGOS[c] || c === FV) fail_("Função inválida", 400);   // o treinamento é em Fotografia ou em Vídeo
  if (r.on && !naEscala_(c)) fail_(c + " não faz mais parte da escala. Atualize o app.", 400);
  if (!podeCargo_(me, c)) fail_("Sem permissão", 403);
  if (!m || !minsDe_(m).includes(CARGOS[c])) fail_("Esta pessoa não é do ministério desta função", 400);
  const outros = rows_("Treinos").filter(t => !(t.membro === id && t.cargo === c));
  write_("Treinos", r.on ? outros.concat([{ membro: id, cargo: c }]) : outros);
  const fimFV = FVS.includes(c) && !emTreino_(id, FV, outros);
  if (!r.on) {   // terminou o treinamento: deixa de ser acompanhante daqui para frente
    const hoje = today_(), ac = rows_("Acompanha"), fica = ac.filter(x => !(x.membro === id && (x.cargo === c || (fimFV && x.cargo === FV)) && x.data >= hoje));
    if (fica.length < ac.length) write_("Acompanha", fica);
  }
  return true;
}
function acompanhaSet_(me, r) {   // escolhe (ou tira) quem acompanha o titular em um dia
  const d = r.date, c = r.cargo, id = Number(r.id || 0), all = rows_("Acompanha");
  if (!validDate_(d) || d < today_() || !CARGOS[c]) fail_("Data inválida", 400);
  if (!podeCargo_(me, c)) fail_("Sem permissão", 403);
  const outros = all.filter(x => !(x.data === d && x.cargo === c));
  if (!id) { write_("Acompanha", outros); return true; }
  if (!naEscala_(c)) fail_(c + " não faz mais parte da escala. Atualize o app.", 400);
  const m = ativos_(rows_("Membros")).find(x => x.id === id);
  if (!m || !emTreino_(id, c) || !minsDe_(m).includes(CARGOS[c])) fail_("Esta pessoa não está em treinamento em " + c + ". Atualize o app.", 400);
  if (ausente_(id, d)) fail_(m.nome + " marcou ausência neste período.", 400);
  if (rows_("Escala").some(s => s.data === d && s.membro === id) || outros.some(x => x.data === d && x.membro === id)) fail_(m.nome + " já está na escala deste dia.", 409);
  write_("Acompanha", outros.concat([{ data: d, cargo: c, membro: id }]));
  avisosAuto_(true, null, n => n.k === "tre:" + d + ":" + c);   // escala já finalizada: a pessoa recebe na hora
  return true;
}

// ---------- Finalizar várias datas de uma vez (ser-v20): cada pessoa recebe UM aviso com todas as datas dela ----------
function mesFinalizar_(me, r) {
  need_(me, ["admin", "lider"]);
  const hoje = today_(), pedidas = [...new Set((r.dates || []).filter(d => validDate_(d) && d >= hoje))].sort().slice(0, 40);
  const evs = rows_("Eventos"), sc = rows_("Escala"), ac = rows_("Acompanha"), mem = rows_("Membros");
  const datas = pedidas.filter(d => { const e = evs.find(x => x.data === d); return e && e.publicado !== "1" && cargosDo_(e).length && sc.some(s => s.data === d); });
  if (!datas.length) return { total: 0, avisados: 0 };
  write_("Eventos", evs.map(e => datas.includes(e.data) ? Object.assign(e, { publicado: "1" }) : e));
  const por = {}, junto = (id, d, t) => { const p = por[id] = por[id] || {}; (p[d] = p[d] || []).push(t); };
  sc.filter(s => datas.includes(s.data) && s.status !== "pendente").forEach(s => junto(s.membro, s.data, s.cargo));   // quem falta confirmar já recebeu o convite
  ac.filter(x => datas.includes(x.data)).forEach(x => junto(x.membro, x.data, x.cargo + " (em treinamento)"));
  const mes = MESES[Number(datas[0].slice(5, 7)) - 1], ids = Object.keys(por).map(Number);
  avisa_(ids, id => ({ title: "Escala de " + mes, tag: "mes:" + datas[0], url: "./?aba=escala",
    body: "Você serve em: " + Object.keys(por[id]).sort().map(d => d.slice(8) + "/" + d.slice(5, 7) + " (" + por[id][d].join(", ") + ")").join("; ") + ". Abra o Ser para ver e confirmar." }), "escala", "");
  // o resumo já avisou: não repete "Você está na escala" para as datas próximas
  const fim = today_(14), agora = nowStr_(), log = rows_("Avisos"), extra = [];
  const marca = (membro, chave, data) => { if (!log.some(l => l.membro === membro && l.chave === chave)) extra.push({ chave, membro, tipo: "escala", data, titulo: "Você está na escala", criado: agora, email: "via resumo", visto: "", push: "" }); };
  datas.filter(d => d <= fim).forEach(d => {
    ids.forEach(id => { const cg = sc.filter(s => s.data === d && s.membro === id && s.status !== "pendente").map(s => s.cargo); if (cg.length) marca(id, "esc:" + d + ":" + cg.sort().join("+"), d); });
    ac.filter(x => x.data === d).forEach(x => marca(x.membro, "tre:" + d + ":" + x.cargo, d));
  });
  if (extra.length) write_("Avisos", log.concat(extra));
  const h = Number(Utilities.formatDate(new Date(), TZ, "H"));
  if (datas.includes(today_(1)) && h >= 9) remind_(1, "D-1");
  if (datas.includes(hoje) && h >= 7) remind_(0, "D0");
  avisosAuto_(true, null, n => n.type === "repertorio" && datas.includes(n.date));
  return { total: datas.length, avisados: ids.length };
}

// ---------- Backup semanal (ser-v20): uma planilha nova na pasta "Ser - Backups" do Drive ----------
// Lê os dados de onde o app estiver usando (Supabase ou planilha). Roda junto com o gatilho de hora em hora: não precisa de setup.
const BACKUPS_GUARDADOS = 12;   // cópias semanais guardadas (cerca de 3 meses); as mais antigas vão para a lixeira do Drive
function pastaBackup_() {
  const id = P_().getProperty("DIR_BKP");
  if (id) try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { console.error(e.message); }
  const f = DriveApp.createFolder("Ser - Backups");
  P_().setProperty("DIR_BKP", f.getId());
  return f;
}
function fazBackup_(prefixo) {
  const nomes = Object.keys(SHEETS), nome = prefixo + " " + nowStr_().replace(":", "h");
  const dados = locked_(() => { Object.keys(MEMO_).forEach(k => delete MEMO_[k]); return nomes.map(n => rows_(n)); });   // lê tudo de uma vez; a gravação do arquivo não trava o app
  if (!dados[nomes.indexOf("Membros")].length) throw new Error("nenhum membro encontrado: backup não gravado");
  const ss = SpreadsheetApp.create(nome), arq = DriveApp.getFileById(ss.getId());
  try {
    nomes.forEach((n, i) => {
      const h = SHEETS[n], v = [h].concat(dados[i].map(o => h.map(k => (o[k] === undefined || o[k] === null) ? "" : String(o[k]))));
      const s = i ? ss.insertSheet(n) : ss.getSheets()[0].setName(n);
      fit_(s, v.length);
      s.getRange(1, 1, v.length, h.length).setNumberFormat("@").setValues(v);
      if (s.getLastRow() !== v.length) throw new Error("a aba " + n + " ficou incompleta");   // confere antes de dar como pronto
    });
    arq.moveTo(pastaBackup_());
  } catch (e) { try { arq.setTrashed(true); } catch (_) {} throw e; }
  return nome;
}
function backup_() {
  const nome = fazBackup_("Ser backup");
  P_().setProperty("BACKUP_ULTIMO", nowStr_()); P_().deleteProperty("BACKUP_ERRO");
  try {   // só mexe nas cópias que este backup criou (pelo nome)
    const it = pastaBackup_().getFiles(), l = [];
    while (it.hasNext()) { const f = it.next(); if (/^Ser backup \d{4}-\d{2}-\d{2} /.test(f.getName())) l.push(f); }
    l.sort((a, b) => a.getName() < b.getName() ? 1 : -1).slice(BACKUPS_GUARDADOS).forEach(f => f.setTrashed(true));
  } catch (e) { console.error(e.message); }
  return nome;
}
function backupSemanal_() {
  const hoje = today_(), ultimo = String(P_().getProperty("BACKUP_ULTIMO") || "").slice(0, 10);
  if (ultimo && diasEntre_(ultimo, hoje) < 7) return;
  if (P_().getProperty("BACKUP_TENTOU") === hoje) return;   // deu erro hoje: tenta de novo amanhã
  P_().setProperty("BACKUP_TENTOU", hoje);
  try { backup_(); }
  catch (e) {
    console.error("Backup: " + e.message); P_().setProperty("BACKUP_ERRO", String(e.message).slice(0, 200));
    locked_(() => avisa_(ativos_(rows_("Membros")).filter(m => m.funcao === "admin").map(m => m.id), { title: "O backup semanal falhou", body: "O Ser não conseguiu salvar a cópia dos dados no Drive e tenta de novo amanhã. Em Mais, toque em Fazer backup agora.", tag: "backup:" + hoje, url: "./?aba=mais" }, "backup", ""));
  }
}
function backupAgora_(me) {
  need_(me, ["admin"]);
  try { return { nome: backup_() }; }
  catch (e) { fail_("Não foi possível fazer o backup: " + e.message, 502); }
}
// Para rodar no editor: faz uma cópia agora
function fazerBackup() { Logger.log("Backup pronto na pasta Ser - Backups: " + backup_()); }
// Para rodar no editor, só em emergência: troca TODOS os dados do Ser pelos de um backup.
// Antes, crie a propriedade do script RESTAURAR com o nome exato do arquivo (ex.: Ser backup 2026-12-27 03h00).
function restaurarBackup() {
  const nome = P_().getProperty("RESTAURAR");
  if (!nome) throw new Error("Crie a propriedade do script RESTAURAR com o nome exato do backup (pasta Ser - Backups).");
  const it = pastaBackup_().getFilesByName(nome);
  if (!it.hasNext()) throw new Error("Não achei \"" + nome + "\" na pasta Ser - Backups.");
  const ss = SpreadsheetApp.openById(it.next().getId()), dados = {};
  Object.keys(SHEETS).forEach(n => { const s = ss.getSheetByName(n); if (s) dados[n] = linhas_(s); });   // aba que não existia no backup: fica como está
  if (!dados.Membros || !dados.Membros.length) throw new Error("Este backup não tem membros: nada foi mudado.");
  const antes = fazBackup_("Ser antes de restaurar");
  locked_(() => Object.keys(dados).forEach(n => write_(n, dados[n])));
  P_().deleteProperty("RESTAURAR");
  Logger.log("Pronto: dados de \"" + nome + "\" restaurados. O que havia antes ficou guardado em \"" + antes + "\".");
}

// ---------- Contagem de participação no mês (escalas finalizadas) ----------
function participacao_(me, r) {
  const mes = /^\d{4}-\d{2}$/.test(r.mes || "") ? r.mes : today_().slice(0, 7), see = ve_(me);
  const pubs = new Set(rows_("Eventos").filter(e => e.publicado === "1" && e.data.slice(0, 7) === mes).map(e => e.data));
  const sc = rows_("Escala").filter(s => pubs.has(s.data)), rec = rows_("Recusas").filter(x => x.data.slice(0, 7) === mes), hoje = today_();
  const acomp = rows_("Acompanha").filter(x => pubs.has(x.data));
  const pessoas = ativos_(rows_("Membros")).filter(m => see || m.id === me.id).map(m => {
    const meus = sc.filter(s => s.membro === m.id), datas = [...new Set(meus.map(s => s.data))];
    return { id: m.id, nome: m.nome, ministerios: minsDe_(m).filter(Boolean), vezes: datas.length, feitas: datas.filter(d => d < hoje).length,
      funcoes: meus.reduce((o, s) => (o[s.cargo] = (o[s.cargo] || 0) + 1, o), {}), recusas: rec.filter(x => x.membro === m.id).length,
      confirmadas: meus.filter(s => s.status === "ok").length, treinos: acomp.filter(x => x.membro === m.id).length };
  }).sort((a, b) => b.vezes - a.vezes || a.nome.localeCompare(b.nome));
  return { mes, cultos: pubs.size, pessoas };
}
// Limpeza (1 vez por dia, pelo gatilho de hora em hora): mantém a planilha leve
function limpeza_() {
  const hoje = today_();
  if (P_().getProperty("LIMPEZA") === hoje) return;
  P_().setProperty("LIMPEZA", hoje);
  const ano = today_(-365), seis = today_(-180), dois = today_(-60);
  const filtra = (n, f) => { const a = rows_(n), b = a.filter(f); if (b.length < a.length) write_(n, b); };
  filtra("Disponibilidade", a => a.data >= dois);
  filtra("Enviados", e => e.data >= dois);
  filtra("Avisos", a => String(a.criado || "").slice(0, 10) >= seis);
  filtra("Escala", x => x.data >= ano);
  filtra("Recusas", x => x.data >= ano);
  filtra("Trocas", x => x.data >= dois);
  filtra("Repertorio", x => x.data >= dois);
  filtra("Ausencias", x => x.fim >= dois);
  filtra("Acompanha", x => x.data >= ano);
  filtra("Eventos", e => e.data >= ano);
  filtra("Reunioes", x => String(x.inicio).slice(0, 10) >= ano);
}

// ---------- Arquivos no Google Drive ----------
function fileUpload_(me, r) {
  const name = String(r.name || "").replace(/[\\/]/g, "_").trim(), tipo = kindOf_(name);
  if (!name || !tipo || !r.data) fail_("Arquivo inválido (use imagem, vídeo ou áudio)", 400);
  const bytes = Utilities.base64Decode(r.data);
  if (bytes.length > 10 * 1024 * 1024) fail_("Arquivo maior que 10 MB", 413);
  const f = DriveApp.getFolderById(P_().getProperty("DIR_ARQ")).createFile(Utilities.newBlob(bytes, r.mime || "application/octet-stream", name));
  return locked_(() => {
    limpaMemo_();
    const row = { id: rows_("Arquivos").reduce((a, x) => Math.max(a, x.id), 0) + 1, nome: name, tipo, kb: Math.round(bytes.length / 1024), membro: me.id, data: today_(), drive: f.getId(), holyrics: "fila" };
    try { copiaHol_(row); } catch (e) { console.error("Holyrics (" + row.id + "): " + e.message); }   // o arquivo não se perde: fica na fila e o gatilho tenta de novo
    add_("Arquivos", row);
    P_().setProperty("ARQ_AVISAR", JSON.stringify(arqPend_().concat([{ id: row.id, m: me.id, t: Date.now() }])));
    return { id: row.id, holyrics: row.holyrics };
  });
}
// Copia para a pasta do Holyrics (sincronizada no computador do culto) e marca a linha; quem chama grava
function copiaHol_(row) {
  const root = DriveApp.getFolderById(P_().getProperty("DIR_HOL")), it = root.getFoldersByName(row.tipo);
  const dest = it.hasNext() ? it.next() : root.createFolder(row.tipo);
  row.holid = DriveApp.getFileById(row.drive).makeCopy(row.id + "-" + row.nome, dest).getId();   // número na frente: nomes iguais não se misturam
  row.holyrics = "ok";
}
// Gatilho de hora em hora: tenta de novo o que ficou na fila do Holyrics e avisa a Projeção se o app fechou antes de avisar.
// Arquivos antigos (sem "fila") não entram: só pelo botão Enviar ao Holyrics.
function arquivosAuto_() {
  try {
    limpaMemo_();
    rows_("Arquivos").filter(x => x.holyrics === "fila").slice(0, 20).forEach(f => locked_(() => {   // uma trava por arquivo: não segura o app
      limpaMemo_();
      const all = rows_("Arquivos"), x = all.find(y => y.id === f.id && y.holyrics === "fila");
      if (!x) return;   // já foi pelo botão ou foi apagado
      try { copiaHol_(x); } catch (e) { return console.error("Holyrics (" + x.id + "): " + e.message); }
      write_("Arquivos", all);
    }));
    const hh = Number(Utilities.formatDate(new Date(), TZ, "H"));
    if (hh < 7 || hh >= 21) return;
    locked_(() => arqAvisa_([...new Set(arqPend_().filter(p => Date.now() - p.t > 10 * 60000).map(p => p.m))]));   // 10 min: não corta um envio em andamento
  } catch (e) { console.error("Arquivos: " + e.message); }
}
// Lê os dados de novo: outra pessoa pode ter enviado ou apagado um arquivo enquanto esta chamada esperava a trava
function limpaMemo_() { Object.keys(MEMO_).forEach(k => delete MEMO_[k]); }
// Arquivos enviados que ainda não viraram aviso: [{ id, m: quem enviou, t: quando }]
function arqPend_() { try { return JSON.parse(P_().getProperty("ARQ_AVISAR") || "[]"); } catch (e) { return []; } }
// Um aviso só por envio (vários arquivos juntos) para quem está na Projeção do próximo culto com escala finalizada (até 7 dias)
function arqAvisa_(quem) {
  const pend = arqPend_(), meus = pend.filter(p => quem.includes(p.m));
  if (!meus.length) return 0;
  limpaMemo_();
  P_().setProperty("ARQ_AVISAR", JSON.stringify(pend.filter(p => !quem.includes(p.m))));   // tira antes de avisar: nunca avisa duas vezes
  const hoje = today_(), fim = today_(7), arqs = rows_("Arquivos"), mem = rows_("Membros");
  const esc = rows_("Escala").filter(s => s.cargo === "Projeção" && s.status !== "pendente");
  const ev = rows_("Eventos").filter(e => e.publicado === "1" && e.data >= hoje && e.data <= fim && esc.some(s => s.data === e.data)).sort((a, b) => a.data < b.data ? -1 : 1)[0];
  if (!ev) return 0;
  let n = 0;
  quem.forEach(q => {
    const l = arqs.filter(x => meus.some(p => p.m === q && p.id === x.id)), ids = [...new Set(esc.filter(s => s.data === ev.data && s.membro !== q).map(s => s.membro))];
    if (!l.length || !ids.length) return;
    const nome = ((mem.find(m => m.id === q) || {}).nome || "Alguém").split(" ")[0], um = l.length === 1;
    const tipos = [["Imagens", "imagem", "imagens"], ["Vídeos", "vídeo", "vídeos"], ["Áudios", "áudio", "áudios"]]
      .map(t => [l.filter(x => x.tipo === t[0]).length, t[1], t[2]]).filter(t => t[0]).map(t => t[0] + " " + (t[0] === 1 ? t[1] : t[2]));
    const oque = tipos.length > 1 ? tipos.slice(0, -1).join(", ") + " e " + tipos[tipos.length - 1] : tipos[0];
    avisa_(ids, { title: um ? "Arquivo novo para a Projeção" : "Arquivos novos para a Projeção",
      body: nome + " enviou " + oque + (um ? " (" + l[0].nome.slice(0, 80) + ")" : "") + ". " + (l.every(x => x.holyrics === "ok") ? (um ? "Já está" : "Já estão") + " na pasta do Holyrics." : um ? "Ainda está na fila do Holyrics." : "Parte ainda está na fila do Holyrics.") + " Você está na Projeção de " + fmtBr_(ev.data) + ".",
      tag: "arq:" + l[l.length - 1].id, url: "./?aba=arquivos" }, "arquivo", ev.data);
    n += ids.length;
  });
  return n;
}
function fileGet_(me, r) {
  const row = rows_("Arquivos").find(x => x.id === Number(r.id));
  if (!row) fail_("Arquivo não encontrado", 404);
  const blob = DriveApp.getFileById(row.drive).getBlob();
  return { name: row.nome, mime: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) };
}
// Quem está escalado na Projeção em escala finalizada de hoje até 7 dias à frente
function emProjecao_(me) {
  const hoje = today_(), fim = today_(7);
  const datas = rows_("Eventos").filter(e => e.publicado === "1" && e.data >= hoje && e.data <= fim).map(e => e.data);
  return rows_("Escala").some(s => s.cargo === "Projeção" && s.membro === me.id && datas.includes(s.data));
}
function canHol_(me) { return geral_(me) || me.funcao === "lider_proj" || emProjecao_(me); }
function fileHolyrics_(me, r) {   // envio pelo botão (arquivos antigos ou na fila): ADM, líder ou quem está na Projeção
  if (!canHol_(me)) fail_("O envio ao Holyrics é só para quem está escalado na Projeção, para o líder e para o ADM", 403);
  limpaMemo_();
  const all = rows_("Arquivos"), row = all.find(x => x.id === Number(r.id));
  if (!row) fail_("Arquivo não encontrado", 404);
  if (row.holyrics === "ok") return true;
  copiaHol_(row);
  write_("Arquivos", all);
  return true;
}

// Apagar: ADM e líder apagam qualquer arquivo; cada pessoa apaga os próprios. Vai para a lixeira do Drive (30 dias).
function fileDel_(me, r) {
  limpaMemo_();
  const all = rows_("Arquivos"), row = all.find(x => x.id === Number(r.id));
  if (!row) fail_("Arquivo não encontrado", 404);
  if (!["admin", "lider"].includes(me.funcao) && row.membro !== me.id) fail_("Sem permissão", 403);
  try { DriveApp.getFileById(row.drive).setTrashed(true); } catch (e) { console.error(e.message); }
  if (row.holyrics === "ok") {   // também remove a cópia da pasta do Holyrics (só a deste arquivo)
    try {
      if (row.holid) DriveApp.getFileById(row.holid).setTrashed(true);
      else {   // cópias antigas (antes da ser-v15): pelo nome, só uma
        const it = DriveApp.getFolderById(P_().getProperty("DIR_HOL")).getFoldersByName(row.tipo);
        if (it.hasNext()) { const fs = it.next().getFilesByName(row.nome); if (fs.hasNext()) fs.next().setTrashed(true); }
      }
    } catch (e) { console.error(e.message); }
  }
  write_("Arquivos", all.filter(x => x.id !== row.id));
  return true;
}

// ---------- Lembretes (1 dia antes e no dia): no celular; por e-mail para quem não ativou ----------
function lembreteD1() { locked_(() => remind_(1, "D-1")); }
function lembreteD0() { locked_(() => remind_(0, "D0")); }
function remind_(offset, kind) {
  const date = today_(offset), ev = rows_("Eventos").find(e => e.data === date && e.publicado === "1");
  if (!ev) return;
  const mem = rows_("Membros"), sent = rows_("Enviados"), por = {}, falta = {};
  rows_("Escala").filter(s => s.data === date).forEach(s => { (por[s.membro] = por[s.membro] || []).push(s.cargo); if (s.status !== "ok") falta[s.membro] = true; });
  const escDia = rows_("Escala");
  rows_("Acompanha").filter(x => x.data === date).forEach(x => (por[x.membro] = por[x.membro] || []).push(rotuloTreino_(x, escDia, mem)));   // em treinamento também recebe o lembrete
  const link = P_().getProperty("APP_URL");
  Object.keys(por).forEach(id => {
    const m = mem.find(x => x.id === Number(id));
    if (!m || !serveAqui_(m)) return;
    if (sent.some(x => x.data === date && x.membro === m.id && x.tipo === kind)) return;
    const quando = kind === "D-1" ? "amanhã" : "hoje", chave = "lembrete:" + kind + ":" + date;
    const reg = (email, push, tit) => add_("Avisos", { chave, membro: m.id, tipo: "lembrete", data: date, titulo: tit || (kind === "D-1" ? "Lembrete: amanhã" : "Lembrete: hoje"), criado: nowStr_(), email, visto: "", push });
    const conf = kind === "D-1" && falta[id];   // véspera e ainda não confirmou: pede a confirmação
    const p = pushPara_(m.id, { title: kind === "D-1" ? (conf ? "Amanhã você serve: confirme" : "Amanhã você serve") : "Hoje você serve",
      body: fmtBr_(date) + (ev.titulo ? " · " + ev.titulo : "") + ": " + por[id].join(", ") + "." + (ev.obs ? " Observação do líder: " + ev.obs : "") + (conf ? " Toque para confirmar sua participação." : ""), tag: chave, url: "./?aba=inicio" });
    if (p.n) { add_("Enviados", { data: date, membro: m.id, tipo: kind }); reg("via push", p.st); return; }
    if (m.aceite !== "1" || !m.email) return;
    const html = "<p>Olá, " + h_(m.nome.split(" ")[0]) + "!</p><p>Lembrete: " + quando + " (" + fmtBr_(date) + (ev.titulo ? " · " + h_(ev.titulo) : "") + ") você serve como <b>" + por[id].join(", ") + "</b>.</p>"
      + (conf ? "<p><b>Abra o Ser e confirme sua participação.</b></p>" : "")
      + (ev.obs ? "<p>Observação do líder: " + h_(ev.obs) + "</p>" : "") + (link ? "<p><a href='" + link + "'>Abrir o Ser</a></p>" : "");
    try {
      MailApp.sendEmail({ to: m.email, name: "Ser", subject: "Ser: você serve " + quando + " (" + fmtBr_(date) + ")", body: "Olá, " + m.nome.split(" ")[0] + "! Lembrete: " + quando + " (" + fmtBr_(date) + ") você serve como " + por[id].join(", ") + "." + (ev.obs ? " Observação do líder: " + ev.obs : ""), htmlBody: html });
      add_("Enviados", { data: date, membro: m.id, tipo: kind });
      reg("enviado", p.st);
    } catch (e) {
      console.error("Falha ao enviar para " + m.email + ": " + e.message);
      reg("falha: " + e.message, p.st, "Lembrete");
    }
  });
}

// ======================================================================
// ---------- Notificações no celular (Web Push, sem serviço pago) ----------
// O servidor assina (VAPID/ES256) e criptografa (aes128gcm) cada notificação e entrega direto
// ao serviço de push do aparelho (Google no Android/Chrome, Apple no iPhone, Mozilla no Firefox).
// Rode a função ativarPush uma vez no editor para autorizar e conferir.
// ======================================================================
const EC_P = BigInt("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff");
const EC_N = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
const EC_B = BigInt("0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b");
const EC_G = [BigInt("0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"), BigInt("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")];
const B0 = BigInt(0), B1 = BigInt(1), B2 = BigInt(2), B3 = BigInt(3), B4 = BigInt(4), B8 = BigInt(8);
const md_ = (a, m) => { const r = a % m; return r < B0 ? r + m : r; };
function inv_(a, m) { let [x, y, u, v] = [B0, B1, md_(a, m), m]; while (u !== B0) { const q = v / u; [v, u] = [u, v - q * u]; [x, y] = [y, x - q * y]; } return md_(x, m); }
// Pontos em coordenadas jacobianas [X, Y, Z]; Z = 0 é o infinito
function ecDbl_(P) {
  const [X, Y, Z] = P; if (Y === B0 || Z === B0) return [B0, B1, B0];
  const p = EC_P, YY = Y * Y % p, S = B4 * X % p * YY % p, ZZ = Z * Z % p;
  const M = B3 * md_(X - ZZ, p) % p * md_(X + ZZ, p) % p;
  const X3 = md_(M * M - B2 * S, p);
  return [X3, md_(M * md_(S - X3, p) - B8 * YY % p * YY, p), B2 * Y % p * Z % p];
}
function ecAdd_(P, Q) {
  if (P[2] === B0) return Q; if (Q[2] === B0) return P;
  const p = EC_P, Z1Z1 = P[2] * P[2] % p, Z2Z2 = Q[2] * Q[2] % p;
  const U1 = P[0] * Z2Z2 % p, U2 = Q[0] * Z1Z1 % p, S1 = P[1] * Q[2] % p * Z2Z2 % p, S2 = Q[1] * P[2] % p * Z1Z1 % p;
  if (U1 === U2) return S1 === S2 ? ecDbl_(P) : [B0, B1, B0];
  const H = md_(U2 - U1, p), R = md_(S2 - S1, p), HH = H * H % p, HHH = H * HH % p, V = U1 * HH % p;
  const X3 = md_(R * R - HHH - B2 * V, p);
  return [X3, md_(R * md_(V - X3, p) - S1 * HHH, p), P[2] * Q[2] % p * H % p];
}
function ecMul_(k, pt) {
  let R = [B0, B1, B0], Q = [pt[0], pt[1], B1];
  for (const bit of k.toString(2)) { R = ecDbl_(R); if (bit === "1") R = ecAdd_(R, Q); }
  if (R[2] === B0) throw new Error("ponto no infinito");
  const zi = inv_(R[2], EC_P), zi2 = zi * zi % EC_P;
  return [R[0] * zi2 % EC_P, R[1] * zi2 % EC_P * zi % EC_P];
}
const onCurve_ = pt => md_(pt[1] * pt[1] - (pt[0] * pt[0] % EC_P * pt[0] - B3 * pt[0] + EC_B), EC_P) === B0;
// Bytes: sempre números 0..255 aqui dentro; o Apps Script usa -128..127 nas funções dele
const u8_ = a => Array.from(a, x => x & 255);
const s8_ = a => a.map(x => (x > 127 ? x - 256 : x));
const txt_ = s => u8_(Utilities.newBlob(String(s)).getBytes());
const b64u_ = a => Utilities.base64EncodeWebSafe(s8_(a)).replace(/=+$/, "");
const unb64u_ = s => u8_(Utilities.base64DecodeWebSafe(String(s) + "===".slice((String(s).length + 3) % 4)));
const big_ = a => a.length ? BigInt("0x" + a.map(x => (x < 16 ? "0" : "") + x.toString(16)).join("")) : B0;
const bytes_ = (n, len) => { const h = n.toString(16).padStart(len * 2, "0"), o = []; for (let i = 0; i < len * 2; i += 2) o.push(parseInt(h.slice(i, i + 2), 16)); return o; };
const sha256_ = a => u8_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s8_(a)));
const hmac_ = (key, data) => u8_(Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_256, s8_(data), s8_(key)));
let RND_ = 0;
function rnd_(n) {   // bytes aleatórios: UUIDs do Google (aleatórios) passados por SHA-256
  let o = [];
  while (o.length < n) o = o.concat(sha256_(txt_(Utilities.getUuid() + Utilities.getUuid() + Date.now() + ":" + (RND_++))));
  return o.slice(0, n);
}
const pubBytes_ = pt => [4].concat(bytes_(pt[0], 32), bytes_(pt[1], 32));
function ptFrom_(a) {
  a = u8_(a);
  if (a.length !== 65 || a[0] !== 4) throw new Error("chave pública inválida");
  const pt = [big_(a.slice(1, 33)), big_(a.slice(33))];
  if (!onCurve_(pt)) throw new Error("chave fora da curva");
  return pt;
}
// Assinatura ECDSA P-256 com k determinístico (RFC 6979): não depende de sorteio
function ecdsa_(d, msg) {
  const h = sha256_(msg), z = big_(h), x = bytes_(d, 32), h2 = bytes_(md_(z, EC_N), 32);
  let V = new Array(32).fill(1), K = new Array(32).fill(0);
  K = hmac_(K, V.concat([0], x, h2)); V = hmac_(K, V);
  K = hmac_(K, V.concat([1], x, h2)); V = hmac_(K, V);
  for (;;) {
    V = hmac_(K, V);
    const k = big_(V);
    if (k > B0 && k < EC_N) {
      const r = md_(ecMul_(k, EC_G)[0], EC_N);
      if (r !== B0) { const s = inv_(k, EC_N) * md_(z + r * d, EC_N) % EC_N; if (s !== B0) return bytes_(r, 32).concat(bytes_(s, 32)); }
    }
    K = hmac_(K, V.concat([0])); V = hmac_(K, V);
  }
}
function ecdsaOk_(pub, msg, sig) {
  const z = big_(sha256_(msg)), r = big_(sig.slice(0, 32)), s = big_(sig.slice(32));
  if (r <= B0 || r >= EC_N || s <= B0 || s >= EC_N) return false;
  const w = inv_(s, EC_N), P = ecAdd_(jac_(ecMul_(z * w % EC_N, EC_G)), jac_(ecMul_(r * w % EC_N, pub)));
  if (P[2] === B0) return false;
  const zi = inv_(P[2], EC_P);
  return md_(P[0] * zi % EC_P * zi, EC_P) % EC_N === r;
}
const jac_ = pt => [pt[0], pt[1], B1];
// ---- AES-128-GCM (só cifrar) ----
const SBOX_ = (() => {
  const s = new Array(256), p = [], l = [];
  for (let i = 0, x = 1; i < 256; i++) { p[i] = x; l[x] = i; x ^= (x << 1) ^ (x & 128 ? 0x11b : 0); x &= 255; }
  for (let i = 0; i < 256; i++) {
    let b = i ? p[255 - l[i]] : 0, r = b;
    for (let k = 0; k < 4; k++) { b = ((b << 1) | (b >> 7)) & 255; r ^= b; }
    s[i] = r ^ 0x63;
  }
  return s;
})();
function aesKeys_(key) {
  const w = key.slice(); let rc = 1;
  for (let i = 16; i < 176; i += 4) {
    let t = w.slice(i - 4, i);
    if (i % 16 === 0) { t = [SBOX_[t[1]] ^ rc, SBOX_[t[2]], SBOX_[t[3]], SBOX_[t[0]]]; rc = (rc << 1) ^ (rc & 128 ? 0x11b : 0); }
    for (let j = 0; j < 4; j++) w[i + j] = w[i - 16 + j] ^ t[j];
  }
  return w;
}
const xt_ = b => ((b << 1) ^ (b & 128 ? 0x11b : 0)) & 255;
function aesBlock_(w, inp) {
  let s = inp.map((b, i) => b ^ w[i]);
  for (let r = 1; r <= 10; r++) {
    s = s.map(b => SBOX_[b]);
    const t = new Array(16);
    for (let c = 0; c < 4; c++) for (let row = 0; row < 4; row++) t[c * 4 + row] = s[((c + row) % 4) * 4 + row];
    s = t;
    if (r < 10) for (let c = 0; c < 4; c++) {
      const a = s.slice(c * 4, c * 4 + 4), e = a[0] ^ a[1] ^ a[2] ^ a[3];
      for (let i = 0; i < 4; i++) s[c * 4 + i] = a[i] ^ e ^ xt_(a[i] ^ a[(i + 1) % 4]);
    }
    s = s.map((b, i) => b ^ w[r * 16 + i]);
  }
  return s;
}
const GR_ = BigInt("0xe1") << BigInt(120);
function gmul_(x, y) {
  let z = B0, v = y;
  for (let i = 127; i >= 0; i--) {
    if ((x >> BigInt(i)) & B1) z ^= v;
    v = (v & B1) ? (v >> B1) ^ GR_ : v >> B1;
  }
  return z;
}
function aesGcm_(key, iv, pt) {
  const w = aesKeys_(key), H = big_(aesBlock_(w, new Array(16).fill(0)));
  const ctr = n => iv.concat(bytes_(BigInt(n), 4));
  const ct = [];
  for (let i = 0; i < pt.length; i += 16) {
    const ks = aesBlock_(w, ctr(2 + i / 16)), blk = pt.slice(i, i + 16);
    blk.forEach((b, j) => ct.push(b ^ ks[j]));
  }
  let g = B0;
  for (let i = 0; i < ct.length; i += 16) { const blk = ct.slice(i, i + 16); while (blk.length < 16) blk.push(0); g = gmul_(g ^ big_(blk), H); }
  g = gmul_(g ^ BigInt(ct.length * 8), H);   // tamanhos: sem dados extras, só o texto cifrado
  const tag = bytes_(g, 16), j0 = aesBlock_(w, ctr(1));
  return ct.concat(tag.map((b, i) => b ^ j0[i]));
}
// ---- Chaves VAPID: derivadas do SECRET (fixas; não precisam ser guardadas) ----
function vapid_() {
  const d = md_(big_(hmac_(txt_(secret_()), txt_("ser-vapid-1"))), EC_N - B1) + B1;
  let pub = P_().getProperty("VAPID_PUB");
  if (!pub) { pub = b64u_(pubBytes_(ecMul_(d, EC_G))); P_().setProperty("VAPID_PUB", pub); }
  return { d, pub };
}
const JWT_ = {};
function vapidAuth_(endpoint) {
  const aud = endpoint.match(/^https:\/\/[^/]+/)[0];
  if (JWT_[aud]) return JWT_[aud];
  const c = CacheService.getScriptCache(), ck = "jwt:" + aud, salvo = c.get(ck);   // a Apple pede para não renovar mais de 1 vez por hora
  if (salvo) return (JWT_[aud] = salvo);
  const v = vapid_(), sub = P_().getProperty("PUSH_SUB") || P_().getProperty("APP_URL") || "mailto:ser@example.com";
  const enc = o => b64u_(txt_(JSON.stringify(o)));
  const body = enc({ typ: "JWT", alg: "ES256" }) + "." + enc({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub });   // vale 12 h (máximo da Apple: 24 h)
  JWT_[aud] = "vapid t=" + body + "." + b64u_(ecdsa_(v.d, txt_(body))) + ", k=" + v.pub;
  c.put(ck, JWT_[aud], 6 * 3600);
  return JWT_[aud];
}
// Criptografa a mensagem para um aparelho (RFC 8291, aes128gcm)
function cifra_(sub, texto) {
  const ua = unb64u_(sub.p256dh), auth = unb64u_(sub.auth), uaPt = ptFrom_(ua);
  const eph = md_(big_(rnd_(32)), EC_N - B1) + B1, asPub = pubBytes_(ecMul_(eph, EC_G));
  const shared = bytes_(ecMul_(eph, uaPt)[0], 32);
  const prkKey = hmac_(auth, shared);
  const ikm = hmac_(prkKey, txt_("WebPush: info").concat([0], ua, asPub, [1]));
  const salt = rnd_(16), prk = hmac_(salt, ikm);
  const cek = hmac_(prk, txt_("Content-Encoding: aes128gcm").concat([0, 1])).slice(0, 16);
  const nonce = hmac_(prk, txt_("Content-Encoding: nonce").concat([0, 1])).slice(0, 12);
  const ct = aesGcm_(cek, nonce, txt_(texto).concat([2]));
  return salt.concat([0, 0, 16, 0], [65], asPub, ct);
}
// Envia uma notificação para todos os aparelhos ativos da pessoa. Devolve quantos receberam.
// msg: { title, body, tag, url }
function pushPara_(membro, msg, ttl) {
  const all = rows_("Aparelhos"), subs = all.filter(s => s.membro === membro && s.endpoint);
  if (!subs.length) return { n: 0, st: "sem aparelho" };
  const texto = JSON.stringify({ title: String(msg.title || "Ser").slice(0, 80), body: String(msg.body || "").slice(0, 400), tag: msg.tag || "", url: msg.url || "./?aba=avisos", ts: Date.now() });
  const reqs = [], ok = [], erros = [], vivos = {};
  subs.forEach(s => {
    try {
      reqs.push({ url: s.endpoint, method: "post", contentType: "application/octet-stream", muteHttpExceptions: true, followRedirects: false,
        headers: { TTL: String(ttl || 43200), Urgency: "high", "Content-Encoding": "aes128gcm", Authorization: vapidAuth_(s.endpoint) },
        payload: s8_(cifra_(s, texto)), __s: s });
    } catch (e) { erros.push(e.message); vivos[s.endpoint] = "ruim"; }
  });
  let res = [];
  try { res = reqs.length ? UrlFetchApp.fetchAll(reqs.map(r => { const c = Object.assign({}, r); delete c.__s; return c; })) : []; }
  catch (e) { return { n: 0, st: "falha: " + e.message }; }
  const agora = nowStr_();
  res.forEach((r, i) => {
    const c = r.getResponseCode(), s = reqs[i].__s;
    if (c >= 200 && c < 300) { ok.push(s); vivos[s.endpoint] = "ok"; }
    else if (c === 404 || c === 410) { vivos[s.endpoint] = "saiu"; }   // aparelho desativou: remove
    else { erros.push(c + " " + String(r.getContentText()).slice(0, 80)); vivos[s.endpoint] = "erro " + c; }
  });
  write_("Aparelhos", all.filter(s => vivos[s.endpoint] !== "saiu" && vivos[s.endpoint] !== "ruim").map(s =>
    vivos[s.endpoint] === "ok" ? Object.assign(s, { ultimo: agora, status: "ok" }) : vivos[s.endpoint] ? Object.assign(s, { status: vivos[s.endpoint] }) : s));
  if (ok.length) return { n: ok.length, st: "enviado" + (ok.length > 1 ? " (" + ok.length + " aparelhos)" : "") };
  return { n: 0, st: erros.length ? "falha: " + erros[0] : "sem aparelho" };
}
// ---- Ações do app ----
function pushSub_(me, r) {   // o aparelho ativou as notificações
  const s = r.sub || {}, k = s.keys || {};
  if (!/^https:\/\//.test(s.endpoint || "") || !k.p256dh || !k.auth) fail_("Assinatura de notificação inválida", 400);
  ptFrom_(unb64u_(k.p256dh));
  if (r.app && /^https:\/\//.test(r.app) && !P_().getProperty("PUSH_SUB")) P_().setProperty("PUSH_SUB", String(r.app).slice(0, 200));
  const all = rows_("Aparelhos").filter(x => x.endpoint !== s.endpoint);
  all.push({ membro: me.id, endpoint: s.endpoint, p256dh: k.p256dh, auth: k.auth, aparelho: String(r.ua || "").slice(0, 40), criado: nowStr_(), ultimo: "", status: "novo" });
  write_("Aparelhos", all);
  return { aparelhos: all.filter(x => x.membro === me.id).length };
}
function pushUnsub_(me, r) {
  write_("Aparelhos", rows_("Aparelhos").filter(x => !(x.endpoint === r.endpoint && x.membro === me.id)));
  return true;
}
function pushTeste_(me) {
  const p = pushPara_(me.id, { title: "Notificações do Ser ativadas", body: "Tudo certo! É assim que os avisos de escala vão chegar neste celular.", tag: "teste", url: "./?aba=avisos" }, 600);
  if (!p.n) fail_(p.st === "sem aparelho" ? "Nenhum aparelho seu está com notificações ativas." : "O serviço de notificação recusou: " + p.st.replace(/^falha: /, ""), 502);
  return { n: p.n };
}
// Rode no editor uma vez (Executar > ativarPush): autoriza o envio e confere a criptografia neste servidor
function ativarPush() {
  const v = vapid_(), t0 = Date.now(), msg = txt_("teste do Ser"), sig = ecdsa_(v.d, msg);
  if (!ecdsaOk_(ptFrom_(unb64u_(v.pub)), msg, sig)) throw new Error("Falha no teste da assinatura");
  sh_("Aparelhos");
  Logger.log("Notificações prontas (teste em " + (Date.now() - t0) + " ms). Chave pública: " + v.pub);
}
