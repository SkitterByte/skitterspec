/*
 * The relay page's service worker (feat-needs-push phase 2), served as
 * `/sw.js`. It runs in the browser, never in node.
 *
 * It does two things and nothing else: shows a push as a notification, and on
 * a tap opens the notification's own url, focusing a tab of this relay that
 * is already open rather than stacking another. No caching: the relay page is
 * read fresh, so a stale row can never be served from here.
 */
'use strict'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let d = {}
  try {
    d = event.data ? event.data.json() : {}
  } catch {
    d = { body: event.data ? event.data.text() : '' }
  }
  const title = typeof d.title === 'string' && d.title ? d.title : 'Hub'
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof d.body === 'string' ? d.body : '',
      tag: typeof d.tag === 'string' ? d.tag : undefined,
      icon: './_icon-192.png',
      badge: './_icon-192.png',
      data: { url: typeof d.url === 'string' ? d.url : './' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const scope = self.registration.scope
  let url = scope
  try {
    const u = new URL((event.notification.data && event.notification.data.url) || './', scope)
    // Only this relay's own pages: a payload can never send a tap elsewhere.
    if (u.origin === self.location.origin) url = u.href
  } catch {
    url = scope
  }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => {
      const tab = tabs.find((c) => c.url.startsWith(scope))
      if (!tab) return self.clients.openWindow(url)
      const go = 'navigate' in tab ? tab.navigate(url).catch(() => tab) : Promise.resolve(tab)
      return go.then((t) => (t || tab).focus())
    }),
  )
})
