// Inspect the Git index, never print credential values or file contents.
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const root=execFileSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'}).trim();
const git=(args,options={})=>execFileSync('git',args,{cwd:root,maxBuffer:128*1024*1024,...options});
const ignored=git(['ls-files','-ci','--exclude-standard','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
const entries=git(['ls-files','--stage','-z'],{encoding:'utf8'}).split('\0').filter(Boolean).map(entry=>{
    const tab=entry.indexOf('\t'),[mode,hash,stage]=entry.slice(0,tab).split(' ');
    return {mode,hash,stage,file:entry.slice(tab+1)};
});
const textFile=file=>/\.(?:[cm]?js|jsx|tsx?|json|jsonc|ya?ml|md|txt|ini|conf|config|toml|properties|ps1|html|xml|sh)$/i.test(file)||path.basename(file).startsWith('.env');
const candidates=entries.filter(entry=>entry.stage==='0'&&entry.mode!=='160000'&&textFile(entry.file));
const rules=[
    ['private-key',/-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/],
    ['github-token',/\b(?:gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/],
    ['aws-access-key',/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
    ['telegram-bot-token',/\b\d{8,12}:[A-Za-z0-9_-]{30,}\b/],
    ['slack-token',/\bxox[baprs]-[A-Za-z0-9-]{20,}\b/],
    ['database-url-password',/\b(?:postgres(?:ql)?|mysql|mssql):\/\/[^\s:'"/]+:[^\s@'"/]+@/i],
];
const findings=ignored.map(file=>({file,kind:'private-or-ignored-file'}));
for(const entry of entries.filter(entry=>entry.stage!=='0'))findings.push({file:entry.file,kind:'unmerged-index'});
if(candidates.length){
    const batch=git(['cat-file','--batch'],{input:candidates.map(entry=>entry.hash).join('\n')+'\n'});
    let offset=0;
    for(const entry of candidates){
        const end=batch.indexOf(10,offset),header=batch.subarray(offset,end).toString('utf8').split(' '),size=Number(header[2]);
        if(header[1]!=='blob'||!Number.isSafeInteger(size))throw Error('Impossibile leggere il file indicizzato: '+entry.file);
        const data=batch.subarray(end+1,end+1+size);offset=end+1+size+1;
        if(data.includes(0))continue;
        const lines=data.toString('utf8').split(/\r?\n/);
        for(let index=0;index<lines.length;index++)for(const [kind,rule]of rules)if(rule.test(lines[index]))findings.push({file:entry.file,line:index+1,kind});
    }
}
if(findings.length){
    console.error('Pubblicazione bloccata: file privati o possibili credenziali nell’indice Git.');
    for(const item of findings)console.error(`${item.file}${item.line?':'+item.line:''}: ${item.kind}`);
    process.exitCode=1;
}else console.log(`OK: ${entries.length} file indicizzati, nessun file escluso ancora tracciato e nessuna credenziale riconosciuta dai controlli automatici.`);
