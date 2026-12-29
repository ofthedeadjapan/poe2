import {
  RESIST_TYPES,
  StorageService,
  initImageServices,
  COMMON_CLICK_ACTIONS,
  setupClickEvents,
  renderMultiLineCell,
  buildResistGrid,
  parseResists,
  getResistIconPath,
  createFormatController,
  escapeHTML,
  formatMultilineHTML,
  splitLines,
  loadVersionedState,
  renderErrorBox,
  createLanguageContainer,
  setupStorageSync,
  setupImagePreviewEvents,
  fetchWithTimeout,
  describeLoadError,
} from './common.js';

// ==========================================
// 1. 定数・定義 (Constants & Definitions)
// ==========================================

const STORAGE_VERSION = 2;

const STORAGE_KEYS = {
  USER_STATE: 'poe2:userState'
};

// マークの定義。表の行ボタン・絞り込み欄・保存データの検証は、すべてここを元に作られる（マークの追加は1行でよい）。
// ・key（skull など）は保存データ(localStorage)にそのまま使われる。消したり名前を変えたりすると、
//   保存済みのマークが読み込み時に捨てられるため、変更しない。追加は末尾に足す（表示順が変わらない）
// ・label は、絞り込み欄と表の行ボタンのツールチップに使う
// ・個数は5個程度までを目安にする（アイコンの見分けやすさ・操作しやすさ）。マーク列は2列のグリッドで、
//   4個を超えると行の高さが増えるため、それ以上に増やす場合は「＋」ボタンで選ぶ方式への変更を検討する
const MARK_DEFINITIONS = {
  skull: { icon: '💀', label: '避けたいマップ' },
  favorite: { icon: '⭐', label: '好みのマップ' }
};

const DUMMY_RESISTS = new Set([
  'ArmourWeak',
  'EvasionWeak',
  'ChaosWeak'
]);

// ローマ字入力の「まだ確定していない末尾」を曖昧マッチさせるための変換テーブル。
// 例えば「らくえん」を"rakue"まで入力した時点では、末尾の"e"はまだひらがなに
// 変換されずローマ字のまま残る。この末尾の子音（＋拗音用の半母音）を、
// 変換され得るひらがな候補の文字クラスに置き換えることで、
// 入力確定を待たずに検索結果へ反映できるようにする（下のcreateRegex()で使用）。
// キー: ローマ字の子音や拗音表記（k, ky, sh 等） / 値: マッチしうるひらがなの文字クラス
const ROMAJI_TO_KANA_REGEX = {
  'a': '[あぁ]', 'i': '[いぃ]', 'u': '[うぅ]', 'e': '[えぇ]', 'o': '[おぉ]',
  'k': '[かきくけこきゃきゅきょっ]', 'ky': '[きゃきゅきょっ]',
  's': '[さしすせそしゃしゅしょっ]', 'sh': '[しゃしゅしょしっ]', 'sy': '[しゃしゅしょっ]',
  't': '[たちつてとちゃちゅちょっ]', 'c': '[かきくけこさしすせそちゃちゅちょっ]', 'ch': '[ちゃちゅちょちっ]', 'ty': '[ちゃちゅちょっ]', 'cy': '[ちゃちゅちょっ]',
  'ts': '[つっ]', 'n': '[なにぬねのんにゃにゅにょっ]', 'ny': '[にゃにゅにょっ]',
  'h': '[はひふへほひゃひゅひょっ]', 'hy': '[ひゃひゅひょっ]',
  'f': '[ふぁふぃふふぇふぉっ]', 'fy': '[ふゃふゅふょっ]',
  'm': '[まみむめもみゃみゅみょっ]', 'my': '[みゃみゅみょっ]',
  'y': '[やゆよゃゅょっ]',
  'r': '[らりるれろりゃりゅりょっ]', 'ry': '[りゃりゅりょっ]',
  'w': '[わうをんっ]',
  'g': '[がぎぐげごぎゃぎゅぎょっ]', 'gy': '[ぎゃぎゅぎょっ]',
  'z': '[ざじずぜぞじゃじゅじょっ]', 'j': '[じゃじゅじょじっ]', 'zy': '[じゃじゅじょっ]', 'jy': '[じゃじゅじょっ]',
  'd': '[だぢづでどっ]', 'dy': '[ぢゃぢゅぢょっ]',
  'b': '[ばびぶべぼびゃびゅびょっ]', 'by': '[びゃびゅびょっ]',
  'p': '[ぱぴぷぺぽぴゃぴゅぴょっ]', 'py': '[ぴゃぴゅぴょっ]',
  'v': '[ゔぁゔぃゔゔぇゔぉっ]', 'vy': '[ゔゃゔゅゔょっ]',
  'q': '[くぁくぃくくぇくぉっ]', 'x': '[ぁぃぅぇぉっゃゅょ]', 'l': '[ぁぃぅぇぉっゃゅょ]'
};

const JA_COLLATOR = new Intl.Collator('ja', { numeric: true });
const EN_COLLATOR = new Intl.Collator('en', { numeric: true });

// 複数箇所で参照されるデータのフィールド名（タイポ検出・変更時の一括修正のために集約）
const FIELDS = {
  ACT: '元ボスアクト',
  AREA_JA: '元ボスエリア日',
  AREA_EN: '元ボスエリア英',
  RESIST: '耐性アイコン',
  KANA: 'よみがな',
  MAP_EN: 'マップ英'
};

// --- 列定義用ファクトリ関数 ---
const textCol = (id, defaultVisible = true, isSearchable = true) => ({
  id, className: 'text-multiline', label: id, defaultVisible, isSearchable, type: 'text'
});
const textMultilineCol = (id, defaultVisible = true, isSearchable = true) => ({
  id, className: 'text-multiline', label: id, defaultVisible, isSearchable, type: 'textMultiline'
});
const interleavedCol = (id, keys, isSearchable = true) => ({
  id, className: 'text-normal', label: id, defaultVisible: true, isSearchable, type: 'interleaved', keys
});
const interleavedMultilineCol = (id, keys, isSearchable = true) => ({
  id, className: 'text-normal', label: id, defaultVisible: true, isSearchable, type: 'interleavedMultiline', keys,
  searchKeys: keys.slice(0, 2) // keys[2]以降（bossimageなど）は画像ファイル名で画面に表示されないため、検索対象にしない
});
const resistCol = () => ({
  id: FIELDS.RESIST, className: 'resist-icon', label: FIELDS.RESIST, defaultVisible: true, isSearchable: false, type: 'resistIcon'
});
const actAreaCol = () => ({
  id: '元ボスアクト/エリア', className: 'text-normal', label: '元ボスアクト/エリア', defaultVisible: true, isSearchable: true, type: 'actArea',
  searchKeys: [FIELDS.ACT, FIELDS.AREA_JA, FIELDS.AREA_EN]
});
const markCol = () => ({
  id: 'マーク', className: 'mark', label: 'マーク', defaultVisible: true, isSearchable: false, type: 'mark'
});

const bilingualKeys = base => [`${base}日`, `${base}英`];

const COLUMN_DEFINITIONS = [
  { ...interleavedCol('マップ', bilingualKeys('マップ')), sticky: true }, // 横スクロールする幅では左に固定
  interleavedMultilineCol('ボス', [...bilingualKeys('ボス'), 'bossimage']),
  resistCol(),
  actAreaCol(),
  interleavedMultilineCol('元ボス', bilingualKeys('元ボス名')),
  textCol('元ボス特徴'),
  textMultilineCol('メモ'),
  markCol()
];

// 各列がこれより狭くなると本文が1文字ずつ縦に並んで読みにくくなる下限値(px)。
// 耐性アイコンだけは.resist-gridの実寸（26px×6+gap4px×5=176px）+セルpadding24px
// =200pxが構造上の下限なのでそれに合わせている。他の値はまず読める目安として
// 置いた初期値。実データを見ながら微調整してよい
const MIN_COLUMN_WIDTHS = {
  'マップ': 100,
  'ボス': 110,
  '耐性アイコン': 200,
  '元ボスアクト/エリア': 90,
  '元ボス': 110,
  '元ボス特徴': 140,
  'メモ': 140,
};

const createSorter = (key, collator, isDesc = false) => (a, b) => {
  const valA = String(a.data[key] || '').trim();
  const valB = String(b.data[key] || '').trim();
  const cmp = isDesc ? collator.compare(valB, valA) : collator.compare(valA, valB);
  return cmp || (a.cache.defaultOrder - b.cache.defaultOrder);
};

const SORTERS = {
  'default': (a, b) => a.cache.defaultOrder - b.cache.defaultOrder,
  'kana-asc': createSorter(FIELDS.KANA, JA_COLLATOR, false),
  'kana-desc': createSorter(FIELDS.KANA, JA_COLLATOR, true),
  'eng-asc': createSorter(FIELDS.MAP_EN, EN_COLLATOR, false),
  'eng-desc': createSorter(FIELDS.MAP_EN, EN_COLLATOR, true)
};

// ==========================================
// 2. ユーティリティ (Utilities & Helpers)
// ==========================================

function normalizeText(str) {
  if (!str) return '';
  return String(str).normalize('NFKC').replace(/[\u30a1-\u30f6]/g, m => String.fromCharCode(m.charCodeAt(0) - 0x60)).toLowerCase();
}

function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function createCell(className = '') {
  const td = document.createElement('td');
  if (className) td.className = className;
  return td;
}

// 「1章 古い集落」「Act 1 Old Village」の形にする。表示と検索で同じ文字列を使う
function formatActArea(data) {
  const act = String(data[FIELDS.ACT] || '').trim();
  const actNum = act.replace(/[０-９]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0));
  const areaJa = String(data[FIELDS.AREA_JA] || '').trim();
  const areaEn = String(data[FIELDS.AREA_EN] || '').trim();

  return {
    ja: [act && `${act}章`, areaJa].filter(Boolean).join(' '),
    en: [actNum && `Act ${actNum}`, areaEn].filter(Boolean).join(' ')
  };
}

// ==========================================
// 3. ストレージ・状態管理 (Storage & State)
// ==========================================

const AppState = {
  data: { items: [], itemMap: new Map(), loaded: false },
  filters: { text: '', resists: new Set(), marks: new Set() },
  stats: { visibleCount: 0, hasVisibleColumn: true },
  user: null
};

const DataStore = {
  setItems(items) {
    AppState.data.items = items;
    AppState.data.itemMap = new Map(items.map(item => [item.id, item]));
    AppState.data.loaded = true;
  },
  getById(id) {
    return AppState.data.itemMap.get(id);
  }
};

const ViewStore = {
  groups: new Map(), // マップID → そのマップの tbody
  columns: new Map(),
  headers: new Map(),
  columnMenuItems: new Map(),
  sortItems: new Map(),
  resistFilters: new Map(),
  markFilters: new Map()
};

const UserStateService = {
  createDefaultColumns() {
    return Object.fromEntries(COLUMN_DEFINITIONS.map(col => [col.id, col.defaultVisible]));
  },
  normalizeColumns(savedColumns = {}) {
    savedColumns ??= {}; // 保存データのcolumnsがnullの場合に備えたガード（デフォルト引数はundefinedにしか効かないため）
    const defaults = this.createDefaultColumns();
    return Object.fromEntries(
      Object.keys(defaults).map(key => [key, savedColumns[key] ?? defaults[key]])
    );
  },
  load() {
    const saved = loadVersionedState(STORAGE_KEYS.USER_STATE, STORAGE_VERSION, () => ({
      marks: {},
      columns: this.createDefaultColumns(),
      format: 'ja-en',
      sort: 'default'
    }));

    return {
      version: STORAGE_VERSION,
      marks: this.validateMarks(saved.marks),
      columns: this.normalizeColumns(saved.columns),
      format: typeof saved.format === 'string' ? saved.format : 'ja-en',
      sort: Object.hasOwn(SORTERS, saved.sort) ? saved.sort : 'default'
    };
  },
  validateMarks(rawMarks = {}) {
    rawMarks ??= {}; // 保存データのmarksがnullの場合に備えたガード（デフォルト引数はundefinedにしか効かないため）
    const validMarkKeys = new Set(Object.keys(MARK_DEFINITIONS));
    const validated = {};
    for (const [id, marks] of Object.entries(rawMarks)) {
      if (!Array.isArray(marks)) continue;
      const filtered = marks.filter(mark => validMarkKeys.has(mark));
      if (filtered.length > 0) validated[id] = filtered;
    }
    return validated;
  },
  save() {
    StorageService.save(STORAGE_KEYS.USER_STATE, AppState.user);
  }
}

// ==========================================
// 4. サービス・ロジック (Services & Processors)
// ==========================================

const ItemFactory = {
  createSearchIndex(item, searchIndexKeys) {
    const { ja, en } = formatActArea(item); // 画面に出る「1章」「Act 1」でも検索できるようにする
    return [...searchIndexKeys.map(k => item[k]), ja, en].map(v => normalizeText(v)).filter(Boolean).join('\t');
  },
  // 絞り込みのキー（data-resist）は 'Fire' / 'FireWeak' / 'FireStrong' の形。アイコン表示と同じ判定で作る
  createResistIndex(item) {
    const suffixes = { normal: '', weak: 'Weak', strong: 'Strong' };
    return new Set(splitLines(item[FIELDS.RESIST]).flatMap(line =>
      parseResists(line).map(({ type, strength }) => type + suffixes[strength])
    ));
  },
  createEnhancedItem(item, idx, searchIndexKeys) {
    return {
      id: item.id,
      data: { ...item },
      user: { marks: new Set(AppState.user.marks[item.id] || []) },
      cache: {
        defaultOrder: idx,
        searchIndex: this.createSearchIndex(item, searchIndexKeys),
        resistIndex: this.createResistIndex(item),
        kanaIndex: normalizeText(item[FIELDS.KANA])
      },
      view: { visible: true, lastVisible: undefined }
    };
  },
  buildItems(rawData) {
    const searchIndexKeys = COLUMN_DEFINITIONS
      .filter(d => d.isSearchable)
      .flatMap(d => d.searchKeys || d.keys || [d.id]);
    return rawData.map((item, idx) => this.createEnhancedItem(item, idx, searchIndexKeys));
  }
};

const SearchService = {
  /**
   * 検索キーワードを、IME入力途中の状態でもマッチできる正規表現に変換する。
   * wanakanaでひらがな変換した結果、末尾に変換しきれないローマ字が残っていたら、
   * その部分だけROMAJI_TO_KANA_REGEXの文字クラスに置き換えて「まだ確定していない
   * 1文字」を曖昧マッチさせる。変換や正規表現の構築に失敗した場合はnullを返し、
   * 呼び出し側（match()）で通常の部分一致検索にフォールバックする。
   */
  createRegex(rawKeyword) {
    if (!rawKeyword || typeof wanakana === 'undefined') return null;
    if (/([a-mop-z])\1{2,}/i.test(rawKeyword) || /n{4,}/i.test(rawKeyword)) return null;

    let hiraConverted = wanakana.toHiragana(rawKeyword, { IMEMode: true }).replace(/([a-z])\1+/gi, 'っ$1');
    const tailMatch = hiraConverted.match(/([a-z]+)$/i);

    try {
      if (tailMatch) {
        const tailAlpha = tailMatch[1].toLowerCase();
        const prefix = escapeRegExp(hiraConverted.slice(0, -tailAlpha.length));
        const regexSuffix = ROMAJI_TO_KANA_REGEX[tailAlpha];
        return new RegExp(prefix + (regexSuffix !== undefined ? regexSuffix : escapeRegExp(tailAlpha)));
      }
      return new RegExp(escapeRegExp(hiraConverted));
    } catch (e) { return null; }
  },
  match(item, ctx) {
    if (!ctx.rawKeyword) return true;
    const isRawMatch = (ctx.needsRegex && ctx.searchRegex)
      ? ctx.searchRegex.test(item.cache.searchIndex) || item.cache.searchIndex.includes(ctx.rawKeyword)
      : item.cache.searchIndex.includes(ctx.rawKeyword);
    let isKanaMatch = false;
    if (item.cache.kanaIndex) {
      isKanaMatch = ctx.needsRegex && ctx.searchRegex
        ? ctx.searchRegex.test(item.cache.kanaIndex)
        : item.cache.kanaIndex.includes(ctx.rawKeyword);
    }
    return isRawMatch || isKanaMatch;
  }
};

const FilterService = {
  apply() {
    const ctx = this.getFilterContext();
    AppState.stats.visibleCount = 0;
    AppState.stats.hasVisibleColumn = ctx.hasVisibleColumn;

    AppState.data.items.forEach(item => {
      item.view.visible = this.matchesFilter(item, ctx);
      if (item.view.visible) AppState.stats.visibleCount++;
    });
  },
  getFilterContext() {
    const rawKeyword = AppState.filters.text;
    const needsRegex = /[a-z]/i.test(rawKeyword);
    return {
      hasVisibleColumn: Object.values(AppState.user.columns).some(v => v),
      activeResists: Array.from(AppState.filters.resists),
      activeMarks: Array.from(AppState.filters.marks),
      rawKeyword, needsRegex,
      searchRegex: needsRegex ? SearchService.createRegex(rawKeyword) : null
    };
  },
  matchesFilter(item, ctx) {
    return ctx.hasVisibleColumn &&
      // 選んだマークのどれか1つでも付いていればよい（マークが増えても使いやすいよう「全部付いている」は求めない）
      (ctx.activeMarks.length === 0 || ctx.activeMarks.some(m => item.user.marks.has(m))) &&
      ctx.activeResists.every(r => item.cache.resistIndex.has(r)) &&
      SearchService.match(item, ctx);
  }
};

const RenderCoordinator = {
  refreshAll() {
    FilterService.apply();
    TableRenderer.updateTableState();
    FooterRenderer.updateFooter();
  },
  refreshColumns() {
    ColumnRenderer.updateButtonUI();
    COLUMN_DEFINITIONS.forEach(def => {
      ColumnRenderer.updateColumnVisibility(def.id, AppState.user.columns[def.id]);
    });
    TableRenderer.applyColumnWidths();
    this.refreshAll();
  },
  refreshFilters() {
    FilterUIRenderer.updateResistUI();
    FilterUIRenderer.updateMarkUI();
    this.refreshAll();
  },
  refreshSort() {
    TableRenderer.reorderRows();
    TableRenderer.updateTableState();
  }
};

// ==========================================
// 5. DOM・UIレンダリング (DOM, Views & Renderers)
// ==========================================

const DOM = {
  initCache() {
    const map = {
      searchInput: 'searchInput', searchCounter: 'search-counter',
      resistGrid: 'resist-grid', markGrid: 'mark-grid', btnClearMarks: 'btn-clear-marks',
      btnSortText: 'btn-sort-text', btnColumnText: 'btn-column-text',
      btnFormatText: 'btn-format-text', table: 'endgame-maps-table', messageBody: 'endgame-maps-table-message',
      loadingRow: 'loading-row', loadingCell: 'loading-cell',
      noResultRow: 'no-result-row', noResultCell: 'no-result-cell',
      msgEmptyData: 'msg-empty-data', msgNoColumn: 'msg-no-column', msgNoMatch: 'msg-no-match',
      fatalErrorMessage: 'fatal-error-message'
    };
    Object.entries(map).forEach(([prop, id]) => { this[prop] = document.getElementById(id); });
  },
  showFatalError(message) {
    const lines = Array.isArray(message) ? message : [message];
    renderErrorBox(this.fatalErrorMessage, lines);
    // データを読み込めなかった時、検索欄は無効のまま、案内文だけ「読み込み中...」から変える
    if (this.searchInput) this.searchInput.placeholder = '読み込みに失敗しました';
  }
};

const UIFactory = {
  createMenuItem({ dataset = {}, text, checked = false }) {
    const div = document.createElement('div');
    div.className = `dropdown-item${checked ? ' is-checked' : ''}`;
    Object.assign(div.dataset, dataset);
    div.innerHTML = `<span class="checkmark">✔</span>${text}`;
    return div;
  },
  createFilterButton({ dataset = {}, title = '', iconType = 'text', iconValue = '', isDummy = false }) {
    const wrapper = document.createElement('div');
    wrapper.className = isDummy ? 'icon-dummy' : 'icon-wrapper';
    Object.assign(wrapper.dataset, dataset);
    wrapper.title = title;
    if (isDummy) { wrapper.textContent = '-'; return wrapper; }
    wrapper.setAttribute('aria-pressed', 'false');
    wrapper.innerHTML = `
      ${iconType === 'image' ? `<img src="${iconValue}" class="icon-filter" alt="${title}">` : `<span class="icon-filter">${iconValue}</span>`}
      <div class="badge-check">✔</div>
    `;
    return wrapper;
  }
};

function setupDynamicUI() {
  buildTableHeader();
  buildColumnMenu();
  buildResistFilter();
  buildMarkFilter();
  document.querySelectorAll('[data-sort]').forEach(el => { ViewStore.sortItems.set(el.dataset.sort, el); });
}

function buildTableHeader() {
  const headerRow = document.getElementById('endgame-maps-table-head-row');
  COLUMN_DEFINITIONS.forEach(def => {
    const th = document.createElement('th');
    th.className = `col-${def.className}`;
    if (def.sticky) th.classList.add('is-sticky-col');
    th.textContent = def.label;
    headerRow.append(th);
    ViewStore.headers.set(def.id, th);
  });
}

function buildColumnMenu() {
  const colDropdown = document.getElementById('column-dropdown-content');
  COLUMN_DEFINITIONS.forEach(def => {
    const item = UIFactory.createMenuItem({
      dataset: { click: 'toggleColumn', column: def.id },
      text: def.label,
      checked: AppState.user.columns[def.id]
    });
    colDropdown.append(item);
    ViewStore.columnMenuItems.set(def.id, item);
  });
}

function buildResistFilter() {
  const suffixes = ['Weak', '', 'Strong'];
  const fragment = document.createDocumentFragment();
  suffixes.forEach(suffix => {
    RESIST_TYPES.forEach(type => {
      const key = `${type}${suffix}`;
      const btn = UIFactory.createFilterButton({
        dataset: { click: 'toggleResist', resist: key },
        title: key,
        iconType: 'image',
        iconValue: getResistIconPath(type, suffix || 'normal'),
        isDummy: DUMMY_RESISTS.has(key)
      });
      fragment.append(btn);
      if (!DUMMY_RESISTS.has(key)) ViewStore.resistFilters.set(key, btn);
    });
  });
  DOM.resistGrid.append(fragment);
}

function buildMarkFilter() {
  Object.entries(MARK_DEFINITIONS).forEach(([key, def]) => {
    const btn = UIFactory.createFilterButton({
      dataset: { click: 'toggleMark', mark: key },
      title: def.label,
      iconType: 'text',
      iconValue: def.icon
    });
    DOM.markGrid.append(btn);
    ViewStore.markFilters.set(key, btn);
  });
}

// メモ欄専用: 次の2パターンをリンクに変換するための正規表現（1回のマッチで両対応）。
// 1) "[表示文字](URL)"         → 「表示文字」というテキストのリンクになる（表示文字を自由に指定可）
//    例: "[動画](https://www.twitch.tv/videos/2852378489)" → 「動画」というリンク
// 2) "[]"で囲まない生のURL単体 → URLそのものをテキストにしたリンクになる（自動リンク化）
//    例: "https://www.twitch.tv/videos/2852378489" → そのURL文字列自体がリンクになる
//    生のURLはASCIIのURL文字だけが対象。直後の日本語・全角記号・引用符や、末尾の「.」「,」などは含めない
const MEMO_LINK_REGEX = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[A-Za-z0-9\-._~:/?#@!$&*+,;=%]*[A-Za-z0-9\-_~/#@$&*+=%])/g;

// メモ欄のテキストをHTML化する。common.js の formatMultilineHTML() (改行→<br>変換のみ) に
// 上記2パターンのリンク変換を加えたもの。メモ欄専用で、他の列では使用しない。
function formatMemoHTML(value) {
  if (value == null) return '';
  const text = String(value).trim();
  if (!text) return '';
  // リンクの検出は生テキストに対して行い、リンク部分とそれ以外を別々にエスケープする
  // （先にエスケープすると &quot; などがURLに混ざってしまうため）
  let html = '';
  let last = 0;
  for (const m of text.matchAll(MEMO_LINK_REGEX)) {
    const [whole, label, bracketUrl, rawUrl] = m;
    const url = bracketUrl || rawUrl;
    html += escapeHTML(text.slice(last, m.index));
    html += `<a href="${escapeHTML(url)}" class="memo-link" target="_blank" rel="noopener noreferrer">${escapeHTML(label || rawUrl)}</a>`;
    last = m.index + whole.length;
  }
  html += escapeHTML(text.slice(last));
  return html.replace(/\n/g, '<br>');
}

// --- CELL_RENDERERS (独立したセル描画ロジック群) ---
const CELL_RENDERERS = {
  text: {
    getLineCount(item, def) { return 1; },
    render(td, item, def) {
      td.innerHTML = formatMultilineHTML(item.data[def.id], '');
    }
  },
  textMultiline: {
    getLineCount(item, def) { return 1; },
    render(td, item, def) {
      td.innerHTML = formatMemoHTML(item.data[def.id]);
    }
  },
  interleaved: {
    getLineCount(item, def) { return 1; },
    render(td, item, def) {
      const jaText = String(item.data[def.keys[0]] || '').trim();
      const enText = String(item.data[def.keys[1]] || '').trim();
      if (!jaText && !enText) {
        td.textContent = '-';
        return;
      }
      td.append(createLanguageContainer(jaText, enText));
    }
  },
  interleavedMultiline: {
    perLine: true, // ボス1体ごとに行を分ける
    getLineCount(item, def) {
      let max = 1;
      def.keys.forEach(k => {
        max = Math.max(max, splitLines(item.data[k]).length);
      });
      return max;
    },
    render(td, item, def, { line, rowCount }) {
      const jaLines = splitLines(item.data[def.keys[0]]);
      const enLines = splitLines(item.data[def.keys[1]]);
      const imgLines = def.keys[2] ? splitLines(item.data[def.keys[2]]) : [];

      const isAllEmpty = jaLines.every(l => !l) && enLines.every(l => !l);
      if (isAllEmpty && rowCount === 1) {
        td.textContent = '-';
        return;
      }

      renderMultiLineCell(td, 1, itemWrapper => {
        const jaText = jaLines[line] || '';
        const enText = enLines[line] || '';
        const imgSrc = imgLines[line] || '';

        if (!jaText && !enText) {
          itemWrapper.innerHTML = '<span class="text-muted">-</span>';
          return;
        }
        itemWrapper.append(createLanguageContainer(jaText, enText, imgSrc));
      });
    }
  },
  resistIcon: {
    perLine: true,
    getLineCount(item, def) {
      return splitLines(item.data[FIELDS.RESIST]).length || 1;
    },
    render(td, item, def, { line, rowCount }) {
      const resistLines = splitLines(item.data[FIELDS.RESIST]);
      if (resistLines.length === 0 && rowCount === 1) {
        td.textContent = '-';
        return;
      }

      renderMultiLineCell(td, 1, itemWrapper => {
        const resistText = resistLines[line] || '';
        if (!resistText) {
          itemWrapper.innerHTML = '<span class="text-muted">-</span>';
          return;
        }
        itemWrapper.append(buildResistGrid(resistText));
      });
    }
  },
  actArea: {
    getLineCount(item, def) {
      return 1;
    },
    render(td, item, def) {
      const { ja, en } = formatActArea(item.data);
      if (!ja && !en) {
        td.textContent = '-';
        return;
      }

      td.append(createLanguageContainer(ja, en));
    }
  },
  mark: {
    getLineCount(item, def) { return 1; },
    render(td, item, def) {
      // 2列のグリッドに並べる（CSS: .mark-grid）。マークが増えると下の段へ折り返す
      const container = document.createElement('div');
      container.className = 'mark-grid';
      Object.entries(MARK_DEFINITIONS).forEach(([markKey, markDef]) => {
        const span = document.createElement('button');
        span.type = 'button';
        span.className = `mark-btn-table ${item.user.marks.has(markKey) ? 'active' : ''}`;
        Object.assign(span.dataset, { click: 'toggleRowMark', mapKey: item.id, markType: markKey });
        span.textContent = markDef.icon;
        span.title = markDef.label;
        container.append(span);
      });
      td.append(container);
    }
  }
};

// --- TableRenderer (テーブル全体のレンダリング制御) ---

// 表示中のマップごとに縞模様を付ける（groups は画面の並び順）
function updateTableStripes(groups) {
  let visibleIndex = 0;

  for (const group of groups) {
    const isEven = !group.classList.contains('is-hidden') && visibleIndex++ % 2 === 1;
    for (const tr of group.rows) tr.classList.toggle('row-even', isEven);
  }
}

const TableRenderer = {
  colgroup: null,
  table: null,
  cols: new Map(),
  naturalWidths: new Map(),

  buildColGroup() {
    if (!this.colgroup) {
      this.colgroup = document.createElement('colgroup');
      this.table = DOM.table;
      if (this.table) this.table.prepend(this.colgroup);
    } else {
      this.colgroup.innerHTML = '';
    }
    this.cols.clear();

    COLUMN_DEFINITIONS.forEach(def => {
      const col = document.createElement('col');
      col.className = `col-${def.className}`;
      this.colgroup.append(col);
      this.cols.set(def.id, col);
    });
  },

  measureNaturalWidths() {
    if (this.table) this.table.style.tableLayout = 'auto';
    this.cols.forEach(col => { col.style.width = ''; });
    // 絞り込みで非表示の行（display: none）は列幅の計算に入らないため、絞り込み中に測ると
    // その時の表示内容だけで幅が決まってしまう。実測の間だけ全行を表示扱いにする
    // （CSS: #endgame-maps-table.measure-all tbody.map-group.is-hidden）
    this.table?.classList.add('measure-all');
    try {
      COLUMN_DEFINITIONS.forEach(def => {
        const th = ViewStore.headers.get(def.id);
        if (th) {
          const w = th.offsetWidth;
          if (w > 0) this.naturalWidths.set(def.id, w);
        }
      });
    } finally {
      this.table?.classList.remove('measure-all');
    }
  },

  // 記憶した自然な幅から、現在の表示列に応じてpx幅を割り当てる。
  // マーク列は常に自然な幅で固定。それ以外は、マーク列分を除いた残り幅
  // （.table-wrapperの実際のclientWidthからマーク列分を引いたもの）を、
  // 表示中の列だけで自然な幅の比率に応じて分け合う（非表示列の分がここに回る）。
  // ただしMIN_COLUMN_WIDTHSを下回る列は最低幅まで引き上げ、その分はまだ最低幅に
  // 達していない列だけで比例配分し直す（水を張るように収束させる）。
  // 最低幅の合計すら枠に収まらない場合のみ全列を最低幅にして確定し、はみ出た分は
  // .table-wrapperのoverflow-x: autoに任せる（見出しの折り返し許可はCSS側の
  // #endgame-maps-table th { white-space: normal; } ）
  applyColumnWidths() {
    const markDef = COLUMN_DEFINITIONS.find(def => def.className === 'mark');
    const markW = this.naturalWidths.get(markDef.id) || 0;

    const visibleDefs = COLUMN_DEFINITIONS.filter(
      def => def.className !== 'mark' && AppState.user.columns[def.id]
    );
    const visibleOtherSum = visibleDefs.reduce(
      (sum, def) => sum + (this.naturalWidths.get(def.id) || 0), 0
    );

    const containerW = this.table?.parentElement?.clientWidth || 0;
    const availableForOthers = Math.max(containerW - markW, 0);

    const widths = new Map();
    if (visibleOtherSum > 0) {
      const minSum = visibleDefs.reduce((s, def) => s + (MIN_COLUMN_WIDTHS[def.id] || 0), 0);

      if (availableForOthers <= minSum) {
        visibleDefs.forEach(def => widths.set(def.id, MIN_COLUMN_WIDTHS[def.id] || 0));
      } else {
        let remaining = availableForOthers;
        let pool = [...visibleDefs];
        let poolNatural = visibleOtherSum;
        let pinned = true;
        while (pinned) {
          pinned = false;
          for (const def of [...pool]) {
            const natural = this.naturalWidths.get(def.id) || 0;
            const share = (natural / poolNatural) * remaining;
            const min = MIN_COLUMN_WIDTHS[def.id] || 0;
            if (share < min) {
              widths.set(def.id, min);
              remaining -= min;
              poolNatural -= natural;
              pool = pool.filter(d => d.id !== def.id);
              pinned = true;
            }
          }
        }
        pool.forEach(def => {
          const natural = this.naturalWidths.get(def.id) || 0;
          widths.set(def.id, (natural / poolNatural) * remaining);
        });
      }
    }

    COLUMN_DEFINITIONS.forEach(def => {
      const col = this.cols.get(def.id);
      if (!col) return;
      if (def.className === 'mark') {
        col.style.width = `${markW}px`;
      } else if (AppState.user.columns[def.id] && widths.has(def.id)) {
        col.style.width = `${widths.get(def.id)}px`;
      } else {
        col.style.width = '';
      }
    });

    if (this.table) this.table.style.tableLayout = 'fixed';
  },

  resetAndFixWidths() {
    COLUMN_DEFINITIONS.forEach(def => {
      ColumnRenderer.updateColumnVisibility(def.id, true);
    });

    this.measureNaturalWidths();
    COLUMN_DEFINITIONS.forEach(def => {
      ColumnRenderer.updateColumnVisibility(def.id, AppState.user.columns[def.id]);
    });
    this.applyColumnWidths();
  },

  // 1マップ = 1つの tbody。ボスが複数いるマップは1体ごとに行を分け、
  // perLine の列（ボス・耐性など）は行ごとに、それ以外の列は rowSpan で1つにまとめる
  buildTable() {
    ViewStore.groups.clear();
    ViewStore.columns.clear();
    COLUMN_DEFINITIONS.forEach(def => { ViewStore.columns.set(def.id, []); });

    const fragment = document.createDocumentFragment();

    AppState.data.items.forEach(item => {
      const group = document.createElement('tbody');
      group.className = 'map-group js-striped';
      ViewStore.groups.set(item.id, group);

      const rowCount = Math.max(...COLUMN_DEFINITIONS.map(
        def => CELL_RENDERERS[def.type].getLineCount(item, def)
      ));

      for (let line = 0; line < rowCount; line++) {
        const tr = document.createElement('tr');
        COLUMN_DEFINITIONS.forEach(def => {
          const renderer = CELL_RENDERERS[def.type];
          if (line > 0 && !renderer.perLine) return;

          const td = createCell(`col-${def.className}`);
          if (def.sticky) td.classList.add('is-sticky-col');
          if (!renderer.perLine) td.rowSpan = rowCount;
          renderer.render(td, item, def, { line, rowCount });
          ViewStore.columns.get(def.id).push(td);
          tr.append(td);
        });
        group.append(tr);
      }
      fragment.append(group);
    });

    DOM.messageBody.before(fragment);
  },

  updateTableState() {
    AppState.data.items.forEach(item => {
      const isVisible = item.view.visible;

      if (item.view.lastVisible !== isVisible) {
        ViewStore.groups.get(item.id)?.classList.toggle('is-hidden', !isVisible);
        item.view.lastVisible = isVisible;
      }
    });

    updateTableStripes(AppState.data.items.map(item => ViewStore.groups.get(item.id)));
  },

  reorderRows() {
    const fragment = document.createDocumentFragment();
    AppState.data.items.forEach(item => {
      const group = ViewStore.groups.get(item.id);
      if (group) fragment.append(group);
    });
    DOM.messageBody.before(fragment);
  },

  updateRowMarkUI(btnElement, isActive) {
    btnElement.classList.toggle('active', isActive);
  }
};

const ColumnRenderer = {
  updateButtonUI() {
    let visibleCount = 0;
    Object.entries(AppState.user.columns).forEach(([key, isVisible]) => {
      const menuItem = ViewStore.columnMenuItems.get(key);
      if (menuItem) menuItem.classList.toggle('is-checked', isVisible);
      if (isVisible) visibleCount++;
    });
    const toFullWidth = str => String(str).replace(/[0-9]/g, s => String.fromCharCode(s.charCodeAt(0) + 0xFEE0));
    DOM.btnColumnText.innerText = `${toFullWidth(visibleCount)} ／ ${toFullWidth(COLUMN_DEFINITIONS.length)}`;
  },
  updateColumnVisibility(columnKey, visible) {
    ViewStore.columns.get(columnKey)?.forEach(el => el.classList.toggle('is-hidden', !visible));
    ViewStore.headers.get(columnKey)?.classList.toggle('is-hidden', !visible);
    // col要素の表示・非表示も同期
    TableRenderer.cols.get(columnKey)?.classList.toggle('is-hidden', !visible);
  }
};

const FilterUIRenderer = {
  updateResistUI() {
    const resists = AppState.filters.resists;
    ViewStore.resistFilters.forEach((el, key) => {
      const isActive = resists.has(key);
      el.classList.toggle('active', isActive);
      el.setAttribute('aria-pressed', String(isActive));
    });
    DOM.resistGrid.classList.toggle('has-active', resists.size > 0);
  },
  updateMarkUI() {
    const marks = AppState.filters.marks;
    ViewStore.markFilters.forEach((el, key) => {
      const isActive = marks.has(key);
      el.classList.toggle('active', isActive);
      el.setAttribute('aria-pressed', String(isActive));
    });
  }
};

const FooterRenderer = {
  updateFooter() {
    // 読み込み中・読み込み失敗の時は、件数や「データが空です」を出さない
    if (!AppState.data.loaded) return;
    DOM.searchCounter.textContent = `検索結果: ${AppState.stats.visibleCount}件 / 全${AppState.data.items.length}件`;
    if (!DOM.noResultRow) return;

    const visibleColCount = Object.values(AppState.user.columns).filter(v => v).length || 1;
    DOM.noResultCell.colSpan = visibleColCount;

    DOM.msgEmptyData.classList.add('is-hidden');
    DOM.msgNoColumn.classList.add('is-hidden');
    DOM.msgNoMatch.classList.add('is-hidden');

    if (AppState.data.items.length === 0) {
      DOM.noResultRow.classList.remove('is-hidden');
      DOM.msgEmptyData.classList.remove('is-hidden');
    } else if (!AppState.stats.hasVisibleColumn) {
      DOM.noResultRow.classList.remove('is-hidden');
      DOM.msgNoColumn.classList.remove('is-hidden');
    } else if (AppState.stats.visibleCount === 0) {
      DOM.noResultRow.classList.remove('is-hidden');
      DOM.msgNoMatch.classList.remove('is-hidden');
    } else {
      DOM.noResultRow.classList.add('is-hidden');
    }
  }
};

// ==========================================
// 6. コントローラー (Controllers)
// ==========================================

// FormatController: common.js のファクトリで生成（campaign.js/endgame-maps.js共通ロジック）
const FormatController = createFormatController(AppState, () => UserStateService.save(), DOM);

const MarkController = {
  toggleRowMark(itemId, markType, btnElement) {
    const item = DataStore.getById(itemId);
    if (!item) return;

    const marks = item.user.marks;
    marks.has(markType) ? marks.delete(markType) : marks.add(markType);
    AppState.user.marks[itemId] = [...marks];
    if (marks.size === 0) delete AppState.user.marks[itemId];
    UserStateService.save();

    if (btnElement) TableRenderer.updateRowMarkUI(btnElement, marks.has(markType));
    if (AppState.filters.marks.has(markType)) RenderCoordinator.refreshAll();
    this.updateClearButton();
  },

  // すべてのマップのマークを消去する。ユーザーが付けたデータを消す操作なので、確認ダイアログを出す。
  // 保存データ側にだけ残っているマーク（データから消えたマップのIDなど）も、あわせて消える
  clearAll() {
    if (!this.hasAnyMarks()) return;
    const icons = Object.values(MARK_DEFINITIONS).map(def => def.icon).join('・');
    if (!window.confirm(`すべてのマップのマーク（${icons}）を消去します。\nこの操作は元に戻せません。よろしいですか？`)) return;

    AppState.user.marks = {};
    AppState.data.items.forEach(item => item.user.marks.clear());
    UserStateService.save();

    document.querySelectorAll('.mark-btn-table.active').forEach(btn => TableRenderer.updateRowMarkUI(btn, false));
    this.updateClearButton();
    if (AppState.filters.marks.size > 0) RenderCoordinator.refreshAll(); // マークで絞り込み中なら、表示を更新する
  },

  hasAnyMarks() {
    return Object.keys(AppState.user.marks).length > 0;
  },

  // マークが1つもない時は、マーククリアボタンを押せなくする
  updateClearButton() {
    if (DOM.btnClearMarks) DOM.btnClearMarks.disabled = !this.hasAnyMarks();
  }
};

const ColumnController = {
  toggleVisibility(columnId) {
    AppState.user.columns[columnId] = !AppState.user.columns[columnId];
    UserStateService.save();
    RenderCoordinator.refreshColumns();
  },
  setAllVisibility(visible) {
    Object.keys(AppState.user.columns).forEach(k => AppState.user.columns[k] = visible);
    UserStateService.save();
    RenderCoordinator.refreshColumns();
  }
};

const SortController = {
  // ボタンの文言とメニューの選択中表示を、保存してある並び順に合わせる
  updateUI() {
    const mode = AppState.user.sort;
    ViewStore.sortItems.forEach((item, key) => {
      item.classList.toggle('is-active', key === mode);
    });
    const active = ViewStore.sortItems.get(mode);
    if (active) DOM.btnSortText.innerText = active.dataset.sortName;
  },
  sortData() {
    AppState.data.items.sort(SORTERS[AppState.user.sort]);
  },
  apply(mode) {
    AppState.user.sort = mode;
    UserStateService.save();
    this.updateUI();
    this.sortData();
    RenderCoordinator.refreshSort();
  }
};

const SearchController = {
  _toggleFilterSet(setObj, value) { setObj.has(value) ? setObj.delete(value) : setObj.add(value); },
  updateText(rawText) { AppState.filters.text = rawText.trim(); RenderCoordinator.refreshAll(); },
  clearText(skipFilter = false) {
    DOM.searchInput.value = '';
    AppState.filters.text = '';
    if (!skipFilter) { RenderCoordinator.refreshAll(); DOM.searchInput.focus(); }
  },
  toggleResist(resist) { this._toggleFilterSet(AppState.filters.resists, resist); RenderCoordinator.refreshFilters(); },
  toggleMark(mark) { this._toggleFilterSet(AppState.filters.marks, mark); RenderCoordinator.refreshFilters(); },
  clearAllFilters() {
    this.clearText(true);
    AppState.filters.resists.clear();
    AppState.filters.marks.clear();
    RenderCoordinator.refreshFilters();
  }
};

const AppController = {
  resetView() {
    SortController.apply('default');
    FormatController.setFormat('ja-en');
    const defaults = UserStateService.createDefaultColumns();
    Object.keys(AppState.user.columns).forEach(k => AppState.user.columns[k] = defaults[k]);
    UserStateService.save();
    RenderCoordinator.refreshColumns();
    SearchController.clearAllFilters();
  }
};

// ==========================================
// 7. イベント管理 (Events)
// ==========================================

const CLICK_ACTIONS = {
  ...COMMON_CLICK_ACTIONS, // showModal / closeModal（common.js）
  resetView: () => AppController.resetView(),
  clearAllFilters: () => SearchController.clearAllFilters(),
  clearSearchText: () => SearchController.clearText(),
  sort: el => SortController.apply(el.dataset.sort),
  toggleColumn: el => ColumnController.toggleVisibility(el.dataset.column),
  setAllColumns: el => ColumnController.setAllVisibility(el.dataset.visible === 'true'),
  toggleResist: el => SearchController.toggleResist(el.dataset.resist),
  toggleMark: el => SearchController.toggleMark(el.dataset.mark),
  toggleRowMark: el => MarkController.toggleRowMark(el.dataset.mapKey, el.dataset.markType, el),
  clearAllMarks: () => MarkController.clearAll(),
  setFormat: el => FormatController.setFormat(el.dataset.format)
};

function setupSearchEvents() {
  let searchTimer;
  DOM.searchInput.addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      SearchController.updateText(normalizeText(e.target.value));
    }, 150);
  });
}

function setupKeyboardEvents() {
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && DOM.searchInput && !DOM.searchInput.disabled) {
      e.preventDefault();
      DOM.searchInput.focus();
      DOM.searchInput.select();
    }
  });
}

function setupResizeEvents() {
  let resizeTimer;
  let lastWidth = window.innerWidth;
  window.addEventListener('resize', () => {
    // 高さだけの変化（モバイルのアドレスバーの伸縮など）では、列幅の再計測をしない
    if (window.innerWidth === lastWidth) return;
    lastWidth = window.innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      TableRenderer.resetAndFixWidths();
    }, 200);
  });
}

// 別のタブで付け外ししたマークを取り込む。並べ替え・表示列などの見た目はタブごとのまま
function syncFromStorage() {
  AppState.user.marks = UserStateService.load().marks;
  if (!AppState.data.loaded) return; // 読み込み後に作る行には、上の marks が使われる

  AppState.data.items.forEach(item => { item.user.marks = new Set(AppState.user.marks[item.id] || []); });
  document.querySelectorAll('.mark-btn-table').forEach(btn => {
    const isActive = Boolean(DataStore.getById(btn.dataset.mapKey)?.user.marks.has(btn.dataset.markType));
    TableRenderer.updateRowMarkUI(btn, isActive);
  });
  MarkController.updateClearButton();
  if (AppState.filters.marks.size > 0) RenderCoordinator.refreshAll();
}

function setupEventListeners() {
  setupSearchEvents();
  setupKeyboardEvents();
  setupClickEvents(CLICK_ACTIONS);
  setupImagePreviewEvents();
  setupStorageSync(STORAGE_KEYS.USER_STATE, syncFromStorage);
  setupResizeEvents();
}

// ==========================================
// 8. アプリ初期化 (App Initializer)
// ==========================================

function initializeWanakana() {
  if (typeof wanakana !== 'undefined') {
    DOM.searchInput.disabled = false;
    DOM.searchInput.placeholder = '楽園　らくえん　rakuen　等で検索可能';
  } else {
    DOM.searchInput.placeholder = 'かな　ローマ字検索が無効です';
    DOM.searchInput.disabled = false;
  }
}

const App = {
  async init() {
    try {
      DOM.initCache();
      if (DOM.loadingCell) DOM.loadingCell.colSpan = COLUMN_DEFINITIONS.length;
      initImageServices();
      AppState.user = UserStateService.load();
      FormatController.updateUI();
      setupDynamicUI();
      SortController.updateUI(); // メニュー項目の登録（setupDynamicUI）より後に呼ぶ
      setupEventListeners();
      // 検索欄はデータの読み込みに成功してから有効にする
      // （読み込み中に入力すると「データが空です。」が一瞬表示されてしまうため）
      if (await this.loadData()) {
        initializeWanakana();
        MarkController.updateClearButton(); // マークが保存されている時だけ、マーククリアボタンを押せるようにする
      }
    } catch (e) {
      console.error('Initialization Failed:', e);
      DOM.loadingRow?.classList.add('is-hidden');
      DOM.showFatalError([
        'ページの初期化に失敗しました。再読み込みしても改善しない場合はご連絡ください。',
        `詳細: ${e.message}`
      ]);
    }
  },

  async loadData() {
    try {
      const response = await fetchWithTimeout('json/poe2-endgame-maps.json');
      if (!response.ok) throw new Error(`"json/poe2-endgame-maps.json" の読み込みに失敗しました (HTTP ${response.status})`);

      const data = await response.json();
      this.validateAndInitialize(data);
      return true;
    } catch (e) {
      console.error('JSONデータの読み込みに失敗しました。', e);
      DOM.loadingRow?.classList.add('is-hidden');
      DOM.showFatalError([
        'データの読み込みに失敗しました。',
        describeLoadError(e)
      ]);
      return false;
    }
  },

  validateAndInitialize(data) {
    if (!Array.isArray(data)) throw new Error('マップデータの形式が不正です（JSONが配列ではありません）。');
    const idSet = new Set();
    data.forEach((item, idx) => {
      if (!item.id) throw new Error(`マップデータの ${idx + 1} 件目に id がありません。`);
      if (idSet.has(item.id)) throw new Error(`マップデータの id が重複しています: ${item.id}`);
      idSet.add(item.id);
    });
    DOM.loadingRow?.classList.add('is-hidden');
    DataStore.setItems(ItemFactory.buildItems(data));
    SortController.sortData(); // 保存してある並び順で表を作る
    TableRenderer.buildColGroup();
    TableRenderer.buildTable();
    TableRenderer.measureNaturalWidths();
    RenderCoordinator.refreshColumns();
  }
};

App.init();