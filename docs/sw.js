// Guarda a casca do app para abrir sem internet e mostra as notificações no celular.
// Chamadas ao servidor nunca passam pelo cache.
const V = "ser-v32";
const SHELL = ["./", "index.html", "api.js", "config.js", "manifest.webmanifest", "icon-180.png", "icon-512.png", "icon-badge.png", "logo-ser.png", "logo.svg"];
self.addEventListener("install", e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.endsWith(".apk")) return;   // o aplicativo para baixar não vai para o cache
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request).then(r => r || caches.match("index.html"))));
});

// ---------- Notificações (Web Push) ----------
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { try { d = { body: e.data.text() }; } catch (__) {} }
  const url = new URL(d.url || "./?aba=avisos", self.registration.scope).href;
  if (self.navigator && self.navigator.setAppBadge) self.navigator.setAppBadge().catch(() => {});   // bolinha no ícone do app
  e.waitUntil(self.registration.showNotification(d.title || "Ser", {
    body: d.body || "Você tem um aviso novo no Ser.",
    icon: "icon-512.png",
    badge: "icon-badge.png",   // ícone pequeno da barra de notificações do Android
    tag: d.tag || "ser-" + Date.now(),
    renotify: true,             // avisa de novo (som/vibração) mesmo se trocar uma notificação igual
    silent: false,
    vibrate: [300, 120, 300, 120, 300],
    requireInteraction: true,   // no computador fica na tela até a pessoa clicar
    timestamp: d.ts || Date.now(),
    data: { url },
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || self.registration.scope;
  const aba = new URL(url).searchParams.get("aba") || "avisos";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => x.url.indexOf(self.registration.scope) === 0);
    if (c) { c.postMessage({ aba }); return c.focus(); }   // app já aberto: vai para a aba
    return self.clients.openWindow(url);
  }));
});
