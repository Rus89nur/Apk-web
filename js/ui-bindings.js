/**
 * Отрисовка экранов из данных GazpromStore.
 */
const GazpromUI = (() => {
  let historyQuery = '';
  let historyFilter = {
    years: [],
    violationsOnly: false,
  };
  let historySort = { key: 'date', direction: 'desc' };
  let lastSyncAt = null;
  let dataStatusHideTimer = null;
  const DATA_STATUS_PEEK_MS = 3500;
  const DATA_STATUS_ANIM_MS = 750;

  function clearDataStatusInlineHide(el) {
    if (!el) return;
    [
      'display',
      'max-height',
      'padding-top',
      'padding-bottom',
      'margin',
      'opacity',
      'transform',
      'overflow',
      'border-bottom-width',
      'transition',
    ].forEach((prop) => el.style.removeProperty(prop));
  }

  function hideDataStatusBar(el) {
    if (!el) return;
    clearTimeout(dataStatusHideTimer);
    dataStatusHideTimer = null;
    el.classList.remove('data-status--peek', 'data-status--hidden', 'data-status--empty', 'data-status--ok');
    el.className = 'data-status';
    el.innerHTML = '';
    clearDataStatusInlineHide(el);
    el.hidden = true;
    el.style.display = 'none';
    el.removeAttribute('role');
    el.removeAttribute('aria-live');
    el.removeAttribute('aria-hidden');
  }

  function resetDataStatusPeek(el) {
    if (!el) return;
    clearTimeout(dataStatusHideTimer);
    dataStatusHideTimer = null;
    el.classList.remove('data-status--peek', 'data-status--hidden');
    el.hidden = false;
    clearDataStatusInlineHide(el);
    el.removeAttribute('aria-hidden');
  }

  function finalizeDataStatusHide(el) {
    if (!el || el.hidden) return;
    el.classList.add('data-status--hidden');
    el.setAttribute('aria-hidden', 'true');
    let finalized = false;
    const done = () => {
      if (finalized) return;
      finalized = true;
      el.hidden = true;
      el.style.display = 'none';
    };
    const onTransitionEnd = (e) => {
      if (e.target !== el) return;
      done();
    };
    el.addEventListener('transitionend', onTransitionEnd);
    setTimeout(() => {
      el.removeEventListener('transitionend', onTransitionEnd);
      done();
    }, DATA_STATUS_ANIM_MS + 120);
  }

  function peekDataStatusBar(el) {
    if (!el) return;
    clearTimeout(dataStatusHideTimer);
    el.hidden = false;
    el.style.removeProperty('display');
    clearDataStatusInlineHide(el);
    el.classList.add('data-status--peek', 'data-status--hidden');
    el.setAttribute('aria-hidden', 'true');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        el.classList.remove('data-status--hidden');
        el.setAttribute('aria-hidden', 'false');
      });
    });
    dataStatusHideTimer = setTimeout(() => {
      finalizeDataStatusHide(el);
      dataStatusHideTimer = null;
    }, DATA_STATUS_PEEK_MS);
  }

  function formatSyncTime(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return '—';
    const now = new Date();
    const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return `Сегодня, ${time}`;
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return `Вчера, ${time}`;
    return d.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function updateHeaderSync({ busy = false } = {}) {
    const btn = document.getElementById('headerSyncBtn');
    const statusEl = document.getElementById('headerSyncStatus');
    const timeEl = document.getElementById('headerSyncTime');
    if (!btn || !statusEl || !timeEl) return;

    const offline = typeof GazpromOffline !== 'undefined' && GazpromOffline.isOffline();
    const label = typeof GazpromOffline !== 'undefined'
      ? GazpromOffline.headerLabel({ offline, busy })
      : {
          status: busy ? 'Обновление…' : 'Локально сохранено',
          timeMode: busy ? 'keep' : 'show',
          offline: false,
        };

    if (busy) {
      btn.classList.add('header-sync--busy');
      btn.classList.remove('header-sync--offline');
      statusEl.textContent = label.status;
      return;
    }

    btn.classList.remove('header-sync--busy');
    btn.classList.toggle('header-sync--offline', !!offline);
    statusEl.textContent = label.status;

    if (offline || label.timeMode === 'hide') {
      timeEl.textContent = 'только это устройство';
      btn.title = 'Офлайн: акты и справочники хранятся в этом браузере (IndexedDB)';
    } else {
      if (!lastSyncAt) lastSyncAt = new Date();
      timeEl.textContent = formatSyncTime(lastSyncAt);
      btn.title = 'Данные на этом устройстве · обновить экраны из IndexedDB';
    }
    btn.setAttribute('aria-label', btn.title);
  }

  function formatDateShort(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('ru-RU');
  }

  function isDraft(akt) {
    return AktUtils.isDraft(akt);
  }

  function countViolations(akt) {
    return (akt.violations || []).length;
  }

  function renderHome(data) {
    if (!data) return;

    const akts = data.akts || [];
    const drafts = akts.filter(isDraft).length;
    const editable = AktUtils.getFullEditableAkt(data);
    const currentNum = editable?.number || (akts.length ? akts[akts.length - 1].number : '—');

    const elCurrent = document.getElementById('homeStatCurrent');
    const elTotal = document.getElementById('homeStatTotal');
    const elDrafts = document.getElementById('homeStatDrafts');
    if (elCurrent) elCurrent.textContent = currentNum;
    if (elTotal) elTotal.textContent = String(akts.length);
    if (elDrafts) elDrafts.textContent = String(drafts);

    const hint = document.getElementById('homeDataHint');
    if (hint) hint.hidden = GazpromStore.hasData(data);

    const btn = document.querySelector('#screen-home .btn-primary[data-go="wizard"]');
    if (btn) {
      if (editable) {
        const num = AktUtils.escapeHtml(String(editable.number ?? '—'));
        btn.innerHTML =
          '<span class="home-akt-continue-text">' +
          '<span class="home-akt-continue-line">Продолжить полный акт</span>' +
          `<span class="home-akt-continue-num">№ ${num}</span>` +
          '</span>';
      } else {
        btn.textContent = 'Создать полный акт';
      }
    }
    const subAction = document.getElementById('homeSubAction');
    if (subAction) {
      subAction.hidden = !editable;
      if (editable) {
        subAction.innerHTML =
          '<button class="btn-secondary home-akt-actions__sub" type="button" data-go="wizard" data-wizard-new="1">Начать новый полный Акт</button>';
      }
    }

    const spravkaBtn = document.getElementById('homeSpravkaBtn');
    const spravkaSub = document.getElementById('homeSpravkaSubAction');
    if (typeof SpravkaUtils !== 'undefined') {
      const editableSpravka = SpravkaUtils.getEditableSpravka(data);
      if (spravkaBtn) {
        spravkaBtn.textContent = editableSpravka && SpravkaUtils.isDraft(editableSpravka)
          ? `Продолжить справку (${AktUtils.formatDateShort(editableSpravka.date)})`
          : 'Создать справку по ПБ';
      }
      if (spravkaSub) {
        spravkaSub.hidden = !(editableSpravka && SpravkaUtils.isDraft(editableSpravka));
        if (!spravkaSub.hidden) {
          spravkaSub.innerHTML =
            '<button class="btn-secondary home-akt-actions__sub" type="button" data-go="spravka" data-spravka-new="1">Начать новую справку</button>';
        }
      }
    } else if (spravkaBtn) {
      spravkaBtn.textContent = 'Создать справку по ПБ';
    }

    renderScheduleProgress(data);
  }

  function renderScheduleProgress(data) {
    const items = data.scheduleItems || [];
    const year = new Date().getFullYear();
    const yearItems = items.filter((i) => i.year === year);
    const plan = yearItems.length;
    const done = yearItems.filter((i) => i.actualDate).length;
    const percent = plan > 0 ? done / plan : 0;

    const fill = document.getElementById('progressFill');
    const label = document.getElementById('progressLabel');
    if (fill) fill.style.width = `${Math.round(percent * 100)}%`;
    if (label) {
      label.textContent =
        plan > 0
          ? `График проверок ${year} г.: ${Math.round(percent * 100)}% (${done}/${plan})`
          : `График проверок ${year} г.: план не задан`;
    }

    const progressBlock = document.querySelector('.progress-block');
    if (progressBlock && !progressBlock.dataset.bound) {
      progressBlock.dataset.bound = '1';
      progressBlock.style.cursor = 'pointer';
      let monthMode = false;
      progressBlock.addEventListener('click', () => {
        monthMode = !monthMode;
        const now = new Date();
        if (monthMode) {
          const monthItems = yearItems.filter((i) => i.month === now.getMonth() + 1);
          const mPlan = monthItems.length;
          const mDone = monthItems.filter((i) => i.actualDate).length;
          const p = mPlan > 0 ? Math.round((mDone / mPlan) * 100) : 0;
          if (fill) fill.style.width = `${p}%`;
          if (label) {
            label.textContent =
              mPlan > 0
                ? `График за ${now.toLocaleString('ru', { month: 'long' })}: ${p}% (${mDone}/${mPlan})`
                : `График за месяц: план не задан`;
          }
        } else {
          renderScheduleProgress(data);
        }
      });
    }
  }

  function getHistoryActType(short, full) {
    return short ? 'Сокращённый акт' : full ? 'Полный акт' : 'Акт проверки';
  }

  function getHistoryObjectHtml(akt) {
    const obj = (akt.objectsCheck || [])[0];
    const objectTitle = obj?.title || obj?.subTitle || '';
    if (!objectTitle) return '';
    return `<p class="history-list-item__object">${escapeHtml(objectTitle)}</p>`;
  }

  const HISTORY_RING_C = (2 * Math.PI * 28).toFixed(3);

  function historyRingClassName(detected) {
    const n = Number(detected) || 0;
    const base = 'history-list-item__ring';
    if (n <= 0) return `${base} ${base}--empty`;
    return `${base} ${base}--count`;
  }

  function sameYearList(a, b) {
    const left = a || [];
    const right = b || [];
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) {
      if (parseInt(left[i], 10) !== parseInt(right[i], 10)) return false;
    }
    return true;
  }

  function historyFiltersClear(filter = historyFilter) {
    return !(filter.years || []).length && !filter.violationsOnly;
  }

  function syncHistoryFilterPills(akts) {
    const container = document.querySelector('#screen-history .toolbar-filters--pills');
    if (!container || typeof AktSearch?.collectYears !== 'function') return;

    const knownYears = AktSearch.collectYears(akts);
    const known = new Set(knownYears);
    const selected = (historyFilter.years || [])
      .map((y) => parseInt(y, 10))
      .filter((y) => !Number.isNaN(y) && known.has(y));
    if (!sameYearList(historyFilter.years, selected)) {
      historyFilter = { ...historyFilter, years: selected };
    }

    const pillsScrollLeft = container.scrollLeft;
    container.querySelectorAll('.filter-pill[data-filter="year"]').forEach((btn) => btn.remove());

    const selectedSet = new Set(
      (historyFilter.years || []).map((y) => parseInt(y, 10)).filter((y) => !Number.isNaN(y))
    );
    const frag = document.createDocumentFragment();
    for (const year of knownYears) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-pill';
      if (selectedSet.has(year)) btn.classList.add('active');
      btn.dataset.filter = 'year';
      btn.dataset.filterValue = String(year);
      btn.textContent = String(year);
      frag.appendChild(btn);
    }
    const anchor = container.querySelector('.filter-pill[data-filter="violations"]');
    if (anchor) container.insertBefore(frag, anchor);
    else container.appendChild(frag);

    const violationsBtn = container.querySelector('.filter-pill[data-filter="violations"]');
    if (violationsBtn) {
      violationsBtn.classList.toggle('active', !!historyFilter.violationsOnly);
    }
    container.scrollLeft = pillsScrollLeft;
  }

  function renderHistory(data, options = {}) {
    const list = document.querySelector('#historyList');
    if (!list) return;

    syncHistoryFilterPills(data?.akts);

    const query = options.query ?? historyQuery;
    const filter = options.filter ?? historyFilter;

    const filtered = AktSearch.filterAkts(data.akts, {
      query,
      years: filter.years,
      violationsOnly: filter.violationsOnly,
      draftsOnly: false,
      shortOnly: false,
      fullOnly: false,
    });
    const akts = AktSearch.sortAkts(filtered, historySort.key, historySort.direction);
    updateHistorySortHeaders();

    if (!akts.length) {
      list.innerHTML =
        '<div class="history-list-empty">Нет актов по выбранным критериям.</div>';
      return;
    }

    list.innerHTML = akts
      .map((akt) => {
        const draft = isDraft(akt);
        const short = AktUtils.isShortFormat(akt);
        const full = AktUtils.isFullFormat(akt);
        const org = AktSearch.getOrgTitle(akt) || '—';
        const objectHtml = getHistoryObjectHtml(akt);
        const inspectionDate =
          typeof AktUtils?.formatDateShort === 'function'
            ? AktUtils.formatDateShort(akt.date)
            : formatDateShort(akt.date);
        const actType = getHistoryActType(short, full);
        const draftHint = draft
          ? '<span class="history-list-item__draft">Черновик</span>'
          : '<span class="history-list-item__ready">Готов</span>';
        const detected = countViolations(akt);
        const ringClass = historyRingClassName(detected);
        const ringDash = detected > 0 ? `${HISTORY_RING_C} 0` : `0 ${HISTORY_RING_C}`;
        const trashBtn = `<button type="button" class="history-list-item__delete" data-history-trash="${escapeHtml(akt.id)}" aria-label="Переместить акт № ${escapeHtml(akt.number)} в корзину" title="В корзину">Удалить</button>`;
        const openLabel = short
          ? 'Редактировать сокращённый акт'
          : draft
            ? 'Редактировать полный акт'
            : 'Открыть полный акт';
        const rowClass = short
          ? 'history-list-item history-row history-row--short card'
          : full
            ? 'history-list-item history-row history-row--full card'
            : 'history-list-item history-row card';
        return `<div class="${rowClass}" data-akt-id="${escapeHtml(akt.id)}" data-akt-short="${short ? '1' : '0'}" role="listitem" tabindex="0" title="${openLabel}" aria-label="${openLabel}: № ${escapeHtml(akt.number)}, выявлено ${detected}">
          <div class="${ringClass}" aria-hidden="true">
            <svg class="history-ring" viewBox="0 0 68 68">
              <circle class="history-ring__track" cx="34" cy="34" r="28"></circle>
              <circle class="history-ring__fill" cx="34" cy="34" r="28" stroke-dasharray="${ringDash}"></circle>
            </svg>
            <span class="history-ring__label">${detected}</span>
          </div>
          <div class="history-list-item__content">
            <div class="history-list-item__header">
              <div class="history-list-item__body">
                <div class="history-list-item__head">
                  <h4 class="history-list-item__title">Акт №${escapeHtml(akt.number)}</h4>
                  <span class="history-list-item__org">${escapeHtml(org)}</span>
                  <span class="history-list-item__date">Проверка: ${escapeHtml(inspectionDate)}</span>
                </div>
              </div>
              <div class="history-list-item__aside">
                <span class="history-list-item__chevron" aria-hidden="true">›</span>
              </div>
            </div>
            <div class="history-list-item__foot">
              ${objectHtml}
              <span class="history-list-item__type">${escapeHtml(actType)}</span>
              <div class="history-list-item__status">
                ${draftHint}
                ${trashBtn}
              </div>
            </div>
          </div>
        </div>`;
      })
      .join('');
    requestAnimationFrame(() => {
      window.GazpromMobileOverlay?.ensureScrollClearance?.('history-render');
    });
  }

  function renderElimination(data) {
    if (typeof EliminationEditor?.render === 'function') {
      EliminationEditor.render(data);
    }
  }

  function renderReports(data) {
    if (typeof ReportsDashboard?.render === 'function') {
      ReportsDashboard.render(data);
    }
  }

  function renderTrash(data) {
    const tbody = document.querySelector('#trashTableBody');
    if (!tbody) return;
    const trash = data.trash || [];
    if (!trash.length) {
      tbody.innerHTML =
        '<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--text-muted)">Корзина пуста</td></tr>';
      return;
    }
    tbody.innerHTML = trash
      .map(
        (akt) => `<tr>
        <td><strong>${escapeHtml(akt.number)}</strong></td>
        <td>${formatDateShort(akt.date)}</td>
        <td>${escapeHtml(AktSearch.getOrgTitle(akt))}</td>
        <td>${countViolations(akt)}</td>
        <td>
          <button type="button" class="btn-secondary btn-sm" data-trash-restore="${escapeHtml(akt.id)}">Восстановить</button>
          <button type="button" class="btn-ghost btn-sm modal-btn-danger" data-trash-delete="${escapeHtml(akt.id)}">Удалить</button>
        </td>
      </tr>`
      )
      .join('');
  }

  function renderDataStatus(data) {
    const el = document.getElementById('dataStatusBar');
    if (!el || !data) return;

    const s = GazpromBackup.getStats(data);
    const isFresh =
      !data.importedAt &&
      !data.timestamp &&
      !data.sourceFileName &&
      s.akts === 0;
    if (isFresh) {
      hideDataStatusBar(el);
      return;
    }

    if (!GazpromStore.hasData(data)) {
      hideDataStatusBar(el);
      return;
    }

    const fileLabel = data.sourceFileName ? escapeHtml(data.sourceFileName) : 'резервная копия';
    const dateLabel = GazpromBackup.formatDate(data.importedAt || data.timestamp);
    el.className = 'data-status data-status--ok';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = `
      <span class="data-status__line data-status__line--full">
        <span>✓ Данные загружены</span>
        · актов: <strong>${s.akts}</strong>
        · организаций: <strong>${s.organizations}</strong>
        · фото: <strong>${s.photos}</strong>
        · ${fileLabel}
        · ${dateLabel}
      </span>
      <span class="data-status__line data-status__line--compact">
        ✓ актов: <strong>${s.akts}</strong> · орг: <strong>${s.organizations}</strong> · фото: <strong>${s.photos}</strong>
      </span>
    `;
    peekDataStatusBar(el);
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateHistorySortHeaders() {
    document.querySelectorAll('#screen-history .history-sort-btn[data-sort-key]').forEach((btn) => {
      const active = btn.dataset.sortKey === historySort.key;
      btn.classList.toggle('history-sort-btn--active', active);
      btn.classList.toggle('history-sort-btn--asc', active && historySort.direction === 'asc');
      btn.classList.toggle('history-sort-btn--desc', active && historySort.direction === 'desc');
      btn.setAttribute('aria-sort', active ? (historySort.direction === 'asc' ? 'ascending' : 'descending') : 'none');
    });
  }

  function toggleHistorySort(key) {
    if (historySort.key === key) {
      historySort = { key, direction: historySort.direction === 'asc' ? 'desc' : 'asc' };
    } else {
      historySort = { key, direction: 'asc' };
    }
  }

  function setHistoryQuery(q) {
    historyQuery = q;
  }

  function setHistoryFilter(filter) {
    const next = {
      years: [],
      violationsOnly: false,
      ...filter,
    };
    next.years = (next.years || [])
      .map((y) => parseInt(y, 10))
      .filter((y) => !Number.isNaN(y));
    historyFilter = next;
  }

  function getHistoryFilter() {
    return {
      years: [...(historyFilter.years || [])],
      violationsOnly: !!historyFilter.violationsOnly,
    };
  }

  async function refreshAll() {
    updateHeaderSync({ busy: true });
    try {
      const data = await GazpromStore.get();
      if (typeof ViolationTypes !== 'undefined' && ViolationTypes.ensureCatalog(data)) {
        await GazpromStore.set(data);
        GazpromStore.invalidateCache();
      }
      const header = document.getElementById('backupInfoBtn');
      if (header) {
        const created = GazpromBackup.backupLabel(data);
        const imported = GazpromBackup.backupDate(data.importedAt);
        const build = window.GAZPROM_WEB_BUILD;
        const summary = data.importedAt
          ? `Копия от ${created}. Загружена ${imported}. Сейчас ${build}`
          : `Сейчас ${build}. Копии ещё не загружались`;
        header.title = summary;
        header.setAttribute('aria-label', summary + '. Резервное копирование');
        document.getElementById('backupCurrent').textContent = 'Сейчас ' + build;
        document.getElementById('backupOrigin').textContent = data.importedAt ? 'Копия от ' + created : 'Без загрузки копии';
        document.getElementById('backupLoaded').textContent = data.importedAt ? 'Загружена ' + imported : '';
        document.getElementById('backupSummary').textContent = summary;
      }
      renderDataStatus(data);
      renderHome(data);
      renderHistory(data);
      renderElimination(data);
      renderReports(data);
      renderTrash(data);
      renderSettingsTilesSync(data);
      if (document.getElementById('screen-wizard')?.classList.contains('active')) {
        await WizardController.syncCatalog();
      }
      lastSyncAt = new Date();
    } finally {
      updateHeaderSync({ busy: false });
    }
  }

  function renderSettingsTilesSync(data) {
    // Обновляем бейджи на тайлах справочников через data-catalog
    const catalogCounts = {
      commission:    data.comissionPeople?.length ?? 0,
      organizations: data.organizations?.length ?? 0,
      objects:       data.objects?.length ?? 0,
      predstavitely: data.predstavitely?.length ?? 0,
      violations:    data.violationRegistry?.length ?? 0,
    };

    Object.entries(catalogCounts).forEach(([key, count]) => {
      const tile = document.querySelector(`[data-catalog="${key}"]`);
      if (!tile) return;
      const badge = tile.querySelector('.tile-count');
      if (badge) badge.textContent = count > 0 ? String(count) : '';
    });

    // График
    const scheduleTile = document.querySelector('.settings-tile--schedule');
    if (scheduleTile) {
      const badge = scheduleTile.querySelector('.tile-count');
      if (badge) {
        const n = data.scheduleItems?.length || 0;
        badge.textContent = n > 0 ? String(n) : '';
      }
    }

    const aktTemplateBadge = document.querySelector('[data-akt-template-status]');
    if (aktTemplateBadge) {
      const hasAkt = !!(data.wordTemplateName || data[DocGenerator?.TEMPLATE_KEY] || data.wordTemplateOffloaded);
      aktTemplateBadge.textContent = hasAkt ? '✓' : '';
      aktTemplateBadge.style.color = hasAkt ? 'var(--success)' : '';
    }

    const spravkaTemplateBadge = document.querySelector('[data-spravka-template-status]');
    if (spravkaTemplateBadge) {
      const hasSpravka = typeof DocGenerator?.hasSpravkaTemplate === 'function'
        ? DocGenerator.hasSpravkaTemplate(data)
        : !!(data.spravkaTemplateName || data[DocGenerator?.SPRAVKA_TEMPLATE_KEY]);
      spravkaTemplateBadge.textContent = hasSpravka ? '✓' : '';
      spravkaTemplateBadge.style.color = hasSpravka ? 'var(--success)' : '';
    }

    // Корзина
    const trashBadge = document.querySelector('[data-trash-count]');
    if (trashBadge) {
      const n = data.trash?.length || 0;
      trashBadge.textContent = n > 0 ? String(n) : '';
    }

    const vtBadge = document.querySelector('[data-vt-unmapped]');
    if (vtBadge && typeof ViolationTypes !== 'undefined') {
      ViolationTypes.ensureCatalog(data);
      const n = ViolationTypes.getUnmappedArchived(data).length;
      vtBadge.textContent = n > 0 ? String(n) : '';
      vtBadge.style.color = n > 0 ? 'var(--warning)' : '';
    }

    const mlBadge = document.querySelector('[data-ml-photos]');
    if (mlBadge && typeof MlImageService !== 'undefined') {
      void MlImageService.getStatistics({ skipAccuracy: true }).then((s) => {
        mlBadge.textContent = s?.totalPhotos > 0 ? String(s.totalPhotos) : '';
      }).catch(() => {});
    }

    if (typeof DefaultsBootstrap !== 'undefined') {
      void DefaultsBootstrap.renderSettingsTilePreviews(data);
    }
  }

  return {
    refreshAll,
    updateHeaderSync,
    renderHome,
    renderHistory,
    renderElimination,
    renderTrash,
    renderDataStatus,
    setHistoryQuery,
    setHistoryFilter,
    getHistoryFilter,
    toggleHistorySort,
  };
})();
