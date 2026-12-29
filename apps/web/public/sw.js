/* LifeOS PWA Service Worker for Web Push Notifications (Phase 2C.2) */

self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload = { title: "LifeOS Reminder", body: "You have an upcoming item.", url: "/tasks" };
  try {
    payload = Object.assign(payload, event.data.json());
  } catch {
    payload.body = event.data.text();
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag || "lifeos-reminder",
      data: { url: payload.url || "/tasks" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/tasks";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
