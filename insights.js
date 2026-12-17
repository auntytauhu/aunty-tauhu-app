/* ============ CUSTOMERS (insights) — owner only ============
   Built from the orders already saved: who buys, how often, what, when, and where they live
   (delivery map pin → nearest area; pickups counted by outlet). Two CSV downloads for your own analysis.
   Areas are approximate: the nearest of the places below, within 12 km. */
const AREAS=[["KL City Centre",3.1478,101.6953],["Cheras",3.0901,101.7429],["Kepong",3.2130,101.6365],["Setapak / Wangsa Maju",3.2000,101.7250],["Bangsar / Mid Valley",3.1250,101.6780],
  ["Mont Kiara / Sri Hartamas",3.1690,101.6530],["Ampang",3.1500,101.7600],["Bukit Jalil / Sri Petaling",3.0600,101.6880],["Old Klang Road / Kuchai",3.0900,101.6700],
  ["Petaling Jaya",3.1073,101.6067],["Damansara",3.1500,101.6150],["Subang Jaya / USJ",3.0450,101.5850],["Puchong",3.0250,101.6170],["Shah Alam",3.0733,101.5185],["Klang",3.0449,101.4456],
  ["Cyberjaya",2.9213,101.6559],["Putrajaya",2.9264,101.6964],["Seri Kembangan",3.0220,101.7070],["Kajang",2.9930,101.7880],["Bangi",2.9200,101.7760],["Semenyih",2.9520,101.8430],
  ["Dengkil / Salak Tinggi",2.8370,101.7180],["Sungai Buloh",3.2050,101.5800],["Selayang / Batu Caves",3.2500,101.6650],["Rawang",3.3200,101.5760]];
const kmBetween=(a,b,c,d)=>{const R=6371,r=x=>x*Math.PI/180,dl=r(c-a),dn=r(d-b),h=Math.sin(dl/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.sqrt(h));};
function areaOf(o){if(!o.delivery)return`Pickup ${o.channel==="bwa"?"BWA":o.loc==="cm"?"CM":"HQ"}`;
  const la=+o.delivery.lat,lg=+o.delivery.lng;if(!(la&&lg))return"Delivery (no map pin)";
  let best=null,bd=1e9;AREAS.forEach(([n,a,b])=>{const k=kmBetween(la,lg,a,b);if(k<bd){bd=k;best=n;}});return bd<=12?best:"Outside Klang Valley";}
const postcodeOf=o=>((String(o.delivery&&(o.delivery.address||o.delivery.mapAddress)||"").match(/\b(\d{5})\b/)||[])[1]||"");
const custKey=o=>{const p=normPhone(o.phone||"");return p.length>=9?p:"name:"+String(o.customer||"").trim().toLowerCase();};
const baseName=i=>String(i.name||"").replace(/ - (Daging|Ayam|Veggie|Mix Daging & Ayam)$/i,"");
function custRange(){const t=today(),p=ui.custP||"3m";
  return p==="30d"?[addDays(t,-29),t,"Last 30 days"]:p==="3m"?[addDays(t,-90),t,"Last 3 months"]:p==="year"?[t.slice(0,4)+"-01-01",t,"This year"]:["2000-01-01",t,"All time"];}
function custOrders(a,b){const ch=ui.custCh||"all";return DB.orders.filter(o=>o.status!=="cancelled"&&o.date>=a&&o.date<=b&&(ch==="all"||o.channel===ch)&&(o.customer||o.phone));}
function custStats(L){const C=new Map(),A=new Map(),I=new Map(),F=new Map(),W=[0,0,0,0,0,0,0],S=new Map();
  L.forEach(o=>{const k=custKey(o),v=orderTotal(o),ar=areaOf(o);
    const c=C.get(k)||{name:o.customer||"",phone:o.phone||"",n:0,spent:0,first:o.date,last:o.date,areas:new Map(),items:new Map()};
    c.n++;c.spent+=v;if(o.date<c.first)c.first=o.date;if(o.date>=c.last){c.last=o.date;if(o.customer)c.name=o.customer;}c.areas.set(ar,(c.areas.get(ar)||0)+1);
    (o.items||[]).forEach(i=>{const b=baseName(i);c.items.set(b,(c.items.get(b)||0)+i.qty);I.set(b,(I.get(b)||0)+i.qty);if(i.opt)F.set(i.opt,(F.get(i.opt)||0)+i.qty);});
    C.set(k,c);const x=A.get(ar)||{n:0,c:new Set(),v:0};x.n++;x.c.add(k);x.v+=v;A.set(ar,x);
    W[new Date(o.date+"T00:00:00").getDay()]++;if(o.time)S.set(o.time,(S.get(o.time)||0)+1);});
  const top=m=>[...m].sort((a,b)=>b[1]-a[1]);
  return{C,A:[...A].sort((a,b)=>b[1].n-a[1].n),I:top(I),F:top(F),W,S:[...S].sort((a,b)=>slotMin(a[0])-slotMin(b[0])),
    repeat:[...C.values()].filter(c=>c.n>1).length,sales:L.reduce((a,o)=>a+orderTotal(o),0)};}
const favOf=c=>{const f=[...c.items].sort((a,b)=>b[1]-a[1])[0];return f?f[0]:"";};
const mainArea=c=>[...c.areas].sort((a,b)=>b[1]-a[1])[0][0];

function custView(){if(!API.isOwner())return`<div class="card empty">Owner only.</div>`;
  const[a,b,label]=custRange(),L=custOrders(a,b),R=custStats(L),nC=R.C.size,p=ui.custP||"3m",ch=ui.custCh||"all";
  const bar=(l,v,max,txt,col)=>`<div style="margin:7px 0"><div class="row between" style="gap:8px"><span>${l}</span><b style="white-space:nowrap">${txt}</b></div><div style="height:6px;background:var(--b100);border-radius:3px;margin-top:3px"><div style="height:6px;width:${max&&v?Math.max(2,Math.round(v/max*100)):0}%;background:${col||"var(--blue)"};border-radius:3px"></div></div></div>`;
  const amax=Math.max(1,...R.A.map(x=>x[1].n)),imax=Math.max(1,...R.I.map(x=>x[1])),wmax=Math.max(1,...R.W),smax=Math.max(1,...R.S.map(x=>x[1]));
  const DAYS=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  const best=[...R.C.values()].sort((x,y)=>y.spent-x.spent).slice(0,10);
  return`<div class="chips">${[["30d","Last 30 days"],["3m","Last 3 months"],["year","This year"],["all","All time"]].map(([k,l])=>`<button class="chip ${p===k?"on":""}" data-a="insP" data-id="${k}">${l}</button>`).join("")}</div>
  <div class="chips" style="margin-top:6px">${[["all","All orders"],["direct","Aunty Tauhu"],["bwa","BWA"]].map(([k,l])=>`<button class="chip ${ch===k?"on":""}" data-a="insCh" data-id="${k}">${l}</button>`).join("")}</div>
  <div class="grid2" style="margin:10px 0 12px"><div class="stat hl"><div class="l">Customers · ${esc(label)}</div><div class="v">${nC}</div><div class="s">${R.repeat} came back (${nC?Math.round(R.repeat/nC*100):0}%)</div></div>
   <div class="stat"><div class="l">Orders</div><div class="v">${L.length}</div><div class="s">${RM(R.sales)} · avg ${RM(L.length?Math.round(R.sales/L.length):0)}</div></div></div>
  ${L.length?`<div class="card"><b>Where they are</b><div class="muted" style="font-size:12.5px">Delivery: nearest area to the map pin. Pickup: by outlet.</div>
    ${R.A.map(([n,x])=>bar(esc(n),x.n,amax,`${x.n} order${x.n>1?"s":""} · ${x.c.size} cust.`,/^Pickup/.test(n)?"var(--b300)":"var(--blue)")).join("")}</div>
   <div class="card"><b>What they buy</b>${R.I.slice(0,8).map(([n,q])=>bar(esc(n),q,imax,`${q}`,"var(--brown)")).join("")}
    ${R.F.length?`<div class="muted" style="margin-top:8px">Fillings: ${R.F.map(([f,q])=>`${esc(f)} ${q}`).join(" · ")}</div>`:""}</div>
   <div class="card"><b>When they order (delivery / pickup day)</b>${[1,2,3,4,5,6,0].map(d=>bar(DAYS[d],R.W[d],wmax,`${R.W[d]}`)).join("")}
    ${R.S.length?`<div style="margin-top:10px"><b style="font-size:14px">Time slots</b>${R.S.map(([t,n])=>bar(esc(slotShort(t)),n,smax,`${n}`,"var(--blue2)")).join("")}</div>`:""}</div>
   <div class="lhead"><h3>Top customers</h3><span>by spending</span></div>
   <div class="card list">${best.map(c=>`<div class="item"><div class="grow"><b>${esc(c.name||"-")}</b><div class="muted">${esc(c.phone||"")} · ${esc(mainArea(c))} · ${c.n} order${c.n>1?"s":""} · last ${fmtDs(c.last)}${favOf(c)?` · ${esc(favOf(c))}`:""}</div></div><b>${RM(c.spent)}</b></div>`).join("")}</div>`
  :`<div class="card empty">No customer orders in ${esc(label)} yet.</div>`}
  <div class="card"><b>Download for your own analysis</b><div class="muted" style="font-size:13px;margin:4px 0 10px">CSV opens in Google Sheets or Excel. Uses the dates and orders chosen above.</div>
   <div class="grid2"><button class="btn" data-a="insCsv" ${L.length?"":"disabled"}>Customers (CSV)</button><button class="btn sec" data-a="insOrdCsv" ${L.length?"":"disabled"}>All orders (CSV)</button></div></div>
  <p class="muted" style="margin-top:10px">Customer details are personal data: keep the files private and use them only for your business.</p>`;}
const csvQ=v=>{v=v==null?"":String(v);return/[",\n\r]/.test(v)?`"${v.replace(/"/g,'""')}"`:v;};
const csv=rows=>"\ufeff"+rows.map(r=>r.map(csvQ).join(",")).join("\r\n");
function custCsv(){const[a,b]=custRange(),R=custStats(custOrders(a,b));
  return csv([["Name","Phone","Main area","Orders","Total spent (RM)","Average order (RM)","First order","Last order","Favourite item","Areas"],
    ...[...R.C.values()].sort((x,y)=>y.spent-x.spent).map(c=>[c.name,c.phone,mainArea(c),c.n,s2d(c.spent),s2d(Math.round(c.spent/c.n)),c.first,c.last,favOf(c),[...c.areas].map(([n,k])=>`${n} (${k})`).join("; ")])]);}
function custOrdCsv(){const[a,b]=custRange(),L=custOrders(a,b).slice().sort((x,y)=>x.date.localeCompare(y.date)||slotMin(x.time)-slotMin(y.time));
  return csv([["Date","Day","Time","Order no","Name","Phone","Channel","Pickup / delivery","Area","Postcode","Address","Lat","Lng","Km from shop","Items","Code","Items (RM)","Delivery fee (RM)","Total (RM)","Paid"],
    ...L.map(o=>[o.date,dayName(o.date),o.time?slotLong(o.time):"",o.no||"",o.customer||"",o.phone||"",o.channel==="bwa"?"BWA":"Aunty Tauhu",outTxt(o),areaOf(o),postcodeOf(o),
      o.delivery?(o.delivery.address||o.delivery.mapAddress||""):"",o.delivery&&o.delivery.lat?(+o.delivery.lat).toFixed(5):"",o.delivery&&o.delivery.lng?(+o.delivery.lng).toFixed(5):"",o.delivery&&o.delivery.km!=null?o.delivery.km:"",
      (o.items||[]).map(i=>`${i.qty} x ${i.name}`).join("; "),orderCode(o),s2d(itemsTotal(o)-redeemOff(o)),s2d(o.delivery?o.delivery.fee||0:0),s2d(orderTotal(o)),custPaid(o)?"Paid":"Not paid"])]);}
function insClick(a,id){if(!API.isOwner())return false;
  switch(a){
    case"insP":ui.custP=id;return;
    case"insCh":ui.custCh=id;return;
    case"insCsv":{const[,b,l]=custRange();saveFile(`Aunty-Tauhu-customers-${l.replace(/\s+/g,"-")}-${b}.csv`,custCsv());API.log("Customer list downloaded",l);save();return false;}
    case"insOrdCsv":{const[,b,l]=custRange();saveFile(`Aunty-Tauhu-orders-${l.replace(/\s+/g,"-")}-${b}.csv`,custOrdCsv());API.log("Order data downloaded",l);save();return false;}
  }
  return false;}
