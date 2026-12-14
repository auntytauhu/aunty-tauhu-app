/* ============ EXPENSES (Belanja) — owner only ============
   Purchases from your usual shops (their usual items remember the last price),
   site rental (tapak niaga) and booth fees, and other costs. Totals by month / year,
   by category and by shop. Staff pay from Payroll is shown alongside (not typed twice).
   Tables (owner only): exp_shops, exp_entries  (see supabase/expenses.sql) */
const EXP_COLL={expShops:"exp_shops",expEntries:"exp_entries"};
const expEmpty=()=>({expShops:[],expEntries:[]});
const EXP_CATS=[
  {id:"ingr",l:"Ingredients",g:"buy"},{id:"pack",l:"Packaging",g:"buy"},{id:"supp",l:"Kitchen supplies",g:"buy"},
  {id:"site",l:"Site rental (tapak)",g:"rent"},{id:"booth",l:"Booth fee",g:"rent"},
  {id:"deliv",l:"Delivery & transport",g:"other"},{id:"util",l:"Utilities & phone",g:"other"},{id:"equip",l:"Equipment & repair",g:"other"},
  {id:"mkt",l:"Marketing",g:"other"},{id:"other",l:"Other",g:"other"}];
const EXP_CAT=Object.fromEntries(EXP_CATS.map(c=>[c.id,c]));
const EXP_MODE={buy:"Purchase",rent:"Tapak / booth fee",other:"Other expense"};
const expShop=id=>(DB.expShops||[]).find(s=>s.id===id);
const expAmt=e=>e.lines&&e.lines.length?e.lines.reduce((a,l)=>a+Math.round((l.qty||0)*(l.price||0)),0):(e.amt||0);
const expWho=e=>e.mode==="buy"?(expShop(e.shopId)?.name||e.shopName||"Shop"):e.place||e.payee||EXP_CAT[e.cat]?.l||"Expense";
const qtyN=v=>{const n=parseFloat(String(v??"").replace(",","."));return isFinite(n)&&n>0?Math.round(n*1000)/1000:0;};
function expRange(){const t=today(),y=+t.slice(0,4),m=t.slice(0,7),p=ui.expP||"month";
  if(p==="month")return[m+"-01",t,monTxt(m)];
  if(p==="last"){const lm=monShift(m,-1);return[lm+"-01",lm+"-31",monTxt(lm)];}
  const yy=p==="year"?y:p==="lastyear"?y-1:+p;return[`${yy}-01-01`,`${yy}-12-31`,`Year ${yy}`];}
/* staff pay from Payroll for slips whose month is inside the range (gross + employer) */
function expPayroll(a,b){if(typeof payCalc!=="function")return 0;let t=0;
  (DB.paySlips||[]).forEach(sl=>{const d=sl.month+"-01";if(d<a.slice(0,8)+"01"||d>b)return;const st=payStaffOf(sl.staffId);if(st)t+=payCalc(st,sl.month,sl).cost;});return t;}
function expSum(a,b){const L=(DB.expEntries||[]).filter(e=>e.date>=a&&e.date<=b),byCat={},byShop={},byMon={};let tot=0;
  L.forEach(e=>{const v=expAmt(e);tot+=v;byCat[e.cat]=(byCat[e.cat]||0)+v;const w=expWho(e);byShop[w]=(byShop[w]||0)+v;const mo=e.date.slice(0,7);byMon[mo]=(byMon[mo]||0)+v;});
  return{L,tot,byCat,byShop,byMon,pay:expPayroll(a,b)};}

/* ---------- page ---------- */
function expView(){if(!API.isOwner())return`<div class="card empty">Owner only.</div>`;
  if(DB.expMissing)return`<div class="note">Expense tables are not set up yet. Ask Claude to run supabase/expenses.sql.</div>`;
  const[a,b,label]=expRange(),R=expSum(a,b),y=today().slice(0,4),Y=expSum(`${y}-01-01`,`${y}-12-31`),p=ui.expP||"month";
  const bar=(l,v,max,extra)=>`<div style="margin:7px 0"><div class="row between"><span>${l}</span><b>${RM(v)}</b></div><div style="height:6px;background:var(--b100);border-radius:3px;margin-top:3px"><div style="height:6px;width:${max?Math.max(2,Math.round(v/max*100)):0}%;background:${extra||"var(--brown)"};border-radius:3px"></div></div></div>`;
  const cats=Object.entries(R.byCat).sort((x,z)=>z[1]-x[1]),cmax=Math.max(1,...cats.map(c=>c[1]),R.pay);
  const shops=Object.entries(R.byShop).sort((x,z)=>z[1]-x[1]).slice(0,8),smax=Math.max(1,...shops.map(s=>s[1]));
  const yr=p!=="month"&&p!=="last";
  const mons=yr?Array.from({length:12},(_,i)=>`${a.slice(0,4)}-${String(i+1).padStart(2,"0")}`):[],mmax=Math.max(1,...mons.map(m=>R.byMon[m]||0));
  const S=(DB.expShops||[]).slice().sort((x,z)=>x.name.localeCompare(z.name));
  const L=R.L.slice().sort((x,z)=>z.date.localeCompare(x.date)||(z.at||0)-(x.at||0));
  return`<div class="chips">${[["month","This month"],["last","Last month"],["year","This year"],["lastyear","Last year"]].map(([k,l])=>`<button class="chip ${p===k?"on":""}" data-a="expP" data-id="${k}">${l}</button>`).join("")}</div>
  <div class="grid2" style="margin:10px 0 12px"><div class="stat hl"><div class="l">Spent · ${esc(label)}</div><div class="v">${RM(R.tot)}</div><div class="s">${R.L.length} record${R.L.length===1?"":"s"}${R.pay?` · + staff pay ${RM(R.pay)}`:""}</div></div>
   <div class="stat"><div class="l">Spent in ${y} so far</div><div class="v">${RM(Y.tot)}</div><div class="s">${Y.pay?`+ staff pay ${RM(Y.pay)} = ${RM(Y.tot+Y.pay)}`:"Purchases, tapak, booth & others"}</div></div></div>
  <div class="grid3" style="margin-bottom:14px"><button class="btn" data-a="expNew" data-id="buy">+ Purchase</button><button class="btn sec" data-a="expNew" data-id="rent">+ Tapak / booth</button><button class="btn sec" data-a="expNew" data-id="other">+ Other</button></div>
  ${R.tot||R.pay?`<div class="card"><b>By category</b>${cats.map(([k,v])=>bar(esc(EXP_CAT[k]?.l||k),v,cmax)).join("")}${R.pay?bar(`Staff pay <span class="muted">(from Payroll)</span>`,R.pay,cmax,"var(--navy)"):""}</div>`:""}
  ${yr&&R.tot?`<div class="card"><b>By month</b>${mons.map(m=>bar(MON[+m.slice(5)-1].slice(0,3),R.byMon[m]||0,mmax)).join("")}</div>`:""}
  ${shops.length?`<div class="card"><b>By shop / place</b>${shops.map(([k,v])=>bar(esc(k),v,smax)).join("")}</div>`:""}
  ${R.L.length?`<button class="btn ghost block" style="margin-bottom:12px" data-a="expPdf">Download ${esc(label)} expenses (PDF)</button>`:""}
  <div class="lhead"><h3>Records · ${esc(label)}</h3><span>${L.length}</span></div>
  ${L.length?`<div class="card list">${L.slice(0,ui.expMore?9999:40).map(e=>`<button class="item" data-a="expEdit" data-id="${e.id}"><div class="grow"><b>${esc(expWho(e))}</b> <span class="badge b-sand">${esc(EXP_CAT[e.cat]?.l||"")}</span>
     <div class="muted">${dayName(e.date).slice(0,3)}, ${fmtD(e.date)}${e.lines&&e.lines.length?` · ${esc(e.lines.map(l=>`${l.qty}${l.unit?" "+l.unit:""} ${l.name}`).join(", "))}`:""}${e.from?` · for ${fmtDs(e.from)}${e.to&&e.to!==e.from?` - ${fmtDs(e.to)}`:""}`:""}${e.note?` · ${esc(e.note)}`:""}</div></div><b>${RM(expAmt(e))}</b></button>`).join("")}</div>
     ${L.length>40&&!ui.expMore?`<button class="btn ghost block" data-a="expMore">Show all ${L.length}</button>`:""}`
   :`<div class="card empty">Nothing recorded for ${esc(label)}. Tap <b>+ Purchase</b> after you shop, or <b>+ Tapak / booth</b> when you pay rent.</div>`}
  <div class="lhead" style="margin-top:18px"><h3>Your shops</h3><span>${S.length}</span></div>
  ${S.length?`<div class="card list">${S.map(s=>`<button class="item" data-a="expShop" data-id="${s.id}"><div class="grow"><b>${esc(s.name)}</b><div class="muted">${(s.items||[]).length} usual item${(s.items||[]).length===1?"":"s"}${s.cat?` · ${esc(EXP_CAT[s.cat]?.l||"")}`:""}</div></div><b>${RM(Y.byShop[s.name]||0)}</b></button>`).join("")}</div><div class="muted" style="margin-top:4px">Amount = spent in ${y}.</div>`
   :`<div class="card empty" style="padding:14px">Your shops are saved the first time you record a purchase. Their usual items remember the last price.</div>`}
  <button class="btn ghost block" style="margin-top:8px" data-a="expShop" data-id="">+ Add shop</button>`;}

/* ---------- sheets ---------- */
function expSheet(s,err){if(!API.isOwner())return"";if(s.type==="expShop")return expShopSheet(s,err);return expEntrySheet(s,err);}
function expEntrySheet(s,err){const e0=s.id?(DB.expEntries||[]).find(x=>x.id===s.id):null,e=s.draft||e0||{mode:s.mode||"buy",date:today(),shopId:s.shopId||"",lines:[]},mode=e.mode;
  const cats=EXP_CATS.filter(c=>c.g===mode),m2=v=>v?s2d(v):"";
  const head=`<h2>${e0?"Edit":"Add"} ${EXP_MODE[mode].toLowerCase()}</h2>${err}`;
  if(mode==="buy"){const S=(DB.expShops||[]).slice().sort((x,z)=>x.name.localeCompare(z.name)),sh=expShop(e.shopId);
    /* rows: lines already on this record, then the shop's usual items not on it, then 2 blank rows */
    const have=new Set((e.lines||[]).map(l=>l.name.toLowerCase()));
    const rows=[...(e.lines||[]).map(l=>({...l})),...((sh&&sh.items)||[]).filter(i=>!have.has(i.name.toLowerCase())).map(i=>({name:i.name,unit:i.unit||"",price:i.price||0,qty:0})),{name:"",unit:"",price:0,qty:0},{name:"",unit:"",price:0,qty:0}];
    return`${head}
    <div class="grid2"><div class="field"><label>Date</label><input id="exD" type="date" value="${esc(e.date)}"></div>
     <div class="field"><label>Category</label><select id="exC">${cats.map(c=>`<option value="${c.id}" ${(e.cat||sh?.cat||"ingr")===c.id?"selected":""}>${c.l}</option>`).join("")}</select></div></div>
    <div class="field"><label>Shop</label><select id="exS"><option value="">— New shop —</option>${S.map(x=>`<option value="${x.id}" ${e.shopId===x.id?"selected":""}>${esc(x.name)}</option>`).join("")}</select></div>
    <div class="field" id="exNewShop" ${e.shopId?'style="display:none"':""}><label>New shop name</label><input id="exSN" value="${esc(e.shopName||"")}" placeholder="e.g. Pasar Borong, Kedai Ah Seng"></div>
    <label style="font-weight:700;font-size:14px">Items</label><div class="hint" style="margin:2px 0 6px">Type the quantity for what you bought. Leave 0 to skip. Prices are remembered for next time.</div>
    <div class="row" style="gap:6px;font-size:12px;color:#6b6f78;font-weight:700"><span style="flex:2.2">Item</span><span style="flex:.9">Qty</span><span style="flex:.9">Unit</span><span style="flex:1.2">RM each</span></div>
    ${rows.map((r,i)=>`<div class="row" style="gap:6px;margin-top:6px"><input id="exLn${i}" data-exp style="flex:2.2" value="${esc(r.name)}" placeholder="Item"><input id="exLq${i}" data-exp style="flex:.9" inputmode="decimal" value="${r.qty||""}" placeholder="0"><input id="exLu${i}" style="flex:.9" value="${esc(r.unit||"")}" placeholder="kg"><input id="exLp${i}" data-exp style="flex:1.2" inputmode="decimal" value="${m2(r.price)}" placeholder="0.00"></div>`).join("")}
    <input type="hidden" id="exLc" value="${rows.length}">
    <div class="field" style="margin-top:10px"><label>…or just the total (RM)</label><input id="exA" data-exp inputmode="decimal" value="${!(e.lines||[]).length&&e.amt?s2d(e.amt):""}" placeholder="Only if you don't list items"></div>
    <div class="calc card" id="exTot" style="margin:8px 0 12px"></div>
    <div class="field"><label>Note (optional)</label><input id="exN" value="${esc(e.note||"")}"></div>
    <button class="btn block" data-a="expSave" data-id="${esc(s.id||"")}">Save</button>
    ${e0?`<button class="btn ghost block" style="margin-top:8px;color:var(--red)" data-a="expDel" data-id="${e0.id}">Delete</button>`:""}`;}
  const places=[...new Set([...(DB.booths||[]).filter(b=>b.active).map(b=>b.name),...(DB.expEntries||[]).filter(x=>x.mode==="rent"&&x.place).map(x=>x.place)])].sort();
  return`${head}
  <div class="grid2"><div class="field"><label>Category</label><select id="exC">${cats.map(c=>`<option value="${c.id}" ${(e.cat||cats[0].id)===c.id?"selected":""}>${c.l}</option>`).join("")}</select></div>
   <div class="field"><label>Date paid</label><input id="exD" type="date" value="${esc(e.date)}"></div></div>
  <div class="field"><label>${mode==="rent"?"Place / booth":"Paid to / what for"}</label><input id="exP" value="${esc(mode==="rent"?e.place||"":e.payee||"")}" ${mode==="rent"?'list="exPl"':""} placeholder="${mode==="rent"?"e.g. Bazar Ramadan Puchong, Alamanda":"e.g. TNB, gas, printing"}">${mode==="rent"?`<datalist id="exPl">${places.map(p=>`<option value="${esc(p)}">`).join("")}</datalist>`:""}</div>
  ${mode==="rent"?`<div class="grid2"><div class="field"><label>For dates (from)</label><input id="exF" type="date" value="${esc(e.from||"")}"></div><div class="field"><label>To</label><input id="exT" type="date" value="${esc(e.to||"")}"></div></div>`:""}
  <div class="field"><label>Amount (RM)</label><input id="exA" inputmode="decimal" value="${m2(e.amt)}" placeholder="e.g. 350.00"></div>
  <div class="field"><label>Note (optional)</label><input id="exN" value="${esc(e.note||"")}" placeholder="${mode==="rent"?"e.g. deposit, 1 week":""}"></div>
  <button class="btn block" data-a="expSave" data-id="${esc(s.id||"")}">Save</button>
  ${e0?`<button class="btn ghost block" style="margin-top:8px;color:var(--red)" data-a="expDel" data-id="${e0.id}">Delete</button>`:""}`;}
function expShopSheet(s,err){const sh=s.draft||(s.id?expShop(s.id):null)||{name:"",cat:"ingr",items:[]},y=today().slice(0,4);
  const rows=[...(sh.items||[]),{name:"",unit:"",price:0},{name:"",unit:"",price:0}];
  const L=s.id?(DB.expEntries||[]).filter(e=>e.shopId===s.id).sort((a,b)=>b.date.localeCompare(a.date)):[];
  return`<h2>${s.id?esc(sh.name):"Add shop"}</h2>${err}
  <div class="field"><label>Shop name</label><input id="esN" value="${esc(sh.name)}"></div>
  <div class="grid2"><div class="field"><label>Usually buy</label><select id="esC">${EXP_CATS.filter(c=>c.g==="buy").map(c=>`<option value="${c.id}" ${sh.cat===c.id?"selected":""}>${c.l}</option>`).join("")}</select></div>
   <div class="field"><label>Phone (optional)</label><input id="esP" inputmode="tel" value="${esc(sh.phone||"")}"></div></div>
  <label style="font-weight:700;font-size:14px">Usual items & last price</label>
  ${rows.map((r,i)=>`<div class="row" style="gap:6px;margin-top:6px"><input id="esIn${i}" style="flex:2.2" value="${esc(r.name)}" placeholder="Item"><input id="esIu${i}" style="flex:.9" value="${esc(r.unit||"")}" placeholder="kg"><input id="esIp${i}" style="flex:1.2" inputmode="decimal" value="${r.price?s2d(r.price):""}" placeholder="RM"></div>`).join("")}
  <input type="hidden" id="esIc" value="${rows.length}">
  <button class="btn block" style="margin-top:12px" data-a="expShopSave" data-id="${esc(s.id||"")}">Save</button>
  ${s.id?`<button class="btn sec block" style="margin-top:8px" data-a="expNew" data-id="buy:${esc(s.id)}">+ Purchase from ${esc(sh.name)}</button>
   <div class="muted" style="margin-top:10px">Spent here in ${y}: <b>${RM(L.filter(e=>e.date.startsWith(y)).reduce((a,e)=>a+expAmt(e),0))}</b> · ${L.length} purchase${L.length===1?"":"s"} in total</div>
   ${L.length?"":`<button class="btn ghost block" style="margin-top:8px;color:var(--red)" data-a="expShopDel" data-id="${esc(s.id)}">Delete shop</button>`}`:""}`;}
/* read the purchase rows */
function expReadLines(){const out=[];for(let i=0;i<(+val("exLc")||0);i++){const n=val("exLn"+i).slice(0,60),q=qtyN(val("exLq"+i)),p=toSen(val("exLp"+i)),u=val("exLu"+i).slice(0,12);
  if(n&&q)out.push({name:n,qty:q,unit:u,price:p||0});}return out;}
function expTotHtml(){const L=expReadLines(),a=toSen(val("exA"));const t=L.length?L.reduce((s,l)=>s+Math.round(l.qty*l.price),0):(a||0);
  return`${L.map(l=>`<div class="r"><span>${l.qty}${l.unit?" "+esc(l.unit):""} ${esc(l.name)}${l.price?` × ${RM(l.price)}`:""}</span><span>${RM(Math.round(l.qty*l.price))}</span></div>`).join("")}<div class="r t"><span>Total</span><span>${RM(t)}</span></div>${L.some(l=>!l.price)?`<div class="muted">Some items have no price.</div>`:""}`;}
function expInput(ev){const t=ev.target;if(!t||!t.hasAttribute)return;
  if(t.id==="exS"&&ui.sheet&&ui.sheet.type==="expEntry"){ // picked another shop: show its usual items, keep what was typed
    const sh=expShop(t.value);ui.sheet.draft={mode:"buy",date:val("exD"),cat:sh&&sh.cat?sh.cat:val("exC"),shopId:t.value,shopName:val("exSN"),lines:expReadLines(),amt:toSen(val("exA"))||0,note:val("exN")};ui.sheet.error=null;render();return;}
  if(!t.hasAttribute("data-exp"))return;const b=document.getElementById("exTot");if(b)b.innerHTML=expTotHtml();}
function expAfterRender(){if(ui.sheet&&ui.sheet.type==="expEntry"){const b=document.getElementById("exTot");if(b)b.innerHTML=expTotHtml();}}

/* ---------- PDF ---------- */
function expPdf(){const[a,b,label]=expRange(),R=expSum(a,b),pdf=new Pdf();
  pdfHead(pdf,"Expenses",label,RM(R.tot),`Generated ${new Date().toLocaleString("en-GB")} by ${API.me.name}`);
  pdf.heading("By category");pdf.table([{h:"Category",w:.7},{h:"Amount",w:.3,align:"right"}],[...Object.entries(R.byCat).sort((x,z)=>z[1]-x[1]).map(([k,v])=>[EXP_CAT[k]?.l||k,RM(v)]),...(R.pay?[["Staff pay (from Payroll, gross + employer)",RM(R.pay)]]:[])],["Total",RM(R.tot+R.pay)]);
  pdf.heading("By shop / place");pdf.table([{h:"Shop / place",w:.7},{h:"Amount",w:.3,align:"right"}],Object.entries(R.byShop).sort((x,z)=>z[1]-x[1]).map(([k,v])=>[k,RM(v)]),["Total",RM(R.tot)]);
  pdf.heading("Records");pdf.table([{h:"Date",w:.15},{h:"Shop / place",w:.22},{h:"Category",w:.18},{h:"Details",w:.31},{h:"Amount",w:.14,align:"right"}],
    R.L.slice().sort((x,z)=>x.date.localeCompare(z.date)).map(e=>[fmtDs(e.date),expWho(e),EXP_CAT[e.cat]?.l||"",[e.lines&&e.lines.length?e.lines.map(l=>`${l.qty}${l.unit?" "+l.unit:""} ${l.name}`).join(", "):"",e.from?`for ${fmtDs(e.from)}${e.to&&e.to!==e.from?" - "+fmtDs(e.to):""}`:"",e.note||""].filter(Boolean).join(" · "),RM(expAmt(e))]),["Total","","","",RM(R.tot)]);
  pdfFoot(pdf,`Expenses ${label}`);return pdf.build();}

/* ---------- clicks ---------- */
function expClick(a,id,el,s){if(!API.isOwner())return false;
  switch(a){
    case"expP":ui.expP=id;ui.expMore=false;return;
    case"expMore":ui.expMore=true;return;
    case"expNew":{const[mode,shopId]=String(id).split(":");const sh=shopId&&expShop(shopId);ui.sheet={type:"expEntry",mode,shopId:shopId||"",draft:sh?{mode,date:today(),shopId,cat:sh.cat,lines:[]}:null};return;}
    case"expEdit":{const e=(DB.expEntries||[]).find(x=>x.id===id);if(!e)return false;ui.sheet={type:"expEntry",id,mode:e.mode};return;}
    case"expShop":ui.sheet={type:"expShop",id:id||""};return;
    case"expSave":{const e0=id?DB.expEntries.find(x=>x.id===id):null,mode=e0?e0.mode:s.mode||"buy",date=val("exD"),cat=val("exC"),note=val("exN").slice(0,120),now=Date.now();
      const e={...(e0||{}),id:e0?e0.id:"x"+uid(),mode,date,cat,note,by:API.me.name,at:e0?e0.at||now:now,edAt:now};
      let bad=!/^\d{4}-\d{2}-\d{2}$/.test(date)?"Pick the date.":"";
      if(mode==="buy"){const sid=val("exS"),sn=val("exSN").slice(0,60),lines=expReadLines(),amt=toSen(val("exA"));
        e.shopId=sid;e.shopName=sid?"":sn;e.lines=lines;e.amt=lines.length?0:(amt||0);
        if(!bad)bad=!sid&&sn.length<2?"Pick the shop, or type the new shop's name.":!lines.length&&!amt?"Type the quantity for at least one item, or the total.":"";
        if(bad){s.draft={...e,lines:[...lines]};s.error=bad;return;}
        /* new shop is saved; the shop's usual items learn new items and the latest price */
        let sh=sid?expShop(sid):DB.expShops.find(x=>x.name.toLowerCase()===sn.toLowerCase());
        if(!sh){sh={id:"s"+uid(),name:sn,cat,items:[]};DB.expShops.push(sh);}
        e.shopId=sh.id;e.shopName="";
        const items=(sh.items||[]).map(i=>({...i}));
        lines.forEach(l=>{const i=items.find(x=>x.name.toLowerCase()===l.name.toLowerCase());if(i){if(l.price)i.price=l.price;if(l.unit)i.unit=l.unit;}else items.push({name:l.name,unit:l.unit,price:l.price});});
        Object.assign(sh,{items,cat:sh.cat||cat});}
      else{const p=val("exP").slice(0,60),amt=toSen(val("exA"));e.amt=amt||0;e.lines=[];
        if(mode==="rent"){e.place=p;e.from=val("exF");e.to=val("exT")||e.from;}else e.payee=p;
        if(!bad)bad=p.length<2?(mode==="rent"?"Type the place / booth name.":"Type who you paid or what it was for."):!amt?"Type the amount, e.g. 350.00":mode==="rent"&&e.from&&e.to&&e.to<e.from?"The 'To' date is before the 'From' date.":"";
        if(bad){s.draft=e;s.error=bad;return;}}
      const i=DB.expEntries.findIndex(x=>x.id===e.id);if(i>=0)DB.expEntries[i]=e;else DB.expEntries.push(e);
      API.log(i>=0?"Expense edited":"Expense added",`${expWho(e)} · ${RM(expAmt(e))}`);save();ui.sheet=null;toast("Saved");return;}
    case"expDel":{const e=DB.expEntries.find(x=>x.id===id);if(!e||!confirm(`Delete ${expWho(e)} ${RM(expAmt(e))} on ${fmtD(e.date)}?`))return false;
      DB.expEntries=DB.expEntries.filter(x=>x.id!==id);API.log("Expense deleted",`${expWho(e)} · ${RM(expAmt(e))}`);save();ui.sheet=null;toast("Deleted");return;}
    case"expShopSave":{const n=val("esN").slice(0,60),items=[];
      for(let i=0;i<(+val("esIc")||0);i++){const nm=val("esIn"+i).slice(0,60);if(nm)items.push({name:nm,unit:val("esIu"+i).slice(0,12),price:toSen(val("esIp"+i))||0});}
      const d={...(id?expShop(id):{}),id:id||"s"+uid(),name:n,cat:val("esC"),phone:val("esP").slice(0,20),items};
      if(n.length<2){s.draft=d;s.error="Please type the shop name.";return;}
      if(DB.expShops.some(x=>x.id!==d.id&&x.name.toLowerCase()===n.toLowerCase())){s.draft=d;s.error="You already have a shop with this name.";return;}
      const i=DB.expShops.findIndex(x=>x.id===d.id);if(i>=0)DB.expShops[i]=d;else DB.expShops.push(d);
      API.log(i>=0?"Shop edited":"Shop added",n);save();ui.sheet=null;toast("Saved");return;}
    case"expShopDel":{const sh=expShop(id);if(!sh||DB.expEntries.some(e=>e.shopId===id)||!confirm(`Delete ${sh.name}?`))return false;
      DB.expShops=DB.expShops.filter(x=>x.id!==id);API.log("Shop deleted",sh.name);save();ui.sheet=null;toast("Deleted");return;}
    case"expPdf":{const[,,label]=expRange();saveFile(`Expenses ${label}.pdf`,expPdf());return false;}
  }
  return false;}
