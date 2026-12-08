// ==================== Google Apps Script 雲端同步（檢核表＋筆記＋記帳） ====================
  // 若已部署 gas/Code.gs，將產生的 Web App URL 貼入下方 DEFAULT_GAS_URL，所有人開啟就會自動連線同步：
  const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbwkjwHxsZLFeEQAxfoF0BK5wyqvqNFVKkNED7mzFuvSJUczyybuIt5F6QvfCQyekmuDeA/exec';

  const LS_GAS_URL = 'kyushu_gas_url_v1';
  const LS_GAS_USER = 'kyushu_gas_user_v1';
  const LS_NOTES = 'kyushu_notes_cache_v1';
  const LS_EXPENSES = 'kyushu_expenses_cache_v1';
  const LS_FX_RATE = 'kyushu_fx_rate_v1';
  const CHECKLIST_NOTE_CAT = '__CHK_ITEM__';

  let syncState = { checklist: {}, notes: [], expenses: [], lastSyncAt: 0, busy: false };

  function getGasUrl() {
    try {
      const saved = (localStorage.getItem(LS_GAS_URL) || '').trim();
      return saved || DEFAULT_GAS_URL.trim();
    } catch (e) {
      return DEFAULT_GAS_URL.trim();
    }
  }

  function getGasUser() {
    try {
      return (localStorage.getItem(LS_GAS_USER) || '').trim() || '旅伴';
    } catch (e) {
      return '旅伴';
    }
  }

  function getFxRate() {
    try {
      const v = Number(localStorage.getItem(LS_FX_RATE));
      return (v && v > 0.05 && v < 1) ? v : 0.215;
    } catch (e) {
      return 0.215;
    }
  }

  function updateFxRate(val) {
    const n = Number(val);
    if (!n || n <= 0.05 || n >= 1) return;
    try { localStorage.setItem(LS_FX_RATE, String(n)); } catch (e) {}
    renderExpenses();
  }

  function setSyncStatus(text, tone) {
    document.querySelectorAll('.js-sync-status').forEach(el => {
      el.textContent = text;
      el.className = 'js-sync-status font-bold ' + (
        tone === 'ok' ? 'text-emerald-300' :
        tone === 'busy' ? 'text-sky-200' :
        tone === 'err' ? 'text-rose-300' : 'text-amber-200'
      );
    });
  }

  function formatShortTime(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return '';
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const mi = String(d.getMinutes()).padStart(2, '0');
      return `${mm}/${dd} ${hh}:${mi}`;
    } catch (e) { return ''; }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function linkifyText(str) {
    const escaped = escapeHtml(str);
    return escaped.replace(/(https?:\/\/[^\s<>"']+)/gi, (rawUrl) => {
      const cleanUrl = rawUrl.replace(/[.,;:!?)\]}、。，；！？）］】]+$/, '');
      const trail = rawUrl.slice(cleanUrl.length);
      return `<a href="${cleanUrl}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" class="text-[#0369A1] underline break-all font-bold">${cleanUrl}</a>${trail}`;
    });
  }

  function toggleGasConfig(forceOpen) {
    const panel = document.getElementById('gas-config-panel');
    if (!panel) return;
    const willOpen = typeof forceOpen === 'boolean' ? forceOpen : panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !willOpen);
    if (willOpen) {
      const urlInput = document.getElementById('gas-url-input');
      const userInput = document.getElementById('gas-user-input');
      if (urlInput) urlInput.value = getGasUrl();
      if (userInput) {
        try { userInput.value = localStorage.getItem(LS_GAS_USER) || ''; } catch (e) {}
      }
    }
  }

  function openGasConfigFromTools() {
    goToSlide(1);
    toggleGasConfig(true);
  }

  function saveGasConfig() {
    const url = (document.getElementById('gas-url-input')?.value || '').trim();
    const user = (document.getElementById('gas-user-input')?.value || '').trim();
    if (url && !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(url)) {
      alert('網址格式看起來不太對，請確認為 https://script.google.com/macros/s/.../exec');
      return;
    }
    try {
      if (url) localStorage.setItem(LS_GAS_URL, url);
      else localStorage.removeItem(LS_GAS_URL);
      if (user) localStorage.setItem(LS_GAS_USER, user);
      else localStorage.removeItem(LS_GAS_USER);
    } catch (e) {}
    prefillAuthorFields();
    toggleGasConfig(false);
    if (getGasUrl()) {
      syncFromCloud(true);
    } else {
      setSyncStatus('⚪ 本機模式（尚未設定雲端網址）', 'idle');
    }
  }

  function clearGasConfig() {
    try { localStorage.removeItem(LS_GAS_URL); } catch (e) {}
    const urlInput = document.getElementById('gas-url-input');
    if (urlInput) urlInput.value = DEFAULT_GAS_URL;
    setSyncStatus(getGasUrl() ? '🔄 切換為預設雲端網址' : '⚪ 本機模式（尚未設定雲端網址）', 'idle');
  }

  function prefillAuthorFields() {
    const u = getGasUser();
    const na = document.getElementById('note-author');
    const ep = document.getElementById('exp-payer');
    const ca = document.getElementById('custom-chk-author');
    if (na && !na.value && u !== '旅伴') na.value = u;
    if (ep && !ep.value && u !== '旅伴') ep.value = u;
    if (ca && !ca.value && u !== '旅伴') ca.value = u;
  }

  function switchSyncTab(tab) {
    const isNotes = tab === 'notes';
    document.getElementById('panel-sync-notes').classList.toggle('hidden', !isNotes);
    document.getElementById('panel-sync-expenses').classList.toggle('hidden', isNotes);
    const bn = document.getElementById('btn-tab-notes');
    const be = document.getElementById('btn-tab-expenses');
    bn.className = 'py-2 rounded-xl transition ' + (isNotes ? 'bg-[#1B365D] text-white shadow-sm' : 'text-slate-700');
    be.className = 'py-2 rounded-xl transition ' + (!isNotes ? 'bg-[#1B365D] text-white shadow-sm' : 'text-slate-700');
  }

  function persistLocalCaches() {
    try {
      localStorage.setItem(LS_NOTES, JSON.stringify(syncState.notes));
      localStorage.setItem(LS_EXPENSES, JSON.stringify(syncState.expenses));
    } catch (e) {}
  }

  function applyCloudState(data) {
    if (!data || !data.ok) return;
    if (data.checklist && typeof data.checklist === 'object') {
      syncState.checklist = data.checklist;
      Object.entries(data.checklist).forEach(([key, val]) => {
        try { localStorage.setItem(key, val && val.checked ? '1' : '0'); } catch (e) {}
      });
    }
    if (Array.isArray(data.notes)) syncState.notes = data.notes;
    if (Array.isArray(data.expenses)) syncState.expenses = data.expenses;
    syncState.lastSyncAt = Date.now();
    persistLocalCaches();
    renderCustomChecklist();
    document.querySelectorAll('#checklist-container input[type="checkbox"]').forEach(cb => {
      const key = cb.getAttribute('data-key');
      if (key && Object.prototype.hasOwnProperty.call(syncState.checklist, key)) {
        cb.checked = !!syncState.checklist[key].checked;
      }
    });
    renderNotes();
    renderExpenses();
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mi = String(now.getMinutes()).padStart(2, '0');
    setSyncStatus(`🟢 已與雲端同步 (${hh}:${mi})`, 'ok');
  }

  async function syncFromCloud(force = false) {
    const url = getGasUrl();
    if (!url) {
      setSyncStatus('⚪ 本機模式（點⚙️設定雲端網址）', 'idle');
      return;
    }
    if (!navigator.onLine) {
      setSyncStatus('🟠 離線模式（顯示快取資料）', 'idle');
      return;
    }
    if (syncState.busy) return;
    if (!force && Date.now() - syncState.lastSyncAt < 8000) return;

    syncState.busy = true;
    setSyncStatus('🔄 正在同步雲端資料...', 'busy');
    try {
      const sep = url.includes('?') ? '&' : '?';
      const resp = await fetch(`${url}${sep}t=${Date.now()}`, { method: 'GET', cache: 'no-store' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      if (!data.ok) throw new Error(data.error || '同步失敗');
      applyCloudState(data);
    } catch (err) {
      setSyncStatus('⚠️ 雲端連線失敗（改用本機快取）', 'err');
    } finally {
      syncState.busy = false;
    }
  }

  async function postToCloud(payload) {
    const url = getGasUrl();
    if (!url) {
      setSyncStatus('⚪ 已存於本機（設定⚙️網址可同步雲端）', 'idle');
      return null;
    }
    if (!navigator.onLine) {
      setSyncStatus('🟠 離線暫存本機（恢復網路後請再操作）', 'idle');
      return null;
    }
    setSyncStatus('🔄 正在寫入雲端...', 'busy');
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      if (!data.ok) throw new Error(data.error || '寫入失敗');
      applyCloudState(data);
      return data;
    } catch (err) {
      setSyncStatus('⚠️ 雲端寫入失敗（已保留本機紀錄）', 'err');
      return null;
    }
  }

  // 行前檢核表 localStorage + 雲端同步
  function saveCheck(checkbox) {
    const key = checkbox.getAttribute('data-key');
    const checked = checkbox.checked;
    try {
      localStorage.setItem(key, checked ? '1' : '0');
    } catch (e) {}
    postToCloud({
      action: 'toggle_check',
      key: key,
      checked: checked,
      updatedBy: getGasUser()
    });
  }

  function loadChecks() {
    document.querySelectorAll('#checklist-container input[type="checkbox"]').forEach(cb => {
      try {
        cb.checked = localStorage.getItem(cb.getAttribute('data-key')) === '1';
      } catch (e) {}
    });
    try {
      syncState.notes = JSON.parse(localStorage.getItem(LS_NOTES) || '[]');
      if (!Array.isArray(syncState.notes)) syncState.notes = [];
    } catch (e) { syncState.notes = []; }
    try {
      syncState.expenses = JSON.parse(localStorage.getItem(LS_EXPENSES) || '[]');
      if (!Array.isArray(syncState.expenses)) syncState.expenses = [];
    } catch (e) { syncState.expenses = []; }

    const fxInput = document.getElementById('fx-rate-input');
    if (fxInput) fxInput.value = getFxRate();
    prefillAuthorFields();
    renderCustomChecklist();
    renderNotes();
    renderExpenses();
  }

  // ==================== P2 自訂雲端檢核項目（併入階段 1/2/3・LINE 相容） ====================
  let pendingDeleteChkId = null;

  function parseCustomChecklistItems() {
    const items = [];
    (syncState.notes || []).forEach(n => {
      if (n.category !== CHECKLIST_NOTE_CAT) return;
      try {
        const obj = JSON.parse(n.content || '{}');
        if (obj && obj.title) {
          items.push({
            id: n.id,
            key: obj.key || ('chk_u_' + n.id),
            phase: obj.phase || '自訂待辦',
            title: String(obj.title),
            detail: String(obj.detail || ''),
            author: n.author || '旅伴',
            updatedAt: n.updatedAt || ''
          });
        }
      } catch (err) {}
    });
    return items;
  }

  function resolvePhaseBucket(phase) {
    const s = String(phase || '');
    if (s.includes('階段一')) return 'p1';
    if (s.includes('階段二')) return 'p2';
    if (s.includes('階段三')) return 'p3';
    return 'other';
  }

  function renderCustomCheckCard(item) {
    let checked = false;
    if (syncState.checklist && Object.prototype.hasOwnProperty.call(syncState.checklist, item.key)) {
      checked = !!syncState.checklist[item.key].checked;
    } else {
      try { checked = localStorage.getItem(item.key) === '1'; } catch (err) {}
    }
    const isConfirming = pendingDeleteChkId === item.id;
    return `
      <label class="check-item block bg-white rounded-2xl p-3.5 shadow-sm border border-stone-200 cursor-pointer">
        <input class="hidden" data-key="${escapeHtml(item.key)}" onchange="saveCheck(this)" type="checkbox" ${checked ? 'checked' : ''}/>
        <div class="flex items-start gap-3">
          <div class="check-box-ui w-5 h-5 rounded-md border-2 border-slate-300 flex items-center justify-center text-xs font-black shrink-0 mt-0.5">✓</div>
          <div class="flex-1 min-w-0">
            <div class="flex items-start justify-between gap-2">
              <div class="check-title text-sm font-black text-slate-900">${escapeHtml(item.title)}</div>
              <div class="flex items-center gap-1 shrink-0">
                <button type="button" onclick="event.preventDefault();event.stopPropagation();editCustomCheckItem('${escapeHtml(item.id)}')" class="text-[11px] text-slate-500 hover:text-[#1B365D] font-bold px-1.5 py-0.5 rounded bg-stone-100">編輯</button>
                <button type="button" onclick="event.preventDefault();event.stopPropagation();deleteCustomCheckItem('${escapeHtml(item.id)}')" class="text-[11px] ${isConfirming ? 'bg-rose-600 text-white rounded px-1.5 py-0.5' : 'text-slate-400 hover:text-rose-600 px-1.5 py-0.5'} font-bold">${isConfirming ? '再點確認' : '刪除'}</button>
              </div>
            </div>
            ${item.detail ? `<p class="text-xs text-slate-600 mt-1 leading-relaxed whitespace-pre-wrap break-words">${linkifyText(item.detail)}</p>` : ''}
            <div class="text-[10px] text-slate-400 mt-1.5">✨ 自訂｜${escapeHtml(item.author)}${item.updatedAt ? '・' + escapeHtml(formatShortTime(item.updatedAt)) : ''}</div>
          </div>
        </div>
      </label>
    `;
  }

  function renderCustomChecklist() {
    const buckets = { p1: [], p2: [], p3: [], other: [] };
    parseCustomChecklistItems().forEach(item => {
      buckets[resolvePhaseBucket(item.phase)].push(item);
    });
    const el1 = document.getElementById('custom-chk-phase-1');
    const el2 = document.getElementById('custom-chk-phase-2');
    const el3 = document.getElementById('custom-chk-phase-3');
    const elOther = document.getElementById('custom-chk-phase-other');
    const wrapOther = document.getElementById('custom-chk-phase-other-wrap');

    if (el1) el1.innerHTML = buckets.p1.map(renderCustomCheckCard).join('');
    if (el2) el2.innerHTML = buckets.p2.map(renderCustomCheckCard).join('');
    if (el3) el3.innerHTML = buckets.p3.map(renderCustomCheckCard).join('');
    if (elOther && wrapOther) {
      elOther.innerHTML = buckets.other.map(renderCustomCheckCard).join('');
      const hasOther = buckets.other.length > 0;
      wrapOther.classList.toggle('hidden', !hasOther);
      wrapOther.style.display = hasOther ? 'block' : 'none';
    }
  }

  function showCustomCheckMsg(msg) {
    const el = document.getElementById('custom-chk-msg');
    if (!el) return;
    if (msg) {
      el.textContent = msg;
      el.classList.remove('hidden');
      el.style.display = 'block';
    } else {
      el.textContent = '';
      el.classList.add('hidden');
      el.style.display = 'none';
    }
  }

  function toggleCustomCheckForm(forceOpen) {
    const form = document.getElementById('custom-chk-form');
    if (!form) return;
    const isHidden = form.classList.contains('hidden') || form.style.display === 'none';
    const willOpen = typeof forceOpen === 'boolean' ? forceOpen : isHidden;
    form.classList.toggle('hidden', !willOpen);
    form.style.display = willOpen ? 'block' : 'none';
    showCustomCheckMsg('');
    if (!willOpen) {
      resetCustomCheckForm();
    } else {
      prefillAuthorFields();
      try { form.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (err) {}
    }
  }

  function openCustomCheckForPhase(phaseName) {
    resetCustomCheckForm();
    const phaseEl = document.getElementById('custom-chk-phase');
    if (phaseEl && phaseName) phaseEl.value = phaseName;
    toggleCustomCheckForm(true);
    const vp = document.getElementById('slide-viewport');
    if (vp) vp.scrollTop = 0;
  }

  function resetCustomCheckForm() {
    const idEl = document.getElementById('custom-chk-edit-id');
    const keyEl = document.getElementById('custom-chk-edit-key');
    const titleEl = document.getElementById('custom-chk-title');
    const detailEl = document.getElementById('custom-chk-detail');
    const phaseEl = document.getElementById('custom-chk-phase');
    const headingEl = document.getElementById('custom-chk-form-title');
    const btnEl = document.getElementById('btn-submit-custom-chk');
    if (idEl) idEl.value = '';
    if (keyEl) keyEl.value = '';
    if (titleEl) titleEl.value = '';
    if (detailEl) detailEl.value = '';
    if (phaseEl) phaseEl.value = '階段一：行前3~4週';
    if (headingEl) headingEl.textContent = '✏️ 新增自訂檢核項目';
    if (btnEl) btnEl.textContent = '＋ 新增並同步至檢核表';
    showCustomCheckMsg('');
  }

  function editCustomCheckItem(id) {
    const item = parseCustomChecklistItems().find(x => x.id === id);
    if (!item) return;
    toggleCustomCheckForm(true);
    const idEl = document.getElementById('custom-chk-edit-id');
    const keyEl = document.getElementById('custom-chk-edit-key');
    const titleEl = document.getElementById('custom-chk-title');
    const detailEl = document.getElementById('custom-chk-detail');
    const phaseEl = document.getElementById('custom-chk-phase');
    const authorEl = document.getElementById('custom-chk-author');
    const headingEl = document.getElementById('custom-chk-form-title');
    const btnEl = document.getElementById('btn-submit-custom-chk');
    if (idEl) idEl.value = item.id;
    if (keyEl) keyEl.value = item.key;
    if (titleEl) titleEl.value = item.title;
    if (detailEl) detailEl.value = item.detail;
    if (phaseEl) phaseEl.value = item.phase;
    if (authorEl && item.author) authorEl.value = item.author;
    if (headingEl) headingEl.textContent = '✏️ 編輯自訂檢核項目';
    if (btnEl) btnEl.textContent = '💾 儲存修改並同步';
    const vp = document.getElementById('slide-viewport');
    if (vp) vp.scrollTop = 0;
  }

  async function submitCustomCheckItem() {
    const editId = (document.getElementById('custom-chk-edit-id')?.value || '').trim();
    const editKey = (document.getElementById('custom-chk-edit-key')?.value || '').trim();
    const phase = document.getElementById('custom-chk-phase')?.value || '階段一：行前3~4週';
    const author = (document.getElementById('custom-chk-author')?.value || '').trim() || getGasUser();
    const title = (document.getElementById('custom-chk-title')?.value || '').trim();
    const detail = (document.getElementById('custom-chk-detail')?.value || '').trim();
    if (!title) {
      showCustomCheckMsg('⚠️ 請先輸入檢核項目名稱');
      return;
    }

    const itemKey = editKey || ('chk_u_' + Date.now() + '_' + Math.floor(Math.random() * 1000));
    const content = JSON.stringify({ key: itemKey, phase, title, detail });

    if (editId) {
      syncState.notes = syncState.notes.filter(n => n.id !== editId);
    }
    const tempNote = {
      id: 'local_chk_' + Date.now(),
      category: CHECKLIST_NOTE_CAT,
      content,
      author,
      updatedAt: new Date().toISOString()
    };
    syncState.notes.unshift(tempNote);
    persistLocalCaches();
    renderCustomChecklist();
    toggleCustomCheckForm(false);

    if (editId && !editId.startsWith('local_')) {
      await postToCloud({ action: 'delete_note', id: editId });
    }
    await postToCloud({ action: 'add_note', category: CHECKLIST_NOTE_CAT, content, author });
  }

  async function deleteCustomCheckItem(id) {
    // 兩段式點擊確認，避免 LINE 內建瀏覽器封鎖 window.confirm() 導致無法刪除
    if (pendingDeleteChkId !== id) {
      pendingDeleteChkId = id;
      renderCustomChecklist();
      setTimeout(() => {
        if (pendingDeleteChkId === id) {
          pendingDeleteChkId = null;
          renderCustomChecklist();
        }
      }, 4000);
      return;
    }
    pendingDeleteChkId = null;
    syncState.notes = syncState.notes.filter(n => n.id !== id);
    persistLocalCaches();
    renderCustomChecklist();
    if (!id.startsWith('local_')) {
      await postToCloud({ action: 'delete_note', id });
    }
  }

  // 共用筆記渲染與操作
  function renderNotes() {
    const listEl = document.getElementById('notes-list');
    if (!listEl) return;
    const regularNotes = (syncState.notes || []).filter(n => n.category !== CHECKLIST_NOTE_CAT);
    if (!regularNotes.length) {
      listEl.innerHTML = '<div class="bg-white rounded-2xl p-5 text-center text-xs text-slate-400 border border-dashed border-stone-300">目前還沒有共用筆記，在上方輸入訂位代號或行程備忘吧！</div>';
      return;
    }
    listEl.innerHTML = regularNotes.map(n => `
      <div class="bg-white rounded-2xl p-3.5 shadow-sm border border-stone-200 space-y-1.5 text-xs">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-black text-[11px]">${escapeHtml(n.category || '其他')}</span>
            <span class="font-bold text-slate-700">${escapeHtml(n.author || '旅伴')}</span>
            <span class="text-[11px] text-slate-400">${escapeHtml(formatShortTime(n.updatedAt))}</span>
          </div>
          <button type="button" onclick="deleteNote('${escapeHtml(n.id)}')" class="text-[11px] text-slate-400 hover:text-rose-600 font-bold px-1.5 py-0.5">刪除</button>
        </div>
        <div class="text-slate-800 leading-relaxed whitespace-pre-wrap break-words">${linkifyText(n.content)}</div>
      </div>
    `).join('');
  }

  async function submitNote() {
    const contentEl = document.getElementById('note-content');
    const category = document.getElementById('note-category')?.value || '其他';
    const author = (document.getElementById('note-author')?.value || '').trim() || getGasUser();
    const content = (contentEl?.value || '').trim();
    if (!content) { alert('請先輸入筆記內容'); return; }

    const tempNote = {
      id: 'local_' + Date.now(),
      category,
      content,
      author,
      updatedAt: new Date().toISOString()
    };
    syncState.notes.unshift(tempNote);
    persistLocalCaches();
    renderNotes();
    contentEl.value = '';

    await postToCloud({ action: 'add_note', category, content, author });
  }

  async function deleteNote(id) {
    if (!confirm('確定要刪除這則筆記嗎？')) return;
    syncState.notes = syncState.notes.filter(n => n.id !== id);
    persistLocalCaches();
    renderNotes();
    await postToCloud({ action: 'delete_note', id });
  }

  // 旅遊記帳單渲染與操作
  function renderExpenses() {
    const listEl = document.getElementById('expenses-list');
    if (!listEl) return;
    const fx = getFxRate();
    let sumJpy = 0;
    let sumTwd = 0;
    const byPayer = {};

    syncState.expenses.forEach(item => {
      const amt = Number(item.amount) || 0;
      const isTwd = item.currency === 'TWD';
      if (isTwd) sumTwd += amt;
      else sumJpy += amt;
      const twdVal = isTwd ? amt : Math.round(amt * fx);
      const payer = item.payer || '旅伴';
      byPayer[payer] = (byPayer[payer] || 0) + twdVal;
    });

    const totalTwd = Math.round(sumTwd + sumJpy * fx);
    const elJpy = document.getElementById('exp-sum-jpy');
    const elTwd = document.getElementById('exp-sum-twd');
    const elAll = document.getElementById('exp-sum-all');
    if (elJpy) elJpy.textContent = '¥' + Math.round(sumJpy).toLocaleString();
    if (elTwd) elTwd.textContent = 'NT$' + Math.round(sumTwd).toLocaleString();
    if (elAll) elAll.textContent = 'NT$' + totalTwd.toLocaleString();

    const payerEl = document.getElementById('exp-payer-summary');
    if (payerEl) {
      const entries = Object.entries(byPayer);
      payerEl.innerHTML = entries.length
        ? entries.map(([name, val]) => `<span class="px-2 py-0.5 rounded-full bg-white/15 text-slate-100">${escapeHtml(name)} 先付約 NT$${val.toLocaleString()}</span>`).join('')
        : '<span class="text-slate-300">尚未有花費紀錄</span>';
    }

    if (!syncState.expenses.length) {
      listEl.innerHTML = '<div class="bg-white rounded-2xl p-5 text-center text-xs text-slate-400 border border-dashed border-stone-300">目前還沒有記帳明細，在上方記下第一筆九州花費吧！</div>';
      return;
    }

    listEl.innerHTML = syncState.expenses.map(item => {
      const amt = Number(item.amount) || 0;
      const isTwd = item.currency === 'TWD';
      const split = Math.max(1, Number(item.splitCount) || 1);
      const mainAmt = isTwd ? `NT$${Math.round(amt).toLocaleString()}` : `¥${Math.round(amt).toLocaleString()}`;
      const subAmt = isTwd ? '' : `約 NT$${Math.round(amt * fx).toLocaleString()}`;
      const splitInfo = split > 1 ? `｜每人 ${isTwd ? 'NT$' : '¥'}${Math.round(amt / split).toLocaleString()} (${split}人)` : '';
      return `
        <div class="bg-white rounded-2xl p-3.5 shadow-sm border border-stone-200 text-xs">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="px-2 py-0.5 rounded-full bg-stone-100 text-slate-700 font-bold text-[11px]">${escapeHtml(item.date || '行程')}</span>
                <strong class="text-slate-900 text-sm">${escapeHtml(item.title)}</strong>
              </div>
              <div class="text-[11px] text-slate-500 mt-1">
                付款：<strong>${escapeHtml(item.payer || '旅伴')}</strong>${escapeHtml(splitInfo)}${item.note ? '｜' + linkifyText(item.note) : ''}
              </div>
            </div>
            <div class="text-right shrink-0">
              <div class="font-black text-sm ${isTwd ? 'text-[#2D5A27]' : 'text-[#C84B31]'}">${mainAmt}</div>
              ${subAmt ? `<div class="text-[11px] text-slate-400">${subAmt}</div>` : ''}
              <button type="button" onclick="deleteExpense('${escapeHtml(item.id)}')" class="text-[11px] text-slate-400 hover:text-rose-600 font-bold mt-0.5">刪除</button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  async function submitExpense() {
    const date = document.getElementById('exp-date')?.value || '行前';
    const titleEl = document.getElementById('exp-title');
    const amountEl = document.getElementById('exp-amount');
    const currency = document.getElementById('exp-currency')?.value || 'JPY';
    const payer = (document.getElementById('exp-payer')?.value || '').trim() || getGasUser();
    const splitCount = Math.max(1, Number(document.getElementById('exp-split')?.value) || 1);
    const noteEl = document.getElementById('exp-note');

    const title = (titleEl?.value || '').trim();
    const amount = Number(amountEl?.value);
    const note = (noteEl?.value || '').trim();
    if (!title) { alert('請輸入花費品項'); return; }
    if (!amount || amount <= 0) { alert('請輸入大於 0 的金額'); return; }

    const tempItem = {
      id: 'local_' + Date.now(),
      date,
      title,
      amount,
      currency,
      payer,
      splitCount,
      note,
      updatedAt: new Date().toISOString()
    };
    syncState.expenses.unshift(tempItem);
    persistLocalCaches();
    renderExpenses();
    titleEl.value = '';
    amountEl.value = '';
    noteEl.value = '';

    await postToCloud({ action: 'add_expense', date, title, amount, currency, payer, splitCount, note });
  }

  async function deleteExpense(id) {
    if (!confirm('確定要刪除這筆花費紀錄嗎？')) return;
    syncState.expenses = syncState.expenses.filter(e => e.id !== id);
    persistLocalCaches();
    renderExpenses();
    await postToCloud({ action: 'delete_expense', id });
  }

  window.addEventListener('online', () => syncFromCloud(true));
