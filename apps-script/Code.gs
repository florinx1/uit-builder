/**
 * UIT Builder – backend Google Apps Script
 * Foi în Spreadsheet-ul legat:  Utilizatori · Piese · Config · Istoric
 * Deploy: Implementare → Implementare nouă → Aplicație web → Execută ca: Eu · Acces: Oricine
 */

const SHEETS = {
  users: ['Utilizator', 'PIN', 'Email', 'Activ'],
  parts: ['Cod piesa', 'Denumire', 'Cod NC', 'Furnizor', 'Net/buc kg', 'Brut/buc kg', 'Actualizat', 'De catre'],
  config: ['Cheie', 'Valoare JSON', 'Actualizat'],
  hist: ['ID', 'Generat', 'Utilizator', 'Fisier', 'Scenariu', 'Furnizor', 'Transportator', 'Nr auto', 'Data transport', 'Document', 'Linii', 'Valoare', 'Moneda', 'Net kg', 'Brut kg', 'Link fisier', 'Stare JSON']
};
const SHEET_NAMES = { users: 'Utilizatori', parts: 'Piese', config: 'Config', hist: 'Istoric' };
const DRIVE_FOLDER = 'UIT Builder - Istoric';
const TOKEN_DAYS = 30;
// ID-ul Google Sheet-ului cu date (din URL: /spreadsheets/d/<ID>/edit)
const SPREADSHEET_ID = '1WLIaKOg_KP_Dw_kINUgC8L0hDdiqe7BL4hyKvtB-CP0';
const ss_ = () => SpreadsheetApp.openById(SPREADSHEET_ID);

/* ---------- configurare inițială (rulează o dată din editor) ---------- */
function setup() {
  const ss = ss_();
  Object.keys(SHEETS).forEach(k => {
    let sh = ss.getSheetByName(SHEET_NAMES[k]);
    if (!sh) sh = ss.insertSheet(SHEET_NAMES[k]);
    if (sh.getLastRow() === 0) { sh.appendRow(SHEETS[k]); sh.setFrozenRows(1); sh.getRange(1, 1, 1, SHEETS[k].length).setFontWeight('bold'); }
  });
  const us = ss.getSheetByName(SHEET_NAMES.users);
  if (us.getLastRow() === 1) {
    [['Florin', '1234', 'florin.loghin@fotonromania.com', 'DA'], ['Alex', '1234', 'alex@intercargo.ro', 'DA'],
     ['Mariana', '1234', '', 'DA'], ['Alexandru Lepadatu', '1234', '', 'DA']].forEach(r => us.appendRow(r));
    us.getRange('B:B').setNumberFormat('@');
  }
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SECRET')) props.setProperty('SECRET', Utilities.getUuid() + Utilities.getUuid());
  getFolder_();
  Logger.log('Gata. Schimbă PIN-urile din foaia Utilizatori.');
}

/* ---------- HTTP ---------- */
function doGet() { return json_({ ok: true, data: 'UIT Builder API' }); }
function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents || '{}');
    const a = req.action;
    if (a === 'users') return ok_(listUsers_());
    if (a === 'login') return ok_(login_(req.user, req.pin));
    const user = checkToken_(req.token);
    if (!user) return json_({ ok: false, auth: true, error: 'Sesiune expirată – autentifică-te din nou.' });
    switch (a) {
      case 'getData': return ok_({ cfg: getCfg_(), parts: getParts_() });
      case 'saveCfg': setCfg_(req.cfg, user); return ok_(true);
      case 'saveParts': return ok_(saveParts_(req.parts || [], user));
      case 'anaf': return ok_(anaf_(req.cui, req.date));
      case 'vies': return ok_(vies_(req.cc, req.num));
      case 'saveHistory': return ok_(saveHistory_(req.rec, req.fileB64, user));
      case 'listHistory': return ok_(listHistory_());
      case 'getHistory': return ok_(getHistory_(req.id));
      default: throw new Error('Acțiune necunoscută: ' + a);
    }
  } catch (err) { return json_({ ok: false, error: String(err && err.message || err) }); }
}
const json_ = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
const ok_ = d => json_({ ok: true, data: d });
const sheet_ = k => ss_().getSheetByName(SHEET_NAMES[k]);

/* ---------- autentificare ---------- */
function listUsers_() {
  return sheet_('users').getDataRange().getValues().slice(1).filter(r => r[0] && String(r[3]).toUpperCase() !== 'NU').map(r => String(r[0]));
}
function login_(user, pin) {
  const row = sheet_('users').getDataRange().getValues().slice(1).find(r => String(r[0]) === String(user) && String(r[3]).toUpperCase() !== 'NU');
  if (!row || String(row[1]).trim() !== String(pin).trim()) { Utilities.sleep(800); throw new Error('Utilizator sau PIN greșit.'); }
  const exp = Date.now() + TOKEN_DAYS * 864e5;
  const payload = Utilities.base64EncodeWebSafe(JSON.stringify({ u: row[0], e: row[2], x: exp }));
  return { token: payload + '.' + sign_(payload), user: { name: String(row[0]), email: String(row[2] || '') } };
}
function sign_(s) {
  const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(s, secret));
}
function checkToken_(tok) {
  if (!tok || tok.indexOf('.') < 0) return null;
  const [p, s] = tok.split('.');
  if (sign_(p) !== s) return null;
  const o = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(p)).getDataAsString());
  if (o.x < Date.now()) return null;
  if (listUsers_().indexOf(o.u) < 0) return null; // utilizator dezactivat
  return { name: o.u, email: o.e };
}

/* ---------- configurare (furnizori, transportatori, presetări, adrese) ---------- */
function getCfg_() {
  const v = sheet_('config').getDataRange().getValues().slice(1).find(r => r[0] === 'cfg');
  return v ? JSON.parse(v[1]) : null;
}
function setCfg_(cfg, user) {
  const sh = sheet_('config'), vals = sh.getDataRange().getValues();
  const i = vals.findIndex(r => r[0] === 'cfg');
  const row = ['cfg', JSON.stringify(cfg), new Date() + ' · ' + user.name];
  if (i > 0) sh.getRange(i + 1, 1, 1, 3).setValues([row]); else sh.appendRow(row);
}

/* ---------- lista de piese ---------- */
function getParts_() {
  return sheet_('parts').getDataRange().getValues().slice(1).filter(r => r[0]).map(r => {
    const o = { pn: String(r[0]), name: String(r[1] || ''), nc: String(r[2] || '').replace(/\D/g, ''), sup: String(r[3] || '') };
    if (r[4] !== '' && r[4] !== null) o.w = +r[4];
    if (r[5] !== '' && r[5] !== null) o.gw = +r[5];
    return o;
  });
}
function saveParts_(parts, user) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = sheet_('parts'), vals = sh.getDataRange().getValues();
    const idx = new Map(); vals.forEach((r, i) => { if (i > 0 && r[0]) idx.set(String(r[0]).toUpperCase(), i); });
    const now = new Date(); const add = [];
    parts.forEach(p => {
      if (!p.pn) return;
      const k = String(p.pn).toUpperCase();
      if (idx.has(k)) {
        const i = idx.get(k), r = vals[i];
        vals[i] = [r[0], p.name || r[1], p.nc || r[2], p.sup || r[3], p.w !== undefined && p.w !== null ? p.w : r[4], p.gw !== undefined && p.gw !== null ? p.gw : r[5], now, user.name];
      } else add.push([p.pn, p.name || '', p.nc || '', p.sup || '', p.w === undefined || p.w === null ? '' : p.w, p.gw === undefined || p.gw === null ? '' : p.gw, now, user.name]);
    });
    if (vals.length > 1) sh.getRange(2, 1, vals.length - 1, 8).setValues(vals.slice(1));
    if (add.length) { sh.getRange(sh.getLastRow() + 1, 1, add.length, 8).setValues(add); }
    sh.getRange('A:A').setNumberFormat('@'); sh.getRange('C:C').setNumberFormat('@');
    return { updated: parts.length - add.length, added: add.length };
  } finally { lock.releaseLock(); }
}

/* ---------- ANAF (serviciu public, fără autentificare) ---------- */
function anaf_(cui, date) {
  cui = String(cui).replace(/\D/g, '');
  const res = UrlFetchApp.fetch('https://webservicesp.anaf.ro/api/PlatitorTvaRest/v9/tva', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify([{ cui: +cui, data: date || Utilities.formatDate(new Date(), 'Europe/Bucharest', 'yyyy-MM-dd') }])
  });
  if (res.getResponseCode() !== 200) throw new Error('ANAF a răspuns cu codul ' + res.getResponseCode() + '. Încearcă din nou peste câteva secunde.');
  const j = JSON.parse(res.getContentText());
  const f = (j.found || [])[0];
  if (!f) return null;
  const g = f.date_generale || f;
  const tva = f.inregistrare_scop_Tva || {};
  const inact = f.stare_inactiv || {};
  return { cui: cui, denumire: g.denumire, adresa: g.adresa, nrRegCom: g.nrRegCom, scpTVA: tva.scpTVA !== undefined ? tva.scpTVA : g.scpTVA, inactiv: !!(inact.statusInactivi || g.statusInactivi) };
}

/* ---------- VIES (validare cod TVA UE) ---------- */
function vies_(cc, num) {
  cc = String(cc).toUpperCase(); num = String(num).replace(/\s/g, '');
  if (cc === 'GR') cc = 'EL';
  const res = UrlFetchApp.fetch('https://ec.europa.eu/taxation_customs/vies/rest-api/ms/' + cc + '/vat/' + encodeURIComponent(num), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('VIES indisponibil momentan (' + res.getResponseCode() + ').');
  const j = JSON.parse(res.getContentText());
  return { valid: !!j.isValid, name: j.name || '', address: j.address || '' };
}

/* ---------- istoric + fișiere în Drive ---------- */
function getFolder_() {
  const it = DriveApp.getFoldersByName(DRIVE_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(DRIVE_FOLDER);
}
function saveHistory_(rec, b64, user) {
  let url = '';
  if (b64) {
    const blob = Utilities.newBlob(Utilities.base64Decode(b64), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', rec.file);
    const f = getFolder_().createFile(blob); url = f.getUrl();
  }
  sheet_('hist').appendRow([rec.id, new Date(rec.at), user.name, rec.file, rec.scenario, rec.supplier, rec.carrier, rec.vehicle, rec.transportDate, rec.doc, rec.lines, rec.value, rec.currency, rec.net, rec.gross, url, JSON.stringify(rec.state)]);
  return { url: url };
}
function listHistory_() {
  const v = sheet_('hist').getDataRange().getValues().slice(1);
  return v.reverse().slice(0, 500).map(r => ({ id: r[0], at: r[1] instanceof Date ? r[1].toISOString() : String(r[1]), user: r[2], file: r[3], scenario: r[4], supplier: r[5], carrier: r[6], vehicle: r[7], transportDate: r[8] instanceof Date ? Utilities.formatDate(r[8], 'Europe/Bucharest', 'yyyy-MM-dd') : String(r[8]), doc: r[9], lines: r[10], value: r[11], currency: r[12], net: r[13], gross: r[14], url: r[15] }));
}
function getHistory_(id) {
  const r = sheet_('hist').getDataRange().getValues().find(x => x[0] === id);
  return r ? JSON.parse(r[16]) : null;
}
