// Simulador com o Supabase no lugar: as chamadas /rest/v1/rpc/... rodam de verdade num PostgreSQL local
// (mesmo SQL do ser-supabase.sql), como a chave secreta (papel service_role).
const { execFileSync } = require("child_process");
const PG = ["-h", "/tmp/pg", "-p", "5433", "-U", "postgres", "-d", process.env.PGDB || "ser", "-tAq", "-v", "ON_ERROR_STOP=1"];
const sql = q => execFileSync("psql", PG, { input: q, encoding: "utf8", maxBuffer: 1 << 28 });
sql("truncate " + ["membros","eventos","disponibilidade","escala","enviados","reunioes","sugestoes","arquivos","avisos","aparelhos","recusas","trocas","checklist","repertorio","ausencias","treinos","acompanha"].map(t => "ser_" + t).join(",") + " restart identity;");
const M = require("./mock-orig.cjs");
global.__sbCalls = [];
M.ctx.UrlFetchApp.fetch = (url, opt) => {
  const m = String(url).match(/^https:\/\/teste\.supabase\.co\/rest\/v1\/rpc\/(\w+)$/);
  if (!m) return { getResponseCode: () => 200, getContentText: () => "" };
  if (global.__sbFalha) return { getResponseCode: () => 503, getContentText: () => "fora do ar" };
  if (opt.headers.apikey !== "sb_secret_teste") return { getResponseCode: () => 401, getContentText: () => "chave errada" };
  const tag = "$J" + Math.random().toString(36).slice(2) + "$", b = tag + opt.payload + tag + "::jsonb";
  const call = { ser_ler: `ser_ler(array(select jsonb_array_elements_text((${b})->'tabelas')))`, ser_substituir: `ser_substituir((${b})->>'tabela', (${b})->'linhas')`,
    ser_inserir: `ser_inserir((${b})->>'tabela', (${b})->'linha')`, ser_conferir: "ser_conferir()" }[m[1]];
  global.__sbCalls.push(m[1]);
  try {
    const out = sql(`set role service_role; select coalesce(to_jsonb(${call})::text, 'null');`).trim();
    return { getResponseCode: () => 200, getContentText: () => out };
  } catch (e) { return { getResponseCode: () => 400, getContentText: () => String(e.stderr || e.message) }; }
};
const run = js => require("vm").runInContext(js, M.ctx);
run(`P_().setProperty("SUPABASE_URL", "https://teste.supabase.co/"); P_().setProperty("SUPABASE_KEY", "sb_secret_teste");`);
if (process.env.BANCO) run(`P_().setProperty("BANCO", ${JSON.stringify(process.env.BANCO)})`);
// Cada chamada ao servidor no Apps Script começa do zero (sem o cache da chamada anterior): o simulador faz igual
const post0 = M.post; M.post = body => { run("for (const k in MEMO_) delete MEMO_[k]"); return post0(body); };
module.exports = M;
