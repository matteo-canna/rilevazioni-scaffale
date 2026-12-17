/* Configurazione del server dati.
   Su Supabase: Project Settings > API. La "anon key" (o "publishable key") e' pubblica per
   progetto: i dati sono protetti dal login e dalle regole del database, non da questa chiave.
   Per passare al vostro server privato basta cambiare questi due valori. */
window.RILEVAZIONI_CONFIG = {
  supabaseUrl: "https://xddovmlhdnodutjqzksy.supabase.co",
  supabaseAnonKey: "sb_publishable_ajkcT0DhFPhk4m-06N6t-Q_IPj_ODdp",
  /* indirizzo pubblico della web app, usato nel link "password dimenticata" */
  webAppUrl: "https://matteo-canna.github.io/rilevazioni-scaffale/"
};
