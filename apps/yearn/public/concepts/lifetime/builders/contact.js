function trackOutbound(event) {
  const link = event.target.closest?.('a[data-build-event]')
  if (!link || link.origin === location.origin || (event.type === 'auxclick' && event.button !== 1)) return
  const action = link.dataset.buildEvent
  if (!['contact', 'demo'].includes(action)) return
  if (
    location.hostname !== 'yearn.fi' ||
    navigator.webdriver ||
    navigator.doNotTrack === '1' ||
    navigator.globalPrivacyControl
  )
    return

  try {
    if (localStorage.getItem('plausible_ignore') === 'true') return
    void fetch('/proxy/plausible/api/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true,
      body: JSON.stringify({
        name: 'build_' + action + '_open',
        domain: 'yearn.fi',
        url: location.origin + location.pathname
      })
    }).catch(() => {})
  } catch {
    // Navigation still works if the browser blocks storage or analytics.
  }
}

document.addEventListener('click', trackOutbound)
document.addEventListener('auxclick', trackOutbound)
