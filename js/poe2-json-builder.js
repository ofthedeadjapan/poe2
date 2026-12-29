// ==========================================================================
// PoE2 JSON Generator
// スプレッドシートからコピーしたTSVデータをJSONに変換する
// ==========================================================================

const COPY_BTN_DEFAULT_TEXT = '📋 変換してコピー';

const DOM = {
  inputArea: document.getElementById('inputArea'),
  outputJsonArea: document.getElementById('outputJsonArea'),
  errorMessage: document.getElementById('errorMessage'),
  warningMessage: document.getElementById('warningMessage'),
  processBtn: document.getElementById('processBtn'),
  resetBtn: document.getElementById('resetBtn')
};

let currentJson = null;
let copyTimer = null;

// ==========================================================================
// TSVパース
// ==========================================================================

/**
 * タブ区切りテキストを2次元配列に変換する。
 * スプレッドシートは、タブや改行を含むセルを "..." で囲んでコピーする（中の " は "" になる）。
 * そこで「" で始まり、対になる " の直後がタブ・改行・末尾」のセルだけを囲まれたセルとみなし、
 * それ以外の " は普通の文字として残す。
 */
function parseTSV(text) {
  const CELL = /"((?:[^"]|"")*)"(?=\t|\r|\n|$)|[^\t\r\n]*/y; // 囲まれたセル | そのままのセル
  const rows = [];
  let row = [], i = 0;

  while (i < text.length) {
    CELL.lastIndex = i;
    const match = CELL.exec(text);
    row.push(match[1] === undefined ? match[0] : match[1].replace(/""/g, '"'));
    i = CELL.lastIndex;

    if (text[i] === '\t') {
      i++;
      if (i === text.length) row.push(''); // 末尾がタブ＝最後のセルは空
    } else {
      i += text.startsWith('\r\n', i) ? 2 : 1;
      rows.push(row);
      row = [];
    }
  }
  if (row.length > 0) rows.push(row);

  return rows;
}

/**
 * セルの文字列値を、JSONに適した型（数値・真偽値・区切り配列・文字列）へ変換する。
 * 数値にするのは「10」「-3」「0.5」のような素直な10進表記だけ。「007」「+5」「1e3」「0x1F」
 * 「Infinity」のような文字列は、Number()に任せると意図しない値になるため文字列のまま残す。
 * セル先頭の改行は「1体目は空欄」という意味になるので残す（前後の空白と末尾の改行だけ落とす）。
 */
function formatValue(val) {
  if (val == null) return '';
  const str = val.replace(/^[^\S\r\n]+|\s+$/g, '');
  if (str === '') return '';

  if (str.includes('||')) {
    return str.split('||')
      .map(item => formatValue(item.trim()))
      .filter(item => item !== '');
  }

  const lower = str.toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false') return false;

  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (Number.isFinite(num)) return num;
  }

  return str;
}

// ==========================================================================
// データ変換処理
// ==========================================================================

/**
 * ヘッダー行を検証し、正規化されたヘッダー配列とID列のインデックスを返す。
 */
function parseHeaders(headerRow) {
  const headers = headerRow.map(h => h ? h.trim() : '');

  const duplicates = headers.filter((h, i) => h && headers.indexOf(h) !== i);
  if (duplicates.length > 0) {
    throw new Error('⚠ 列名が重複しています: ' + [...new Set(duplicates)].join(', '));
  }

  const idIndex = headers.findIndex(h => h.toLowerCase() === 'id');
  if (idIndex === -1) {
    throw new Error('ID列が見つかりません。');
  }

  return { headers, idIndex };
}

/**
 * データ行からオブジェクトの配列を組み立てる。
 * validRows は { cells: セルの配列, no: 見出しを1行目とした行番号 } の配列（先頭が見出し行）。
 * IDが空の行はスキップして、その行番号を skippedRows に集めて返す（呼び出し側が警告を出す）。
 * IDの重複はエラーにする。
 */
function buildDataList(validRows, headers, idIndex) {
  const dataList = [];
  const skippedRows = [];
  const seenIds = new Set();
  const headerLen = headers.length;

  for (let i = 1; i < validRows.length; i++) {
    const { cells: row, no } = validRows[i];
    const rawId = row[idIndex];
    if (rawId == null || rawId.trim() === '') {
      skippedRows.push(no);
      continue;
    }

    const idValue = rawId.trim().toLowerCase();
    if (seenIds.has(idValue)) {
      throw new Error(`⚠ IDが重複しています: ${idValue}`);
    }
    seenIds.add(idValue);

    const obj = {};
    for (let j = 0; j < headerLen; j++) {
      const h = headers[j];
      if (!h) continue;
      // 見出しが "ID" など大文字でも、出力JSONのキーは小文字の id に統一する（各ページは item.id を参照するため）
      obj[j === idIndex ? 'id' : h] = (j === idIndex) ? idValue : formatValue(row[j]);
    }
    dataList.push(obj);
  }

  return { dataList, skippedRows };
}

// IDが空のため無視した行の警告文。行数が多い場合は、先頭の一部だけを並べる
const MAX_SKIPPED_ROWS_SHOWN = 20;

function formatSkippedRowsWarning(skippedRows) {
  const shown = skippedRows.slice(0, MAX_SKIPPED_ROWS_SHOWN).join(', ');
  const rest = skippedRows.length - MAX_SKIPPED_ROWS_SHOWN;
  return `⚠ IDが空のため無視した行: ${shown}${rest > 0 ? ` …他${rest}行` : ''}（見出しを1行目とした行番号）`;
}

function processData() {
  resetUI();
  try {
    const text = DOM.inputArea.value;
    if (!text.trim()) throw new Error('データが入力されていません');

    const rawData = parseTSV(text);
    // 空行を除く。警告で「何行目か」を示せるよう、見出し行を1行目とした行番号（no）を付けておく
    const isNotBlank = row => row.some(cell => cell && cell.trim() !== '');
    const headerPos = rawData.findIndex(isNotBlank);
    const validRows = rawData
      .map((cells, i) => ({ cells, no: i - headerPos + 1 }))
      .filter(row => row.no >= 1 && isNotBlank(row.cells));
    if (validRows.length < 2) throw new Error('有効なデータが存在しない、またはヘッダーしかありません');

    const { headers, idIndex } = parseHeaders(validRows[0].cells);
    const { dataList, skippedRows } = buildDataList(validRows, headers, idIndex);

    currentJson = dataList;
    DOM.outputJsonArea.value = JSON.stringify(currentJson, null, 2);
    if (skippedRows.length > 0) DOM.warningMessage.textContent = formatSkippedRowsWarning(skippedRows);
  } catch (e) {
    DOM.errorMessage.textContent = e.message;
  }
}

// ==========================================================================
// コピー・リセット
// ==========================================================================

function setCopyButtonState(stateClass, text) {
  const btn = DOM.processBtn;
  btn.textContent = text;
  btn.classList.remove('is-success', 'is-error');
  if (stateClass) btn.classList.add(stateClass);
}

async function copyJSON() {
  if (!currentJson) return;

  if (copyTimer) clearTimeout(copyTimer);

  try {
    if (!navigator.clipboard || !window.isSecureContext) {
      throw new Error('Clipboard API not available');
    }
    await navigator.clipboard.writeText(DOM.outputJsonArea.value);
    setCopyButtonState('is-success', '✅ コピーしました');
  } catch (e) {
    DOM.outputJsonArea.select();
    setCopyButtonState('is-error', '⚠ Ctrl+Cでコピーしてください');
  }

  copyTimer = setTimeout(() => setCopyButtonState(null, COPY_BTN_DEFAULT_TEXT), 2000);
}

/**
 * 変換とコピーをまとめて実行する。
 * 変換に失敗した場合はcurrentJsonがnullのままなので、
 * copyJSON()側の`if (!currentJson) return;`により後続のコピー処理は走らない。
 */
async function processAndCopy() {
  processData();
  await copyJSON();
}

function resetUI() {
  DOM.errorMessage.textContent = '';
  DOM.warningMessage.textContent = '';
  DOM.outputJsonArea.value = '';
  currentJson = null;
}

function resetForm() {
  DOM.inputArea.value = '';
  resetUI();
}

// ==========================================================================
// 初期化
// ==========================================================================

function setupEventListeners() {
  DOM.inputArea.addEventListener('input', () => {
    DOM.errorMessage.textContent = '';
    DOM.warningMessage.textContent = '';
  });
  DOM.processBtn.addEventListener('click', processAndCopy);
  DOM.resetBtn.addEventListener('click', resetForm);
}

setupEventListeners();
