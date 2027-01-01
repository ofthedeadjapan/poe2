// ==========================================================================
// 1. 定数・設定 (Constants & Config)
// ==========================================================================
// 耐性の表記は「属性-強さ」（例: armour-normal）で統一する。
// スプレッドシートに書く値が、そのままアイコン画像のファイル名（armour-normal.webp）になる
export const RESIST_TYPES = ['armour', 'evasion', 'fire', 'cold', 'lightning', 'chaos'];
export const RESIST_STRENGTHS = ['weak', 'normal', 'strong'];
const RESIST_TOKEN_REGEX = new RegExp(`^(${RESIST_TYPES.join('|')})-(${RESIST_STRENGTHS.join('|')})$`);

export const UI_CONFIG = {
  PREVIEW_ID: 'boss-preview',
  PREVIEW_IMG_ID: 'boss-preview-img',
  MODAL_ID: 'boss-modal',
  MODAL_IMG_ID: 'boss-modal-img',
  MODAL_FADE_DURATION: 200
};

// DOMキャッシュ用オブジェクト（プロパティの追加・削除を禁止）
const ImageDOM = Object.seal({
  preview: null,
  previewImg: null,
  modal: null,
  modalImg: null
});

// ==========================================================================
// 2. 汎用ユーティリティ (Utilities)
// ==========================================================================

const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  "'": '&#x27;',
  '`': '&#x60;',
  '"': '&quot;',
  '<': '&lt;',
  '>': '&gt;',
};

export function escapeHTML(str) {
  if (typeof str !== 'string') return str;
  return str.replace(/[&'`"<>]/g, match => HTML_ESCAPE_MAP[match]);
}

export function getText(obj, key) {
  const value = obj[key];
  return value == null ? '' : String(value).trim();
}

export function formatMultilineHTML(value, empty = '-') {
  if (value == null) return empty;
  const text = String(value).trim();
  if (!text) return empty;
  return escapeHTML(text).replace(/\n/g, '<br>');
}

// セル内の改行で区切られた値を配列にする。何行目かが「何体目か」を表すため、先頭の空行は残す
export function splitLines(value) {
  if (value == null) return [];
  const text = String(value).trimEnd();
  if (!text) return [];
  return text.split('\n').map(v => v.trim());
}

export function renderErrorBox(container, lines) {
  if (!container) return;
  container.innerHTML = '';
  const box = createDiv('error-box');
  box.setAttribute('role', 'alert');
  box.setAttribute('aria-live', 'assertive');
  box.innerHTML = lines.map(escapeHTML).join('<br>');
  container.append(box);
  container.classList.remove('is-hidden');
}

// ==========================================================================
// 3. DOMヘルパー (DOM Helpers)
// ==========================================================================

/**
 * 汎用的なDOM(div)生成ヘルパー
 */
export function createDiv(className = '') {
  const div = document.createElement('div');
  if (className) div.className = className;
  return div;
}

/**
 * @param {HTMLTableCellElement} td
 * @param {number} maxLines
 * @param {(itemWrapper: HTMLDivElement, index: number) => void} renderer
 */
export function renderMultiLineCell(td, maxLines, renderer) {
  if (maxLines <= 0) {
    td.textContent = '-';
    return;
  }
  const listWrapper = createDiv('cell-list');
  for (let i = 0; i < maxLines; i++) {
    const itemWrapper = createDiv('cell-item');
    renderer(itemWrapper, i);
    listWrapper.append(itemWrapper);
  }
  td.replaceChildren(listWrapper);
}

// 言語別セル(.lang-ja / .lang-en)のdiv要素を生成する。画像リンク付きの場合はクリック可能なspanを内包する
export function createLangDiv(className, text, imgSrc = '', defaultText = '') {
  const div = createDiv(className);

  if (imgSrc && text) {
    const link = document.createElement('span');
    link.className = 'boss-link';
    link.innerHTML = formatMultilineHTML(text);
    Object.assign(link.dataset, { click: 'showModal', imgSrc });
    div.append(link);
  } else {
    div.innerHTML = formatMultilineHTML(text, defaultText);
  }
  return div;
}

// 日本語/英語2つのcreateLangDivをまとめた言語コンテナ(.cell-lang-container)を生成する
export function createLanguageContainer(jaText, enText, imgSrc = '') {
  const container = createDiv('cell-lang-container');
  container.append(
    createLangDiv('lang-ja', jaText, imgSrc, '-'),
    createLangDiv('lang-en', enText, imgSrc, '')
  );
  return container;
}

// ==========================================================================
// 4. ストレージ管理 (Storage)
// ==========================================================================
export const StorageService = {
  load(key, fallback = null) {
    try {
      const saved = localStorage.getItem(key);
      return saved ? JSON.parse(saved) : fallback;
    } catch (e) {
      console.warn(`StorageService: 壊れたデータを削除しました [${key}]`, e);
      this.remove(key);
      return fallback;
    }
  },
  save(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch (e) {
      console.warn(`StorageService: データの保存に失敗しました [${key}]`, e);
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch (e) {
      console.warn(`StorageService: データの削除に失敗しました [${key}]`, e);
    }
  }
};

export function loadVersionedState(key, currentVersion, createDefaults) {
  const saved = StorageService.load(key, null);
  if (saved && saved.version === currentVersion) {
    return saved;
  }

  if (saved) {
    console.log(`[Storage] バージョンが変更されました (${saved.version} -> ${currentVersion})。データを初期化します。キー: [${key}]`);
  }

  return {
    version: currentVersion,
    ...createDefaults()
  };
}

/**
 * 保存内容が別のタブで変わった時と、「戻る」で古い画面がそのまま復元された時に sync() を呼ぶ。
 * 古い状態のまま保存して、別の画面で付けたマークやチェックを上書きしないため。
 */
export function setupStorageSync(key, sync) {
  window.addEventListener('storage', e => {
    if (e.key === key) sync();
  });
  window.addEventListener('pageshow', e => {
    if (e.persisted) sync();
  });
}

// ==========================================================================
// 5. UI・フォーマット制御 (UI & Formatting)
// ==========================================================================

/**
 * ドロップダウンボタン（.btn-dropdown）のクリックをまとめて処理する。
 * 開いている全ドロップダウンを一旦閉じたあと、クリックされたのが
 * 「直前まで開いていたボタン自身」でなければ開き直すことで、
 * 同じボタンなら閉じる・別のボタンなら開き直す、という排他的な
 * トグル動作を実現している。
 */
export function handleDropdownClick(e) {
  const dropdownBtn = e.target.closest('.btn-dropdown');
  if (e.target.closest('.dropdown-content')) return; // メニュー内のクリックでは開いたままにする

  let wasOpen = false;
  if (dropdownBtn) {
    wasOpen = dropdownBtn.parentElement.classList.contains('show');
  }

  const openDropdowns = document.querySelectorAll('.dropdown.show');
  openDropdowns.forEach(d => {
    d.classList.remove('show');
    const btn = d.querySelector('.btn-dropdown');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  });

  if (!dropdownBtn) return;
  const parent = dropdownBtn.parentElement;
  if (!wasOpen) {
    parent.classList.add('show');
    dropdownBtn.setAttribute('aria-expanded', 'true');
  }
}

export function applyFormatBodyClass(mode) {
  document.body.classList.remove(
    'lang-ja-only', 'lang-en-only', 'lang-ja-en', 'lang-en-ja'
  );
  document.body.classList.add(`lang-${mode}`);
}

export const FORMAT_LABELS = {
  'ja-en': '日＋英',
  'en-ja': '英＋日',
  'ja-only': '日のみ',
  'en-only': '英のみ'
};

/**
 * 言語表示形式（フォーマット）切り替えコントローラーを生成するファクトリ関数。
 * campaign.js / endgame-maps.js の重複実装を解消するための共通化。
 * @param {{ user: { format?: string } }} appState - .user.format を持つ状態オブジェクト（本体を渡す。呼び出し時点ではuserが未初期化でもよい）
 * @param {() => void} save - 状態を保存する関数
 * @param {{ btnFormatText?: HTMLElement }} dom - btnFormatTextプロパティを持つDOMキャッシュ
 */
export function createFormatController(appState, save, dom) {
  return {
    setFormat(mode) {
      if (appState.user.format === mode) return;
      appState.user.format = mode;
      save();
      this.updateUI();
    },
    updateUI() {
      const mode = appState.user.format || 'ja-en';
      if (dom.btnFormatText) {
        dom.btnFormatText.innerText = FORMAT_LABELS[mode] || FORMAT_LABELS['ja-en'];
      }
      document.querySelectorAll('[data-format]').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.format === mode);
      });
      applyFormatBodyClass(mode);
    }
  };
}

// ==========================================================================
// 6. 画像プレビュー＆モーダル制御 (Image Services)
// ==========================================================================

/**
 * 画像サービスの初期化（アプリ起動時に1回だけ呼ぶ）
 */
export function initImageServices() {
  ImageDOM.preview = document.getElementById(UI_CONFIG.PREVIEW_ID);
  ImageDOM.previewImg = document.getElementById(UI_CONFIG.PREVIEW_IMG_ID);
  ImageDOM.modal = document.getElementById(UI_CONFIG.MODAL_ID);
  ImageDOM.modalImg = document.getElementById(UI_CONFIG.MODAL_IMG_ID);

  // モーダルを開いたまま再読み込みした場合に残る履歴の印を消す
  if (history.state?.imageModal) history.replaceState(null, '');
  // 「戻る」操作では、ページを移動せずにモーダルを閉じる
  window.addEventListener('popstate', () => ImageModalService.hide());
}

// ボス画像のパス（例: imgSrc='xesht' → images/bosses/xesht.webp）。ホバープレビューとモーダル表示で共通に使う
export function getBossImagePath(imgSrc) {
  return `images/bosses/${imgSrc}.webp`;
}

// ホバー時に画像をプレビュー表示するサービス（タッチデバイスでは無効）
export const ImagePreviewService = {
  isTouchDevice: window.matchMedia('(hover: none)').matches,
  currentSrc: '',
  anchor: null, // ホバー中のボス名の要素（表示位置の基準）
  hideTimeout: null,

  show(imagePath, anchor) {
    const { preview, previewImg: img } = ImageDOM;
    if (this.isTouchDevice || !preview || !img || !imagePath) return;

    if (this.hideTimeout) {
      clearTimeout(this.hideTimeout);
      this.hideTimeout = null;
    }
    this.anchor = anchor;

    const reveal = () => {
      preview.classList.remove('is-hidden');
      this.setPosition();
      requestAnimationFrame(() => preview.classList.add('show'));
    };

    if (this.currentSrc === imagePath) {
      if (img.complete && img.naturalWidth) reveal(); // 読み込み中なら onload に任せる
      return;
    }

    this.currentSrc = imagePath;

    img.onerror = () => {
      img.onerror = null;
      img.onload = null;
      this.hide();
      img.removeAttribute('src');
    };

    img.onload = () => {
      if (this.currentSrc === imagePath) reveal();
    };

    img.src = imagePath;
  },

  // ボス名の列の右隣に、ホバー中の名前と上下の中央をそろえて出す（列に被らないのでボス名が隠れない）
  setPosition() {
    const { preview } = ImageDOM;
    if (!preview || !this.anchor) return;

    const gap = 8;
    const margin = 10;
    const { clientWidth, clientHeight } = document.documentElement;

    // 置き場所で大きさが変わらないように、左上に置いてから測る
    preview.style.left = '0px';
    preview.style.top = '0px';
    const { width, height } = preview.getBoundingClientRect();

    const column = (this.anchor.closest('td') ?? this.anchor).getBoundingClientRect();
    const name = (this.anchor.closest('.cell-item') ?? this.anchor).getBoundingClientRect();

    let left = column.right + gap;
    if (left + width > clientWidth - margin) {
      // 右に入らなければ列の左隣。左にも入らなければ画面の右端に寄せる（この場合は名前に重なる）
      const leftSide = column.left - gap - width;
      left = leftSide >= margin ? leftSide : Math.max(margin, clientWidth - width - margin);
    }
    const centered = name.top + name.height / 2 - height / 2;
    const top = Math.max(margin, Math.min(centered, clientHeight - height - margin));

    preview.style.left = `${left}px`;
    preview.style.top = `${top}px`;
  },

  hide() {
    const { preview, previewImg: img } = ImageDOM;
    if (!preview) return;

    preview.classList.remove('show');

    if (this.hideTimeout) {
      clearTimeout(this.hideTimeout);
    }

    this.hideTimeout = setTimeout(() => {
      preview.classList.add('is-hidden');
      this.currentSrc = ''; // リセット
      if (img) {
        img.removeAttribute('src');
        img.onerror = null;
        img.onload = null;
      }
    }, 100);
  }
};

// クリックで画像を拡大表示するモーダルサービス。
let modalFadeTimer = null; // hide()のフェードアウト後処理を管理し、show()での再オープン時にキャンセルできるようにする

export const ImageModalService = {
  show(imagePath, altText = '画像') {
    const { modal, modalImg: img } = ImageDOM;
    if (!modal || !img) return;

    clearTimeout(modalFadeTimer); // 直前のhide()による遅延src削除が残っていればキャンセル

    img.alt = altText;

    img.onerror = () => {
      img.onerror = null;
      img.src = 'images/no-image.png';
    };

    if (img.getAttribute('src') !== imagePath) {
      img.src = imagePath;
    }

    modal.classList.add('show');
    // 背面のスクロールを止める。html側に指定する必要がある
    // （common.cssで html に overflow-y: scroll を指定しているため、bodyのoverflowはビューポートに効かない）
    document.documentElement.classList.add('is-modal-open');

    // 「戻る」で閉じられるように、履歴を1つ足す
    if (!history.state?.imageModal) history.pushState({ imageModal: true }, '');
  },
  // ✕や背景で閉じる時。開く時に足した履歴も取り除く
  close() {
    if (!ImageDOM.modal?.classList.contains('show')) return; // 連打で履歴を2つ戻らないように
    this.hide();
    if (history.state?.imageModal) history.back();
  },
  hide() {
    const { modal, modalImg: img } = ImageDOM;
    if (!modal) return;

    clearTimeout(modalFadeTimer); // 連続で呼ばれてもタイマーが重複しないようにする

    modal.classList.remove('show');
    document.documentElement.classList.remove('is-modal-open');

    modalFadeTimer = setTimeout(() => {
      if (img) {
        img.removeAttribute('src');
        img.onerror = null;
      }
      modalFadeTimer = null;
    }, UI_CONFIG.MODAL_FADE_DURATION);
  }
};

// data-img-src属性を持つ要素へのホバーで画像プレビューを表示する（タッチデバイスでは無効）
export function setupImagePreviewEvents() {
  const isTouchDevice = window.matchMedia('(hover: none)').matches;
  if (isTouchDevice) return;

  document.addEventListener('pointerover', e => {
    const el = e.target.closest('[data-img-src]');
    if (!el) return;

    const imgSrc = el.dataset.imgSrc;
    if (!imgSrc) return;

    const imagePath = getBossImagePath(imgSrc);
    ImagePreviewService.show(imagePath, el);
  });

  document.addEventListener('pointerout', e => {
    const el = e.target.closest('[data-img-src]');
    if (!el) return;
    if (el.contains(e.relatedTarget)) return; // 移動先が同じ要素の内部（子要素）なら何もしない
    ImagePreviewService.hide();
  });
}

// 両ページ共通の data-click アクション（モーダル画像の表示・非表示）。
// 各ページのアクション表に ...COMMON_CLICK_ACTIONS として展開して使う
export const COMMON_CLICK_ACTIONS = {
  showModal: el => ImageModalService.show(getBossImagePath(el.dataset.imgSrc), el.textContent.trim() || 'ボス画像'),
  closeModal: () => ImageModalService.close()
};

/**
 * 画面全体のクリックをまとめて処理する（両ページ共通）。
 * ・モーダルの背景（.modal-overlay）をクリックしたら閉じる
 * ・ドロップダウンの開閉（handleDropdownClick）
 * ・data-click="アクション名" を持つ要素をクリックしたら、ページごとのアクション表（actions）から
 *   該当の処理を呼ぶ
 */
export function setupClickEvents(actions) {
  document.addEventListener('click', e => {
    if (e.target.classList.contains('modal-overlay')) {
      ImageModalService.close();
      return;
    }
    handleDropdownClick(e);
    const el = e.target.closest('[data-click]');
    if (el) actions[el.dataset.click]?.(el);
  });
}

// ==========================================================================
// 7. 耐性アイコン描画 (Resist Icon Rendering)
// ==========================================================================

// 耐性の表記 → アイコン画像パス（例: 'fire-weak' → images/icon-enemies/fire-weak.webp）
export function getResistIconPath(token) {
  return `images/icon-enemies/${token}.webp`;
}

// 耐性テキスト（例: "fire-strong,cold-weak"）を読み取る。アイコン表示と絞り込みで同じ判定を使う。
// 区切りは半角カンマ。空白や「、」、大文字・全角で書いても読めるようにする。「-」や空欄は「耐性なし」
export function parseResists(resistText) {
  const byType = new Map(); // 同じ属性を2回書いた場合は後の方（表示と絞り込みが食い違わないようにする）
  String(resistText).normalize('NFKC').toLowerCase().split(/[\s,、]+/).forEach(token => {
    const [, type, strength] = token.match(RESIST_TOKEN_REGEX) ?? [];
    if (type) byType.set(type, { type, strength, token });
  });
  return [...byType.values()];
}

// 耐性テキストから6タイプ分の耐性グリッド(.resist-grid)のDOMを組み立てる
export function buildResistGrid(resistText) {
  const grid = createDiv('resist-grid');
  const found = new Map(parseResists(resistText).map(resist => [resist.type, resist]));
  RESIST_TYPES.forEach(type => {
    const slot = createDiv('resist-slot');
    const resist = found.get(type);

    if (resist) {
      slot.classList.add(`is-${resist.strength}`);

      const img = document.createElement('img');
      img.src = getResistIconPath(resist.token);
      img.className = 'resist-icon';
      img.title = resist.token; // 絞り込みボタンと同じく、スプレッドシートの表記を出す
      img.loading = 'lazy'; // 折りたたみ中の行も含め全行分生成されるため、初期表示コストを抑える
      img.onerror = () => { img.style.display = 'none'; };

      slot.append(img);
    } else {
      slot.classList.add('is-empty');
    }
    grid.append(slot);
  });
  return grid;
}

// ==========================================================================
// 8. データ取得 (Data Fetching)
// ==========================================================================

export const FETCH_TIMEOUT_MS = 10000; // データ取得のタイムアウト（ミリ秒）

// タイムアウト付きfetch。指定時間内にレスポンスが無ければAbortErrorで失敗する
export function fetchWithTimeout(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // fetch自体の失敗（通信エラー）のTypeErrorにだけ印を付ける。describeLoadError()が、
  // 通信エラーと、データ形式不正などで起きる別のTypeErrorを区別するために使う
  // cache: 'no-cache' … 更新したJSONがすぐ反映されるように、毎回サーバーに確認する（変更がなければキャッシュを使う）
  return fetch(url, { signal: controller.signal, cache: 'no-cache' })
    .catch(e => {
      if (e instanceof TypeError) e.isNetworkError = true;
      throw e;
    })
    .finally(() => clearTimeout(timer));
}

// loadData()で発生した例外から、ユーザー向けの説明文を組み立てる
export function describeLoadError(e) {
  if (e.name === 'AbortError') {
    return `通信がタイムアウトしました（${FETCH_TIMEOUT_MS / 1000}秒経過）。回線状況を確認して再読み込みしてください。`;
  }
  if (e.isNetworkError) {
    return 'サーバーに接続できませんでした。回線状況を確認して再読み込みしてください。';
  }
  return e.message || '原因不明のエラーが発生しました。';
}
