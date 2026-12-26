/** Добавление записей в справочники (сохранение в GazpromStore). */
const CatalogService = (() => {
  async function load() {
    return GazpromStore.get();
  }

  async function save(catalog) {
    await GazpromStore.set(catalog);
  }

  /**
   * Запомнить последний открытый полный акт — для «Продолжить» на главной.
   * @param {object|string} aktOrId — акт или его id
   */
  async function rememberLastOpenedAkt(aktOrId) {
    const catalog = await load();
    let akt = aktOrId;
    if (typeof aktOrId === 'string') {
      akt = (catalog.akts || []).find((a) => a.id === aktOrId);
    }
    if (!akt || AktUtils.isShortFormat(akt)) return false;

    AktUtils.applyCurrentEditable(catalog, akt);
    await save(catalog);
    if (typeof GazpromUI !== 'undefined') {
      GazpromUI.renderHome(catalog);
    }
    return true;
  }

  async function addOrganization(title, shortTitle) {
    const catalog = await load();
    const org = {
      id: AktUtils.uuid(),
      title: title.trim(),
      shortTitle: (shortTitle || title).trim(),
    };
    catalog.organizations = [...(catalog.organizations || []), org];
    await save(catalog);
    return org;
  }

  async function addObject(title, subTitle) {
    const catalog = await load();
    const obj = {
      id: AktUtils.uuid(),
      title: title.trim(),
      subTitle: (subTitle || '').trim(),
    };
    catalog.objects = [...(catalog.objects || []), obj];
    await save(catalog);
    return obj;
  }

  async function addCommissionPerson(fio, jobTitle) {
    const catalog = await load();
    const person = {
      id: AktUtils.uuid(),
      fio: AktUtils.normalizeRepresentativeFio(fio),
      jobTitle: (jobTitle || '').trim(),
    };
    catalog.comissionPeople = [...(catalog.comissionPeople || []), person];
    await save(catalog);
    return person;
  }

  async function addPredstavitely(fio, jobTitle, organization) {
    const catalog = await load();
    const p = {
      id: AktUtils.uuid(),
      fio: AktUtils.normalizeRepresentativeFio(fio),
      jobTitle: (jobTitle || '').trim(),
      organization: (organization || '').trim(),
    };
    catalog.predstavitely = [...(catalog.predstavitely || []), p];
    await save(catalog);
    return p;
  }

  async function createBackup(catalog, options = {}) {
    const data = catalog ? await PhotoStore.expandCatalog(AktUtils.clone(catalog)) : await GazpromStore.getForExport(options);
    options.signal?.throwIfAborted();
    if (!data) throw new Error('Нет данных для экспорта');
    const templateKey =
      typeof DocGenerator !== 'undefined' && DocGenerator.TEMPLATE_KEY
        ? DocGenerator.TEMPLATE_KEY
        : 'wordTemplate';
    const spravkaTemplateKey =
      typeof DocGenerator !== 'undefined' && DocGenerator.SPRAVKA_TEMPLATE_KEY
        ? DocGenerator.SPRAVKA_TEMPLATE_KEY
        : 'spravkaTemplate';
    const exportData = {
      version: '1.3',
      appBuild: window.GAZPROM_WEB_BUILD,
      timestamp: new Date().toISOString(),
      akts: data.akts || [],
      comissionPeople: data.comissionPeople || [],
      organizations: data.organizations || [],
      objects: data.objects || [],
      predstavitely: data.predstavitely || [],
      trash: data.trash || [],
      editableAkt: data.editableAkt || null,
      editableAktReference: data.editableAktReference || null,
      spravkas: data.spravkas || [],
      editableSpravka: data.editableSpravka || null,
      scheduleItems: data.scheduleItems || [],
      violationEliminations: data.violationEliminations || [],
      violationRegistry: data.violationRegistry || [],
      violationTypes: data.violationTypes || [],
      typeMappings: data.typeMappings || {},
      violationTypeRegistries: data.violationTypeRegistries || [],
      descriptionTemplates: data.descriptionTemplates || ['', '', ''],
      [templateKey]: data[templateKey] || null,
      wordTemplateName: data.wordTemplateName || null,
      [spravkaTemplateKey]: data[spravkaTemplateKey] || null,
      spravkaTemplateName: data.spravkaTemplateName || null,
      spravkaTemplateSource: data.spravkaTemplateSource || null,
      activeSpravkaTemplatePresetId: data.activeSpravkaTemplatePresetId || null,
      savedSpravkaTemplates: data.savedSpravkaTemplates || [],
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], {
      type: 'application/json',
    });
    const created = new Date(exportData.timestamp);
    const date = new Date(created.getTime() - created.getTimezoneOffset() * 60000)
      .toISOString().slice(0, 19).replace(/[:-]/g, '').replace('T', '_');
    const suffix = options.filenameSuffix ? `_${options.filenameSuffix}` : '';
    const fileName = `gazprom${suffix}_${exportData.appBuild}_${date}.gazprombackup`;
    return { blob, fileName, timestamp: exportData.timestamp, appBuild: exportData.appBuild };
  }

  async function exportBackup(catalog, options = {}) {
    const backup = await createBackup(catalog, options);
    const { blob, fileName } = backup;
    if (typeof GazpromFileUtils !== 'undefined') {
      GazpromFileUtils.downloadBlob(blob, fileName);
      return backup;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return backup;
  }

  return {
    addOrganization,
    addObject,
    addCommissionPerson,
    addPredstavitely,
    createBackup,
    exportBackup,
    load,
    save,
    rememberLastOpenedAkt,
  };
})();
