import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { expect, it, vi } from 'vitest';

function disk(fetch, fileName = "gazprom_web-409_20261225_120000.gazprombackup") {
  const blob = new Blob(['backup']);
  const sent = vi.fn();
  class XMLHttpRequest {
    upload = {};
    open(method, url) { this.url = url; }
    send(body) {
      sent(this.url, body);
      this.upload.onprogress({ loaded: body.size / 2 });
      this.upload.onprogress({ loaded: body.size });
      this.status = 201;
      this.onload();
      this.onloadend();
    }
  }
  const ctx = { XMLHttpRequest, setTimeout, clearTimeout, GazpromBackup: { formatBytes: String }, URL, URLSearchParams, File, fetch, location: { href: 'https://local.test/' },
    CatalogService: { createBackup: () => ({ blob, fileName }) } };
  const src = readFileSync('js/yandex-backup.js', 'utf8');
  const api = vm.runInNewContext(src.replace('return { bind };', 'return { upload, latest };') + '\nYandexBackup', ctx);
  return { api, fileName, blob, sent };
}

it('uploads to a new file without forwarding the OAuth header', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ href: 'https://up.disk.yandex.net/upload' }))
    .mockResolvedValueOnce(new Response(null, { status: 201 }));
  const { api, fileName, blob, sent } = disk(fetch);
  const update = vi.fn();
  expect((await api.upload(new AbortController(), update)).fileName).toBe(fileName);
  expect(update).toHaveBeenCalledWith(expect.stringContaining('Выгрузка'), 50);
  expect(update).toHaveBeenLastCalledWith('Выгрузка завершена', 100);
  const params = new URL(fetch.mock.calls[1][0]).searchParams;
  expect(params.get('path')).toBe('app:/APK-backups/' + fileName);
  expect(params.get('overwrite')).toBe('false');
  expect(sent).toHaveBeenCalledWith('https://up.disk.yandex.net/upload', blob);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each(['gazprom_20261225_120000.gazprombackup', 'gazprom_web-409_20261225_120000.gazprombackup'])('checks downloaded size of %s', async name => {
  const fetch = vi.fn();
  const { api, fileName } = disk(fetch, name);
  fetch.mockResolvedValueOnce(Response.json({ _embedded: { total: 2, items: [
    { type: 'file', name: 'other.json' }, { type: 'file', name: fileName, size: 100 },
  ] } })).mockResolvedValueOnce(Response.json({ href: 'https://down.disk.yandex.ru/download' }))
    .mockResolvedValueOnce(new Response('short'));
  await expect(api.latest(new AbortController(), vi.fn())).rejects.toThrow('Размер копии');
  expect(new URL(fetch.mock.calls[0][0]).searchParams.get('sort')).toBe('-created');
  expect(new URL(fetch.mock.calls[1][0]).searchParams.get('path')).toBe('app:/APK-backups/' + fileName);
});

it('does not send the backup to an unrelated host', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ href: 'https://unrelated.example/upload' }));
  await expect(disk(fetch).api.upload(new AbortController(), vi.fn())).rejects.toThrow('адрес передачи');
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('keeps pasted ClientID lowercase and repairs previously capitalized IDs', () => {
  const html = readFileSync('index.html', 'utf8');
  expect(html).toMatch(/<input id="diskClientId"[^>]*data-no-capitalize/);
  const src = readFileSync('js/yandex-backup.js', 'utf8');
  const normalize = vm.runInNewContext(src.replace('return { bind };', 'return normalizeClientId;') + '\nYandexBackup', {
    URL, location: { href: 'https://local.test/' },
  });
  const id = 'b123456789abcdef0123456789abcdef';
  expect(normalize(id)).toBe(id);
  expect(normalize(' B' + id.slice(1) + ' ')).toBe(id);
  expect(normalize('OtherCaseSensitiveId')).toBe('OtherCaseSensitiveId');
});

it('stops stalled uploads and accepts cancellation', async () => {
  vi.useFakeTimers();
  try {
    const { api } = disk(() => new Promise(() => {}));
    const controller = new AbortController();
    const first = api.upload(controller, vi.fn());
    controller.abort(new Error('cancelled'));
    await expect(first).rejects.toThrow('cancelled');
    const stalled = expect(api.upload(new AbortController(), vi.fn())).rejects.toThrow('Нет прогресса');
    await vi.advanceTimersByTimeAsync(120001);
    await stalled;
  } finally {
    vi.useRealTimers();
  }
});

it('reports download progress by byte count and completes after size verification', async () => {
  const fetch = vi.fn();
  const { api, fileName } = disk(fetch);
  const bytes = new TextEncoder().encode('abcdefgh');
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.slice(0, 2));
      controller.enqueue(bytes.slice(2));
      controller.close();
    },
  });
  fetch.mockResolvedValueOnce(Response.json({ _embedded: { total: 1, items: [
    { type: 'file', name: fileName, size: 8 },
  ] } })).mockResolvedValueOnce(Response.json({ href: 'https://down.disk.yandex.ru/download' }))
    .mockResolvedValueOnce(new Response(stream));
  const update = vi.fn();
  const file = await api.latest(new AbortController(), update);
  expect(await file.text()).toBe('abcdefgh');
  expect(update.mock.calls.map(([, percent]) => percent)).toEqual([undefined, 0, 25, 99, 100]);
});

it('cancels a stalled download before importing data', async () => {
  const { api } = disk(() => new Promise(() => {}));
  const controller = new AbortController();
  const download = api.latest(controller, vi.fn());
  controller.abort(new Error('cancelled'));
  await expect(download).rejects.toThrow('cancelled');
});
