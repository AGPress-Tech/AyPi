# AyPi

Applicazione desktop Electron per la gestione di moduli operativi, documenti, analisi e integrazioni aziendali. Il progetto comprende il client desktop, il backend e i componenti mobili.

## Sviluppo

Requisiti: Node.js, npm e Windows per le integrazioni native.

```sh
npm ci
npm run build:ts
npm run start:bluearchive
```

Per compilare il backend: `npm run build:backend`. Le configurazioni dei servizi e delle integrazioni devono essere predisposte per il proprio ambiente; i dati aziendali non sono distribuiti con il codice.

## Configurazione e dati privati

Credenziali, variabili di ambiente, database, allegati, esportazioni, backup, impostazioni della postazione e documentazione operativa interna devono restare fuori da Git. Gli esempi di configurazione pubblici sono modelli da completare localmente, senza inserirvi dati reali.

I documenti operativi sono conservati localmente e non fanno parte del repository pubblico.

Prima di un commit o di una pubblicazione eseguire:

```sh
npm run check:public
```

Il controllo analizza i file nell'indice Git e segnala file esclusi ancora tracciati e alcune tipologie di credenziali, senza stamparne il contenuto. Non sostituisce una revisione dei dati e dei valori presenti nei sorgenti. Una copia già pubblicata resta nella cronologia anche dopo la rimozione del file dal commit corrente.

Per segnalazioni riservate vedere [SECURITY.md](SECURITY.md); per contribuire vedere [CONTRIBUTING.md](CONTRIBUTING.md).

## Licenza

[MIT](LICENSE).
