const loadScene = () => {
  import('/static/js/future-scene.js?v=20261020-click-feeding').catch(() => {
    // The static hero remains usable if the canvas or module is unavailable.
  });
};

if ('requestIdleCallback' in window) {
  window.requestIdleCallback(loadScene, { timeout: 1200 });
} else {
  window.setTimeout(loadScene, 350);
}
