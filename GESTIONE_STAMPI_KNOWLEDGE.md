# Gestione Stampi — requisiti concordati

Fonte: conversazione del 2 dicembre 2026 e lettura in sola lettura di `\\Dl360\pubbliche\TECNICO\MODULO STAMPI\S1 - Scheda Montaggio Stampi.xlsm`.

## Regole dell'utente

- Un codice identifica uno stampo: non esistono copie dello stampo. I componenti devono essere elementi distinti, identificabili singolarmente e appartenenti allo stampo.
- Chiunque acceda al modulo può vedere, creare e modificare. Nessuna approvazione o verifica di un responsabile.
- Nei dati operativi l'unico campo obbligatorio è il codice; informazioni tecniche, date, misure, stati e descrizioni sono facoltative. Autore, timestamp, identità e versioni tecniche sono metadati automatici.
- Le richieste possono riguardare lo stampo o un singolo componente. Al massimo una richiesta aperta per ciascun elemento, indipendentemente dal tipo; richieste per elementi diversi dello stesso stampo possono coesistere.
- Modifiche, rilavorazioni/ripassi e ricostruzioni richiedono un elemento esistente e la relativa richiesta aperta del tipo corrispondente. Non consentire interventi liberi su elementi senza richiesta.
- Gli operatori registrano progressivamente le proprie ore, distinguendo le fasi. Può completare tutte le registrazioni una sola persona. Consuntivo e riepilogo unici per stampo, con dettaglio dei componenti.
- Le ore di costruzione restano separate da quelle degli interventi. Il totale di vita comprende costruzione, modifiche, ripassi e ricostruzioni dello stampo e dei suoi componenti, senza sommare due volte le stesse registrazioni.
- Alla chiusura dell'intervento i nuovi dati dichiarati aggiornano la scheda; i campi non dichiarati non cancellano quelli esistenti. Conservare storia e tracciabilità delle variazioni.
- Le notifiche sono destinate ai profili di postazione configurabili nella home. Un menu dedicato del modulo sceglie i destinatari. Devono essere persistenti, consultabili all'accesso e durante l'uso prolungato di AyPi. Più persone possono inviare solleciti della stessa richiesta.
- Nessuna scadenza. La priorità viene assegnata alla segnalazione della lavorazione.
- Il report comprende ciò che viene concluso nell'anno, distinguendo costruzione, modifica, ripasso e ricostruzione. **Tutte le ore dell'intervento appartengono all'anno di conclusione**, anche quando sono state svolte nell'anno precedente. Conservare per anno soglie e risultati congelati.
- Confermato: le ore della scheda principale Excel sono quelle della costruzione iniziale; le ore degli altri fogli sono interventi secondari distinti. Importare entrambe, senza deduplicare valori uguali (la coincidenza del codice 0023 è reale).
- Le formule Excel del report sono intenzionali: Progettazione e simulazione comprende Progettazione + Simulazione + CAM; la parte meccanica comprende Centro + Tornio + Filo; percentuali sulle ore; MEDIA calcolata sui totali delle tre fasce sotto/uguale/sopra soglia.
- Nel file sono presenti le soglie 30 e 35 ore con anno selezionato 2025. Non esiste uno storico annuale precedentemente conservato: non inventare parametri o approvazioni per altri anni.

## Promemoria prioritario: integrazioni future

**MOLTO IMPORTANTE: in futuro Gestione Stampi, Registrazioni Progettazione, Schede Montaggio Stampi, programma Officina Stampi e gli altri moduli pertinenti dovranno essere collegati.** Per ora non attivare questi collegamenti. Predisporre identità stabili di stampi, componenti, richieste e interventi; evitare associazioni approssimative o basate solo sulle etichette. Non cambiare moduli esterni o file di rete per anticipare le integrazioni.

## Dati osservati nell'Excel

Sei fogli: Stampi, Modifiche, Rilavorazioni, Ricostruzioni, Analisi Annua, Calcoli. Rilevati 103 codici nell'anagrafica, 41 modifiche, 27 rilavorazioni e 17 ricostruzioni. Questi sono conteggi della fotografia esaminata, non costanti applicative.

L'anagrafica ha 87 intestazioni, comprese quantità dei componenti, stati, compatibilità macchine, ore e indicatori di richiesta. Le quantità storiche non identificano i singoli componenti: non trasformarle silenziosamente in componenti certi. La vecchia colonna Copie Stampo non deve generare copie nel nuovo modello.

Da riconciliare in anteprima di importazione: codice 1313 presente negli interventi ma assente dall'anagrafica; 0072 SCORTA presente nelle rilavorazioni e distinto da 0072. Conservare questi dati come anomalie da risolvere, senza abbinamenti arbitrari e senza scartarli. Preservare zeri iniziali, date e testi originali, valori mancanti distinti dagli zeri, provenienza e riga di importazione. Non eseguire le macro né scrivere sul file Excel.

## Interfaccia e regole confermate

Seguire AYPI_UI_KNOWLEDGE.md e STANDARD_UI_ANALISI_AYPI.md: header operativo compatto, login Reparto/Dipendente, palette condivise, tabelle con divisori, intestazioni fisse, ordinamento multiplo/Ctrl+clic, caricamento progressivo, menu contestuali, posizione conservata, dialoghi con protezione bozze. Analisi Torneria come riferimento per grafici e relativi controlli.

Le due regole di attribuzione annuale e provenienza delle ore sono state chiarite dall'utente: usare la conclusione e conservare distinti costruzione/interventi. Per le date storiche assenti segnalare l'anno non determinabile, senza inventarlo.

## Implementazione e verifiche

Il modulo nativo usa `backend/src/modules/mold-management/` per schede/componenti, richieste, registrazioni ore, audit, importazione, notifiche e snapshot annuali; `src/main/modules/mold-management/` per finestra, IPC e lettura Excel; `src/renderer/pages/mold-management.html` e relativo script per l'interfaccia. La home esistente apre la finestra nativa, senza cambiare l'identità di abilitazione `moduli.openModuloStampi`.

Le notifiche persistono come richieste e solleciti nel backend. La home usa il dialogo condiviso di Postazioni/Backups; l'aggiornamento periodico è di 15 secondi e segnala dati non aggiornati quando il backend è irraggiungibile. I destinatari sono gli ID dei profili di postazione, non i nomi degli operatori. Il modulo permette la configurazione dei destinatari senza ulteriori ruoli di approvazione.

Ogni costruzione ha una conclusione esplicita, correggibile tramite riapertura. Per le chiusure senza data manuale si usa la data automatica dell'azione in Europe/Rome. Le costruzioni importate seguono la Data Creazione dell'Excel. Interventi conclusi e costruzioni possono essere riaperti mantenendo gli audit; i report già congelati non vengono modificati. Le soglie annuali non vengono inventate per anni nuovi. Gli snapshot congelati conservano anche il dettaglio di ore/operatori per esportazioni coerenti nel tempo.

Le attrezzature generali storiche sono conservate come registrazioni aggregate distinte: non generano componenti fittizi. Il report permette di consultarle separatamente, usando la loro data originale, e il totale di vita le comprende una sola volta. La distinzione operatore/macchina non è dedotta dalle vecchie colonne Excel; le fasi restano quelle originali. I nomi di progettazione e CAM sono attribuiti soltanto alle rispettive fasi quando esplicitamente presenti.

Il codice 1422 ha Data Creazione nel 2025 ma colonna Anno vuota; anche 0829 ha un anno non compilato nella colonna calcolata. La fotografia del riepilogo Excel 2025 riporta 24 stampi, 848 h progettazione/simulazione e 923,5 h meccanica. Il ricalcolo dalle schede datate conta 25 stampi, 862 h e 932 h. Conservare entrambi i riferimenti e mostrare la differenza, senza alterare il foglio sorgente né congelare automaticamente il risultato ricalcolato.

Importazione solo dopo anteprima nel modulo, additiva e atomica: le righe già importate non vengono aggiunte nuovamente né sovrascrivono le schede modificate. I codici orfani restano nelle Verifiche importazione fino all'associazione manuale; le segnalazioni legacy multiple devono essere attribuite a elementi distinti. Le vecchie quantità sono conservate come riferimento, non come nuove copie.

La riapertura dello stesso identico file è idempotente. Se il contenuto del file sorgente cambia dopo la prima importazione, fermare il successivo caricamento con un messaggio di confronto necessario: l'Excel non fornisce ID immutabili degli interventi, quindi non dedurre corrispondenze da righe spostate né duplicare operazioni simili. I dati AyPi non vengono modificati in quel caso.

Verifiche: `tools/test-mold-management.cjs` (vincoli, consuntivi, concorrenza, notifiche e congelamento), `tools/test-mold-import.cjs` (Excel reale in DB isolato, doppie ore reali, anomalie e report), `tools/test-mold-management-ui.cjs` (login, CRUD, menu contestuali, aggiornamento notifiche a sessione aperta, export, annullamento, entrambi i temi e due dimensioni). Le tabelle `mold_*` sono incluse nel backup selettivo Gestione Stampi.
