// Liga o app ao servidor do Google Apps Script (planilha + Drive + e-mail).
const TK = "ser_token";
let token = null, codeFor = "", codeMail = "", offline = false;
try { token = localStorage.getItem(TK); } catch (e) {}
S = { members: [], avail: {}, scale: {}, status: {}, notes: {}, pub: {}, funcs: {}, meets: [], sugs: [], files: [], extra: [], recusas: [], trocas: [], checklist: {}, rep: {}, ausencias: [], treinos: [], acompanha: [], nid: 10 };
me = null;

const KIND = { "Imagens": "Imagem", "Vídeos": "Vídeo", "Áudios": "Áudio" };
const cargoIdx = n => CARGOS.findIndex(c => c[0] === n);

// Chamada ao servidor. Sem cabeçalhos extras (evita bloqueio de CORS no Apps Script).
const guardaCache = () => { try { localStorage.setItem("ser_cache", JSON.stringify({ S, me })); } catch (e) {} };
async function call(a, p = {}) {
  const url = window.SER_API;
  if (!url || url.indexOf("COLE_AQUI") >= 0) { const x = new Error("O endereço do servidor ainda não foi configurado (config.js)."); x.cfg = true; throw x; }
  let r;
  try { r = await fetch(url, { method: "POST", body: JSON.stringify(Object.assign({ a, t: token }, p)) }); }
  catch (e) { const x = new Error("Sem conexão. Tente de novo."); x.net = true; throw x; }
  let d;
  try { d = await r.json(); } catch (e) { throw new Error("Resposta inválida do servidor."); }
  if (!d.ok) {
    const x = new Error(d.erro || "Erro no servidor"); x.status = d.status;
    if (d.status === 401 && token && !["verify", "code", "register"].includes(a)) sair();   // login vencido: volta para a tela de entrada (as notificações continuam)
    throw x;
  }
  if (me && !["state", "code", "verify", "register", "file.get"].includes(a)) guardaCache();
  return d.data;
}
// Fila de gravações: uma de cada vez e sempre com o estado mais recente da tela.
// Evita que uma resposta atrasada do Google desfaça a anterior (ex.: escala "desfinalizada", data que some).
const FILA = {};
function enfileira(chave, enviar) {
  const f = FILA[chave] || (FILA[chave] = { vai: null, denovo: false });
  if (f.vai) { f.denovo = true; return Promise.resolve(); }   // já tem uma indo: a próxima sai com o estado final
  f.vai = (async () => { try { do { f.denovo = false; await enviar(); } while (f.denovo); } finally { f.vai = null; } })();
  return f.vai;
}

async function carregar(vale) {   // vale: se devolver false, a tela mudou enquanto a resposta vinha e ela é descartada
  const s = await call("state");
  if (vale && !vale()) return;
  const antes = me && { av: S.avail[me.id] || [], aus: (S.ausencias || []).filter(a => a.membro === me.id) };
  const toM = m => ({ id: m.id, name: m.name, phone: m.phone || "", email: m.email || "", birth: m.birth || "", role: m.role, min: m.ministries, sabe: m.sabe, foraAuto: m.foraAuto });
  if (s.token) { token = s.token; try { localStorage.setItem(TK, token); } catch (e) {} }   // login renovado sozinho
  me = toM(s.me);
  S.members = s.members.map(m => m.id === me.id ? me : toM(m));
  if (!S.members.includes(me)) S.members.push(me);
  S.avail = {}; S.scale = {}; S.status = {}; S.notes = {}; S.pub = {}; S.funcs = {}; S.extra = [];
  s.events.forEach(e => {
    if (e.funcoes) S.funcs[e.date] = e.funcoes;
    if (e.title && e.title !== holiday(e.date)) S.extra.push({ date: e.date, title: e.title });
    if (e.published) S.pub[e.date] = true;
    if (e.note) S.notes[e.date] = e.note;
    const sc = {};
    Object.entries(e.scale || {}).forEach(([c, id]) => { const i = cargoIdx(c); if (i >= 0) sc[i] = id; });
    if (Object.keys(sc).length) S.scale[e.date] = sc;
    if (s.fv && !e.funcoes && FVS.some(c => (e.scale || {})[c])) S.funcs[e.date] = CARGOS.map(c => c[0]).filter(c => naEscala(c) && c !== FV).join(",");   // data antiga, já com alguém na foto ou no vídeo: continua com as duas vagas
    const st = {};
    Object.entries(e.status || {}).forEach(([c, v]) => { const i = cargoIdx(c); if (i >= 0) st[i] = v; });
    if (Object.keys(st).length) S.status[e.date] = st;
  });
  S.recusas = s.recusas || []; S.trocas = s.trocas || []; S.checklist = s.checklist || {};
  S.fv = !!s.fv;   // servidor já atualizado para a ser-v24
  S.v20 = !!s.ausencias;   // servidor já atualizado para a ser-v20
  S.ausencias = s.ausencias || []; S.treinos = s.treinos || []; S.acompanha = s.acompanha || []; S.backup = s.backup || null;
  S.rep = {}; (s.reps || []).forEach(x => { S.rep[x.date] = x; });
  (s.availability || []).forEach(a => (S.avail[a.membro] = S.avail[a.membro] || []).push(a.data));
  AUS_SRV = S.ausencias.filter(a => a.membro === me.id).map(a => Object.assign({}, a));
  S.avail[me.id] = s.mine;
  if (FILA.disp && FILA.disp.vai && antes) { S.avail[me.id] = antes.av; S.ausencias = S.ausencias.filter(a => a.membro !== me.id).concat(antes.aus); }   // ainda gravando os dias: a tela não volta atrás
  S.convite = s.convite;
  S.soVer = !!s.soVer;   // servidor já atualizado para a ser-v31
  S.canHol = !!s.canHol; S.holAuto = !!s.holAuto; S.notifs = s.notifs || []; S.push = s.push || null;
  // Convite antes de a escala ser finalizada: o servidor só manda o aviso. Aqui ele entra na escala da pessoa, para aparecer no topo do Início.
  // Depois do "Confirmar" o aviso some do servidor; quem lembra até a escala ser finalizada é o próprio celular.
  if (!canSee() && !soVe()) {
    const poe = (d, l, st) => l.forEach(c => {
      const i = cargoIdx(c), sc = S.scale[d] = S.scale[d] || {}, es = S.status[d] = S.status[d] || {};
      if (i >= 0 && !sc[i]) { sc[i] = me.id; es[i] = st; }
    });
    S.notifs.filter(n => n.type === "convite").forEach(n => poe(n.date, n.text.split(": ").pop().replace(/\. Confirme.*$/, "").split(", "), "pendente"));
    const cf = confLoc();
    Object.keys(cf).forEach(d => { if (d < hojeL() || S.pub[d] || cf[d].id !== me.id) delete cf[d]; else poe(d, cf[d].l, "ok"); });
    guardaConf(cf);
  }
  S.meets = s.meetings.map(x => ({ id: x.id, title: x.title, date: x.date, min: x.min })); S.sugs = s.suggestions || [];
  S.files = s.files.map(f => ({ id: f.id, name: f.name, kb: f.kb, by: f.by || "—", kind: KIND[f.kind] || f.kind, hol: f.holyrics, mid: f.mid, off: false }));
  await Promise.all(S.files.map(async f => { try { f.off = !!(await idbGet(f.id)); } catch (e) {} }));
  offline = false;
  guardaCache();
}

function R() {
  buildDays();
  const a = document.getElementById("app");
  a.innerHTML = me ? shell() : login();
  if (me) dicaIOS(a);
  if (offline) a.insertAdjacentHTML("afterbegin", '<div style="background:#6FE3C4;color:#06302F;padding:6px 12px;font-size:13px;text-align:center">Sem conexão: mostrando os últimos dados salvos.</div>');
  numeroIcone();
}
// Número de avisos no ícone do app (iPhone instalado e Android/Chrome)
function numeroIcone() {
  if (!("setAppBadge" in navigator)) return;
  const n = me ? naoLidas().length : 0;
  (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}
const atualizaBadge0 = atualizaBadge;
atualizaBadge = function () { atualizaBadge0(); numeroIcone(); };
// Versão nova publicada: aviso com botão Atualizar
let novaVersao = false, swTinha = false;
if ("serviceWorker" in navigator) {
  swTinha = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!swTinha) { swTinha = true; return; } novaVersao = true; R(); });
}
cardNovaVersao = () => novaVersao ? `<div class="aviso" style="border-left-color:var(--au)"><h4>Nova versão do Ser</h4><p>Toque em Atualizar para usar a versão mais nova.</p><div class="acts"><button class="btn sm gold" onclick="location.reload()">Atualizar</button></div></div>` : "";
// Android: instalar com 1 toque
let pedidoInstalar = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); pedidoInstalar = e; if (me) R(); });
window.addEventListener("appinstalled", () => { pedidoInstalar = null; if (me) R(); });
cardInstalar = inicio => {
  if (!pedidoInstalar || instalado()) return "";
  if (inicio) { let nao = 0; try { nao = Number(localStorage.getItem("ser_inst_nao") || 0); } catch (e) {} if (Date.now() - nao < 14 * 864e5) return ""; }
  return `<div class="aviso" style="border-left-color:var(--au)"><h4>Instale o Ser no celular</h4><p>Ele fica com ícone na tela inicial e abre como um app, mais rápido.</p><div class="acts"><button class="btn sm gold" onclick="instalarApp()">Instalar o Ser</button>${/android/i.test(navigator.userAgent) ? `<a class="btn sm ghost" href="baixar.html">Baixar o aplicativo</a>` : ""}${inicio ? `<button class="btn sm ghost" onclick="try{localStorage.setItem('ser_inst_nao',Date.now())}catch(e){};R()">Agora não</button>` : ""}</div></div>`;
};
async function instalarApp() { const p = pedidoInstalar; if (!p) return; pedidoInstalar = null; try { p.prompt(); await p.userChoice; } catch (e) {} R(); }
// Código de convite (ADM e líder)
cardConvite = () => `<h3>Código de convite</h3><div class="card">${S.convite ? `<p style="margin:0 0 6px">Novos cadastros só entram com o código <b style="font-size:20px;letter-spacing:2px">${esc(S.convite)}</b></p><p class="muted" style="margin:0 0 10px">Passe o código só para quem é da equipe.</p>` : `<p class="muted" style="margin:0 0 10px">Hoje qualquer pessoa com o link consegue se cadastrar. Com um código de convite, só entra quem recebeu o código.</p>`}<div class="acts"><button class="btn sm gold" onclick="convite(true,this)">${S.convite ? "Trocar código" : "Criar código de convite"}</button>${S.convite ? `<button class="btn sm ghost" onclick="convite(false,this)">Desligar código</button>` : ""}</div></div>`;
async function convite(gerar, btn) {
  if (!gerar && !confirm("Desligar o código de convite? Qualquer pessoa com o link vai poder se cadastrar.")) return;
  try { await call("convite.set", gerar ? { gerar: true } : { codigo: "" }); await carregar(); R(); } catch (e) { alert(e.message); }
}
// iPhone: mostra uma vez como instalar o app na Tela de Início (só no Safari, antes de instalar)
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const instalado = () => navigator.standalone === true || (window.matchMedia && matchMedia("(display-mode: standalone)").matches);
function dicaIOS(a) {
  let visto = false; try { visto = !!localStorage.getItem("ser_dica"); } catch (e) {}
  if (!isIOS || instalado() || visto) return;
  a.insertAdjacentHTML("afterbegin", '<div id="dica" style="background:#6FE3C4;color:#06302F;padding:10px 14px;font-size:14px;display:flex;gap:10px;align-items:center"><span style="flex:1">Para usar o Ser como app no iPhone: abra no <b>Safari</b>, toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.</span><button onclick="fechaDica()" style="min-height:36px;padding:6px 12px;border:0;border-radius:8px;background:#06302F;color:#fff;font-weight:600">OK</button></div>');
}
function fechaDica() { try { localStorage.setItem("ser_dica", "1"); } catch (e) {} const d = document.getElementById("dica"); if (d) d.remove(); }
const falha = async e => {
  alert(e.message + (e.net ? " A alteração não foi salva." : ""));
  try { await carregar(); }
  catch (_) { try { const c = JSON.parse(localStorage.getItem("ser_cache") || "null"); if (c) { S = c.S; me = c.me; offline = !!e.net; } } catch (__) {} }
  R();
};

// ---------- Entrada ----------
let regDraft = {}, phDraft = "", busy = false;
const lerReg = () => {
  const g = id => document.getElementById(id);
  regDraft = { n: g("rn") ? g("rn").value : regDraft.n, b: g("rb") ? g("rb").value : regDraft.b, e: g("re") ? g("re").value : regDraft.e,
    c: g("rc") ? g("rc").checked : regDraft.c, v: g("rv") ? g("rv").value : regDraft.v, m: [...document.querySelectorAll(".rm:checked")].map(x => x.value) };
};
function trava(b, t) { if (b) { b.disabled = true; b.textContent = t; b.style.opacity = ".7"; } }

// Cadastro: os campos digitados são mantidos quando aparece um erro
function regView() {
  const d = regDraft, hoje = hojeL();
  return `<div class="lg"><header class="hero"><img src="logo-ser.png" alt="Ser" width="170" height="170"><p>Primeiro acesso</p></header><main><h2>Criar cadastro</h2><p class="muted">WhatsApp: ${esc(reg)}</p>
<label for="rn">Seu nome</label><input id="rn" autocomplete="name" placeholder="Nome e sobrenome" value="${esc(d.n || "")}">
<label for="rb">Data de nascimento</label><input id="rb" type="date" min="1900-01-01" max="${hoje}" autocomplete="bday" value="${esc(d.b || "")}">
<label for="re">E-mail</label><input id="re" type="email" inputmode="email" autocomplete="email" placeholder="voce@email.com" value="${esc(d.e || "")}">
<p style="margin:4px 0"><b>Em quais ministérios você serve?</b></p>
${MINS_ON.map(([k, v]) => `<div class="chk"><input type="checkbox" class="rm" value="${k}" id="r${k}" ${(d.m || []).includes(k) ? "checked" : ""}><label for="r${k}">${v}</label></div>`).join("")}
<label for="rv">Código de convite (se o líder passou um)</label><input id="rv" autocomplete="off" autocapitalize="characters" placeholder="Ex.: A1B2C3" value="${esc(d.v || "")}">
<div class="chk"><input id="rc" type="checkbox" ${d.c ? "checked" : ""}><label for="rc">Aceito receber lembretes de escala e avisos por e-mail.</label></div>
${err ? `<p style="color:var(--er)">${err}</p>` : ""}
<button class="btn block" onclick="doReg(this)">Criar cadastro</button><button class="btn ghost block" style="margin-top:8px" onclick="reg='';err='';regDraft={};R()">Voltar</button></main></div>`;
}
function login() {
  if (reg) return regView();
  if (codeFor) return `<div class="lg"><header class="hero"><img src="logo-ser.png" alt="Ser" width="170" height="170"><p>“Aquele que quer ser o maior, seja o que serve.”</p></header>
<main><h2>Código de acesso</h2><p class="muted">Enviamos um código de 6 dígitos para o e-mail ${esc(codeMail)}. Pode levar alguns minutos. Se não encontrar, olhe a caixa de spam.</p>
<label for="cd">Código</label><input id="cd" inputmode="numeric" maxlength="6" autocomplete="one-time-code">
${err ? `<p style="color:var(--er);margin:0 0 10px">${err}</p>` : ""}
<button class="btn block" onclick="doCode(this)">Entrar</button>
<button class="btn ghost block" style="margin-top:8px" onclick="reenviar(this)">Reenviar código</button>
<button class="btn ghost block" style="margin-top:8px" onclick="codeFor='';err='';R()">Voltar</button></main></div>`;
  return `<div class="lg"><header class="hero"><img src="logo-ser.png" alt="Ser" width="170" height="170"><p>“Aquele que quer ser o maior, seja o que serve.”</p></header>
<main><h2>Entrar</h2><p class="muted">Informe seu WhatsApp. O código de acesso será enviado para o e-mail do seu cadastro. No primeiro acesso, você cria o cadastro na próxima tela.</p>
<label for="ph">WhatsApp (com DDD)</label><input id="ph" type="tel" inputmode="tel" placeholder="11 99999-0001" autocomplete="tel" value="${esc(phDraft)}">
${err ? `<p style="color:var(--er);margin:0 0 10px">${err}</p>` : ""}
<button class="btn block" onclick="doLogin(this)">Continuar</button>
<p class="ios">No iPhone: abra no Safari, toque em Compartilhar e depois em “Adicionar à Tela de Início”. O Ser abre como um app.</p></main></div>`;
}
async function pedirCodigo(n) {
  const r = await call("code", { phone: n });
  codeFor = n; codeMail = r.email; err = ""; R();
}
async function doLogin(btn) {
  if (busy) return;
  phDraft = document.getElementById("ph").value;
  const n = phDraft.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (n.length < 10) { err = "Informe o WhatsApp com DDD."; return R(); }
  busy = true; trava(btn, "Enviando código...");
  try { await pedirCodigo(n); }
  catch (e) { if (e.status === 404) { reg = n; err = ""; regDraft = {}; R(); } else { err = e.message; R(); } }
  finally { busy = false; }
}
async function reenviar(btn) {
  if (busy) return;
  busy = true; trava(btn, "Enviando...");
  try { const r = await call("code", { phone: codeFor }); codeMail = r.email; err = "Código reenviado. Olhe também o spam."; }
  catch (e) { err = e.message; }
  finally { busy = false; R(); }
}
async function doCode(btn) {
  if (busy) return;
  busy = true; trava(btn, "Entrando...");
  try {
    const r = await call("verify", { phone: codeFor, code: document.getElementById("cd").value.trim() });
    token = r.token;
    try { localStorage.setItem(TK, token); } catch (e) {}
    codeFor = ""; codeMail = ""; err = ""; phDraft = ""; tab = "inicio";
    await carregar(); R();
    pushChecar().then(R).catch(() => {});
  } catch (e) { err = e.message; R(); }
  finally { busy = false; }
}
async function doReg(btn) {
  if (busy) return;
  lerReg();
  const d = regDraft, n = (d.n || "").trim(), m = d.m || [];
  if (!n || !m.length) { err = "Informe seu nome e ao menos um ministério."; return R(); }
  if (!d.b || d.b > hojeL() || d.b < "1900-01-01") { err = "Informe uma data de nascimento válida."; return R(); }
  if (!/^\S+@\S+\.\S+$/.test((d.e || "").trim())) { err = "Informe um e-mail válido."; return R(); }
  if (!d.c) { err = "Para usar o Ser, aceite receber os lembretes por e-mail."; return R(); }
  busy = true; trava(btn, "Criando cadastro...");
  const p = reg;
  try {
    try { await call("register", { name: n, phone: p, birth: d.b, email: d.e.trim(), ministries: m, optin: true, convite: (d.v || "").trim() }); }
    catch (e) { if (e.status !== 409) throw e; }          // número já cadastrado: segue para o código
    reg = ""; regDraft = {}; phDraft = p;
    try { await pedirCodigo(p); }
    catch (e2) { err = "Cadastro criado. " + e2.message + " Toque em Continuar para tentar de novo."; R(); }
  } catch (e) { err = e.message; R(); }
  finally { busy = false; }
}
function logout(auto) {
  const velho = token;
  token = null; me = null; codeFor = ""; tab = "inicio"; try { history.replaceState(null, ""); } catch (e) {} err = auto ? "Seu acesso venceu. Entre de novo com o código do e-mail." : "";
  if (auto !== true) pushSair(velho);   // tocou em Sair: este aparelho deixa de receber as notificações dessa pessoa
  else PUSH.sub = null;                  // login vencido: as notificações continuam chegando
  try { localStorage.removeItem(TK); localStorage.removeItem("ser_cache"); } catch (e) {}
  R();
}
function sair() { logout(true); }

// ---------- Disponibilidade e escala ----------
// ser-v29: "Posso" e "Não posso" num toque. AUS_SRV = ausências como estão no servidor; a gravação manda só a diferença, uma de cada vez
let AUS_SRV = [], AVISA_ESC = {}, TOCADOS = {};
async function gravaDias() {
  const k = x => x.ini + "|" + x.fim, meu = () => (S.ausencias || []).filter(x => x.membro === me.id);
  const quer = meu(), poe = quer.filter(x => !AUS_SRV.some(y => k(y) === k(x))), tira = AUS_SRV.filter(x => !quer.some(y => k(y) === k(x)));
  const add = async () => { for (const x of poe) {
    const r = await call("ausencia.add", { ini: x.ini, fim: x.fim });
    AUS_SRV.push({ id: r.id, membro: me.id, ini: x.ini, fim: x.fim }); r.escalado.forEach(d => { AVISA_ESC[d] = 1; });
  } };
  const del = async () => { for (const x of tira) { await call("ausencia.del", { id: x.id }); AUS_SRV = AUS_SRV.filter(y => y !== x); } };
  if (AUS_SRV.length + poe.length > LIM_AUS) { await del(); await add(); } else { await add(); await del(); }   // primeiro guarda o novo, depois apaga o antigo
  await call("avail.set", { dates: (S.avail[me.id] || []).slice() });
}
async function salvaDias(ds) {
  ds.forEach(d => { TOCADOS[d] = 1; });
  R();
  try { await enfileira("disp", gravaDias); } catch (e) { AVISA_ESC = {}; TOCADOS = {}; return falha(e); }
  if (FILA.disp.vai) return;
  const l = Object.keys(AVISA_ESC).filter(d => TOCADOS[d] && ausente(me.id, d)).sort(); AVISA_ESC = {}; TOCADOS = {};
  if (!l.length || !confirm("Você está na escala em:\n" + l.map(fmtTxt).join("\n") + "\n\nQuer sair e avisar o líder agora?")) return;
  try { for (const d of l) await call("escala.sair", { date: d, motivo: "Marcou que não pode neste dia" }); await carregar(); R(); alert("Pronto. O líder foi avisado."); } catch (e) { falha(e); }
}
function evBody(d) {
  const o = {};
  Object.entries(S.scale[d] || {}).forEach(([i, id]) => { if (id) o[CARGOS[i][0]] = id; });
  return { date: d, title: evTitle(d) || "", note: S.notes[d] || "", published: !!S.pub[d], funcoes: S.funcs[d] || "", scale: o };
}
const putEv = d => enfileira("ev:" + d, () => call("event.put", evBody(d)));   // sempre com o estado mais recente do dia
let MEXE = 0, RELE = false;   // escolhas seguidas: só relê o servidor depois da última, para não desfazer a que ainda está indo
async function setS(i, v) {
  const d = day, n = ++MEXE;
  S.scale[d] = S.scale[d] || {};
  v ? S.scale[d][i] = +v : delete S.scale[d][i];
  S.status[d] = S.status[d] || {}; delete S.status[d][i];
  const convite = v && !(S.avail[+v] || []).includes(d);   // sem disponibilidade: o servidor manda o convite
  if (convite) S.status[d][i] = "pendente";
  R();
  if (convite) RELE = true;
  try {
    await putEv(d); const f = FILA["ev:" + d]; if (f.vai) await f.vai;
    if (RELE && n === MEXE) { await carregar(() => n === MEXE); if (n === MEXE) { RELE = false; R(); } }
  } catch (e) { if (n === MEXE) falha(e); }
}
async function setN(v) { S.notes[day] = v; try { await putEv(day); } catch (e) { falha(e); } }
async function pub() {
  const d = day, nt = document.getElementById("nt");
  if (nt) S.notes[d] = nt.value;   // observação digitada vai junto com o Finalizar
  S.pub[d] = !S.pub[d]; R();
  try { await putEv(d); if (tab === "inicio") { diz("Escala finalizada. A equipe foi avisada."); R(); } } catch (e) { S.pub[d] = !S.pub[d]; alert(e.message); R(); }
}
async function salvaFunc() { R(); try { await putEv(day); } catch (e) { falha(e); } }
async function addEv() {
  const t = et.value.trim(), d = ed.value;
  if (!t || !d) return alert("Informe o nome e a data do evento.");
  if (d < hojeL()) return alert("Escolha uma data a partir de hoje.");
  S.extra = S.extra.filter(e => e.date !== d).concat([{ date: d, title: t }]);
  if ((document.getElementById("efv") || {}).checked) separaFV(d, true);
  try { await putEv(d); day = d; await carregar(); R(); } catch (e) { alert(e.message); }
}
// Escala automática: preenche as funções vazias (rascunho)
async function autoEscala(datas, btn) {
  if (busy) return;
  const vagas = datas.filter(d => !S.pub[d]);
  if (!vagas.length) return alert("As datas escolhidas já estão finalizadas. Toque em Reabrir escala para mudar.");
  busy = true; trava(btn, "Montando...");
  try {
    const sugerir = !!(document.getElementById("asug") || {}).checked;
    const r = await call("escala.auto", { dates: vagas, sugerir });
    await carregar();
    const falta = r.datas.filter(x => x.faltou.length).map(x => fmtTxt(x.date) + ": " + x.faltou.join(", "));
    alert(r.total ? r.total + (r.total > 1 ? " funções preenchidas." : " função preenchida.") + (r.sugeridos ? " " + r.sugeridos + (r.sugeridos > 1 ? " pessoas foram sugeridas" : " pessoa foi sugerida") + " sem ter marcado disponibilidade e já " + (r.sugeridos > 1 ? "receberam" : "recebeu") + " o convite para confirmar." : "") + (r.treinando ? " " + r.treinando + " em treinamento, junto com o titular." : "") + (tab === "mes" ? " Confira as datas abaixo e toque em Finalizar." : " Confira e toque em Finalizar escala.") + (falta.length ? "\n\nSem ninguém " + (sugerir ? "no ministério" : "disponível") + ":\n" + falta.join("\n") : "")
      : "Nada para preencher: as funções já estão escolhidas ou ninguém marcou disponibilidade." + (falta.length ? "\n\nSem ninguém disponível:\n" + falta.join("\n") : ""));
  } catch (e) { alert(e.message); }
  finally { busy = false; R(); }
}
function autoDia(btn) { autoEscala([day], btn); }
function autoMes(btn) {
  const m = mesDe(day), l = days.filter(d => mesDe(d) === m && !S.pub[d] && !semCulto(d));
  if (!l.length) return alert("Todas as datas deste mês já estão finalizadas.");
  if (!confirm("Preencher automaticamente as funções vazias de " + l.length + (l.length > 1 ? " datas de " : " data de ") + nomeMes(m) + "? O que você já escolheu não muda.")) return;
  autoEscala(l, btn);
}
const motivoSair = d => pedeMotivo("Quer contar o motivo?", "Você sai da escala de " + fmtTxt(d) + " e o líder é avisado na hora.", "Avisar o líder");
// Membro: "Não vou poder ir"
async function naoPosso(d) {
  const motivo = await motivoSair(d);
  if (motivo === null) return;
  try { await call("escala.sair", { date: d, motivo }); await carregar(); alert("Pronto. O líder foi avisado para escolher outra pessoa."); R(); } catch (e) { alert(e.message); }
}
// Convites confirmados antes de a escala ser finalizada, guardados neste celular
const confLoc = () => { try { return JSON.parse(localStorage.getItem("ser_conf")) || {}; } catch (e) { return {}; } };
const guardaConf = c => { try { localStorage.setItem("ser_conf", JSON.stringify(c)); } catch (e) {} };
// Convite / confirmação: "Confirmar" ou "Não posso"
async function responder(d, sim, btn) {
  if (busy) return;
  let motivo = "";
  if (!sim) { motivo = await motivoSair(d); if (motivo === null) return; }
  busy = true; trava(btn, sim ? "Confirmando..." : "Enviando...");
  try { const l = meusIdx(d).map(i => CARGOS[i][0]); await call("escala.responder", { date: d, sim, motivo });
    if (sim && !canSee() && !S.pub[d]) guardaConf({ ...confLoc(), [d]: { id: me.id, l } });
    await carregar(); if (!sim) diz("Pronto. O líder foi avisado para escolher outra pessoa."); else if (tab !== "inicio") alert("Obrigado! Sua participação está confirmada."); }
  catch (e) { alert(e.message); try { await carregar(); } catch (_) {} }
  finally { busy = false; R(); }
}
// Troca de escala
async function pedirTroca(d, cargo, btn) {
  if (busy) return;
  const motivo = await pedeMotivo("Pedir troca de " + cargo + "?", fmtTxt(d) + ". O pedido vai para quem é do mesmo ministério e está livre neste dia. Quando alguém assumir, o líder aprova. Até lá, você continua na escala.", "Pedir troca");
  if (motivo === null) return;
  busy = true; trava(btn, "Enviando...");
  try { const r = await call("troca.pedir", { date: d, cargo, motivo }); await carregar(); alert(r.avisados ? "Pedido enviado para " + r.avisados + (r.avisados > 1 ? " pessoas." : " pessoa.") + " Você recebe um aviso quando a troca for aprovada." : "Pedido registrado, mas ninguém do ministério está livre neste dia. Fale com o líder."); }
  catch (e) { alert(e.message); }
  finally { busy = false; R(); }
}
async function assumirTroca(id, btn) {
  if (busy) return;
  const t = (S.trocas || []).find(x => x.id === id);
  if (t && !confirm("Assumir " + t.cargo + " em " + fmtTxt(t.date) + " no lugar de " + t.deName + "?" + (podeCargo(t.cargo) ? "" : " O líder precisa aprovar."))) return;
  busy = true; trava(btn, "Enviando...");
  try { const r = await call("troca.assumir", { id }); await carregar(); alert(r.aprovada ? "Pronto! A troca já vale: você está na escala." : "Obrigado! O líder vai aprovar a troca e você recebe um aviso."); }
  catch (e) { alert(e.message); try { await carregar(); } catch (_) {} }
  finally { busy = false; R(); }
}
async function decidirTroca(id, aprovar, btn) {
  if (busy) return;
  busy = true; trava(btn, "Salvando...");
  try { await call("troca.decidir", { id, aprovar }); await carregar(); diz(aprovar ? "Troca aprovada. As duas pessoas foram avisadas." : "Troca não aprovada. O pedido volta a ficar aberto para outra pessoa."); }
  catch (e) { alert(e.message); try { await carregar(); } catch (_) {} }
  finally { busy = false; R(); }
}
async function cancelarTroca(id, btn) {
  if (busy || !confirm("Cancelar o pedido de troca? Você continua na escala.")) return;
  busy = true; trava(btn, "Cancelando...");
  try { await call("troca.cancelar", { id }); await carregar(); } catch (e) { alert(e.message); }
  finally { busy = false; R(); }
}
// ---------- ser-v20: treinamento, finalizar o mês e backup ----------
async function acao(btn, texto, fn) {   // trava o botão, chama o servidor e atualiza a tela
  if (busy) return;
  busy = true; trava(btn, texto);
  try { await fn(); } catch (e) { alert(e.message); try { await carregar(); } catch (_) {} }
  finally { busy = false; R(); }
}
async function setTreino(id, cargo, on) { try { await call("treino.set", { id, cargo, on }); await carregar(); R(); } catch (e) { falha(e); } }
async function setAcomp(i, v) { const d = day; try { await call("acompanha.set", { date: d, cargo: CARGOS[i][0], id: +v || 0 }); await carregar(); R(); } catch (e) { falha(e); } }
function finalizaMes(btn) {
  const l = datasMes(mesDe(day)).filter(marcada), vagas = l.filter(d => vagasDe(d).length);
  if (!l.length || busy) return;
  if (!confirm("Finalizar " + l.length + (l.length > 1 ? " datas" : " data") + " de " + nomeMes(mesDe(day)) + "? Cada pessoa recebe um aviso com as datas dela." + (vagas.length ? "\n\nAtenção, ainda há vaga aberta em:\n" + vagas.map(d => fmtTxt(d) + ": " + vagasDe(d).map(i => CARGOS[i][0]).join(", ")).join("\n") : ""))) return;
  return acao(btn, "Finalizando...", async () => {
    const r = await call("mes.finalizar", { dates: l });
    mesMarca = {}; await carregar();
    alert(r.total ? r.total + (r.total > 1 ? " datas finalizadas. " : " data finalizada. ") + r.avisados + (r.avisados === 1 ? " pessoa foi avisada." : " pessoas foram avisadas.") : "Nada para finalizar: estas datas já estavam finalizadas.");
  });
}
function fazBackup(btn) { return acao(btn, "Salvando a cópia...", async () => { const r = await call("backup.agora"); await carregar(); alert("Backup salvo na pasta Ser - Backups do Drive: " + r.nome); }); }
// Checklist por função (ADM e líder)
async function salvaChecklist(btn) {
  if (busy) return;
  const c = document.getElementById("ckc").value, itens = document.getElementById("ckt").value.split("\n").map(x => x.trim()).filter(Boolean);
  busy = true; trava(btn, "Salvando...");
  try { await call("checklist.set", { cargo: c, itens }); await carregar(); ckCargo = c; alert(itens.length ? "Checklist de " + c + " salvo." : "Checklist de " + c + " apagado."); }
  catch (e) { alert(e.message); }
  finally { busy = false; R(); }
}
// Repertório do culto (ADM e líder colam a lista do LouveApp; a Projeção do dia recebe)
async function salvaRep(btn) {
  if (busy) return;
  const d = day, t = (document.getElementById("rept") || {}).value || "";
  busy = true; trava(btn, "Salvando...");
  try {
    const r = await call("repertorio.set", { date: d, texto: t });
    await carregar();
    alert(!t.trim() ? "Repertório apagado." : r.igual ? "Nada mudou no repertório." : r.rascunho ? "Repertório salvo. Quem estiver na Projeção recebe quando você finalizar a escala." : r.avisados ? "Repertório salvo e enviado para quem está na Projeção." : "Repertório salvo. Ainda não há ninguém confirmado na Projeção deste dia: a pessoa recebe assim que entrar na escala.");
  } catch (e) { alert(e.message); }
  finally { busy = false; R(); }
}
// Participação no mês
async function carregaPart(m) {
  PART = { mes: m, carregando: true }; R();
  try { PART = Object.assign(await call("participacao", { mes: m }), { mes: m }); } catch (e) { PART = { mes: m, erro: e.message }; }
  R();
}
async function delEv(d) { try { await call("event.del", { date: d }); await carregar(); R(); } catch (e) { alert(e.message); } }

// ---------- Equipe, perfil, reuniões, sugestões ----------
async function setRole(id, r) {
  const m = S.members.find(x => x.id === id);
  if (r === "inativo" && !confirm("Desativar " + (m ? m.name : "esta pessoa") + "? Ela não consegue mais entrar no app e não recebe avisos. Dá para reativar depois.")) return R();
  if (r === "ver" && !confirm((m ? m.name : "Esta pessoa") + " vai só ver as escalas. Sai das próximas escalas em que estiver, perde as disponibilidades marcadas e não recebe avisos. Dá para mudar depois.")) return R();
  try { await call("member.role", { id, role: r }); await carregar(); R(); } catch (e) { falha(e); } }
async function setMin(id, k, on) {
  const m = S.members.find(x => x.id === id); if (!m) return;
  const s = new Set(m.min); on ? s.add(k) : s.delete(k);
  if (![...s].some(minOn)) { alert("A pessoa precisa ter ao menos um ministério."); return R(); }
  try { await call("member.min", { id, ministries: [...s] }); await carregar(); R(); } catch (e) { falha(e); }
}
async function setSabe(id, c, on) {   // ADM: o que a pessoa sabe fazer (toques seguidos vão numa gravação só)
  const m = S.members.find(x => x.id === id); if (!m || !m.sabe) return;
  m.sabe = m.sabe.filter(x => x !== c).concat(on ? [c] : []); R();
  try { await enfileira("sabe:" + id, () => call("member.sabe", { id, funcoes: ((S.members.find(x => x.id === id) || m).sabe || []).slice() })); } catch (e) { falha(e); }
}
async function setAuto(id, v) {   // ADM: entra ou não na escala automática
  const m = S.members.find(x => x.id === id); if (!m) return;
  m.foraAuto = !v; R();
  try { await enfileira("auto:" + id, () => call("member.auto", { id, entra: !(S.members.find(x => x.id === id) || m).foraAuto })); } catch (e) { falha(e); }
}
async function reativaFora(id, btn) {   // tira da automática ANTES de reativar, para não cair na escala no intervalo
  if (busy) return;
  const m = S.members.find(x => x.id === id);
  if (!m || !confirm("Reativar " + m.name + " como Membro? A pessoa volta a entrar no app e a receber avisos, mas fica fora da escala automática.")) return;
  busy = true; trava(btn, "Reativando...");
  try { await call("member.auto", { id, entra: false }); await call("member.role", { id, role: "member" }); await carregar(); } catch (e) { falha(e); }
  finally { busy = false; R(); }
}
async function savePerfil() {
  const n = pn.value.trim();
  if (!n) return alert("Informe o nome.");
  if (!pb.value || !/^\S+@\S+\.\S+$/.test(pe.value.trim())) return alert("Informe nascimento e e-mail válidos.");
  if (pe.value.trim().toLowerCase() !== (me.email || "").toLowerCase() && !confirm("O código de acesso vai passar a ir para " + pe.value.trim() + ". Confira se está certo.")) return;
  try { await call("me.update", { name: n, birth: pb.value, email: pe.value.trim() }); await carregar(); alert("Perfil salvo."); R(); } catch (e) { alert(e.message); }
}
async function addM(btn) {
  if (busy) return;
  const t = mt.value.trim(), d = md.value;
  if (!t || !d) return alert("Preencha o assunto e a data.");
  busy = true; trava(btn, "Salvando...");
  try { await call(editM ? "meeting.edit" : "meeting.add", { id: editM, title: t, date: d, min: mm.value }); editM = null; await carregar(); }
  catch (e) { alert(e.message); }
  finally { busy = false; R(); }
}
async function delM(id) {
  const m = S.meets.find(x => x.id === id);
  if (!m || !confirm('Apagar a reunião "' + m.title + '"?')) return;
  try { await call("meeting.del", { id }); if (editM === id) editM = null; await carregar(); R(); } catch (e) { alert(e.message); }
}
async function addSg() {
  const t = sg.value.trim();
  if (!t) return alert("Escreva sua sugestão.");
  try { await call("suggestion.add", { text: t, anon: an.checked }); alert("Sugestão enviada. Obrigado!"); await carregar(); R(); } catch (e) { alert(e.message); }
}

// ---------- Arquivos (Google Drive) ----------
const toB64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = () => no(r.error); r.readAsDataURL(f); });
async function addF(el) {
  const aviso = document.createElement("div");
  aviso.style.cssText = "position:fixed;left:0;right:0;top:0;z-index:9;background:#6FE3C4;color:#06302F;padding:8px;text-align:center;font-size:14px";
  aviso.textContent = "Enviando arquivos... aguarde.";
  document.body.appendChild(aviso);
  let foi = 0;
  for (const f of [...el.files]) {
    if (f.size > 10 * 1024 * 1024) { alert(f.name + ": o arquivo passa de 10 MB. Reduza o tamanho (limite do plano gratuito)."); continue; }
    try { const d = await call("file.upload", { name: f.name, mime: f.type, data: await toB64(f) }); foi++; try { await idbSet(d.id, f); } catch (e) {} }
    catch (e) { alert(f.name + ": " + e.message); }
  }
  if (foi && S.holAuto) try { await call("file.avisar"); } catch (e) {}   // um aviso só para a Projeção; se falhar, o servidor avisa na próxima hora
  aviso.remove();
  try { await carregar(); } catch (e) {}
  R();
}
async function dl(id) {
  const f = S.files.find(x => x.id === id);
  try {
    let b = null;
    try { b = await idbGet(id); } catch (e) {}
    if (!b) {
      const d = await call("file.get", { id });
      const bin = atob(d.data), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      b = new Blob([u], { type: d.mime });
      try { await idbSet(id, b); f.off = true; } catch (e) {}
    }
    const arq = new File([b], f.name, { type: b.type || "application/octet-stream" });
    if (isIOS && navigator.canShare && navigator.canShare({ files: [arq] })) {   // iPhone: salvar pelo menu Compartilhar
      R(); barra("Arquivo pronto: " + esc(f.name), [["Salvar ou compartilhar", () => navigator.share({ files: [arq] }).catch(() => {})]]);
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b); a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    R();
  } catch (e) { alert("Não foi possível baixar. Verifique a conexão."); }
}
async function apagarF(id) {
  const f = S.files.find(x => x.id === id);
  if (!f || !confirm('Apagar "' + f.name + '"? O arquivo sai do app, do Drive e da pasta do Holyrics no Drive.')) return;
  try {
    await call("file.del", { id });
    try { const d = await idb(); await new Promise((ok, no) => { const t = d.transaction("f", "readwrite"); t.objectStore("f").delete(id); t.oncomplete = ok; t.onerror = () => no(t.error); }); } catch (e) {}
    await carregar(); R();
  } catch (e) { alert(e.message); }
}
async function toHol(id) { try { await call("file.holyrics", { id }); await carregar(); R(); } catch (e) { alert(e.message); } }

// ---------- Notificações no celular (Web Push) ----------
const PUSH = { ok: "serviceWorker" in navigator && "PushManager" in window && "Notification" in window, sub: null, pronto: false, perm: "" };
const b64u8 = s => { s = s.replace(/-/g, "+").replace(/_/g, "/"); const b = atob(s + "===".slice((s.length + 3) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };
const u8b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
// O iPhone às vezes responde "default" mesmo já tendo permitido: a permissão do pushManager e a
// própria assinatura do aparelho valem mais que Notification.permission.
const permissao = () => (!PUSH.ok ? "" : PUSH.sub || PUSH.perm === "granted" || Notification.permission === "granted" ? "granted" : Notification.permission === "denied" && PUSH.perm !== "granted" ? "denied" : Notification.permission);
async function lerPerm(r) { try { PUSH.perm = await r.pushManager.permissionState({ userVisibleOnly: true }); } catch (e) { PUSH.perm = ""; } }
const jaAtivou = () => { try { return !!localStorage.getItem("ser_push_on"); } catch (e) { return false; } };
function nomeAparelho() {
  const u = navigator.userAgent;
  return (/iphone/i.test(u) ? "iPhone" : /ipad/i.test(u) || isIOS ? "iPad" : /android/i.test(u) ? "Android" : /windows/i.test(u) ? "Windows" : /mac/i.test(u) ? "Mac" : "Outro")
    + (/edg\//i.test(u) ? " · Edge" : /firefox|fxios/i.test(u) ? " · Firefox" : /samsungbrowser/i.test(u) ? " · Samsung" : /crios|chrome/i.test(u) ? " · Chrome" : / safari/i.test(u) ? " · Safari" : "");
}
const swPronto = async () => {
  const r = await navigator.serviceWorker.getRegistration().catch(() => null);   // já registrado: não espera
  if (r && (r.active || r.waiting || r.installing)) return r;
  return Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error("O app ainda está carregando. Feche e abra o Ser de novo e tente outra vez.")), 10000))]);
};
async function pushChecar() {   // descobre se ESTE aparelho já está recebendo
  if (!PUSH.ok) { PUSH.pronto = true; return; }
  try { const r = await swPronto(); PUSH.sub = await r.pushManager.getSubscription(); await lerPerm(r); } catch (e) { PUSH.sub = null; }
  PUSH.pronto = true;
  if (PUSH.sub) try { localStorage.setItem("ser_push_on", "1"); } catch (e) {}
  // já tinha permitido, mas o aparelho perdeu a assinatura: refaz sozinho, sem perguntar de novo
  if (!PUSH.sub && permissao() === "granted" && jaAtivou() && token && S.push && S.push.key) { try { await pushAssinar(); } catch (e) {} return; }
  // mantém o servidor em dia (troca de chave, aparelho removido, outra pessoa entrou neste celular)
  if (PUSH.sub && token && S.push && S.push.key) {
    const k = PUSH.sub.options && PUSH.sub.options.applicationServerKey;
    let ultimo = ""; try { ultimo = localStorage.getItem("ser_push") || ""; } catch (e) {}
    const marca = me.id + "|" + PUSH.sub.endpoint + "|" + new Date().toISOString().slice(0, 7);
    if (k && u8b64(k) !== S.push.key) { try { await PUSH.sub.unsubscribe(); } catch (e) {} PUSH.sub = null; return pushAssinar().catch(() => {}); }
    if (ultimo !== marca || !S.push.aparelhos) {
      try { await call("push.sub", { sub: PUSH.sub.toJSON(), ua: nomeAparelho(), app: endApp() }); localStorage.setItem("ser_push", marca); S.push.aparelhos = Math.max(1, S.push.aparelhos || 0); } catch (e) {}
    }
  }
}
const endApp = () => location.href.split(/[?#]/)[0].replace(/index\.html$/, "");
async function pushAssinar() {
  const r = await swPronto();
  let sub = await r.pushManager.getSubscription();
  if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u8(S.push.key) });
  const d = await call("push.sub", { sub: sub.toJSON(), ua: nomeAparelho(), app: endApp() });
  PUSH.sub = sub; S.push.aparelhos = d.aparelhos;
  try { localStorage.setItem("ser_push_on", "1"); localStorage.setItem("ser_push", me.id + "|" + sub.endpoint + "|" + new Date().toISOString().slice(0, 7)); } catch (e) {}
}
async function ativarNotif(btn) {
  if (busy) return;
  if (!S.push || !S.push.key) return alert("O servidor ainda não tem as notificações. Peça ao ADM para publicar a nova versão do servidor.");
  busy = true; trava(btn, "Ativando...");
  try {
    // só pergunta se ainda não foi permitido (precisa ser logo no toque: exigência do iPhone)
    const p = permissao() === "granted" ? "granted" : await Notification.requestPermission();
    if (p !== "granted") { alert(p === "denied" ? "As notificações foram bloqueadas. Veja em Mais como liberar." : "Você não permitiu as notificações. Toque em Ativar de novo quando quiser."); return; }
    await pushAssinar();
    try { await call("push.test"); } catch (e) {}
    alert("Pronto! As notificações estão ativas neste aparelho. Enviamos uma notificação de teste.");
  } catch (e) { alert("Não foi possível ativar: " + e.message); }
  finally { busy = false; R(); }
}
async function testarNotif(btn) {
  if (busy) return;
  busy = true; trava(btn, "Enviando...");
  try { await call("push.test"); alert("Notificação enviada. Ela deve aparecer em alguns segundos. Se não aparecer, toque em Desativar e depois em Ativar de novo."); }
  catch (e) { alert(e.message); }
  finally { busy = false; R(); }
}
async function desativarNotif(btn) {
  if (busy || !confirm("Parar de receber notificações neste aparelho? Os avisos voltam a chegar por e-mail.")) return;
  busy = true; trava(btn, "Desativando...");
  try {
    const sub = PUSH.sub; PUSH.sub = null;
    if (sub) { await call("push.unsub", { endpoint: sub.endpoint }); await sub.unsubscribe(); }
    try { localStorage.removeItem("ser_push"); localStorage.removeItem("ser_push_on"); } catch (e) {}
    await carregar();
  } catch (e) { alert(e.message); }
  finally { busy = false; R(); }
}
async function pushSair(tk) {
  try { localStorage.removeItem("ser_push"); localStorage.removeItem("ser_push_on"); } catch (e) {}
  const sub = PUSH.sub; PUSH.sub = null;
  if (!sub) return;
  try { await call("push.unsub", { endpoint: sub.endpoint, t: tk }); } catch (e) {}
  try { await sub.unsubscribe(); } catch (e) {}
}
function naoConvidar() { try { localStorage.setItem("ser_push_nao", String(Date.now())); } catch (e) {} R(); }
// Convite no Início (some se a pessoa tocar em "Agora não"; volta depois de 14 dias)
function pushConvite() {
  if (!PUSH.ok || !PUSH.pronto || PUSH.sub || permissao() === "denied" || jaAtivou() || !S.push || !S.push.key) return "";
  let nao = 0; try { nao = Number(localStorage.getItem("ser_push_nao") || 0); } catch (e) {}
  if (Date.now() - nao < 14 * 864e5) return "";
  return `<div class="aviso" style="border-left-color:var(--ok)"><h4>Receba os avisos no celular</h4><p>Ative as notificações para saber na hora quando for escalado, quando faltar gente e para os lembretes do dia. Não usa e-mail.</p><div class="acts"><button class="btn sm ok" onclick="ativarNotif(this)">Ativar notificações</button><button class="btn sm ghost" onclick="naoConvidar()">Agora não</button></div></div>`;
}
// Como deixar a notificação com som, vibração e aparecendo na tela (isso é ajuste do celular, não do app)
function comSom() {
  const passos = isIOS
    ? `<ol style="margin:6px 0 0;padding-left:20px"><li>Abra <b>Ajustes</b> &gt; <b>Notificações</b> &gt; <b>Ser</b>.</li><li>Ligue <b>Permitir Notificações</b> e <b>Sons</b>.</li><li>Em <b>Alertas</b>, marque <b>Tela Bloqueada</b>, <b>Central de Notificações</b> e <b>Faixas</b>.</li><li>Em <b>Estilo da Faixa</b>, escolha <b>Persistente</b> (fica na tela até você tocar).</li><li>Se aparecer <b>Entregar Silenciosamente</b> ou <b>Resumo Programado</b>, desligue. Confira também se o <b>Foco</b> (lua) está desligado e se a chave lateral do iPhone não está no silencioso.</li></ol>`
    : `<ol style="margin:6px 0 0;padding-left:20px"><li>Segure o dedo no ícone do <b>Ser</b> &gt; <b>Informações do app</b> (ou ⓘ) &gt; <b>Notificações</b>. Se o Ser não estiver instalado, faça o mesmo no ícone do <b>Chrome</b> e procure o site do Ser na lista.</li><li>Toque na categoria das notificações do Ser (pode se chamar <b>Geral</b>, <b>Sites</b> ou o endereço do site).</li><li>Escolha <b>Alertar</b> / <b>Padrão</b> (não <b>Silencioso</b>), ligue <b>Som</b>, <b>Vibrar</b> e <b>Mostrar como pop-up</b> / <b>Pop-up na tela</b>.</li><li>Se o celular estiver no modo <b>Não perturbe</b> ou no silencioso, a notificação chega sem som.</li></ol>`;
  return `<details style="margin-top:10px"><summary><b>A notificação chega sem som ou sem vibrar?</b></summary><p class="muted" style="margin:6px 0 0">O som e a vibração são escolhidos nos ajustes do celular. Faça uma vez:</p>${passos}<p class="muted" style="margin:6px 0 0">Depois toque em <b>Enviar notificação de teste</b> para conferir.</p></details>`;
}
// Cartão em Mais: situação e botões
function pushCard() {
  const t = h => `<div class="sw" style="border-left:4px solid var(--ok)"><h3 style="margin:0 0 6px">Notificações no celular</h3>${h}</div>`;
  const n = S.push ? S.push.aparelhos || 0 : 0;
  if (!S.push || !S.push.key) return t(`<p class="muted" style="margin:0">Ainda não disponível: o servidor precisa ser atualizado pelo ADM.</p>`);
  if (!PUSH.ok) return isIOS && !instalado()
    ? t(`<p style="margin:0 0 6px">No iPhone, as notificações só funcionam com o Ser <b>instalado na Tela de Início</b> (iOS 16.4 ou mais novo).</p><p class="muted" style="margin:0">Abra este site no <b>Safari</b>, toque em <b>Compartilhar</b> e em <b>Adicionar à Tela de Início</b>. Depois abra o Ser pelo ícone novo, entre e volte aqui.</p>`)
    : t(`<p class="muted" style="margin:0">Este navegador não recebe notificações${isIOS ? " (atualize o iPhone para o iOS 16.4 ou mais novo)" : ". Use o Chrome no Android ou no computador"}. Os avisos continuam chegando por e-mail.</p>`);
  if (!PUSH.pronto) return t(`<p class="muted" style="margin:0">Verificando...</p>`);
  if (permissao() === "denied") return t(`<p style="margin:0 0 6px"><b>Bloqueadas neste aparelho.</b> Para liberar:</p><p class="muted" style="margin:0">${isIOS ? "Abra <b>Ajustes</b> &gt; <b>Notificações</b> &gt; <b>Ser</b> e ligue <b>Permitir Notificações</b>. Depois volte aqui e toque em Ativar." : /android/i.test(navigator.userAgent) ? "Toque e segure o ícone do Ser &gt; <b>Informações do app</b> &gt; <b>Notificações</b> e ligue. Se usa pelo Chrome: toque no ícone ao lado do endereço &gt; <b>Permissões</b> &gt; <b>Notificações</b> &gt; <b>Permitir</b>." : "Clique no ícone ao lado do endereço do site &gt; <b>Notificações</b> &gt; <b>Permitir</b> e recarregue a página."}</p>`);
  if (PUSH.sub) return t(`<p style="margin:0 0 4px"><span class="tag" style="background:var(--okbg);color:var(--tx)">Ativas neste aparelho</span></p><p class="muted" style="margin:0 0 10px">Os avisos e lembretes chegam como notificação${n > 1 ? ` (você tem ${n} aparelhos ativos)` : ""}. Enquanto estiverem ativas, você não recebe esses avisos por e-mail. Não precisa ativar de novo ao abrir o app.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" onclick="testarNotif(this)">Enviar notificação de teste</button><button class="btn sm ghost" onclick="desativarNotif(this)">Desativar neste aparelho</button></div>${comSom()}`);
  return t(`<p class="muted" style="margin:0 0 10px">Receba os avisos de escala, de falta de pessoas e os lembretes do dia direto no celular, como em qualquer app.${n ? ` Você já tem ${n} ${n > 1 ? "outros aparelhos" : "outro aparelho"} recebendo.` : ""}</p><button class="btn ok block" onclick="ativarNotif(this)">Ativar notificações</button>`);
}

// ---------- Início do app ----------
const ABAS = ["inicio", "avisos", "escala", "datas", "arquivos", "reunioes", "mais"];   // a notificação pode abrir direto numa delas
(() => {   // aberto por uma notificação: vai direto para a aba certa
  const a = new URLSearchParams(location.search).get("aba");
  try { history.replaceState(null, "", location.pathname); } catch (e) {}
  if (ABAS.includes(a) && a !== "inicio") { tab = a; try { history.pushState({ n: 1, t: a }, ""); } catch (e) {} }
})();
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", e => {
  const a = e.data && e.data.aba;
  if (!ABAS.includes(a) || !me) return;
  go(a);
  carregar().then(R).catch(() => {});
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && "serviceWorker" in navigator) navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {});
  if (document.hidden || !token || !me) return;
  carregar().then(() => { if (tab === "inicio" || tab === "avisos") R(); else atualizaBadge(); }).catch(() => {});
});
(async () => {
  if (!token) { R(); }
  else {
    let cached = null; try { cached = JSON.parse(localStorage.getItem("ser_cache") || "null"); } catch (_) {}
    if (cached && cached.me) { S = cached.S; me = cached.me; R(); }   // abre na hora com os últimos dados
    else document.getElementById("app").innerHTML = '<div class="lg"><header class="hero"><img src="logo-ser.png" alt="Ser" width="170" height="170"></header><main><p class="muted" style="text-align:center">Carregando...</p></main></div>';
    try { await carregar(); }
    catch (e) {
      if (e.status === 401) { token = null; me = null; try { localStorage.removeItem(TK); localStorage.removeItem("ser_cache"); } catch (_) {} }
      else if (e.net && cached && cached.me) { offline = true; }
      else if (e.cfg) err = e.message;
      else if (!cached) err = e.message;
    }
    R();
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  if (me) pushChecar().then(() => { if (tab === "inicio" || tab === "notif") R(); }).catch(() => {});
})();

// ---------- ser-v25: tira de uma vez, de hoje em diante, quem ficou numa função que saiu da escala ----------
// Antes salva uma cópia no Drive. As datas passadas não mudam (contam na participação) e quem sai não recebe aviso.
async function tiraFora(btn) {
  if (busy) return;
  busy = true; trava(btn, "Salvando uma cópia antes...");
  const ver = t => { const b = [...document.querySelectorAll("button")].find(x => /tiraFora/.test(x.getAttribute("onclick") || "")); trava(b, t); };
  let n = 0, total = 0;
  try {
    await carregar();   // parte sempre do que está no servidor agora
    const l = comFora(); total = l.length;
    if (!total) { alert("Nenhuma data tem " + FORA.join(" e ") + "."); return; }
    if (!confirm("Tirar " + FORA.join(" e ") + " de " + total + (total > 1 ? " datas" : " data") + "?\n\n" + l.map(d => fmtTxt(d) + ": " + Object.entries(S.scale[d]).filter(([i, id]) => id && !naEscala(CARGOS[i][0])).map(([i, id]) => (S.members.find(m => m.id === id) || { name: "?" }).name).join(", ")).join("\n") + "\n\nEssas pessoas não recebem aviso.")) return;
    const bk = await call("backup.agora");
    for (const t of S.trocas.filter(t => !naEscala(t.cargo))) await call("troca.cancelar", { id: t.id }).catch(e => { if (e.net) throw e; });   // já encerrada: segue
    const erros = [];
    for (const d of l) {
      ver("Tirando " + (n + 1) + " de " + total + "...");
      const b = evBody(d); Object.keys(b.scale).forEach(c => { if (!naEscala(c)) delete b.scale[c]; });
      try { await enfileira("ev:" + d, () => call("event.put", b)); n++; }
      catch (e) { if (e.net || e.status === 401) throw e; erros.push(fmtTxt(d) + ": " + e.message); }   // uma data com problema não impede as outras
    }
    await carregar();
    alert((n ? "Pronto: " : "") + FORA.join(" e ") + " saiu de " + n + (n > 1 ? " datas" : " data") + "." + (erros.length ? "\n\nNão deu nestas datas:\n" + erros.join("\n") + "\n\n" : " ") + "Os dados de antes ficaram guardados no Drive: " + bk.nome + ".");
  } catch (e) {
    alert(e.message + (n ? " Já saiu de " + n + " de " + total + " datas. Toque de novo para terminar." : " Nada foi mudado na escala."));
    try { await carregar(); } catch (_) {}
  } finally { busy = false; R(); }
}

// ---------- ser-v28: uma pessoa só na foto e vídeo em todas as datas, de hoje em diante ----------
async function juntaTudo(btn) {
  if (busy) return;
  busy = true; trava(btn, "Conferindo...");
  const ver = t => trava([...document.querySelectorAll("button")].find(x => /juntaTudo/.test(x.getAttribute("onclick") || "")), t);
  const plano = () => comDois().map(d => { const x = duplaFV(d); return { d, l: x.l.map(m => m.id).join(), fica: x.fica, sai: x.l.filter(m => m !== x.fica) }; });
  let n = 0, total = 0;
  try {
    const visto = JSON.stringify(plano().map(p => [p.d, p.l, (p.fica || {}).id]));
    await carregar();   // parte sempre do que está no servidor agora
    const l = plano(); total = l.length;
    if (JSON.stringify(l.map(p => [p.d, p.l, (p.fica || {}).id])) !== visto) { alert("A escala mudou enquanto esta tela estava aberta. Confira de novo quem fica em cada data."); return; }
    if (!total) return;
    const saem = l.filter(p => p.sai.length);
    if (!confirm("Deixar 1 pessoa na foto e vídeo em " + total + (total > 1 ? " datas" : " data") + "?" + (saem.length ? "\n\n" + saem.map(p => fmtTxt(p.d) + ": fica " + p.fica.name + ", sai " + p.sai.map(m => m.name).join(", ")).join("\n") + "\n\nQuem sai não recebe aviso." : ""))) return;
    ver("Salvando uma cópia antes...");
    const bk = await call("backup.agora"), erros = [];
    for (const p of l) {
      ver("Mudando " + (n + 1) + " de " + total + "...");
      try {
        separaFV(p.d, false, p.fica ? p.fica.id : -1);
        await enfileira("ev:" + p.d, () => call("event.put", evBody(p.d))); n++;
      } catch (e) { if (e.net || e.status === 401) throw e; erros.push(fmtTxt(p.d) + ": " + e.message); continue; }   // uma data com problema não impede as outras
      for (const t of S.trocas.filter(t => t.date === p.d && FVS.includes(t.cargo) && p.sai.some(m => m.id === t.de))) await call("troca.cancelar", { id: t.id }).catch(e => { if (e.net) throw e; });
    }
    if (!erros.length) fvOk();
    await carregar();
    alert((n ? "Pronto: " + n + (n > 1 ? " datas ficaram" : " data ficou") + " com 1 pessoa na foto e vídeo." : "") + (erros.length ? "\n\nNão deu nestas datas:\n" + erros.join("\n") + "\n\n" : " ") + "Os dados de antes ficaram guardados no Drive: " + bk.nome + ".");
  } catch (e) {
    alert(e.message + (n ? " Já mudou " + n + " de " + total + " datas. Toque de novo para terminar." : " Nada foi mudado na escala."));
    try { await carregar(); } catch (_) {}
  } finally { busy = false; R(); }
}
