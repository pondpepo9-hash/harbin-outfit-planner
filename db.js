/* =========================================================
   HarbinDB — IndexedDB Storage with Automatic localStorage Fallback
   ========================================================= */

(function (global) {
  const DB_NAME = 'HarbinSheetDB_v1';
  const DB_VERSION = 1;
  const LS_KEY = 'HarbinSheetFallback_v1';

  const CATEGORIES = ['ตัวนอก', 'ตัวกลาง', 'ตัวใน', 'กางเกง', 'อื่น ๆ'];

  const DEFAULT_DAYS = [
    { dayNumber: 11, label: '11', subLabel: 'DEC', referenceImageId: null, itemIds: [] },
    { dayNumber: 12, label: '12', subLabel: 'DEC', referenceImageId: null, itemIds: [] },
    { dayNumber: 13, label: '13', subLabel: 'DEC', referenceImageId: null, itemIds: [] },
    { dayNumber: 14, label: '14', subLabel: 'DEC', referenceImageId: null, itemIds: [] },
    { dayNumber: 15, label: '15', subLabel: 'DEC', referenceImageId: null, itemIds: [] },
    { dayNumber: 16, label: '16', subLabel: 'DEC', referenceImageId: null, itemIds: [] },
    { dayNumber: 17, label: '17', subLabel: 'DEC', referenceImageId: null, itemIds: [] },
    { dayNumber: 18, label: '18', subLabel: 'DEC', referenceImageId: null, itemIds: [] },
    { dayNumber: 19, label: '19', subLabel: 'DEC', referenceImageId: null, itemIds: [] },
    { dayNumber: 20, label: '20', subLabel: 'ขึ้นเครื่อง 2 ทุ่ม', referenceImageId: null, itemIds: [] }
  ];

  const DEFAULT_ITEMS = [
    { category: 'ตัวนอก', name: 'สีดำ', qty: 1 },
    { category: 'ตัวกลาง', name: 'สีดำ', qty: 1 },
    { category: 'ตัวใน', name: 'ฮีทเทค อัลตร้าวอม set', qty: 3 },
    { category: 'ตัวใน', name: 'ฮีทเทค ธรรมดา set', qty: 1 },
    { category: 'ตัวใน', name: 'ดีเคลรอน set', qty: 1 },
    { category: 'อื่น ๆ', name: 'หมวก ไหม พรม', qty: 2 },
    { category: 'อื่น ๆ', name: 'ผ้าพันคอ', qty: 0 },
    { category: 'อื่น ๆ', name: 'ถุงมือ', qty: 0 },
    { category: 'อื่น ๆ', name: 'ถุงเท้า', qty: 0 }
  ];

  let dbInstance = null;
  let useFallback = false;
  const objectUrlCache = new Map();

  function generateId(prefix = 'id') {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }

  // ---- FALLBACK (localStorage) ----
  function readFallback() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { days: [], closet: [], images: {} };
  }

  function writeFallback(data) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(data));
    } catch (_) {}
  }

  // ---- INDEXEDDB OPEN WITH TIMEOUT ----
  function openDB() {
    if (useFallback) return Promise.resolve(null);
    if (dbInstance) return Promise.resolve(dbInstance);

    return new Promise((resolve) => {
      if (!global.indexedDB) {
        useFallback = true;
        resolve(null);
        return;
      }

      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          useFallback = true;
          resolve(null);
        }
      }, 1500);

      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('days')) {
            db.createObjectStore('days', { keyPath: 'dayNumber' });
          }
          if (!db.objectStoreNames.contains('closet')) {
            db.createObjectStore('closet', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('images')) {
            db.createObjectStore('images', { keyPath: 'id' });
          }
        };
        req.onsuccess = (e) => {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          dbInstance = e.target.result;
          dbInstance.onversionchange = () => {
            dbInstance.close();
            dbInstance = null;
          };
          resolve(dbInstance);
        };
        req.onerror = () => {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          useFallback = true;
          resolve(null);
        };
        req.onblocked = () => {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          useFallback = true;
          resolve(null);
        };
      } catch (_) {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          useFallback = true;
          resolve(null);
        }
      }
    });
  }

  function tx(storeNames, mode = 'readonly') {
    return openDB().then((db) => (db ? db.transaction(storeNames, mode) : null));
  }

  function reqToPromise(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function initAndSeed() {
    const db = await openDB();
    if (!db || useFallback) {
      const fb = readFallback();
      if (!fb.days || fb.days.length === 0) {
        fb.days = DEFAULT_DAYS.map((d) => ({ ...d, itemIds: [] }));
        fb.closet = DEFAULT_ITEMS.map((item, idx) => ({
          id: generateId('cl'),
          category: item.category,
          name: item.name,
          qty: item.qty,
          imageId: null,
          order: idx,
          createdAt: Date.now() + idx
        }));
        fb.images = fb.images || {};
        writeFallback(fb);
      }
      return;
    }

    const existingDays = await getAllDays();
    if (existingDays.length === 0) {
      const transaction = await tx(['days', 'closet'], 'readwrite');
      const daysStore = transaction.objectStore('days');
      const closetStore = transaction.objectStore('closet');

      for (const d of DEFAULT_DAYS) {
        daysStore.put({ ...d, itemIds: [] });
      }
      DEFAULT_ITEMS.forEach((item, idx) => {
        closetStore.put({
          id: generateId('cl'),
          category: item.category,
          name: item.name,
          qty: item.qty,
          imageId: null,
          order: idx,
          createdAt: Date.now() + idx
        });
      });

      await new Promise((res, rej) => {
        transaction.oncomplete = res;
        transaction.onerror = () => rej(transaction.error);
      });
    }
  }

  async function getAllDays() {
    if (useFallback) {
      return (readFallback().days || []).slice().sort((a, b) => a.dayNumber - b.dayNumber);
    }
    const transaction = await tx(['days'], 'readonly');
    const days = await reqToPromise(transaction.objectStore('days').getAll());
    return days.sort((a, b) => a.dayNumber - b.dayNumber);
  }

  async function saveDay(dayObj) {
    if (useFallback) {
      const fb = readFallback();
      const idx = fb.days.findIndex((d) => d.dayNumber === dayObj.dayNumber);
      if (idx >= 0) fb.days[idx] = dayObj;
      else fb.days.push(dayObj);
      writeFallback(fb);
      return dayObj;
    }
    const transaction = await tx(['days'], 'readwrite');
    await reqToPromise(transaction.objectStore('days').put(dayObj));
    return dayObj;
  }

  async function getAllClosetItems() {
    if (useFallback) {
      return (readFallback().closet || [])
        .slice()
        .sort((a, b) => (a.order ?? a.createdAt ?? 0) - (b.order ?? b.createdAt ?? 0));
    }
    const transaction = await tx(['closet'], 'readonly');
    const items = await reqToPromise(transaction.objectStore('closet').getAll());
    return items.sort((a, b) => (a.order ?? a.createdAt ?? 0) - (b.order ?? b.createdAt ?? 0));
  }

  async function saveClosetItem(item) {
    if (useFallback) {
      const fb = readFallback();
      const idx = fb.closet.findIndex((c) => c.id === item.id);
      if (idx >= 0) fb.closet[idx] = item;
      else fb.closet.push(item);
      writeFallback(fb);
      return item;
    }
    const transaction = await tx(['closet'], 'readwrite');
    await reqToPromise(transaction.objectStore('closet').put(item));
    return item;
  }

  async function deleteClosetItem(id) {
    if (useFallback) {
      const fb = readFallback();
      fb.closet = fb.closet.filter((c) => c.id !== id);
      writeFallback(fb);
      return;
    }
    const transaction = await tx(['closet'], 'readwrite');
    await reqToPromise(transaction.objectStore('closet').delete(id));
  }

  async function processImageFile(file) {
    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      throw new Error('รองรับเฉพาะไฟล์ JPG, PNG หรือ WEBP เท่านั้น');
    }

    return new Promise((resolve) => {
      const img = new Image();
      const tempUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(tempUrl);
        const MAX_DIM = 1200;
        let { width, height } = img;
        if (width > MAX_DIM || height > MAX_DIM) {
          if (width > height) {
            height = Math.round((height * MAX_DIM) / width);
            width = MAX_DIM;
          } else {
            width = Math.round((width * MAX_DIM) / height);
            height = MAX_DIM;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const outType = file.type === 'image/png' ? 'image/png' : 'image/webp';
        canvas.toBlob((blob) => resolve(blob || file), outType, 0.85);
      };
      img.onerror = () => {
        URL.revokeObjectURL(tempUrl);
        resolve(file);
      };
      img.src = tempUrl;
    });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  function dataUrlToBlob(dataUrl) {
    const parts = dataUrl.split(',');
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/webp';
    const bstr = atob(parts[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) u8arr[n] = bstr.charCodeAt(n);
    return new Blob([u8arr], { type: mime });
  }

  async function saveImageFile(file) {
    const blob = await processImageFile(file);
    const id = generateId('img');
    if (useFallback) {
      const dataUrl = await blobToDataUrl(blob);
      const fb = readFallback();
      fb.images[id] = dataUrl;
      writeFallback(fb);
      return id;
    }
    const transaction = await tx(['images'], 'readwrite');
    await reqToPromise(
      transaction.objectStore('images').put({
        id,
        blob,
        mimeType: blob.type || file.type,
        updatedAt: Date.now()
      })
    );
    const url = URL.createObjectURL(blob);
    objectUrlCache.set(id, url);
    return id;
  }

  async function getImageUrl(imageId) {
    if (!imageId) return null;
    if (useFallback) {
      const fb = readFallback();
      return (fb.images && fb.images[imageId]) || null;
    }
    if (objectUrlCache.has(imageId)) return objectUrlCache.get(imageId);
    const transaction = await tx(['images'], 'readonly');
    const record = await reqToPromise(transaction.objectStore('images').get(imageId));
    if (!record || !record.blob) return null;
    const url = URL.createObjectURL(record.blob);
    objectUrlCache.set(imageId, url);
    return url;
  }

  async function deleteImage(imageId) {
    if (!imageId) return;
    if (useFallback) {
      const fb = readFallback();
      if (fb.images) delete fb.images[imageId];
      writeFallback(fb);
      return;
    }
    if (objectUrlCache.has(imageId)) {
      URL.revokeObjectURL(objectUrlCache.get(imageId));
      objectUrlCache.delete(imageId);
    }
    const transaction = await tx(['images'], 'readwrite');
    await reqToPromise(transaction.objectStore('images').delete(imageId));
  }

  async function exportAllData() {
    if (useFallback) {
      const fb = readFallback();
      return {
        app: 'HARBIN_WINTER_OUTFIT_PLANNER',
        version: 3,
        exportedAt: new Date().toISOString(),
        days: fb.days || [],
        closet: fb.closet || [],
        images: fb.images || {}
      };
    }
    const [days, closet] = await Promise.all([getAllDays(), getAllClosetItems()]);
    const transaction = await tx(['images'], 'readonly');
    const imageRecords = await reqToPromise(transaction.objectStore('images').getAll());
    const imagesMap = {};
    for (const rec of imageRecords) {
      if (rec.blob) imagesMap[rec.id] = await blobToDataUrl(rec.blob);
    }
    return {
      app: 'HARBIN_WINTER_OUTFIT_PLANNER',
      version: 3,
      exportedAt: new Date().toISOString(),
      days,
      closet,
      images: imagesMap
    };
  }

  async function importAllData(payload) {
    if (!payload || payload.app !== 'HARBIN_WINTER_OUTFIT_PLANNER' || !Array.isArray(payload.days)) {
      throw new Error('ไฟล์สำรองไม่ถูกต้อง');
    }
    if (useFallback) {
      writeFallback({
        days: payload.days,
        closet: Array.isArray(payload.closet) ? payload.closet : [],
        images: payload.images || {}
      });
      return;
    }

    for (const url of objectUrlCache.values()) URL.revokeObjectURL(url);
    objectUrlCache.clear();

    const transaction = await tx(['days', 'closet', 'images'], 'readwrite');
    transaction.objectStore('days').clear();
    transaction.objectStore('closet').clear();
    transaction.objectStore('images').clear();

    for (const day of payload.days) transaction.objectStore('days').put(day);
    if (Array.isArray(payload.closet)) {
      for (const item of payload.closet) transaction.objectStore('closet').put(item);
    }
    if (payload.images && typeof payload.images === 'object') {
      for (const [id, dataUrl] of Object.entries(payload.images)) {
        const blob = dataUrlToBlob(dataUrl);
        transaction.objectStore('images').put({ id, blob, mimeType: blob.type, updatedAt: Date.now() });
      }
    }

    await new Promise((res, rej) => {
      transaction.oncomplete = res;
      transaction.onerror = () => rej(transaction.error);
    });
  }

  global.HarbinDB = {
    CATEGORIES,
    generateId,
    initAndSeed,
    getAllDays,
    saveDay,
    getAllClosetItems,
    saveClosetItem,
    deleteClosetItem,
    saveImageFile,
    getImageUrl,
    deleteImage,
    exportAllData,
    importAllData
  };
})(window);
