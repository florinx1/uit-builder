/* UIT Builder – interfața aplicației */
(function () {
  'use strict';
  const C = window.UITCore, CFG = window.UIT_CONFIG;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const today = () => new Date().toISOString().slice(0, 10);
  const fmt = (v, d) => v === null || v === undefined || v === '' || isNaN(v) ? '' : (+v).toFixed(d === undefined ? 2 : d);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  const PURPOSES = [
    ['100101', '101 – Comercializare'], ['100201', '201 – Producție'], ['100301', '301 – Gratuități'],
    ['100401', '401 – Echipament comercial'], ['100501', '501 – Mijloace fixe'], ['100601', '601 – Consum propriu'],
    ['100703', '703 – Livrare cu instalare'], ['100801', '801 – Leasing'], ['100802', '802 – Bunuri în garanție'],
    ['100901', '901 – Operațiuni scutite'], ['101001', '1001 – Investiție în curs'], ['101101', '1101 – Donații'], ['109901', '9901 – Altele']];
  const EU = ['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'EL', 'GR', 'ES', 'FI', 'FR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'XI'];
  const DOCTYPES = [['10', '10 – CMR'], ['20', '20 – Factură'], ['30', '30 – Aviz de însoțire'], ['9999', '9999 – Altele']];

  /* ================= STARE ================= */
  const S = {
    user: null, token: null,
    cfg: { suppliers: [], carriers: [], presets: [], addresses: [] },
    parts: new Map(), nc8: null, nc8Year: null,
    scenario: null, h: {}, uits: [], active: 0, leftovers: [], files: { inv: [], bpk: [], pk: [], so: [] }
  };
  const LS = {
    get: (k, d) => { try { const v = localStorage.getItem('uit_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem('uit_' + k, JSON.stringify(v)); } catch (e) { toast('Spațiu local insuficient: ' + e.message, 'err'); } }
  };

  /* ================= API ================= */
  const API = {
    remote: () => !!CFG.API_URL,
    async call(action, payload) {
      if (!CFG.API_URL) throw new Error('Mod local – funcția cere conectarea la Apps Script.');
      const r = await fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ action, token: S.token }, payload || {})) });
      const j = await r.json();
      if (!j.ok) { if (j.auth) { logout(); } throw new Error(j.error || 'Eroare server'); }
      return j.data;
    }
  };

  /* ================= ÎNCĂRCARE DATE ================= */
  async function loadNc8(year) {
    const years = CFG.NC8_YEARS.slice().sort();
    let y = years.includes(year) ? year : years[years.length - 1];
    if (S.nc8 && S.nc8Year === y) return;
    const r = await fetch('data/nc8_' + y + '.json'); S.nc8 = await r.json(); S.nc8Year = y;
    S.nc8List = Object.entries(S.nc8);
  }
  async function loadData() {
    const seedCfg = await (await fetch('data/config_seed.json')).json();
    const seedParts = await (await fetch('data/parts_seed.json')).json();
    S.parts = new Map(seedParts.map(p => [String(p.pn).toUpperCase(), p]));
    if (API.remote()) {
      const d = await API.call('getData');
      S.cfg = d.cfg && d.cfg.suppliers && d.cfg.suppliers.length ? d.cfg : seedCfg;
      (d.parts || []).forEach(p => S.parts.set(String(p.pn).toUpperCase(), Object.assign(S.parts.get(String(p.pn).toUpperCase()) || {}, p)));
      if (!(d.cfg && d.cfg.suppliers && d.cfg.suppliers.length)) API.call('saveCfg', { cfg: S.cfg }).catch(() => { });
    } else {
      S.cfg = LS.get('cfg', seedCfg);
      LS.get('parts', []).forEach(p => S.parts.set(String(p.pn).toUpperCase(), Object.assign(S.parts.get(String(p.pn).toUpperCase()) || {}, p)));
    }
    ['presets', 'addresses'].forEach(k => { if (!S.cfg[k]) S.cfg[k] = seedCfg[k] || []; });
    await loadNc8(new Date().getFullYear());
  }
  async function saveCfg() {
    if (API.remote()) await API.call('saveCfg', { cfg: S.cfg }); else LS.set('cfg', S.cfg);
  }
  async function learnParts(list) {
    list.forEach(p => S.parts.set(String(p.pn).toUpperCase(), Object.assign(S.parts.get(String(p.pn).toUpperCase()) || {}, p)));
    if (API.remote()) await API.call('saveParts', { parts: list });
    else { const loc = LS.get('parts', []); const m = new Map(loc.map(p => [String(p.pn).toUpperCase(), p])); list.forEach(p => m.set(String(p.pn).toUpperCase(), Object.assign(m.get(String(p.pn).toUpperCase()) || {}, p))); LS.set('parts', [...m.values()]); }
  }

  /* ================= UI GENERAL ================= */
  function toast(msg, kind) {
    const t = document.createElement('div'); t.className = 'toast ' + (kind || ''); t.textContent = msg;
    $('#toasts').appendChild(t); setTimeout(() => t.remove(), kind === 'err' ? 7000 : 3500);
  }
  function busy(on, msg) { $('#busy').hidden = !on; if (msg) $('#busyMsg').textContent = msg; }
  function modal(html, onReady) {
    $('#modalBody').innerHTML = html; $('#modal').hidden = false; onReady && onReady($('#modalBody'));
  }
  function closeModal() { $('#modal').hidden = true; $('#modalBody').innerHTML = ''; }
  window.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

  function setTab(t) {
    $$('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    $$('.page').forEach(p => p.hidden = p.id !== 'page-' + t);
    if (t === 'istoric') renderHistory();
    if (t === 'piese') renderParts();
    if (t === 'setari') renderSettings();
  }

  /* ================= LOGIN ================= */
  async function initAuth() {
    if (!API.remote()) { S.user = { name: 'Mod local', email: CFG.DEFAULT_EMAIL }; return startApp(); }
    const saved = LS.get('session', null);
    if (saved && saved.token) { S.token = saved.token; S.user = saved.user; try { return await startApp(); } catch (e) { /* token expirat */ } }
    showLogin();
  }
  async function showLogin() {
    $('#login').hidden = false; $('#app').hidden = true;
    try {
      const users = await API.call('users');
      $('#loginUser').innerHTML = users.map(u => `<option>${esc(u)}</option>`).join('');
    } catch (e) { $('#loginErr').textContent = 'Nu mă pot conecta la server: ' + e.message; }
  }
  async function doLogin(ev) {
    ev.preventDefault();
    $('#loginErr').textContent = '';
    try {
      const d = await API.call('login', { user: $('#loginUser').value, pin: $('#loginPin').value });
      S.token = d.token; S.user = d.user; LS.set('session', { token: d.token, user: d.user });
      $('#loginPin').value = '';
      await startApp();
    } catch (e) { $('#loginErr').textContent = e.message; }
  }
  function logout() { LS.set('session', null); S.token = null; S.user = null; showLogin(); }

  async function startApp() {
    busy(true, 'Încarc datele…');
    try { await loadData(); } finally { busy(false); }
    $('#login').hidden = true; $('#app').hidden = false;
    $('#who').textContent = S.user.name + (API.remote() ? '' : ' · datele rămân doar în acest browser');
    $('#btnLogout').hidden = !API.remote();
    newUit();
  }

  /* ================= UIT NOU ================= */
  function blankHeader() {
    const u = CFG.UNLOAD_DEFAULT;
    return {
      scenario: S.scenario, transportRef: 1, declarant: CFG.DECLARANT, opType: 10, transportDate: '', border: CFG.DEFAULT_BORDER, customs: '',
      supId: '', supVat: '', supName: '', supCC: '', supShort: '',
      carVat: '', carName: '', carCC: 'RO', carShort: '', vehicle: '', trailer1: '', trailer2: '',
      loadCC: '', loadCity: '', loadStreet: '', unloadCounty: u.county, unloadCity: u.city, unloadStreet: u.street,
      docType: '', docNo: '', docDate: '', docDateSync: true, notes: '', purpose: '100101',
      email1: (S.user && S.user.email) || CFG.DEFAULT_EMAIL, email2: ''
    };
  }
  function newUit() {
    S.scenario = null; S.h = blankHeader(); S.uits = []; S.active = 0; S.leftovers = []; S.files = { inv: [], bpk: [], pk: [], so: [] };
    renderNew(); setTab('nou');
  }
  function renderNew() {
    const sc = S.scenario;
    $('#page-nou').innerHTML = `
      <section class="card">
        <h2><span class="step">1</span> Pe baza cărui document faci UIT-ul?</h2>
        <div class="choices">
          ${choice('factura', 'Factură furnizor', 'Ai factura PDF (ex. Foton Germania / Brock). Documentul din UIT: factura (20).')}
          ${choice('aberg', 'CMR – Aberg', 'Ai packing list-urile (câte unul pe palet) + sales order-urile. Un UIT pe palet. Documentul: CMR (10), fără număr.')}
          ${choice('manual', 'Manual', 'Vehicule PowerTruck / Wielton sau orice linii introduse de mână.')}
        </div>
      </section>
      <div id="flow">${sc ? flowHtml() : ''}</div>`;
    $$('.choice').forEach(b => b.onclick = () => pickScenario(b.dataset.sc));
    if (sc) bindFlow();
  }
  const choice = (id, t, d) => `<button class="choice ${S.scenario === id ? 'on' : ''}" data-sc="${id}"><b>${t}</b><span>${d}</span></button>`;

  function pickScenario(sc) {
    if (S.uits.length && !confirm('Schimbi scenariul? Liniile introduse se pierd.')) return;
    S.scenario = sc; S.h = blankHeader(); S.uits = []; S.leftovers = []; S.files = { inv: [], bpk: [], pk: [], so: [] };
    S.h.docType = sc === 'aberg' ? '10' : '20';
    if (sc === 'aberg') applySupplier(S.cfg.suppliers.find(s => s.id === 'ABERG'));
    if (sc === 'manual') S.uits = [{ key: uid(), extra: '', lines: [], fileName: '' }];
    renderNew();
  }

  function flowHtml() {
    const sc = S.scenario;
    let docs = '';
    if (sc === 'factura') docs = `
      <section class="card"><h2><span class="step">2</span> Încarcă factura</h2>
        ${drop('inv', 'Factura PDF + packing list-urile Brock (dacă le ai)')}
        <p class="muted small">Cu packing list-uri: câte un UIT pe fiecare packing list (B01, B02…), cu greutățile din el. Fără packing list: un UIT pe factură, greutățile le completezi tu.</p>
        <div id="docsInfo"></div></section>`;
    else if (sc === 'aberg') docs = `
      <section class="card"><h2><span class="step">2</span> Încarcă documentele Aberg</h2>
        <div class="grid2">${drop('pk', 'Packing list-uri (PDF) – câte unul pe palet')}${drop('so', 'Sales orders (PDF) – toate pentru acest transport')}</div>
        <div id="docsInfo"></div></section>`;
    else docs = `
      <section class="card"><h2><span class="step">2</span> Furnizor</h2>
        <div class="row"><label>Furnizor <select id="manSup">${supOptions()}</select></label>
        <span class="muted">Liniile le adaugi la pasul 4 (vehicul predefinit sau linie liberă).</span></div></section>`;
    return docs + `
      <section class="card" id="hdrCard"><h2><span class="step">3</span> Date transport</h2>${headerHtml()}</section>
      <section class="card" id="linesCard"><h2><span class="step">4</span> Linii marfă</h2><div id="lines"></div></section>
      <section class="card" id="checkCard"><h2><span class="step">5</span> Verificare și export</h2><div id="check"></div></section>`;
  }
  const drop = (k, label) => `<label class="drop" data-k="${k}"><input type="file" accept="application/pdf" multiple data-k="${k}"><b>${label}</b><span>Trage fișierele aici sau apasă pentru a alege</span><ul class="flist" id="fl-${k}">${S.files[k].map(f => `<li>${esc(f.name)}</li>`).join('')}</ul></label>`;
  const supOptions = sel => '<option value="">– alege –</option>' + S.cfg.suppliers.map(s => `<option value="${esc(s.id)}" ${s.id === (sel || S.h.supId) ? 'selected' : ''}>${esc(s.name)} (${esc(s.vat)})</option>`).join('') + '<option value="__new">+ Furnizor nou…</option>';
  const carOptions = () => '<option value="">– alege –</option>' + S.cfg.carriers.map(c => `<option value="${esc(c.vat)}" ${c.vat === S.h.carVat ? 'selected' : ''}>${esc(c.name)} (${esc(c.vat)})</option>`).join('') + '<option value="__new">+ Transportator nou…</option>';

  function headerHtml() {
    const h = S.h;
    const f = (id, label, val, attrs) => `<label>${label}<input id="h_${id}" data-h="${id}" value="${esc(val)}" ${attrs || ''}></label>`;
    const addrOpts = S.cfg.addresses.map((a, i) => `<option value="${i}" ${a.county === h.unloadCounty && a.city === h.unloadCity && a.street === h.unloadStreet ? 'selected' : ''}>${esc(a.label)}</option>`).join('') + '<option value="__other">Altă adresă…</option>';
    return `
      <div class="hgrid">
        <fieldset><legend>Transport</legend>
          ${f('transportDate', 'Data transportului *', h.transportDate, 'type="date"')}
          <label>Tip operațiune<select data-h="opType"><option value="10">10 – Achiziție intracomunitară</option></select></label>
          ${f('border', 'Punct trecere frontieră', h.border)}
          <label>Scop operațiune<select data-h="purpose">${PURPOSES.map(([v, t]) => `<option value="${v}" ${v === String(h.purpose) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        </fieldset>
        <fieldset><legend>Partener comercial (furnizor)</legend>
          ${S.scenario !== 'manual' ? `<label>Furnizor<select id="supSel">${supOptions()}</select></label>` : ''}
          ${f('supVat', 'Cod TVA *', h.supVat)}${f('supName', 'Denumire *', h.supName)}${f('supCC', 'Țara *', h.supCC, 'maxlength="2"')}
          <button class="link" id="btnVies">Verifică în VIES</button>
        </fieldset>
        <fieldset><legend>Transportator</legend>
          <label>Transportator<select id="carSel">${carOptions()}</select></label>
          ${f('carCC', 'Țara transportatorului *', h.carCC, 'maxlength="2" placeholder="RO, PL, DE…"')}
          <div class="inline">${f('carVat', (h.carCC || 'RO') === 'RO' ? 'CUI *' : 'Cod TVA *', h.carVat, (h.carCC || 'RO') === 'RO' ? 'placeholder="ex. RO36069738"' : 'placeholder="ex. ' + esc(h.carCC) + '1234567890"')}<button class="btn sm" id="btnAnaf" title="${(h.carCC || 'RO') === 'RO' ? 'Completează denumirea din registrul ANAF' : EU.includes(h.carCC) ? 'Verifică codul de TVA în VIES (UE) și preia denumirea' : 'Transportator din afara UE – completează manual'}" ${(h.carCC || 'RO') !== 'RO' && !EU.includes(h.carCC) ? 'disabled' : ''}>${(h.carCC || 'RO') === 'RO' ? 'ANAF' : 'VIES'}</button></div>
          ${f('carName', 'Denumire *', h.carName)}
          <div class="inline">${f('vehicle', 'Nr. auto *', h.vehicle)}${f('trailer1', 'Remorcă 1', h.trailer1)}${f('trailer2', 'Remorcă 2', h.trailer2)}</div>
        </fieldset>
        <fieldset><legend>Încărcare</legend>
          ${f('loadCC', 'Țara / județ *', h.loadCC)}${f('loadCity', 'Localitate *', h.loadCity)}${f('loadStreet', 'Stradă *', h.loadStreet)}
        </fieldset>
        <fieldset><legend>Descărcare</legend>
          <label>Adresă<select id="unloadSel">${addrOpts}</select></label>
          ${f('unloadCounty', 'Județ *', h.unloadCounty)}${f('unloadCity', 'Localitate *', h.unloadCity)}${f('unloadStreet', 'Stradă *', h.unloadStreet)}
        </fieldset>
        <fieldset><legend>Document</legend>
          <label>Tip document *<select data-h="docType">${DOCTYPES.map(([v, t]) => `<option value="${v}" ${v === String(h.docType) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          ${String(h.docType) === '10' ? '<p class="muted small">CMR: fără număr; data documentului = data transportului.</p>' : f('docNo', 'Număr document *', h.docNo)}
          ${f('docDate', 'Data documentului *', h.docDate, 'type="date" ' + (String(h.docType) === '10' ? 'disabled' : ''))}
          ${f('notes', 'Observații', h.notes)}
        </fieldset>
        <fieldset><legend>Notificare e-mail</legend>${f('email1', 'E-mail 1', h.email1)}${f('email2', 'E-mail 2', h.email2)}</fieldset>
      </div>`;
  }

  function bindFlow() {
    // încărcare fișiere
    $$('.drop').forEach(d => {
      const inp = $('input', d), k = d.dataset.k;
      inp.onchange = () => addFiles(k, [...inp.files]);
      d.ondragover = e => { e.preventDefault(); d.classList.add('over'); };
      d.ondragleave = () => d.classList.remove('over');
      d.ondrop = e => { e.preventDefault(); d.classList.remove('over'); addFiles(k, [...e.dataTransfer.files].filter(f => /pdf$/i.test(f.name))); };
    });
    const ms = $('#manSup'); if (ms) ms.onchange = () => { if (ms.value === '__new') return newSupplier(); applySupplier(S.cfg.suppliers.find(s => s.id === ms.value)); rerenderHeader(); renderLines(); };
    bindHeader(); renderLines();
  }
  function bindHeader() {
    $$('[data-h]', $('#hdrCard')).forEach(el => {
      el.addEventListener('change', () => {
        const k = el.dataset.h; S.h[k] = el.value.trim();
        if (['supVat', 'carVat', 'vehicle', 'trailer1', 'trailer2', 'supCC', 'carCC', 'loadCC', 'unloadCounty'].includes(k)) { S.h[k] = S.h[k].toUpperCase().replace(/\s/g, ''); el.value = S.h[k]; }
        if (k === 'carName' && S.h.carName) { S.h.carName = S.h.carName.toUpperCase(); el.value = S.h.carName; S.h.carShort = S.h.carName.split(' ')[0]; }
        if (k === 'transportDate' && String(S.h.docType) === '10') { S.h.docDate = S.h.transportDate; const dd = $('#h_docDate'); if (dd) dd.value = S.h.docDate; }
        if (k === 'transportDate' && S.h.transportDate) loadNc8(+S.h.transportDate.slice(0, 4)).then(renderLines);
        if (k === 'docType') { if (S.h.docType === '10') { S.h.docNo = ''; S.h.docDate = S.h.transportDate; } rerenderHeader(); }
        if (k === 'purpose') S.uits.forEach(u => u.lines.forEach(l => l.purpose = S.h.purpose));
        if (k === 'carCC') { rerenderHeader(); const v = $('#h_carVat'); v && v.focus(); return; }
        renderCheck();
      });
    });
    const ss = $('#supSel'); if (ss) ss.onchange = () => { if (ss.value === '__new') return newSupplier(); applySupplier(S.cfg.suppliers.find(s => s.id === ss.value)); rerenderHeader(); renderLines(); };
    const cs = $('#carSel'); cs.onchange = () => { if (cs.value === '__new') return newCarrier(); applyCarrier(S.cfg.carriers.find(c => c.vat === cs.value)); rerenderHeader(); };
    $('#unloadSel').onchange = e => {
      const v = e.target.value;
      if (v === '__other') { S.h.unloadCounty = ''; S.h.unloadCity = ''; S.h.unloadStreet = ''; }
      else { const a = S.cfg.addresses[+v]; S.h.unloadCounty = a.county; S.h.unloadCity = a.city; S.h.unloadStreet = a.street; }
      rerenderHeader();
    };
    $('#btnAnaf').onclick = e => { e.preventDefault(); carrierLookup(); };
    $('#btnVies').onclick = e => { e.preventDefault(); viesLookup(); };
  }
  function rerenderHeader() { $('#hdrCard').innerHTML = '<h2><span class="step">3</span> Date transport</h2>' + headerHtml(); bindHeader(); renderCheck(); }

  function applySupplier(s) {
    if (!s) return;
    Object.assign(S.h, { supId: s.id, supVat: s.vat, supName: s.name, supCC: s.cc, supShort: s.short || s.id, loadCC: s.load ? s.load.cc : s.cc, loadCity: s.load ? s.load.city : '', loadStreet: s.load ? s.load.street : '' });
    if (S.scenario === 'manual' && s.doc) S.h.docType = String(s.doc);
  }
  function applyCarrier(c) {
    if (!c) return;
    Object.assign(S.h, { carVat: c.vat, carName: c.name, carCC: c.cc || 'RO', carShort: c.short || c.name.split(' ')[0], vehicle: c.veh || S.h.vehicle, trailer1: c.trl || '' });
  }

  /* ---- ANAF / VIES ---- */
  function carrierLookup() {
    const cc = (S.h.carCC || 'RO').toUpperCase();
    if (cc === 'RO') return anafLookup();
    if (EU.includes(cc)) return viesCarrier(cc);
    toast('Transportator din afara UE: completează manual codul și denumirea.', 'warn');
  }
  async function viesCarrier(cc) {
    const raw = (S.h.carVat || ($('#h_carVat') || {}).value || '').toUpperCase().replace(/[\s.-]/g, '');
    const num = raw.replace(new RegExp('^' + cc), '').replace(/^EL/, '');
    if (!num) return toast('Scrie întâi codul de TVA al transportatorului.', 'err');
    busy(true, 'Verific în VIES…');
    try {
      const d = await API.call('vies', { cc, num });
      if (!d.valid) { toast(`VIES: codul ${cc}${num} NU este valid în UE.`, 'err'); return; }
      S.h.carVat = cc + num;
      if (d.name && d.name.trim() && d.name.trim() !== '---') { S.h.carName = d.name.trim().toUpperCase(); S.h.carShort = S.h.carName.split(' ')[0]; toast('VIES: cod valid – ' + d.name); }
      else toast('VIES: cod valid, dar ' + cc + ' nu publică denumirea firmei. Scrie-o manual (de pe CMR).', 'warn');
      rerenderHeader();
      if (S.h.carName) offerSaveCarrier();
    } catch (e) { toast(e.message, 'err'); } finally { busy(false); }
  }
  async function anafLookup() {
    const cui = (S.h.carVat || $('#h_carVat').value).replace(/\D/g, '');
    if (!cui) return toast('Scrie întâi CUI-ul transportatorului.', 'err');
    busy(true, 'Caut în registrul ANAF…');
    try {
      const d = await API.call('anaf', { cui, date: today() });
      if (!d) throw new Error('CUI negăsit în registrul ANAF.');
      S.h.carVat = (d.scpTVA === false ? '' : 'RO') + cui; S.h.carName = d.denumire.toUpperCase(); S.h.carCC = 'RO';
      if (d.scpTVA === false) toast('Firma nu e plătitoare de TVA – CUI fără „RO”.', 'warn');
      if (d.inactiv) toast('Atenție: firma figurează ca INACTIVĂ la ANAF.', 'err');
      S.h.carShort = S.h.carName.split(' ')[0];
      rerenderHeader(); toast('Denumire preluată de la ANAF: ' + d.denumire);
      offerSaveCarrier();
    } catch (e) { toast(e.message, 'err'); } finally { busy(false); }
  }
  function offerSaveCarrier() {
    if (S.cfg.carriers.some(c => c.vat === S.h.carVat)) return;
    if (!confirm(`Salvez ${S.h.carName} în lista transportatorilor?`)) return;
    S.cfg.carriers.push({ vat: S.h.carVat, name: S.h.carName, cc: S.h.carCC, veh: S.h.vehicle, trl: S.h.trailer1, short: S.h.carShort });
    saveCfg().then(() => { toast('Transportator salvat.'); rerenderHeader(); }).catch(e => toast(e.message, 'err'));
  }
  async function viesLookup() {
    const v = (S.h.supVat || '').toUpperCase();
    const m = v.match(/^([A-Z]{2})(.+)$/);
    if (!m) return toast('Scrie codul de TVA cu prefixul țării (ex. PL8322093448).', 'err');
    busy(true, 'Verific în VIES…');
    try {
      const d = await API.call('vies', { cc: m[1], num: m[2] });
      if (!d.valid) toast('VIES: codul de TVA NU este valid!', 'err');
      else { toast('VIES: cod valid – ' + (d.name || '(fără nume publicat)')); if (d.name && d.name !== '---' && !S.h.supName) { S.h.supName = d.name.toUpperCase(); rerenderHeader(); } }
    } catch (e) { toast(e.message, 'err'); } finally { busy(false); }
  }
  function newCarrier() {
    S.h.carVat = ''; S.h.carName = ''; S.h.carShort = ''; S.h.vehicle = ''; S.h.trailer1 = ''; S.h.carCC = S.h.carCC || 'RO';
    rerenderHeader(); $('#h_carCC').focus();
    toast('Alege țara transportatorului, scrie codul și apasă ANAF (RO) sau VIES (UE).');
  }
  function newSupplier() {
    modal(`<h3>Furnizor nou</h3>
      <div class="fgrid">
        <label>Cod scurt (pentru numele fișierului)<input id="ns_id" placeholder="ex. KOGEL"></label>
        <label>Cod TVA<input id="ns_vat" placeholder="ex. DE123456789"></label>
        <label>Denumire<input id="ns_name"></label>
        <label>Țara<input id="ns_cc" maxlength="2"></label>
        <label>Tip document implicit<select id="ns_doc">${DOCTYPES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
        <label>Cod NC sugerat (opțional)<input id="ns_nc" maxlength="8"></label>
        <label>Încărcare – țara<input id="ns_lcc" maxlength="2"></label>
        <label>Încărcare – localitate<input id="ns_lcity"></label>
        <label>Încărcare – stradă<input id="ns_lstreet"></label>
      </div>
      <div class="actions"><button class="btn ghost" id="ns_vies">Verifică VIES</button><span class="grow"></span><button class="btn ghost" data-close>Renunță</button><button class="btn" id="ns_ok">Salvează</button></div>`, b => {
      $('[data-close]', b).onclick = () => { closeModal(); rerenderHeader(); };
      $('#ns_vies', b).onclick = async () => {
        const v = $('#ns_vat').value.toUpperCase().replace(/\s/g, ''); const m = v.match(/^([A-Z]{2})(.+)$/);
        if (!m) return toast('Cod TVA cu prefix de țară.', 'err');
        try { const d = await API.call('vies', { cc: m[1], num: m[2] }); if (!d.valid) toast('Cod TVA invalid în VIES.', 'err'); else { $('#ns_name').value = (d.name || '').toUpperCase(); $('#ns_cc').value = m[1]; toast('Valid în VIES.'); } } catch (e) { toast(e.message, 'err'); }
      };
      $('#ns_ok', b).onclick = async () => {
        const s = { id: $('#ns_id').value.trim().toUpperCase(), vat: $('#ns_vat').value.toUpperCase().replace(/\s/g, ''), name: $('#ns_name').value.trim().toUpperCase(), cc: $('#ns_cc').value.trim().toUpperCase(), doc: +$('#ns_doc').value, nc: $('#ns_nc').value.trim(), load: { cc: $('#ns_lcc').value.trim().toUpperCase(), city: $('#ns_lcity').value.trim().toUpperCase(), street: $('#ns_lstreet').value.trim() } };
        s.short = s.id;
        if (!s.id || !s.vat || !s.name) return toast('Completează codul scurt, TVA și denumirea.', 'err');
        S.cfg.suppliers.push(s); await saveCfg().catch(e => toast(e.message, 'err'));
        applySupplier(s); closeModal(); renderNew();
      };
    });
  }

  /* ---- fișiere ---- */
  async function addFiles(k, files) {
    if (!files.length) return;
    busy(true, 'Citesc documentele…');
    try {
      for (const f of files) {
        const items = await C.pdfItems(window.pdfjsLib, new Uint8Array(await f.arrayBuffer()));
        const kind = C.detect(items);
        let parsed = null;
        if (kind === 'foton_invoice') parsed = C.parseFotonInvoice(items);
        else if (kind === 'aberg_packing') parsed = C.parseAbergPacking(items);
        else if (kind === 'aberg_so') parsed = C.parseAbergSO(items);
        else if (kind === 'brock_packing') parsed = C.parseBrockPacking(items);
        if (!parsed) { toast(`„${f.name}”: nu recunosc formatul documentului.`, 'err'); continue; }
        const target = { foton_invoice: 'inv', brock_packing: 'bpk', aberg_packing: 'pk', aberg_so: 'so' }[kind];
        if (S.scenario === 'aberg' && (target === 'inv' || target === 'bpk')) { toast(`„${f.name}” e o factură – în scenariul Aberg pune packing list + sales orders.`, 'err'); continue; }
        if (S.scenario === 'factura' && target !== 'inv' && target !== 'bpk') { toast(`„${f.name}” nu e o factură sau un packing list Brock.`, 'err'); continue; }
        parsed.warnings.forEach(w => toast(f.name + ': ' + w, 'warn'));
        S.files[target] = S.files[target].filter(x => x.name !== f.name).concat([{ name: f.name, parsed }]);
      }
    } catch (e) { console.error(e); toast('Eroare la citirea PDF: ' + e.message, 'err'); }
    finally { busy(false); }
    buildFromDocs();
  }

  function partInfo(pn) { return pn ? S.parts.get(String(pn).toUpperCase()) : null; }
  function enrichLine(l, sup) {
    const p = partInfo(l.pn);
    l.purpose = l.purpose || S.h.purpose;
    if (!l.nc) {
      if (p && p.nc) { l.nc = p.nc; l.ncSrc = 'listă'; }
      else if (sup && sup.nc) { l.nc = sup.nc; l.ncUnconfirmed = true; l.ncSrc = 'sugerat'; }
    }
    if ((l.net === null || l.net === undefined) && p && p.w) { l.net = C.r3(p.w * l.qty); l.netSrc = 'listă'; }
    if ((l.gross === null || l.gross === undefined) && p && p.gw) { l.gross = C.r3(p.gw * l.qty); l.grossSrc = 'listă'; }
    return l;
  }

  function buildFromDocs() {
    if (S.scenario === 'factura') {
      S.uits = S.files.inv.map(f => {
        const inv = f.parsed;
        return { key: f.name, extra: '', inv, lines: inv.lines.map((l, i) => ({ crt: i + 1, pn: l.pn, name: l.name, qty: l.qty, um: 'H87', price: l.price, value: l.value, currency: inv.currency || 'EUR', net: null, gross: null })) };
      });
      const inv = S.files.inv[0] && S.files.inv[0].parsed;
      if (inv) {
        const sup = S.cfg.suppliers.find(s => s.vat === inv.supplierVat);
        if (sup) applySupplier(sup); else if (inv.supplierVat) { S.h.supVat = inv.supplierVat; S.h.supCC = inv.supplierVat.slice(0, 2); toast('Furnizor necunoscut (' + inv.supplierVat + ') – completează sau adaugă-l.', 'warn'); }
        S.h.docType = '20'; S.h.docNo = inv.number; S.h.docDate = inv.date;
      }
      const sup = S.cfg.suppliers.find(s => s.id === S.h.supId);
      let extraInfo = '';
      if (S.files.bpk.length) {
        // un UIT pe fiecare packing list; prețurile din factură(i), greutățile = „Line Weight” (total pe linie)
        const priceMap = new Map();
        S.files.inv.forEach(f => f.parsed.lines.forEach(l => { if (!priceMap.has(l.pn.toUpperCase())) priceMap.set(l.pn.toUpperCase(), { l, inv: f.parsed }); }));
        const used = new Map();
        const pls = S.files.bpk.map(f => f.parsed).sort((a, b) => String(a.number).localeCompare(String(b.number)));
        const base = Object.assign({}, S.h);
        S.uits = pls.map(pl => {
          const inv = (pls.length && S.files.inv.map(f => f.parsed).find(i => i.number === pl.invoiceRef)) || (S.files.inv[0] && S.files.inv[0].parsed) || null;
          const lines = pl.lines.map((x, i) => {
            const m = priceMap.get(x.pn.toUpperCase());
            used.set(x.pn.toUpperCase(), (used.get(x.pn.toUpperCase()) || 0) + x.qty);
            return { crt: i + 1, pn: x.pn, name: m ? m.l.name : '', qty: x.qty, um: 'H87', price: m ? m.l.price : null,
              value: m ? C.r2(m.l.price * x.qty) : null, currency: m ? (m.inv.currency || 'EUR') : 'EUR',
              net: x.weight, gross: x.weight, unitNet: x.qty ? C.r3(x.weight / x.qty) : null, lineWeight: true,
              status: m ? '' : 'nepotrivit', soName: '' };
          });
          const whKey = (pl.warehouse || '').toUpperCase();
          const whAddr = sup && sup.warehouses && sup.warehouses[whKey];
          const h = Object.assign({}, base, { loadCC: (whAddr && whAddr.cc) || 'DE', loadCity: (whAddr && whAddr.city) || whKey, loadStreet: (whAddr && whAddr.street) || '', transportDate: base.transportDate || pl.date });
          return { key: pl.number, extra: pl.shipment, bpk: pl, inv, h, lines: lines.map(l => enrichLine(l, sup)) };
        });
        S.active = 0; S.h = S.uits[0].h;
        const missing = []; S.files.inv.forEach(f => f.parsed.lines.forEach(l => { const q = used.get(l.pn.toUpperCase()) || 0; if (q < l.qty) missing.push(`${l.pn} ${l.name} – ${l.qty - q} buc`); }));
        extraInfo = S.files.bpk.map(f => `<p class="ok">✓ ${esc(f.name)}: ${esc(f.parsed.number)}, depozit ${esc(f.parsed.warehouse)}, ${f.parsed.lines.length} repere, ${f.parsed.sumQty} buc, ${fmt(f.parsed.sumWeight)} kg (greutate totală pe linie)</p>`).join('') +
          (S.files.inv.length && missing.length ? `<details open><summary class="bad">${missing.length} repere din factură nu apar în packing list-urile încărcate (vin probabil în alt transport)</summary><ul>${missing.map(m => `<li>${esc(m)}</li>`).join('')}</ul></details>` : (S.files.inv.length ? '<p class="ok">✓ Toate reperele din factură se regăsesc în packing list-uri.</p>' : '<p class="bad">Încarcă și factura – din ea iau prețurile și denumirile.</p>'));
      } else S.uits.forEach(u => u.lines.forEach(l => enrichLine(l, sup)));
      $('#docsInfo').innerHTML = extraInfo + S.files.inv.map(f => `<p class="ok">✓ ${esc(f.name)}: factura ${esc(f.parsed.number)} din ${esc(f.parsed.date)}, ${f.parsed.lines.length} repere, total ${fmt(f.parsed.total)} ${esc(f.parsed.currency)}${Math.abs((f.parsed.sum || 0) - (f.parsed.total || 0)) < 0.011 ? ' – suma liniilor corespunde' : ' – <b class="bad">suma liniilor NU corespunde</b>'}</p>`).join('');
    } else if (S.scenario === 'aberg') {
      const pks = S.files.pk.map(f => f.parsed).sort((a, b) => (a.package || 0) - (b.package || 0));
      const sos = S.files.so.map(f => f.parsed);
      const m = C.matchAberg(pks, sos);
      const sup = S.cfg.suppliers.find(s => s.id === S.h.supId);
      S.uits = m.uits.map((u, i) => ({ key: 'pk' + (u.package || i + 1), extra: u.package || i + 1, pk: u, lines: u.lines.map(l => enrichLine(l, sup)) }));
      S.leftovers = m.leftovers;
      if (!S.h.transportDate && pks[0] && pks[0].date) { S.h.transportDate = pks[0].date; S.h.docDate = pks[0].date; }
      const shipping = sos.flatMap(s => s.lines.filter(l => l.shipping).map(l => `${s.number}: ${l.name} ${fmt(l.value)} ${s.currency}`));
      $('#docsInfo').innerHTML =
        S.files.pk.map(f => `<p class="ok">✓ ${esc(f.name)}: palet ${esc(f.parsed.package)}, ${f.parsed.lines.length} repere, brut marfă ${fmt(f.parsed.sumGross)} kg${f.parsed.palletWeight ? `, palet ${fmt(f.parsed.palletWeight)} kg` : ''}</p>`).join('') +
        S.files.so.map(f => `<p class="ok">✓ ${esc(f.name)}: ${esc(f.parsed.number)}, ${f.parsed.lines.length} poziții, ${fmt(f.parsed.total)} ${esc(f.parsed.currency)}</p>`).join('') +
        (shipping.length ? `<p class="muted">Excluse din UIT (nu sunt marfă): ${shipping.map(esc).join('; ')}</p>` : '') +
        (S.leftovers.length && S.files.pk.length ? `<details><summary>${S.leftovers.length} poziții din sales orders nu apar în packing list-urile încărcate</summary><ul>${S.leftovers.map(l => `<li>${esc(l.so)} poz. ${l.no}: ${esc(l.name)} – ${l.qty} buc</li>`).join('')}</ul></details>` : '');
    }
    rerenderHeader(); renderLines();
  }

  /* ---- linii ---- */
  function renderLines() {
    const box = $('#lines'); if (!box) return;
    if (!S.uits.length) { box.innerHTML = '<p class="muted">Încarcă documentele la pasul 2.</p>'; renderCheck(); return; }
    if (S.active >= S.uits.length) S.active = 0;
    const u = S.uits[S.active];
    const tabs = S.uits.length > 1 || S.scenario === 'aberg' ? `<div class="utabs">${S.uits.map((x, i) => `<button class="utab ${i === S.active ? 'on' : ''}" data-i="${i}">${S.scenario === 'aberg' ? 'Palet ' + esc(x.extra) : x.bpk ? 'Transport ' + esc(x.extra) + ' · ' + esc(x.bpk.warehouse) : esc(x.inv ? x.inv.number : 'UIT ' + (i + 1))} <small>${x.lines.length} linii</small></button>`).join('')}</div>` : '';
    const sumV = C.r2(u.lines.reduce((s, l) => s + (+l.value || 0), 0));
    const sumN = C.r2(u.lines.reduce((s, l) => s + (+l.net || 0), 0));
    const sumG = C.r2(u.lines.reduce((s, l) => s + (+l.gross || 0), 0));
    const unconf = u.lines.filter(l => l.ncUnconfirmed).length;
    box.innerHTML = tabs + `
      <div class="toolbar">
        ${S.scenario === 'manual' ? `<button class="btn sm" id="addPreset">+ Vehicul predefinit</button><button class="btn sm ghost" id="addLine">+ Linie liberă</button>` : `<button class="btn sm ghost" id="addLine">+ Linie</button>`}
        <button class="btn sm ghost" id="distrib">Distribuie greutăți totale…</button>
        ${unconf ? `<button class="btn sm warn" id="confirmAll">Confirmă ${unconf} coduri NC sugerate</button>` : ''}
        <span class="grow"></span>
        <span class="totals">Valoare <b>${fmt(sumV)}</b> · Net <b>${fmt(sumN)}</b> kg · Brut <b>${fmt(sumG)}</b> kg</span>
      </div>
      <div class="tablewrap"><table class="lines">
        <thead><tr><th>Crt</th><th>Cod piesă / VIN</th><th>Denumire</th><th>Cod NC (8)</th><th>Cant.</th><th>UM</th><th>Net total kg</th><th>Brut kg</th><th>Valoare</th><th>Mon.</th><th></th></tr></thead>
        <tbody>${u.lines.map((l, i) => lineRow(l, i)).join('')}</tbody>
      </table></div>
      ${u.inv && u.inv.total !== null ? `<p class="muted small">Total factură: ${fmt(u.inv.total)} ${esc(u.inv.currency)} ${Math.abs(sumV - u.inv.total) < 0.011 ? '✓ corespunde' : '<b class="bad">≠ suma liniilor</b>'}</p>` : ''}
      ${u.bpk ? `<p class="muted small">Packing list ${esc(u.bpk.number)} (depozit ${esc(u.bpk.warehouse)}, din ${esc(u.bpk.date)}): coloana „Line Weight” este greutatea <b>totală pe linie</b>, nu pe bucată – trecută ca net total și brut. Datele de transport (data, transportator, încărcare) sunt separate pentru fiecare transport: alege tab-ul ca să le completezi.</p>` : ''}
      ${u.pk ? `<p class="muted small">Packing list palet ${esc(u.extra)}: brut marfă (suma liniilor) ${fmt(u.lines.reduce((s, l) => s + (+(l.grossBase !== undefined ? l.grossBase : l.gross) || 0), 0))} kg${u.pk.palletWeight ? ` · paletul ${fmt(u.pk.palletWeight)} kg` : ''}${u.pk.totalGross ? ` · total pe packing list ${fmt(u.pk.totalGross)} kg` : ''}.
        ${u.pk.palletWeight ? `<label class="chk" style="display:inline-flex;margin-left:8px"><input type="checkbox" id="inclPal" ${u.inclPallet ? 'checked' : ''}> include greutatea paletului în brut (împărțită proporțional pe linii)</label>` : ''}</p>` : ''}`;
    $$('.utab', box).forEach(b => b.onclick = () => { S.active = +b.dataset.i; if (S.uits[S.active].h) { S.h = S.uits[S.active].h; rerenderHeader(); } renderLines(); });
    $$('tbody tr', box).forEach(tr => bindLineRow(tr, u));
    const al = $('#addLine'); if (al) al.onclick = () => { u.lines.push({ crt: u.lines.length + 1, pn: '', name: '', nc: '', qty: 1, um: 'H87', net: null, gross: null, value: null, currency: 'EUR', purpose: S.h.purpose }); renderLines(); };
    const ap = $('#addPreset'); if (ap) ap.onclick = () => addPresetDialog(u);
    $('#distrib').onclick = () => distribDialog(u);
    const ip = $('#inclPal'); if (ip) ip.onchange = () => togglePallet(u, ip.checked);
    const ca = $('#confirmAll'); if (ca) ca.onclick = () => { u.lines.forEach(l => { if (l.ncUnconfirmed && S.nc8[l.nc]) { l.ncUnconfirmed = false; l.ncSrc = 'confirmat'; } }); renderLines(); };
    renderCheck();
  }
  function togglePallet(u, on) {
    const pw = +u.pk.palletWeight || 0;
    if (on) {
      u.lines.forEach(l => { if (l.grossBase === undefined) l.grossBase = l.gross; });
      const sum = u.lines.reduce((s, l) => s + (+l.grossBase || 0), 0);
      let acc = 0;
      u.lines.forEach((l, i) => { const add = i === u.lines.length - 1 ? C.r2(pw - acc) : C.r2(pw * (+l.grossBase || 0) / (sum || 1)); acc += add; l.gross = C.r2((+l.grossBase || 0) + add); });
    } else u.lines.forEach(l => { if (l.grossBase !== undefined) { l.gross = l.grossBase; delete l.grossBase; } });
    u.inclPallet = on; renderLines();
  }
  function lineRow(l, i) {
    const nc = String(l.nc || '').replace(/\D/g, '');
    const desc = S.nc8 && S.nc8[nc];
    const ncState = !nc ? 'empty' : nc.length !== 8 || !desc ? 'bad' : l.ncUnconfirmed ? 'warn' : 'good';
    const stat = l.status === 'nepotrivit' ? '<span class="pill bad" title="Nu am găsit prețul în sales orders">fără preț</span>' : l.status === 'de verificat' ? `<span class="pill warn" title="Potrivit cu: ${esc(l.soName)}">verifică SO</span>` : l.so ? `<span class="pill" title="${esc(l.soName)}">${esc(l.so)}</span>` : '';
    return `<tr data-i="${i}">
      <td><input class="w3" data-f="crt" value="${esc(l.crt)}"></td>
      <td><input class="w10" data-f="pn" value="${esc(l.pn)}"></td>
      <td><input class="w20" data-f="name" value="${esc(l.name)}" title="${esc(l.namePl || '')}"></td>
      <td class="nc ${ncState}"><input class="w7" data-f="nc" value="${esc(nc)}" maxlength="8" title="${esc(desc || (nc ? 'Cod inexistent în NC ' + S.nc8Year : ''))}"><button class="ico" data-act="nc" title="Caută cod NC">🔍</button>${ncState === 'warn' ? '<button class="ico" data-act="ok" title="Confirmă codul">✓</button>' : ''}</td>
      <td><input class="w4 num" data-f="qty" value="${esc(l.qty)}"></td>
      <td><input class="w3" data-f="um" value="${esc(l.um || 'H87')}"></td>
      <td><input class="w5 num ${l.netEst ? 'est' : ''}" data-f="net" value="${esc(l.net === null || l.net === undefined ? '' : C.r3(l.net))}"></td>
      <td><input class="w5 num ${l.grossEst ? 'est' : ''}" data-f="gross" value="${esc(l.gross === null || l.gross === undefined ? '' : C.r3(l.gross))}"></td>
      <td><input class="w6 num" data-f="value" value="${esc(l.value === null || l.value === undefined ? '' : l.value)}"></td>
      <td><input class="w3" data-f="currency" value="${esc(l.currency || 'EUR')}"></td>
      <td class="nowrap">${stat}<button class="ico" data-act="del" title="Șterge linia">✕</button></td></tr>`;
  }
  function bindLineRow(tr, u) {
    const l = u.lines[+tr.dataset.i];
    $$('input', tr).forEach(inp => inp.onchange = () => {
      const f = inp.dataset.f; let v = inp.value.trim();
      if (['qty', 'net', 'gross', 'value'].includes(f)) v = C.num(v);
      if (f === 'crt') v = parseInt(v) || null;
      if (f === 'nc') { v = v.replace(/\D/g, ''); l.ncUnconfirmed = false; l.ncSrc = 'manual'; }
      if (f === 'net') l.netEst = false; if (f === 'gross') l.grossEst = false;
      if (f === 'qty' && l.unitNet) l.net = C.r3(l.unitNet * v);
      if (f === 'qty' && l.price) l.value = C.r2(l.price * v);
      if (f === 'pn') { l.pn = v; enrichLine(l, S.cfg.suppliers.find(s => s.id === S.h.supId)); }
      l[f] = v; renderLines();
    });
    $$('[data-act]', tr).forEach(b => b.onclick = () => {
      const a = b.dataset.act;
      if (a === 'del') { u.lines.splice(+tr.dataset.i, 1); renderLines(); }
      if (a === 'ok') { l.ncUnconfirmed = false; l.ncSrc = 'confirmat'; renderLines(); }
      if (a === 'nc') ncSearch(l.name || '', code => { l.nc = code; l.ncUnconfirmed = false; l.ncSrc = 'manual'; renderLines(); });
    });
  }

  /* ---- căutare NC ---- */
  function ncSearch(q, onPick) {
    modal(`<h3>Caută cod NC (nomenclatura ${S.nc8Year})</h3>
      <input id="ncq" placeholder="cod (ex. 8708) sau cuvinte în engleză (ex. brake disc)" value="${esc(q)}">
      <p class="muted small">Descrierile sunt textele explicative oficiale (KSH / Eurostat), în engleză.</p>
      <div id="ncres" class="ncres"></div>
      <div class="actions"><span class="grow"></span><button class="btn ghost" data-close>Închide</button></div>`, b => {
      $('[data-close]', b).onclick = closeModal;
      const run = () => {
        const v = $('#ncq').value.trim().toLowerCase();
        let res = [];
        if (/^\d+$/.test(v)) res = S.nc8List.filter(([c]) => c.startsWith(v));
        else if (v) { const words = v.split(/\s+/).filter(w => w.length > 1); res = S.nc8List.filter(([, d]) => { const dl = d.toLowerCase(); return words.every(w => dl.includes(w)); }); }
        $('#ncres').innerHTML = res.slice(0, 80).map(([c, d]) => `<div class="ncrow" data-c="${c}"><b>${c.slice(0, 4)} ${c.slice(4, 6)} ${c.slice(6)}</b><span>${esc(d)}</span></div>`).join('') || '<p class="muted">Niciun rezultat.</p>';
        $$('.ncrow', b).forEach(r => r.onclick = () => { onPick && onPick(r.dataset.c); closeModal(); });
      };
      $('#ncq').oninput = run; $('#ncq').focus(); run();
    });
  }

  /* ---- distribuire greutăți ---- */
  function distribDialog(u) {
    modal(`<h3>Distribuie greutăți totale</h3>
      <p class="muted">Pune totalurile (de pe CMR / packing list). Se împart proporțional pe linii; valorile distribuite apar marcate cu galben, ca să le verifici.</p>
      <div class="fgrid">
        <label>Greutate netă totală (kg)<input id="dn"></label>
        <label>Greutate brută totală (kg)<input id="dg"></label>
        <label>Proporțional cu<select id="db"><option value="net">greutatea netă (unde există)</option><option value="value">valoarea liniei</option><option value="qty">cantitatea</option></select></label>
        <label><input type="checkbox" id="donly" checked> doar liniile fără greutate</label>
      </div>
      <div class="actions"><span class="grow"></span><button class="btn ghost" data-close>Renunță</button><button class="btn" id="dok">Aplică</button></div>`, b => {
      $('[data-close]', b).onclick = closeModal;
      $('#dok', b).onclick = () => {
        const tn = C.num($('#dn').value), tg = C.num($('#dg').value), basis = $('#db').value, only = $('#donly').checked;
        const pick = f => only ? u.lines.filter(l => !(l[f] > 0)) : u.lines;
        const fixed = f => only ? u.lines.filter(l => l[f] > 0).reduce((s, l) => s + l[f], 0) : 0;
        let okAny = false;
        if (tn) { const L = pick('net'); const rest = tn - fixed('net'); if (L.length && rest > 0) okAny = C.distribute(L, 'net', rest, basis === 'net' ? 'value' : basis) || okAny; }
        if (tg) { const L = pick('gross'); const rest = tg - fixed('gross'); if (L.length && rest > 0) okAny = C.distribute(L, 'gross', rest, basis) || okAny; }
        if (!okAny) return toast('Nu am avut ce distribui (verifică totalurile și baza).', 'err');
        u.lines.forEach(l => { if (l.net > l.gross && l.gross > 0) l.gross = l.net; });
        closeModal(); renderLines();
      };
    });
  }

  /* ---- vehicul predefinit ---- */
  function addPresetDialog(u) {
    const ps = S.cfg.presets;
    modal(`<h3>Adaugă vehicul</h3>
      <div class="fgrid">
        <label>Model<select id="pp">${ps.map((p, i) => `<option value="${i}">${esc(p.label)}</option>`).join('')}</select></label>
        <label>VIN / cod produs<input id="pv" placeholder="ex. LVBJ4J1K1TW114625"></label>
        <label>Denumire (de pe factură)<input id="pn"></label>
        <label>Cod NC<input id="pc" maxlength="8"></label>
        <label>Greutate (kg, din COC)<input id="pw"></label>
        <label>Valoare<input id="pval"></label>
        <label>Monedă<input id="pcur" value="EUR"></label>
      </div>
      <div class="actions"><span class="grow"></span><button class="btn ghost" data-close>Renunță</button><button class="btn" id="pok">Adaugă</button></div>`, b => {
      const fill = () => { const p = ps[+$('#pp').value]; if (!p) return; $('#pn').value = p.name; $('#pc').value = p.nc; $('#pw').value = p.w || ''; };
      $('#pp').onchange = fill; fill();
      $('[data-close]', b).onclick = closeModal;
      $('#pok', b).onclick = () => {
        const p = ps[+$('#pp').value] || {};
        const w = C.num($('#pw').value);
        u.lines.push({ crt: u.lines.length + 1, pn: $('#pv').value.trim().toUpperCase(), name: $('#pn').value.trim(), nc: $('#pc').value.trim(), qty: 1, um: 'H87', net: w, gross: w, value: C.num($('#pval').value), currency: $('#pcur').value.trim() || 'EUR', purpose: String(p.purpose || S.h.purpose), model: p.model || '' });
        if (p.purpose) { S.h.purpose = String(p.purpose); }
        if (p.sup && !S.h.supId) { applySupplier(S.cfg.suppliers.find(s => s.id === p.sup)); }
        closeModal(); rerenderHeader(); renderLines();
      };
    });
  }

  /* ---- verificare & export ---- */
  function defaultFileName(u) {
    let extra = u.extra;
    if (S.scenario === 'manual') {
      const vins = u.lines.filter(l => /^[A-HJ-NPR-Z0-9]{17}$/.test(l.pn || ''));
      if (vins.length) extra = [...new Set(u.lines.map(l => l.model).filter(Boolean))].join(' ') + ' ' + vins.map(l => l.pn.slice(-6)).join(' ');
      else extra = u.lines.map(l => l.pn).filter(Boolean).slice(0, 3).join(' ');
    }
    if (S.scenario === 'factura') { const h = Object.assign({}, u.h || S.h, { docNo: u.inv ? u.inv.number : S.h.docNo }); return C.fileName(h, extra); }
    return C.fileName(S.h, extra);
  }
  function headerFor(u) {
    const h = Object.assign({}, u.h || S.h);
    if (String(h.docType) === '10') { h.docNo = ''; h.docDate = h.transportDate; }
    if (u.inv) { h.docNo = u.inv.number; h.docDate = u.inv.date; }
    return h;
  }
  function renderCheck() {
    const box = $('#check'); if (!box) return;
    if (!S.uits.length) { box._html = null; box.innerHTML = '<p class="muted">—</p>'; return; }
    const html = S.uits.map((u, i) => {
      const v = C.validate(headerFor(u), u.lines, S.nc8);
      const fn = u.fileName || defaultFileName(u);
      return `<div class="uitcheck">
        <div class="row"><b>${S.scenario === 'aberg' ? 'Palet ' + esc(u.extra) : u.bpk ? 'Transport ' + esc(u.extra) : u.inv ? 'Factura ' + esc(u.inv.number) : 'UIT'}</b>
          <input class="fname" data-i="${i}" value="${esc(fn)}">
          <button class="btn ${v.errors.length ? 'ghost' : ''}" data-exp="${i}" ${v.errors.length ? 'disabled title="Corectează erorile întâi"' : ''}>Descarcă Excel</button></div>
        ${v.errors.length ? `<ul class="errs">${v.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : '<p class="ok">✓ Fără erori.</p>'}
        ${v.warnings.length ? `<ul class="warns">${v.warnings.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
      </div>`;
    }).join('') + (S.uits.length > 1 ? `<div class="row"><span class="grow"></span><button class="btn" id="expAll">Descarcă toate (${S.uits.length})</button></div>` : '') +
      `<div class="row"><span class="grow"></span><button class="btn ghost" id="btnNew">UIT nou</button></div>`;
    // nu reconstruim dacă nu s-a schimbat nimic – altfel un click pe „Descarcă” imediat după editarea unui câmp se pierde
    if (box._html === html) return;
    box._html = html; box.innerHTML = html;
    $$('.fname', box).forEach(inp => inp.onchange = () => { let v = inp.value.trim(); if (!/\.xlsx$/i.test(v)) v += '.xlsx'; S.uits[+inp.dataset.i].fileName = v; inp.value = v; });
    $$('[data-exp]', box).forEach(b => b.onclick = () => exportUit(+b.dataset.exp));
    const ea = $('#expAll'); if (ea) ea.onclick = async () => { for (let i = 0; i < S.uits.length; i++) { const v = C.validate(headerFor(S.uits[i]), S.uits[i].lines, S.nc8); if (v.errors.length) return toast('Paletul/UIT-ul ' + (i + 1) + ' are erori.', 'err'); } for (let i = 0; i < S.uits.length; i++) await exportUit(i); };
    $('#btnNew').onclick = () => { if (confirm('Începi un UIT nou? Datele curente se închid.')) newUit(); };
  }
  function tmplBuf() { const b = atob(window.UIT_TEMPLATE_B64); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  async function exportUit(i) {
    const u = S.uits[i], h = headerFor(u);
    const v = C.validate(h, u.lines, S.nc8);
    if (v.errors.length) return toast('Corectează erorile întâi.', 'err');
    if (v.warnings.length && !confirm('Există avertismente:\n\n' + v.warnings.join('\n') + '\n\nExporți oricum?')) return;
    busy(true, 'Generez Excel-ul…');
    try {
      const lines = u.lines.map(l => Object.assign({}, l, { nc: String(l.nc).replace(/\D/g, '') }));
      const blob = await C.exportXlsx(window.JSZip, tmplBuf(), h, lines);
      const name = u.fileName || defaultFileName(u);
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      // învățare: coduri NC + greutăți pe bucată
      const learn = lines.filter(l => l.pn && !/^[A-HJ-NPR-Z0-9]{17}$/.test(l.pn)).map(l => ({ pn: l.pn, name: l.name, nc: l.nc, sup: S.h.supId || '', w: l.net > 0 && !l.netEst ? C.r3(l.net / l.qty) : undefined, gw: l.gross > 0 && !l.grossEst ? C.r3(l.gross / l.qty) : undefined }))
        .map(p => { Object.keys(p).forEach(k => p[k] === undefined && delete p[k]); return p; });
      await learnParts(learn).catch(e => toast('Lista de piese nu s-a putut actualiza: ' + e.message, 'warn'));
      if (u.bpk && u.bpk.warehouse && h.loadStreet) { // ține minte adresa depozitului Brock pentru data viitoare
        const sup = S.cfg.suppliers.find(x => x.id === h.supId);
        const k = u.bpk.warehouse.toUpperCase();
        if (sup && (!sup.warehouses || !sup.warehouses[k] || sup.warehouses[k].street !== h.loadStreet)) {
          sup.warehouses = Object.assign({}, sup.warehouses, { [k]: { cc: h.loadCC, city: h.loadCity, street: h.loadStreet } });
          await saveCfg().catch(() => { });
        }
      }
      await saveHistory(u, h, lines, name, blob).catch(e => toast('Istoricul nu s-a putut salva: ' + e.message, 'warn'));
      toast('Descărcat: ' + name);
    } catch (e) { console.error(e); toast('Eroare la export: ' + e.message, 'err'); }
    finally { busy(false); }
  }
  async function saveHistory(u, h, lines, name, blob) {
    const rec = {
      id: uid(), at: new Date().toISOString(), user: S.user.name, file: name, scenario: S.scenario,
      supplier: h.supName, carrier: h.carName, vehicle: h.vehicle, transportDate: h.transportDate, doc: (h.docType === '10' ? 'CMR ' : 'Doc ' + h.docType + ' ') + (h.docNo || '') + ' ' + (h.docDate || ''),
      lines: lines.length, value: C.r2(lines.reduce((s, l) => s + (+l.value || 0), 0)), currency: (lines[0] || {}).currency || 'EUR',
      net: C.r2(lines.reduce((s, l) => s + (+l.net || 0), 0)), gross: C.r2(lines.reduce((s, l) => s + (+l.gross || 0), 0)),
      state: { h, lines, scenario: S.scenario, extra: u.extra }
    };
    if (API.remote()) {
      const b64 = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(',')[1]); fr.readAsDataURL(blob); });
      await API.call('saveHistory', { rec, fileB64: b64 });
    } else { const hs = LS.get('hist', []); hs.unshift(rec); LS.set('hist', hs.slice(0, 200)); }
  }

  /* ================= ISTORIC ================= */
  async function renderHistory() {
    const box = $('#page-istoric');
    box.innerHTML = '<section class="card"><h2>Istoric UIT-uri</h2><input id="hq" placeholder="Caută după furnizor, transportator, fișier, document…"><div id="hl"><p class="muted">Se încarcă…</p></div></section>';
    let list = [];
    try { list = API.remote() ? await API.call('listHistory') : LS.get('hist', []); } catch (e) { $('#hl').innerHTML = `<p class="bad">${esc(e.message)}</p>`; return; }
    const draw = () => {
      const q = $('#hq').value.toLowerCase();
      const L = list.filter(r => !q || JSON.stringify([r.file, r.supplier, r.carrier, r.doc, r.user, r.vehicle]).toLowerCase().includes(q));
      $('#hl').innerHTML = L.length ? `<div class="tablewrap"><table class="hist"><thead><tr><th>Generat</th><th>De</th><th>Fișier</th><th>Furnizor</th><th>Transportator</th><th>Data transp.</th><th>Document</th><th>Linii</th><th>Valoare</th><th>Brut kg</th><th></th></tr></thead><tbody>${L.map((r, i) => `<tr>
        <td>${esc(r.at ? new Date(r.at).toLocaleString('ro-RO', { dateStyle: 'short', timeStyle: 'short' }) : '')}</td><td>${esc(r.user)}</td><td>${esc(r.file)}</td><td>${esc(r.supplier)}</td><td>${esc(r.carrier)} ${esc(r.vehicle || '')}</td><td>${esc(r.transportDate)}</td><td>${esc(r.doc)}</td><td>${r.lines}</td><td>${fmt(r.value)} ${esc(r.currency)}</td><td>${fmt(r.gross)}</td>
        <td class="nowrap">${r.url ? `<a class="btn sm ghost" href="${esc(r.url)}" target="_blank" rel="noopener">Fișier</a>` : ''}<button class="btn sm ghost" data-open="${list.indexOf(r)}">Redeschide</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Niciun UIT încă.</p>';
      $$('[data-open]').forEach(b => b.onclick = () => reopen(list[+b.dataset.open]));
    };
    $('#hq').oninput = draw; draw();
  }
  async function reopen(r) {
    let st = r.state;
    if (!st && API.remote()) st = await API.call('getHistory', { id: r.id });
    if (!st) return toast('Nu am datele acestui UIT.', 'err');
    S.scenario = st.scenario || 'manual'; S.h = Object.assign(blankHeader(), st.h); S.uits = [{ key: uid(), extra: st.extra, lines: st.lines, fileName: r.file }]; S.active = 0; S.leftovers = [];
    renderNew(); setTab('nou'); toast('UIT redeschis – poți corecta și exporta din nou.');
  }

  /* ================= PIESE / NOMENCLATOR ================= */
  function renderParts() {
    const box = $('#page-piese');
    box.innerHTML = `<section class="card"><h2>Lista de piese (cod piesă → cod NC, greutăți pe bucată)</h2>
      <p class="muted">Se completează singură la fiecare export. ${S.parts.size} repere în listă. Greutățile sunt pe bucată (kg).</p>
      <div class="row"><input id="pq" placeholder="Caută cod piesă sau denumire…"><select id="pf"><option value="">Toți furnizorii</option>${[...new Set([...S.parts.values()].map(p => p.sup).filter(Boolean))].map(s => `<option>${esc(s)}</option>`).join('')}</select><label class="chk"><input type="checkbox" id="pbad"> doar coduri NC invalide</label></div>
      <div id="pl"></div></section>
      <section class="card"><h2>Nomenclatura combinată (NC8)</h2>
      <p>Folosită acum: <b>${S.nc8Year}</b> (${S.nc8List ? S.nc8List.length : 0} coduri). Anii disponibili: ${CFG.NC8_YEARS.join(', ')}.</p>
      <p class="muted">Anual (ianuarie): descarcă de la KSH fișierul „CN8_AAAA_EN” (structure .xlsx), încarcă-l aici și urcă fișierul JSON rezultat în folderul <code>data/</code> al aplicației, apoi adaugă anul în <code>js/config.js</code>.</p>
      <label class="drop small"><input type="file" id="ncImport" accept=".xlsx"><b>Import nomenclator nou (.xlsx KSH)</b></label>
      <div class="row"><button class="btn ghost" id="ncSearchBtn">Caută în nomenclator</button></div></section>`;
    const draw = () => {
      const q = C.normName($('#pq').value), sf = $('#pf').value, bad = $('#pbad').checked;
      const L = [...S.parts.values()].filter(p => (!sf || p.sup === sf) && (!q || C.normName(p.pn).includes(q) || C.normName(p.name).includes(q)) && (!bad || !S.nc8[p.nc])).slice(0, 200);
      $('#pl').innerHTML = `<div class="tablewrap"><table class="lines"><thead><tr><th>Cod piesă</th><th>Denumire</th><th>Cod NC</th><th>Furnizor</th><th>Net/buc</th><th>Brut/buc</th><th></th></tr></thead><tbody>${L.map(p => `<tr data-pn="${esc(p.pn)}">
        <td>${esc(p.pn)}</td><td>${esc(p.name)}</td><td class="nc ${S.nc8[p.nc] ? 'good' : 'bad'}" title="${esc(S.nc8[p.nc] || 'cod inexistent')}">${esc(p.nc)}</td><td>${esc(p.sup)}</td><td>${fmt(p.w, 3)}</td><td>${fmt(p.gw, 3)}</td>
        <td><button class="btn sm ghost" data-edit="${esc(p.pn)}">Editează</button></td></tr>`).join('')}</tbody></table></div><p class="muted small">Se afișează maximum 200 de rezultate.</p>`;
      $$('[data-edit]').forEach(b => b.onclick = () => editPart(S.parts.get(b.dataset.edit.toUpperCase()), draw));
    };
    $('#pq').oninput = draw; $('#pf').onchange = draw; $('#pbad').onchange = draw; draw();
    $('#ncSearchBtn').onclick = () => ncSearch('', null);
    $('#ncImport').onchange = e => importNc8(e.target.files[0]);
  }
  function editPart(p, after) {
    modal(`<h3>${esc(p.pn)}</h3><div class="fgrid">
      <label>Denumire<input id="ep_n" value="${esc(p.name)}"></label>
      <div class="inline"><label>Cod NC<input id="ep_c" value="${esc(p.nc)}" maxlength="8"></label><button class="btn sm ghost" id="ep_s">🔍</button></div>
      <label>Net / buc (kg)<input id="ep_w" value="${esc(p.w === null || p.w === undefined ? '' : p.w)}"></label>
      <label>Brut / buc (kg)<input id="ep_g" value="${esc(p.gw === null || p.gw === undefined ? '' : p.gw)}"></label></div>
      <div class="actions"><span class="grow"></span><button class="btn ghost" data-close>Renunță</button><button class="btn" id="ep_ok">Salvează</button></div>`, b => {
      $('[data-close]', b).onclick = closeModal;
      $('#ep_s', b).onclick = () => { const keep = { n: $('#ep_n').value, w: $('#ep_w').value, g: $('#ep_g').value }; ncSearch(p.name, c => { p.nc = c; editPart(Object.assign(p, { name: keep.n, w: C.num(keep.w), gw: C.num(keep.g) }), after); }); };
      $('#ep_ok', b).onclick = async () => {
        const np = { pn: p.pn, name: $('#ep_n').value.trim(), nc: $('#ep_c').value.replace(/\D/g, ''), sup: p.sup || '', w: C.num($('#ep_w').value), gw: C.num($('#ep_g').value) };
        if (np.nc && !S.nc8[np.nc] && !confirm('Codul ' + np.nc + ' nu există în nomenclatură. Salvezi oricum?')) return;
        await learnParts([np]).catch(e => toast(e.message, 'err')); closeModal(); after && after(); toast('Salvat.');
      };
    });
  }
  async function importNc8(file) {
    if (!file) return;
    busy(true, 'Citesc nomenclatorul…');
    try {
      const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
      const ssx = await zip.file('xl/sharedStrings.xml').async('string');
      const shx = await zip.file('xl/worksheets/sheet1.xml').async('string');
      const P = new DOMParser();
      const strs = [...P.parseFromString(ssx, 'text/xml').getElementsByTagName('si')].map(e => e.textContent);
      const doc = P.parseFromString(shx, 'text/xml');
      const out = {};
      [...doc.getElementsByTagName('row')].forEach(r => {
        const cells = {};
        [...r.getElementsByTagName('c')].forEach(c => { const col = c.getAttribute('r').replace(/\d+/, ''); const v = c.getElementsByTagName('v')[0]; const is = c.getElementsByTagName('is')[0]; cells[col] = c.getAttribute('t') === 's' ? strs[+v.textContent] : is ? is.textContent : v ? v.textContent : ''; });
        const code = String(cells.A || '').replace(/\D/g, '');
        if (code.length === 8 && cells.B) out[code] = String(cells.B).replace(/\s+/g, ' ').trim();
      });
      const n = Object.keys(out).length;
      if (n < 5000) throw new Error('Fișierul nu pare a fi nomenclatorul complet (' + n + ' coduri).');
      const year = (file.name.match(/20\d\d/) || [prompt('Pentru ce an e nomenclatorul?', String(new Date().getFullYear() + 1))])[0];
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' })); a.download = 'nc8_' + year + '.json'; a.click();
      toast(`Gata: ${n} coduri. Urcă nc8_${year}.json în folderul data/ și adaugă ${year} în config.js.`);
    } catch (e) { toast(e.message, 'err'); } finally { busy(false); }
  }

  /* ================= SETĂRI ================= */
  function renderSettings() {
    const box = $('#page-setari');
    const tbl = (rows, cols, key) => `<div class="tablewrap"><table class="lines"><thead><tr>${cols.map(c => `<th>${c[1]}</th>`).join('')}<th></th></tr></thead><tbody>${rows.map((r, i) => `<tr>${cols.map(c => `<td><input data-k="${key}" data-i="${i}" data-f="${c[0]}" value="${esc(c[0].includes('.') ? (r[c[0].split('.')[0]] || {})[c[0].split('.')[1]] : r[c[0]])}"></td>`).join('')}<td><button class="ico" data-del="${key}" data-i="${i}">✕</button></td></tr>`).join('')}</tbody></table></div><button class="btn sm ghost" data-add="${key}">+ Adaugă</button>`;
    box.innerHTML = `
      <section class="card"><h2>Furnizori</h2>${tbl(S.cfg.suppliers, [['id', 'Cod scurt'], ['vat', 'Cod TVA'], ['name', 'Denumire'], ['cc', 'Țara'], ['doc', 'Doc. implicit'], ['nc', 'NC sugerat'], ['load.cc', 'Încărcare țara'], ['load.city', 'Încărcare loc.'], ['load.street', 'Încărcare stradă']], 'suppliers')}</section>
      <section class="card"><h2>Transportatori</h2>${tbl(S.cfg.carriers, [['vat', 'CUI'], ['name', 'Denumire'], ['cc', 'Țara'], ['veh', 'Nr. auto implicit'], ['trl', 'Remorcă'], ['short', 'Nume scurt (fișier)']], 'carriers')}</section>
      <section class="card"><h2>Vehicule predefinite</h2>${tbl(S.cfg.presets, [['label', 'Etichetă'], ['sup', 'Furnizor (cod)'], ['nc', 'Cod NC'], ['name', 'Denumire'], ['w', 'Greutate kg'], ['model', 'Model (fișier)'], ['purpose', 'Scop']], 'presets')}</section>
      <section class="card"><h2>Adrese de descărcare</h2>${tbl(S.cfg.addresses, [['label', 'Etichetă'], ['county', 'Județ'], ['city', 'Localitate'], ['street', 'Stradă']], 'addresses')}</section>
      <div class="row"><span class="grow"></span><button class="btn" id="saveSet">Salvează setările</button></div>`;
    $$('input[data-k]', box).forEach(inp => inp.onchange = () => {
      const o = S.cfg[inp.dataset.k][+inp.dataset.i], f = inp.dataset.f;
      let v = inp.value.trim(); if (['vat', 'cc', 'id'].includes(f)) v = v.toUpperCase().replace(/\s/g, '');
      if (f.includes('.')) { const [a, b] = f.split('.'); o[a] = o[a] || {}; o[a][b] = v; } else o[f] = ['w', 'doc', 'purpose'].includes(f) ? (C.num(v) || v) : v;
    });
    $$('[data-del]', box).forEach(b => b.onclick = () => { if (confirm('Ștergi rândul?')) { S.cfg[b.dataset.del].splice(+b.dataset.i, 1); renderSettings(); } });
    $$('[data-add]', box).forEach(b => b.onclick = () => { S.cfg[b.dataset.add].push({}); renderSettings(); });
    $('#saveSet').onclick = () => saveCfg().then(() => toast('Setări salvate.')).catch(e => toast(e.message, 'err'));
  }

  /* ================= PORNIRE ================= */
  document.addEventListener('DOMContentLoaded', () => {
    if (window.pdfjsLib) window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
    $$('.tab').forEach(b => b.onclick = () => setTab(b.dataset.tab));
    $('#loginForm').onsubmit = doLogin;
    $('#btnLogout').onclick = logout;
    $('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };
    initAuth().catch(e => { busy(false); toast(e.message, 'err'); });
  });
  window.UITApp = { S }; // pentru depanare
})();
