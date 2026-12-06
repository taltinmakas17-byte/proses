/* Proses Defteri · çevrimdışı PWA. Veriler IndexedDB'de, yalnızca bu cihazda. */
'use strict';
{
const VERSION = '1.1.0';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const low = s => String(s ?? '').toLocaleLowerCase('tr');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const T = (...a) => a.map(x => { const [k, u] = x.split('|'); return { k, v: '', u: u || '' }; });
const TPL = {
  'Temizlik': T('Yöntem', 'Süre|dk', 'Sıcaklık|°C'),
  'Termal oksidasyon': T('Sıcaklık|°C', 'Süre|dk', 'Ortam', 'Hedef kalınlık|nm', 'Ölçülen kalınlık|nm'),
  'Resist kaplama': T('Resist', 'Spin hızı|rpm', 'Spin süresi|s', 'Soft bake|°C', 'Bake süresi|s', 'Kalınlık|nm'),
  'FE-SPL yazım': T('Uç ID', 'Bias gerilimi|V', 'Emisyon akımı|pA', 'Yazım hızı|µm/s', 'Hat aralığı|nm', 'Desen', 'Bağıl nem|%'),
  'DWL yazım': T('Write head', 'Doz|mJ/cm²', 'Odak (defocus)', 'Desen dosyası'),
  'Geliştirme': T('Developer', 'Süre|s', 'Sıcaklık|°C'),
  'RIE / kuru aşındırma': T('Gazlar', 'Akışlar|sccm', 'RF güç|W', 'ICP güç|W', 'Basınç|mTorr', 'Süre|s', 'Derinlik|nm'),
  'Islak aşındırma': T('Çözelti', 'Konsantrasyon', 'Süre|s', 'Sıcaklık|°C'),
  'Metal kaplama': T('Yöntem', 'Metal', 'Kalınlık|nm', 'Hız|Å/s'),
  'Lift-off': T('Çözücü', 'Süre|dk', 'Ultrasonik'),
  'Tavlama': T('Sıcaklık|°C', 'Süre|dk', 'Ortam'),
  'SEM / AFM karakterizasyon': T('Cihaz', 'Ölçülen boyut|nm', 'Büyütme'),
  'Elektriksel ölçüm': T('Vds|V', 'Vg aralığı|V', 'Ion/Ioff', 'SS|mV/dec', 'Vth|V'),
  'Diğer': []
};
const TYPES = Object.keys(TPL), STAT = ['Aktif', 'Beklemede', 'Tamamlandı', 'Hurda'], RES = { iyi: 'İyi', orta: 'Orta', kotu: 'Kötü' };
const ls = { get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

/* ---------- IndexedDB ---------- */
const store = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('proses-defteri', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('samples', { keyPath: 'id' });
        d.createObjectStore('steps', { keyPath: 'id' }).createIndex('sampleId', 'sampleId');
        d.createObjectStore('files', { keyPath: 'id' });
      };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('Uygulama başka bir sekmede açık; o sekmeyi kapatıp yeniden dene.'));
    });
  },
  run(names, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(names, mode);
      const out = fn(Array.isArray(names) ? Object.fromEntries(names.map(n => [n, t.objectStore(n)])) : t.objectStore(names));
      t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('İşlem iptal edildi'));
    });
  },
  all(n) { return this.run(n, 'readonly', s => s.getAll()); },
  get(n, id) { return this.run(n, 'readonly', s => s.get(id)); },
  put(n, v) { return this.run(n, 'readwrite', s => { s.put(v); }); },
  del(n, id) { return this.run(n, 'readwrite', s => { s.delete(id); }); }
};

let S = [], P = [], sel = null, q = '', cmpType = 'RIE / kuru aşındırma', sortK = 'date', sortD = -1;
const urls = new Map();
const note = t => { $('#note').textContent = t || ''; };
const me = () => ls.get('pd-me');

$('#fStat').insertAdjacentHTML('beforeend', STAT.map(s => `<option>${s}</option>`).join(''));
$('#fS').status.innerHTML = STAT.map(s => `<option>${s}</option>`).join('');
$('#fP').type.innerHTML = TYPES.map(s => `<option>${esc(s)}</option>`).join('');
$('#cmpType').innerHTML = TYPES.filter(t => t !== 'Diğer').map(s => `<option>${esc(s)}</option>`).join('');
$('#cmpType').value = cmpType;

const stepsOf = id => P.filter(p => p.sampleId === id).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.createdAt || 0) - (b.createdAt || 0));
const stepTxt = p => low([p.type, p.equipment, p.operator, p.notes, RES[p.result], ...(p.params || []).flatMap(x => [x.k, x.v, x.u])].join(' '));
const smpTxt = s => low([s.code, s.name, s.substrate, s.project, s.status, s.owner, s.notes, ...(s.tags || [])].join(' '));
const hit = p => q && stepTxt(p).includes(q);
const fmtP = x => (x.v ?? '') + (x.u && x.v !== '' ? ' ' + x.u : '');

/* ---------- rendering ---------- */
function visible() {
  const fp = $('#fProj').value, fs = $('#fStat').value;
  return S.filter(s => (!fp || s.project === fp) && (!fs || s.status === fs) && (!q || smpTxt(s).includes(q) || P.some(p => p.sampleId === s.id && hit(p))))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
function renderList() {
  const projs = [...new Set(S.map(s => s.project).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'));
  const fp = $('#fProj').value;
  $('#fProj').innerHTML = '<option value="">Tüm projeler</option>' + projs.map(p => `<option>${esc(p)}</option>`).join('');
  $('#fProj').value = projs.includes(fp) ? fp : '';
  $('#projList').innerHTML = projs.map(p => `<option value="${esc(p)}">`).join('');
  $('#eqList').innerHTML = [...new Set(P.map(p => p.equipment).filter(Boolean))].map(e => `<option value="${esc(e)}">`).join('');
  const v = visible();
  $('#list').innerHTML = v.length ? v.map(s => {
    const n = P.filter(p => p.sampleId === s.id).length;
    return `<button class="card" role="option" data-id="${esc(s.id)}" aria-selected="${s.id === sel}"><b>${esc(s.code)}</b><span class="nm">${esc(s.name)}</span><span class="meta"><span class="pill st-${esc(s.status)}">${esc(s.status)}</span>${s.project ? `<span>${esc(s.project)}</span>` : ''}${s.owner ? `<span>${esc(s.owner)}</span>` : ''}<span>${n} adım</span></span></button>`;
  }).join('') : `<div class="empty">${S.length ? 'Eşleşen numune yok.' : 'Henüz numune yok. "+ Yeni numune" ile başla ya da bir yedeği "İçe aktar" ile yükle. Veriler yalnızca bu cihazda saklanır.'}</div>`;
}
function thumb(f, mode) {
  const isImg = (f.type || '').startsWith('image/');
  const x = mode === 'edit' ? ` data-rm="${esc(f.id)}" title="Kaldır"` : ` data-ph="${esc(f.id)}" data-name="${esc(f.name)}" data-img="${isImg ? 1 : ''}" title="${esc(f.name)}"`;
  return isImg ? `<button type="button"${x}><img data-fid="${esc(f.id)}" alt="${esc(f.name)}"></button>` : `<button type="button" class="file"${x}>PDF · ${esc(f.name)}</button>`;
}
async function fileURL(id) {
  if (urls.has(id)) return urls.get(id);
  const f = await store.get('files', id);
  if (!f) return '';
  const u = URL.createObjectURL(f.blob); urls.set(id, u); return u;
}
function hydrate(root) { root.querySelectorAll('img[data-fid]:not([src])').forEach(async img => { const u = await fileURL(img.dataset.fid); if (u) img.src = u; }); }

function renderDetail() {
  const s = S.find(x => x.id === sel), el = $('#detail');
  $('#viewS').classList.toggle('open', !!s);
  if (!s) {
    el.innerHTML = S.length ? `<div class="blank"><h2>Bir numune seç</h2><p>Soldan bir numune seçerek proses akışını gör ya da yeni bir numune ekle.</p></div>`
      : `<div class="blank"><h2>İlk numuneni ekle</h2><p>Her numune, cleanroom'da yanında taşınan bir traveler kartı gibi tutulur: temizlikten elektriksel ölçüme kadar her adım, parametreleri ve fotoğraflarıyla. Veriler yalnızca bu cihazda saklanır.</p><div class="row"><button class="pri" data-act="newS">+ Yeni numune</button><button data-act="import">Yedekten içe aktar</button></div></div>`;
    return;
  }
  const st = stepsOf(s.id);
  el.innerHTML = `<button class="back" data-act="back">← Numuneler</button><article class="trav">
  <header class="th"><div><div class="code">${esc(s.code)}</div><h2>${esc(s.name)}</h2><div class="meta"><span class="pill st-${esc(s.status)}">${esc(s.status)}</span>${s.substrate ? `<span>Alttaş: <b>${esc(s.substrate)}</b></span>` : ''}${s.project ? `<span>Proje: <b>${esc(s.project)}</b></span>` : ''}${s.owner ? `<span>Sorumlu: <b>${esc(s.owner)}</b></span>` : ''}${s.created ? `<span>Başlangıç: <b class="mono">${esc(s.created)}</b></span>` : ''}${(s.tags || []).length ? `<span>${s.tags.map(esc).join(' · ')}</span>` : ''}</div></div>
  <div class="acts"><button data-act="editS">Düzenle</button><button data-act="shareS" title="Bu numuneyi dosya olarak gönder">Paylaş</button><button data-act="cloneS" title="Aynı adımlarla yeni numune oluşturur">Akışı kopyala</button><button data-act="delS">Sil</button></div>
  ${s.notes ? `<p class="nt">${esc(s.notes)}</p>` : ''}</header>
  <ol class="steps">${st.map((p, i) => `<li class="step${hit(p) ? ' hit' : ''}" data-id="${esc(p.id)}"><div class="sd">${esc(p.date || '—')}<span>adım ${i + 1}</span></div>
   <div><h3>${esc(p.type)}${p.equipment ? `<span class="eq">${esc(p.equipment)}</span>` : ''}${p.operator ? `<span class="eq">· ${esc(p.operator)}</span>` : ''}${p.result ? `<span class="res res-${esc(p.result)}">${esc(RES[p.result] || p.result)}</span>` : ''}</h3>
   ${(p.params || []).some(x => x.v !== '') ? `<dl class="prm">${p.params.filter(x => x.v !== '').map(x => `<div><dt>${esc(x.k)}</dt><dd>${esc(fmtP(x))}</dd></div>`).join('')}</dl>` : ''}
   ${p.notes ? `<p>${esc(p.notes)}</p>` : ''}
   ${(p.photos || []).length ? `<div class="ph">${p.photos.map(f => thumb(f, 'view')).join('')}</div>` : ''}</div>
   <div class="sa"><button data-act="editP">Düzenle</button><button data-act="dupP" title="Aynı parametrelerle bugüne yeni adım">Tekrarla</button><button data-act="delP">Sil</button></div></li>`).join('')}</ol>
  <div class="addrow">${st.length ? '' : '<p class="empty" style="margin-top:0">Bu numunede henüz adım yok.</p>'}<button class="pri" data-act="addP">+ Adım ekle</button></div></article>`;
  hydrate(el);
}
function renderCompare() {
  const smp = id => S.find(s => s.id === id) || {};
  const rows = P.filter(p => p.type === cmpType && (!q || hit(p) || smpTxt(smp(p.sampleId)).includes(q)));
  const keys = TPL[cmpType].map(t => t.k);
  rows.forEach(p => (p.params || []).forEach(x => { if (x.v !== '' && !keys.includes(x.k)) keys.push(x.k); }));
  const used = keys.filter(k => rows.some(p => (p.params || []).some(x => x.k === k && x.v !== '')));
  const val = (p, k) => {
    if (k === 'code') return smp(p.sampleId).code || '?';
    if (k === 'date' || k === 'equipment' || k === 'operator') return p[k] || '';
    if (k === 'result') return ({ iyi: 3, orta: 2, kotu: 1 })[p.result] || 0;
    const x = (p.params || []).find(x => x.k === k); return x ? x.v : '';
  };
  const isNum = v => v !== '' && !isNaN(Number(v));
  rows.sort((a, b) => { const A = val(a, sortK), B = val(b, sortK); return (isNum(A) && isNum(B) ? A - B : String(A).localeCompare(String(B), 'tr', { numeric: true })) * sortD; });
  const cnt = r => rows.filter(p => p.result === r).length;
  $('#cmpSum').innerHTML = `<span><b>${rows.length}</b>adım</span><span><b style="color:var(--ok)">${cnt('iyi')}</b>iyi</span><span><b style="color:var(--mid)">${cnt('orta')}</b>orta</span><span><b style="color:var(--bad)">${cnt('kotu')}</b>kötü</span>`;
  if (!rows.length) { $('#cmpTbl').innerHTML = `<p class="empty">Bu türde kayıtlı adım yok${q ? ' (arama filtresi açık)' : ''}.</p>`; return; }
  const unit = k => { const x = TPL[cmpType].find(t => t.k === k); return x && x.u ? ` (${x.u})` : ''; };
  const cols = [['code', 'Numune'], ['date', 'Tarih'], ['equipment', 'Ekipman'], ['operator', 'Operatör'], ...used.map(k => [k, k + unit(k)]), ['result', 'Sonuç']];
  const th = ([k, l]) => `<th data-k="${esc(k)}"${sortK === k ? ` aria-sort="${sortD > 0 ? 'ascending' : 'descending'}"` : ''}>${esc(l)}</th>`;
  $('#cmpTbl').innerHTML = `<table><thead><tr>${cols.map(th).join('')}<th>Not</th></tr></thead><tbody>${rows.map(p => `<tr data-s="${esc(p.sampleId)}"><td class="mono">${esc(smp(p.sampleId).code)}</td><td class="mono" style="white-space:nowrap">${esc(p.date)}</td><td>${esc(p.equipment)}</td><td>${esc(p.operator)}</td>${used.map(k => { const x = (p.params || []).find(x => x.k === k); return `<td class="n">${x ? esc(x.v) : ''}</td>`; }).join('')}<td>${p.result ? `<span class="res res-${esc(p.result)}">${esc(RES[p.result])}</span>` : ''}</td><td class="nt">${esc((p.notes || '').slice(0, 120))}</td></tr>`).join('')}</tbody></table>`;
}
const view = () => location.hash === '#karsilastir' ? 'c' : 's';
function render() {
  const v = view();
  $('#viewS').hidden = v !== 's'; $('#viewC').hidden = v !== 'c';
  $('#tabS').toggleAttribute('aria-current', false); $('#tabC').toggleAttribute('aria-current', false);
  (v === 's' ? $('#tabS') : $('#tabC')).setAttribute('aria-current', 'page');
  if (v === 's') { renderList(); renderDetail(); } else renderCompare();
}
addEventListener('hashchange', render);
let qt; $('#q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { q = low(e.target.value.trim()); render(); }, 150); });
$('#fProj').addEventListener('change', render); $('#fStat').addEventListener('change', render);
$('#cmpType').addEventListener('change', e => { cmpType = e.target.value; render(); });
$('#cmpTbl').addEventListener('click', e => {
  const h = e.target.closest('th[data-k]');
  if (h) { if (sortK === h.dataset.k) sortD *= -1; else { sortK = h.dataset.k; sortD = 1; } renderCompare(); return; }
  const r = e.target.closest('tr[data-s]'); if (r) { sel = r.dataset.s; location.hash = 'numuneler'; render(); }
});
$('#list').addEventListener('click', e => { const c = e.target.closest('.card'); if (c) { sel = c.dataset.id; render(); if (matchMedia('(max-width:900px)').matches) scrollTo(0, 0); } });

/* ---------- writes ---------- */
let persistAsked = false;
async function persist() { if (persistAsked) return; persistAsked = true; try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch {} }
async function putSample(s) { await store.put('samples', s); const i = S.findIndex(x => x.id === s.id); if (i < 0) S.push(s); else S[i] = s; persist(); }
async function putStep(p) { await store.put('steps', p); const i = P.findIndex(x => x.id === p.id); if (i < 0) P.push(p); else P[i] = p; }
async function delFile(id) { try { await store.del('files', id); } catch {} if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); } }
async function delStep(p) { await store.del('steps', p.id); for (const f of p.photos || []) await delFile(f.id); P = P.filter(x => x.id !== p.id); }
async function touch(id) { const s = S.find(x => x.id === id); if (s) await putSample({ ...s, updatedAt: Date.now() }); }
const errMsg = e => e?.name === 'QuotaExceededError' ? 'Cihazda yer kalmadı: bazı fotoğrafları ya da eski numuneleri silmen gerekiyor.' : 'Kaydedilemedi: ' + (e?.message || e);

/* ---------- dialogs ---------- */
function ask(title, text, ok = 'Sil') {
  return new Promise(r => { const d = $('#dlgC'); $('#cTitle').textContent = title; $('#cText').textContent = text; $('#cOk').textContent = ok; d.returnValue = ''; d.onclose = () => r(d.returnValue === 'ok'); d.showModal(); });
}
function nextCode() {
  const y = new Date().getFullYear(), re = new RegExp('^S-' + y + '-(\\d+)$'); let m = 0;
  S.forEach(s => { const x = re.exec(s.code || ''); if (x) m = Math.max(m, +x[1]); });
  return `S-${y}-${String(m + 1).padStart(3, '0')}`;
}
let editS = null;
function openS(s) {
  editS = s || null; const f = $('#fS');
  $('#dlgSTitle').textContent = s ? 'Numuneyi düzenle' : 'Yeni numune'; $('#errS').textContent = '';
  f.code.value = s ? s.code : nextCode(); f.name.value = s?.name || ''; f.substrate.value = s?.substrate || '';
  f.project.value = s ? (s.project || '') : ($('#fProj').value || ''); f.status.value = s?.status || 'Aktif';
  f.created.value = s ? (s.created || '') : today(); f.owner.value = s ? (s.owner || '') : me();
  f.tags.value = (s?.tags || []).join(', '); f.notes.value = s?.notes || '';
  $('#dlgS').showModal();
}
$('#fS').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'ok') return; e.preventDefault(); const f = e.target;
  const code = f.code.value.trim();
  if (S.some(s => s.code === code && s.id !== editS?.id)) { $('#errS').textContent = 'Bu kod zaten kullanılıyor.'; return; }
  const d = { ...(editS || {}), id: editS?.id || uid(), code, name: f.name.value.trim(), substrate: f.substrate.value.trim(), project: f.project.value.trim(), status: f.status.value, created: f.created.value, owner: f.owner.value.trim(), tags: f.tags.value.split(',').map(t => t.trim()).filter(Boolean), notes: f.notes.value.trim(), updatedAt: Date.now() };
  try { await putSample(d); sel = d.id; $('#dlgS').close(); render(); } catch (err) { $('#errS').textContent = errMsg(err); }
});

let editP = null, photos = [], fresh = [];
const paramRow = x => `<div class="prow"><input placeholder="Parametre" value="${esc(x.k)}" aria-label="Parametre adı"><input placeholder="Değer" class="mono" value="${esc(x.v)}" aria-label="Değer"><input placeholder="Birim" value="${esc(x.u)}" aria-label="Birim"><button type="button" class="ghost" data-rmp title="Satırı sil" aria-label="Satırı sil">×</button></div>`;
const readParams = () => [...document.querySelectorAll('#prows .prow')].map(r => { const i = r.querySelectorAll('input'); return { k: i[0].value.trim(), v: i[1].value.trim(), u: i[2].value.trim() }; }).filter(x => x.k);
const setParams = list => { $('#prows').innerHTML = list.map(paramRow).join(''); };
const drawPh = () => { $('#dlgPh').innerHTML = photos.map(f => thumb(f, 'edit')).join(''); hydrate($('#dlgPh')); };
function openP(p, dup) {
  editP = dup ? null : (p || null); photos = dup ? [] : [...(p?.photos || [])]; fresh = [];
  const f = $('#fP');
  $('#dlgPTitle').textContent = editP ? 'Adımı düzenle' : dup ? 'Adımı tekrarla' : 'Adım ekle';
  $('#errP').textContent = ''; $('#phMsg').textContent = ''; $('#phIn').value = '';
  f.type.value = p?.type || 'Temizlik'; f.date.value = dup || !p ? today() : (p.date || '');
  f.equipment.value = p?.equipment || ''; f.operator.value = editP ? (p.operator || '') : me();
  f.result.value = dup ? '' : (p?.result || ''); f.notes.value = dup ? '' : (p?.notes || '');
  setParams(p ? (p.params || []).map(x => ({ ...x })) : TPL[f.type.value].map(x => ({ ...x })));
  drawPh(); $('#dlgP').showModal();
}
$('#fP').type.addEventListener('change', e => {
  const cur = readParams(), tp = TPL[e.target.value];
  const merged = tp.map(t => { const m = cur.find(c => c.k === t.k); return m && m.v !== '' ? { ...m } : { ...t }; });
  cur.forEach(c => { if (c.v !== '' && !merged.some(m => m.k === c.k)) merged.push(c); });
  setParams(merged);
});
$('#addParam').addEventListener('click', () => { $('#prows').insertAdjacentHTML('beforeend', paramRow({ k: '', v: '', u: '' })); $('#prows').lastElementChild.querySelector('input').focus(); });
$('#prows').addEventListener('click', e => { if (e.target.closest('[data-rmp]')) e.target.closest('.prow').remove(); });
$('#dlgPh').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { photos = photos.filter(f => f.id !== b.dataset.rm); drawPh(); } });
async function shrink(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.size < 600e3) return file;
  try {
    const bm = await createImageBitmap(file), k = Math.min(1, 2400 / Math.max(bm.width, bm.height));
    if (k === 1 && file.size < 4e6) return file;
    const c = document.createElement('canvas'); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
    c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .88)); return b || file;
  } catch { return file; }
}
$('#phIn').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  for (const [i, file] of files.entries()) {
    $('#phMsg').textContent = `Ekleniyor ${i + 1}/${files.length}: ${file.name}`;
    try {
      const b = await shrink(file), id = uid(), type = b.type || file.type || 'application/octet-stream';
      await store.put('files', { id, name: file.name, type, blob: b });
      photos.push({ id, name: file.name, type }); fresh.push(id); drawPh();
    } catch (err) { $('#phMsg').textContent = `${file.name} eklenemedi: ${errMsg(err)}`; return; }
  }
  $('#phMsg').textContent = '';
});
$('#fP').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'ok') return; e.preventDefault(); const f = e.target;
  const d = { id: editP?.id || uid(), sampleId: sel, type: f.type.value, date: f.date.value, equipment: f.equipment.value.trim(), operator: f.operator.value.trim(), result: f.result.value, notes: f.notes.value.trim(), params: readParams(), photos, createdAt: editP?.createdAt || Date.now(), updatedAt: Date.now() };
  try {
    const removed = (editP?.photos || []).filter(o => !photos.some(p => p.id === o.id));
    await putStep(d); fresh = []; await touch(sel); $('#dlgP').close();
    for (const r of removed) await delFile(r.id);
    render();
  } catch (err) { $('#errP').textContent = errMsg(err); }
});
$('#dlgP').addEventListener('close', async () => { const f = fresh; fresh = []; for (const id of f) await delFile(id); });

$('#detail').addEventListener('click', async e => {
  const ph = e.target.closest('[data-ph]');
  if (ph) {
    const u = await fileURL(ph.dataset.ph); if (!u) return;
    if (ph.dataset.img) { $('#lbImg').src = u; $('#lbImg').alt = ph.dataset.name; $('#lbName').textContent = ph.dataset.name; $('#dlgL').showModal(); }
    else window.open(u, '_blank', 'noopener');
    return;
  }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act, s = S.find(x => x.id === sel), p = P.find(x => x.id === b.closest('.step')?.dataset.id);
  try {
    if (act === 'back') { sel = null; render(); }
    else if (act === 'newS') openS();
    else if (act === 'import') openImport();
    else if (act === 'editS') openS(s);
    else if (act === 'addP') openP();
    else if (act === 'editP') openP(p);
    else if (act === 'dupP') openP(p, true);
    else if (act === 'shareS') shareSample(s);
    else if (act === 'delP') {
      if (await ask('Adımı sil', `"${p.type}" (${p.date || 'tarihsiz'}) adımı ve ${(p.photos || []).length} dosyası bu cihazdan kalıcı olarak silinecek. Geri alınamaz.`)) { await delStep(p); await touch(sel); render(); }
    } else if (act === 'delS') {
      const st = stepsOf(s.id);
      if (await ask('Numuneyi sil', `${s.code} ve ${st.length} adımı, tüm dosyalarıyla birlikte bu cihazdan kalıcı olarak silinecek. Geri alınamaz.`)) {
        for (const x of st) await delStep(x);
        await store.del('samples', s.id); S = S.filter(x => x.id !== s.id); sel = null; render();
      }
    } else if (act === 'cloneS') {
      const st = stepsOf(s.id);
      if (!await ask('Akışı kopyala', `${s.code} numunesindeki ${st.length} adım, parametreleriyle yeni bir numuneye kopyalanacak (sonuç, not ve fotoğraflar hariç).`, 'Kopyala')) return;
      const id = uid(), t = Date.now();
      await putSample({ id, code: nextCode(), name: s.name + ' (kopya)', substrate: s.substrate || '', project: s.project || '', status: 'Aktif', created: today(), owner: me() || s.owner || '', tags: [...(s.tags || [])], notes: '', updatedAt: t });
      for (const [i, x] of st.entries()) await putStep({ id: uid(), sampleId: id, type: x.type, date: '', equipment: x.equipment || '', operator: '', result: '', notes: '', params: (x.params || []).map(y => ({ ...y, v: y.v })), photos: [], createdAt: t + i, updatedAt: t });
      sel = id; render();
    }
  } catch (err) { note(errMsg(err)); }
});
$('#newSample').addEventListener('click', () => openS());

/* ---------- export / share ---------- */
const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
async function pack(samples, withFiles) {
  const ids = new Set(samples.map(s => s.id)), steps = P.filter(p => ids.has(p.sampleId)), files = [];
  if (withFiles) for (const p of steps) for (const f of p.photos || []) { const r = await store.get('files', f.id); if (r) files.push({ id: r.id, name: r.name, type: r.type, data: await blobToDataURL(r.blob) }); }
  return { app: 'proses-defteri', format: 1, exportedAt: new Date().toISOString(), exportedBy: me(), samples, steps, files };
}
function download(filename, blob) {
  const a = document.createElement('a'), u = URL.createObjectURL(blob);
  a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}
async function deliver(filename, blob, title) {
  const file = new File([blob], filename, { type: blob.type });
  const mobile = matchMedia('(pointer:coarse)').matches;
  if (mobile && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  download(filename, blob); return 'downloaded';
}
const slug = s => String(s).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '') || 'numune';
async function shareSample(s) {
  note('Numune dosyası hazırlanıyor…');
  try {
    const data = await pack([s], true);
    const r = await deliver(`${slug(s.code)}.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }), `${s.code} · Proses Defteri`);
    note(r === 'downloaded' ? `${s.code} dosyası indirildi. Karşı taraf "İçe aktar" ile kendi defterine ekleyebilir.` : '');
  } catch (err) { note('Paylaşılamadı: ' + (err?.message || err)); }
}
$('#exportBtn').addEventListener('click', async () => {
  $('#errX').textContent = '';
  const n = P.reduce((a, p) => a + (p.photos || []).length, 0);
  let est = ''; try { const e = await navigator.storage.estimate(); est = ` · cihazda kullanılan alan ≈ ${(e.usage / 1048576).toFixed(1)} MB`; } catch {}
  $('#xInfo').textContent = `${S.length} numune, ${P.length} adım, ${n} dosya${est}`;
  $('#dlgX').showModal();
});
$('#xJson').addEventListener('click', async () => {
  $('#errX').textContent = 'Hazırlanıyor…';
  try {
    const data = await pack(S, $('#xPh').checked);
    await deliver(`proses-defteri-yedek-${today()}.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }), 'Proses Defteri yedeği');
    ls.set('pd-lastBackup', today()); $('#errX').textContent = '';
  } catch (err) { $('#errX').textContent = 'Yedek alınamadı: ' + (err?.message || err); }
});
$('#xCsv').addEventListener('click', () => {
  const c = v => { v = String(v ?? ''); return /[",;\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const lines = [['numune', 'numune_adi', 'proje', 'tarih', 'adim', 'ekipman', 'operator', 'sonuc', 'parametreler', 'notlar'].join(',')];
  S.forEach(s => stepsOf(s.id).forEach(p => lines.push([s.code, s.name, s.project, p.date, p.type, p.equipment, p.operator, RES[p.result] || '', (p.params || []).filter(x => x.v !== '').map(x => `${x.k}=${fmtP(x)}`).join('; '), p.notes].map(c).join(','))));
  deliver(`proses-adimlari-${today()}.csv`, new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' }), 'Proses adımları');
});

/* ---------- import ---------- */
let pending = null;
function openImport() { pending = null; $('#iFile').value = ''; $('#iSum').textContent = ''; $('#errI').textContent = ''; $('#iOk').disabled = true; $('#dlgI').showModal(); }
$('#importBtn').addEventListener('click', openImport);
const obj = v => v && typeof v === 'object' && !Array.isArray(v);
$('#iFile').addEventListener('change', async e => {
  pending = null; $('#iOk').disabled = true; $('#errI').textContent = ''; $('#iSum').textContent = '';
  const file = e.target.files[0]; if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    if (!obj(d) || !Array.isArray(d.samples) || !Array.isArray(d.steps)) throw new Error('Bu bir Proses Defteri dosyası değil.');
    const samples = d.samples.filter(s => obj(s) && typeof s.id === 'string' && s.id && typeof s.code === 'string');
    const sids = new Set(samples.map(s => s.id));
    const steps = d.steps.filter(p => obj(p) && typeof p.id === 'string' && p.id && sids.has(p.sampleId));
    const files = (Array.isArray(d.files) ? d.files : []).filter(f => obj(f) && typeof f.id === 'string' && typeof f.data === 'string' && f.data.startsWith('data:'));
    let nNew = 0, nUpd = 0, nSame = 0;
    for (const s of samples) { const cur = S.find(x => x.id === s.id); if (!cur) nNew++; else if ((s.updatedAt || 0) > (cur.updatedAt || 0)) nUpd++; else nSame++; }
    pending = { samples, steps, files };
    const by = typeof d.exportedBy === 'string' && d.exportedBy ? ` (${d.exportedBy} tarafından)` : '';
    $('#iSum').textContent = `Dosyada ${samples.length} numune, ${steps.length} adım, ${files.length} fotoğraf/dosya var${by}. Yeni: ${nNew}, güncellenecek: ${nUpd}, zaten güncel: ${nSame}.`;
    $('#iOk').disabled = !(nNew + nUpd);
    if (!(nNew + nUpd)) $('#iSum').textContent += ' Eklenecek bir şey yok.';
  } catch (err) { $('#errI').textContent = err instanceof SyntaxError ? 'Dosya okunamadı (geçerli bir JSON değil).' : (err?.message || String(err)); }
});
$('#fI').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'ok' || !pending) return; e.preventDefault();
  $('#iOk').disabled = true; $('#errI').textContent = '';
  try {
    const fileMap = new Map(pending.files.map(f => [f.id, f]));
    let added = 0, updated = 0, lastId = null;
    for (const s0 of pending.samples) {
      const cur = S.find(x => x.id === s0.id);
      if (cur && (s0.updatedAt || 0) <= (cur.updatedAt || 0)) continue;
      const s = { id: s0.id, code: String(s0.code), name: String(s0.name || ''), substrate: String(s0.substrate || ''), project: String(s0.project || ''), status: STAT.includes(s0.status) ? s0.status : 'Aktif', created: String(s0.created || ''), owner: String(s0.owner || ''), tags: Array.isArray(s0.tags) ? s0.tags.map(String) : [], notes: String(s0.notes || ''), updatedAt: Number(s0.updatedAt) || Date.now() };
      if (S.some(x => x.code === s.code && x.id !== s.id)) s.code += '-' + (slug(s.owner) || 'ithal');
      if (cur) for (const old of stepsOf(cur.id)) if (!pending.steps.some(p => p.id === old.id)) await delStep(old);
      for (const p0 of pending.steps.filter(p => p.sampleId === s.id)) {
        const photos = [];
        for (const f of Array.isArray(p0.photos) ? p0.photos : []) {
          if (!obj(f) || typeof f.id !== 'string') continue;
          const have = await store.get('files', f.id), src = fileMap.get(f.id);
          if (!have && src) { const blob = await (await fetch(src.data)).blob(); await store.put('files', { id: f.id, name: String(src.name || f.name || 'dosya'), type: String(src.type || blob.type), blob }); }
          if (have || src) photos.push({ id: f.id, name: String(f.name || src?.name || 'dosya'), type: String(f.type || src?.type || '') });
        }
        await putStep({ id: p0.id, sampleId: s.id, type: TYPES.includes(p0.type) ? p0.type : String(p0.type || 'Diğer'), date: String(p0.date || ''), equipment: String(p0.equipment || ''), operator: String(p0.operator || ''), result: RES[p0.result] ? p0.result : '', notes: String(p0.notes || ''), params: (Array.isArray(p0.params) ? p0.params : []).filter(obj).map(x => ({ k: String(x.k || ''), v: String(x.v ?? ''), u: String(x.u || '') })).filter(x => x.k), photos, createdAt: Number(p0.createdAt) || Date.now(), updatedAt: Number(p0.updatedAt) || Date.now() });
      }
      await putSample(s); cur ? updated++ : added++; lastId = s.id;
    }
    $('#dlgI').close();
    if (lastId) sel = lastId; location.hash = 'numuneler'; render();
    note(`İçe aktarıldı: ${added} yeni, ${updated} güncellenen numune.`);
  } catch (err) { $('#errI').textContent = errMsg(err); $('#iOk').disabled = false; }
});

/* ---------- settings / install ---------- */
$('#settingsBtn').addEventListener('click', async () => {
  const f = $('#fG'); f.me.value = me();
  let txt = 'Veriler yalnızca bu cihazda, bu tarayıcıda saklanıyor.';
  try { const e = await navigator.storage.estimate(); txt += ` Kullanılan: ${(e.usage / 1048576).toFixed(1)} MB / kullanılabilir ≈ ${(e.quota / 1073741824).toFixed(1)} GB.`; } catch {}
  let per = false; try { per = await navigator.storage.persisted(); } catch {}
  txt += per ? ' Kalıcı depolama açık: tarayıcı yer açmak için bu verileri kendiliğinden silmez.' : ' Kalıcı depolama kapalı: tarayıcı yer darlığında verileri silebilir. Aşağıdaki düğmeyle açmayı dene ve yine de düzenli yedek al.';
  const lb = ls.get('pd-lastBackup'); txt += lb ? ` Son yedek: ${lb}.` : ' Henüz yedek alınmadı.';
  $('#gStore').textContent = txt; $('#gPersist').hidden = per;
  $('#gVer').textContent = `Sürüm ${VERSION}`;
  $('#dlgG').showModal();
});
$('#gPersist').addEventListener('click', async () => {
  let ok = false; try { ok = await navigator.storage.persist(); } catch {}
  $('#gPersist').textContent = ok ? 'Kalıcı depolama açıldı' : 'Tarayıcı izin vermedi (önce uygulamayı ana ekrana kurmayı dene)';
});
$('#fG').addEventListener('submit', e => { if (e.submitter?.value === 'ok') ls.set('pd-me', e.target.me.value.trim()); });
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#installBtn').hidden = false; });
$('#installBtn').addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch {} installEvt = null; $('#installBtn').hidden = true; });
addEventListener('appinstalled', () => { $('#installBtn').hidden = true; });

/* ---------- update notice ---------- */
async function checkVersion() {
  try {
    const r = await fetch('version.json', { cache: 'no-store' }); if (!r.ok) return;
    const v = (await r.json()).version;
    if (typeof v === 'string' && v !== VERSION) showUpdate(v);
  } catch {}
}
function showUpdate(v) {
  const n = $('#note'); if (n.querySelector('button')) return; n.textContent = `Yeni sürüm hazır (${v}). `;
  const b = document.createElement('button'); b.textContent = 'Yenile'; b.className = 'pri'; b.style.cssText = 'min-height:36px;padding:4px 14px;margin-left:6px';
  b.addEventListener('click', async () => {
    b.disabled = true; b.textContent = 'Güncelleniyor…';
    try { await Promise.all(['./', './index.html', './app.js'].map(u => fetch(u, { cache: 'reload' }))); } catch {}
    setTimeout(() => location.reload(), 900);
  });
  n.appendChild(b);
}

/* ---------- start ---------- */
render();
(async () => {
  if (!('indexedDB' in window)) { note('Bu tarayıcı cihazda veri saklamayı desteklemiyor.'); return; }
  try {
    await store.open();
    [S, P] = await Promise.all([store.all('samples'), store.all('steps')]);
    note(''); render();
    const lb = ls.get('pd-lastBackup');
    if (S.length && (!lb || (Date.now() - new Date(lb + 'T12:00').getTime()) > 14 * 864e5)) note(lb ? `Son yedek ${lb} tarihinde alınmış. "Yedek al" ile yenisini almanı öneririm.` : 'Henüz yedek alınmadı. Veriler sadece bu cihazda durduğu için "Yedek al" ile bir yedek alman iyi olur.');
  } catch (err) { note('Defter açılamadı: ' + (err?.message || err)); }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { reg.update().catch(() => {}); checkVersion(); } });
    } catch {}
    checkVersion();
  }
})();
}
