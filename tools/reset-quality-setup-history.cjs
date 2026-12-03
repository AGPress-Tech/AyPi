// Explicit maintenance command; the running backend performs the transaction and recovery copy.
const fs=require('node:fs'),path=require('node:path');
const args=process.argv.slice(2),index=args.indexOf('--url');
if(index<0||!args[index+1]){console.error('Uso: node tools/reset-quality-setup-history.cjs --url http://server:3000 [--apply]');process.exit(1);}
const base=new URL('/api/quality-documents',args[index+1]).href;
const headers={'content-type':'application/json','x-aypi-quality-admin-password':process.env.AYPI_WORKSTATIONS_ADMIN_PASSWORD||'AGPress','x-aypi-actor':'Manutenzione AyPi'};
async function request(suffix='',options={}){
    const response=await fetch(base+suffix,{...options,headers,signal:AbortSignal.timeout(60000)});
    if(response.status===404&&suffix==='/history/reset-setup')throw Error('Il backend in esecuzione non supporta ancora la pulizia. Aggiornarlo prima di eseguire questo comando. Nessuna pulizia eseguita.');
    const data=await response.json();if(!response.ok)throw Error(data.error||data.message||`HTTP ${response.status}`);return data;
}
(async()=>{
    const {items}=await request();let revisions=0;
    for(let start=0;start<items.length;start+=6){const histories=await Promise.all(items.slice(start,start+6).map(item=>request('/history/'+encodeURIComponent(item.id))));revisions+=histories.reduce((sum,value)=>sum+value.items.length,0);}
    console.log(JSON.stringify({server:new URL(base).origin,documents:items.length,historyEntries:revisions,apply:args.includes('--apply')}));
    if(!args.includes('--apply'))return;
    const result=await request('/history/reset-setup',{method:'POST',body:JSON.stringify({confirmation:'AZZERA STORICO MODULISTICA'})});
    const remaining=await Promise.all(items.map(item=>request('/history/'+encodeURIComponent(item.id))));
    if(!result.alreadyApplied&&remaining.some(value=>value.items.length!==1||value.items[0].action!=='baseline'||value.items[0].version!==0))throw Error('Verifica del punto zero non riuscita: consultare la copia di sicurezza indicata dal backend.');
    const folder=path.resolve('.tmp-quality-history-reset');fs.mkdirSync(folder,{recursive:true});fs.writeFileSync(path.join(folder,'last-result.json'),JSON.stringify(result,null,2));
    console.log(JSON.stringify(result));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
