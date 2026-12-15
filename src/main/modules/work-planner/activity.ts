export type Activity = {id:string;projectId:string;kind:string;at:string};
export const isUpdate = (e:Activity) => ["git","update","edit"].includes(e.kind);
export function projectUpdateCounts(events:readonly Activity[]) {
    const counts=new Map<string,number>();
    for(const e of events)if(isUpdate(e))counts.set(e.projectId,(counts.get(e.projectId)||0)+1);
    return counts;
}
/** Count recorded work, not archive imports or project creation. Dates are Rome civil months. */
export function monthlyUpdates(events:readonly Activity[],ids:ReadonlySet<string>,aypiOnly=false) {
    const month=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome",year:"numeric",month:"2-digit"});
    const grouped=new Map<string,[number,number]>();
    for(const e of events){
        if(!isUpdate(e)||!ids.has(e.projectId)||(aypiOnly&&e.projectId!=="aypi-git"))continue;
        const key=month.format(new Date(e.at)),counts=grouped.get(key)||[0,0];
        counts[aypiOnly?(e.kind==="git"?0:1):(e.projectId==="aypi-git"?0:1)]++;
        grouped.set(key,counts);
    }
    const known=[...grouped.keys()].sort(),labels:string[]=[];
    if(known.length){
        const index=(s:string)=>Number(s.slice(0,4))*12+Number(s.slice(5,7))-1;
        for(let i=index(known[0]);i<=index(known[known.length-1]);i++)labels.push(`${Math.floor(i/12)}-${String(i%12+1).padStart(2,"0")}`);
    }
    return {labels,series:[0,1].map(i=>labels.map(m=>grouped.get(m)?.[i]||0))};
}
