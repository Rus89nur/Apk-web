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
        if (event.loaded >= blob.size) report('Жду подтверждения Яндекс Диска…', 99);
        else reportBytes(report, 'Выгрузка', event.loaded, blob.size);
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

  function reportBytes(report, label, loaded, total) {
    const percent = total > 0 ? Math.min(99, Math.floor(100 * loaded / total)) : 0;
    report(label + ' — ' + GazpromBackup.formatBytes(loaded) + ' из ' + GazpromBackup.formatBytes(total), percent);
  }

  async function withProgress(controller, update, task) {
    const { signal } = controller;
    let timer;
    function report(message, percent) {
      signal.throwIfAborted();
      clearTimeout(timer);
      update(message, percent);
      timer = setTimeout(() => controller.abort(new Error(
        message + ' Нет прогресса 2 минуты. Проверьте папку APK-backups перед повтором.'
      )), 120000);
    }
    const stopped = new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    try {
      return await Promise.race([task(report, signal), stopped]);
    } finally {
      clearTimeout(timer);
    }
  }

  function upload(controller, update) {
    return withProgress(controller, update, async (report, signal) => {
      report('Готовлю данные и фотографии…', 0);
      const backup = await CatalogService.createBackup(null, {
        signal, onProgress: (done, total) => report('Подготовка актов и фото — ' + done + ' из ' + total, Math.floor(100 * done / total)),
      });
      const { blob, fileName } = backup;
      report('Проверяю папку APK-backups…');
      await api('', { path: folder }, 'PUT', signal);
      report('Получаю ссылку для выгрузки…');
      const link = await api('/upload', { path: folder + '/' + fileName, overwrite: 'false' }, 'GET', signal);
      const url = transferUrl(link);
      reportBytes(report, 'Выгрузка', 0, blob.size);
      await sendBackup(url, blob, signal, report);
      report('Выгрузка завершена', 100);
      return backup;
    });
  }

  function latest(controller, update) {
    return withProgress(controller, update, downloadLatest);
  }

  async function downloadLatest(report, signal) {
    report('Ищу последнюю копию…');
    for (let offset = 0; ; offset += 100) {
      const result = await api('', { path: folder, sort: '-created', limit: 100, offset }, 'GET', signal);
      const { items, total } = result._embedded;
      const item = items.find(x => x.type === 'file' && /^gazprom_(?:web-\d+_)?\d{8}_\d{6}\.gazprombackup$/.test(x.name));
      if (item) {
        const link = await api('/download', { path: folder + '/' + item.name }, 'GET', signal);
        reportBytes(report, 'Загрузка', 0, item.size);
        const response = await fetch(transferUrl(link), { signal, cache: 'no-store', credentials: 'omit' });
        if (!response.ok) throw new Error('Ошибка загрузки (' + response.status + ').');
        let loaded = 0;
        const reader = response.body.getReader();
        const chunks = [];
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          loaded += value.byteLength;
          if (loaded > item.size) {
            await reader.cancel();
            throw new Error('Размер копии не совпадает. Повторите загрузку.');
          }
          chunks.push(value);
          reportBytes(report, 'Загрузка', loaded, item.size);
        }
        const file = new File(chunks, item.name, { type: 'application/json' });
        if (file.size !== item.size) throw new Error('Размер копии не совпадает. Повторите загрузку.');
        report('Файл загружен. Проверяю данные…', 100);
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
    const progress = document.getElementById('diskProgress');
    const bar = document.getElementById('diskBar');
    const percentLabel = document.getElementById('diskPercent');
    function update(message, percent) {
      status.textContent = message;
      progress.hidden = false;
      if (percent == null) bar.removeAttribute('value');
      else bar.value = percent;
      percentLabel.textContent = percent == null ? '…' : percent + '%';
    }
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
      progress.hidden = true;
      token = connectedId = input.value = '';
      showUpload(null);
      try { localStorage.removeItem(clientKey); localStorage.removeItem(uploadKey); } catch {}
      status.textContent = 'Подключение сброшено на этом устройстве.';
    };
    async function run(action) {
      progress.hidden = true;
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
        const controller = new AbortController();
        const uploading = action === 'upload';
        cancel.hidden = false;
        cancel.textContent = uploading ? 'Отменить выгрузку' : 'Отменить загрузку';
        cancel.onclick = () => controller.abort(new Error('Операция отменена. Данные в программе сохранены.'));
        bar.setAttribute('aria-label', uploading ? 'Выгрузка на Яндекс Диск' : 'Загрузка с Яндекс Диска');
        if (uploading) {
          const { fileName, appBuild, timestamp } = await upload(controller, update);
          const info = { id, appBuild, timestamp };
          try { localStorage.setItem(uploadKey, JSON.stringify(info)); } catch {}
          showUpload(info);
          status.textContent = 'Сохранено в APK-backups — ' + fileName;
          GazpromToast.success('Копия сохранена на Яндекс Диске');
        } else {
          const file = await latest(controller, update);
          cancel.hidden = true;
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
          progress.hidden = true;
          status.textContent = ok ? 'Восстанавливаю данные…' : 'Загрузка отменена. Данные не изменены.';
          if (ok) {
            await restore(file, { parsed, merge });
            status.textContent = '';
          }
        }
      } catch (error) {
        progress.hidden = true;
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
