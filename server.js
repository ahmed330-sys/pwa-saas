const fs = require('fs');
const path = require('path');
const express = require('express');
const webpush = require('web-push');

const app = express();
const PORT = process.env.PORT || 3000;

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const VAPID_FILE = path.join(ROOT_DIR, 'vapid.json');

fs.mkdirSync(PUBLIC_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

app.use(express.json({ limit: '1mb' }));
app.use(express.static(PUBLIC_DIR));

function loadOrCreateVapidKeys() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return {
      subject: process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
      publicKey: process.env.VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY,
    };
  }

  if (fs.existsSync(VAPID_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8'));
      if (parsed.publicKey && parsed.privateKey) {
        return {
          subject: parsed.subject || 'mailto:admin@example.com',
          publicKey: parsed.publicKey,
          privateKey: parsed.privateKey,
        };
      }
    } catch (_) {}
  }

  const generated = webpush.generateVAPIDKeys();
  const keys = {
    subject: 'mailto:admin@example.com',
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
  };
  fs.writeFileSync(VAPID_FILE, JSON.stringify(keys, null, 2), 'utf8');
  return keys;
}

const vapidKeys = loadOrCreateVapidKeys();
webpush.setVapidDetails(vapidKeys.subject, vapidKeys.publicKey, vapidKeys.privateKey);

function sanitizeStoreId(rawId) {
  const cleaned = String(rawId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'demo-store';
}

function defaultStore(origin) {
  const cleanOrigin = (origin || `http://localhost:${PORT}`).replace(/\/+$/, '');
  return {
    storeId: 'demo-store',
    appName: 'متجر الأناقة',
    storeUrl: `${cleanOrigin}/`,
    iconUrl: 'https://cdn-icons-png.flaticon.com/512/3081/3081559.png',
    btnText: 'تثبيت التطبيق 📲',
    promoText: 'تصفح أسرع وتصلك العروض والخصومات أولاً بأول',
    barBgColor: '#0f172a',
    btnBgColor: '#16a34a',
    plan: 'pro',
    updatedAt: new Date().toISOString(),
  };
}

function createInitialDb() {
  return {
    stores: {
      'demo-store': defaultStore(`http://localhost:${PORT}`),
    },
    subscriptions: {
      'demo-store': [],
    },
    notifications: {
      'demo-store': [],
    },
  };
}

function loadDb() {
  if (!fs.existsSync(DB_FILE)) {
    const initial = createInitialDb();
    saveDb(initial);
    return initial;
  }

  try {
    const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    const base = createInitialDb();
    const merged = {
      stores: { ...base.stores, ...(raw.stores || {}) },
      subscriptions: { ...base.subscriptions, ...(raw.subscriptions || {}) },
      notifications: { ...base.notifications, ...(raw.notifications || {}) },
    };

    for (const storeId of Object.keys(merged.stores)) {
      if (!Array.isArray(merged.subscriptions[storeId])) {
        merged.subscriptions[storeId] = [];
      }
      if (!Array.isArray(merged.notifications[storeId])) {
        merged.notifications[storeId] = [];
      }
    }
    return merged;
  } catch (_) {
    const initial = createInitialDb();
    saveDb(initial);
    return initial;
  }
}

function saveDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

function getRequestOrigin(req) {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto = Array.isArray(forwardedProto)
    ? forwardedProto[0]
    : (forwardedProto || req.protocol || 'http').split(',')[0].trim();
  const host = req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`.replace(/\/+$/, '');
}

function buildServiceWorkerCode(storeId) {
  const safeStoreId = JSON.stringify(storeId);
  return `const STORE_ID = ${safeStoreId};
const CACHE_NAME = 'pwa-saas-cache-' + STORE_ID;

self.addEventListener('install', function (event) {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (key) {
            return key.startsWith('pwa-saas-cache-') && key !== CACHE_NAME;
          })
          .map(function (key) {
            return caches.delete(key);
          })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('push', function (event) {
  let payload = {
    title: 'إشعار جديد من المتجر',
    body: 'لدينا عروض ومنتجات جديدة بانتظارك!',
    icon: '',
    image: '',
    url: '/'
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = Object.assign({}, payload, parsed);
    } catch (_) {
      payload.body = event.data.text() || payload.body;
    }
  }

  const options = {
    body: payload.body,
    icon: payload.icon || undefined,
    image: payload.image || undefined,
    badge: payload.icon || undefined,
    dir: 'rtl',
    lang: 'ar',
    data: {
      url: payload.url || '/'
    }
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client) {
            return client.navigate(targetUrl);
          }
          return;
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
`;
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

app.get('/api/vapid-public-key', (req, res) => {
  res.json({ publicKey: vapidKeys.publicKey });
});

app.get('/api/stores', (req, res) => {
  const db = loadDb();
  const list = Object.values(db.stores).map((store) => ({
    ...store,
    subscribersCount: (db.subscriptions[store.storeId] || []).length,
    notificationsCount: (db.notifications[store.storeId] || []).length,
  }));
  res.json({ stores: list });
});

app.get('/api/stores/:storeId', (req, res) => {
  const storeId = sanitizeStoreId(req.params.storeId);
  const db = loadDb();
  const origin = getRequestOrigin(req);
  const store = db.stores[storeId] || { ...defaultStore(origin), storeId };

  res.json({
    store,
    subscribersCount: (db.subscriptions[storeId] || []).length,
    notifications: db.notifications[storeId] || [],
  });
});

app.post('/api/stores', (req, res) => {
  const origin = getRequestOrigin(req);
  const body = req.body || {};
  const storeId = sanitizeStoreId(body.storeId);

  const existing = loadDb().stores[storeId];
  const storeUrlRaw = String(body.storeUrl || (existing && existing.storeUrl) || `${origin}/`).trim();
  const iconUrlRaw = String(
    body.iconUrl || (existing && existing.iconUrl) || 'https://cdn-icons-png.flaticon.com/512/3081/3081559.png'
  ).trim();

  const storeRecord = {
    storeId,
    appName: String(body.appName || (existing && existing.appName) || 'متجر الأناقة').trim(),
    storeUrl: storeUrlRaw,
    iconUrl: iconUrlRaw,
    btnText: String(body.btnText || (existing && existing.btnText) || 'تثبيت التطبيق 📲').trim(),
    promoText: String(
      body.promoText || (existing && existing.promoText) || 'تصفح أسرع وتصلك العروض والخصومات أولاً بأول'
    ).trim(),
    barBgColor: String(body.barBgColor || (existing && existing.barBgColor) || '#0f172a').trim(),
    btnBgColor: String(body.btnBgColor || (existing && existing.btnBgColor) || '#16a34a').trim(),
    plan: body.plan === 'free' ? 'free' : 'pro',
    updatedAt: new Date().toISOString(),
  };

  const db = loadDb();
  db.stores[storeId] = storeRecord;
  if (!Array.isArray(db.subscriptions[storeId])) {
    db.subscriptions[storeId] = [];
  }
  if (!Array.isArray(db.notifications[storeId])) {
    db.notifications[storeId] = [];
  }
  saveDb(db);

  const embedScript = `<script src="${origin}/pwa-widget.js" data-store-id="${storeId}" defer></script>`;

  res.json({
    success: true,
    store: {
      ...storeRecord,
      subscribersCount: db.subscriptions[storeId].length,
      notificationsCount: db.notifications[storeId].length,
    },
    embedScript,
    manifestUrl: `${origin}/api/manifest/${storeId}`,
    swUrl: `${origin}/api/sw/${storeId}`,
  });
});

app.delete('/api/stores/:storeId', (req, res) => {
  const storeId = sanitizeStoreId(req.params.storeId);
  if (storeId === 'demo-store') {
    return res.status(400).json({ success: false, message: 'لا يمكن حذف المتجر الافتراضي.' });
  }

  const db = loadDb();
  delete db.stores[storeId];
  delete db.subscriptions[storeId];
  delete db.notifications[storeId];
  saveDb(db);

  res.json({ success: true });
});

app.get('/api/manifest/:storeId', (req, res) => {
  const storeId = sanitizeStoreId(req.params.storeId);
  const db = loadDb();
  const origin = getRequestOrigin(req);
  const store = db.stores[storeId] || { ...defaultStore(origin), storeId };

  let startUrl = store.storeUrl || `${origin}/`;
  try {
    const parsedStoreUrl = new URL(startUrl);
    parsedStoreUrl.searchParams.set('pwa_source', storeId);
    startUrl = parsedStoreUrl.toString();
  } catch (_) {}

  const manifest = {
    name: store.appName,
    short_name: store.appName.slice(0, 12) || store.appName,
    description: store.promoText,
    start_url: startUrl,
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: store.barBgColor || '#0f172a',
    dir: 'rtl',
    lang: 'ar',
    icons: [
      {
        src: store.iconUrl,
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any maskable',
      },
      {
        src: store.iconUrl,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any maskable',
      },
    ],
  };

  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.json(manifest);
});

app.get('/api/sw/:storeId', (req, res) => {
  const storeId = sanitizeStoreId(req.params.storeId);
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  res.send(buildServiceWorkerCode(storeId));
});

app.get('/api/sw-download/:storeId', (req, res) => {
  const storeId = sanitizeStoreId(req.params.storeId);
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="pwa-sw-${storeId}.js"`);
  res.send(buildServiceWorkerCode(storeId));
});

app.post('/api/subscribe', (req, res) => {
  const body = req.body || {};
  const storeId = sanitizeStoreId(body.storeId);
  const subscription = body.subscription;

  if (!subscription || !subscription.endpoint) {
    return res.status(400).json({ success: false, message: 'بيانات الاشتراك غير مكتملة.' });
  }

  const db = loadDb();
  if (!db.stores[storeId]) {
    const origin = getRequestOrigin(req);
    db.stores[storeId] = { ...defaultStore(origin), storeId };
  }
  if (!Array.isArray(db.subscriptions[storeId])) {
    db.subscriptions[storeId] = [];
  }

  const exists = db.subscriptions[storeId].some(
    (item) => item.endpoint === subscription.endpoint
  );

  if (!exists) {
    db.subscriptions[storeId].push({
      ...subscription,
      subscribedAt: new Date().toISOString(),
      platform: String(body.platform || 'unknown'),
    });
    saveDb(db);
  }

  res.json({
    success: true,
    subscribersCount: db.subscriptions[storeId].length,
  });
});

app.post('/api/send-notification', async (req, res) => {
  const body = req.body || {};
  const storeId = sanitizeStoreId(body.storeId);
  const title = String(body.title || '').trim();
  const notifBody = String(body.body || '').trim();
  const image = String(body.image || '').trim();
  const url = String(body.url || '').trim();

  if (!title || !notifBody) {
    return res.status(400).json({ success: false, message: 'يرجى إدخال عنوان ونص الإشعار.' });
  }

  const db = loadDb();
  const origin = getRequestOrigin(req);
  const store = db.stores[storeId] || { ...defaultStore(origin), storeId };
  const subs = Array.isArray(db.subscriptions[storeId]) ? db.subscriptions[storeId] : [];

  if (subs.length === 0) {
    return res.status(400).json({
      success: false,
      message: 'لا يوجد مشتركون مسجلون لهذا المتجر حتى الآن.',
    });
  }

  const payload = JSON.stringify({
    title,
    body: notifBody,
    icon: store.iconUrl,
    image: image || undefined,
    url: url || store.storeUrl || `${origin}/`,
  });

  let sentCount = 0;
  const activeSubs = [];

  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          expirationTime: sub.expirationTime || null,
          keys: sub.keys,
        },
        payload
      );
      sentCount += 1;
      activeSubs.push(sub);
    } catch (err) {
      if (err && (err.statusCode === 404 || err.statusCode === 410)) {
        // الاشتراك منتهي الصلاحية وتمت إزالته
      } else {
        activeSubs.push(sub);
      }
    }
  }

  db.subscriptions[storeId] = activeSubs;
  if (!Array.isArray(db.notifications[storeId])) {
    db.notifications[storeId] = [];
  }

  const record = {
    id: `notif-${Date.now()}`,
    title,
    body: notifBody,
    image: image || null,
    url: url || store.storeUrl || `${origin}/`,
    sentCount,
    sentAt: new Date().toISOString(),
  };

  db.notifications[storeId].unshift(record);
  db.notifications[storeId] = db.notifications[storeId].slice(0, 30);
  saveDb(db);

  res.json({
    success: true,
    sentCount,
    subscribersCount: activeSubs.length,
    message: `تم إرسال الإشعار بنجاح إلى ${sentCount} جهاز.`,
    notification: record,
  });
});

app.listen(PORT, () => {
  console.log(`PWA SaaS server running at http://localhost:${PORT}`);
});
