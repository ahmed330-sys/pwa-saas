(function () {
  if (window.__PWA_WIDGET_LOADED__) return;
  window.__PWA_WIDGET_LOADED__ = true;

  var scriptEl = document.currentScript || document.querySelector('script[src*="pwa-widget.js"]');
  if (!scriptEl) return;

  var scriptUrl;
  try {
    scriptUrl = new URL(scriptEl.src, window.location.href);
  } catch (e) {
    return;
  }

  var origin = scriptUrl.origin;
  var storeId = (scriptEl.getAttribute("data-store-id") || scriptUrl.searchParams.get("storeId") || "demo-store")
    .trim()
    .toLowerCase();

  var isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true ||
    String(document.referrer || "").indexOf("android-app://") === 0;

  var ua = navigator.userAgent || "";
  var isIOS = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
  var isAndroid = /Android/i.test(ua);
  var deferredPrompt = null;

  var cfg = {
    storeId: storeId,
    appName: "متجر التطبيق",
    storeUrl: window.location.href,
    iconUrl: "https://cdn-icons-png.flaticon.com/512/3081/3081559.png",
    btnText: "تثبيت التطبيق",
    promoText: "تصفح أسرع وتصلك العروض والخصومات",
    barBgColor: "#0f172a",
    btnBgColor: "#16a34a",
    plan: "pro"
  };

  function b64ToUint8(base64Str) {
    var pad = "=".repeat((4 - (base64Str.length % 4)) % 4);
    var b64 = (base64Str + pad).replace(/-/g, "+").replace(/_/g, "/");
    var raw = atob(b64);
    var arr = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return arr;
  }

  function addManifest() {
    if (document.querySelector('link[rel="manifest"][data-pwa-saas="1"]')) return;
    var link = document.createElement("link");
    link.rel = "manifest";
    link.setAttribute("data-pwa-saas", "1");
    link.href = origin + "/api/manifest/" + encodeURIComponent(storeId);
    document.head.appendChild(link);
  }

  async function enablePush(askNow) {
    try {
      if (!("serviceWorker" in navigator)) return { ok: false };
      var reg = await navigator.serviceWorker.register(origin + "/api/sw/" + encodeURIComponent(storeId));
      if (!("Notification" in window) || !("PushManager" in window)) return { ok: false };
      if (Notification.permission === "denied") return { ok: false, denied: true };

      var perm = Notification.permission;
      if (perm === "default" && askNow) {
        perm = await Notification.requestPermission();
      }
      if (perm !== "granted") return { ok: false };

      var r = await fetch(origin + "/api/vapid-public-key");
      if (!r.ok) return { ok: false };
      var j = await r.json();
      if (!j.publicKey) return { ok: false };

      var sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: b64ToUint8(j.publicKey)
        });
      }

      await fetch(origin + "/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId: storeId,
          subscription: sub,
          platform: isIOS ? "ios" : (isAndroid ? "android" : "desktop")
        })
      });
      return { ok: true };
    } catch (e) {
      return { ok: false };
    }
  }

  function showBox(title, msg, iosGuide) {
    var old = document.getElementById("pwa-saas-box");
    if (old) old.remove();

    var wrap = document.createElement("div");
    wrap.id = "pwa-saas-box";
    wrap.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,0.65);z-index:2147483647;display:flex;align-items:flex-end;justify-content:center;padding:16px;font-family:system-ui,-apple-system,Segoe UI,Tahoma,Arial,sans-serif;direction:rtl;";

    var card = document.createElement("div");
    card.style.cssText = "background:#fff;color:#0f172a;width:100%;max-width:430px;border-radius:16px;padding:18px;box-shadow:0 20px 40px rgba(0,0,0,0.25);text-align:right;";

    var top = document.createElement("div");
    top.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;";

    var h = document.createElement("strong");
    h.style.fontSize = "15px";
    h.textContent = title;

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "إغلاق";
    closeBtn.style.cssText = "background:#f1f5f9;color:#0f172a;border:none;border-radius:8px;padding:4px 10px;font-weight:700;cursor:pointer;";
    closeBtn.onclick = function () { wrap.remove(); };

    top.appendChild(h);
    top.appendChild(closeBtn);
    card.appendChild(top);

    var p = document.createElement("p");
    p.style.cssText = "margin:0 0 12px;font-size:13px;color:#475569;line-height:1.6;";
    p.textContent = msg;
    card.appendChild(p);

    if (iosGuide) {
      var ol = document.createElement("ol");
      ol.style.cssText = "margin:0 0 14px;padding-right:18px;font-size:13px;line-height:1.8;";
      ["اضغط على زر المشاركة (Share) في المتصفح.", "اختر إضافة إلى الصفحة الرئيسية (Add to Home Screen).", "اضغط إضافة (Add) لتثبيت التطبيق."].forEach(function (t) {
        var li = document.createElement("li");
        li.textContent = t;
        ol.appendChild(li);
      });
      card.appendChild(ol);
    }

    var nBtn = document.createElement("button");
    nBtn.type = "button";
    nBtn.textContent = "تفعيل إشعارات العروض والخصومات";
    nBtn.style.cssText = "width:100%;background:" + cfg.btnBgColor + ";color:#fff;border:none;border-radius:10px;padding:11px;font-size:14px;font-weight:700;cursor:pointer;";
    nBtn.onclick = async function () {
      var res = await enablePush(true);
      wrap.remove();
      if (res && res.ok) {
        alert("تم تفعيل الإشعارات بنجاح!");
      } else if (res && res.denied) {
        alert("الإشعارات محظورة من إعدادات المتصفح لهذا الموقع.");
      }
    };
    card.appendChild(nBtn);

    wrap.appendChild(card);
    document.body.appendChild(wrap);
  }

  function mountBar() {
    if (isStandalone) return;
    if (!document.body || document.getElementById("pwa-saas-bar")) return;

    var bar = document.createElement("div");
    bar.id = "pwa-saas-bar";
    bar.style.cssText = "position:sticky;top:0;left:0;right:0;width:100%;z-index:2147483646;background:" + cfg.barBgColor + ";color:#fff;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;box-shadow:0 4px 16px rgba(0,0,0,0.16);font-family:system-ui,-apple-system,Segoe UI,Tahoma,Arial,sans-serif;direction:rtl;";

    var left = document.createElement("div");
    left.style.cssText = "display:flex;align-items:center;gap:10px;min-width:0;flex:1;";

    var img = document.createElement("img");
    img.src = cfg.iconUrl;
    img.alt = cfg.appName;
    img.style.cssText = "width:36px;height:36px;border-radius:9px;object-fit:cover;flex-shrink:0;background:#fff;";

    var txtWrap = document.createElement("div");
    txtWrap.style.minWidth = "0";

    var titleEl = document.createElement("div");
    titleEl.textContent = cfg.appName;
    titleEl.style.cssText = "font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";

    var promoEl = document.createElement("div");
    promoEl.textContent = cfg.promoText;
    promoEl.style.cssText = "font-size:12px;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";

    txtWrap.appendChild(titleEl);
    txtWrap.appendChild(promoEl);

    if (cfg.plan === "free") {
      var poweredEl = document.createElement("div");
      poweredEl.textContent = "مدعوم بواسطة المنصة";
      poweredEl.style.cssText = "font-size:10px;color:#cbd5e1;opacity:0.85;";
      txtWrap.appendChild(poweredEl);
    }

    left.appendChild(img);
    left.appendChild(txtWrap);

    var right = document.createElement("div");
    right.style.cssText = "display:flex;align-items:center;gap:8px;flex-shrink:0;";

    var installBtn = document.createElement("button");
    installBtn.type = "button";
    installBtn.textContent = cfg.btnText;
    installBtn.style.cssText = "background:" + cfg.btnBgColor + ";color:#fff;border:none;border-radius:8px;padding:8px 13px;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap;";

    var xBtn = document.createElement("button");
    xBtn.type = "button";
    xBtn.textContent = "X";
    xBtn.style.cssText = "background:rgba(255,255,255,0.14);color:#fff;border:none;border-radius:8px;padding:6px 9px;font-size:12px;font-weight:700;cursor:pointer;";
    xBtn.onclick = function () { bar.remove(); };

    installBtn.onclick = async function () {
      var pushRes = await enablePush(true);
      if (deferredPrompt) {
        deferredPrompt.prompt();
        try { await deferredPrompt.userChoice; } catch (e) {}
        deferredPrompt = null;
        return;
      }
      if (isIOS) {
        showBox("تثبيت " + cfg.appName, "اتبع الخطوات التالية لإضافة التطبيق على الآيفون:", true);
        return;
      }
      showBox(
        "تثبيت " + cfg.appName,
        pushRes && pushRes.ok
          ? "تم تفعيل الإشعارات بنجاح. لتثبيت التطبيق كأيقونة على جهازك، اختر تثبيت التطبيق أو إضافة إلى الشاشة الرئيسية من قائمة المتصفح."
          : "لتثبيت التطبيق على جهازك، افتح قائمة المتصفح واختر تثبيت التطبيق أو إضافة إلى الشاشة الرئيسية.",
        false
      );
    };

    right.appendChild(installBtn);
    right.appendChild(xBtn);

    bar.appendChild(left);
    bar.appendChild(right);

    if (document.body.firstChild) {
      document.body.insertBefore(bar, document.body.firstChild);
    } else {
      document.body.appendChild(bar);
    }
  }

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferredPrompt = e;
  });

  window.addEventListener("appinstalled", function () {
    var b = document.getElementById("pwa-saas-bar");
    if (b) b.remove();
  });

  async function start() {
    try {
      var res = await fetch(origin + "/api/stores/" + encodeURIComponent(storeId));
      if (res.ok) {
        var data = await res.json();
        if (data && data.store) {
          for (var k in data.store) {
            if (Object.prototype.hasOwnProperty.call(data.store, k) && data.store[k] != null) {
              cfg[k] = data.store[k];
            }
          }
        }
      }
    } catch (e) {}

    addManifest();
    enablePush(false);

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", mountBar);
    } else {
      mountBar();
    }
  }

  start();
})();
