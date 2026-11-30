(() => {
  const ext = typeof browser !== 'undefined' ? browser : chrome;
  const REQ_CHANNEL = 'WATCHER_EXT_REQ_V1';
  const RES_CHANNEL = 'WATCHER_EXT_RES_V1';

  const markReady = () => {
    try {
      if (document.documentElement) {
        document.documentElement.dataset.watcherExtension = '1.0.0';
      }
      window.dispatchEvent(
        new CustomEvent('watcher_extension_ready', { detail: { version: '1.0.0' } })
      );
    } catch {}
  };

  if (document.documentElement) {
    markReady();
  } else {
    window.addEventListener('DOMContentLoaded', markReady, { once: true });
  }

  function sendRuntimeMessage(message) {
    return new Promise((resolve, reject) => {
      try {
        const result = ext.runtime.sendMessage(message, (response) => {
          const lastError = ext.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message || 'Extension runtime error'));
            return;
          }
          resolve(response);
        });
        if (result && typeof result.then === 'function') {
          result.then(resolve, reject);
        }
      } catch (err) {
        reject(err);
      }
    });
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object' || msg.channel !== REQ_CHANNEL) return;

    const { requestId, action, payload } = msg;
    try {
      const response = await sendRuntimeMessage({ action, payload });
      window.postMessage(
        {
          channel: RES_CHANNEL,
          requestId,
          ok: Boolean(response && response.ok),
          data: response ? response.data : null,
          error: response && response.error ? response.error : null,
        },
        window.location.origin
      );
    } catch (err) {
      window.postMessage(
        {
          channel: RES_CHANNEL,
          requestId,
          ok: false,
          data: null,
          error: err && err.message ? err.message : 'Extension bridge unreachable',
        },
        window.location.origin
      );
    }
  });
})();
