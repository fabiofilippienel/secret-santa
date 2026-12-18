# Secret Santa

Piccola applicazione statica per organizzare un Secret Santa, senza account, server o dipendenze esterne. L'interfaccia è in italiano e funziona anche su smartphone.

## Uso

Apri `index.html` in un browser moderno. L'esempio iniziale contiene Fabio, Lucia, Fabrizio, Margherita e Silvia; Fabio e Lucia, così come Fabrizio e Margherita, sono coppie incompatibili. Puoi aggiungere, modificare o rimuovere partecipanti (da 3 a 50 per un sorteggio) e gestire le coppie incompatibili. I nomi duplicati non sono ammessi, anche se cambiano maiuscole o spazi ai bordi.

Premi **Genera nuovo sorteggio**. Per ogni persona, copia il link personale e invialo solo a lei. La pagina spiega a chi fare il regalo e mostra il gruppo; non rivela gli abbinamenti degli altri. I link continuano a funzionare anche dopo un nuovo sorteggio, il ripristino dell'esempio o l'apertura su un altro dispositivo. **Modalità test** mostra la verifica completa: quando è attiva, la sezione si apre dopo il sorteggio; quando è disattiva, resta nascosta. La modalità non viene salvata. Il sorteggio non viene salvato nel browser.

La configurazione di partecipanti e coppie viene salvata in `localStorage` sul browser corrente; non è sincronizzata tra dispositivi. **Ripristina esempio** riporta i dati iniziali senza invalidare i link già condivisi.

I nuovi link codificano il nome del donatore, il destinatario, l'elenco dei partecipanti e un identificativo casuale dell'estrazione. I link creati con la versione precedente, che non contengono l'elenco, continuano a funzionare. La codifica serve a trasportare i dati, non è cifratura: chiunque abbia un link può leggere il suo abbinamento e i nomi del gruppo. Non inserire dati personali superflui e fai attenzione a dove condividi i link.

## Test

Con Node.js installato, esegui:

```sh
node tests.js
```

I test automatici controllano limiti, vincoli, modifiche della configurazione, link personali e casi impossibili, oltre a 10.000 sorteggi su gruppi di dimensioni e configurazioni diverse. Sono controlli ripetuti, non una dimostrazione formale dell'algoritmo.

## Pubblicazione e aggiornamenti

L'applicazione è composta da file statici. Per pubblicarla su GitHub Pages, apri **Settings → Pages**, seleziona **Deploy from a branch**, il branch `main` e la cartella `/ (root)`, quindi salva. Dopo il primo deploy, GitHub Pages serve `index.html`; per aggiornare il sito basta inviare i nuovi file sul branch `main` e attendere il completamento della pubblicazione.