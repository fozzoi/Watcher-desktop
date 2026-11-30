(() => {
  const ext = typeof browser !== 'undefined' ? browser : chrome;

  const backendPill = document.getElementById('backendPill');
  const desktopStatus = document.getElementById('desktopStatus');
  const qbStatus = document.getElementById('qbStatus');
  const modeSelect = document.getElementById('modeSelect');
  const qbUrl = document.getElementById('qbUrl');
  const qbUser = document.getElementById('qbUser');
  const qbPass = document.getElementById('qbPass');
  const saveBtn = document.getElementById('saveBtn');
  const msg = document.getElementById('msg');
  const form = document.getElementById('configForm');

  function sendMsg(action, payload) {
    return new Promise((resolve, reject) => {
      const maybe = ext.runtime.sendMessage({ action, payload }, (res) => {
        if (ext.runtime.lastError) {
          reject(new Error(ext.runtime.lastError.message));
          return;
        }
        resolve(res);
      });
      if (maybe && typeof maybe.then === 'function') {
        maybe.then(resolve, reject);
      }
    });
  }

  async function refresh(populateInputs) {
    try {
      const res = await sendMsg('GET_STATUS', { probeQb: true });
      if (!res || !res.ok) throw new Error((res && res.error) || 'Failed loading status');
      const d = res.data;

      if (populateInputs) {
        modeSelect.value = d.mode || 'auto';
        qbUrl.value = d.qbUrl || '';
        qbUser.value = d.qbUsername || '';
        qbPass.placeholder = d.hasQbPassword ? 'Saved (leave blank to keep)' : 'password';
      }

      desktopStatus.textContent = d.desktopReachable
        ? d.desktopReady
          ? 'Connected'
          : 'Starting...'
        : 'Not running';

      qbStatus.textContent = d.qbConfigured
        ? d.qbConnected
          ? 'Connected'
          : d.qbError || 'Unreachable'
        : 'Not set';

      if (d.activeBackend === 'desktop') {
        backendPill.textContent = 'Watcher Desktop';
        backendPill.className = 'pill ok';
      } else if (d.activeBackend === 'qbittorrent') {
        backendPill.textContent = d.qbConnected ? 'qBittorrent WebUI' : 'qBittorrent (Error)';
        backendPill.className = d.qbConnected ? 'pill ok' : 'pill err';
      } else {
        backendPill.textContent = 'Not Connected';
        backendPill.className = 'pill err';
      }
    } catch (err) {
      backendPill.textContent = 'Error';
      backendPill.className = 'pill err';
      msg.textContent = err.message || 'Status error';
      msg.className = 'msg err';
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    saveBtn.disabled = true;
    msg.textContent = 'Saving and testing...';
    msg.className = 'msg';
    try {
      const payload = {
        mode: modeSelect.value,
        qbUrl: qbUrl.value.trim(),
        qbUsername: qbUser.value.trim(),
      };
      if (qbPass.value !== '') {
        payload.qbPassword = qbPass.value;
      }
      const res = await sendMsg('SAVE_CONFIG', payload);
      if (!res || !res.ok) throw new Error((res && res.error) || 'Save failed');
      qbPass.value = '';
      await refresh(true);
      msg.textContent = 'Saved configuration.';
      msg.className = 'msg ok';
    } catch (err) {
      msg.textContent = err.message || 'Failed saving settings';
      msg.className = 'msg err';
    } finally {
      saveBtn.disabled = false;
    }
  });

  refresh(true);
})();
