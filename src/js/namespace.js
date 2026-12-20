// === STORAGE NAMESPACE ===
// Production uses 'app:'. The demo build overrides this prefix before any
// script runs, so its keys (demo_app:*) never collide with real user data.

const STORAGE_NAMESPACE =
  (typeof window !== 'undefined' && window.__PASSCREATIVE_STORAGE_NAMESPACE__) || 'app:';
