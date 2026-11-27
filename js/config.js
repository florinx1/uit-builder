/* Configurare UIT Builder
   API_URL = adresa Web App-ului Apps Script (Deploy → Web app → URL care se termină în /exec).
   Lăsat gol → aplicația merge în „mod local” (date doar în browserul curent, fără login, fără ANAF/VIES/istoric comun). */
window.UIT_CONFIG = {
  API_URL: '',
  DECLARANT: 'RO18039372',            // Inter Cargo Grup
  DEFAULT_EMAIL: 'alex@intercargo.ro',
  DEFAULT_BORDER: '38',
  UNLOAD_DEFAULT: { county: 'IF', city: 'BRAGADIRU', street: 'Soseaua Centurii 5-7' },
  NC8_YEARS: [2026]                   // fișiere disponibile în data/nc8_AAAA.json
};
