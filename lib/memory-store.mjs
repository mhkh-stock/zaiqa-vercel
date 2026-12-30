// In-memory store with the exact interface of lib/store-pg.mjs (tests,
// import dry-runs). Not used in production. Mirrors the pg store's load
// guards: list() capped (default 1000 / max 5000) unless {all:true}.
export function createMemoryStore(seed={}){
  const data={}; const seq={};
  for(const [t,rows] of Object.entries(seed)){ data[t]=rows.map(r=>({...r})); seq[t]=Math.max(0,...rows.map(r=>r.id||0)); }
  const table=(t)=>data[t]||(data[t]=[]);
  const match=(r,where)=>Object.entries(where||{}).every(([k,v])=>{
    if(v&&typeof v==='object'&&'gte' in v) return Number(r[k])>=v.gte;
    if(v&&typeof v==='object'&&'notIn' in v) return !v.notIn.includes(r[k]);
    if(v===null) return r[k]===null||r[k]===undefined;
    return String(r[k])===String(v)||r[k]===v;
  });
  const cap=(rows,opts={})=>{
    let out=rows;
    const off=Math.floor(Number(opts.offset));
    if(Number.isFinite(off)&&off>0) out=out.slice(off);
    if(opts.all) return out;
    let lim=Number(opts.limit);
    if(!Number.isFinite(lim)||lim<=0) lim=1000;
    return out.slice(0,Math.min(Math.floor(lim),5000));
  };
  const sortRows=(rows,opts={})=>{
    const desc=String(opts.order||'').includes('DESC');
    const col=(/^([a-z_][a-z0-9_]*)/i.exec(String(opts.order||''))||[])[1];
    return rows.sort((a,b)=>{
      const x=col?a[col]:a.id, y=col?b[col]:b.id;
      const c=(typeof x==='number'&&typeof y==='number')?x-y:String(x??'').localeCompare(String(y??''));
      return desc?-c:c;
    });
  };
  const store={ _data:data,
    async list(t,where={},opts={}){ return cap(sortRows(table(t).filter(r=>match(r,where)).map(r=>({...r})),opts),opts); },
    async listIn(t,column,values,opts={}){
      const vals=new Set((values||[]).filter(v=>v!==null&&v!==undefined).map(String));
      if(!vals.size) return [];
      const rows=table(t).filter(r=>vals.has(String(r[column]))&&match(r,opts.where||{})).map(r=>({...r}));
      return cap(sortRows(rows,opts),{limit:opts.limit??5000,all:opts.all});
    },
    async count(t,where={}){ return table(t).filter(r=>match(r,where)).length; },
    async listLower(t,column,value,limit=10){
      const v=String(value??'').toLowerCase();
      return table(t).filter(r=>String(r[column]??'').toLowerCase()===v)
        .map(r=>({...r})).slice(0,Math.min(Math.max(1,Math.floor(Number(limit))||10),100));
    },
    async get(t,id){ const r=table(t).find(x=>Number(x.id)===Number(id)); return r?{...r}:null; },
    async getForUpdate(t,id){ return store.get(t,id); },
    async find(t,where){ const rows=await store.list(t,where,{limit:1}); return rows[0]||null; },
    async insert(t,row){ seq[t]=(seq[t]||0)+1; const r={id:seq[t],created_at:new Date().toISOString(),...row}; if(row.id){r.id=row.id;seq[t]=Math.max(seq[t],row.id);} table(t).push(r); return {...r}; },
    async updateWhere(t,id,patch,extra={}){ const r=table(t).find(x=>Number(x.id)===Number(id)); if(!r||!match(r,extra)) return null; Object.assign(r,patch); return {...r}; },
    async update(t,id,patch){ return store.updateWhere(t,id,patch,{}); },
    async updateAll(t,where,patch){ if(!where||!Object.keys(where).length) throw new Error('updateAll without a filter refused for '+t);
      let n=0; for(const r of table(t)) if(match(r,where)){ Object.assign(r,patch); n++; } return n; },
    async remove(t,id){ const i=table(t).findIndex(x=>Number(x.id)===Number(id)); if(i<0)return false; table(t).splice(i,1); return true; },
    async removeWhere(t,where){ if(!where||!Object.keys(where).length) throw new Error('removeWhere without a filter refused for '+t);
      const before=table(t).length; data[t]=table(t).filter(r=>!match(r,where)); return before-data[t].length; },
    // Snapshot/rollback so multi-write flows behave like the pg store.
    async transaction(fn){
      const dataSnap=structuredClone(data), seqSnap={...seq};
      try{ return await fn(store); }
      catch(e){
        for(const k of Object.keys(data)) delete data[k];
        Object.assign(data,dataSnap);
        for(const k of Object.keys(seq)) delete seq[k];
        Object.assign(seq,seqSnap);
        throw e;
      }
    },
    async decrementStock(id,qty){ const r=table('products').find(x=>Number(x.id)===Number(id)); if(!r||Number(r.stock)<qty) return null; r.stock=Number(r.stock)-qty; return {...r}; },
    async incrementStock(id,qty){ const r=table('products').find(x=>Number(x.id)===Number(id)); if(!r) return null; r.stock=Number(r.stock)+qty; return {...r}; },
    async throttleCount(kind,hash,since){ return table('throttle_events').filter(x=>x.kind===kind&&x.ip_hash===hash&&x.created_at>since).length; },
    async throttleRecord(kind,hash,at){ table('throttle_events').push({id:table('throttle_events').length+1,kind,ip_hash:hash,created_at:at}); },
    async throttlePrune(before){ data.throttle_events=table('throttle_events').filter(x=>x.created_at>before); },
  };
  return store;
}
