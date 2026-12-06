/* Process Notebook · offline PWA. Data lives in IndexedDB on this device (optionally synced to the user's Google Drive). */
'use strict';
{
const VERSION = '1.5.0';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const low = s => String(s ?? '').toLowerCase().replace(/ı/g, 'i').replace(/i̇/g, 'i');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const T = (...a) => a.map(x => { const [k, u] = x.split('|'); return { k, v: '', u: u || '' }; });
const TPL = {
  'Cleaning': T('Method', 'Time|min', 'Temperature|°C'),
  'Thermal oxidation': T('Temperature|°C', 'Time|min', 'Ambient', 'Target thickness|nm', 'Measured thickness|nm'),
  'Resist coating': T('Resist', 'Spin speed|rpm', 'Spin time|s', 'Soft bake|°C', 'Bake time|s', 'Thickness|nm'),
  'FE-SPL writing': T('Tip ID', 'Bias voltage|V', 'Current setpoint|pA', 'Writing speed|µm/s', 'Dose|nC/cm', 'Line pitch|nm', 'Pattern', 'Temperature|°C', 'Relative humidity|%'),
  'DWL exposure': T('Write head', 'Dose|mJ/cm²', 'Focus (defocus)', 'Pattern file'),
  'Development': T('Developer', 'Time|s', 'Temperature|°C'),
  'RIE / dry etch': T('Gases', 'Flows|sccm', 'RF power|W', 'ICP power|W', 'Pressure|mTorr', 'Time|s', 'Depth|nm'),
  'Wet etch': T('Solution', 'Concentration', 'Time|s', 'Temperature|°C'),
  'Metal deposition': T('Method', 'Metal', 'Thickness|nm', 'Rate|Å/s'),
  'Lift-off': T('Solvent', 'Time|min', 'Ultrasonic'),
  'Annealing': T('Temperature|°C', 'Time|min', 'Ambient'),
  'SEM / AFM characterization': T('Instrument', 'Measured size|nm', 'Magnification'),
  'Electrical measurement': T('Vds|V', 'Vg range|V', 'Ion/Ioff', 'SS|mV/dec', 'Vth|V'),
  'Other': []
};
const SPLT = 'FE-SPL writing';
const TYPEMAP = { 'Temizlik': 'Cleaning', 'Termal oksidasyon': 'Thermal oxidation', 'Resist kaplama': 'Resist coating', 'FE-SPL yazım': SPLT, 'DWL yazım': 'DWL exposure', 'Geliştirme': 'Development', 'RIE / kuru aşındırma': 'RIE / dry etch', 'Islak aşındırma': 'Wet etch', 'Metal kaplama': 'Metal deposition', 'Tavlama': 'Annealing', 'SEM / AFM karakterizasyon': 'SEM / AFM characterization', 'Elektriksel ölçüm': 'Electrical measurement', 'Diğer': 'Other' };
const STATMAP = { 'Aktif': 'Active', 'Beklemede': 'On hold', 'Tamamlandı': 'Completed', 'Hurda': 'Scrapped' };
const KEYMAP = { 'Yöntem': 'Method', 'Süre': 'Time', 'Sıcaklık': 'Temperature', 'Ortam': 'Ambient', 'Hedef kalınlık': 'Target thickness', 'Ölçülen kalınlık': 'Measured thickness', 'Spin hızı': 'Spin speed', 'Spin süresi': 'Spin time', 'Bake süresi': 'Bake time', 'Kalınlık': 'Thickness', 'Uç ID': 'Tip ID', 'Bias gerilimi': 'Bias voltage', 'Akım setpoint': 'Current setpoint', 'Emisyon akımı': 'Current setpoint', 'Yazım hızı': 'Writing speed', 'Doz': 'Dose', 'Hat aralığı': 'Line pitch', 'Desen': 'Pattern', 'Bağıl nem': 'Relative humidity', 'Odak (defocus)': 'Focus (defocus)', 'Desen dosyası': 'Pattern file', 'Gazlar': 'Gases', 'Akışlar': 'Flows', 'RF güç': 'RF power', 'ICP güç': 'ICP power', 'Basınç': 'Pressure', 'Derinlik': 'Depth', 'Çözelti': 'Solution', 'Konsantrasyon': 'Concentration', 'Hız': 'Rate', 'Çözücü': 'Solvent', 'Ultrasonik': 'Ultrasonic', 'Cihaz': 'Instrument', 'Ölçülen boyut': 'Measured size', 'Büyütme': 'Magnification', 'Vg aralığı': 'Vg range' };
const UNITMAP = { 'dk': 'min' };
const enStep = p => ({ ...p, type: TYPEMAP[p.type] || p.type, params: (p.params || []).map(x => ({ ...x, k: KEYMAP[x.k] || x.k, u: UNITMAP[x.u] || x.u })) });
const isTR = p => !!TYPEMAP[p.type] || (p.params || []).some(x => KEYMAP[x.k] || UNITMAP[x.u]);
const stCls = s => 'st-' + String(s || '').replace(/\s+/g, '-');
const TYPES = Object.keys(TPL), STAT = ['Active', 'On hold', 'Completed', 'Scrapped'], RES = { iyi: 'Good', orta: 'Fair', kotu: 'Poor' };
const ls = { get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

/* ---------- IndexedDB ---------- */
const store = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('proses-defteri', 2);
      r.onupgradeneeded = e => {
        const d = r.result;
        if (e.oldVersion < 1) {
          d.createObjectStore('samples', { keyPath: 'id' });
          d.createObjectStore('steps', { keyPath: 'id' }).createIndex('sampleId', 'sampleId');
          d.createObjectStore('files', { keyPath: 'id' });
        }
        if (e.oldVersion < 2) d.createObjectStore('calibs', { keyPath: 'id' });
      };
      r.onsuccess = () => { this.db = r.result; this.db.onversionchange = () => { this.db.close(); note('The app was updated in another window. Reload this page.'); }; res(); };
      r.onerror = () => rej(r.error);
      r.onblocked = () => note('The app is open in another tab or window. Close it so the update can finish.');
    });
  },
  run(names, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(names, mode);
      const out = fn(Array.isArray(names) ? Object.fromEntries(names.map(n => [n, t.objectStore(n)])) : t.objectStore(names));
      t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('Operation aborted'));
    });
  },
  all(n) { return this.run(n, 'readonly', s => s.getAll()); },
  get(n, id) { return this.run(n, 'readonly', s => s.get(id)); },
  put(n, v) { return this.run(n, 'readwrite', s => { s.put(v); }).then(() => { if (SYNCED.includes(n) && !inSync) { untomb(v.id); scheduleSync(); } }); },
  del(n, id) { return this.run(n, 'readwrite', s => { s.delete(id); }).then(() => { if (SYNCED.includes(n) && !inSync) { tomb(id); scheduleSync(); } }); }
};

let S = [], P = [], K = [], sel = null, kSortK = 'date', kSortD = -1, q = '', cmpType = 'RIE / dry etch', sortK = 'date', sortD = -1;
const urls = new Map();
const note = t => { $('#note').textContent = t || ''; };
const me = () => ls.get('pd-me');

$('#fStat').insertAdjacentHTML('beforeend', STAT.map(s => `<option>${s}</option>`).join(''));
$('#fS').status.innerHTML = STAT.map(s => `<option>${s}</option>`).join('');
$('#fP').type.innerHTML = TYPES.map(s => `<option>${esc(s)}</option>`).join('');
$('#cmpType').innerHTML = TYPES.filter(t => t !== 'Other').map(s => `<option>${esc(s)}</option>`).join('');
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
  $('#fProj').innerHTML = '<option value="">All projects</option>' + projs.map(p => `<option>${esc(p)}</option>`).join('');
  $('#fProj').value = projs.includes(fp) ? fp : '';
  $('#projList').innerHTML = projs.map(p => `<option value="${esc(p)}">`).join('');
  $('#eqList').innerHTML = [...new Set(P.map(p => p.equipment).filter(Boolean))].map(e => `<option value="${esc(e)}">`).join('');
  const v = visible();
  $('#list').innerHTML = v.length ? v.map(s => {
    const n = P.filter(p => p.sampleId === s.id).length;
    return `<button class="card" role="option" data-id="${esc(s.id)}" aria-selected="${s.id === sel}"><b>${esc(s.code)}</b><span class="nm">${esc(s.name)}</span><span class="meta"><span class="pill ${esc(stCls(s.status))}">${esc(s.status)}</span>${s.project ? `<span>${esc(s.project)}</span>` : ''}${s.owner ? `<span>${esc(s.owner)}</span>` : ''}<span>${n} step${n === 1 ? '' : 's'}</span></span></button>`;
  }).join('') : `<div class="empty">${S.length ? 'No matching samples.' : 'No samples yet. Start with "+ New sample" or load a backup with "Import".'}</div>`;
}
function thumb(f, mode) {
  const isImg = (f.type || '').startsWith('image/');
  const x = mode === 'edit' ? ` data-rm="${esc(f.id)}" title="Remove"` : ` data-ph="${esc(f.id)}" data-name="${esc(f.name)}" data-img="${isImg ? 1 : ''}" title="${esc(f.name)}"`;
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
    el.innerHTML = S.length ? `<div class="blank"><h2>Select a sample</h2><p>Pick a sample on the left to see its process flow, or add a new one.</p></div>`
      : `<div class="blank"><h2>Add your first sample</h2><p>Each sample is kept like the traveler card that rides with it through the cleanroom: every step from cleaning to electrical measurement, with parameters and images.</p><div class="row"><button class="pri" data-act="newS">+ New sample</button><button data-act="import">Import a backup</button></div></div>`;
    return;
  }
  const st = stepsOf(s.id);
  el.innerHTML = `<button class="back" data-act="back">← Samples</button><article class="trav">
  <header class="th"><div><div class="code">${esc(s.code)}</div><h2>${esc(s.name)}</h2><div class="meta"><span class="pill ${esc(stCls(s.status))}">${esc(s.status)}</span>${s.substrate ? `<span>Substrate: <b>${esc(s.substrate)}</b></span>` : ''}${s.project ? `<span>Project: <b>${esc(s.project)}</b></span>` : ''}${s.owner ? `<span>Owner: <b>${esc(s.owner)}</b></span>` : ''}${s.created ? `<span>Started: <b class="mono">${esc(s.created)}</b></span>` : ''}${(s.tags || []).length ? `<span>${s.tags.map(esc).join(' · ')}</span>` : ''}${K.some(k => k.sampleId === s.id) ? `<span><button class="linkb" data-act="calS">${K.filter(k => k.sampleId === s.id).length} SPL calibration(s)</button></span>` : ''}</div></div>
  <div class="acts"><button data-act="editS">Edit</button><button data-act="shareS" title="Send this sample as a file">Share</button><button data-act="cloneS" title="Create a new sample with the same steps">Copy flow</button><button data-act="delS">Delete</button></div>
  ${s.notes ? `<p class="nt">${esc(s.notes)}</p>` : ''}</header>
  <ol class="steps">${st.map((p, i) => `<li class="step${hit(p) ? ' hit' : ''}" data-id="${esc(p.id)}"><div class="sd">${esc(p.date || '—')}<span>step ${i + 1}</span></div>
   <div><h3>${esc(p.type)}${p.equipment ? `<span class="eq">${esc(p.equipment)}</span>` : ''}${p.operator ? `<span class="eq">· ${esc(p.operator)}</span>` : ''}${p.result ? `<span class="res res-${esc(p.result)}">${esc(RES[p.result] || p.result)}</span>` : ''}</h3>
   ${(p.params || []).some(x => x.v !== '') ? `<dl class="prm">${p.params.filter(x => x.v !== '').map(x => `<div><dt>${esc(x.k)}</dt><dd>${esc(fmtP(x))}</dd></div>`).join('')}</dl>` : ''}
   ${p.notes ? `<p>${esc(p.notes)}</p>` : ''}
   ${(p.photos || []).length ? `<div class="ph">${p.photos.map(f => thumb(f, 'view')).join('')}</div>` : ''}</div>
   <div class="sa"><button data-act="editP">Edit</button><button data-act="dupP" title="New step for today with the same parameters">Repeat</button><button data-act="delP">Delete</button></div></li>`).join('')}</ol>
  <div class="addrow">${st.length ? '' : '<p class="empty" style="margin-top:0">No steps on this sample yet.</p>'}<button class="pri" data-act="addP">+ Add step</button></div></article>`;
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
  $('#cmpSum').innerHTML = `<span><b>${rows.length}</b>steps</span><span><b style="color:var(--ok)">${cnt('iyi')}</b>good</span><span><b style="color:var(--mid)">${cnt('orta')}</b>fair</span><span><b style="color:var(--bad)">${cnt('kotu')}</b>poor</span>`;
  if (!rows.length) { $('#cmpTbl').innerHTML = `<p class="empty">No steps of this type${q ? ' (search filter is on)' : ''}.</p>`; return; }
  const unit = k => { const x = TPL[cmpType].find(t => t.k === k); return x && x.u ? ` (${x.u})` : ''; };
  const cols = [['code', 'Sample'], ['date', 'Date'], ['equipment', 'Equipment'], ['operator', 'Operator'], ...used.map(k => [k, k + unit(k)]), ['result', 'Result']];
  const th = ([k, l]) => `<th data-k="${esc(k)}"${sortK === k ? ` aria-sort="${sortD > 0 ? 'ascending' : 'descending'}"` : ''}>${esc(l)}</th>`;
  $('#cmpTbl').innerHTML = `<table><thead><tr>${cols.map(th).join('')}<th>Notes</th></tr></thead><tbody>${rows.map(p => `<tr data-s="${esc(p.sampleId)}"><td class="mono">${esc(smp(p.sampleId).code)}</td><td class="mono" style="white-space:nowrap">${esc(p.date)}</td><td>${esc(p.equipment)}</td><td>${esc(p.operator)}</td>${used.map(k => { const x = (p.params || []).find(x => x.k === k); return `<td class="n">${x ? esc(x.v) : ''}</td>`; }).join('')}<td>${p.result ? `<span class="res res-${esc(p.result)}">${esc(RES[p.result])}</span>` : ''}</td><td class="nt">${esc((p.notes || '').slice(0, 120))}</td></tr>`).join('')}</tbody></table>`;
}
const view = () => ({ '#compare': 'c', '#calibration': 'k', '#logbook': 'l', '#karsilastir': 'c', '#kalibrasyon': 'k' })[location.hash] || 's';
function render() {
  const v = view();
  $('#viewS').hidden = v !== 's'; $('#viewC').hidden = v !== 'c'; $('#viewK').hidden = v !== 'k'; $('#viewL').hidden = v !== 'l';
  for (const t of ['#tabS', '#tabC', '#tabK', '#tabL']) $(t).removeAttribute('aria-current');
  $({ s: '#tabS', c: '#tabC', k: '#tabK', l: '#tabL' }[v]).setAttribute('aria-current', 'page');
  if (v === 's') { renderList(); renderDetail(); } else if (v === 'c') renderCompare(); else if (v === 'k') renderCalib(); else renderLog();
}
addEventListener('hashchange', render);
let qt; $('#q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { q = low(e.target.value.trim()); render(); }, 150); });
$('#fProj').addEventListener('change', render); $('#fStat').addEventListener('change', render);
$('#cmpType').addEventListener('change', e => { cmpType = e.target.value; render(); });
$('#cmpTbl').addEventListener('click', e => {
  const h = e.target.closest('th[data-k]');
  if (h) { if (sortK === h.dataset.k) sortD *= -1; else { sortK = h.dataset.k; sortD = 1; } renderCompare(); return; }
  const r = e.target.closest('tr[data-s]'); if (r) { sel = r.dataset.s; location.hash = 'samples'; render(); }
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
const errMsg = e => e?.name === 'QuotaExceededError' ? 'The device is out of storage: delete some images or old samples.' : 'Could not save: ' + (e?.message || e);

/* ---------- dialogs ---------- */
function ask(title, text, ok = 'Delete') {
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
  $('#dlgSTitle').textContent = s ? 'Edit sample' : 'New sample'; $('#errS').textContent = '';
  f.code.value = s ? s.code : nextCode(); f.name.value = s?.name || ''; f.substrate.value = s?.substrate || '';
  f.project.value = s ? (s.project || '') : ($('#fProj').value || ''); f.status.value = s?.status || 'Aktif';
  f.created.value = s ? (s.created || '') : today(); f.owner.value = s ? (s.owner || '') : me();
  f.tags.value = (s?.tags || []).join(', '); f.notes.value = s?.notes || '';
  $('#dlgS').showModal();
}
$('#fS').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'ok') return; e.preventDefault(); const f = e.target;
  const code = f.code.value.trim();
  if (S.some(s => s.code === code && s.id !== editS?.id)) { $('#errS').textContent = 'This code is already in use.'; return; }
  const d = { ...(editS || {}), id: editS?.id || uid(), code, name: f.name.value.trim(), substrate: f.substrate.value.trim(), project: f.project.value.trim(), status: f.status.value, created: f.created.value, owner: f.owner.value.trim(), tags: f.tags.value.split(',').map(t => t.trim()).filter(Boolean), notes: f.notes.value.trim(), updatedAt: Date.now() };
  try { await putSample(d); sel = d.id; $('#dlgS').close(); render(); } catch (err) { $('#errS').textContent = errMsg(err); }
});

let editP = null, photos = [], fresh = [];
const paramRow = x => `<div class="prow"><input placeholder="Parameter" value="${esc(x.k)}" aria-label="Parameter name"><input placeholder="Value" class="mono" value="${esc(x.v)}" aria-label="Value"><input placeholder="Unit" value="${esc(x.u)}" aria-label="Unit"><button type="button" class="ghost" data-rmp title="Remove row" aria-label="Remove row">×</button></div>`;
const readParams = () => [...document.querySelectorAll('#prows .prow')].map(r => { const i = r.querySelectorAll('input'); return { k: i[0].value.trim(), v: i[1].value.trim(), u: i[2].value.trim() }; }).filter(x => x.k);
const setParams = list => { $('#prows').innerHTML = list.map(paramRow).join(''); };
const drawPh = () => { $('#dlgPh').innerHTML = photos.map(f => thumb(f, 'edit')).join(''); hydrate($('#dlgPh')); };
function openP(p, dup) {
  editP = dup ? null : (p || null); photos = dup ? [] : [...(p?.photos || [])]; fresh = [];
  const f = $('#fP');
  $('#dlgPTitle').textContent = editP ? 'Edit step' : dup ? 'Repeat step' : 'Add step';
  $('#errP').textContent = ''; $('#phMsg').textContent = ''; $('#phIn').value = '';
  f.type.value = p?.type || 'Cleaning'; f.date.value = dup || !p ? today() : (p.date || '');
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
    $('#phMsg').textContent = `Adding ${i + 1}/${files.length}: ${file.name}`;
    try {
      const b = await shrink(file), id = uid(), type = b.type || file.type || 'application/octet-stream';
      await store.put('files', { id, name: file.name, type, blob: b });
      photos.push({ id, name: file.name, type }); fresh.push(id); drawPh();
    } catch (err) { $('#phMsg').textContent = `Could not add ${file.name}: ${errMsg(err)}`; return; }
  }
  $('#phMsg').textContent = '';
});
$('#fP').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'ok') return; e.preventDefault(); const f = e.target;
  let params = readParams();
  if (f.type.value === SPLT) {
    params = params.map(x => x.k === 'Current setpoint' ? { ...x, v: negI(x.v) } : x);
    const g = k => (params.find(x => x.k === k) || {}).v, dz = params.find(x => x.k === 'Dose'), d0 = autoDose(g('Current setpoint'), g('Writing speed'));
    if (dz && !dz.v && !isNaN(d0)) dz.v = fmtN(d0);
  }
  const d = { id: editP?.id || uid(), sampleId: sel, type: f.type.value, date: f.date.value, equipment: f.equipment.value.trim(), operator: f.operator.value.trim(), result: f.result.value, notes: f.notes.value.trim(), params, photos, createdAt: editP?.createdAt || Date.now(), updatedAt: Date.now() };
  try {
    const removed = (editP?.photos || []).filter(o => !photos.some(p => p.id === o.id));
    await putStep(d); fresh = []; await touch(sel); $('#dlgP').close();
    for (const r of removed) await delFile(r.id);
    render();
  } catch (err) { $('#errP').textContent = errMsg(err); }
});
$('#dlgP').addEventListener('close', async () => { const f = fresh; fresh = []; for (const id of f) await delFile(id); });

async function openPh(ph) {
  const u = await fileURL(ph.dataset.ph); if (!u) return;
  if (ph.dataset.img) { $('#lbImg').src = u; $('#lbImg').alt = ph.dataset.name; $('#lbName').textContent = ph.dataset.name; $('#dlgL').showModal(); }
  else window.open(u, '_blank', 'noopener');
}
$('#detail').addEventListener('click', async e => {
  const ph = e.target.closest('[data-ph]');
  if (ph) return openPh(ph);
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
    else if (act === 'calS') { renderCalib(); $('#kS').value = s.id; $('#kT').value = ''; location.hash = 'calibration'; }
    else if (act === 'delP') {
      if (await ask('Delete step', `The "${p.type}" step (${p.date || 'undated'}) and its ${(p.photos || []).length} file(s) will be permanently deleted from this device. This cannot be undone.`, 'Delete')) { await delStep(p); await touch(sel); render(); }
    } else if (act === 'delS') {
      const st = stepsOf(s.id);
      const nk = K.filter(k => k.sampleId === s.id).length;
      if (await ask('Delete sample', `${s.code} and its ${st.length} step(s), with all files, will be permanently deleted from this device. This cannot be undone.${nk ? ` The ${nk} SPL calibration(s) linked to it are kept, without a sample.` : ''}`, 'Delete')) {
        for (const x of st) await delStep(x);
        for (const k of K.filter(k => k.sampleId === s.id)) await putCalib({ ...k, sampleId: '', sampleCode: s.code });
        await store.del('samples', s.id); S = S.filter(x => x.id !== s.id); sel = null; render();
      }
    } else if (act === 'cloneS') {
      const st = stepsOf(s.id);
      if (!await ask('Copy flow', `The ${st.length} step(s) of ${s.code} will be copied with their parameters to a new sample (results, notes and images are not copied).`, 'Copy')) return;
      const id = uid(), t = Date.now();
      await putSample({ id, code: nextCode(), name: s.name + ' (copy)', substrate: s.substrate || '', project: s.project || '', status: 'Active', created: today(), owner: me() || s.owner || '', tags: [...(s.tags || [])], notes: '', updatedAt: t });
      for (const [i, x] of st.entries()) await putStep({ id: uid(), sampleId: id, type: x.type, date: '', equipment: x.equipment || '', operator: '', result: '', notes: '', params: (x.params || []).map(y => ({ ...y, v: y.v })), photos: [], createdAt: t + i, updatedAt: t });
      sel = id; render();
    }
  } catch (err) { note(errMsg(err)); }
});
$('#newSample').addEventListener('click', () => openS());

/* ---------- export / share ---------- */
const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
async function pack(samples, withFiles, allCalibs) {
  const ids = new Set(samples.map(s => s.id)), steps = P.filter(p => ids.has(p.sampleId)), files = [];
  const calibs = allCalibs ? K : K.filter(k => ids.has(k.sampleId));
  if (withFiles) for (const x of [...steps, ...calibs]) for (const f of x.photos || []) { const r = await store.get('files', f.id); if (r) files.push({ id: r.id, name: r.name, type: r.type, data: await blobToDataURL(r.blob) }); }
  return { app: 'proses-defteri', format: 2, exportedAt: new Date().toISOString(), exportedBy: me(), samples, steps, calibs, files };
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
const slug = s => String(s).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '') || 'sample';
async function shareSample(s) {
  note('Preparing sample file…');
  try {
    const data = await pack([s], true);
    const r = await deliver(`${slug(s.code)}.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }), `${s.code} · Process Notebook`);
    note(r === 'downloaded' ? `${s.code} file downloaded. The recipient can add it to their notebook with "Import".` : '');
  } catch (err) { note('Could not share: ' + (err?.message || err)); }
}
$('#exportBtn').addEventListener('click', async () => {
  $('#errX').textContent = '';
  const n = P.reduce((a, p) => a + (p.photos || []).length, 0);
  let est = ''; try { const e = await navigator.storage.estimate(); est = ` · storage used on this device ≈ ${(e.usage / 1048576).toFixed(1)} MB`; } catch {}
  $('#xInfo').textContent = `${S.length} samples, ${P.length} steps, ${K.length} calibrations, ${n + K.reduce((a, k) => a + (k.photos || []).length, 0)} files${est}`;
  $('#dlgX').showModal();
});
$('#xJson').addEventListener('click', async () => {
  $('#errX').textContent = 'Preparing…';
  try {
    const data = await pack(S, $('#xPh').checked, true);
    await deliver(`process-notebook-backup-${today()}.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }), 'Process Notebook backup');
    ls.set('pd-lastBackup', today()); $('#errX').textContent = '';
  } catch (err) { $('#errX').textContent = 'Backup failed: ' + (err?.message || err); }
});
$('#xCsv').addEventListener('click', () => {
  const c = v => { v = String(v ?? ''); return /[",;\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const lines = [['sample', 'sample_name', 'project', 'date', 'step', 'equipment', 'operator', 'result', 'parameters', 'notes'].join(',')];
  S.forEach(s => stepsOf(s.id).forEach(p => lines.push([s.code, s.name, s.project, p.date, p.type, p.equipment, p.operator, RES[p.result] || '', (p.params || []).filter(x => x.v !== '').map(x => `${x.k}=${fmtP(x)}`).join('; '), p.notes].map(c).join(','))));
  deliver(`process-steps-${today()}.csv`, new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' }), 'Process steps');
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
    if (!obj(d) || !Array.isArray(d.samples) || !Array.isArray(d.steps)) throw new Error('This is not a Process Notebook file.');
    const samples = d.samples.filter(s => obj(s) && typeof s.id === 'string' && s.id && typeof s.code === 'string');
    const sids = new Set(samples.map(s => s.id));
    const steps = d.steps.filter(p => obj(p) && typeof p.id === 'string' && p.id && sids.has(p.sampleId));
    const calibs = (Array.isArray(d.calibs) ? d.calibs : []).filter(k => obj(k) && typeof k.id === 'string' && k.id);
    const files = (Array.isArray(d.files) ? d.files : []).filter(f => obj(f) && typeof f.id === 'string' && typeof f.data === 'string' && f.data.startsWith('data:'));
    let nNew = 0, nUpd = 0, nSame = 0;
    for (const s of samples) { const cur = S.find(x => x.id === s.id); if (!cur) nNew++; else if ((s.updatedAt || 0) > (cur.updatedAt || 0)) nUpd++; else nSame++; }
    let kNew = 0, kUpd = 0;
    for (const k of calibs) { const cur = K.find(x => x.id === k.id); if (!cur) kNew++; else if ((k.updatedAt || 0) > (cur.updatedAt || 0)) kUpd++; }
    pending = { samples, steps, files, calibs };
    const by = typeof d.exportedBy === 'string' && d.exportedBy ? ` (by ${d.exportedBy})` : '';
    $('#iSum').textContent = `The file has ${samples.length} samples, ${steps.length} steps, ${calibs.length} calibrations and ${files.length} images/files${by}. Samples: ${nNew} new, ${nUpd} to update, ${nSame} already up to date. Calibrations: ${kNew} new, ${kUpd} to update.`;
    $('#iOk').disabled = !(nNew + nUpd + kNew + kUpd);
    if (!(nNew + nUpd + kNew + kUpd)) $('#iSum').textContent += ' Nothing to add.';
  } catch (err) { $('#errI').textContent = err instanceof SyntaxError ? 'Could not read the file (not valid JSON).' : (err?.message || String(err)); }
});
$('#fI').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'ok' || !pending) return; e.preventDefault();
  $('#iOk').disabled = true; $('#errI').textContent = '';
  try {
    const fileMap = new Map(pending.files.map(f => [f.id, f]));
    let added = 0, updated = 0, lastId = null, kAdded = 0;
    const importPhotos = async list => {
      const out = [];
      for (const f of Array.isArray(list) ? list : []) {
        if (!obj(f) || typeof f.id !== 'string') continue;
        const have = await store.get('files', f.id), src = fileMap.get(f.id);
        if (!have && src) { const blob = await (await fetch(src.data)).blob(); await store.put('files', { id: f.id, name: String(src.name || f.name || 'file'), type: String(src.type || blob.type), blob }); }
        if (have || src) out.push({ id: f.id, name: String(f.name || src?.name || 'file'), type: String(f.type || src?.type || '') });
      }
      return out;
    };
    for (const s0 of pending.samples) {
      const cur = S.find(x => x.id === s0.id);
      if (cur && (s0.updatedAt || 0) <= (cur.updatedAt || 0)) continue;
      const s = { id: s0.id, code: String(s0.code), name: String(s0.name || ''), substrate: String(s0.substrate || ''), project: String(s0.project || ''), status: STAT.includes(s0.status) ? s0.status : (STATMAP[s0.status] || 'Active'), created: String(s0.created || ''), owner: String(s0.owner || ''), tags: Array.isArray(s0.tags) ? s0.tags.map(String) : [], notes: String(s0.notes || ''), updatedAt: Number(s0.updatedAt) || Date.now() };
      if (S.some(x => x.code === s.code && x.id !== s.id)) s.code += '-' + (slug(s.owner) || 'imported');
      if (cur) for (const old of stepsOf(cur.id)) if (!pending.steps.some(p => p.id === old.id)) await delStep(old);
      for (const p0 of pending.steps.filter(p => p.sampleId === s.id)) {
        const photos = [];
        for (const f of Array.isArray(p0.photos) ? p0.photos : []) {
          if (!obj(f) || typeof f.id !== 'string') continue;
          const have = await store.get('files', f.id), src = fileMap.get(f.id);
          if (!have && src) { const blob = await (await fetch(src.data)).blob(); await store.put('files', { id: f.id, name: String(src.name || f.name || 'file'), type: String(src.type || blob.type), blob }); }
          if (have || src) photos.push({ id: f.id, name: String(f.name || src?.name || 'file'), type: String(f.type || src?.type || '') });
        }
        await putStep({ id: p0.id, sampleId: s.id, type: TYPES.includes(p0.type) ? p0.type : (TYPEMAP[p0.type] || String(p0.type || 'Other')), date: String(p0.date || ''), equipment: String(p0.equipment || ''), operator: String(p0.operator || ''), result: RES[p0.result] ? p0.result : '', notes: String(p0.notes || ''), params: (Array.isArray(p0.params) ? p0.params : []).filter(obj).map(x => ({ k: KEYMAP[x.k] || String(x.k || ''), v: String(x.v ?? ''), u: UNITMAP[x.u] || String(x.u || '') })).filter(x => x.k), photos, createdAt: Number(p0.createdAt) || Date.now(), updatedAt: Number(p0.updatedAt) || Date.now() });
      }
      await putSample(s); cur ? updated++ : added++; lastId = s.id;
    }
    for (const k0 of pending.calibs) {
      const cur = K.find(x => x.id === k0.id);
      if (cur && (k0.updatedAt || 0) <= (cur.updatedAt || 0)) continue;
      const k = cleanCalib(k0); k.photos = await importPhotos(k0.photos);
      if (k.sampleId && !S.some(s => s.id === k.sampleId)) { k.sampleCode = k.sampleCode || (pending.samples.find(s => s.id === k.sampleId) || {}).code || ''; k.sampleId = ''; }
      await putCalib(k); kAdded++;
    }
    $('#dlgI').close();
    if (lastId) { sel = lastId; location.hash = 'samples'; }
    render();
    note(`Imported: ${added} new, ${updated} updated sample(s)${kAdded ? `, ${kAdded} calibration(s)` : ''}.`);
  } catch (err) { $('#errI').textContent = errMsg(err); $('#iOk').disabled = false; }
});

/* ---------- settings / install ---------- */
$('#settingsBtn').addEventListener('click', async () => {
  const f = $('#fG'); f.me.value = me();
  let txt = 'Data is stored on this device, in this browser.';
  try { const e = await navigator.storage.estimate(); txt += ` Used: ${(e.usage / 1048576).toFixed(1)} MB / available ≈ ${(e.quota / 1073741824).toFixed(1)} GB.`; } catch {}
  let per = false; try { per = await navigator.storage.persisted(); } catch {}
  txt += per ? ' Persistent storage is on: the browser will not clear this data to free space.' : ' Persistent storage is off: the browser may clear this data when space runs low. Try turning it on below, and back up regularly.';
  const lb = ls.get('pd-lastBackup'); txt += lb ? ` Last backup: ${lb}.` : ' No backup taken yet.';
  $('#gStore').textContent = txt; $('#gPersist').hidden = per; renderDriveSettings();
  $('#gVer').textContent = `Version ${VERSION}`;
  $('#dlgG').showModal();
});
$('#gPersist').addEventListener('click', async () => {
  let ok = false; try { ok = await navigator.storage.persist(); } catch {}
  $('#gPersist').textContent = ok ? 'Persistent storage enabled' : 'The browser refused (try installing the app to your home screen first)';
});
$('#fG').addEventListener('submit', e => { if (e.submitter?.value === 'ok') ls.set('pd-me', e.target.me.value.trim()); });
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#installBtn').hidden = false; });
$('#installBtn').addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch {} installEvt = null; $('#installBtn').hidden = true; });
addEventListener('appinstalled', () => { $('#installBtn').hidden = true; });

/* ---------- SPL calibration ---------- */
const num = v => { const n = parseFloat(String(v ?? '').replace(/[−–]/g, '-').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
const fmtN = n => Number.isFinite(n) ? String(+n.toPrecision(3)) : '';
const fmtV = n => Number.isFinite(n) ? String(+n.toPrecision(6)) : '';
const autoDose = (i, v) => { const I = Math.abs(num(i)), V = num(v); return I > 0 && V > 0 ? I / V * 10 : NaN; }; // |pA| / (µm/s) = pC/µm = 10 nC/cm
const negI = v => { const s = String(v ?? '').trim().replace(/[−–]/g, '-'); const n = num(s); return !isNaN(n) && n > 0 ? '-' + s.replace(/^\+/, '') : s; };
const KF = ['date', 'sampleId', 'sampleCode', 'tipId', 'operator', 'temp', 'rh', 'atmosphere', 'pressure', 'bias', 'current', 'speed', 'dose', 'pattern', 'linewidth', 'result', 'notes'];
const MXP = { bias: ['Bias', 'V'], current: ['Current', 'pA'], speed: ['Speed', 'µm/s'] }, MXF = ['bias', 'current', 'speed', 'dose', 'linewidth', 'result'];
const isMx = k => k && k.mode === 'matrix' && k.mx && Array.isArray(k.mx.cells);
const cellsOf = k => isMx(k) ? k.mx.cells.flat() : [];
function cleanMx(m) {
  if (!obj(m)) return null;
  const rows = Math.min(12, Math.max(1, parseInt(m.rows) || 1)), cols = Math.min(12, Math.max(1, parseInt(m.cols) || 1)), PS = Object.keys(MXP);
  const cells = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => {
    const x = obj(m.cells?.[r]?.[c]) ? m.cells[r][c] : {}, o = {};
    MXF.forEach(f => { o[f] = String(x[f] ?? ''); }); if (!RES[o.result]) o.result = ''; return o;
  }));
  const gen = {}; if (obj(m.gen)) for (const [a, b] of Object.entries(m.gen)) if (/^g_\w+$/.test(a)) gen[a] = String(b);
  return { rows, cols, rowP: PS.includes(m.rowP) ? m.rowP : 'bias', colP: PS.includes(m.colP) ? m.colP : 'speed', gen, cells };
}
function cleanCalib(k0) {
  const k = { id: k0.id }; KF.forEach(f => { k[f] = String(k0[f] ?? ''); });
  if (!RES[k.result]) k.result = '';
  if (k0.mode === 'matrix') { const mx = cleanMx(k0.mx); if (mx) { k.mode = 'matrix'; k.mx = mx; } }
  k.photos = []; k.createdAt = Number(k0.createdAt) || Date.now(); k.updatedAt = Number(k0.updatedAt) || Date.now();
  return k;
}
async function putCalib(k) { await store.put('calibs', k); const i = K.findIndex(x => x.id === k.id); if (i < 0) K.push(k); else K[i] = k; persist(); }
const sCode = k => (S.find(s => s.id === k.sampleId) || {}).code || (k.sampleCode ? k.sampleCode + ' (deleted)' : '—');
const kTxt = k => low([sCode(k), ...KF.map(f => k[f]), RES[k.result], ...cellsOf(k).flatMap(c => [c.bias, c.current, c.speed, c.dose, c.linewidth, RES[c.result]]), isMx(k) ? 'matrix' : ''].join(' '));
function kRows() {
  const fs = $('#kS').value, ft = $('#kT').value;
  return K.filter(k => (!fs || k.sampleId === fs) && (!ft || k.tipId === ft) && (!q || kTxt(k).includes(q)));
}
const rng = (k, f) => {
  if (!isMx(k) || !['bias', 'current', 'speed', 'dose', 'linewidth'].includes(f)) return k[f] || '';
  const v = cellsOf(k).map(c => num(c[f])).filter(n => !isNaN(n)); if (!v.length) return '';
  const a = Math.min(...v), b = Math.max(...v); return a === b ? fmtN(a) : `${fmtN(a)} … ${fmtN(b)}`;
};
const resCount = k => { const c = r => cellsOf(k).filter(x => x.result === r).length; return [['iyi', c('iyi')], ['orta', c('orta')], ['kotu', c('kotu')]].filter(x => x[1]); };
const KCOLS = [
  ['date', 'Date'], ['kind', 'Type'], ['sample', 'Sample'], ['tipId', 'Tip'], ['temp', 'T (°C)', 1], ['rh', 'RH (%)', 1], ['atmosphere', 'Ambient'],
  ['bias', 'Bias (V)', 1], ['current', 'Current (pA)', 1], ['speed', 'Speed (µm/s)', 1], ['dose', 'Dose (nC/cm)', 1], ['linewidth', 'Line (nm)', 1], ['result', 'Result']
];
const kVal = (k, c) => {
  if (c === 'sample') return sCode(k);
  if (c === 'kind') return isMx(k) ? `${k.mx.rows}×${k.mx.cols}` : 'Single';
  if (c === 'result') return isMx(k) ? (resCount(k).find(x => x[0] === 'iyi') || [0, 0])[1] * 10 : ({ iyi: 3, orta: 2, kotu: 1 })[k.result] || 0;
  if (isMx(k) && ['bias', 'current', 'speed', 'dose', 'linewidth'].includes(c)) { const v = cellsOf(k).map(x => num(x[c])).filter(n => !isNaN(n)); return v.length ? Math.min(...v) : ''; }
  return k[c] || '';
};
const resBadge = r => r ? `<span class="res res-${esc(r)}">${esc(RES[r] || r)}</span>` : '';
const resCell = k => isMx(k) ? resCount(k).map(([r, n]) => `<span class="res res-${r}">${n} ${esc(RES[r])}</span>`).join(' ') : resBadge(k.result);
function kPoints() {
  return kRows().flatMap(k => isMx(k)
    ? k.mx.cells.flatMap((row, r) => row.map((c, ci) => ({ x: num(c.dose), y: num(c.linewidth), res: c.result, k, c, cell: [r + 1, ci + 1] })))
    : [{ x: num(k.dose), y: num(k.linewidth), res: k.result, k, c: k }]).filter(p => !isNaN(p.x) && !isNaN(p.y));
}
function renderCalib() {
  const sv = $('#kS').value, tv = $('#kT').value;
  $('#kS').innerHTML = '<option value="">All samples</option>' + [...S].sort((a, b) => a.code.localeCompare(b.code, 'tr', { numeric: true })).map(s => `<option value="${esc(s.id)}">${esc(s.code)} · ${esc(s.name)}</option>`).join('');
  $('#kS').value = S.some(s => s.id === sv) ? sv : '';
  const tips = allTips();
  $('#kT').innerHTML = '<option value="">All tips</option>' + tips.map(t => `<option>${esc(t)}</option>`).join('');
  $('#kT').value = tips.includes(tv) ? tv : '';
  $('#tipList').innerHTML = tips.map(t => `<option value="${esc(t)}">`).join('');
  const rows = kRows();
  const isN = c => (KCOLS.find(x => x[0] === c) || [])[2];
  rows.sort((a, b) => { const A = kVal(a, kSortK), B = kVal(b, kSortK); if (isN(kSortK)) { const x = num(A), y = num(B); return ((isNaN(x) ? Infinity : x) - (isNaN(y) ? Infinity : y)) * kSortD || 0; } return String(A).localeCompare(String(B), 'tr', { numeric: true }) * kSortD; });
  const all = rows.flatMap(k => isMx(k) ? cellsOf(k).map(c => c.result) : [k.result]), cnt = r => all.filter(x => x === r).length, nMx = rows.filter(isMx).length;
  $('#kSum').innerHTML = `<span><b>${rows.length}</b>records${nMx ? ` (${nMx} matrix)` : ''}</span><span><b style="color:var(--ok)">${cnt('iyi')}</b>good</span><span><b style="color:var(--mid)">${cnt('orta')}</b>fair</span><span><b style="color:var(--bad)">${cnt('kotu')}</b>poor</span>`;
  if (!rows.length) $('#kTbl').innerHTML = `<p class="empty">${K.length ? 'No calibrations match the filter.' : 'No SPL calibrations yet. Use "+ Add calibration" to log a single run or a dose matrix such as 3×3 or 4×4.'}</p>`;
  else $('#kTbl').innerHTML = `<table><thead><tr>${KCOLS.map(([c, l]) => `<th data-k="${c}"${kSortK === c ? ` aria-sort="${kSortD > 0 ? 'ascending' : 'descending'}"` : ''}>${esc(l)}</th>`).join('')}<th>Notes</th></tr></thead><tbody>${rows.map(k => `<tr data-k="${esc(k.id)}">${KCOLS.map(([c, , n]) => c === 'result' ? `<td>${resCell(k)}</td>` : `<td class="${n ? 'n' : ['date', 'sample', 'tipId', 'kind'].includes(c) ? 'mono' : ''}">${esc(c === 'kind' || c === 'sample' ? kVal(k, c) : rng(k, c))}</td>`).join('')}<td class="nt">${esc((k.notes || '').slice(0, 120))}${(k.photos || []).length ? ` · ${k.photos.length} file(s)` : ''}</td></tr>`).join('')}</tbody></table>`;
  drawK();
}
function drawK() {
  if (view() !== 'k') return;
  const pts = kPoints();
  $('#kFigWrap').hidden = pts.length < 2;
  $('#kFigNote').textContent = pts.length < 2 && K.length ? 'The chart needs dose and line width on at least two points (single runs or matrix cells).' : '';
  if (pts.length < 2) return;
  const fig = $('#kFig'), svg = $('#kSvg'), W = fig.clientWidth, H = fig.clientHeight; if (!W || !H) return;
  const m = { l: 52, r: 18, t: 16, b: 34 };
  const ext = arr => { let lo = Math.min(...arr), hi = Math.max(...arr); if (lo === hi) { lo -= Math.abs(lo) * .1 || 1; hi += Math.abs(hi) * .1 || 1; } const p = (hi - lo) * .08; return [lo - p, hi + p]; };
  const [x0, x1] = ext(pts.map(p => p.x)), [y0, y1] = ext(pts.map(p => p.y));
  const sx = v => m.l + (v - x0) / (x1 - x0) * (W - m.l - m.r), sy = v => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b);
  const ticks = (a, b, n) => { const raw = (b - a) / n, st = Math.pow(10, Math.floor(Math.log10(raw))), s = [1, 2, 5, 10].map(f => f * st).find(f => f >= raw) || st * 10, out = []; for (let v = Math.ceil(a / s) * s; v <= b + 1e-9; v += s) out.push(+v.toPrecision(6)); return out; };
  const col = { iyi: 'var(--ok)', orta: 'var(--mid)', kotu: 'var(--bad)' };
  let h = '';
  ticks(y0, y1, 5).forEach(v => { h += `<line x1="${m.l}" x2="${W - m.r}" y1="${sy(v)}" y2="${sy(v)}" style="stroke:var(--line)"/><text x="${m.l - 8}" y="${sy(v) + 4}" text-anchor="end" font-size="12" style="fill:var(--mut)">${v}</text>`; });
  ticks(x0, x1, W < 520 ? 3 : 6).forEach(v => { h += `<text x="${sx(v)}" y="${H - m.b + 20}" text-anchor="middle" font-size="12" style="fill:var(--mut)">${v}</text>`; });
  h += `<line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}" style="stroke:var(--mut)"/>`;
  pts.forEach(p => {
    const st = `fill:${col[p.res] || 'var(--si)'};stroke:var(--bg);stroke-width:2`, X = sx(p.x), Y = sy(p.y);
    const t = `<title>${esc(`${sCode(p.k)} · ${p.k.date} · tip ${p.k.tipId || '—'}${p.cell ? ` · matrix cell ${p.cell[0]},${p.cell[1]}` : ''} · ${p.c.bias || '?'} V, ${p.c.current || '?'} pA, ${p.c.speed || '?'} µm/s → ${p.x} nC/cm, ${p.y} nm`)}</title>`;
    h += p.cell ? `<rect x="${X - 6}" y="${Y - 6}" width="12" height="12" rx="2" style="${st}">${t}</rect>` : `<circle cx="${X}" cy="${Y}" r="6" style="${st}">${t}</circle>`;
  });
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = h;
}
const kRO = new ResizeObserver(() => drawK()); kRO.observe($('#kFig'));
$('#kS').addEventListener('change', renderCalib); $('#kT').addEventListener('change', renderCalib);
$('#kTbl').addEventListener('click', e => {
  const h = e.target.closest('th[data-k]');
  if (h) { if (kSortK === h.dataset.k) kSortD *= -1; else { kSortK = h.dataset.k; kSortD = 1; } renderCalib(); return; }
  const r = e.target.closest('tr[data-k]'); if (r) openK(K.find(k => k.id === r.dataset.k));
});

/* matrix editor */
let mxCells = [], mxV = 'p';
const fK = $('#fK');
for (const n of ['mxRows', 'mxCols']) fK[n].innerHTML = Array.from({ length: 10 }, (_, i) => `<option>${i + 1}</option>`).join('');
const thirdP = () => Object.keys(MXP).find(p => p !== fK.mxRowP.value && p !== fK.mxColP.value);
function genUI(vals) {
  const cur = vals || Object.fromEntries([...fK.querySelectorAll('#genBody input')].map(i => [i.name, i.value]));
  const t = thirdP();
  $('#genBody').innerHTML = Object.entries(MXP).map(([p, [l, u]]) => `<tr><th style="text-align:left">${esc(l)} (${esc(u)})${p === fK.mxRowP.value ? ' · rows' : p === fK.mxColP.value ? ' · columns' : ' · fixed'}</th><td><input name="g_${p}_s" class="mono" inputmode="text" value="${esc(cur['g_' + p + '_s'] || '')}"></td><td><input name="g_${p}_d" class="mono" inputmode="text" value="${p === t ? '' : esc(cur['g_' + p + '_d'] || '')}" ${p === t ? 'disabled placeholder="—"' : ''}></td></tr>`).join('');
}
function sizeMx() {
  const R = +fK.mxRows.value, C = +fK.mxCols.value;
  mxCells = Array.from({ length: R }, (_, r) => Array.from({ length: C }, (_, c) => mxCells[r]?.[c] || Object.fromEntries(MXF.map(f => [f, '']))));
}
function cellDose(c) { const d = autoDose(c.current, c.speed); c.dose = isNaN(d) ? '' : fmtN(d); }
function drawMx() {
  sizeMx();
  const cp = fK.mxColP.value, rp = fK.mxRowP.value, [cl, cu] = MXP[cp], [rl, ru] = MXP[rp];
  const head = `<tr><th></th>${mxCells[0].map((c, i) => `<th>${i + 1}<br><span class="hint">${esc(c[cp] ? `${c[cp]} ${cu}` : cl)}</span></th>`).join('')}</tr>`;
  const body = mxCells.map((row, r) => `<tr><th>${r + 1}<br><span class="hint">${esc(row[0]?.[rp] ? `${row[0][rp]} ${ru}` : rl)}</span></th>${row.map((c, ci) => {
    const a = `data-r="${r}" data-c="${ci}"`;
    const inner = mxV === 'p'
      ? Object.entries(MXP).map(([p, [, u]]) => `<div class="u"><input ${a} data-f="${p}" value="${esc(c[p])}" class="mono" inputmode="text" aria-label="${esc(MXP[p][0])} ${r + 1},${ci + 1}"><span>${esc(u)}</span></div>`).join('') + `<div class="dz" data-dz="${r}-${ci}">${c.dose ? esc(c.dose) + ' nC/cm' : '— nC/cm'}</div>`
      : `<div class="dz">${esc(c.bias || '?')} V · ${esc(c.current || '?')} pA<br>${esc(c.speed || '?')} µm/s</div><div class="dz"><b>${esc(c.dose || '—')}</b> nC/cm</div><div class="u"><input ${a} data-f="linewidth" value="${esc(c.linewidth)}" class="mono" inputmode="decimal" placeholder="line" aria-label="Line width ${r + 1},${ci + 1}"><span>nm</span></div><select ${a} data-f="result" aria-label="Result ${r + 1},${ci + 1}"><option value="">—</option>${Object.entries(RES).map(([v, l]) => `<option value="${v}"${c.result === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    return `<td class="${c.result ? 'r-' + esc(c.result) : ''}">${inner}</td>`;
  }).join('')}</tr>`).join('');
  $('#mxGrid').innerHTML = head + body;
  document.querySelectorAll('[data-mxv]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mxv === mxV)));
}
$('#mxGrid').addEventListener('input', e => {
  const t = e.target, r = +t.dataset.r, c = +t.dataset.c, f = t.dataset.f; if (!f || !mxCells[r]?.[c]) return;
  const cell = mxCells[r][c]; cell[f] = t.value.trim();
  if (f === 'current' || f === 'speed') { cellDose(cell); const dz = $(`[data-dz="${r}-${c}"]`); if (dz) dz.textContent = (cell.dose || '—') + ' nC/cm'; }
  if (f === 'result') t.closest('td').className = cell.result ? 'r-' + cell.result : '';
});
$('#mxGrid').addEventListener('change', e => { const t = e.target; if (t.dataset.f === 'current') { const c = mxCells[+t.dataset.r][+t.dataset.c]; c.current = negI(c.current); t.value = c.current; } });
document.querySelectorAll('[data-mxv]').forEach(b => b.addEventListener('click', () => { mxV = b.dataset.mxv; drawMx(); }));
fK.mxRows.addEventListener('change', drawMx); fK.mxCols.addEventListener('change', drawMx);
for (const [a, b] of [['mxRowP', 'mxColP'], ['mxColP', 'mxRowP']]) fK[a].addEventListener('change', () => {
  if (fK[a].value === fK[b].value) fK[b].value = Object.keys(MXP).find(p => p !== fK[a].value);
  genUI(); drawMx();
});
$('#mxFill').addEventListener('click', () => {
  sizeMx();
  const g = (p, s) => (fK['g_' + p + '_' + s] || {}).value || '', rp = fK.mxRowP.value, cp = fK.mxColP.value;
  const miss = Object.keys(MXP).filter(p => isNaN(num(g(p, 's'))));
  mxCells.forEach((row, r) => row.forEach((c, ci) => {
    for (const p of Object.keys(MXP)) {
      const s = num(g(p, 's')), d = num(g(p, 'd')) || 0;
      if (isNaN(s)) continue;
      c[p] = fmtV(p === rp ? s + r * d : p === cp ? s + ci * d : s);
      if (p === 'current') c[p] = negI(c[p]);
    }
    cellDose(c);
  }));
  mxV = 'p'; drawMx();
  $('#errK').textContent = miss.length ? `No start value for ${miss.map(p => MXP[p][0]).join(', ')}; you can fill those cells by hand.` : '';
});
function setMode(m) {
  for (const r of fK.querySelectorAll('[name=mode]')) r.checked = r.value === m;
  fK.classList.toggle('matrix', m === 'matrix');
  if (m === 'matrix') drawMx();
}
for (const r of fK.querySelectorAll('[name=mode]')) r.addEventListener('change', () => { setMode(r.value); ls.set('pd-kmode', r.value); });

let editK = null, kPhotos = [], kFresh = [], doseTouched = false;
const drawKPh = () => { $('#kPh').innerHTML = kPhotos.map(f => thumb(f, 'edit')).join(''); hydrate($('#kPh')); };
function doseHint() {
  const d = autoDose(fK.current.value, fK.speed.value);
  if (!doseTouched && !isNaN(d)) fK.dose.value = fmtN(d);
  $('#kDoseHint').textContent = isNaN(d) ? 'Calculated from |I|/v once current and speed are entered.' : `|I|/v = ${fmtN(d)} nC/cm${doseTouched && fmtN(d) !== fK.dose.value ? ' (edited by hand)' : ''}`;
}
function openK(k) {
  editK = k || null; kPhotos = [...(k?.photos || [])]; kFresh = [];
  const f = fK;
  $('#dlgKTitle').textContent = k ? 'Edit calibration' : 'Add calibration';
  $('#errK').textContent = ''; $('#kPhMsg').textContent = ''; $('#kPhIn').value = ''; $('#kDel').hidden = !k;
  f.sampleId.innerHTML = '<option value="">— no sample —</option>' + [...S].sort((a, b) => a.code.localeCompare(b.code, 'tr', { numeric: true })).map(s => `<option value="${esc(s.id)}">${esc(s.code)} · ${esc(s.name)}</option>`).join('');
  const last = !k && K.length ? [...K].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] : null;
  KF.forEach(n => { if (f[n] && n !== 'sampleId') f[n].value = k ? (k[n] || '') : ''; });
  if (k) f.sampleId.value = S.some(s => s.id === k.sampleId) ? k.sampleId : '';
  else {
    f.date.value = today(); f.operator.value = me();
    f.sampleId.value = $('#kS').value || (S.some(s => s.id === sel) ? sel : '');
    if (last) ['tipId', 'atmosphere', 'pressure', 'temp', 'rh', 'pattern'].forEach(n => { f[n].value = last[n] || ''; });
    if (last && !isMx(last)) ['bias', 'current', 'speed'].forEach(n => { f[n].value = last[n] || ''; });
  }
  if (isMx(k)) {
    f.mxRows.value = k.mx.rows; f.mxCols.value = k.mx.cols; f.mxRowP.value = k.mx.rowP; f.mxColP.value = k.mx.colP;
    mxCells = k.mx.cells.map(r => r.map(c => ({ ...c }))); genUI(k.mx.gen || {});
  } else {
    const lm = last && isMx(last) ? last.mx : null;
    f.mxRows.value = lm ? lm.rows : 3; f.mxCols.value = lm ? lm.cols : 3; f.mxRowP.value = lm ? lm.rowP : 'bias'; f.mxColP.value = lm ? lm.colP : 'speed';
    mxCells = []; genUI(lm ? lm.gen || {} : { g_bias_s: last?.bias || '', g_current_s: last?.current || '', g_speed_s: last?.speed || '' });
  }
  mxV = isMx(k) && cellsOf(k).some(c => c.dose) ? 'r' : 'p';
  setMode(k ? (isMx(k) ? 'matrix' : 'single') : (ls.get('pd-kmode') || 'single'));
  doseTouched = !!k && !isMx(k) && fmtN(autoDose(k.current, k.speed)) !== (k.dose || '') && !!k.dose;
  doseHint(); drawKPh(); $('#dlgK').showModal();
}
$('#kAdd').addEventListener('click', () => openK());
['current', 'speed'].forEach(n => fK[n].addEventListener('input', doseHint));
fK.current.addEventListener('change', () => { fK.current.value = negI(fK.current.value); doseHint(); });
fK.dose.addEventListener('input', () => { doseTouched = fK.dose.value.trim() !== ''; doseHint(); });
$('#kPh').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { kPhotos = kPhotos.filter(f => f.id !== b.dataset.rm); drawKPh(); } });
$('#kPhIn').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  for (const [i, file] of files.entries()) {
    $('#kPhMsg').textContent = `Adding ${i + 1}/${files.length}: ${file.name}`;
    try { const b = await shrink(file), id = uid(), type = b.type || file.type || 'application/octet-stream'; await store.put('files', { id, name: file.name, type, blob: b }); kPhotos.push({ id, name: file.name, type }); kFresh.push(id); drawKPh(); }
    catch (err) { $('#kPhMsg').textContent = `Could not add ${file.name}: ${errMsg(err)}`; return; }
  }
  $('#kPhMsg').textContent = '';
});
fK.addEventListener('submit', async e => {
  if (e.submitter?.value !== 'ok') return; e.preventDefault(); const f = e.target;
  const k = { id: editK?.id || uid() };
  KF.forEach(n => { k[n] = f[n] ? f[n].value.trim() : ''; });
  k.sampleCode = (S.find(s => s.id === k.sampleId) || {}).code || (editK && !k.sampleId ? editK.sampleCode || '' : '');
  k.photos = kPhotos; k.createdAt = editK?.createdAt || Date.now(); k.updatedAt = Date.now();
  if (fK.classList.contains('matrix')) {
    sizeMx();
    const cells = mxCells.map(r => r.map(c => { const o = { ...c, current: negI(c.current) }; cellDose(o); return o; }));
    if (!cells.flat().some(c => c.bias || c.current || c.speed)) { $('#errK').textContent = 'Enter parameters in at least one matrix cell, or use "Fill matrix with these values".'; return; }
    const gen = Object.fromEntries([...fK.querySelectorAll('#genBody input')].map(i => [i.name, i.value.trim()]));
    Object.assign(k, { bias: '', current: '', speed: '', dose: '', linewidth: '', result: '', mode: 'matrix', mx: { rows: cells.length, cols: cells[0].length, rowP: f.mxRowP.value, colP: f.mxColP.value, gen, cells } });
  } else {
    k.current = negI(k.current);
    if (!['current', 'speed', 'dose', 'temp', 'rh', 'linewidth', 'bias'].some(n => k[n])) { $('#errK').textContent = 'Enter at least one measurement or parameter.'; return; }
  }
  try {
    const removed = (editK?.photos || []).filter(o => !kPhotos.some(p => p.id === o.id));
    await putCalib(k); kFresh = []; $('#dlgK').close();
    for (const r of removed) await delFile(r.id);
    render();
  } catch (err) { $('#errK').textContent = errMsg(err); }
});
$('#dlgK').addEventListener('close', async () => { const f = kFresh; kFresh = []; for (const id of f) await delFile(id); });
$('#kDel').addEventListener('click', async () => {
  const k = editK; if (!k) return;
  $('#dlgK').close();
  if (await ask('Delete calibration', `The ${isMx(k) ? `${k.mx.rows}×${k.mx.cols} matrix ` : ''}calibration from ${k.date || 'no date'} (tip ${k.tipId || '—'}) and its ${(k.photos || []).length} file(s) will be permanently deleted from this device. This cannot be undone.`, 'Delete')) {
    try { await store.del('calibs', k.id); for (const f of k.photos || []) await delFile(f.id); K = K.filter(x => x.id !== k.id); render(); } catch (err) { note(errMsg(err)); }
  }
});
$('#kCsv').addEventListener('click', () => {
  const c = v => { v = String(v ?? ''); return /[",;\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const head = ['date', 'sample', 'tip_id', 'operator', 'record_type', 'cell', 'temperature_C', 'rel_humidity_%', 'ambient', 'pressure', 'bias_V', 'current_pA', 'speed_um_s', 'dose_nC_cm', 'pattern', 'line_width_nm', 'result', 'notes'];
  const lines = [head.join(',')];
  const line = (k, kind, cell, x) => lines.push([k.date, sCode(k), k.tipId, k.operator, kind, cell, k.temp, k.rh, k.atmosphere, k.pressure, x.bias, x.current, x.speed, x.dose, k.pattern, x.linewidth, RES[x.result] || '', k.notes].map(c).join(','));
  kRows().sort((a, b) => (a.date || '').localeCompare(b.date || '')).forEach(k => {
    if (isMx(k)) k.mx.cells.forEach((row, r) => row.forEach((x, ci) => line(k, `matrix ${k.mx.rows}x${k.mx.cols}`, `${r + 1},${ci + 1}`, x)));
    else line(k, 'single', '', k);
  });
  deliver(`spl-calibration-${today()}.csv`, new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' }), 'SPL calibration');
});

/* ---------- SPL log book ---------- */
const stepTip = p => ((p.params || []).find(x => x.k === 'Tip ID') || {}).v || '';
function allTips() { return [...new Set([...K.map(k => k.tipId), ...P.filter(p => p.type === SPLT).map(stepTip)].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr', { numeric: true })); }
function mxView(k) {
  const cp = k.mx.colP, rp = k.mx.rowP;
  return `<div class="scroll" style="margin-top:8px"><table class="mxg mxv"><tr><th></th>${k.mx.cells[0].map((c, i) => `<th>${i + 1}<br><span class="hint">${esc(c[cp] ? c[cp] + ' ' + MXP[cp][1] : '')}</span></th>`).join('')}</tr>${k.mx.cells.map((row, r) => `<tr><th>${r + 1}<br><span class="hint">${esc(row[0][rp] ? row[0][rp] + ' ' + MXP[rp][1] : '')}</span></th>${row.map(c => `<td class="${c.result ? 'r-' + esc(c.result) : ''}">${esc(c.bias || '—')} V<br>${esc(c.current || '—')} pA<br>${esc(c.speed || '—')} µm/s<br><b>${esc(c.dose || '—')}</b> nC/cm${c.linewidth ? `<br>${esc(c.linewidth)} nm` : ''}</td>`).join('')}</tr>`).join('')}</table></div>`;
}
const chips = list => { const l = list.filter(([, v]) => v !== '' && v != null); return l.length ? `<dl class="prm">${l.map(([a, v]) => `<div><dt>${esc(a)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''; };
const u = (v, unit) => v ? `${v} ${unit}` : '';
function lbEntries() {
  return [
    ...K.map(k => ({ t: 'cal', id: k.id, date: k.date || '', ts: k.createdAt || 0, sampleId: k.sampleId, tip: k.tipId || '', txt: kTxt(k), x: k })),
    ...P.filter(p => p.type === SPLT).map(p => ({ t: 'step', id: p.id, date: p.date || '', ts: p.createdAt || 0, sampleId: p.sampleId, tip: stepTip(p), txt: stepTxt(p) + ' ' + low((S.find(s => s.id === p.sampleId) || {}).code), x: p }))
  ];
}
function renderLog() {
  const tv = $('#lTip').value, sv = $('#lS').value, ty = $('#lType').value;
  const tips = allTips();
  $('#lTip').innerHTML = '<option value="">All tips</option>' + tips.map(t => `<option>${esc(t)}</option>`).join(''); $('#lTip').value = tips.includes(tv) ? tv : '';
  $('#lS').innerHTML = '<option value="">All samples</option>' + [...S].sort((a, b) => a.code.localeCompare(b.code, 'tr', { numeric: true })).map(s => `<option value="${esc(s.id)}">${esc(s.code)} · ${esc(s.name)}</option>`).join(''); $('#lS').value = S.some(s => s.id === sv) ? sv : '';
  const ft = $('#lTip').value, fs = $('#lS').value;
  const rows = lbEntries().filter(e => (!ty || e.t === ty) && (!ft || e.tip === ft) && (!fs || e.sampleId === fs) && (!q || e.txt.includes(q)))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.ts - a.ts);
  $('#lSum').innerHTML = `<span><b>${rows.filter(e => e.t === 'cal').length}</b>calibrations</span><span><b>${rows.filter(e => e.t === 'step').length}</b>FE-SPL process steps</span>`;
  if (!rows.length) { $('#book').innerHTML = `<p class="empty" style="padding:20px 18px 20px 122px">${lbEntries().length ? 'No entries match the filter.' : 'The log book collects SPL calibrations and "FE-SPL writing" process steps here in date order. No entries yet.'}</p>`; return; }
  let html = '', day = null;
  for (const e of rows) {
    if (e.date !== day) { day = e.date; html += `<div class="lday">${esc(day ? new Date(day + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : 'Undated')}</div>`; }
    const time = e.ts ? new Date(e.ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';
    const smp = S.find(s => s.id === e.sampleId);
    let body;
    if (e.t === 'cal') {
      const k = e.x;
      body = `<h3>${isMx(k) ? `Dose matrix ${k.mx.rows}×${k.mx.cols}` : 'Calibration'}<span>${esc(sCode(k))}${k.tipId ? ' · tip ' + esc(k.tipId) : ''}${k.operator ? ' · ' + esc(k.operator) : ''}</span>${isMx(k) ? resCell(k) : resBadge(k.result)}</h3>`
        + chips([['T', u(k.temp, '°C')], ['RH', u(k.rh, '%')], ['Ambient', k.atmosphere], ['Pressure', k.pressure], ['Pattern', k.pattern]])
        + (isMx(k) ? mxView(k) : chips([['Bias', u(k.bias, 'V')], ['Current', u(k.current, 'pA')], ['Speed', u(k.speed, 'µm/s')], ['Dose', u(k.dose, 'nC/cm')], ['Line', u(k.linewidth, 'nm')]]));
    } else {
      const p = e.x;
      body = `<h3>FE-SPL writing<span>${esc(smp ? smp.code + ' · ' + smp.name : '—')}${p.equipment ? ' · ' + esc(p.equipment) : ''}${p.operator ? ' · ' + esc(p.operator) : ''}</span>${resBadge(p.result)}</h3>` + chips((p.params || []).map(x => [x.k, fmtP(x)]));
    }
    const ph = (e.x.photos || []).length ? `<div class="ph">${e.x.photos.map(f => thumb(f, 'view')).join('')}</div>` : '';
    html += `<div class="lent" data-t="${e.t}" data-id="${esc(e.id)}"><div class="lt">${esc(time)}<b class="${e.t === 'cal' ? 'cal' : ''}">${e.t === 'cal' ? 'Calibration' : 'Process'}</b></div><div>${body}${e.x.notes ? `<p>${esc(e.x.notes)}</p>` : ''}${ph}</div></div>`;
  }
  $('#book').innerHTML = html; hydrate($('#book'));
}
for (const id of ['#lTip', '#lS', '#lType']) $(id).addEventListener('change', renderLog);
$('#lPrint').addEventListener('click', () => window.print());
$('#book').addEventListener('click', async e => {
  const ph = e.target.closest('[data-ph]'); if (ph) { e.stopPropagation(); return openPh(ph); }
  const en = e.target.closest('.lent'); if (!en) return;
  if (en.dataset.t === 'cal') openK(K.find(k => k.id === en.dataset.id));
  else { const p = P.find(x => x.id === en.dataset.id); if (p) { sel = p.sampleId; openP(p); } }
});

/* 1.5: Turkish step types, parameter names and statuses → English (idempotent; also runs after sync) */
async function migrate15() {
  for (const s of [...S]) if (STATMAP[s.status]) await putSample({ ...s, status: STATMAP[s.status], updatedAt: Date.now() });
  for (const p of [...P]) if (isTR(p)) await putStep({ ...enStep(p), updatedAt: Date.now() });
}
/* migrate old records: negative current, "Emisyon akımı" → "Akım setpoint" */
async function migrate14() {
  if (ls.get('pd-mig14')) return;
  for (const k of [...K]) if (!isMx(k) && num(k.current) > 0) await putCalib({ ...k, current: negI(k.current), updatedAt: Date.now() });
  for (const p of [...P]) if (p.type === 'FE-SPL yazım') {
    let ch = false;
    const params = (p.params || []).map(x => { let y = x; if (y.k === 'Emisyon akımı') { y = { ...y, k: 'Akım setpoint' }; ch = true; } if (y.k === 'Akım setpoint' && num(y.v) > 0) { y = { ...y, v: negI(y.v) }; ch = true; } return y; });
    if (ch) await putStep({ ...p, params, updatedAt: Date.now() });
  }
  ls.set('pd-mig14', '1');
}

/* ---------- Google Drive senkronu ---------- */
const SYNCED = ['samples', 'steps', 'calibs'];
const CLIENT_ID = (window.PD_CONFIG && window.PD_CONFIG.googleClientId) || '';
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
let inSync = false, syncing = false, syncTimer = null, syncAgain = false;
const getJSON = (k, d) => { try { return JSON.parse(ls.get(k) || 'null') ?? d; } catch { return d; } };
const tombs = () => getJSON('pd-tombs', {});
function tomb(id) { const t = tombs(); t[id] = Date.now(); ls.set('pd-tombs', JSON.stringify(t)); }
function untomb(id) { const t = tombs(); if (id in t) { delete t[id]; ls.set('pd-tombs', JSON.stringify(t)); } }
const driveOn = () => !!CLIENT_ID && ls.get('pd-gOn') === '1';
const GD = {
  token: null, exp: 0, loading: null,
  restore() { const t = getJSON('pd-gTok', null); if (t && t.e > Date.now() + 60e3) { this.token = t.t; this.exp = t.e; } },
  valid() { return !!this.token && Date.now() < this.exp - 60e3; },
  lib() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    if (!this.loading) this.loading = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => res(); s.onerror = () => { this.loading = null; rej(new Error('Could not load Google sign-in. Check your internet connection.')); };
      document.head.appendChild(s);
    });
    return this.loading;
  },
  async auth(interactive) {
    if (this.valid()) return this.token;
    if (!interactive) throw Object.assign(new Error('The Drive session expired.'), { auth: true });
    await this.lib();
    return new Promise((res, rej) => {
      const c = google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID, scope: SCOPE, prompt: '',
        callback: r => {
          if (r.error) return rej(new Error('Google permission was not granted: ' + r.error));
          if (google.accounts.oauth2.hasGrantedAllScopes && !google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return rej(new Error('Drive access was not granted. Tick the permission box when connecting.'));
          this.token = r.access_token; this.exp = Date.now() + (Number(r.expires_in) || 3600) * 1000;
          ls.set('pd-gTok', JSON.stringify({ t: this.token, e: this.exp })); res(this.token);
        },
        error_callback: e => rej(new Error(e?.type === 'popup_closed' ? 'The Google window was closed.' : e?.type === 'popup_failed_to_open' ? 'The Google window could not open (check the pop-up blocker).' : 'Google sign-in did not complete.'))
      });
      c.requestAccessToken();
    });
  },
  async api(path, opt = {}) {
    if (!this.valid()) throw Object.assign(new Error('The Drive session expired.'), { auth: true });
    const r = await fetch('https://www.googleapis.com' + path, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + this.token } });
    if (r.status === 401) { this.token = null; ls.set('pd-gTok', ''); throw Object.assign(new Error('The Drive session expired.'), { auth: true }); }
    if (!r.ok) throw new Error(`Drive error ${r.status}: ${(await r.text()).slice(0, 160)}`);
    return r;
  },
  async list() {
    const out = []; let pt = '';
    do {
      const j = await (await this.api(`/drive/v3/files?spaces=appDataFolder&pageSize=1000&fields=nextPageToken,files(id,name)${pt ? '&pageToken=' + encodeURIComponent(pt) : ''}`)).json();
      out.push(...(j.files || [])); pt = j.nextPageToken || '';
    } while (pt);
    return out;
  },
  async get(id) { return this.api(`/drive/v3/files/${encodeURIComponent(id)}?alt=media`); },
  async put(name, blob, id) {
    const fd = new FormData();
    fd.append('metadata', new Blob([JSON.stringify(id ? {} : { name, parents: ['appDataFolder'] })], { type: 'application/json' }));
    fd.append('file', blob);
    const url = id ? `/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=multipart&fields=id` : '/upload/drive/v3/files?uploadType=multipart&fields=id';
    return (await this.api(url, { method: id ? 'PATCH' : 'POST', body: fd })).json();
  }
};
function mergeList(local, remote, tb) {
  const m = new Map();
  for (const r of [...(Array.isArray(remote) ? remote : []), ...local]) {
    if (!r || typeof r.id !== 'string') continue;
    const cur = m.get(r.id);
    if (!cur || (Number(r.updatedAt) || 0) > (Number(cur.updatedAt) || 0)) m.set(r.id, r);
  }
  for (const [id, r] of m) if (tb[id] && tb[id] >= (Number(r.updatedAt) || 0)) m.delete(id);
  return [...m.values()];
}
async function applyMerged(name, cur, merged) {
  const want = new Map(merged.map(r => [r.id, r]));
  for (const r of cur) if (!want.has(r.id)) { await store.del(name, r.id); for (const f of r.photos || []) await delFile(f.id); }
  for (const r of merged) { const c = cur.find(x => x.id === r.id); if (!c || (Number(c.updatedAt) || 0) !== (Number(r.updatedAt) || 0)) await store.put(name, r); }
}
function syncUI(state, text) {
  const b = $('#syncBtn');
  if (!driveOn()) { b.hidden = true; return; }
  b.hidden = false; b.disabled = state === 'busy';
  b.className = state === 'warn' ? 'sync-warn' : 'sync-ok';
  b.textContent = text || lastSyncText();
}
function lastSyncText() { const t = Number(ls.get('pd-lastSync')); if (!t) return 'Drive: not yet'; const d = new Date(t); return `Drive ✓ ${d.toLocaleDateString('en-GB') === new Date().toLocaleDateString('en-GB') ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' '}${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`; }
function scheduleSync() { if (!driveOn() || !GD.valid()) { if (driveOn()) syncUI('warn', 'Drive: sync now'); return; } clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(false), 4000); }
async function sync(interactive) {
  if (!driveOn()) return;
  if (syncing) { syncAgain = true; return; }
  if (!navigator.onLine) { syncUI('warn', 'Drive: offline'); return; }
  syncing = true; syncUI('busy', 'Syncing…');
  try {
    await GD.auth(interactive);
    const files = await GD.list();
    const snap = files.find(f => f.name === 'defter.json');
    let remote = {};
    if (snap) { try { remote = await (await GD.get(snap.id)).json(); } catch { remote = {}; } }
    const tb = { ...(obj(remote.tombs) ? remote.tombs : {}) };
    for (const [id, t] of Object.entries(tombs())) tb[id] = Math.max(tb[id] || 0, t);
    ls.set('pd-tombs', JSON.stringify(tb));
    const mS = mergeList(S, remote.samples, tb), mP = mergeList(P, remote.steps, tb), mK = mergeList(K, remote.calibs, tb);
    inSync = true;
    try {
      await applyMerged('samples', S, mS); await applyMerged('steps', P, mP); await applyMerged('calibs', K, mK);
    } finally { inSync = false; }
    S = mS; P = mP; K = mK;
    // images: uploaded once to Drive as f_<id>, never changed
    const remoteF = new Map(files.filter(f => f.name.startsWith('f_')).map(f => [f.name.slice(2), f.id]));
    const refs = new Map(); for (const r of [...mP, ...mK]) for (const f of r.photos || []) refs.set(f.id, f);
    let up = 0, down = 0;
    for (const [id, meta] of refs) {
      const local = await store.get('files', id);
      if (local && !remoteF.has(id)) { syncUI('busy', `Uploading image ${++up}`); await GD.put('f_' + id, local.blob); }
      else if (!local && remoteF.has(id)) { syncUI('busy', `Downloading image ${++down}`); const blob = await (await GD.get(remoteF.get(id))).blob(); await store.put('files', { id, name: meta.name || 'file', type: meta.type || blob.type, blob }); }
    }
    const body = new Blob([JSON.stringify({ app: 'proses-defteri', format: 2, updatedAt: Date.now(), by: me(), samples: mS, steps: mP, calibs: mK, tombs: tb })], { type: 'application/json' });
    await GD.put('defter.json', body, snap?.id);
    ls.set('pd-lastSync', String(Date.now()));
    if (S.some(s => STATMAP[s.status]) || P.some(isTR)) { try { await migrate15(); } catch {} }
    syncUI('ok', lastSyncText());
    if (S.length && !S.some(s => s.id === sel)) sel = null;
    render();
  } catch (err) {
    if (err?.auth) syncUI('warn', 'Drive: sync now');
    else { syncUI('warn', 'Drive: error'); note('Drive sync failed: ' + (err?.message || err)); }
    if (interactive && !err?.auth) throw err;
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; scheduleSync(); }
  }
}
$('#syncBtn').addEventListener('click', () => sync(true).catch(() => {}));
function renderDriveSettings() {
  const on = driveOn();
  let t;
  if (!CLIENT_ID) t = 'Not configured yet: the app needs a Google Client ID.';
  else if (!on) t = 'Once connected, samples, steps, calibrations and images are backed up automatically to a hidden app folder in your own Google Drive. Phones and computers connected with the same account stay in sync. The app cannot see your other Drive files.';
  else t = `Connected. ${lastSyncText().replace('Drive ✓', 'Last sync:')}. Changes sync automatically a few seconds after you make them. The Google session lasts about an hour; when it expires, tap the "Drive" button at the top.`;
  $('#gDrive').textContent = t;
  $('#gConnect').hidden = on || !CLIENT_ID; $('#gSyncNow').hidden = !on; $('#gDisconnect').hidden = !on;
}
$('#gConnect').addEventListener('click', async () => {
  ls.set('pd-gOn', '1');
  try { await sync(true); renderDriveSettings(); }
  catch (err) { if (!ls.get('pd-lastSync')) ls.set('pd-gOn', ''); $('#gDrive').textContent = err?.message || String(err); syncUI(); }
});
$('#gSyncNow').addEventListener('click', async () => { try { await sync(true); } catch (err) { $('#gDrive').textContent = err?.message || String(err); } renderDriveSettings(); });
$('#gDisconnect').addEventListener('click', async () => {
  if (!await ask('Disconnect Drive', 'This device will stop syncing with Drive. Data on this device and the backup in Drive are not deleted.', 'Disconnect')) return;
  try { if (GD.token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(GD.token, () => {}); } catch {}
  GD.token = null; ls.set('pd-gTok', ''); ls.set('pd-gOn', ''); syncUI(); renderDriveSettings();
});

/* ---------- update notice ---------- */
async function checkVersion() {
  try {
    const r = await fetch('version.json', { cache: 'no-store' }); if (!r.ok) return;
    const v = (await r.json()).version;
    if (typeof v === 'string' && v !== VERSION) showUpdate(v);
  } catch {}
}
function showUpdate(v) {
  const n = $('#note'); if (n.querySelector('button')) return; n.textContent = `New version ready (${v}). `;
  const b = document.createElement('button'); b.textContent = 'Reload'; b.className = 'pri'; b.style.cssText = 'min-height:36px;padding:4px 14px;margin-left:6px';
  b.addEventListener('click', async () => {
    b.disabled = true; b.textContent = 'Updating…';
    try { await Promise.all(['./', './index.html', './app.js'].map(u => fetch(u, { cache: 'reload' }))); } catch {}
    setTimeout(() => location.reload(), 900);
  });
  n.appendChild(b);
}

/* ---------- start ---------- */
render();
(async () => {
  if (!('indexedDB' in window)) { note('This browser does not support storing data on the device.'); return; }
  try {
    await store.open();
    [S, P, K] = await Promise.all([store.all('samples'), store.all('steps'), store.all('calibs')]);
    note(''); try { await migrate14(); await migrate15(); } catch {} render();
    GD.restore();
    if (driveOn()) { if (GD.valid()) sync(false); else syncUI('warn', 'Drive: sync now'); }
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && driveOn() && GD.valid() && Date.now() - Number(ls.get('pd-lastSync') || 0) > 60e3) sync(false); });
    const lb = ls.get('pd-lastBackup');
    if (S.length && !driveOn() && (!lb || (Date.now() - new Date(lb + 'T12:00').getTime()) > 14 * 864e5)) note(lb ? `Last backup was on ${lb}. Consider taking a new one with "Backup".` : 'No backup yet. Your data lives only on this device, so take one with "Backup" or connect Google Drive in Settings.');
  } catch (err) { note('Could not open the notebook: ' + (err?.message || err)); }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { reg.update().catch(() => {}); checkVersion(); } });
    } catch {}
    checkVersion();
  }
})();
}
