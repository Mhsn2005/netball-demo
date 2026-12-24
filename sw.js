/**
 * Keeps the app itself on the device, so that a tablet restarted in a hall without a network opens
 * the match desk again. Only the app: no answer of the server, no name and no figure is ever kept
 * here. Written by hand because the page carries a new nonce every time, which a list of file
 * hashes cannot describe.
 */
const FILES = 'netball-files';
const PAGE = new URL('./', self.registration.scope).href;
const MOST_FILES = 300;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const ours = (url) => url.origin === self.location.origin && !url.pathname.includes('/api/');
/** Built files carry a hash in their names: once stored, always right. */
const isBuilt = (url) => /-[\w-]{8}\.(js|css|woff2)$/.test(url.pathname);

/** The page, with its policy in its headers, exactly as the server sent it last. */
async function page(request) {
  const files = await caches.open(FILES);
  try {
    const answer = await fetch(request);
    // a picture or a file opened in the browser is a navigation too, and must not become the app
    const html = answer.headers.get('content-type')?.startsWith('text/html');
    if (answer.ok && !answer.redirected && html) await files.put(PAGE, answer.clone());
    return answer;
  } catch (offline) {
    const kept = await files.match(PAGE);
    if (kept) return kept;
    throw offline;
  }
}

async function file(request) {
  const files = await caches.open(FILES);
  const kept = await files.match(request.url);
  if (kept) return kept;
  const answer = await fetch(request);
  if (answer.ok) await files.put(request.url, answer.clone());
  return answer;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || !ours(url)) return;
  if (request.mode === 'navigate') event.respondWith(page(request));
  else if (isBuilt(url)) event.respondWith(file(request));
});

/** The first visit loads its files before this worker is there; the app then names them. */
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'keep' || !Array.isArray(event.data.urls)) return;
  event.waitUntil(
    (async () => {
      const files = await caches.open(FILES);
      const wanted = event.data.urls
        .map((u) => new URL(u, PAGE))
        .filter((u) => ours(u) && isBuilt(u));
      await Promise.all(
        wanted.map(
          async (u) => (await files.match(u.href)) || files.add(u.href).catch(() => undefined),
        ),
      );
      if (!(await files.match(PAGE))) await files.add(PAGE).catch(() => undefined);
      // files of older versions go first
      const kept = await files.keys();
      await Promise.all(
        kept.slice(0, Math.max(0, kept.length - MOST_FILES)).map((r) => files.delete(r)),
      );
    })(),
  );
});

/** The server has something to say. The text is made there; only this browser could open it. */
self.addEventListener('push', (event) => {
  let news = {};
  try {
    news = event.data?.json() ?? {};
  } catch {
    // not ours, or cut on the way; the browser wants something to be shown all the same
  }
  const rtl = news.lang !== 'en';
  event.waitUntil(
    self.registration.showNotification(news.title || 'Netball', {
      body: news.body || '',
      tag: news.tag,
      lang: news.lang,
      dir: rtl ? 'rtl' : 'ltr',
      icon: new URL('icon-192.png', PAGE).href,
      data: { link: news.link || '' },
    }),
  );
});

/** Opens what it is about, in the window that is there already if there is one. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = String(event.notification.data?.link ?? '').replace(/^\/+/, '');
  const target = new URL(path, PAGE);
  const address = target.href.startsWith(PAGE) ? target.href : PAGE; // nowhere but in this app
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window' });
      // never the match desk: a tap on a message must not end a recording
      const free = open.find((c) => !new URL(c.url).pathname.includes('/desk/'));
      if (free) {
        await free.focus();
        const moved = await free.navigate(address).catch(() => null);
        if (moved) return;
      }
      await self.clients.openWindow(address);
    })(),
  );
});
