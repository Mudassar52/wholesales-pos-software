// In-memory regression fixture only. Compare complete per-invoice allocations
// against the compiled v21 statement module copied beside the current build.
import {statement} from '../dist/modules/shops/statement.js';
import assert from 'node:assert/strict';
const {statement:previous}=await import(process.env.V21_STATEMENT);
const createdAt=i=>new Date(Date.UTC(2026,0,1,0,0,i));
const row=(i,amount,relatedEntryId)=>({id:String(i),shopId:'s',type:amount>0?'udhar':'payment',
  date:createdAt(0),createdAt:createdAt(i),udharAmt:amount,advance:0,relatedEntryId});
const empty={findMany:async()=>[]};
for (const n of [2,5000]){
 const data=Array.from({length:n},(_,i)=>row(i,10.25));
 data.push(row(n,-14.25,String(n-1)),row(n+1,-2.75,'missing'));
 for(let i=0;i<n-2;i++)data.push(row(i+n+2,-10.25));
 const tx={order:empty,udharEntry:{findMany:async()=>data},customerFund:empty,salesReturn:empty};
 const old=await previous(tx,'tenant','s');
 const updated=await statement(tx,'tenant','s');
 assert.deepEqual(updated,old);
 assert.equal(updated.sales.balance,350);
 console.log('PASS linked payments, excess, missing reference and FIFO',n,'bills');
}
