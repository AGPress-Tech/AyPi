import { TurningRecord, turningStats } from "./model";
import { AggregateMetric } from "./chart-presets";
export function buildEntitySeries(base: TurningRecord[], selected: TurningRecord[], dimension: "machine"|"customer"|"article", metric: AggregateMetric, years: number[], periods: number[], byYear = false, cumulative = false) {
    const entities=[...new Set(base.map(row=>row[dimension]))].sort((a,b)=>a.localeCompare(b,"it",{numeric:true}));
    const selectedIds=new Set(selected.map(row=>row.id));
    const index=new Map<string,TurningRecord[]>();
    const entityIndex=new Map<string,TurningRecord[]>();
    for(const row of base) {
        const key=`${row.year}|${byYear?row.year:row.month}`;
        if(!index.has(key))index.set(key,[]);index.get(key)!.push(row);
        if(selectedIds.has(row.id)) {
            const entityKey=key+"|"+row[dimension];
            if(!entityIndex.has(entityKey))entityIndex.set(entityKey,[]);entityIndex.get(entityKey)!.push(row);
        }
    }
    const values=(year:number|null,entity?:string)=>{
        let running:TurningRecord[]=[];
        return periods.map(period=>{
            const key=byYear?`${period}|${period}`:`${year}|${period}`;
            const sample=(entity===undefined?index.get(key):entityIndex.get(key+"|"+entity))||[];
            running=cumulative?[...running,...sample]:sample;
            return sample.length ? turningStats(running)[metric] as number|null : null;
        });
    };
    const series=(byYear?[null]:years).flatMap(year=>[
        {key:`${year}:total`,label:`Totale contesto${year===null?"":" · "+year}`,year,entity:null,values:values(year)},
        ...entities.map(entity=>({key:`${year}:${entity}`,label:`${entity}${year===null?"":" · "+year}`,year,entity,values:values(year,entity)})),
    ]);
    return {entities,series:series.filter(s=>s.entity===null||s.values.some(v=>v!==null))};
}
