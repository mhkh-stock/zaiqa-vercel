// Generic parameterised Postgres store over whitelisted tables/columns
// (lib/schema.mjs). query(text,params) -> {rows} (pg Pool / pg-mem).
// Optional txRunner(fn): runs fn(queryFn) inside ONE real transaction on
// ONE pooled client (lib/db.mjs supplies it in production). Without it,
// transaction() degrades to plain sequential calls (tests / dry-runs) —
// callers must not rely on rollback there.
//
// Load guards (v1.4.43): list() is capped by default so no endpoint can
// pull an unbounded table into a serverless function by accident.
//   default limit 1000, hard cap 5000, offset clamped >= 0.
// Callers that genuinely need every row for correctness (admin export,
// account-deletion cascade, referenced-upload scan) must say so
// explicitly with {all:true} — that is the audited escape hatch.
import { TABLES } from './schema.mjs';
export const LIST_DEFAULT_LIMIT = 1000;
export const LIST_MAX_LIMIT = 5000;
function cols(table){ const c=TABLES[table]; if(!c) throw new Error('unknown table '+table); return c; }
function pick(table,row){ const allowed=new Set(cols(table)); const out={}; for(const [k,v] of Object.entries(row||{})){ if(allowed.has(k)&&v!==undefined) out[k]=v; } return out; }
function norm(row){ if(!row) return row; const out={...row}; for(const [k,v] of Object.entries(out)){ if(v instanceof Date) out[k]=v.toISOString(); } return out; }
// ORDER BY is interpolated, so only whitelisted "<col> ASC|DESC" terms pass.
function safeOrder(table,order){
  const fallback=cols(table).includes('id')?'id ASC':'key ASC';
  if(!order) return fallback;
  const terms=String(order).split(',').map(s=>s.trim()).filter(Boolean);
  if(!terms.length||terms.length>3) return fallback;
  for(const t of terms){
    const m=/^([a-z_][a-z0-9_]*)(?:\s+(ASC|DESC))?$/i.exec(t);
    if(!m||!cols(table).includes(m[1])) return fallback;
  }
  return terms.join(', ');
}
// A null where-value means IS NULL; `col=$n` with a null param never
// matches in Postgres, which silently broke null-filtered queries.
function whereConds(w,params){
  return Object.keys(w).map(k=>{
    if(w[k]===null) return `${k} IS NULL`;
    params.push(w[k]); return `${k}=$${params.length}`; });
}
function limitClause(opts,params){
  if(opts.all) return '';
  let lim=Number(opts.limit);
  if(!Number.isFinite(lim)||lim<=0) lim=LIST_DEFAULT_LIMIT;
  lim=Math.min(Math.floor(lim),LIST_MAX_LIMIT);
  params.push(lim);
  return ` LIMIT $${params.length}`;
}
function offsetClause(opts,params){
  const off=Math.floor(Number(opts.offset));
  if(!Number.isFinite(off)||off<=0) return '';
  params.push(off);
  return ` OFFSET $${params.length}`;
}
export function createPgStore(query,txRunner=null){
  async function list(table,where={},opts={}){
    const w=pick(table,where); const params=[];
    const conds=whereConds(w,params);
    if(Number(opts.beforeId)>0&&cols(table).includes('id')){params.push(Number(opts.beforeId));conds.push(`id<$${params.length}`);}
    let sql=`SELECT * FROM ${table}`+(conds.length?` WHERE ${conds.join(' AND ')}`:'');
    sql+=` ORDER BY ${safeOrder(table,opts.order)}`;
    sql+=limitClause(opts,params);
    if(opts.all&&Number(opts.offset)>0) sql+=' LIMIT ALL';
    sql+=offsetClause(opts,params);
    const {rows}=await query(sql,params); return rows.map(norm);
  }
  // Batched IN lookup (kills N+1 loops over vendor ids etc.). Values are
  // chunked so placeholder counts stay sane; empty input = no query.
  async function listIn(table,column,values,opts={}){
    if(!cols(table).includes(column)) throw new Error('unknown column '+column);
    const vals=[...new Set((values||[]).filter(v=>v!==null&&v!==undefined))];
    if(!vals.length) return [];
    const out=[];
    for(let i=0;i<vals.length;i+=500){
      const chunk=vals.slice(i,i+500);
      const params=[...chunk];
      let sql=`SELECT * FROM ${table} WHERE ${column} IN (${chunk.map((_,j)=>'$'+(j+1)).join(',')})`;
      // Optional extra equality filters, e.g. {status:'active'}.
      const w=pick(table,opts.where||{});
      for(const c of whereConds(w,params)) sql+=` AND ${c}`;
      sql+=` ORDER BY ${safeOrder(table,opts.order)}`;
      sql+=limitClause({all:!!opts.all,limit:opts.limit??LIST_MAX_LIMIT},params);
      const {rows}=await query(sql,params); out.push(...rows.map(norm));
    }
    return out;
  }
  async function count(table,where={}){
    const w=pick(table,where); const params=[]; const conds=whereConds(w,params);
    const sql=`SELECT COUNT(*)::int AS c FROM ${table}`
      +(conds.length?` WHERE ${conds.join(' AND ')}`:'');
    const {rows}=await query(sql,params); return rows[0].c;
  }
  // Case-insensitive equality on one whitelisted column (payment
  // reference duplicate check) — uses the LOWER() indexes, no full scan.
  async function listLower(table,column,value,limit=10){
    if(!cols(table).includes(column)) throw new Error('unknown column '+column);
    const lim=Math.min(Math.max(1,Math.floor(Number(limit))||10),100);
    const {rows}=await query(
      `SELECT * FROM ${table} WHERE LOWER(${column})=LOWER($1) ORDER BY id ASC LIMIT $2`,
      [String(value??''),lim]);
    return rows.map(norm);
  }
  async function get(table,id){ if(!Number.isInteger(Number(id))) return null; const {rows}=await query(`SELECT * FROM ${table} WHERE id=$1`,[Number(id)]); return rows.length?norm(rows[0]):null; }
  // Row lock for use INSIDE transaction(): re-validate state that was
  // checked before the transaction so a concurrent change cannot slip
  // between check and write. Outside a transaction the lock is released
  // at statement end (harmless, just a normal read).
  async function getForUpdate(table,id){ if(!Number.isInteger(Number(id))) return null; const {rows}=await query(`SELECT * FROM ${table} WHERE id=$1 FOR UPDATE`,[Number(id)]); return rows.length?norm(rows[0]):null; }
  async function find(table,where){ const rows=await list(table,where,{limit:1}); return rows[0]||null; }
  async function insert(table,row){
    const r=pick(table,row); const keys=Object.keys(r);
    if(!keys.length) throw new Error('insert with no columns for '+table);
    const {rows}=await query(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((_,i)=>'$'+(i+1)).join(',')}) RETURNING *`,keys.map(k=>r[k]));
    return norm(rows[0]);
  }
  // Conditional update: extraWhere values may be {gte:n}/{notIn:[...]} guards.
  async function updateWhere(table,id,patch,extraWhere={}){
    const p=pick(table,patch); const keys=Object.keys(p); if(!keys.length) return get(table,id);
    const params=keys.map(k=>p[k]); const sets=keys.map((k,i)=>`${k}=$${i+1}`);
    const conds=[`id=$${params.length+1}`]; params.push(id);
    for(const [k,v] of Object.entries(extraWhere)){
      if(!cols(table).includes(k)) throw new Error('unknown column '+k);
      if(v&&typeof v==='object'&&'gte' in v){ params.push(v.gte); conds.push(`${k}>=$${params.length}`); }
      else if(v&&typeof v==='object'&&'notIn' in v){ const ph=v.notIn.map(x=>{params.push(x);return '$'+params.length;}); conds.push(`${k} NOT IN (${ph.join(',')})`); }
      else { params.push(v); conds.push(`${k}=$${params.length}`); }
    }
    const {rows}=await query(`UPDATE ${table} SET ${sets.join(',')} WHERE ${conds.join(' AND ')} RETURNING *`,params);
    return rows.length?norm(rows[0]):null;
  }
  async function update(table,id,patch){ return updateWhere(table,id,patch,{}); }
  async function remove(table,id){ const {rows}=await query(`DELETE FROM ${table} WHERE id=$1 RETURNING id`,[id]); return rows.length>0; }
  async function removeWhere(table,where){ const w=pick(table,where); const keys=Object.keys(w);
    // Never let an empty/mistyped filter become DELETE FROM table.
    if(!keys.length) throw new Error('removeWhere without a filter refused for '+table);
    const params=[]; const conds=whereConds(w,params);
    const {rows}=await query(`DELETE FROM ${table} WHERE ${conds.join(' AND ')} RETURNING id`,params); return rows.length; }
  // Bulk conditional update in ONE statement (mark-all-read etc.).
  // Empty filter refused, same as removeWhere.
  async function updateAll(table,where,patch){
    const w=pick(table,where), p2=pick(table,patch);
    const wkeys=Object.keys(w), pkeys=Object.keys(p2);
    if(!wkeys.length) throw new Error('updateAll without a filter refused for '+table);
    if(!pkeys.length) return 0;
    const params=pkeys.map(k=>p2[k]);
    const sets=pkeys.map((k,i)=>`${k}=$${i+1}`);
    const conds=whereConds(w,params);
    const {rows}=await query(`UPDATE ${table} SET ${sets.join(',')} WHERE ${conds.join(' AND ')} RETURNING ${cols(table).includes('id')?'id':'key'}`,params);
    return rows.length;
  }
  const store={ list,listIn,count,listLower,get,getForUpdate,find,insert,update,updateWhere,updateAll,remove,removeWhere,
    async transaction(fn){
      if(txRunner) return txRunner((q)=>fn(createPgStore(q,txRunner)));
      return fn(store);
    },
    async decrementStock(id,qty){ const {rows}=await query('UPDATE products SET stock=stock-CAST($2 AS INTEGER) WHERE id=$1 AND stock>=CAST($3 AS INTEGER) RETURNING *',[id,qty,qty]); return rows.length?norm(rows[0]):null; },
    async incrementStock(id,qty){ const {rows}=await query('UPDATE products SET stock=stock+CAST($2 AS INTEGER) WHERE id=$1 RETURNING *',[id,qty]); return rows.length?norm(rows[0]):null; },
    async throttleCount(kind,hash,sinceMs){ const {rows}=await query('SELECT COUNT(*)::int AS c FROM throttle_events WHERE kind=$1 AND ip_hash=$2 AND created_at>$3',[kind,hash,sinceMs]); return rows[0].c; },
    async throttleRecord(kind,hash,nowMs){ await query('INSERT INTO throttle_events(kind,ip_hash,created_at) VALUES($1,$2,$3)',[kind,hash,nowMs]); },
    async throttlePrune(beforeMs){ await query('DELETE FROM throttle_events WHERE created_at<=$1',[beforeMs]); },
  };
  return store;
}
