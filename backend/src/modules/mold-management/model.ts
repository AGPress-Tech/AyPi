export const moldPhases=[['design','Progettazione'],['simulation','Simulazione'],['cam','CAM'],['center','Centro'],['lathe','Tornio'],['wire','Filo']] as const;
export const moldWorkTypes=[['construction','Costruzione'],['modification','Modifica'],['rework','Ripasso / rilavorazione'],['reconstruction','Ricostruzione']] as const;
export const moldStates=['Ottimo','Buono','Pessimo','Inutilizzabile'];
export const moldPriorities=['Alta','Media','Bassa'];
export const moldMachines=['SEO36','SEO2L','SEO4','SOV2','CVE36','Tipo 1','Tipo 2','Tipo 3','Tipo 4'];
export const moldComponentTypes=['Punzone','Slitta','Estrattore','Tassello','Attrezzatura PM','Componente speciale'];
export const moldFields=[
 ['title','Denominazione','text'],['customer','Cliente','text'],['location','Ubicazione','text'],['material','Materiale','text'],
 ['rawWeight','Peso grezzo','text'],['rawSize','Dimensione grezzo','text'],['finishedWeight','Peso finito','text'],['finishedSize','Dimensione finito','text'],
 ['state','Stato','state'],['thermal','Trattamento termico','text'],['ownership','Possesso attrezzatura','text'],
 ['createdDate','Data creazione','date'],['designedDate','Data progettazione','date'],['designedBy','Esecutore progettazione','text'],
 ['camDate','Data CAM','date'],['camBy','Esecutore CAM','text'],['revisedDate','Data revisione','date'],['revisedBy','Esecutore revisione','text'],
 ['setupDate','Data revisione attrezzaggio','date'],['setupBy','Esecutore revisione attrezzaggio','text'],['notes','Note','textarea'],
] as const;
export const text=(value:unknown,max=10000)=>{
 if(value==null)return '';if(!['string','number'].includes(typeof value)||String(value).length>max)throw Error('Campo non valido o troppo lungo.');return String(value).trim();
};
export function validMoldDate(value:unknown){const result=text(value,10);if(result&&(!/^\d{4}-\d{2}-\d{2}$/.test(result)||!Number.isFinite(Date.parse(result))||new Date(result).toISOString().slice(0,10)!==result))throw Error('Data non valida.');return result;}
export function moldEntityData(value:any={}){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Dati della scheda non validi.');
 const next:any={};for(const [key,,type]of moldFields)if(Object.prototype.hasOwnProperty.call(value,key))next[key]=type==='date'?validMoldDate(value[key]):text(value[key]);
 if(Object.prototype.hasOwnProperty.call(value,'componentType'))next.componentType=text(value.componentType,100);
 if(Object.prototype.hasOwnProperty.call(value,'machines')){
  if(!value.machines||typeof value.machines!=='object'||Array.isArray(value.machines))throw Error('Macchine non valide.');next.machines={};
  for(const name of moldMachines){const state=text(value.machines[name],30);if(state&&!(name.startsWith('Tipo ')?['X']:['Ottimale','Possibile','Impossibile']).includes(state))throw Error('Compatibilità macchina non valida.');next.machines[name]=state;}
 }
 return next;
}
export function moldHours(value:unknown):number|null{
 if(value==null||value==='')return null;const number=typeof value==='number'?value:Number(String(value).replace(',','.'));
 if(!Number.isFinite(number)||number<0||number>100000)throw Error('Inserire ore valide e non negative.');return number;
}
export const todayInRome=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());
export const moldConclusionDate=(date:string,at?:string)=>date||(at?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date(at)):'');
