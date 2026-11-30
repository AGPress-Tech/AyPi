const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),XLSX=require('xlsx');
const parser=require('../dist-ts/modules/quality-documents/import'),{classifyQualityCode}=require('../dist-ts/modules/quality-documents/classification');
const dir=path.resolve('.tmp-quality-workbook');fs.mkdirSync(dir,{recursive:true});
for(const prefix of ['PrOp','Pr Op','Pr.Op.','Pr-Op','PR OP','pr. op.'])assert.deepEqual(classifyQualityCode(prefix+' 01-4'),{code:'PROP01-4',category:'Procedura Operativa'});
assert.equal(classifyQualityCode('PROCEDURA OPERATIVA'),null);assert.equal(classifyQualityCode('SEZIONE M.Q.'),null);
const rows=Array.from({length:19},()=>Array(16).fill(''));
rows[0][0]='SEZ 01-4';rows[0][1]=0;rows[0][2]='Pr.Op. 01-4';rows[0][3]=4;
rows[2][0]='Descrizione sezione';rows[3][0]='su più righe';rows[2][2]='Descrizione procedura';rows[3][2]='con continuazione';
rows[4][0]='SEZ 01-5';rows[4][1]=2;rows[4][2]='Pr-Op 01-5';rows[4][3]=0;
rows[5][2]='Descrizione unita';rows[7][2]='Pr Op 02-5';rows[7][3]=1;rows[8][2]='Altra procedura';
rows[10][0]='SEZIONE M.Q.';rows[10][2]='PROCEDURA OPERATIVA';
rows[11][7]='Piano uno';rows[11][8]='DS 01-8';rows[11][9]=0;
rows[12][7]='Piano due';rows[12][8]='DS01-8';rows[12][9]=1;
rows[13][13]='Modulo elettronico';rows[13][14]='M02-6';rows[13][15]='elettronico';
rows[14][10]='Istruzione';rows[14][11]='IL01-7';rows[14][12]=0;
rows[15][11]='IL02-7';rows[15][12]=0;
rows[16][13]='Modulo elettronico';rows[16][14]='M02-6';rows[16][15]='elettronico';
const sheet=XLSX.utils.aoa_to_sheet(rows);sheet['!merges']=[{s:{r:5,c:2},e:{r:6,c:3}},{s:{r:4,c:0},e:{r:5,c:0}}];
const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'struttura');const file=path.join(dir,'varianti.xlsx');XLSX.writeFile(book,file);
const sample=parser.inspectQualityWorkbook(file),find=code=>sample.items.find(v=>v.code===code);
assert.equal(find('PROP01-4').title,'Descrizione procedura con continuazione');assert.equal(find('SEZ01-4').title,'Descrizione sezione su più righe');assert.equal(find('PROP01-5').title,'Descrizione unita');assert.equal(find('PROP01-5').edition,'0');assert(find('SEZ01-5').title.startsWith('Denominazione da completare'));
assert.equal(sample.items.filter(v=>v.code==='DS01-8').length,2);assert.equal(sample.items.filter(v=>v.code==='M02-6').length,1);assert.equal(find('M02-6').edition,'elettronico');assert.equal(find('IL01-7').edition,'0');assert(find('IL02-7').notes.includes('Denominazione assente'));assert.equal(sample.warnings.length,2);
sheet['P17']={t:'s',v:'9'};XLSX.writeFile(book,file);assert.throws(()=>parser.inspectQualityWorkbook(file),/Edizioni discordanti/);
const actual=parser.inspectQualityWorkbook(parser.certificationWorkbook);
assert.equal(actual.items.length,190);assert.deepEqual(actual.counts,{'Manuale e rischi':2,'Sezione MQ':5,'Procedura Operativa':10,'Flussi di processo':2,'Istruzione di Lavoro':100,'Modulo di Registrazione':53,'Documento di Sistema':18});assert.equal(actual.warnings.length,17);
const descriptions={
 'SEZ01-4':"SISTEMA PER LA GESTIONE DELLA QUALITA'",'SEZ01-5':"RESPONSABILITA' DELLA DIREZIONE",'SEZ01-6':'GESTIONE DELLE RISORSE','SEZ01-7':'REALIZZAZIONE DEL PRODOTTO','SEZ01-8':'MISURAZIONI, ANALISI E MIGLIORAMENTO',
 'PROP01-4':'CONTROLLO DELLA DOCUMENTAZIONE E DELLE REG.','PROP01-6':'COMPETENZA, CONSAPEVOLEZZA E ADDESTRAMENTO','PROP01-7':'REVISIONE DEI TERMINI CONTRATTUALI E LANCIO COMMESSE','PROP02-7':'DISPOSITIVI DI MONITORAGGIO E MISURAZIONE E MANUTENZIONE','PROP03-7':'CONTROLLO DELLA PROGETTAZIONE E SVILUPPO','PROP04-7':"APPROVVIGIONAMENTO E INFORMAZIONI D'ACQUISTO",'PROP01-8':'VERIFICHE ISPETTIVE INTERNE','PROP02-8':'MONITORAGGIO E MISURAZIONE','PROP03-8':'CONTROLLO DEI PRODOTTI NON CONFORMI','PROP04-8':'AZIONI CORRETTIVE E PREVENTIVE'
};
for(const [code,title] of Object.entries(descriptions))assert.equal(actual.items.find(v=>v.code===code)?.title,title,code);
assert.equal(actual.items.find(v=>v.code==='M08-7').edition,'2');assert.equal(actual.items.filter(v=>v.code==='DS01-8').length,9);assert(actual.items.every(v=>!v.date&&!v.issuedBy&&!v.approvedBy));
fs.writeFileSync(path.join(dir,'real-workbook-report.json'),JSON.stringify(actual,null,2));
console.log('OK: all PrOp spellings, multiline and merged descriptions, missing titles, zero/electronic editions, duplicate/conflicting rows; 190 real documents and all 15 PrOp/SEZ descriptions verified.');
