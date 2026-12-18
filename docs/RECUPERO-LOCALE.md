# Recupero assistito di dati precedenti alla 1.13.3

La procedura è riservata al titolare del dispositivo o al tecnico autorizzato. Su un dispositivo
condiviso occorre prima identificare con gli operatori chi ha effettuato le visite e per quale cliente.
Non distribuire file con dati di altri operatori.

1. Conservare il profilo del browser originale. Usare lo stesso sito, dispositivo e profilo. Evitare di cancellare i dati o disinstallare l'app.
2. Nella sezione di archiviazione degli strumenti di sviluppo cercare le vecchie chiavi di localStorage
   `draft` e `ril-pending`. Copiare esclusivamente questi valori in due file JSON separati in una cartella protetta. Escludere sessioni e chiavi di accesso.
3. Per le immagini verificare la banca dati IndexedDB `ril-foto`, archivio `foto`. Preservare i file originali con ordine e reparto.
4. Per ogni modifica verificare cliente, punto vendita, data, righe e stato attuale dell'archivio. Le voci con operazione `delete` indicano richieste di cancellazione da verificare separatamente. Non reinviare la coda intera e non importarla come backup.
5. Con l'operatore dell'account corretto, reinserire solo le visite mancanti o i valori confermati. Controllare da un secondo dispositivo. Conservare le copie solo per il tempo necessario al recupero.
