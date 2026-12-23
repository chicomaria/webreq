// Service worker: keeps a copy of the pages, scripts and fonts so the installed app opens with no connection,
// and shows the push notifications sent by the "notificar" function.
// Pages and scripts of the site: network first (always the latest when online), the saved copy only offline.
// Versioned libraries and fonts from the CDNs: saved copy first. The database is never cached here (db.js keeps its own copy).
const CACHE = "chicomaria-v1";
const PAGINAS = [
  "./",
  "apple-touch-icon.png",
  "base.css",
  "bibliografia.html",
  "carta-dados.js",
  "carta-en.js",
  "carta-fr.js",
  "carta-logo.svg",
  "carta-patarra.jpg",
  "carta.html",
  "cocktails.html",
  "dados.js",
  "db.js",
  "encomendas.html",
  "favicon-32.png",
  "fichas.html",
  "fichas.js",
  "formacao-vinhos.html",
  "fornecedores.html",
  "horarios.html",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "index.html",
  "inventario.html",
  "limpezas.html",
  "manifest.webmanifest",
  "manual.html",
  "mercearia.html",
  "migracoes.js",
  "oleos.html",
  "painel.js",
  "pratos.html",
  "precos.js",
  "rececao.html",
  "redes.html",
  "registos.js",
  "temperaturas.html",
  "ui.js",
  "vendas.html",
  "vinhos.html",
  "vouchers.html"
];
const CDN = ["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js"];
self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all([...PAGINAS, ...CDN].map((u) => c.add(new Request(u, { cache: "reload" })).catch(() => {})))));
});
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("chicomaria-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));
const DE_CDN = /^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;
self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (r.method !== "GET") return;
  const url = new URL(r.url);
  if (url.origin === self.location.origin) {
    e.respondWith(fetch(r).then((res) => {
      if (res.ok) { const copia = res.clone(); caches.open(CACHE).then((c) => c.put(r, copia)); }
      return res;
    }).catch(() => caches.match(r, { ignoreSearch: true }).then((c) => c || (r.mode === "navigate" ? caches.match("./") : undefined)).then((c) => c || Response.error())));
  } else if (DE_CDN.test(r.url)) {
    e.respondWith(caches.match(r).then((c) => c || fetch(r).then((res) => {
      if (res.ok || res.type === "opaque") { const copia = res.clone(); caches.open(CACHE).then((c2) => c2.put(r, copia)); }
      return res;
    })));
  }
});
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { corpo: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.titulo || "Chico Maria", {
    body: d.corpo || "", tag: d.tag || undefined, icon: "icon-192.png", badge: "favicon-32.png", data: { url: d.url || "./" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    const c = cs.find((x) => x.url.startsWith(self.registration.scope));
    return c ? c.navigate(url).then((w) => (w || c).focus()) : self.clients.openWindow(url);
  }));
});
