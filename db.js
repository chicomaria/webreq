// Shared by every page of the back office: Supabase connection and a small document store on one table.
// Ligação ao Supabase (a chave "anon" é pública por natureza; o acesso é controlado pelas regras da tabela)
const SUPABASE_URL = "https://amzvovfwbfxaubotcrot.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFtenZvdmZ3YmZ4YXVib3Rjcm90Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTEzNTc4NTYsImV4cCI6MjEwNjkzMzg1Nn0.3Mt_FyPero3urqNF6cbq0SVuCM3BWZZw-F-WMd-VvV8";

// Small document store on top of one Supabase table (docs: col, id, data jsonb), live via Realtime.
function supabaseDb(sb) {
  const T = "docs", cache = new Map(), subs = new Map(), carregadas = new Set(), guardadas = new Map();
  // pages only hear about a collection once it has been read from the server (an empty cache is not "no documents"),
  // or, with no connection, once the copy saved on this phone has been put in its place
  const emit = (col) => { if (carregadas.has(col) || guardadas.has(col)) (subs.get(col) || []).forEach((fn) => fn()); if (carregadas.has(col)) offline.guardar(col, cache.get(col)); };
  // offline: shows the last copy saved on this phone (read-only in practice: writes still need the server)
  async function usarGuardado(col) {
    if (carregadas.has(col) || guardadas.has(col)) return;
    const g = await offline.ler(col); if (!g || carregadas.has(col)) return;
    guardadas.set(col, g.em); cache.set(col, new Map(g.rows)); emit(col); avisoGuardado();
  }
  function avisoGuardado() {
    const el = document.getElementById("sub"); if (!el || !erroTxt || !guardadas.size) return;
    const em = new Date(Math.min(...guardadas.values()));
    const txt = erroTxt.replace(/ · a mostrar .*$/, "") + " · a mostrar os dados guardados neste telemóvel a " + em.toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    erroTxt = txt; el.textContent = txt;
  }
  const fail = (error, status) => { const e = new Error(error.message || "erro"); e.code = error.code; e.status = status; throw e; };
  // a failed read says why in the page subtitle; the page's own text comes back once every collection reads again
  // (unless the page wrote something else in the meantime)
  const falhadas = new Set();
  let subAntes = null, erroTxt = null, renovadoEm = 0;
  function semLigacao(e, col) {
    falhadas.add(col);
    const el = document.getElementById("sub");
    if (el) { if (el.textContent !== erroTxt) subAntes = el.textContent; erroTxt = "Sem ligação à base de dados: " + motivoErro(e); el.textContent = erroTxt; }
    // the server no longer accepts this phone's session: try for a new one (supabase-js signs out by itself if that is refused)
    if (/jwt|jws/i.test(e.message || "") && Date.now() - renovadoEm > 60000) {
      renovadoEm = Date.now();
      sb.auth.refreshSession().then(({ error }) => { if (!error) reloadAll(); });
    }
    usarGuardado(col).catch(() => {});
    avisoGuardado();
  }
  async function load(col) {
    // without a session the rules return empty lists, which would look like lost data
    const { data: s } = await sb.auth.getSession();
    if (!s || !s.session) { const e = new Error("sem sessão"); e.code = "sem_sessao"; throw e; }
    const { data, error, status } = await sb.from(T).select("id,data").eq("col", col);
    if (error) fail(error, status);
    falhadas.delete(col);
    if (erroTxt != null && !falhadas.size) { const el = document.getElementById("sub"); if (el && el.textContent === erroTxt) el.textContent = subAntes; subAntes = erroTxt = null; }
    cache.set(col, new Map(data.map((r) => [r.id, r.data]))); carregadas.add(col); guardadas.delete(col); emit(col);
  }
  const reloadAll = () => { for (const c of cache.keys()) load(c).catch((e) => semLigacao(e, c)); };
  // a session that ends while the page is open goes back to the team-code screen, saying why when it is known
  sb.auth.onAuthStateChange((ev) => {
    if (ev !== "SIGNED_OUT") return;
    offline.apagar();
    try { sessionStorage.setItem("cm-saiu", erroTxt || "A sessão deste telemóvel terminou."); } catch (e) {}
    location.reload();
  });
  sb.channel("docs-live")
    .on("postgres_changes", { event: "*", schema: "public", table: T }, (p) => {
      const r = p.eventType === "DELETE" ? p.old : p.new;
      if (!r || !cache.has(r.col)) return;
      if (p.eventType === "DELETE") cache.get(r.col).delete(r.id); else cache.get(r.col).set(r.id, r.data);
      emit(r.col);
    })
    .subscribe((st) => { if (st === "SUBSCRIBED") reloadAll(); });
  // phones sleep and miss events: refresh when the app comes back to the screen
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reloadAll(); });
  window.addEventListener("online", reloadAll);
  // every few hours, a full copy of the database is saved on the phone (about 1 MB), so pages not opened lately also work offline
  setTimeout(async () => {
    try {
      if (navigator.onLine === false || Date.now() - Number(localStorage.getItem("cm-offline-tudo") || 0) < 6 * 3600e3) return;
      const { data: s } = await sb.auth.getSession(); if (!s || !s.session) return;
      const por = new Map();
      for (let de = 0; ; de += 1000) {
        const { data, error } = await sb.from(T).select("col,id,data").order("col").order("id").range(de, de + 999);
        if (error) return;
        for (const r of data) { if (!por.has(r.col)) por.set(r.col, new Map()); por.get(r.col).set(r.id, r.data); }
        if (data.length < 1000) break;
      }
      for (const [col, m] of por) if (!carregadas.has(col)) offline.guardar(col, m);
      localStorage.setItem("cm-offline-tudo", String(Date.now()));
    } catch (e) {}
  }, 5000);
  function watch(col, fn) {
    if (!subs.has(col)) subs.set(col, []);
    subs.get(col).push(fn);
    if (!cache.has(col)) { cache.set(col, new Map()); if (navigator.onLine === false) usarGuardado(col).catch(() => {}); load(col).catch((e) => semLigacao(e, col)); }
    else if (carregadas.has(col) || guardadas.has(col)) fn();
  }
  // writes only touch collections already cached; one that is not loaded yet is read fresh by the first watch()
  // (creating an empty entry here made a later watch() show that collection as empty)
  const local = (col, fn) => { const m = cache.get(col); if (m) { fn(m); emit(col); } };
  const merge = (a, b) => {
    if (!a || typeof a !== "object" || Array.isArray(a) || !b || typeof b !== "object" || Array.isArray(b)) return b;
    const o = { ...a }; for (const k of Object.keys(b)) o[k] = merge(a[k], b[k]); return o;
  };
  function doc(col, id) {
    return {
      async set(data) { const { error, status } = await sb.from(T).upsert({ col, id, data, atualizado: new Date().toISOString() }); if (error) fail(error, status); local(col, (m) => m.set(id, data)); },
      async update(patch) { const { error, status } = await sb.rpc("doc_update", { p_col: col, p_id: id, p_patch: patch }); if (error) fail(error, status); local(col, (m) => { if (m.has(id)) m.set(id, merge(m.get(id), patch)); }); },
      async delete() { const { error, status } = await sb.from(T).delete().eq("col", col).eq("id", id); if (error) fail(error, status); local(col, (m) => m.delete(id)); },
      // writes only when no document has this id yet (never replaces one written meanwhile), then reads the collection again
      async criar(data) { const { error, status } = await sb.from(T).upsert({ col, id, data, atualizado: new Date().toISOString() }, { ignoreDuplicates: true }); if (error) fail(error, status); if (cache.has(col)) await load(col); },
      onSnapshot(fn) { watch(col, () => { const d = cache.get(col).get(id); fn({ exists: d !== undefined, data: () => d }); }); },
    };
  }
  function query(col, order) {
    return {
      orderBy(field, dir) { return query(col, { ...order, field, dir }); },
      limit(n) { return query(col, { ...order, n }); },
      onSnapshot(fn) {
        watch(col, () => {
          let docs = [...cache.get(col)].map(([id, d]) => ({ id, data: () => d }));
          if (order && order.field) { const f = order.field, s = order.dir === "desc" ? -1 : 1; docs.sort((a, b) => String(a.data()[f] ?? "").localeCompare(String(b.data()[f] ?? "")) * s); }
          if (order && order.n) docs = docs.slice(0, order.n);
          fn({ docs });
        });
      },
    };
  }
  // one fresh read of a collection (also fills the cache), and many upserts in one request
  async function carregar(col) { await load(col); return new Map(cache.get(col)); }
  async function gravarVarios(rows) {
    for (let i = 0; i < rows.length; i += 200) {
      const part = rows.slice(i, i + 200), em = new Date().toISOString();
      const { error, status } = await sb.from(T).upsert(part.map((r) => ({ col: r.col, id: r.id, data: r.data, atualizado: em })));
      if (error) fail(error, status);
      for (const r of part) { const m = cache.get(r.col); if (m) m.set(r.id, r.data); }
    }
    new Set(rows.map((r) => r.col)).forEach(emit);
  }
  // calls a Supabase Edge Function with the team's session (e.g. "expandir", which asks Claude)
  async function funcao(nome, body) {
    const { data, error } = await sb.functions.invoke(nome, { body });
    if (error) fail(error, error.context && error.context.status);
    return data;
  }
  return {
    carregar, gravarVarios, funcao,
    doc: (path) => { const [c, i] = path.split("/"); return doc(c, i); },
    collection: (col) => Object.assign(query(col), {
      doc: (id) => doc(col, id),
      async add(data) { const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); await doc(col, id).set(data); return { id }; },
    }),
  };
}
// Copy of each collection on this phone (IndexedDB), so the pages still show the data with no connection.
// Saved after every read from the server; erased when the session ends.
const offline = (() => {
  let dbp = null; const tm = new Map();
  const abrir = () => dbp || (dbp = new Promise((ok, ko) => {
    const r = indexedDB.open("chicomaria-offline", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("cols");
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  }));
  const tx = async (modo, fn) => { const d = await abrir(); return new Promise((ok, ko) => { const t = d.transaction("cols", modo); const r = fn(t.objectStore("cols")); t.oncomplete = () => ok(r && r.result); t.onerror = () => ko(t.error); }); };
  return {
    ler: (col) => tx("readonly", (s) => s.get(col)).catch(() => null),
    guardar(col, m) {
      if (!m || typeof indexedDB === "undefined") return;
      clearTimeout(tm.get(col));
      tm.set(col, setTimeout(() => tx("readwrite", (s) => s.put({ em: Date.now(), rows: [...m] }, col)).catch(() => {}), 1500));
    },
    apagar: () => { try { indexedDB.deleteDatabase("chicomaria-offline"); } catch (e) {} },
  };
})();
const fileDownloads = {
  async save({ filename, data }) {
    const url = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
    const a = document.createElement("a"); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  },
};

// The whole team shares one Supabase user; each phone types the team code once and stays signed in.
const TEAM_EMAIL = "equipa@chicomaria.pt";
async function abrirDb() {
  let sb;
  try { sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "chicomaria-auth" } }); }
  catch (e) { return null; }
  let motivo = "";
  try {
    const { data, error } = await sb.auth.getSession();
    if (data && data.session) return supabaseDb(sb);
    // Supabase could not be reached to renew the stored session, which is kept: open the page (it says why) instead of asking for the code
    if (error && error.name === "AuthRetryableFetchError" && localStorage.getItem("chicomaria-auth")) return supabaseDb(sb);
    if (error) motivo = "A sessão não foi renovada: " + motivoErro(error) + ".";
  } catch (e) {}
  try { motivo = sessionStorage.getItem("cm-saiu") || motivo; sessionStorage.removeItem("cm-saiu"); } catch (e) {}
  await pedirCodigo(sb, motivo);
  return supabaseDb(sb);
}
function pedirCodigo(sb, motivo) {
  return new Promise((resolve) => {
    const el = (t, css, txt) => { const x = document.createElement(t); if (css) x.style.cssText = css; if (txt) x.textContent = txt; return x; };
    const ov = el("div", "position:fixed;inset:0;z-index:100;background:var(--bg,#eef1ee);display:flex;align-items:center;justify-content:center;padding:16px");
    const form = el("form", "width:100%;max-width:340px;display:grid;gap:12px;background:var(--paper,#fff);border:1px solid var(--line,#ddd);border-radius:14px;padding:20px");
    const t = el("div", "font-family:var(--font-display,sans-serif);font-weight:700;font-size:24px;text-transform:uppercase;letter-spacing:.03em", "Chico Maria");
    const p = el("div", "color:var(--muted,#666);font-size:14px", "Escreva o código da equipa. Só é preciso uma vez neste telemóvel.");
    const inp = el("input", "padding:12px;font-size:20px;border:1px solid var(--line,#ccc);border-radius:10px;background:var(--paper,#fff);color:var(--ink,#000)");
    inp.type = "password"; inp.autocomplete = "current-password"; inp.setAttribute("aria-label", "Código da equipa"); inp.placeholder = "Código da equipa";
    const err = el("div", "color:var(--warn,#a5532a);font-size:14px;min-height:18px", motivo);
    const b = el("button", "padding:12px;border:0;border-radius:10px;background:var(--accent,#2a47a8);color:#fff;font-weight:700;font-size:16px", "Entrar");
    b.type = "submit";
    form.append(t, p, inp, err, b); ov.append(form); document.body.append(ov); inp.focus();
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      if (!inp.value.trim()) { err.textContent = "Escreva o código."; return; }
      b.disabled = true; b.textContent = "A verificar…"; err.textContent = "";
      const { error } = await sb.auth.signInWithPassword({ email: TEAM_EMAIL, password: inp.value.trim() });
      if (error) { b.disabled = false; b.textContent = "Entrar"; err.textContent = error.code === "invalid_credentials" || /invalid login credentials/i.test(error.message || "") ? "Código errado." : "Não foi possível entrar: " + motivoErro(error) + "."; inp.select(); return; }
      ov.remove(); resolve();
    });
  });
}
// What went wrong, in words the team can act on. Reads carry the HTTP status (fail above); sign-in errors carry their own.
function motivoErro(e) {
  const st = (e && (e.status || (e.originalError && e.originalError.status))) || 0, m = String((e && e.message) || ""), nome = (e && e.name) || "";
  if (st === 540 || /paused/i.test(m)) return "a base de dados está em pausa no Supabase (retomar em supabase.com)";
  if (st === 429) return "demasiadas tentativas, espere um minuto";
  if (/api key/i.test(m)) return "o Supabase recusou a chave da app";
  if (/jwt|jws/i.test(m)) return "a sessão deste telemóvel deixou de valer";
  if (e && e.code === "sem_sessao") return "não foi possível contactar o Supabase para renovar a sessão";
  if (st >= 500) return "o Supabase está com problemas (erro " + st + "), tente daqui a pouco";
  if (nome === "AuthRetryableFetchError" || (!st && /fetch|network|load failed/i.test(m))) return navigator.onLine === false ? "sem internet" : "não foi possível contactar o Supabase (sem internet, ou a base de dados está em pausa)";
  // an error page instead of an answer, as a paused project sends
  if (nome === "AuthUnknownError" || /unexpected token|not valid json/i.test(m)) return "o Supabase respondeu com uma página de erro (base de dados em pausa?)";
  return "erro" + (st ? " " + st : "") + (m && m !== "{}" ? ", " + m.slice(0, 120) : "");
}
// rows: array of arrays; first row is the header. Semicolons and a BOM so Excel in Portugal opens it straight away.
function downloadCsv(filename, rows) {
  const esc = (v) => { v = v == null ? "" : String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const csv = "﻿" + rows.map((r) => r.map(esc).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// ---------- Notifications ----------
// Each phone that turns them on keeps its push subscription in subscricoes/{id}; the "notificar" function sends to all.
const VAPID_PUBLICA = "BDedu0TNtkA5y_gxMSqTOuppxBb8e8_94KiauWTBm_3vDkWdBvS4EF6cWGfTEQzSR648WsPlGlKWebK1EBPkkmM";
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
const notificacoes = {
  // supported here? On iPhone only once the app is on the home screen
  suportadas: () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
  ios: () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !(window.matchMedia("(display-mode: standalone)").matches || navigator.standalone),
  async estado() {
    if (!this.suportadas()) return "nao";
    if (Notification.permission === "denied") return "bloqueadas";
    const reg = await navigator.serviceWorker.getRegistration();
    const s = reg && await reg.pushManager.getSubscription();
    return s && Notification.permission === "granted" ? "ligadas" : "desligadas";
  },
  async ligar(db) {
    const reg = await navigator.serviceWorker.register("sw.js"); await navigator.serviceWorker.ready;
    if (await Notification.requestPermission() !== "granted") throw new Error("negado");
    const chave = Uint8Array.from(atob(VAPID_PUBLICA.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const s = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave });
    const j = s.toJSON();
    await db.collection("subscricoes").doc(await idSub(j.endpoint)).set({ sub: j, em: new Date().toISOString(), aparelho: navigator.userAgent.slice(0, 120) });
  },
  async desligar(db) {
    const reg = await navigator.serviceWorker.getRegistration();
    const s = reg && await reg.pushManager.getSubscription();
    if (!s) return;
    await db.collection("subscricoes").doc(await idSub(s.endpoint)).delete().catch(() => {});
    await s.unsubscribe();
  },
};
async function idSub(endpoint) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return [...new Uint8Array(h)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}
