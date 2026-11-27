# UIT Builder – Inter Cargo Grup

Aplicație web care generează fișierele Excel pentru declarațiile RO e‑Transport (UIT). Fișierele au exact formatul folosit până acum și se încarcă manual în SmartTax (GITS).

## Ce face

| Scenariu | Ce încarci | Rezultat |
|---|---|---|
| **Factură furnizor** (Foton DE / Brock) | factura PDF | 1 UIT pe factură; document 20 cu număr și dată de pe factură |
| **CMR – Aberg** | packing list-urile (câte unul pe palet) + sales order-urile | 1 UIT pe palet; document 10, fără număr, data = data transportului |
| **Manual** (PowerTruck, Wielton) | nimic; adaugi vehicule predefinite sau linii libere | 1 UIT |

**Ce se face automat**
- Codurile NC se iau din lista de piese, iar fiecare cod e verificat în nomenclatura combinată oficială (NC8 2026).
- **Aberg:** reperele din packing list se potrivesc cu prețurile din sales orders după denumire. Linia „SHIPPING COST” se exclude.
- **Crt No** reîncepe de la 1 pentru fiecare sales order.
- **Greutatea netă** = cantitate × greutatea netă pe bucată.
- Greutatea paletului poate fi inclusă opțional în greutatea brută.
- Validează toate câmpurile obligatorii înainte de export: format CUI, CUI/nume transportator inversate, net ≤ brut, coduri NC existente etc.
- Butonul **ANAF** completează denumirea transportatorului din CUI. **VIES** verifică codul de TVA al furnizorului.
- **Lista de piese învață** la fiecare export: codul NC și greutățile pe bucată ale reperului.
- **Istoric:** fiecare UIT generat e salvat în Google Sheets, iar fișierul în Google Drive. Orice UIT poate fi redeschis și corectat.
- **Nume fișier** după tiparul vostru, de exemplu `UIT - ABERG RABEN 2011 PALLET 2.xlsx` sau `UIT - TRAILER PARC SRL eAUMARK 114625 114631.xlsx`.

## Instalare (o singură dată, ~15 minute)

### 1. Backend (Google Apps Script)
1. Creează un Google Sheet nou, de exemplu „UIT Builder – date”, din contul Google al firmei.
2. Deschide **Extensii → Apps Script**. Șterge conținutul existent și lipește tot fișierul `apps-script/Code.gs`. Salvează.
3. Din lista de funcții alege `setup` și apasă **Rulează**. Acceptă permisiunile cerute: Sheets, Drive și apeluri externe pentru ANAF/VIES.
   Se creează automat:
   - foile *Utilizatori, Piese, Config, Istoric*;
   - folderul Drive „UIT Builder - Istoric”.
4. În foaia **Utilizatori** schimbă PIN-urile, care sunt implicit 1234 pentru Florin, Alex, Mariana și Alexandru Lepadatu. Completează și e-mailurile. Coloana „Activ” = NU blochează un utilizator.
5. **Implementare → Implementare nouă → tip: Aplicație web**:
   - Execută ca: **Eu**
   - Cine are acces: **Oricine**

   Datele rămân protejate prin PIN. Copiază URL-ul care se termină în `/exec`.

### 2. Frontend (GitHub Pages)
1. Creează un repository nou, de exemplu `uit-builder`, și urcă tot conținutul folderului, **fără** `apps-script/`.
2. În `js/config.js` pune URL-ul de la pasul 1.5 la `API_URL: '...'`.
3. Mergi la **Settings → Pages → Deploy from branch → main / root**. Aplicația va fi la `https://<cont>.github.io/uit-builder/`.

La prima pornire, lista de piese (3.867 de repere: lista HS Foton, cu corecturile făcute, plus istoricul Aberg) și furnizorii/transportatorii se încarcă automat din folderul `data/`.

> Fără `API_URL`, aplicația merge în **mod local**: fără login, ANAF, VIES și istoric comun, iar datele rămân doar în browserul respectiv. Modul e util pentru probă.

## Actualizare anuală a nomenclaturii (ianuarie)
1. Descarcă fișierul „CN8_AAAA_EN” de la KSH (ksh.hu → Intrastat → Combined Nomenclature).
2. În aplicație: **Piese & coduri NC → Import nomenclator nou** → se descarcă `nc8_AAAA.json`.
3. Urcă fișierul în folderul `data/` din repository și adaugă anul în `js/config.js` → `NC8_YEARS: [2026, 2027]`.

Aplicația alege automat nomenclatura după anul datei de transport.

## Structura
```
index.html            interfața
css/app.css           stiluri
js/config.js          setări (API_URL, declarant, adresa implicită)
js/core.js            citire PDF, potrivire Aberg, validare, export Excel
js/app.js             logica interfeței
js/template.js        șablonul Excel original (comentarii, formate, lățimi păstrate)
lib/                  pdf.js + JSZip (incluse local, fără CDN)
data/nc8_2026.json    nomenclatura combinată 2026 (9.813 coduri, KSH)
data/parts_seed.json  lista inițială de piese
data/config_seed.json furnizori, transportatori, vehicule predefinite, adrese
apps-script/Code.gs   backend
```

## Adăugarea unui furnizor nou cu alt format de factură
Factura Foton/Brock și documentele Aberg sunt recunoscute automat. Pentru un furnizor cu alt format de PDF trebuie adăugat un parser nou în `js/core.js`. Până atunci, scenariul **Manual** acoperă orice caz.
