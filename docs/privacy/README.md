# Privacy e GDPR

> **Bozze da far rivedere a un legale o a un consulente privacy prima dell'uso.** Non sono un parere legale. Le parti tra `[parentesi quadre]` vanno compilate.

| Documento | A cosa serve | Chi lo firma o lo pubblica |
|---|---|---|
| [informativa-privacy.md](informativa-privacy.md) | Informativa (art. 13 GDPR) per chi usa l'app: rilevatori, responsabili, utenti in sola lettura | Il cliente, come titolare, la consegna ai propri utenti |
| [accordo-responsabile-trattamento.md](accordo-responsabile-trattamento.md) | Nomina di Matteo (fornitore dell'app) a responsabile del trattamento (art. 28 GDPR), con elenco dei sub-responsabili e misure di sicurezza | Cliente e Matteo |
| [registro-trattamenti.md](registro-trattamenti.md) | Scheda del trattamento da riportare nel registro del titolare (art. 30.1) e in quello del responsabile (art. 30.2) | Cliente e Matteo, ciascuno nel proprio registro |

## Chi è chi

- **Titolare del trattamento**: il cliente. Decide perché e come si fanno le rilevazioni e chi usa l'app.
- **Responsabile del trattamento**: Matteo, che sviluppa, ospita e gestisce l'app per conto del cliente.
- **Sub-responsabili**: i fornitori che Matteo usa per far funzionare l'app (Supabase, GitHub, il fornitore di IA per la lettura delle foto). Se il cliente intesta a sé l'account della Claude API, Anthropic diventa responsabile diretto del cliente e non sub-responsabile di Matteo: l'accordo prevede entrambi i casi.
- **Interessati**: le persone che usano l'app. I prezzi, i prodotti e le insegne rilevati non sono dati personali.

## Cosa fa già l'app

- **Accesso solo con account personale** e solo per le email autorizzate; regole del database che impediscono a chiunque altro di leggere o scrivere.
- **Registro modifiche** (dalla versione 1.10.0): il database annota da solo ogni inserimento, modifica ed eliminazione, con data, ora e account. Nessun utente può cambiarlo o cancellarlo. Si consulta e si scarica in Excel da **Impostazioni > Registro modifiche**. Le voci si cancellano da sole dopo 24 mesi.
- **Dati in Unione Europea**: database Supabase nella regione di Francoforte.
- **Posizione del telefono**: usata solo sul momento per proporre il punto vendita vicino; non viene salvata sul server.
- **Foto**: restano sul dispositivo finché non vengono analizzate; al server di analisi arrivano solo per leggere i prezzi e non vengono archiviate nel database.
- **Backup**: esportazione completa dalle Impostazioni.

## Cosa resta da fare (fuori dal codice)

1. Far rivedere e firmare l'accordo responsabile del trattamento, compilare l'informativa e consegnarla agli utenti.
2. Riportare la scheda nel registro dei trattamenti del cliente e in quello di Matteo.
3. Iscriversi agli avvisi di modifica dei sub-responsabili di Supabase (pagina *Subprocessor List*) e conservare una copia datata dei DPA accettati (Supabase, GitHub, Anthropic).
4. Attivare backup automatici (piano Supabase Pro o backup notturno): oggi il piano gratuito non li fa, e l'art. 32 chiede di poter ripristinare i dati.
5. Valutare la sostituzione di Google Fonts con caratteri ospitati nell'app: oggi il browser contatta i server Google per scaricare i caratteri e trasmette l'indirizzo IP.
6. Eseguire lo script del registro modifiche sul database (vedi [GUIDA](../GUIDA.md), sezione 10).
