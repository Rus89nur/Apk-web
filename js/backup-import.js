/**
 * Импорт резервных копий iOS (.gazprombackup = JSON AppBackup).
 */
const GazpromBackup = (() => {
  /** Десктоп: расширения + MIME. */
  const ACCEPT = '.gazprombackup,.json,application/json,text/json,text/plain,application/octet-stream';
  /**
   * Телефон (iOS Safari): без image/* и video/* — иначе меню «Медиатека / Снять фото / Файл».
   * .gazprombackup часто приходит как application/octet-stream; .json — application/json.
   */
  const ACCEPT_MOBILE =
    '.gazprombackup,application/json,.json,text/json,text/plain,application/octet-stream';

  function normalizePhotoArray(photos) {
    if (!Array.isArray(photos)) return [];
    return photos.map((p) => {
      if (typeof p === 'string') return p;
      if (p && typeof p === 'object' && p.data) return p.data;
      return null;
    }).filter(Boolean);
  }

  function normalizeViolation(v) {
    if (!v || typeof v !== 'object') return v;
    return { ...v, photo: normalizePhotoArray(v.photo) };
  }

  function normalizeAkt(akt) {
    if (!akt || typeof akt !== 'object') return akt;
    const violations = (akt.violations || []).map(normalizeViolation);
    return { ...akt, violations };
  }

  /** Нормализация после JSON.parse (даты ISO, фото base64). */
  function normalizeBackup(raw) {
    if (!raw || typeof raw !== 'object') {
      throw new Error('Файл не содержит данных резервной копии');
    }
    if (!Array.isArray(raw.akts)) {
      throw new Error('Неверный формат: нет списка актов (akts)');
    }

    const akts = raw.akts.map(normalizeAkt);
    const trash = (raw.trash || []).map(normalizeAkt);

    let editableAkt = raw.editableAkt || null;
    if (editableAkt && editableAkt.akt) {
      const akt = normalizeAkt(editableAkt.akt);
      editableAkt = AktUtils.isShortFormat(akt)
        ? null
        : { ...editableAkt, akt };
    }

    const templateKey =
      typeof DocGenerator !== 'undefined' && DocGenerator.TEMPLATE_KEY
        ? DocGenerator.TEMPLATE_KEY
        : 'wordTemplate';
    const spravkaTemplateKey =
      typeof DocGenerator !== 'undefined' && DocGenerator.SPRAVKA_TEMPLATE_KEY
        ? DocGenerator.SPRAVKA_TEMPLATE_KEY
        : 'spravkaTemplate';
    const templates = raw.descriptionTemplates;
    const descriptionTemplates = Array.isArray(templates)
      ? templates.slice(0, 3).concat(['', '', '']).slice(0, 3)
      : ['', '', ''];

    return {
      version: raw.version || '1.0',
      timestamp: raw.timestamp || null,
      appBuild: typeof raw.appBuild === 'string' && /^web-\d+$/.test(raw.appBuild) ? raw.appBuild : null,
      akts,
      comissionPeople: raw.comissionPeople || [],
      organizations: raw.organizations || [],
      objects: raw.objects || [],
      predstavitely: raw.predstavitely || [],
      trash,
      editableAkt,
      editableAktReference: raw.editableAktReference || null,
      spravkas: raw.spravkas || [],
      editableSpravka: raw.editableSpravka || null,
      scheduleItems: raw.scheduleItems || [],
      violationEliminations: raw.violationEliminations || [],
      violationRegistry: raw.violationRegistry || [],
      violationTypes: raw.violationTypes || [],
      typeMappings: raw.typeMappings || {},
      violationTypeRegistries: raw.violationTypeRegistries || [],
      descriptionTemplates,
      [templateKey]: raw[templateKey] || raw.wordTemplate || null,
      wordTemplateName: raw.wordTemplateName || null,
      [spravkaTemplateKey]: raw[spravkaTemplateKey] || raw.spravkaTemplate || null,
      spravkaTemplateName: raw.spravkaTemplateName || null,
      spravkaTemplateSource: raw.spravkaTemplateSource || null,
      activeSpravkaTemplatePresetId: raw.activeSpravkaTemplatePresetId || null,
      savedSpravkaTemplates: raw.savedSpravkaTemplates || [],
      importedAt: new Date().toISOString(),
      sourceFileName: raw.sourceFileName || null,
    };
  }

  function restoreEditableReference(backup) {
    if (backup.editableAkt) return backup;

    const ref = backup.editableAktReference;
    if (!ref) return backup;

    const akt =
      backup.akts.find((a) => a.id === ref.aktId) ||
      backup.akts.find((a) => String(a.number) === String(ref.aktNumber));

    if (akt && !AktUtils.isShortFormat(akt)) {
      backup.editableAkt = {
        akt,
        isEditable: true,
        lastModified: ref.lastModified || new Date().toISOString(),
      };
    }
    return backup;
  }

  function getStats(backup) {
    const photoCount = (list) =>
      list.reduce(
        (n, a) =>
          n + (a.violations || []).reduce((s, v) => s + (v.photo?.length || 0), 0),
        0
      );

    return {
      version: backup.version,
      appBuild: backup.appBuild,
      timestamp: backup.timestamp,
      akts: backup.akts.length,
      trash: backup.trash.length,
      comission: backup.comissionPeople.length,
      organizations: backup.organizations.length,
      objects: backup.objects.length,
      predstavitely: backup.predstavitely.length,
      schedule: backup.scheduleItems.length,
      eliminations: backup.violationEliminations.length,
      registry: (backup.violationRegistry || []).length,
      photos: photoCount(backup.akts) + photoCount(backup.trash),
      editable: backup.editableAkt ? `№${backup.editableAkt.akt?.number}` : '—',
    };
  }

  /** Чтение текста файла: iOS Safari теряет доступ к File после сброса input.value. */
  async function readFileText(file) {
    const viaReader = () =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(reader.error || new Error('Не удалось прочитать файл'));
        reader.readAsText(file);
      });

    let text = '';
    if (typeof file.text === 'function') {
      try {
        text = await file.text();
      } catch {
        text = await viaReader();
      }
    } else {
      text = await viaReader();
    }

    text = text.replace(/^\uFEFF/, '').trim();
    if (!text) {
      throw new Error('Файл пустой или не удалось прочитать содержимое');
    }
    return text;
  }

  function parseJsonText(text, fileName) {
    const cleaned = String(text).replace(/^\uFEFF/, '').trim();
    let raw;
    try {
      raw = JSON.parse(cleaned);
    } catch {
      throw new Error('Файл не является корректным JSON');
    }
    const backup = normalizeBackup(raw);
    if (fileName) backup.sourceFileName = fileName;
    restoreEditableReference(backup);
    return backup;
  }

  async function parseFile(file) {
    const text = await readFileText(file);
    return parseJsonText(text, file.name);
  }

  function getTemplateKey() {
    return typeof DocGenerator !== 'undefined' && DocGenerator.TEMPLATE_KEY
      ? DocGenerator.TEMPLATE_KEY
      : 'wordTemplate';
  }

  function isCoarsePointerDevice() {
    return window.matchMedia('(pointer: coarse)').matches;
  }

  function stripInlinePhotos(catalog) {
    const stripAkt = (akt) => {
      if (!akt) return akt;
      return {
        ...akt,
        violations: (akt.violations || []).map((v) => ({ ...v, photo: [] })),
      };
    };
    const out = {
      ...catalog,
      akts: (catalog.akts || []).map(stripAkt),
      trash: (catalog.trash || []).map(stripAkt),
      importedWithoutPhotos: true,
    };
    if (out.editableAkt?.akt) {
      out.editableAkt = { ...out.editableAkt, akt: stripAkt(out.editableAkt.akt) };
    }
    return out;
  }

  /** iPhone: убрать base64-фото и тяжёлый Word-шаблон перед записью в IndexedDB. */
  function stripForMobileIdb(catalog) {
    const out = stripInlinePhotos(catalog);
    const templateKey = getTemplateKey();
    const wt = out[templateKey] || out.wordTemplate;
    if (typeof wt === 'string' && wt.length > 50000) {
      out[templateKey] = null;
      out.wordTemplate = null;
      out.mobileStrippedTemplate = true;
    }
    return out;
  }

  function approximateCatalogStoreBytes(catalog) {
    if (!catalog) return 0;
    let bytes = approximateInlinePhotoBytes(catalog);
    const templateKey = getTemplateKey();
    const wt = catalog[templateKey] || catalog.wordTemplate;
    if (typeof wt === 'string') bytes += wt.length;
    return bytes;
  }

  async function importFile(file, { replace = true, parsed = null, importWithoutPhotos = false } = {}) {
    const incoming = parsed || await parseFile(file);
    let merged = incoming;

    if (!replace) {
      const existing = await GazpromStore.get();
      if (GazpromStore.hasData(existing)) {
        merged = mergeBackups(existing, incoming);
        restoreEditableReference(merged);
      }
    }

    await GazpromStore.requestPersistence();

    const fileBytes = file?.size > 0 ? file.size : 0;
    const inlineBytes = approximateInlinePhotoBytes(merged);
    const sizeHint = fileBytes || inlineBytes;
    // Десктоп: как раньше — фото в каталоге (base64), один save, мгновенный просмотр.
    // Телефон + копия > 50 МБ: вынос фото в store photos (Safari не тянет 200+ МБ в одной записи).
    const needsMobilePhotoExtract =
      isCoarsePointerDevice() && (fileBytes > 50 * 1024 * 1024 || inlineBytes > 50 * 1024 * 1024);
    const usePhotoIngest =
      !importWithoutPhotos &&
      needsMobilePhotoExtract &&
      typeof PhotoStore !== 'undefined';

    if (importWithoutPhotos) {
      merged = stripForMobileIdb(merged);
      if (typeof GazpromToast !== 'undefined') {
        GazpromToast.show('Импорт без фотографий (выбрано в настройках).', 'info', 5000);
      }
    } else if (sizeHint > 40 * 1024 * 1024 && typeof GazpromToast !== 'undefined') {
      const ok = await GazpromToast.confirm(
        usePhotoIngest
          ? `Копия ${formatBytes(sizeHint)}. Фото сохраняются по одному (на iPhone 10–20 мин). Не закрывайте вкладку. Продолжить?`
          : `Копия большая (≈${formatBytes(sizeHint)}). Продолжить?`
      );
      if (!ok) throw new Error('Импорт отменён');
    }

    if (usePhotoIngest) {
      await ensureStorageForPhotos(inlineBytes || fileBytes);
      const loadingLabel = document.getElementById('backupLoadingText');
      merged = await PhotoStore.ingestCatalogInPlace(merged, {
        onProgress: (done, total) => {
          if (loadingLabel && total > 0) {
            loadingLabel.textContent = `Сохранение фото ${done}/${total}…`;
          }
        },
      });
      merged = await offloadLargeWordTemplate(merged);
    }

    merged.importedAt = new Date().toISOString();
    await GazpromStore.set(merged, { skipPhotoIngest: true, verifyWrite: true });

    if (typeof ViolationTypes !== 'undefined') {
      if (ViolationTypes.ensureCatalog(merged)) {
        await GazpromStore.set(merged, { skipPhotoIngest: true });
      }
    }

    const ingest = merged.photoIngestStats;
    const storedIds =
      typeof PhotoStore !== 'undefined' && PhotoStore.countStoredPhotoIds
        ? PhotoStore.countStoredPhotoIds(merged)
        : 0;
    const stats = getStats(merged);
    stats.photosStored = storedIds;
    if (ingest) {
      stats.photosIngestFailed = ingest.failed;
      stats.photosIngestTotal = ingest.total;
    }

    if (usePhotoIngest && ingest && ingest.total > 0 && storedIds === 0) {
      throw new Error(
        'Акты сохранены, но браузер не записал ни одного фото в память. Освободите место на устройстве или импортируйте копию на компьютере.'
      );
    }

    if (ingest && ingest.failed > 0 && typeof GazpromToast !== 'undefined') {
      GazpromToast.show(
        `Сохранено ${storedIds} из ${ingest.total} фото (${ingest.blob} сжатых, ${ingest.b64} как данные).`,
        'info',
        9000
      );
    }

    return { backup: merged, stats };
  }

  /** Оценка без JSON.stringify всего каталога (на iPhone ~200MB копия роняет вкладку). */
  function approximateInlinePhotoBytes(backup) {
    if (!backup) return 0;
    let bytes = 12000;
    const scan = (list) => {
      for (const a of list || []) {
        bytes += 400;
        for (const v of a.violations || []) {
          bytes += 200;
          for (const p of v.photo || []) {
            if (typeof p === 'string' && !p.startsWith('photo:')) bytes += p.length;
          }
        }
      }
    };
    scan(backup.akts);
    scan(backup.trash);
    if (backup.editableAkt?.akt) scan([backup.editableAkt.akt]);
    return bytes;
  }

  async function ensureStorageForPhotos(needBytes) {
    if (!navigator.storage?.estimate || needBytes <= 0) return;
    const { quota = 0, usage = 0 } = await navigator.storage.estimate();
    if (!quota) return;
    const free = quota - usage;
    const need = Math.ceil(needBytes * 1.15);
    if (free < need) {
      throw new Error(
        `Недостаточно места в браузере: нужно ~${formatBytes(need)}, свободно ~${formatBytes(Math.max(0, free))}. Освободите память на телефоне.`
      );
    }
  }

  async function offloadLargeWordTemplate(catalog) {
    const templateKey = getTemplateKey();
    const wt = catalog[templateKey] || catalog.wordTemplate;
    if (typeof wt !== 'string' || wt.length <= 50000) return catalog;
    await GazpromIdb.transaction('app', 'readwrite', (tx) => {
      tx.objectStore('app').put(
        { data: wt, name: catalog.wordTemplateName || null },
        'wordTemplateSidecar'
      );
    });
    catalog[templateKey] = null;
    catalog.wordTemplate = null;
    catalog.wordTemplateOffloaded = true;
    return catalog;
  }

  function mergeBackups(current, incoming) {
    const byId = (arr, item) => {
      if (!arr.some((x) => x.id === item.id)) arr.push(item);
    };

    const akts = [...current.akts];
    incoming.akts.forEach((a) => byId(akts, a));

    const comissionPeople = [...current.comissionPeople];
    incoming.comissionPeople.forEach((x) => byId(comissionPeople, x));

    const organizations = [...current.organizations];
    incoming.organizations.forEach((x) => byId(organizations, x));

    const objects = [...current.objects];
    incoming.objects.forEach((x) => byId(objects, x));

    const predstavitely = [...current.predstavitely];
    incoming.predstavitely.forEach((x) => byId(predstavitely, x));

    const scheduleItems = [...current.scheduleItems];
    incoming.scheduleItems.forEach((x) => byId(scheduleItems, x));

    const violationEliminations = [...current.violationEliminations];
    incoming.violationEliminations.forEach((x) => byId(violationEliminations, x));

    const violationRegistry = [...(current.violationRegistry || [])];
    (incoming.violationRegistry || []).forEach((x) => byId(violationRegistry, x));

    const violationTypes = [...(current.violationTypes || [])];
    (incoming.violationTypes || []).forEach((x) => byId(violationTypes, x));
    const typeMappings = { ...(current.typeMappings || {}), ...(incoming.typeMappings || {}) };
    const violationTypeRegistries =
      incoming.violationTypeRegistries?.length
        ? incoming.violationTypeRegistries
        : current.violationTypeRegistries || [];

    const templateKey =
      typeof DocGenerator !== 'undefined' && DocGenerator.TEMPLATE_KEY
        ? DocGenerator.TEMPLATE_KEY
        : 'wordTemplate';
    const mergedTemplates = [...(current.descriptionTemplates || ['', '', ''])];
    const incomingTemplates = incoming.descriptionTemplates || ['', '', ''];
    for (let i = 0; i < 3; i += 1) {
      const t = incomingTemplates[i];
      if (t && String(t).trim()) mergedTemplates[i] = t;
    }

    const wordTemplate = incoming[templateKey] || current[templateKey] || null;
    const wordTemplateName = incoming.wordTemplateName || current.wordTemplateName || null;
    const spravkaTemplateKey =
      typeof DocGenerator !== 'undefined' && DocGenerator.SPRAVKA_TEMPLATE_KEY
        ? DocGenerator.SPRAVKA_TEMPLATE_KEY
        : 'spravkaTemplate';
    const spravkaTemplate = incoming[spravkaTemplateKey] || current[spravkaTemplateKey] || null;
    const spravkaTemplateName = incoming.spravkaTemplateName || current.spravkaTemplateName || null;

    return {
      ...incoming,
      akts,
      comissionPeople,
      organizations,
      objects,
      predstavitely,
      trash: incoming.trash,
      scheduleItems,
      violationEliminations,
      violationRegistry,
      violationTypes,
      typeMappings,
      violationTypeRegistries,
      descriptionTemplates: mergedTemplates,
      [templateKey]: wordTemplate,
      wordTemplateName,
      [spravkaTemplateKey]: spravkaTemplate,
      spravkaTemplateName,
      spravkaTemplateSource: incoming.spravkaTemplateSource || current.spravkaTemplateSource || null,
      activeSpravkaTemplatePresetId: incoming.activeSpravkaTemplatePresetId || current.activeSpravkaTemplatePresetId || null,
      savedSpravkaTemplates: (incoming.savedSpravkaTemplates?.length
        ? incoming.savedSpravkaTemplates
        : current.savedSpravkaTemplates) || [],
      importedAt: new Date().toISOString(),
      sourceFileName: incoming.sourceFileName,
    };
  }

  function formatBytes(n) {
    if (n < 1024) return `${n} Б`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} КБ`;
    return `${(n / (1024 * 1024)).toFixed(1)} МБ`;
  }

  function backupDate(iso) {
    if (!iso || !Number.isFinite(Date.parse(iso))) return '—';
    return new Date(iso).toLocaleString('ru-RU', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  function backupLabel(data) {
    return [backupDate(data.timestamp), data.appBuild || 'сборка неизвестна'].join(' · ');
  }

  function formatDate(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('ru-RU', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return String(iso);
    }
  }

  return {
    ACCEPT,
    ACCEPT_MOBILE,
    readFileText,
    parseFile,
    parseJsonText,
    importFile,
    getStats,
    backupDate,
    backupLabel,
    formatBytes,
    formatDate,
    normalizeBackup,
    mergeBackups,
  };
})();
