# Conoscenza UI di AyPi

AyPi è un'applicazione Electron con moduli aziendali che devono apparire e comportarsi come parti della stessa applicazione. **Coerenza, continuità e uniformità stilistica sono una priorità esplicita e importantissima dell'utente.** Ogni nuova vista parte dalla vista esistente equivalente e dai suoi componenti condivisi. Condividere soltanto logo e colori non soddisfa il requisito.

Questo riferimento va letto prima di intervenire sull'interfaccia, come richiesto da [AGENTS.md](AGENTS.md). Le convenzioni dettagliate e la cronologia delle richieste sono in [STANDARD_UI_ANALISI_AYPI.md](STANDARD_UI_ANALISI_AYPI.md). I percorsi seguenti sono relativi alla radice del repository. Aggiornamento: 1 dicembre 2026.

## Riferimenti da usare per tipo di vista

| Vista da realizzare | Riferimento reale | Sorgenti da riutilizzare |
| --- | --- | --- |
| Sezione di selezione moduli | Analisi nella home | `src/main/modules/home-pages.ts`, `src/renderer/scripts/bluearchive-preview.ts`: `renderActions` e `applyPage` |
| Schede della home | Schede di Analisi e Moduli | `src/renderer/styles/utilities/aypi-module-cards.css`; stessa struttura `card-code`, `card-icon`, `card-title`, `card-description`, `card-arrow` |
| Login dipendente | Strumenti di Misura; Manutenzioni, Utensili e Valutazione Fornitori | `src/renderer/pages/measurement-instruments.html`, `src/renderer/styles/utilities/aypi-login.css`, `src/renderer/modules/remembered-login.ts` |
| Header, pulsanti e palette operativa | Analisi Torneria e Strumenti di Misura | `src/renderer/styles/utilities/aypi-operations-ui.css`, `src/renderer/styles/turning-analysis.css` |
| Dashboard, grafici e layout analisi | Analisi Torneria | `src/renderer/scripts/turning-analysis.ts`, `src/renderer/modules/analysis-chart-controls.ts`, `analysis-workspace.ts`, `analysis-selection-highlight.ts` |
| Filtri e dettagli documenti | Analisi esistenti | `src/renderer/styles/utilities/analysis-filters.css`, `src/renderer/modules/analysis-detail-filters.ts` |
| Tabelle lunghe | Tabelle dei moduli analisi | `src/renderer/modules/table-scroll-loader.ts`, `table-sorting.ts` |
| Menu contestuali con navigazione ERP | Collegamenti delle analisi | `src/renderer/modules/analysis-links.ts`, `src/main/modules/analysis-navigation.ts` |
| Form tecnici di produzione | Schede attrezzaggio e Registrazioni Progettazione | `src/renderer/styles/utilities/engineering-module-ui.css`, `src/renderer/scripts/engineering-theme-bootstrap.js` |

Non usare una landing costruita appositamente quando esiste già il renderer della home. Le sottosezioni, come Qualità e Modulistica, sono dichiarate in `createHomePages` e rese dallo stesso renderer di Analisi. Le abilitazioni devono mantenere la gerarchia in `src/main/modules/workstations-model.ts`.

## Login operatore

Il modello da seguire è il dialogo `#loginDialog.aypi-login-dialog` di Strumenti di Misura. La struttura comprende il wordmark completo, `ACCESSO DIPENDENTE`, il nome del modulo, il pulsante quadrato di chiusura in alto a destra, la descrizione, **Reparto**, **Dipendente**, l'errore inline e i comandi **Ricarica elenco** e **Accedi**. Non sostituire questa sequenza con un unico elenco Operatore o con comandi aggiuntivi in fondo al dialogo.

Usare gli ID condivisi `loginDepartment`, `loginEmployee`, `loginRetry`, `loginSubmit`, `loginClose`, `loginDescription` e `loginError`. Cambiare reparto aggiorna soltanto l'elenco dei relativi dipendenti. La chiusura e Escape conservano il comportamento di annullamento del modulo di riferimento.

`installRememberedLogins()` e `rememberSuccessfulLogin()` in `remembered-login.ts` ripristinano l'ultimo nome/reparto valido; `src/main/modules/login-preferences.ts` gestisce la persistenza. Il nome ricordato non effettua un accesso automatico. Salvare la preferenza soltanto dopo l'accesso riuscito e non sovrascrivere una scelta manuale. Dipendente selezionato e autenticazione mantengono le regole del rispettivo modulo.

`aypi-login.css` controlla geometria, margini, campi, wordmark, pulsanti e palette. Il dialogo ha larghezza massima di 440px; i campi occupano la larghezza disponibile. Inizializzare il tema prima del primo rendering. Evitare che regole come `dialog[open]`, `dialog form`, `dialog h2` o `.dialog-actions` del nuovo modulo ridefiniscano il login: circoscriverle a `dialog:not(.aypi-login-dialog)` e caricare gli stili condivisi del login dopo gli stili operativi generici.

Verificare il risultato confrontandolo con il login reale di riferimento, con gli stessi dati, tema e dimensioni. Confrontare larghezza, padding, distanze verticali, font, dimensioni dei campi, chiusura e pulsanti; controllare anche caricamento fallito, ricaricamento, dipendente ricordato, selezione manuale e invio con tastiera.

## Focus dopo la chiusura dei dialoghi

Il recupero è comune a **tutti i moduli**, installato da `src/main/main.ts` a ogni caricamento delle finestre locali attraverso `src/main/modules/dialog-focus-recovery.ts`. Il re-export renderer resta disponibile ai moduli che inizializzano il componente direttamente; l'installazione è idempotente. Su Windows la chiusura di un dialogo HTML può ripristinare il focus DOM senza riattivare il contesto di scrittura. Conservare il recupero in attesa anche quando il focus torna al body o a un pulsante: il prossimo campo può essere quello di una scheda appena riaperta, con input ricreati. Eseguire il passaggio blur/focus sul campo senza spostare lo scroll.

Le conferme e gli avvisi nativi possono inoltre lasciare `BrowserWindow.isFocused()` vero e `document.hasFocus()` falso **dopo** il ritorno di `confirm()`/`alert()`. Il componente conserva risultato e comportamento sincrono, verifica il focus anche al termine del teardown nativo e chiede al main una vera transizione blur/focus della finestra. Il main interviene solo sulla finestra locale già attiva, senza richiamare finestre in secondo piano. Anche un clic/focus su un campo verifica questa condizione. Chiamare soltanto `focus()` sulla finestra già apparentemente attiva non basta.

Per scartare bozze usare `src/renderer/modules/confirm-discard.ts` con `src/renderer/styles/utilities/aypi-confirm-discard.css`, secondo il modello dei Cicli di lavorazione. La conferma è un dialogo interno asincrono: Annulla/Escape conserva la scheda e il testo; Scarta chiude e ripristina il focus. Evitare `window.confirm()` sincrono per questi flussi. La chiusura della finestra con bozze usa `src/main/modules/file-manager/unsaved-window-close.ts`, che attende `dialog.showMessageBox()` e riattiva finestra/webContents se annullata; non blocca il renderer con `showMessageBoxSync()`.

La verifica deve inserire testo dopo chiusure ripetute con e senza modifiche e riapertura dello stesso elemento, annullamento/scarto/Escape, accesso Admin e passaggio a un secondo modulo. Non forzare il focus della finestra fra annullamento e digitazione: nasconderebbe il difetto. `tools/test-quality-focus-ui.cjs` usa clic e tasti Electron nel registro e nei Cicli. `tools/test-dialog-focus-ui.cjs` verifica conferme native accettate/annullate, alert, riaperture e reload con digitazione tramite tastiera Windows; senza il recupero globale riproduce la perdita di focus. La sola assegnazione JavaScript di `input.value` non rileva il problema.

## Identità e temi

I temi applicativi sono **AGPress ambra** (`standard` nei moduli; `agpress` nella home) e **Blue Archive azzurro** (`bluearchive`). Usare le variabili dei componenti condivisi, senza introdurre tinte fisse per riprodurre un tema. Non estendere la palette dello schermo a documenti stampati o PDF.

Il marchio usa `src/renderer/styles/utilities/aypi-module-brand.css`: Ay, Pi, ellisse/halo e slash diagonale devono essere presenti insieme. Header operativi equivalenti: minimo 70px, padding verticale 9px, margini espliciti dei titoli e ritorno a capo dei controlli quando serve.

## Interazioni e densità

Filtri e KPI restano compatti. Tabelle e grafici occupano la maggior parte dell'area operativa. Le creazioni usano il bordo accentato. I pannelli dei filtri si chiudono al clic esterno conservando i valori. I form con scorrimento devono lasciare spazio agli outline di focus.

Le tabelle mantengono divisori verticali visibili in intestazioni e dati, header interamente fisso sopra le colonne bloccate e caricamento progressivo allo scorrimento. Ordinamento, filtri, selezione ed esportazione devono considerare tutti i dati. I menu delle celle ERP usano il registro condiviso e identità verificate; le celle generiche non ereditano navigazione dall'intera riga.

Dopo salvataggi, correzioni Admin e aggiornamenti del registro Modulistica, conservare scorrimento verticale/orizzontale, righe già caricate, filtri e ordinamenti. Acquisire la posizione prima di chiudere il dialogo e ridisegnare almeno le righe già presenti, usando `table-scroll-loader.ts`. Usare le righe visibili rimaste come ancoraggio quando cambia l'altezza o viene spostata/rimossa la voce modificata; se l'ancora non esiste più, ripristinare la posizione compatibile con i dati rimasti. Un nuovo filtro o ordinamento esplicito può ripartire dall'inizio.

Tutte le tabelle ordinabili, incluso il registro Modulistica, usano `bindSortingHeaders` e `updateSortingBar` da `src/renderer/modules/table-sorting.ts`, `sortByCriteria` da `src/main/modules/analysis-sorting.ts` e `src/renderer/styles/table-sorting.css`. Clic aggiunge/inverte un criterio mantenendo i precedenti; Ctrl/Cmd+clic lo rimuove. Frecce e numeri mostrano direzione e priorità. Riepilogo e Rimuovi ordinamenti compaiono soltanto con criteri attivi. Non implementare ordinamenti singoli alternativi o rendere ordinabili soltanto alcune delle colonne dati senza una ragione funzionale.

Grafici: reset/espansione condivisi, editor nel menu Grafici, Escape, ripristino e contenimento del focus; selezioni collegate fra grafici, KPI e tabelle come in Torneria. Non creare nuove icone o interazioni per gli stessi comandi. Milioni abbreviati con `M` o `Mln`; precisione completa nei dati, tooltip ed export.

## Qualità e documenti certificati

Qualità e Modulistica è una sottosezione della home. Gestione Modulistica precede Strumenti di Misura. Il registro documentale e le tarature mantengono moduli e abilitazioni distinti. Il login del registro segue il modello dipendente descritto sopra.

Gestione Modulistica si apre massimizzata, già alla prima visualizzazione del login. Richiamare la finestra esistente la ripristina se minimizzata e la massimizza, mantenendo sessione e modifiche aperte.

Il registro ha una sola intestazione operativa con marchio, titolo, dipendente e pulsanti **Nuovo documento, Admin, Aggiorna, Informazioni, Chiudi**. Non ripetere il titolo o le azioni in una seconda barra. Rimossi i pulsanti Qualità e Modulistica e Importa Excel: il caricamento iniziale resta una funzione tecnica, senza comandi nell'interfaccia quotidiana.

**Admin** richiede la consueta password AGPress, verificata dal backend prima di abilitare la modalità locale. Le correzioni di documenti esistenti, inclusi codice, dati e testo delle istruzioni aperte dal registro, non aggiungono voci allo storico e non ne riscrivono le versioni precedenti. Il numero di edizione non viene incrementato automaticamente; rimangono validazione, backup e controllo di concorrenza. Creazioni, archiviazioni e ripristini restano operazioni ordinarie tracciate. Il pulsante Esci admin torna alla modalità normale e revoca la facoltà di correzione anche negli editor aperti, conservando le bozze e ripristinando le motivazioni obbligatorie. Chiudere il registro termina la modalità. La correzione usa una route protetta e una credenziale mantenuta nel main; un flag del renderer non deve mai permettere di saltare lo storico.

Le sole tre destinazioni documentali sono **Percorso di rete**, **Modulo AyPi** e **Istruzione scritta in AyPi**; Nessun collegamento disattiva la destinazione. L'opzione dei moduli da creare è stata rimossa su richiesta del 1 dicembre 2026. Eventuali vecchie destinazioni pianificate sono trattate come non collegate senza riscrivere lo storico. M02-6 e M03-6 rimandano inizialmente a Manutenzioni; M08-7 ai Cicli di lavorazione; IL54-7 è un'istruzione scritta da compilare. Sono associazioni iniziali del registro, modificabili e disattivabili dalla scheda; non cambiano le edizioni importate. I moduli interni si aprono tramite `analysis-navigation.ts`, riusando le factory e le abilitazioni delle postazioni. L'elenco dei moduli ricevuto al login deve essere assegnato subito al renderer: la selezione deve funzionare al primo accesso, senza importare dati o premere Aggiorna. Non eseguire canali IPC o comandi arbitrari salvati come destinazione.

La colonna Collegamento mostra solo **Non collegato**, **Collegato interno**, **Collegato esterno** o **Collegato interno · istruzione**. Le voci collegate attive sono direttamente cliccabili con lo stile condiviso `document-link`, senza un pulsante Apri aggiuntivo. Percorsi completi e destinazioni si consultano/modificano nella scheda, senza esporli nella tabella o nei tooltip della colonna. I record archiviati mantengono l'etichetta come testo, senza apertura. L'ordinamento della colonna usa l'etichetta visibile del tipo di collegamento.

Le istruzioni interne usano l'editor condiviso `src/renderer/modules/quality-rich-editor.ts` e la finestra `quality-instruction.html`: consultazione iniziale, Modifica con dipendente, formattazione, titoli, font, colore, elenchi, allineamento, tabelle, annulla/ripeti e stampa/PDF. Il contenuto risiede nel registro condiviso, con versioni e motivazioni; Elimina archivia e il registro consente il ripristino. Le bozze non devono essere perse richiamando la finestra da un altro modulo. Il login mantiene la struttura operativa condivisa. Il pulsante IL54-7 resta nel form dei cicli, anche vergine, compilato, in consultazione o in modifica; apre la stessa istruzione senza alterare i dati del ciclo.

L'editor è un documento interno con formattazione: non offre importazione o modifica nativa di file DOCX. Il backend filtra l'HTML salvato; le stampe provengono dal documento salvato, non da HTML arbitrario inviato dal renderer. L'entry point dell'editor è compilato come IIFE per non sovrascrivere le API DOM con i simboli di ProseMirror. La build backend compila l'adapter `html-runtime.ts` con esbuild per usare la versione corrente del sanitizzatore ESM anche nel runtime CommonJS di Electron. Per queste funzioni occorre distribuire insieme applicazione e backend aggiornati.

Il registro conserva codice, denominazione, tipologia, edizione, data, emissione e approvazione. Le modifiche ordinarie richiedono cosa è cambiato e perché, con operatore e timestamp nello storico; le correzioni in modalità Admin seguono l'eccezione descritta sopra. Elimina archivia, preservando lo storico e consentendo il ripristino. L'edizione del modello è distinta dalla revisione del contenuto produttivo.

Classificazione richiesta: PrOp, Pr Op, Pr.Op. e Pr-Op indicano **Procedura Operativa**; IL **Istruzione di Lavoro**; DS **Documento di Sistema**; M **Modulo di Registrazione**; SEZ **Sezione MQ**. Riutilizzare `src/main/modules/quality-documents/classification.ts` per interpretare i prefissi e le etichette. Nell'Excel DS01-4 le descrizioni di PrOp e SEZ sono sotto il codice: leggere le continuazioni fino al codice/intestazione successivi, conservando le celle unite. Non usare il codice come descrizione e non copiare il nome di un'altra voce per colmare un vuoto. Le denominazioni mancanti devono rimanere segnalate; preservare edizione zero, dicitura elettronico e piani DS con codice condiviso ma denominazioni diverse. L'anteprima di importazione mostra conteggio per tipologia e anomalie del sorgente.

Il collegamento documentale attualmente implementato è M08-7 nei Cicli di lavorazione, tramite `src/renderer/modules/quality-document-footer.ts`. Verificare le associazioni nei generatori degli altri moduli prima di aggiungere nuovi collegamenti. L'Excel non contiene tutte le date e firme: non dedurle. Le stampe usano i dati validi del registro; i PDF già emessi restano invariati.

## Verifica prima della consegna

SCADA Forno (1 dicembre 2026): accanto alle temperature live nell'header mostrare soltanto programma corrente, rimanente **totale** del programma e fase attiva con il proprio rimanente. Riutilizzare tipografia e palette dell'header; consentire il ritorno a capo al minimo di 900×650 senza sovrapposizioni. I tempi provengono dal nanodac, non dalla durata teorica della ricetta, e continuano ad aggiornarsi anche consultando lo storico. Dettagli tecnici e verifica: `tools/test-forno-live-program.cjs` e standard UI.

1. Individuare la vista equivalente nella tabella dei riferimenti e leggerne HTML, controller e CSS, inclusi gli override del tema.
2. Riutilizzarne struttura e componenti; limitare il CSS specifico alle differenze funzionali necessarie.
3. Aprire riferimento e nuova vista in Electron con dati comparabili, in AGPress e Blue Archive, a 1520×960 e 1000×680 o alle dimensioni minime effettivamente supportate.
4. Attendere rendering e animazioni; ispezionare gli screenshot oltre alle proprietà CSS. Con finestre di test nascoste, usare rendering offscreen per evitare catture obsolete.
5. Eseguire i test pertinenti; aggiornare questo riferimento se viene stabilita una convenzione comune.

I test disponibili comprendono `tools/test-quality-home-ui.cjs` per il confronto con Analisi, `tools/test-quality-login-ui.cjs` per il confronto geometrico e funzionale con il login di Strumenti di Misura, `tools/test-quality-documents-ui.cjs` per il registro, `tools/test-remembered-login-ui.cjs` per la selezione ricordata e `tools/test-aypi-brand-ui.cjs` per il marchio. La compilazione avviene con `npm run build:ts`; la verifica delle analisi operative è documentata nello standard UI.
