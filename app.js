/* =========================================================
   HARBIN WINTER OUTFIT PLANNER — Simple Sheet Matrix Controller
   ========================================================= */

(function () {
  const CAT_FILTERS = ['ทั้งหมด', ...HarbinDB.CATEGORIES];

  const DRIVE_CLIENT_ID_KEY = 'HarbinDriveClientId';
  const DRIVE_FILE_NAME = 'harbin-outfit-planner-sync.json';

  const state = {
    days: [],
    items: [],
    categoryFilter: 'ทั้งหมด',
    activeTab: 'matrix', // 'matrix' | 'lookbook'
    lookbookMode: 'outer', // 'outer' | 'all'
    photoTarget: null, // { kind: 'item', id: string }
    activeDayLookNumber: null,
    driveAccessToken: null
  };

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  async function loadAllData() {
    const [days, items] = await Promise.all([
      HarbinDB.getAllDays(),
      HarbinDB.getAllClosetItems()
    ]);
    state.days = days;
    state.items = items;
  }

  function getDaysUsedCount(itemId) {
    return state.days.filter((d) => Array.isArray(d.itemIds) && d.itemIds.includes(itemId)).length;
  }

  function getPiecesPerUnit(item) {
    if (item.piecesPerUnit === 1 || item.piecesPerUnit === 2) return item.piecesPerUnit;
    return /set|ชุด/i.test(item.name || '') ? 2 : 1;
  }

  function getItemStatusInfo(item, daysUsed) {
    const qty = Number(item.qty) || 0;
    if (qty === 0) {
      return daysUsed > 0
        ? { cls: 'bad', text: `ควรซื้อ! (ใช้ ${daysUsed} วัน)` }
        : { cls: 'bad', text: 'ยังไม่มี · ควรซื้อ?' };
    }
    if (daysUsed === 0) {
      return { cls: 'idle', text: `มี ${qty} · ยังไม่จัดวัน` };
    }
    if (daysUsed > qty) {
      if (item.category === 'ตัวใน' || /ถุงเท้า/.test(item.name || '')) {
        return { cls: 'warn', text: `ใส่ซ้ำ ${daysUsed} วัน (มี ${qty} · ซื้อเพิ่ม?)` };
      }
      return { cls: 'ok', text: `ใส่ซ้ำ ${daysUsed} วัน (มี ${qty} · พอ)` };
    }
    return { cls: 'ok', text: `ใช้ ${daysUsed} วัน (มี ${qty} · พอ)` };
  }

  function renderSummaryStrip() {
    const totalItems = state.items.length;
    const usedItems = state.items.filter((i) => getDaysUsedCount(i.id) > 0);
    const totalPackPieces = usedItems.reduce((sum, i) => sum + (Number(i.qty) || 0) * getPiecesPerUnit(i), 0);
    const missingUsed = usedItems.filter((i) => (Number(i.qty) || 0) === 0).length;
    const daysPlanned = state.days.filter((d) => Array.isArray(d.itemIds) && d.itemIds.length > 0).length;

    document.getElementById('summaryStrip').innerHTML = `
      <span class="kpi-tag">รายการทั้งหมด: <strong>${totalItems}</strong></span>
      <span class="kpi-tag ok">จัดชุดแล้ว: <strong>${daysPlanned} / ${state.days.length}</strong> วัน</span>
      <span class="kpi-tag ice">แพ็คใส่กระเป๋า (รวมแยก Set): <strong>${totalPackPieces}</strong> ชิ้น</span>
      <span class="kpi-tag ${missingUsed > 0 ? 'bad' : 'ok'}">ใช้แต่ยังไม่มี (ควรซื้อ): <strong>${missingUsed}</strong> รายการ</span>
    `;
  }

  function renderCategoryPills() {
    const wrap = document.getElementById('categoryFilterPills');
    wrap.innerHTML = CAT_FILTERS.map(
      (cat) => `
      <button type="button" class="filter-pill ${state.categoryFilter === cat ? 'active' : ''}" data-cat="${escapeHtml(cat)}">
        ${escapeHtml(cat)}
      </button>
    `
    ).join('');
    wrap.querySelectorAll('[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.categoryFilter = btn.dataset.cat;
        renderAll();
      });
    });
  }

  async function renderTable() {
    const thead = document.getElementById('sheetThead');
    const tbody = document.getElementById('sheetTbody');

    const dayHeaders = await Promise.all(
      state.days.map(async (day) => {
        const picUrl = day.referenceImageId ? await HarbinDB.getImageUrl(day.referenceImageId) : null;
        return `
          <th class="day-th" data-day-photo="${day.dayNumber}" title="คลิกเพื่อใส่รูปชุดวันที่ ${escapeHtml(day.label)}">
            <div class="day-th-inner">
              <span class="day-th-num">${escapeHtml(day.label)}</span>
              <span class="day-th-sub">${escapeHtml(day.subLabel)}</span>
              ${
                picUrl
                  ? `<img class="day-th-pic" src="${picUrl}" alt="Day ${escapeHtml(day.label)}" />`
                  : `<span class="day-th-pic-empty">+ รูป</span>`
              }
            </div>
          </th>
        `;
      })
    );

    thead.innerHTML = `
      <tr>
        <th class="col-sticky-left" style="text-align:left; padding: 10px 12px;">
          <span>หมวด / รายการ / จำนวนที่มี / ชิ้นแพ็ค</span>
        </th>
        ${dayHeaders.join('')}
        <th class="col-sticky-right">ใส่ซ้ำ / ควรซื้อมั้ย?</th>
      </tr>
    `;

    thead.querySelectorAll('[data-day-photo]').forEach((th) => {
      th.addEventListener('click', () => openDayLookModal(Number(th.dataset.dayPhoto)));
    });

    const filtered = state.items.filter(
      (i) => state.categoryFilter === 'ทั้งหมด' || i.category === state.categoryFilter
    );

    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="${state.days.length + 2}" style="text-align:center; padding:36px; color:var(--text-muted);">
            ไม่มีรายการในหมวดนี้
          </td>
        </tr>
      `;
      return;
    }

    const rowsHtml = await Promise.all(
      filtered.map(async (item) => {
        const imgUrl = item.imageId ? await HarbinDB.getImageUrl(item.imageId) : null;
        const daysUsed = getDaysUsedCount(item.id);
        const status = getItemStatusInfo(item, daysUsed);
        const pcsPerUnit = getPiecesPerUnit(item);
        const qty = Number(item.qty) || 0;
        const packPieces = qty * pcsPerUnit;

        const dayCells = state.days
          .map((day) => {
            const checked = Array.isArray(day.itemIds) && day.itemIds.includes(item.id);
            return `
              <td class="tick-td ${checked ? 'checked' : ''}" data-tick-item="${item.id}" data-tick-day="${day.dayNumber}">
                <div class="tick-box">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                </div>
              </td>
            `;
          })
          .join('');

        return `
          <tr>
            <td class="col-sticky-left">
              <div class="row-meta-cell">
                ${
                  imgUrl
                    ? `<img class="row-thumb" src="${imgUrl}" alt="${escapeHtml(item.name)}" data-item-photo="${item.id}" title="คลิกเพื่อดู/เปลี่ยนรูป" />`
                    : `<div class="row-thumb-empty" data-item-photo="${item.id}" title="คลิกเพื่อใส่รูป">+ รูป</div>`
                }
                <select class="cat-select" data-item-cat="${item.id}" aria-label="หมวดหมู่">
                  ${HarbinDB.CATEGORIES.map(
                    (c) => `<option value="${escapeHtml(c)}" ${item.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
                  ).join('')}
                </select>
                <input type="text" class="name-input" value="${escapeHtml(item.name)}" data-item-name="${item.id}" placeholder="ชื่อรายการ..." />
                <div class="qty-stepper" title="จำนวนที่มี">
                  <button type="button" class="qty-btn" data-qty-minus="${item.id}">-</button>
                  <span class="qty-val ${qty === 0 ? 'zero' : ''}">${qty}</span>
                  <button type="button" class="qty-btn" data-qty-plus="${item.id}">+</button>
                </div>
                <button type="button" class="pcs-toggle-btn ${pcsPerUnit === 2 ? 'is-set' : ''}" data-pcs-toggle="${item.id}" title="คลิกเพื่อสลับ 1 ชิ้น / Set (เสื้อ+กางเกง 2 ชิ้น)">
                  ${pcsPerUnit === 2 ? 'Set (2ชิ้น)' : '1 ชิ้น'}
                </button>
                <button type="button" class="del-btn" data-item-del="${item.id}" title="ลบแถว">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
              </div>
            </td>
            ${dayCells}
            <td class="col-sticky-right">
              <div style="display:flex; flex-direction:column; align-items:center; gap:3px;">
                <span class="status-pill ${status.cls}">${status.text}</span>
                ${
                  pcsPerUnit === 2 && qty > 0 && daysUsed > 0
                    ? `<span class="avg-set-badge">เฉลี่ย 1 set ใส่ ${(daysUsed / qty).toFixed(1).replace(/\.0$/, '')} วัน</span>`
                    : ''
                }
                ${daysUsed > 0 && qty > 0 ? `<span class="pack-pcs-badge">แพ็ค ${packPieces} ชิ้น</span>` : ''}
              </div>
            </td>
          </tr>
        `;
      })
    );

    tbody.innerHTML = rowsHtml.join('');

    // Bind row events
    tbody.querySelectorAll('[data-item-photo]').forEach((el) => {
      el.addEventListener('click', () => openPhotoModal('item', el.dataset.itemPhoto));
    });

    tbody.querySelectorAll('[data-item-cat]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const item = state.items.find((i) => i.id === sel.dataset.itemCat);
        if (!item) return;
        item.category = sel.value;
        await HarbinDB.saveClosetItem(item);
        renderAll();
      });
    });

    tbody.querySelectorAll('[data-item-name]').forEach((input) => {
      input.addEventListener('change', async () => {
        const item = state.items.find((i) => i.id === input.dataset.itemName);
        if (!item) return;
        item.name = input.value.trim() || 'รายการใหม่';
        await HarbinDB.saveClosetItem(item);
        showToast('บันทึกชื่อรายการแล้ว');
      });
    });

    tbody.querySelectorAll('[data-qty-minus]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = state.items.find((i) => i.id === btn.dataset.qtyMinus);
        if (!item) return;
        item.qty = Math.max(0, (Number(item.qty) || 0) - 1);
        await HarbinDB.saveClosetItem(item);
        renderAll();
      });
    });

    tbody.querySelectorAll('[data-qty-plus]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = state.items.find((i) => i.id === btn.dataset.qtyPlus);
        if (!item) return;
        item.qty = (Number(item.qty) || 0) + 1;
        await HarbinDB.saveClosetItem(item);
        renderAll();
      });
    });

    tbody.querySelectorAll('[data-pcs-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = state.items.find((i) => i.id === btn.dataset.pcsToggle);
        if (!item) return;
        item.piecesPerUnit = getPiecesPerUnit(item) === 2 ? 1 : 2;
        await HarbinDB.saveClosetItem(item);
        renderAll();
      });
    });

    tbody.querySelectorAll('[data-item-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.itemDel;
        const item = state.items.find((i) => i.id === id);
        if (!item) return;
        if (!confirm(`ลบรายการ "${item.name}" หรือไม่?`)) return;
        if (item.imageId) await HarbinDB.deleteImage(item.imageId);
        await HarbinDB.deleteClosetItem(id);
        for (const day of state.days) {
          if (Array.isArray(day.itemIds) && day.itemIds.includes(id)) {
            day.itemIds = day.itemIds.filter((x) => x !== id);
            await HarbinDB.saveDay(day);
          }
        }
        await loadAllData();
        renderAll();
        showToast('ลบรายการแล้ว');
      });
    });

    tbody.querySelectorAll('[data-tick-item]').forEach((td) => {
      td.addEventListener('click', async () => {
        const itemId = td.dataset.tickItem;
        const dayNum = Number(td.dataset.tickDay);
        const day = state.days.find((d) => d.dayNumber === dayNum);
        if (!day) return;
        if (!Array.isArray(day.itemIds)) day.itemIds = [];
        if (day.itemIds.includes(itemId)) {
          day.itemIds = day.itemIds.filter((x) => x !== itemId);
        } else {
          day.itemIds.push(itemId);
        }
        await HarbinDB.saveDay(day);
        renderAll();
      });
    });
  }

  function renderPackingBox() {
    const box = document.getElementById('packingBox');
    const usedItems = state.items.filter((i) => getDaysUsedCount(i.id) > 0);
    if (usedItems.length === 0) {
      box.innerHTML = `
        <div class="packing-box-header">
          <h2>สรุปจัดกระเป๋า (แยกชิ้นเสื้อ + กางเกง)</h2>
          <span style="font-size:0.78rem; color:var(--text-muted);">ติ๊กเลือกวันที่ใช้ในตารางด้านบนเพื่อคำนวณจำนวนชิ้นที่ต้องแพ็ค</span>
        </div>
      `;
      return;
    }

    let totalPieces = 0;
    const chips = usedItems.map((item) => {
      const qty = Number(item.qty) || 0;
      const pcsPerUnit = getPiecesPerUnit(item);
      const pcs = qty * pcsPerUnit;
      totalPieces += pcs;
      const detail =
        pcsPerUnit === 2 && qty > 0
          ? `${qty} set = <strong>${pcs} ชิ้น</strong> (เสื้อ ${qty} + กางเกง ${qty})`
          : qty === 0
          ? `<strong style="color:var(--danger-text);">ขาด (0)</strong>`
          : `<strong>${pcs} ชิ้น</strong>`;
      return `<div class="packing-chip"><span>${escapeHtml(item.category)} · ${escapeHtml(item.name)}:</span> ${detail}</div>`;
    });

    box.innerHTML = `
      <div class="packing-box-header">
        <h2>สรุปจัดกระเป๋า (แยกชิ้นเสื้อ + กางเกง)</h2>
        <span style="font-size:0.86rem; font-weight:700; color:var(--accent-ice);">รวมทั้งหมด ${totalPieces} ชิ้น</span>
      </div>
      <div class="packing-chips">${chips.join('')}</div>
    `;
  }

  async function renderLookbook() {
    const grid = document.getElementById('lookbookGrid');
    const OUTER_CATS = new Set(['ตัวนอก', 'กางเกง', 'อื่น ๆ']);

    const cardsHtml = await Promise.all(
      state.days.map(async (day) => {
        const refUrl = day.referenceImageId ? await HarbinDB.getImageUrl(day.referenceImageId) : null;
        const usedIds = Array.isArray(day.itemIds) ? day.itemIds : [];
        let dayItems = usedIds.map((id) => state.items.find((i) => i.id === id)).filter(Boolean);

        if (state.lookbookMode === 'outer') {
          dayItems = dayItems.filter((i) => OUTER_CATS.has(i.category));
        }

        const itemCards = await Promise.all(
          dayItems.map(async (item) => {
            const url = item.imageId ? await HarbinDB.getImageUrl(item.imageId) : null;
            return `
              <div class="lb-piece-card">
                <div class="lb-piece-img">
                  ${
                    url
                      ? `<img src="${url}" alt="${escapeHtml(item.name)}" />`
                      : `<span class="lb-piece-noimg">ไม่มีรูป</span>`
                  }
                </div>
                <div class="lb-piece-caption" title="${escapeHtml(item.name)}">${escapeHtml(item.category)} · ${escapeHtml(item.name)}</div>
              </div>
            `;
          })
        );

        const isSingle = !refUrl && dayItems.length === 1;
        return `
          <article class="lb-day-card">
            <div class="lb-day-header" data-lb-open-day="${day.dayNumber}" title="คลิกเพื่อดู/แก้ไขรูปของวันนี้">
              <span class="lb-day-title">วันที่ ${escapeHtml(day.label)}</span>
              <span class="lb-day-sub">${escapeHtml(day.subLabel)}</span>
            </div>
            <div class="lb-day-photos ${isSingle ? 'single-item' : ''}">
              ${refUrl ? `<div class="lb-ref-banner"><img src="${refUrl}" alt="Day ${escapeHtml(day.label)}" /></div>` : ''}
              ${
                itemCards.length > 0
                  ? itemCards.join('')
                  : !refUrl
                  ? `<div class="lb-empty-day">ยังไม่มีชิ้นนอกที่เลือก</div>`
                  : ''
              }
            </div>
          </article>
        `;
      })
    );

    grid.innerHTML = cardsHtml.join('');
    grid.querySelectorAll('[data-lb-open-day]').forEach((el) => {
      el.addEventListener('click', () => openDayLookModal(Number(el.dataset.lbOpenDay)));
    });
  }

  async function renderAll() {
    renderSummaryStrip();
    renderCategoryPills();
    await renderTable();
    renderPackingBox();
    if (state.activeTab === 'lookbook') {
      await renderLookbook();
    }
  }

  // ---- DAY LOOKBOOK MODAL (ALL ITEMS USED THAT DAY) ----
  async function openDayLookModal(dayNumber) {
    state.activeDayLookNumber = dayNumber;
    const day = state.days.find((d) => d.dayNumber === dayNumber);
    if (!day) return;

    document.getElementById('dayLookModalTitle').textContent = `ชุดวันที่ ${day.label} ${day.subLabel}`;

    // 1. Outfit Reference Photo
    const refImg = document.getElementById('dayLookRefImg');
    const refEmpty = document.getElementById('dayLookRefEmpty');
    const refDelBtn = document.getElementById('dayLookRefDeleteBtn');
    const refUrl = day.referenceImageId ? await HarbinDB.getImageUrl(day.referenceImageId) : null;
    if (refUrl) {
      refImg.src = refUrl;
      refImg.classList.remove('hidden');
      refEmpty.classList.add('hidden');
      refDelBtn.classList.remove('hidden');
    } else {
      refImg.classList.add('hidden');
      refEmpty.classList.remove('hidden');
      refDelBtn.classList.add('hidden');
    }

    // 2. All Clothing Items Used That Day
    const usedIds = Array.isArray(day.itemIds) ? day.itemIds : [];
    const usedItems = usedIds
      .map((id) => state.items.find((i) => i.id === id))
      .filter(Boolean);

    document.getElementById('dayLookItemsLabel').textContent = `เสื้อผ้าที่ใช้ในวันนี้ (${usedItems.length} ชิ้น)`;
    const grid = document.getElementById('dayLookItemsGrid');

    if (usedItems.length === 0) {
      grid.innerHTML = `<div style="grid-column:1/-1; padding:32px; text-align:center; color:var(--text-muted); font-size:0.84rem;">ยังไม่ได้ติ๊กเลือกเสื้อผ้าสำหรับวันนี้</div>`;
    } else {
      const cardsHtml = await Promise.all(
        usedItems.map(async (item) => {
          const url = item.imageId ? await HarbinDB.getImageUrl(item.imageId) : null;
          return `
            <div class="day-look-item-card">
              <div class="day-look-item-img-wrap" data-daylook-edit-item="${item.id}" title="คลิกเพื่ออัปโหลด/เปลี่ยนรูป">
                ${
                  url
                    ? `<img src="${url}" alt="${escapeHtml(item.name)}" />`
                    : `<span class="day-look-item-noimg">+ เพิ่มรูป</span>`
                }
              </div>
              <div class="day-look-item-meta">
                <div class="day-look-item-cat">${escapeHtml(item.category)} · มี ${Number(item.qty) || 0}</div>
                <div class="day-look-item-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
              </div>
            </div>
          `;
        })
      );
      grid.innerHTML = cardsHtml.join('');

      grid.querySelectorAll('[data-daylook-edit-item]').forEach((el) => {
        el.addEventListener('click', () => openPhotoModal('item', el.dataset.daylookEditItem));
      });
    }

    document.getElementById('dayLookModal').classList.remove('hidden');
  }

  // ---- PHOTO MODAL ----
  async function openPhotoModal(kind, id) {
    state.photoTarget = { kind, id };
    const titleEl = document.getElementById('photoModalTitle');
    const imgEl = document.getElementById('photoModalImg');
    const emptyEl = document.getElementById('photoModalEmpty');
    const delBtn = document.getElementById('photoModalDeleteBtn');

    let imageId = null;
    if (kind === 'item') {
      const item = state.items.find((i) => i.id === id);
      if (!item) return;
      titleEl.textContent = `รูปภาพ: ${item.name}`;
      imageId = item.imageId;
    } else {
      const day = state.days.find((d) => d.dayNumber === id);
      if (!day) return;
      titleEl.textContent = `รูปชุดวันที่ ${day.label} ${day.subLabel}`;
      imageId = day.referenceImageId;
    }

    const url = imageId ? await HarbinDB.getImageUrl(imageId) : null;
    if (url) {
      imgEl.src = url;
      imgEl.classList.remove('hidden');
      emptyEl.classList.add('hidden');
      delBtn.classList.remove('hidden');
    } else {
      imgEl.classList.add('hidden');
      emptyEl.classList.remove('hidden');
      delBtn.classList.add('hidden');
    }

    document.getElementById('photoModal').classList.remove('hidden');
  }

  function bindEvents() {
    // View Tab Switcher
    document.querySelectorAll('[data-switch-tab]').forEach((tab) => {
      tab.addEventListener('click', async () => {
        state.activeTab = tab.dataset.switchTab;
        document.querySelectorAll('[data-switch-tab]').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');

        const isMatrix = state.activeTab === 'matrix';
        document.getElementById('matrixView').classList.toggle('hidden', !isMatrix);
        document.getElementById('lookbookView').classList.toggle('hidden', isMatrix);

        if (!isMatrix) {
          await renderLookbook();
        }
      });
    });

    // Lookbook Mode Pills
    document.querySelectorAll('[data-lb-mode]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.lookbookMode = btn.dataset.lbMode;
        document.querySelectorAll('[data-lb-mode]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        await renderLookbook();
      });
    });

    document.getElementById('addRowBtn').addEventListener('click', async () => {
      const newItem = {
        id: HarbinDB.generateId('cl'),
        category: state.categoryFilter === 'ทั้งหมด' ? 'อื่น ๆ' : state.categoryFilter,
        name: 'รายการใหม่',
        qty: 1,
        imageId: null,
        order: state.items.length,
        createdAt: Date.now()
      };
      await HarbinDB.saveClosetItem(newItem);
      await loadAllData();
      await renderAll();
      const inputs = document.querySelectorAll('.name-input');
      if (inputs.length > 0) {
        const last = inputs[inputs.length - 1];
        last.focus();
        last.select();
      }
    });

    document.getElementById('photoModalFileInput').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file || !state.photoTarget) return;
      try {
        const newImgId = await HarbinDB.saveImageFile(file);
        const { kind, id } = state.photoTarget;
        if (kind === 'item') {
          const item = state.items.find((i) => i.id === id);
          if (item) {
            if (item.imageId) await HarbinDB.deleteImage(item.imageId);
            item.imageId = newImgId;
            await HarbinDB.saveClosetItem(item);
          }
        } else {
          const day = state.days.find((d) => d.dayNumber === id);
          if (day) {
            if (day.referenceImageId) await HarbinDB.deleteImage(day.referenceImageId);
            day.referenceImageId = newImgId;
            await HarbinDB.saveDay(day);
          }
        }
        await openPhotoModal(kind, id);
        await renderTable();
        if (!document.getElementById('dayLookModal').classList.contains('hidden') && state.activeDayLookNumber) {
          await openDayLookModal(state.activeDayLookNumber);
        }
        showToast('บันทึกรูปภาพแล้ว');
      } catch (err) {
        showToast(err.message || 'อัปโหลดรูปไม่สำเร็จ');
      }
      e.target.value = '';
    });

    document.getElementById('photoModalDeleteBtn').addEventListener('click', async () => {
      if (!state.photoTarget) return;
      const { kind, id } = state.photoTarget;
      if (kind === 'item') {
        const item = state.items.find((i) => i.id === id);
        if (item && item.imageId) {
          await HarbinDB.deleteImage(item.imageId);
          item.imageId = null;
          await HarbinDB.saveClosetItem(item);
        }
      } else {
        const day = state.days.find((d) => d.dayNumber === id);
        if (day && day.referenceImageId) {
          await HarbinDB.deleteImage(day.referenceImageId);
          day.referenceImageId = null;
          await HarbinDB.saveDay(day);
        }
      }
      await openPhotoModal(kind, id);
      await renderTable();
      if (!document.getElementById('dayLookModal').classList.contains('hidden') && state.activeDayLookNumber) {
        await openDayLookModal(state.activeDayLookNumber);
      }
      showToast('ลบรูปภาพแล้ว');
    });

    // Day Lookbook Modal Reference Upload & Delete
    document.getElementById('dayLookRefFileInput').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file || !state.activeDayLookNumber) return;
      try {
        const newImgId = await HarbinDB.saveImageFile(file);
        const day = state.days.find((d) => d.dayNumber === state.activeDayLookNumber);
        if (day) {
          if (day.referenceImageId) await HarbinDB.deleteImage(day.referenceImageId);
          day.referenceImageId = newImgId;
          await HarbinDB.saveDay(day);
        }
        await openDayLookModal(state.activeDayLookNumber);
        await renderTable();
        showToast('บันทึกรูปชุดประจำวันแล้ว');
      } catch (err) {
        showToast(err.message || 'อัปโหลดรูปไม่สำเร็จ');
      }
      e.target.value = '';
    });

    document.getElementById('dayLookRefDeleteBtn').addEventListener('click', async () => {
      if (!state.activeDayLookNumber) return;
      const day = state.days.find((d) => d.dayNumber === state.activeDayLookNumber);
      if (day && day.referenceImageId) {
        await HarbinDB.deleteImage(day.referenceImageId);
        day.referenceImageId = null;
        await HarbinDB.saveDay(day);
      }
      await openDayLookModal(state.activeDayLookNumber);
      await renderTable();
      showToast('ลบรูปชุดประจำวันแล้ว');
    });

    // Backup
    document.getElementById('openBackupModalBtn').addEventListener('click', () => {
      document.getElementById('backupModal').classList.remove('hidden');
    });

    document.getElementById('exportDataBtn').addEventListener('click', async () => {
      try {
        const data = await HarbinDB.exportAllData();
        const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `harbin-outfit-planner-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('Export สำรองข้อมูลเรียบร้อย');
      } catch {
        showToast('เกิดข้อผิดพลาดในการ Export');
      }
    });

    document.getElementById('importDataInput').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (!confirm('การ Import จะแทนที่ข้อมูลปัจจุบันทั้งหมด ต้องการดำเนินการต่อหรือไม่?')) {
        e.target.value = '';
        return;
      }
      try {
        const json = JSON.parse(await file.text());
        await HarbinDB.importAllData(json);
        await loadAllData();
        document.getElementById('backupModal').classList.add('hidden');
        renderAll();
        showToast('กู้คืนข้อมูลเรียบร้อยแล้ว');
      } catch (err) {
        showToast(err.message || 'ไฟล์สำรองไม่ถูกต้อง');
      }
      e.target.value = '';
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.dataset.closeModal).classList.add('hidden');
      });
    });
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      });
    });

    // ---- GOOGLE DRIVE SYNC ----
    const savedClientId = localStorage.getItem(DRIVE_CLIENT_ID_KEY) || '';
    document.getElementById('driveClientIdInput').value = savedClientId;

    document.getElementById('openDriveModalBtn').addEventListener('click', () => {
      updateDriveModalUI();
      document.getElementById('driveModal').classList.remove('hidden');
    });

    document.getElementById('saveDriveClientIdBtn').addEventListener('click', () => {
      const val = document.getElementById('driveClientIdInput').value.trim();
      localStorage.setItem(DRIVE_CLIENT_ID_KEY, val);
      showToast('บันทึก Client ID แล้ว');
    });

    document.getElementById('driveConnectBtn').addEventListener('click', () => {
      const clientId = document.getElementById('driveClientIdInput').value.trim();
      if (!clientId) {
        showToast('กรุณากรอก Google OAuth Client ID ก่อน');
        return;
      }
      localStorage.setItem(DRIVE_CLIENT_ID_KEY, clientId);
      if (!window.google || !google.accounts || !google.accounts.oauth2) {
        showToast('กำลังโหลด Google Sign-In กรุณาลองอีกครั้ง');
        return;
      }
      const tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'https://www.googleapis.com/auth/drive.file',
        callback: (resp) => {
          if (resp.error) {
            showToast('เชื่อมต่อ Google Drive ไม่สำเร็จ: ' + resp.error);
            return;
          }
          state.driveAccessToken = resp.access_token;
          updateDriveModalUI();
          showToast('เชื่อมต่อ Google Drive สำเร็จ!');
        }
      });
      tokenClient.requestAccessToken({ prompt: 'consent' });
    });

    document.getElementById('driveUploadBtn').addEventListener('click', uploadToGoogleDrive);
    document.getElementById('driveDownloadBtn').addEventListener('click', downloadFromGoogleDrive);
  }

  function updateDriveModalUI() {
    const connected = Boolean(state.driveAccessToken);
    document.getElementById('driveStatusDot').classList.toggle('connected', connected);
    document.getElementById('driveStatusText').textContent = connected
      ? 'สถานะ: เชื่อมต่อ Google Drive แล้ว (พร้อม Sync)'
      : 'สถานะ: ยังไม่ได้เชื่อมต่อ Google Drive';
    document.getElementById('driveUploadBtn').classList.toggle('hidden', !connected);
    document.getElementById('driveDownloadBtn').classList.toggle('hidden', !connected);
    document.getElementById('driveConnectBtn').textContent = connected
      ? 'เปลี่ยนบัญชี / ขอ Token ใหม่'
      : 'เชื่อมต่อ / ล็อกอิน Google Drive';
  }

  async function findDriveSyncFile() {
    const q = encodeURIComponent(`name='${DRIVE_FILE_NAME}' and trashed=false`);
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)`,
      { headers: { Authorization: `Bearer ${state.driveAccessToken}` } }
    );
    if (!res.ok) throw new Error('ไม่สามารถค้นหาไฟล์บน Google Drive ได้');
    const data = await res.json();
    return data.files && data.files.length > 0 ? data.files[0] : null;
  }

  async function uploadToGoogleDrive() {
    if (!state.driveAccessToken) return;
    try {
      showToast('กำลังอัปโหลดข้อมูลและรูปภาพขึ้น Google Drive...');
      const payload = await HarbinDB.exportAllData();
      const existing = await findDriveSyncFile();

      const boundary = 'harbin_sync_boundary_' + Date.now();
      const metadata = existing
        ? { name: DRIVE_FILE_NAME }
        : { name: DRIVE_FILE_NAME, mimeType: 'application/json' };

      const body =
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
        JSON.stringify(metadata) +
        `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
        JSON.stringify(payload) +
        `\r\n--${boundary}--`;

      const url = existing
        ? `https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=multipart`
        : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`;

      const res = await fetch(url, {
        method: existing ? 'PATCH' : 'POST',
        headers: {
          Authorization: `Bearer ${state.driveAccessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`
        },
        body
      });
      if (!res.ok) throw new Error('อัปโหลดไม่สำเร็จ');
      const now = new Date().toLocaleTimeString('th-TH');
      document.getElementById('driveStatusText').textContent = `สถานะ: อัปโหลดขึ้น Google Drive สำเร็จ (${now})`;
      showToast('บันทึกข้อมูล + รูปภาพขึ้น Google Drive เรียบร้อย!');
    } catch (err) {
      showToast(err.message || 'เกิดข้อผิดพลาดในการอัปโหลด');
    }
  }

  async function downloadFromGoogleDrive() {
    if (!state.driveAccessToken) return;
    try {
      showToast('กำลังตรวจสอบไฟล์บน Google Drive...');
      const existing = await findDriveSyncFile();
      if (!existing) {
        showToast('ยังไม่พบไฟล์สำรองใน Google Drive');
        return;
      }
      if (!confirm('ต้องการดึงข้อมูลจาก Google Drive มาแทนที่ข้อมูลในเครื่องนี้หรือไม่?')) return;

      const res = await fetch(
        `https://www.googleapis.com/drive/v3/files/${existing.id}?alt=media`,
        { headers: { Authorization: `Bearer ${state.driveAccessToken}` } }
      );
      if (!res.ok) throw new Error('ดาวน์โหลดไฟล์ไม่สำเร็จ');
      const json = await res.json();
      await HarbinDB.importAllData(json);
      await loadAllData();
      await renderAll();
      document.getElementById('driveModal').classList.add('hidden');
      showToast('ดึงข้อมูลและรูปภาพจาก Google Drive สำเร็จ!');
    } catch (err) {
      showToast(err.message || 'ไม่สามารถดึงข้อมูลได้');
    }
  }

  async function init() {
    try {
      await HarbinDB.initAndSeed();
      await loadAllData();
      bindEvents();
      await renderAll();
    } catch (err) {
      console.error(err);
      showToast('ไม่สามารถเปิดฐานข้อมูล IndexedDB ได้');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
