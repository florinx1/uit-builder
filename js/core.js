/* UIT Builder – logica de bază (parsare PDF, potrivire, validare, export Excel)
   Funcționează în browser (window.UITCore) și în Node (module.exports). */
(function (root) {
  'use strict';
  const C = {};

  /* ---------- utilitare ---------- */
  C.decodePUA = s => [...String(s)].map(ch => {
    const o = ch.codePointAt(0);
    return o >= 0xF000 && o <= 0xF0FF ? String.fromCharCode(o - 0xF000) : ch;
  }).join('');

  // "1,00" / "1.234,56" / "5420.49" / "3 322,42" / "48.8100 EUR"
  C.num = s => {
    if (s === null || s === undefined || s === '') return null;
    if (typeof s === 'number') return s;
    let t = String(s).replace(/[^\d,.\-]/g, '');
    if (!t) return null;
    const lc = t.lastIndexOf(','), ld = t.lastIndexOf('.');
    if (lc > -1 && ld > -1) {
      if (lc > ld) t = t.replace(/\./g, '').replace(',', '.'); else t = t.replace(/,/g, '');
    } else if (lc > -1) t = t.replace(',', '.');
    const v = parseFloat(t);
    return isNaN(v) ? null : v;
  };
  C.r2 = v => Math.round((+v + Number.EPSILON) * 100) / 100;
  C.r3 = v => Math.round((+v + Number.EPSILON) * 1000) / 1000;

  const PL = { 'ą': 'a', 'ć': 'c', 'ę': 'e', 'ł': 'l', 'ń': 'n', 'ó': 'o', 'ś': 's', 'ź': 'z', 'ż': 'z' };
  C.normName = s => String(s || '').toLowerCase()
    .replace(/[ąćęłńóśźż]/g, c => PL[c])
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '');
  C.sim = (a, b) => { // coeficient Dice pe bigrame
    a = C.normName(a); b = C.normName(b);
    if (!a || !b) return 0;
    if (a === b) return 1;
    const bg = s => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.substr(i, 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
    const A = bg(a), B = bg(b); let inter = 0, na = 0, nb = 0;
    A.forEach(v => na += v); B.forEach(v => nb += v);
    A.forEach((v, k) => { if (B.has(k)) inter += Math.min(v, B.get(k)); });
    let s = (2 * inter) / (na + nb || 1);
    if (a.includes(b) || b.includes(a)) s = Math.max(s, 0.85);
    return s;
  };

  /* ---------- PDF → elemente text ---------- */
  C.pdfItems = async (pdfjsLib, data) => {
    const doc = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
    const out = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const pg = await doc.getPage(p);
      const tc = await pg.getTextContent();
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        out.push({ p, x: it.transform[4], y: it.transform[5], w: it.width, s: C.decodePUA(it.str) });
      }
    }
    return out;
  };
  C.lines = (items, tol) => {
    tol = tol || 2.5;
    const sorted = items.slice().sort((a, b) => a.p - b.p || b.y - a.y || a.x - b.x);
    const L = [];
    for (const it of sorted) {
      const last = L[L.length - 1];
      if (last && last.p === it.p && Math.abs(last.y - it.y) <= tol) last.items.push(it);
      else L.push({ p: it.p, y: it.y, items: [it] });
    }
    L.forEach(l => { l.items.sort((a, b) => a.x - b.x); l.text = joinItems(l.items); });
    return L;
  };
  function joinItems(items) {
    let s = '', prev = null;
    for (const it of items) {
      if (prev && it.x - (prev.x + prev.w) > 1.5 && !/\s$/.test(s)) s += ' ';
      s += it.s; prev = it;
    }
    return s.replace(/\s+/g, ' ').trim();
  }
  const cellText = (items, x0, x1) => joinItems(items.filter(i => i.x >= x0 && i.x < x1));
  const allText = items => C.lines(items).map(l => l.text).join('\n');

  /* ---------- detectare tip document ---------- */
  C.detect = items => {
    const t = allText(items);
    if (/PACKING LIST/i.test(t) && /Nr indeksu|Number of index/i.test(t)) return 'aberg_packing';
    if (/Sales Order/i.test(t) && /ABERG/i.test(t)) return 'aberg_so';
    if (/Commercial invoice/i.test(t) && /Part Number/i.test(t)) return 'foton_invoice';
    if (/Packing list/i.test(t) && /Line Weight/i.test(t) && /Parts No/i.test(t)) return 'brock_packing';
    return 'unknown';
  };

  /* ---------- Factură Foton / Brock ---------- */
  C.parseFotonInvoice = items => {
    const L = C.lines(items);
    const t = L.map(l => l.text).join('\n');
    const res = { kind: 'foton_invoice', lines: [], warnings: [] };
    const vat = t.match(/VAT\/Tax ID:\s*([A-Z]{2}\s?\d+)/i); res.supplierVat = vat ? vat[1].replace(/\s/g, '') : '';
    const ref = t.match(/Ref\.\s*(\S+)/); res.number = ref ? ref[1] : '';
    const dt = t.match(/\bDate\s+(\d{4}-\d{2}-\d{2})/); res.date = dt ? dt[1] : '';
    const tot = t.match(/Total \(net\)\s*([\d.,]+)\s*([A-Z]{3})/); res.total = tot ? C.num(tot[1]) : null; res.currency = tot ? tot[2] : 'EUR';
    // coloane din antet
    const hdr = items.find(i => /^Part Number$/i.test(i.s.trim()));
    const hn = items.find(i => /^Part Name$/i.test(i.s.trim()));
    const hq = items.find(i => /^Qty/i.test(i.s.trim()));
    const hp = items.find(i => /^Unit Price/i.test(i.s.trim()));
    const ha = items.find(i => /^Amount/i.test(i.s.trim()));
    const bx = [hdr ? hdr.x - 10 : 0, hn ? hn.x - 5 : 120, hq ? hq.x - 12 : 330, hp ? hp.x - 20 : 400, ha ? ha.x - 30 : 500, 9999];
    let last = null;
    for (const l of L) {
      const c = [0, 1, 2, 3, 4].map(k => cellText(l.items, bx[k], bx[k + 1]));
      const q = c[2].match(/^(\d+(?:[.,]\d+)?)\s*([A-Za-z]+)$/);
      if (c[0] && q && /EUR|USD|RON|PLN/.test(c[3] + c[4])) {
        last = { pn: c[0].trim(), name: c[1], qty: C.num(q[1]), um: q[2].toUpperCase(), price: C.num(c[3]), value: C.num(c[4]), p: l.p, y: l.y };
        res.lines.push(last);
      } else if (last && !c[0] && c[1] && !c[2] && !c[3] && !c[4] && l.p === last.p && last.y - l.y < 14) {
        last.name += ' ' + c[1]; last.y = l.y;
      } else if (c[0] && !q) { last = null; }
    }
    res.lines.forEach(x => { delete x.p; delete x.y; });
    const sum = C.r2(res.lines.reduce((s, x) => s + (x.value || 0), 0));
    res.sum = sum;
    if (res.total !== null && Math.abs(sum - res.total) > 0.011) res.warnings.push(`Suma liniilor (${sum}) diferă de totalul facturii (${res.total}).`);
    return res;
  };

  /* ---------- Brock / Foton DE: packing list (greutate TOTALĂ pe linie) ---------- */
  C.parseBrockPacking = items => {
    const L = C.lines(items);
    const t = L.map(l => l.text).join('\n');
    const res = { kind: 'brock_packing', lines: [], warnings: [] };
    const no = t.match(/No\.:\s*(PL-[A-Z0-9-]+)/i); res.number = no ? no[1] : '';
    const sh = res.number.match(/-(B\d+)$/i); res.shipment = sh ? sh[1].toUpperCase() : res.number;
    const ref = res.number.replace(/^PL-/, '').replace(/-B\d+$/i, ''); res.invoiceRef = ref ? 'CI-' + ref : '';
    const dt = t.match(/Date:\s*(\d{4}-\d{2}-\d{2})/); res.date = dt ? dt[1] : '';
    const wh = t.match(/Warehouse:\s*([^\n|]+)/); res.warehouse = wh ? wh[1].trim() : '';
    const tq = t.match(/Total Quantity\s*(\d+)/); res.totalQty = tq ? +tq[1] : null;
    const H = re => items.find(i => re.test(i.s.trim()));
    const hW = H(/^Line Weight/i), hP = H(/^Parts No/i), hD = H(/^Description of Goods/i), hU = H(/^Unit$/i), hQ = H(/^Qty$/i);
    if (!hW || !hP || !hU || !hQ) { res.warnings.push('Nu am găsit coloanele în packing list.'); return res; }
    const wX0 = hW.x - 20, pX0 = hP.x - 45, dX0 = hD ? hD.x - 10 : hP.x + 80, uX0 = hU.x - 8, qX0 = hQ.x - 12, cX0 = hQ.x + 30;
    for (const l of L) {
      const it = l.items;
      const w = it.find(i => i.x >= wX0 && i.x < pX0 && /^\d+([.,]\d+)?$/.test(i.s.trim()));
      const pn = it.find(i => i.x >= pX0 && i.x < dX0 && /^[A-Z0-9][A-Z0-9_./-]{3,}$/i.test(i.s.trim()));
      const u = it.find(i => i.x >= uX0 && i.x < qX0 && /^[A-Z]{1,4}$/.test(i.s.trim()));
      const q = it.find(i => i.x >= qX0 && i.x < cX0 && /^\d+([.,]\d+)?$/.test(i.s.trim()));
      if (!w || !pn || !u || !q) continue;
      res.lines.push({ pn: pn.s.trim(), qty: C.num(q.s), um: u.s.trim(), weight: C.num(w.s) });
    }
    res.sumWeight = C.r2(res.lines.reduce((a, x) => a + (x.weight || 0), 0));
    res.sumQty = res.lines.reduce((a, x) => a + (x.qty || 0), 0);
    if (res.totalQty !== null && res.sumQty !== res.totalQty) res.warnings.push(`Cantitatea totală citită (${res.sumQty}) diferă de „Total Quantity” (${res.totalQty}).`);
    return res;
  };

  /* ---------- Aberg: packing list ---------- */
  C.parseAbergPacking = items => {
    const L = C.lines(items);
    const t = L.map(l => l.text).join('\n');
    const res = { kind: 'aberg_packing', lines: [], warnings: [] };
    const pk = t.match(/Package\s*#\s*(\d+)/i); res.package = pk ? +pk[1] : null;
    const dt = t.match(/Date\s+(\d{4}-\d{2}-\d{2})/); res.date = dt ? dt[1] : '';
    const tg = t.match(/TOTAL WEIGHT BRUTTO:\s*([\d.,]+)/i); res.totalGross = tg ? C.num(tg[1]) : null;
    const tp = t.match(/TOTAL WEIGHT\+PALETA:\s*([\d.,]+)/i); res.totalWithPallet = tp ? C.num(tp[1]) : null;
    const pw = t.match(/TOTAL WEIGHT PALETA\s*:\s*([\d.,]+)/i); res.palletWeight = pw ? C.num(pw[1]) : null;
    const hQty = items.find(i => /^Ilo/i.test(i.s.trim()) || /^Quantity$/i.test(i.s.trim()));
    const qx = hQty ? hQty.x - 15 : 620;
    const rows = [];
    for (const l of L) {
      const it = l.items;
      if (it.length < 5 || !/^\d+$/.test(it[0].s.trim()) || it[0].x > 75) continue;
      const nums = it.filter(i => i.x >= qx);
      const mid = it.slice(2).filter(i => i.x < qx);
      if (nums.length < 3) continue;
      rows.push({ n: +it[0].s.trim(), pn: it[1].s.trim(), mid, nums: nums.map(i => i.s.trim()) });
    }
    // separarea denumirii PL / EN după poziția x (cele două coloane de text)
    const xs = rows.flatMap(r => r.mid.map(i => Math.round(i.x)));
    const plX = Math.min(...xs);
    const cnt = {}; xs.filter(x => x > plX + 20).forEach(x => cnt[x] = (cnt[x] || 0) + 1);
    const enX = +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || 99999;
    for (const r of rows) {
      const k = r.nums.length;
      res.lines.push({
        n: r.n, pn: r.pn,
        namePl: joinItems(r.mid.filter(i => i.x < enX - 2)),
        nameEn: joinItems(r.mid.filter(i => i.x >= enX - 2)),
        qty: C.num(r.nums[k - 3]), unitNet: C.num(r.nums[k - 2]), gross: C.num(r.nums[k - 1])
      });
    }
    const g = C.r2(res.lines.reduce((s, x) => s + (x.gross || 0), 0));
    res.sumGross = g;
    return res;
  };

  /* ---------- Aberg: sales order ---------- */
  C.parseAbergSO = items => {
    const L = C.lines(items);
    const t = L.map(l => l.text).join('\n');
    const res = { kind: 'aberg_so', lines: [], warnings: [] };
    const dn = t.match(/Document Number:\s*(\S+)/); res.number = dn ? dn[1] : '';
    const di = t.match(/Date of Issue:\s*(\d{4}-\d{2}-\d{2})/); res.date = di ? di[1] : '';
    const val = t.match(/Value:\s*([\d .,]+)\s*([A-Z]{3})/); res.total = val ? C.num(val[1]) : null; res.currency = val ? val[2] : 'EUR';
    const hName = items.find(i => /^Item\/Service Name/.test(i.s.trim()));
    const hPk = items.find(i => /^PKWiU/.test(i.s.trim()));
    const hQty = items.find(i => /^Quantity/.test(i.s.trim()));
    const hUom = items.find(i => /^UOM/.test(i.s.trim()));
    const hPr = items.find(i => /^Subtotal Price/.test(i.s.trim()));
    const hVal = items.find(i => /^Subtotal Value/.test(i.s.trim()));
    if (!hName || !hQty) { res.warnings.push('Nu am găsit tabelul în sales order.'); return res; }
    const yTop = hName.y, nameX = hName.x - 2, pkX = hPk ? hPk.x - 5 : hQty.x - 60, uomX = hUom ? hUom.x - 2 : hQty.x + 40;
    const prX = hPr ? hPr.x - 15 : uomX + 40, valX = hVal ? hVal.x - 10 : prX + 70;
    let last = null, stop = false;
    for (const l of L) {
      if (l.p !== hName.p || l.y >= yTop - 3 || stop) continue;
      if (/Payment Form|Subtotal Value/.test(l.text) && !/szt|pcs|kpl/i.test(l.text)) { stop = true; continue; }
      const no = cellText(l.items, 0, nameX);
      const name = cellText(l.items, nameX, pkX);
      const qty = cellText(l.items, pkX, uomX);
      const uom = cellText(l.items, uomX, prX);
      const pr = cellText(l.items, prX, valX);
      const vv = cellText(l.items, valX, 9999);
      if (/^\d+\.$/.test(no) && qty) {
        last = { no: parseInt(no), name, qty: C.num(qty), um: uom, price: C.num(pr), value: C.num(vv) };
        if (/shipping|transport|freight|koszt/i.test(name)) last.shipping = true;
        res.lines.push(last);
      } else if (last && !no && name && !qty) last.name += ' ' + name;
      else if (/\[EUR\]|\[PLN\]/.test(l.text)) continue;
    }
    return res;
  };

  /* ---------- potrivire packing list ↔ sales orders ---------- */
  // packings: [{package, lines}], sos: [{number, lines}]
  C.matchAberg = (packings, sos, opts) => {
    opts = opts || {};
    const pool = [];
    sos.forEach(so => so.lines.forEach(l => { if (!l.shipping) pool.push({ so: so.number, soDate: so.date, no: l.no, name: l.name, qty: l.qty, left: l.qty, price: l.price, currency: so.currency || 'EUR' }); }));
    const out = packings.map(pk => ({ package: pk.package, date: pk.date, palletWeight: pk.palletWeight, totalGross: pk.totalGross, lines: [] }));
    // potriviri candidate, cele mai bune primele
    const cands = [];
    packings.forEach((pk, pi) => pk.lines.forEach((pl, li) => pool.forEach((s, si) => {
      const sc = Math.max(C.sim(pl.namePl, s.name), C.sim(pl.pn, s.name) > 0.9 ? 0.95 : 0, C.normName(s.name).includes(C.normName(pl.pn)) ? 0.95 : 0);
      if (sc >= 0.45) cands.push({ pi, li, si, sc: sc + (s.qty === pl.qty ? 0.05 : 0) });
    })));
    cands.sort((a, b) => b.sc - a.sc);
    const done = new Set();
    for (const c of cands) {
      const key = c.pi + ':' + c.li; if (done.has(key)) continue;
      const pl = packings[c.pi].lines[c.li], s = pool[c.si];
      if (s.left + 1e-9 < pl.qty) continue;
      s.left -= pl.qty; done.add(key);
      out[c.pi].lines[c.li] = mkLine(pl, s, Math.min(1, c.sc));
    }
    packings.forEach((pk, pi) => pk.lines.forEach((pl, li) => { if (!out[pi].lines[li]) out[pi].lines[li] = mkLine(pl, null, 0); }));
    function mkLine(pl, s, sc) {
      return {
        pn: pl.pn, name: pl.nameEn || pl.namePl, namePl: pl.namePl, qty: pl.qty, um: 'H87',
        unitNet: pl.unitNet, net: pl.unitNet != null ? C.r3(pl.unitNet * pl.qty) : null, gross: pl.gross,
        price: s ? s.price : null, value: s ? C.r2(s.price * pl.qty) : null, currency: s ? s.currency : 'EUR',
        so: s ? s.so : '', soNo: s ? s.no : null, soName: s ? s.name : '', score: sc,
        status: !s ? 'nepotrivit' : sc < 0.75 ? 'de verificat' : 'ok'
      };
    }
    out.forEach(u => assignCrt(u.lines));
    const leftovers = pool.filter(s => s.left > 1e-9).map(s => ({ so: s.so, no: s.no, name: s.name, qty: s.left, price: s.price }));
    return { uits: out, leftovers };
  };
  // Crt No: numerotare de la 1 în cadrul fiecărui sales order (ca în UIT-urile Aberg existente)
  function assignCrt(lines) {
    const order = [];
    lines.forEach(l => { const k = l.so || '_'; if (!order.includes(k)) order.push(k); });
    const sorted = [];
    order.forEach(k => {
      const grp = lines.filter(l => (l.so || '_') === k).sort((a, b) => (a.soNo || 0) - (b.soNo || 0));
      grp.forEach((l, i) => { l.crt = i + 1; sorted.push(l); });
    });
    lines.splice(0, lines.length, ...sorted);
  }
  C.assignCrt = assignCrt;

  /* ---------- greutăți ---------- */
  // distribuie un total pe linii proporțional cu baza (net, apoi valoare)
  C.distribute = (lines, field, total, basis) => {
    const b = lines.map(l => +(l[basis] || 0));
    const sb = b.reduce((s, v) => s + v, 0);
    if (!sb) return false;
    let acc = 0;
    lines.forEach((l, i) => {
      if (i === lines.length - 1) l[field] = C.r2(total - acc);
      else { l[field] = Math.max(0.01, C.r2(total * b[i] / sb)); acc += l[field]; }
      l[field + 'Est'] = true;
    });
    return true;
  };

  const EU_CC = ['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'EL', 'GR', 'ES', 'FI', 'FR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'XI'];
  /* ---------- validare ---------- */
  C.validate = (h, lines, nc8) => {
    const E = [], W = [];
    const req = (v, m) => { if (v === null || v === undefined || String(v).trim() === '') E.push(m); };
    req(h.transportDate, 'Lipsește data transportului.');
    req(h.supVat, 'Lipsește codul de TVA al partenerului comercial.');
    req(h.supName, 'Lipsește numele partenerului comercial.');
    req(h.carVat, 'Lipsește codul (CUI) transportatorului.');
    req(h.carName, 'Lipsește numele transportatorului.');
    req(h.vehicle, 'Lipsește numărul de înmatriculare al vehiculului.');
    req(h.loadCity, 'Lipsește localitatea de încărcare.');
    req(h.loadStreet, 'Lipsește strada de încărcare.');
    req(h.unloadCounty, 'Lipsește județul de descărcare.');
    req(h.unloadCity, 'Lipsește localitatea de descărcare.');
    req(h.unloadStreet, 'Lipsește strada de descărcare.');
    req(h.docType, 'Lipsește tipul documentului.');
    req(h.docDate, 'Lipsește data documentului.');
    if (String(h.docType) === '20') req(h.docNo, 'Pentru factură (20) trebuie trecut numărul documentului.');
    if (h.carVat) {
      const cv = String(h.carVat).replace(/\s/g, ''), ccar = String(h.carCC || '').toUpperCase();
      if (ccar === 'RO') { if (!/^(RO)?\d{2,10}$/.test(cv)) E.push(`CUI transportator invalid: „${h.carVat}” (ex. RO36069738 sau 36069738 pentru neplătitori de TVA).`); }
      else if (EU_CC.includes(ccar)) { if (!/^[A-Z]{2}[A-Z0-9+*]{2,13}$/.test(cv)) E.push(`Cod TVA transportator invalid: „${h.carVat}” (trebuie cu prefixul țării, ex. ${ccar === 'GR' ? 'EL' : ccar}123456789).`); }
      else if (!/^[A-Z0-9-]{2,20}$/i.test(cv)) E.push(`Cod transportator invalid: „${h.carVat}”.`);
    }
    if (h.carCC && !/^[A-Z]{2}$/.test(String(h.carCC))) E.push('Țara transportatorului trebuie să fie un cod de 2 litere (ex. RO, PL).');
    if (h.carName && /^[A-Z]{2}\d{4,}$/.test(String(h.carName).replace(/\s/g, ''))) E.push('Numele transportatorului arată ca un CUI – verifică dacă nu sunt inversate.');
    if (h.supVat && !/^[A-Z]{2}[A-Z0-9]{2,13}$/.test(String(h.supVat).replace(/\s/g, ''))) E.push(`Cod TVA partener invalid: „${h.supVat}”.`);
    if (!lines.length) E.push('Nu există linii de marfă.');
    lines.forEach((l, i) => {
      const r = `Linia ${i + 1}${l.pn ? ' (' + l.pn + ')' : ''}: `;
      const nc = String(l.nc || '').replace(/\D/g, '');
      if (!nc) E.push(r + 'lipsește codul NC.');
      else if (nc.length !== 8) E.push(r + `codul NC „${l.nc}” nu are 8 cifre.`);
      else if (nc8 && !nc8[nc]) E.push(r + `codul NC ${nc} nu există în nomenclatura combinată.`);
      if (l.ncUnconfirmed) W.push(r + `codul NC ${nc} e doar sugerat – confirmă-l.`);
      if (!l.name) E.push(r + 'lipsește denumirea.');
      if (!(l.qty > 0)) E.push(r + 'cantitate lipsă sau zero.');
      if (!(l.net > 0)) E.push(r + 'lipsește greutatea netă.');
      if (!(l.gross > 0)) E.push(r + 'lipsește greutatea brută.');
      if (l.net > 0 && l.gross > 0 && l.net > l.gross + 1e-9) E.push(r + `greutatea netă (${l.net}) e mai mare decât cea brută (${l.gross}).`);
      if (!(l.value > 0)) E.push(r + 'lipsește valoarea.');
      if (l.netEst || l.grossEst) W.push(r + 'greutate distribuită estimativ – verifică.');
      if (l.status === 'de verificat') W.push(r + `potrivire incertă cu sales order (${l.soName}).`);
      if (l.status === 'nepotrivit') E.push(r + 'nu are preț – nu s-a găsit în sales orders.');
    });
    return { errors: E, warnings: W };
  };

  /* ---------- nume fișier ---------- */
  const clean = s => String(s || '').toUpperCase().replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
  C.fileName = (h, extra) => {
    const d = h.transportDate ? String(h.transportDate).slice(8, 10) + String(h.transportDate).slice(5, 7) : '';
    const parts = ['UIT -'];
    const keep = s => String(s || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
    if (h.scenario === 'aberg') parts.push(clean(h.supShort), clean(h.carShort), d, extra ? 'PALLET ' + extra : '');
    else if (h.scenario === 'manual') parts.push(clean(h.carName), keep(extra));
    else parts.push(clean(h.supShort), clean(h.carShort), d, clean(h.docNo), keep(extra));
    return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() + '.xlsx';
  };

  /* ---------- export Excel (pe șablonul existent, cu formatele lui) ---------- */
  const COLS = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, I: 9, J: 10, K: 11, L: 12, M: 13, N: 14, O: 15, P: 16, Q: 17, R: 18, S: 19, T: 20, U: 21, V: 22, W: 23, X: 24, Y: 25, Z: 26, AA: 27, AB: 28, AC: 29, AD: 30, AE: 31, AF: 32, AG: 33, AH: 34, AI: 35, AJ: 36, AK: 37, AL: 38, AM: 39, AN: 40, AO: 41, AP: 42, AQ: 43, AR: 44, AS: 45, AT: 46, AU: 47, AV: 48, AW: 49 };
  const toDate = s => { if (!s) return null; const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const numOr = (s) => { const v = String(s || '').trim(); return /^\d+$/.test(v) ? +v : (v || null); };
  C.rowValues = (h, l) => ({
    A: h.transportRef || 1, B: h.declarant || 'RO18039372', D: toDate(h.transportDate), E: +h.opType || 10,
    F: numOr(h.border), G: numOr(h.customs),
    H: h.supVat, I: h.supName, J: h.supCC, K: h.carVat, L: h.carName, M: h.carCC,
    N: h.vehicle, O: h.trailer1 || null, P: h.trailer2 || null,
    Q: h.loadCC, R: h.loadCity, S: h.loadStreet, T: h.unloadCounty, U: h.unloadCity, V: h.unloadStreet,
    W: +h.docType, X: String(h.docType) === '10' ? null : (h.docNo || null), Y: toDate(h.docDate), Z: h.notes || null,
    AA: l.crt, AB: +String(l.nc).replace(/\D/g, ''), AC: l.pn || null, AD: l.name, AE: +(l.purpose || h.purpose || 100101),
    AF: l.qty, AG: l.um || 'H87', AH: C.r2(l.net), AI: C.r2(l.gross), AK: C.r2(l.value), AL: l.currency || 'EUR',
    AM: h.email1 || null, AN: h.email2 || null, AT: l.currency || 'EUR'
  });
  // Scrie direct în XML-ul șablonului original (păstrează comentariile, stilurile, lățimile, îmbinările).
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const serial = d => (d.getTime() - Date.UTC(1899, 11, 30)) / 86400000;
  C.exportXlsx = async (JSZip, templateBuf, h, lines) => {
    const zip = await JSZip.loadAsync(templateBuf);
    const shPath = 'xl/worksheets/sheet1.xml', ssPath = 'xl/sharedStrings.xml';
    let sh = await zip.file(shPath).async('string');
    let ss = await zip.file(ssPath).async('string');
    // stilurile pe coloane din rândul 3 (rând de date) și rândul 20 (rând gol formatat)
    const rowXml = n => { const m = sh.match(new RegExp('<row r="' + n + '"[^>]*>[\\s\\S]*?</row>')); return m ? m[0] : ''; };
    const styles = xml => { const o = {}; (xml.match(/<c r="([A-Z]+)\d+"[^>]*?s="(\d+)"/g) || []).forEach(c => { const m = c.match(/<c r="([A-Z]+)\d+"[^>]*?s="(\d+)"/); o[m[1]] = m[2]; }); return o; };
    const r3 = rowXml(3), sData = styles(r3), sEmpty = styles(rowXml(20) || r3);
    const rowAttr = (r3.match(/<row r="3"([^>]*)>/) || [, ''])[1].replace(/\s*spans="[^"]*"/, '');
    // shared strings
    const sis = ss.match(/<si>[\s\S]*?<\/si>/g) || [];
    const strIndex = new Map();
    const newSi = [];
    const sIdx = str => {
      if (strIndex.has(str)) return strIndex.get(str);
      const i = sis.length + newSi.length; newSi.push('<si><t xml:space="preserve">' + esc(str) + '</t></si>'); strIndex.set(str, i); return i;
    };
    const colLetters = Object.keys(COLS).sort((a, b) => COLS[a] - COLS[b]);
    const rows = [];
    const total = Math.max(lines.length, 34);
    for (let i = 0; i < total; i++) {
      const rn = 3 + i, l = lines[i];
      const v = l ? C.rowValues(h, l) : {};
      const st = l ? sData : sEmpty;
      let cells = '';
      for (const col of colLetters) {
        const s = st[col]; const val = v[col];
        const sa = s ? ` s="${s}"` : '';
        if (val === null || val === undefined || val === '' || (typeof val === 'number' && isNaN(val))) { if (s) cells += `<c r="${col}${rn}"${sa}/>`; continue; }
        if (val instanceof Date) cells += `<c r="${col}${rn}"${sa}><v>${serial(val)}</v></c>`;
        else if (typeof val === 'number') cells += `<c r="${col}${rn}"${sa}><v>${val}</v></c>`;
        else cells += `<c r="${col}${rn}"${sa} t="s"><v>${sIdx(String(val))}</v></c>`;
      }
      rows.push(`<row r="${rn}" spans="1:49"${l ? rowAttr : ' s="40" customFormat="1" ht="15.75"'}>${cells}</row>`);
    }
    // înlocuiește rândurile de date (3+) din sheetData
    const sdStart = sh.indexOf('<sheetData>') + '<sheetData>'.length, sdEnd = sh.indexOf('</sheetData>');
    const keep = (sh.slice(sdStart, sdEnd).match(/<row r="[12]"[\s\S]*?<\/row>/g) || []).join('');
    sh = sh.slice(0, sdStart) + keep + rows.join('') + sh.slice(sdEnd);
    sh = sh.replace(/<hyperlinks>[\s\S]*?<\/hyperlinks>/, '');
    sh = sh.replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="A1:AW${2 + total}"/>`);
    sh = sh.replace(/<selection [^>]*\/>/, '<selection activeCell="A3" sqref="A3"/>');
    // păstrăm doar șirurile de antet (rândurile 1-2) + cele noi
    const used = new Set();
    (keep.match(/t="s"><v>(\d+)<\/v>/g) || []).forEach(m => used.add(+m.match(/(\d+)/)[1]));
    const allSi = sis.concat(newSi);
    const cnt = (keep.match(/t="s"/g) || []).length + rows.join('').split('t="s"').length - 1;
    ss = ss.replace(/<sst([^>]*)>[\s\S]*<\/sst>/, (m, a) => '<sst' + a.replace(/\s*count="\d+"/, '').replace(/\s*uniqueCount="\d+"/, '') + ` count="${cnt}" uniqueCount="${allSi.length}">` + allSi.join('') + '</sst>');
    zip.file(shPath, sh); zip.file(ssPath, ss);
    // fără calcChain / formule – nimic de recalculat
    return zip.generateAsync({ type: typeof window !== 'undefined' ? 'blob' : 'nodebuffer', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = C; else root.UITCore = C;
})(typeof window !== 'undefined' ? window : globalThis);
