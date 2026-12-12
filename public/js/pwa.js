export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  } catch (err) {
    console.warn('Service worker registration failed:', err)
    return null
  }
}

if (typeof window !== 'undefined') {
  if (document.readyState === 'complete') {
    registerServiceWorker()
  } else {
    window.addEventListener('load', () => {
      registerServiceWorker()
    })
  }
}
