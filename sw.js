// Service worker: casca do app em cache-first, dados da planilha em network-first.
const VERSAO = 'acervo-65ze-v1.2.0';
const CASCA = `casca-${VERSAO}`;
const DADOS = 'acervo-65ze-dados';
const ARQUIVOS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/avisos.js',
  'js/config.js',
  'js/dados.js',
  'js/eventos.js',
  'js/formato.js',
  'js/graficos.js',
  'js/ui.js',
  'fonts/bricolage-grotesque-var.woff2',
  'fonts/ibm-plex-sans-400.woff2',
  'fonts/ibm-plex-sans-500.woff2',
  'fonts/ibm-plex-sans-600.woff2',
  'icons/favicon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CASCA).then((c) => c.addAll(ARQUIVOS)));
  // A nova versão espera o usuário tocar em "Atualizar" (mensagem 'pular-espera').
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('casca-') && k !== CASCA) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data?.tipo === 'pular-espera') self.skipWaiting();
  if (e.data?.tipo === 'versao?') e.source?.postMessage({ tipo: 'versao', versao: VERSAO });
});

// Toque numa notificação: traz o app para a frente na tela de avisos.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = janelas.find((c) => new URL(c.url).origin === self.location.origin);
    if (app) {
      await app.focus();
      app.postMessage({ tipo: 'abrir', tela: 'avisos' });
      return;
    }
    await self.clients.openWindow('./#avisos');
  })());
});

const ehDados = (url) => url.hostname === 'docs.google.com' || url.hostname.endsWith('.googleusercontent.com');

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (ehDados(url)) {
    // Network-first; em falha, devolve a última resposta guardada (sem o parâmetro anti-cache).
    const chave = new URL(url); chave.searchParams.delete('_');
    e.respondWith((async () => {
      try {
        const r = await fetch(req);
        if (r.ok) { const c = await caches.open(DADOS); await c.put(chave.href, r.clone()); }
        return r;
      } catch (err) {
        const c = await caches.open(DADOS);
        const guardada = await c.match(chave.href);
        if (guardada) {
          // Marca a resposta para o app saber que veio do cache e mostrar "Sem conexão".
          const h = new Headers(guardada.headers); h.set('X-Acervo-Cache', '1');
          return new Response(await guardada.blob(), { status: 200, headers: h });
        }
        throw err;
      }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const c = await caches.open(CASCA);
      return (await c.match('index.html')) || fetch(req);
    })());
    return;
  }

  // Cache-first para a casca do app.
  e.respondWith((async () => {
    const c = await caches.open(CASCA);
    const r = await c.match(req, { ignoreSearch: true });
    if (r) return r;
    const rede = await fetch(req);
    if (rede.ok && url.pathname.match(/\.(css|js|woff2|png|svg|webmanifest)$/)) c.put(req, rede.clone());
    return rede;
  })());
});
