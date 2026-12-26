/** В памяти вкладки остаётся токен, в настройках только публичный ClientID. */
const YandexBackup = (() => {
  const folder = 'app:/APK-backups';
  const clientKey = 'apk.disk.clientId';
  const redirect = new URL('yandex-callback.html', location.href).href;
  let token = '';
  let expiresAt = 0;
  let connectedId = '';

  function normalizeClientId(value) {
    const id = value.trim();
    return /^[a-f0-9]{32}$/i.test(id) ? id.toLowerCase() : id;
  }

  function authorize(clientId) {
    if (connectedId === clientId && token && Date.now() < expiresAt) return Promise.resolve();
    const state = crypto.randomUUID();
    const params = new URLSearchParams({
      response_type: 'token', client_id: clientId, state, redirect_uri: redirect,
    });
    return new Promise((resolve, reject) => {
      const channel = new BroadcastChannel('apk-disk-' + state);
      const popup = window.open('https://oauth.yandex.ru/authorize?' + params, '_blank', 'popup,width=560,height=720');
      if (!popup) {
        channel.close();
        reject(new Error('Разрешите всплывающие окна для входа в Яндекс ID.'));
        return;
      }
      function finish(error) {
        clearTimeout(timeout);
        clearInterval(check);
        channel.close();
        if (error) reject(new Error(error));
        else resolve();
      }
      const timeout = setTimeout(() => finish('Время входа истекло. Повторите попытку.'), 180000);
      const check = setInterval(() => {
        if (popup.closed) finish('Окно входа закрыто. Повторите попытку.');
      }, 1500);
      channel.onmessage = ({ data }) => {
        if (!data.token) return finish('Яндекс не предоставил доступ к Диску.');
        token = data.token;
        connectedId = clientId;
        expiresAt = Date.now() + (Number(data.expires) || 3600) * 1000;
        finish();
      };
    });
  }

  async function api(endpoint, params, method = 'GET', signal) {
    const url = 'https://cloud-api.yandex.net/v1/disk/resources' + endpoint + '?' + new URLSearchParams(params);
    const response = await fetch(url, {
      method, signal, headers: { Authorization: 'OAuth ' + token }, cache: 'no-store', redirect: 'error',
    });
    if (response.status === 401) {
      token = '';
      throw new Error('Войдите в Яндекс ID повторно.');
    }
    if (response.status === 403) throw new Error('Проверьте право приложения на доступ к папке Яндекс Диска.');
    if (response.status === 507) throw new Error('На Яндекс Диске не хватает места.');
    if (method === 'PUT' && response.status === 409) return;
    if (response.status === 404) throw new Error('Папка или копия не найдена. Сначала выгрузите копию на этот Диск.');
    if (!response.ok) throw new Error('Ошибка Яндекс Диска (' + response.status + ').');
    return response.json();
  }

  function transferUrl(link) {
    const url = new URL(link.href);
    if (url.protocol !== 'https:' || !/\.(yandex\.(ru|net|com)|yadi\.sk)$/.test(url.hostname)) {
      throw new Error('Не удалось проверить адрес передачи файла.');
    }
    return url;
  }

  function sendBackup(url, blob, signal, report) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url.href);
      const stop = () => xhr.abort();
      signal.addEventListener('abort', stop, { once: true });
      xhr.onloadend = () => signal.removeEventListener('abort', stop);
      xhr.upload.onprogress = event => {
        if (event.loaded >= blob.size) report('Файл передан. Жду подтверждения Яндекс Диска…');
        else report('Передача на Диск — ' + Math.floor(100 * event.loaded / blob.size) + '% из ' + GazpromBackup.formatBytes(blob.size));
      };
      xhr.onabort = () => reject(signal.reason);
      xhr.onerror = () => reject(new Error('Связь с Диском прервалась. Проверьте папку APK-backups перед повтором.'));
      xhr.onload = () => {
        if (xhr.status === 201 || xhr.status === 200) resolve();
        else reject(new Error('Диск не подтвердил сохранение (' + xhr.status + '). Проверьте APK-backups.'));
      };
      xhr.send(blob);
    });
  }

  async function upload(controller, update) {
    const { signal } = controller;
    let timer;
    function report(message) {
      signal.throwIfAborted();
      clearTimeout(timer);
      update(message);
      timer = setTimeout(() => controller.abort(new Error(
        message + ' Нет прогресса 2 минуты. Проверьте папку APK-backups перед повтором.'
      )), 120000);
    }
    const stopped = new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    async function perform() {
      report('Готовлю данные и фотографии…');
      const backup = await CatalogService.createBackup(null, {
        signal, onProgress: (done, total) => report('Подготовка актов и фото — ' + done + ' из ' + total),
      });
      const { blob, fileName } = backup;
      report('Проверяю папку APK-backups…');
      await api('', { path: folder }, 'PUT', signal);
      report('Получаю ссылку для выгрузки…');
      const link = await api('/upload', { path: folder + '/' + fileName, overwrite: 'false' }, 'GET', signal);
      const url = transferUrl(link);
      report('Передача на Диск — 0% из ' + GazpromBackup.formatBytes(blob.size));
      await sendBackup(url, blob, signal, report);
      return backup;
    }
    try {
      return await Promise.race([perform(), stopped]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function latest() {
    for (let offset = 0; ; offset += 100) {
      const result = await api('', { path: folder, sort: '-created', limit: 100, offset });
      const { items, total } = result._embedded;
      const item = items.find(x => x.type === 'file' && /^gazprom_(?:web-\d+_)?\d{8}_\d{6}\.gazprombackup$/.test(x.name));
      if (item) {
        const link = await api('/download', { path: folder + '/' + item.name });
        const response = await fetch(transferUrl(link), { cache: 'no-store', credentials: 'omit' });
        if (!response.ok) throw new Error('Ошибка загрузки (' + response.status + ').');
        const file = new File([await response.blob()], item.name, { type: 'application/json' });
        if (file.size !== item.size) throw new Error('Размер копии не совпадает. Повторите загрузку.');
        return file;
      }
      if (!items.length || offset + items.length >= total) break;
    }
    throw new Error('В папке APK-backups нет резервных копий.');
  }

  function bind(restore) {
    const input = document.getElementById('diskClientId');
    const settings = document.getElementById('diskSettings');
    const status = document.getElementById('diskStatus');
    const cancel = document.getElementById('diskCancel');
    const buttons = document.querySelectorAll('[data-disk-action]');
    const lastUpload = document.getElementById('diskLastUpload');
    const uploadKey = 'apk.disk.lastUpload';
    function showUpload(info) {
      lastUpload.textContent = info && info.id === input.value.trim()
        ? 'Последняя выгрузка с этого устройства: ' + GazpromBackup.backupLabel(info) : '';
    }
    const disconnect = document.getElementById('diskDisconnect');
    document.getElementById('diskRedirect').textContent = redirect;
    try { input.value = normalizeClientId(localStorage.getItem(clientKey) || ''); } catch {}
    function readUpload() {
      try { showUpload(JSON.parse(localStorage.getItem(uploadKey))); } catch {}
    }
    readUpload();
    input.addEventListener('input', readUpload);
    disconnect.onclick = () => {
      token = connectedId = input.value = '';
      showUpload(null);
      try { localStorage.removeItem(clientKey); localStorage.removeItem(uploadKey); } catch {}
      status.textContent = 'Подключение сброшено на этом устройстве.';
    };
    async function run(action) {
      const id = normalizeClientId(input.value);
      input.value = id;
      if (!/^[a-zA-Z0-9_-]{16,64}$/.test(id)) {
        settings.open = true;
        status.textContent = 'Для первого подключения укажите ClientID приложения Яндекса.';
        input.focus();
        return;
      }
      buttons.forEach(btn => { btn.disabled = true; });
      input.disabled = disconnect.disabled = true;
      try {
        status.textContent = 'Подключение к Яндекс Диску…';
        await authorize(id);
        try { localStorage.setItem(clientKey, id); } catch {}
        settings.open = false;
        if (action === 'upload') {
          const controller = new AbortController();
          cancel.hidden = false;
          cancel.onclick = () => controller.abort(new Error('Выгрузка отменена. Данные в программе сохранены.'));
          const { fileName, appBuild, timestamp } = await upload(controller, message => {
            status.textContent = message;
          });
          const info = { id, appBuild, timestamp };
          try { localStorage.setItem(uploadKey, JSON.stringify(info)); } catch {}
          showUpload(info);
          status.textContent = 'Сохранено в APK-backups — ' + fileName;
          GazpromToast.success('Копия сохранена на Яндекс Диске');
        } else {
          status.textContent = 'Загружаю последнюю копию…';
          const file = await latest();
          const parsed = await GazpromBackup.parseFile(file);
          const stats = GazpromBackup.getStats(parsed);
          if (document.getElementById('backupModal').hidden) {
            status.textContent = 'Окно закрыто. Данные не изменены.';
            return;
          }
          const merge = document.getElementById('backupMergeCheckbox').checked;
          const prompt = merge ? 'Объединить с текущими данными?' : 'Заменить все текущие данные этой копией?';
          const ok = await GazpromToast.confirm(
            `Копия от ${GazpromBackup.backupLabel(stats)}. Актов: ${stats.akts}. Записей реестра: ${stats.registry}.<br>${prompt}`,
            { title: 'Восстановление с Яндекс Диска', confirmLabel: merge ? 'Объединить' : 'Заменить' }
          );
          status.textContent = ok ? '' : 'Загрузка отменена. Данные не изменены.';
          if (ok) await restore(file, { parsed, merge });
        }
      } catch (error) {
        status.textContent = error instanceof TypeError ? 'Не удалось связаться с Яндекс Диском. Проверьте подключение и доступ.' : error.message;
      } finally {
        cancel.hidden = true;
        cancel.onclick = null;
        buttons.forEach(btn => { btn.disabled = false; });
        input.disabled = disconnect.disabled = false;
      }
    }
    buttons.forEach(btn => { btn.onclick = () => run(btn.dataset.diskAction); });
  }
  return { bind };
})();
