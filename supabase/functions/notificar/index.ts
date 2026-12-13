// Supabase Edge Function "notificar": push notifications to the phones that turned them on (home page).
// - { tipo: "encomenda", n }: called by encomendas.html after a Finalizar, with the team's session.
// - { tipo: "lembrete" }: called by pg_cron (supabase/notificacoes.sql) with the x-cron-secret header.
//   At 18:00 Lisbon on open days: what is missing today (temperaturas, limpezas, relógio de ponto),
//   and on the month's last open day a reminder to count the stock (inventario.html).
//   At 23:00 Lisbon: who is still clocked in.
// Keys live in Supabase Vault (notif_vapid_publica, notif_vapid_privada, notif_cron), read through notif_segredos(),
// which only the service role can run (supabase/notificacoes.sql). Deployed with verify_jwt off: it checks callers itself.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
let segredos: Record<string, string> | null = null;
async function chaves() {
  if (segredos) return segredos;
  const { data, error } = await sb.rpc("notif_segredos");
  if (error || !data) throw new Error("Sem chaves de notificação.");
  segredos = data as Record<string, string>;
  webpush.setVapidDetails("https://chicomaria.github.io/webreq/", segredos.notif_vapid_publica, segredos.notif_vapid_privada);
  return segredos;
}

type Doc = Record<string, any>;
async function docs(col: string): Promise<{ id: string; data: Doc }[]> {
  const { data, error } = await sb.from("docs").select("id, data").eq("col", col);
  if (error) throw error;
  return data ?? [];
}

// Lisbon wall clock: day key (YYYY-MM-DD), hour and weekday
const TZ = "Europe/Lisbon";
const diaLx = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const horaLx = (d: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).format(d));
const semanaLx = (dia: string) => new Date(dia + "T12:00:00Z").getUTCDay();

// same rule as registos.js diaAberto: a day someone clocked in is open; otherwise config/abertura
function diaAberto(dia: string, cfg: Doc | null, pics: Doc[]) {
  if (pics.some((p) => p.tipo === "entrada" && p.em && diaLx(new Date(p.em)) === dia)) return true;
  const a = { dias: [4, 5, 6], abertos: [], fechados: [], ...(cfg || {}) };
  if ((a.fechados || []).includes(dia)) return false;
  if ((a.abertos || []).includes(dia)) return true;
  return (a.dias || []).includes(semanaLx(dia));
}

async function enviar(titulo: string, corpo: string, url: string, tag: string) {
  const subs = await docs("subscricoes");
  let ok = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification(s.data.sub, JSON.stringify({ titulo, corpo, url, tag }), { TTL: 3 * 3600 });
      ok++;
    } catch (e: any) {
      // the phone turned them off or the app was removed: forget it
      if (e && (e.statusCode === 404 || e.statusCode === 410)) await sb.from("docs").delete().eq("col", "subscricoes").eq("id", s.id);
    }
  }));
  return { enviados: ok, de: subs.length };
}

async function lembrete(agora: Date) {
  const hoje = diaLx(agora), hora = horaLx(agora);
  const pics = (await docs("picagens")).map((d) => d.data).filter((p) => p.em && p.pessoa);
  if (hora === 18) {
    const cfg = (await sb.from("docs").select("data").eq("col", "config").eq("id", "abertura").maybeSingle()).data?.data ?? null;
    if (!diaAberto(hoje, cfg, pics)) return { nada: "fechado hoje" };
    // last open day of the month: stock count, unless one was already started from the 25th on
    let inv: unknown = null;
    const fim = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)), 0)).getUTCDate();
    let ultimo = true;
    for (let d = Number(hoje.slice(8, 10)) + 1; d <= fim; d++) if (diaAberto(hoje.slice(0, 8) + String(d).padStart(2, "0"), cfg, pics)) { ultimo = false; break; }
    if (ultimo && !(await docs("inventarios")).some((x) => x.id >= hoje.slice(0, 8) + "25")) {
      inv = await enviar("Inventário do mês", "Hoje é o último dia aberto do mês: contar o stock depois do serviço.", "inventario.html", "inventario-" + hoje.slice(0, 7));
    }
    const temps = new Set((await docs("temperaturas")).map((d) => d.data).filter((t) => t.em && diaLx(new Date(t.em)) === hoje).map((t) => t.frio)).size;
    const limp = new Set((await docs("limpezas")).map((d) => d.data).filter((l) => l.dia === hoje).map((l) => l.area)).size;
    const entrou = pics.some((p) => p.tipo === "entrada" && diaLx(new Date(p.em)) === hoje);
    const falta = [
      temps < 6 ? "Temperaturas: " + temps + " de 6" : "",
      limp < 4 ? "Limpezas: " + limp + " de 4" : "",
      !entrou ? "Relógio de ponto: ninguém picou a entrada" : "",
    ].filter(Boolean);
    if (!falta.length) return { nada: "tudo registado", inv };
    return { ...(await enviar("Registos de hoje por fazer", falta.join(" · "), "./", "registos-" + hoje)), inv };
  }
  if (hora === 23) {
    // last event of each person; still in when it is an entrada from today
    const ult = new Map<string, Doc>();
    for (const p of pics) if (!ult.has(p.pessoa) || p.em > ult.get(p.pessoa)!.em) ult.set(p.pessoa, p);
    const dentro = [...ult.values()].filter((p) => p.tipo === "entrada" && diaLx(new Date(p.em)) === hoje).map((p) => p.nome || p.pessoa);
    if (!dentro.length) return { nada: "ninguém na casa" };
    return enviar("Picar a saída", "Ainda com entrada aberta: " + dentro.join(", ") + ".", "horarios.html", "saida-" + hoje);
  }
  return { nada: "fora de horas" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resposta({ erro: "Só POST." }, 405);
  let corpo: Doc = {};
  try { corpo = await req.json(); } catch (_) { /* empty body */ }
  try {
    const k = await chaves();
    if (corpo.tipo === "lembrete") {
      if (!k.notif_cron || req.headers.get("x-cron-secret") !== k.notif_cron) return resposta({ erro: "Sem autorização." }, 401);
      return resposta(await lembrete(new Date()));
    }
    if (corpo.tipo === "encomenda") {
      // only the team's signed-in account
      const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      const { data, error } = await sb.auth.getUser(jwt);
      if (error || !data?.user) return resposta({ erro: "Sem autorização." }, 401);
      const n = Math.max(0, Math.round(Number(corpo.n) || 0));
      return resposta(await enviar("Entrou uma encomenda", (n ? n + (n === 1 ? " artigo juntado" : " artigos juntados") : "Artigos juntados") + " à encomenda ativa.", "encomendas.html#res", "encomenda-" + Date.now()));
    }
    return resposta({ erro: "Tipo desconhecido." }, 400);
  } catch (e) {
    return resposta({ erro: String((e as Error)?.message || e) }, 500);
  }
});
