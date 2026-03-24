/* ══════════════════════════════════════════
   CARNET DE MOTS — app.js
   ══════════════════════════════════════════ */

'use strict';

/* ── CONSTANTES ── */
const STORAGE_KEY = 'mot_journal_mots_v3';

const CATEGORIES = [
  { id: 'tous',        label: 'Tous',       emoji: '✦',  color: '#c9a84c' },
  { id: 'vocabulaire', label: 'Vocab',       emoji: '📖', color: '#5db88a' },
  { id: 'expression',  label: 'Expression', emoji: '💬', color: '#a45db8' },
  { id: 'technique',   label: 'Technique',  emoji: '⚙️', color: '#5da0b8' },
  { id: 'poésie',      label: 'Poésie',     emoji: '🌸', color: '#b85d6e' },
];

const SAMPLE_MOTS = [
  { id: 1, mot: 'Sérendipité',  definition: 'Trouver quelque chose de bon sans l\'avoir cherché',      categorie: 'vocabulaire', date: '2026-03-20', favori: true,  image: null },
  { id: 2, mot: 'Saudade',      definition: 'Nostalgie mélancolique d\'une chose ou d\'un être aimé',  categorie: 'poésie',      date: '2026-03-22', favori: false, image: null },
  { id: 3, mot: 'Épiphanie',    definition: 'Manifestation soudaine de la signification d\'une chose', categorie: 'vocabulaire', date: '2026-03-23', favori: true,  image: null },
];

/* ── UTILITAIRES ── */
const catColor  = id => (CATEGORIES.find(c => c.id === id) || {}).color || '#c9a84c';
const catEmoji  = id => (CATEGORIES.find(c => c.id === id) || {}).emoji || '✦';
const today     = ()  => new Date().toISOString().slice(0, 10);
const fmtDate   = d   => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const readFile  = file => new Promise(res => { const r = new FileReader(); r.onload = e => res(e.target.result); r.readAsDataURL(file); });
const uid       = ()  => Date.now() + Math.random();

/* ── ÉTAT ── */
let state = {
  mots:        [],
  tab:         'home',      // 'home' | 'favoris' | 'ocr'
  filtre:      'tous',
  search:      '',
  sheet:       null,        // null | 'add' | 'edit' | 'detail'
  selectedMot: null,
  newId:       null,
  form: { mot: '', definition: '', categorie: 'vocabulaire', image: null },
  ocr: {
    step:  'pick',          // 'pick' | 'ready' | 'loading' | 'result' | 'error'
    img:   null,
    b64:   null,
    mime:  'image/jpeg',
    data:  null,
    sel:   new Set(),
  }
};

/* ── PERSISTANCE ── */
function loadMots() {
  try {
    const s = localStorage.getItem(STORAGE_KEY);
    return s ? JSON.parse(s) : SAMPLE_MOTS;
  } catch { return SAMPLE_MOTS; }
}
function saveMots() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.mots));
}

/* ══════════════════════════════════════════
   OCR API
   ══════════════════════════════════════════ */
async function extraireTexteImage(base64Data, mimeType) {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1000,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mimeType, data: base64Data } },
          {
            type: 'text',
            text: `Tu es un assistant OCR. Extrais TOUT le texte visible dans cette image.
Retourne UNIQUEMENT un objet JSON valide (sans markdown, sans backticks):
{"texte_complet":"tout le texte brut","mots":["mot1","mot2"]}
Les "mots" doivent être des mots uniques intéressants (exclure: le,la,de,et,un,une,est,en,à,du,des,les,il,elle,on,qui,que,dans,par,sur,avec,pour,pas,plus,très,bien,tout,même).`
          }
        ]
      }]
    })
  });
  const data = await response.json();
  const text = (data.content || []).map(i => i.text || '').join('');
  return JSON.parse(text.replace(/```json|```/g, '').trim());
}

/* ══════════════════════════════════════════
   RENDER
   ══════════════════════════════════════════ */

/* ── Horloge status bar ── */
function updateClock() {
  const el = document.getElementById('statusTime');
  if (el) el.textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

/* ── Filter chips ── */
function renderFilters() {
  const wrap = document.getElementById('filterScroll');
  wrap.innerHTML = '';
  CATEGORIES.forEach(c => {
    const btn = document.createElement('button');
    btn.className = 'filter-chip' + (state.filtre === c.id ? ' on' : '');
    btn.style.setProperty('--cc', c.color);
    btn.innerHTML = `<span>${c.emoji}</span> ${c.label}`;
    btn.addEventListener('click', () => { state.filtre = c.id; render(); });
    wrap.appendChild(btn);
  });
}

/* ── Cards list ── */
function renderCards() {
  const wrap = document.getElementById('cardsList');
  wrap.innerHTML = '';

  const liste = state.mots
    .filter(m => state.tab === 'favoris' ? m.favori : true)
    .filter(m => state.filtre === 'tous' || m.categorie === state.filtre)
    .filter(m =>
      m.mot.toLowerCase().includes(state.search.toLowerCase()) ||
      (m.definition || '').toLowerCase().includes(state.search.toLowerCase())
    );

  // header count
  document.getElementById('headerCount').textContent =
    liste.length + ' mot' + (liste.length !== 1 ? 's' : '');

  if (liste.length === 0) {
    const isFav = state.tab === 'favoris';
    wrap.innerHTML = `
      <div class="empty">
        <div class="empty-icon">${isFav ? '★' : '✦'}</div>
        <div class="empty-title">${isFav ? 'Aucun favori' : 'Carnet vide'}</div>
        <div class="empty-sub">${isFav ? 'Marquez des mots en favoris' : 'Appuyez sur + pour ajouter un mot'}</div>
      </div>`;
    return;
  }

  liste.forEach((m, i) => {
    const card = document.createElement('div');
    card.className = 'card' + (state.newId === m.id ? ' pop' : '');
    card.style.setProperty('--cc', catColor(m.categorie));
    card.style.animationDelay = Math.min(i, 6) * 0.04 + 's';

    const imgHTML = m.image
      ? `<img class="card-img-banner" src="${m.image}" alt="${m.mot}" />`
      : '';
    const innerClass = m.image ? 'card-body' : 'card-no-img';

    card.innerHTML = `
      ${imgHTML}
      <div class="${innerClass}">
        <div class="card-top">
          <div class="card-word">${m.mot}</div>
          ${m.favori ? '<span class="fav-star">★</span>' : ''}
        </div>
        <div class="card-def">${m.definition || '<em style="opacity:.4">Pas de définition</em>'}</div>
        <div class="card-footer">
          <span class="card-tag" style="--cc:${catColor(m.categorie)}">${catEmoji(m.categorie)} ${m.categorie}</span>
          <span class="card-date">${fmtDate(m.date)}</span>
        </div>
      </div>`;

    card.addEventListener('click', () => openSheet('detail', m));
    wrap.appendChild(card);
  });
}

/* ── Tab toggle ── */
function renderTab() {
  const isOcr = state.tab === 'ocr';
  document.getElementById('tabHome').style.display = isOcr ? 'none' : '';
  document.getElementById('tabOcr').style.display  = isOcr ? '' : 'none';

  // nav active state
  ['navHome','navFavoris','navOcr'].forEach(id => {
    document.getElementById(id).classList.remove('on');
  });
  if (state.tab === 'home')    document.getElementById('navHome').classList.add('on');
  if (state.tab === 'favoris') document.getElementById('navFavoris').classList.add('on');
  if (state.tab === 'ocr')     document.getElementById('navOcr').classList.add('on');

  // page title
  const titles = { home: 'Mes Mots', favoris: 'Favoris' };
  const subs   = { home: 'Votre carnet personnel', favoris: 'Vos mots préférés' };
  if (!isOcr) {
    document.getElementById('pageTitle').textContent    = titles[state.tab] || '';
    document.getElementById('pageSubtitle').textContent = subs[state.tab] || '';
  }

  // fav banner
  const nbFav = state.mots.filter(m => m.favori).length;
  const favBanner = document.getElementById('favBanner');
  favBanner.style.display = (state.tab === 'favoris' && nbFav > 0) ? '' : 'none';
  document.getElementById('favBannerCount').textContent = nbFav;
}

/* ── Fav badge ── */
function renderBadge() {
  const nbFav = state.mots.filter(m => m.favori).length;
  const badge = document.getElementById('favBadge');
  badge.textContent = nbFav;
  badge.style.display = nbFav > 0 ? '' : 'none';
}

/* ── Category grid (form) ── */
function renderCatGrid() {
  const wrap = document.getElementById('catGrid');
  wrap.innerHTML = '';
  CATEGORIES.filter(c => c.id !== 'tous').forEach(c => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cat-opt' + (state.form.categorie === c.id ? ' on' : '');
    btn.style.setProperty('--cc', c.color);
    btn.innerHTML = `<span>${c.emoji}</span> ${c.label}`;
    btn.addEventListener('click', () => {
      state.form.categorie = c.id;
      renderCatGrid();
    });
    wrap.appendChild(btn);
  });
}

/* ── Form image picker ── */
function renderFormImg() {
  const empty   = document.getElementById('imgPickerEmpty');
  const prevWrap = document.getElementById('imgPickerPreviewWrap');
  const prev    = document.getElementById('imgPickerPreview');
  if (state.form.image) {
    empty.style.display    = 'none';
    prevWrap.style.display = '';
    prev.src = state.form.image;
  } else {
    empty.style.display    = '';
    prevWrap.style.display = 'none';
    prev.src = '';
  }
}

/* ── OCR steps ── */
function renderOcrStep() {
  const steps = ['ocrPick','ocrReady','ocrLoading','ocrError','ocrResult'];
  const map   = { pick:'ocrPick', ready:'ocrReady', loading:'ocrLoading', error:'ocrError', result:'ocrResult' };
  steps.forEach(id => document.getElementById(id).style.display = 'none');
  const target = map[state.ocr.step];
  if (target) document.getElementById(target).style.display = '';

  if (state.ocr.step === 'ready') {
    document.getElementById('ocrPreviewImg').src = state.ocr.img;
  }
  if (state.ocr.step === 'result' && state.ocr.data) {
    document.getElementById('ocrResultImg').src = state.ocr.img;
    document.getElementById('ocrRawText').textContent = state.ocr.data.texte_complet || '—';
    renderOcrChips();
  }
}

function renderOcrChips() {
  const wrap  = document.getElementById('ocrChips');
  const count = document.getElementById('ocrSelCount');
  const btn   = document.getElementById('ocrBtnImporter');
  const mots  = (state.ocr.data && state.ocr.data.mots) || [];

  wrap.innerHTML = '';
  mots.forEach(w => {
    const chip = document.createElement('button');
    chip.className = 'ocr-chip' + (state.ocr.sel.has(w) ? ' on' : '');
    chip.textContent = w;
    chip.addEventListener('click', () => {
      state.ocr.sel.has(w) ? state.ocr.sel.delete(w) : state.ocr.sel.add(w);
      renderOcrChips();
    });
    wrap.appendChild(chip);
  });

  const n = state.ocr.sel.size;
  count.innerHTML = n > 0
    ? `<strong>${n}</strong> mot${n !== 1 ? 's' : ''} sélectionné${n !== 1 ? 's' : ''}`
    : 'Appuyez sur les mots pour les sélectionner';
  btn.textContent = `Importer (${n})`;
  btn.disabled = n === 0;
}

/* ── Sheet ── */
function renderSheet() {
  const overlay  = document.getElementById('sheetOverlay');
  const formDiv  = document.getElementById('sheetForm');
  const detailDiv = document.getElementById('sheetDetail');

  if (!state.sheet) {
    overlay.style.display = 'none';
    return;
  }
  overlay.style.display = '';
  formDiv.style.display   = (state.sheet === 'add' || state.sheet === 'edit') ? '' : 'none';
  detailDiv.style.display = (state.sheet === 'detail') ? '' : 'none';

  if (state.sheet === 'add' || state.sheet === 'edit') {
    document.getElementById('sheetFormTitle').textContent =
      state.sheet === 'edit' ? 'Modifier' : 'Nouveau mot';
    document.getElementById('sheetFormSave').textContent =
      state.sheet === 'edit' ? 'Enregistrer' : 'Ajouter';
    document.getElementById('formMot').value = state.form.mot;
    document.getElementById('formDef').value = state.form.definition;
    document.getElementById('sheetFormSave').disabled = !state.form.mot.trim();
    renderCatGrid();
    renderFormImg();
  }

  if (state.sheet === 'detail' && state.selectedMot) {
    const m = state.selectedMot;
    const cc = catColor(m.categorie);

    // image
    const detailImg = document.getElementById('detailImg');
    if (m.image) { detailImg.src = m.image; detailImg.style.display = ''; }
    else         { detailImg.style.display = 'none'; }

    document.getElementById('detailWord').textContent = m.mot;

    const tag = document.getElementById('detailTag');
    tag.textContent = catEmoji(m.categorie) + ' ' + m.categorie;
    tag.style.setProperty('--cc', cc);
    tag.style.borderColor = cc;
    tag.style.color = cc;

    document.getElementById('detailDef').innerHTML =
      m.definition || '<em style="opacity:.5">Pas de définition</em>';
    document.getElementById('detailDate').textContent = 'Ajouté le ' + fmtDate(m.date);

    const favBtn = document.getElementById('detailFavBtn');
    favBtn.className = 'detail-fav-btn' + (m.favori ? ' on' : '');
    favBtn.textContent = m.favori ? '★ Favori' : '★ Ajouter aux favoris';
  }
}

/* ── RENDER GLOBAL ── */
function render() {
  renderTab();
  renderFilters();
  renderCards();
  renderBadge();
  renderSheet();
  renderOcrStep();
}

/* ══════════════════════════════════════════
   ACTIONS
   ══════════════════════════════════════════ */

function openSheet(type, mot) {
  state.sheet = type;
  state.selectedMot = mot || null;
  if (type === 'add')  state.form = { mot: '', definition: '', categorie: 'vocabulaire', image: null };
  if (type === 'edit' && mot) state.form = { mot: mot.mot, definition: mot.definition, categorie: mot.categorie, image: mot.image || null };
  render();
}

function closeSheet() {
  state.sheet = null;
  state.selectedMot = null;
  render();
}

function saveMot() {
  if (!state.form.mot.trim()) return;
  if (state.sheet === 'edit' && state.selectedMot) {
    state.mots = state.mots.map(m =>
      m.id === state.selectedMot.id ? { ...m, ...state.form } : m
    );
  } else {
    const n = { id: uid(), ...state.form, date: today(), favori: false };
    state.mots = [n, ...state.mots];
    state.newId = n.id;
    setTimeout(() => { state.newId = null; renderCards(); }, 900);
  }
  saveMots();
  closeSheet();
}

function deleteMot(id) {
  state.mots = state.mots.filter(m => m.id !== id);
  saveMots();
  closeSheet();
}

function toggleFav(id) {
  state.mots = state.mots.map(m => m.id === id ? { ...m, favori: !m.favori } : m);
  if (state.selectedMot && state.selectedMot.id === id) {
    state.selectedMot = { ...state.selectedMot, favori: !state.selectedMot.favori };
  }
  saveMots();
  render();
}

function switchTab(tab) {
  state.tab = tab;
  state.search = '';
  document.getElementById('searchBox').value = '';
  render();
}

/* ── OCR actions ── */
async function loadOcrImg(file) {
  if (!file || !file.type.startsWith('image/')) return;
  state.ocr.mime = file.type;
  const data = await readFile(file);
  state.ocr.img  = data;
  state.ocr.b64  = data.split(',')[1];
  state.ocr.step = 'ready';
  renderOcrStep();
}

async function runOCR() {
  state.ocr.step = 'loading';
  renderOcrStep();
  try {
    const d = await extraireTexteImage(state.ocr.b64, state.ocr.mime);
    state.ocr.data = d;
    state.ocr.sel  = new Set();
    state.ocr.step = 'result';
  } catch(e) {
    console.error(e);
    state.ocr.step = 'error';
  }
  renderOcrStep();
}

function resetOCR() {
  state.ocr = { step:'pick', img:null, b64:null, mime:'image/jpeg', data:null, sel:new Set() };
  renderOcrStep();
}

function importOcrWords() {
  const nouveaux = [...state.ocr.sel].map(w => ({
    id: uid(), mot: w, definition: '', categorie: 'vocabulaire',
    date: today(), favori: false, image: state.ocr.img
  }));
  state.mots = [...nouveaux, ...state.mots];
  saveMots();
  resetOCR();
  switchTab('home');
}

/* ══════════════════════════════════════════
   EVENT LISTENERS
   ══════════════════════════════════════════ */
function bindEvents() {

  /* ── Clock ── */
  updateClock();
  setInterval(updateClock, 10000);

  /* ── Bottom nav ── */
  document.getElementById('navHome').addEventListener('click',    () => switchTab('home'));
  document.getElementById('navFavoris').addEventListener('click', () => switchTab('favoris'));
  document.getElementById('navOcr').addEventListener('click',     () => switchTab('ocr'));
  document.getElementById('navFab').addEventListener('click',     () => openSheet('add'));

  /* ── Search ── */
  document.getElementById('searchBox').addEventListener('input', e => {
    state.search = e.target.value;
    renderCards();
  });

  /* ── Sheet form ── */
  document.getElementById('sheetFormClose').addEventListener('click',  closeSheet);
  document.getElementById('sheetFormCancel').addEventListener('click', closeSheet);
  document.getElementById('sheetFormSave').addEventListener('click',   saveMot);

  document.getElementById('formMot').addEventListener('input', e => {
    state.form.mot = e.target.value;
    document.getElementById('sheetFormSave').disabled = !e.target.value.trim();
  });
  document.getElementById('formDef').addEventListener('input', e => {
    state.form.definition = e.target.value;
  });

  /* Form image */
  document.getElementById('formImgInput').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    const data = await readFile(file);
    state.form.image = data;
    renderFormImg();
    e.target.value = '';
  });
  document.getElementById('imgPickerRemove').addEventListener('click', e => {
    e.stopPropagation();
    state.form.image = null;
    renderFormImg();
  });

  /* ── Sheet overlay click-outside ── */
  document.getElementById('sheetOverlay').addEventListener('click', e => {
    if (e.target === document.getElementById('sheetOverlay')) closeSheet();
  });

  /* ── Detail sheet ── */
  document.getElementById('sheetDetailClose').addEventListener('click', closeSheet);
  document.getElementById('detailCloseBtn').addEventListener('click',   closeSheet);
  document.getElementById('detailFavBtn').addEventListener('click', () => {
    if (state.selectedMot) toggleFav(state.selectedMot.id);
  });
  document.getElementById('detailEditBtn').addEventListener('click', () => {
    const mot = state.selectedMot;
    closeSheet();
    setTimeout(() => openSheet('edit', mot), 50);
  });
  document.getElementById('detailDeleteBtn').addEventListener('click', () => {
    if (state.selectedMot) deleteMot(state.selectedMot.id);
  });

  /* ── OCR ── */
  document.getElementById('ocrFileInput').addEventListener('change', e => {
    loadOcrImg(e.target.files[0]);
    e.target.value = '';
  });
  document.getElementById('ocrZone').addEventListener('click', () => {
    document.getElementById('ocrFileInput').click();
  });
  document.getElementById('ocrBtnAnalyser').addEventListener('click',     runOCR);
  document.getElementById('ocrBtnRechoisir').addEventListener('click',    resetOCR);
  document.getElementById('ocrBtnRetry').addEventListener('click',        () => { state.ocr.step = 'ready'; renderOcrStep(); });
  document.getElementById('ocrBtnRecommencer').addEventListener('click',  resetOCR);
  document.getElementById('ocrBtnImporter').addEventListener('click',     importOcrWords);
}

/* ══════════════════════════════════════════
   INIT
   ══════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  state.mots = loadMots();
  bindEvents();
  render();
});
