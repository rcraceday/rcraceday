/* Web Push handlers (imported by the Vite PWA / Workbox service worker). */

self.addEventListener("push", (event) => {
  let payload = { title: "RCRaceday", body: "", url: "/", tag: "rcraceday" };
  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    }
  } catch {
    const text = event.data?.text?.();
    if (text) payload.body = text;
  }

  const options = {
    body: payload.body || "",
    icon: "/pwa/icon-192.png",
    badge: "/pwa/icon-192.png",
    tag: payload.tag || "rcraceday",
    data: {
      url: payload.url || "/",
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title || "RCRaceday", options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/";
  const absolute =
    targetUrl.startsWith("http")
      ? targetUrl
      : new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
      for (const client of clients) {
        if ("navigate" in client) {
          try {
            const next = await client.navigate(absolute);
            if (next && "focus" in next) {
              return next.focus();
            }
            if ("focus" in client) {
              return client.focus();
            }
          } catch {
            /* try another client or openWindow */
          }
        }
      }
      for (const client of clients) {
        if (client.url === absolute && "focus" in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(absolute);
      }
      return undefined;
    })
  );
});
