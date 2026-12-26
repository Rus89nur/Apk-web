import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { expect, it, vi } from 'vitest';

function disk(fetch) {
  const blob = new Blob(['backup']);
  const fileName = 'gazprom_20261225_120000.gazprombackup';
  const ctx = { URL, URLSearchParams, File, fetch, location: { href: 'https://local.test/' },
    CatalogService: { createBackup: () => ({ blob, fileName }) } };
  const src = readFileSync('js/yandex-backup.js', 'utf8');
  const api = vm.runInNewContext(src.replace('return { bind };', 'return { upload, latest };') + '\nYandexBackup', ctx);
  return { api, fileName, blob };
}

it('uploads to a new file without forwarding the OAuth header', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ href: 'https://up.disk.yandex.net/upload' }))
    .mockResolvedValueOnce(new Response(null, { status: 201 }));
  const { api, fileName, blob } = disk(fetch);
  expect(await api.upload()).toBe(fileName);
  const params = new URL(fetch.mock.calls[1][0]).searchParams;
  expect(params.get('path')).toBe('app:/APK-backups/' + fileName);
  expect(params.get('overwrite')).toBe('false');
  expect(fetch.mock.calls[2][1].body).toBe(blob);
  expect(fetch.mock.calls[2][1].headers).toBeUndefined();
});

it('selects the newest matching backup and rejects incomplete downloads', async () => {
  const fetch = vi.fn();
  const { api, fileName } = disk(fetch);
  fetch.mockResolvedValueOnce(Response.json({ _embedded: { total: 2, items: [
    { type: 'file', name: 'other.json' }, { type: 'file', name: fileName, size: 100 },
  ] } })).mockResolvedValueOnce(Response.json({ href: 'https://down.disk.yandex.ru/download' }))
    .mockResolvedValueOnce(new Response('short'));
  await expect(api.latest()).rejects.toThrow('Размер копии');
  expect(new URL(fetch.mock.calls[0][0]).searchParams.get('sort')).toBe('-created');
  expect(new URL(fetch.mock.calls[1][0]).searchParams.get('path')).toBe('app:/APK-backups/' + fileName);
});

it('does not send the backup to an unrelated host', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ href: 'https://unrelated.example/upload' }));
  await expect(disk(fetch).api.upload()).rejects.toThrow('адрес передачи');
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
