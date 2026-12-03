/** Uses the same home dialog and palette as Postazioni and Backups. */
export function setupMoldNotifications(){
 const ipc=require('electron').ipcRenderer,host=document.querySelector('.top-actions');if(!host)return;
 const escape=(value:any)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
 const button=document.createElement('button');button.id='moldNotifications';button.className='nav-item active';button.hidden=true;host.prepend(button);
 const dialog=document.createElement('dialog');dialog.id='moldNotificationDialog';dialog.className='workstation-dialog backups-dialog';dialog.setAttribute('aria-labelledby','moldAlertsTitle');
 dialog.innerHTML='<header><div><div class="eyebrow">AYPI · OFFICINA STAMPI</div><h2 id="moldAlertsTitle">Lavorazioni da eseguire</h2></div><button data-close aria-label="Chiudi">×</button></header><div class="backup-body" data-alerts></div><p data-error role="alert"></p><footer><button data-refresh>Aggiorna</button><button data-open>Apri Gestione Stampi</button><button data-close>Chiudi</button></footer>';document.body.append(dialog);
 function render(data:any){const items=data.items||[];button.hidden=!items.length;button.textContent='Stampi · '+items.length;button.title=items.length+' richieste aperte per questa postazione';
  dialog.querySelector('[data-error]')!.textContent=data.stale?data.error||'Notifiche non aggiornate.':'';
  dialog.querySelector('[data-alerts]')!.innerHTML=items.map((r:any)=>`<article><h3>${escape(r.parentCode?r.parentCode+' / '+r.code:r.code)} · ${escape(({modification:'Modifica',rework:'Ripasso / rilavorazione',reconstruction:'Ricostruzione','legacy-flags':'Segnalazioni da attribuire'})[r.type]||r.type)}</h3><p>${r.priority?'<strong>Priorità '+escape(r.priority)+'</strong> · ':''}${r.status==='in_progress'?'In lavorazione':'Aperta'} · ${escape(r.createdBy)}</p><p>${escape(r.notes)}</p>${r.solicits.length?`<p><strong>${r.solicits.length} solleciti</strong> · ultimo: ${escape(r.solicits[0].actor)} · ${escape(new Date(r.solicits[0].at).toLocaleString('it-IT'))}</p>`:''}</article>`).join('')||'<p>Nessuna richiesta aperta per questa postazione.</p>';
 }
 const refresh=async()=>{try{const result=await ipc.invoke('mold-alerts');if(result.ok)render(result);else dialog.querySelector('[data-error]')!.textContent=result.error||'Notifiche non disponibili.';}catch{dialog.querySelector('[data-error]')!.textContent='Notifiche non disponibili in questa sessione.';}};
 ipc.on('mold-notifications',(_e:any,data:any)=>render(data));button.onclick=()=>{dialog.showModal();void refresh();};
 dialog.querySelectorAll<HTMLButtonElement>('[data-close]').forEach(b=>b.onclick=()=>dialog.close());dialog.querySelector<HTMLButtonElement>('[data-refresh]')!.onclick=()=>void refresh();
 dialog.querySelector<HTMLButtonElement>('[data-open]')!.onclick=async()=>{const result=await ipc.invoke('mold-management-open');if(result.ok)dialog.close();else dialog.querySelector('[data-error]')!.textContent=result.error||'Modulo non disponibile.';};
 void refresh();
}
