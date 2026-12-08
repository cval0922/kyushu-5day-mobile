/**
 * 九州 5 日手機旅遊手冊 — Google Apps Script 雲端同步後端
 * 功能：
 * 1. 行前檢核表勾選同步 (checklist 工作表)
 * 2. 共用筆記／備註 (notes 工作表)
 * 3. 旅遊記帳單 (expenses 工作表)
 *
 * 部署方式：
 * 1. 建立一份新的 Google 試算表。
 * 2. 點選上方選單「擴充功能」→「Apps Script」。
 * 3. 將本檔案全部程式碼貼入 Code.gs 並儲存。
 * 4. 點選右上方「部署」→「新增部署作業」→ 類型選「網頁應用程式」。
 *    - 執行身分：我
 *    - 誰可以存取：所有人
 * 5. 複製產生的網頁應用程式網址 (https://script.google.com/macros/s/.../exec)
 *    填入 index.html 的 DEFAULT_GAS_URL 或網頁中的「同步設定」。
 */

const SHEET_CHECKLIST = 'checklist';
const SHEET_NOTES = 'notes';
const SHEET_EXPENSES = 'expenses';

function ensureSheets_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  let chk = ss.getSheetByName(SHEET_CHECKLIST);
  if (!chk) {
    chk = ss.insertSheet(SHEET_CHECKLIST);
    chk.appendRow(['key', 'checked', 'updatedAt', 'updatedBy']);
    chk.setFrozenRows(1);
  }

  let notes = ss.getSheetByName(SHEET_NOTES);
  if (!notes) {
    notes = ss.insertSheet(SHEET_NOTES);
    notes.appendRow(['id', 'category', 'content', 'author', 'updatedAt']);
    notes.setFrozenRows(1);
  }

  let exp = ss.getSheetByName(SHEET_EXPENSES);
  if (!exp) {
    exp = ss.insertSheet(SHEET_EXPENSES);
    exp.appendRow(['id', 'date', 'title', 'amount', 'currency', 'payer', 'splitCount', 'note', 'updatedAt']);
    exp.setFrozenRows(1);
  }

  return { chk, notes, exp };
}

function readAllState_() {
  const { chk, notes, exp } = ensureSheets_();

  // 1. Checklist
  const checklist = {};
  const chkValues = chk.getDataRange().getValues();
  for (let i = 1; i < chkValues.length; i++) {
    const key = String(chkValues[i][0] || '').trim();
    if (!key) continue;
    checklist[key] = {
      checked: chkValues[i][1] === true || String(chkValues[i][1]) === '1' || String(chkValues[i][1]).toLowerCase() === 'true',
      updatedAt: String(chkValues[i][2] || ''),
      updatedBy: String(chkValues[i][3] || '')
    };
  }

  // 2. Notes
  const noteList = [];
  const noteValues = notes.getDataRange().getValues();
  for (let i = 1; i < noteValues.length; i++) {
    const id = String(noteValues[i][0] || '').trim();
    if (!id) continue;
    noteList.push({
      id: id,
      category: String(noteValues[i][1] || '其他'),
      content: String(noteValues[i][2] || ''),
      author: String(noteValues[i][3] || '旅伴'),
      updatedAt: String(noteValues[i][4] || '')
    });
  }
  noteList.reverse();

  // 3. Expenses
  const expenseList = [];
  const expValues = exp.getDataRange().getValues();
  for (let i = 1; i < expValues.length; i++) {
    const id = String(expValues[i][0] || '').trim();
    if (!id) continue;
    expenseList.push({
      id: id,
      date: String(expValues[i][1] || ''),
      title: String(expValues[i][2] || ''),
      amount: Number(expValues[i][3]) || 0,
      currency: String(expValues[i][4] || 'JPY'),
      payer: String(expValues[i][5] || '旅伴'),
      splitCount: Math.max(1, Number(expValues[i][6]) || 1),
      note: String(expValues[i][7] || ''),
      updatedAt: String(expValues[i][8] || '')
    });
  }
  expenseList.reverse();

  return {
    ok: true,
    checklist: checklist,
    notes: noteList,
    expenses: expenseList,
    serverTime: new Date().toISOString()
  };
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    return jsonOut_(readAllState_());
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const payload = JSON.parse(raw);
    const action = String(payload.action || '');
    const now = new Date().toISOString();
    const { chk, notes, exp } = ensureSheets_();

    if (action === 'toggle_check') {
      const key = String(payload.key || '').trim();
      if (!key) throw new Error('Missing checklist key');
      const checked = !!payload.checked;
      const updatedBy = String(payload.updatedBy || '旅伴').slice(0, 30);

      const values = chk.getDataRange().getValues();
      let foundRow = -1;
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][0]).trim() === key) {
          foundRow = i + 1;
          break;
        }
      }
      if (foundRow > 0) {
        chk.getRange(foundRow, 2, 1, 3).setValues([[checked ? '1' : '0', now, updatedBy]]);
      } else {
        chk.appendRow([key, checked ? '1' : '0', now, updatedBy]);
      }
    } else if (action === 'add_note') {
      const content = String(payload.content || '').trim();
      if (!content) throw new Error('Note content is empty');
      const id = 'n_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
      const category = String(payload.category || '行前準備').slice(0, 30);
      const author = String(payload.author || '旅伴').slice(0, 30);
      notes.appendRow([id, category, content.slice(0, 1000), author, now]);
    } else if (action === 'delete_note') {
      const id = String(payload.id || '').trim();
      deleteRowById_(notes, id);
    } else if (action === 'add_expense') {
      const title = String(payload.title || '').trim();
      const amount = Number(payload.amount);
      if (!title || isNaN(amount) || amount <= 0) throw new Error('Invalid expense title or amount');
      const id = 'e_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
      const date = String(payload.date || '').slice(0, 20);
      const currency = String(payload.currency || 'JPY') === 'TWD' ? 'TWD' : 'JPY';
      const payer = String(payload.payer || '旅伴').slice(0, 30);
      const splitCount = Math.max(1, Math.min(20, Number(payload.splitCount) || 1));
      const note = String(payload.note || '').slice(0, 200);
      exp.appendRow([id, date, title.slice(0, 100), amount, currency, payer, splitCount, note, now]);
    } else if (action === 'delete_expense') {
      const id = String(payload.id || '').trim();
      deleteRowById_(exp, id);
    } else {
      throw new Error('Unknown action: ' + action);
    }

    return jsonOut_(readAllState_());
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function deleteRowById_(sheet, id) {
  if (!id) return;
  const values = sheet.getDataRange().getValues();
  for (let i = values.length - 1; i >= 1; i--) {
    if (String(values[i][0]).trim() === id) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
}
