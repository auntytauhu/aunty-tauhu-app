/* =====================================================================
   AUNTY TAUHU — PRE-ORDERS (orders from the customer form)
   1) customer sends the form (+ WhatsApp)       → order is Not paid
   2) owner types the delivery charge here        → total is ready
   3) staff taps "Send total on WhatsApp"         → customer gets the total
   4) customer pays, staff taps "Paid"            → counted in sales
   ===================================================================== */
"use strict";
/* Lalamove (when Settings → Delivery is on "Lalamove"):
   customer pins the address → the charge is set automatically → customer pays →
   staff tap Paid → on the delivery day staff tap "Book Lalamove" → customer follows the rider on track.html */
const DELIVERY_DEFAULTS={mode:"manual",buffer:500,roundTo:100,minFee:800,absorb:500,service:"MOTORCYCLE",lead:0,maxKm:40,pickupLat:3.0068,pickupLng:101.5987,pickupAddress:"12-1 SP 3/5 Taman Saujana Puchong 47100 Puchong, Selangor"};
const LM_ON=()=>DB.delivery&&DB.delivery.mode==="lalamove";
/* outlets: where the customer picks up / where the rider collects. Central Market: rider collects at Santa Grand Classic Hotel. */
const OUTLET_DEFAULTS=[{id:"hq",name:"HQ Saujana Puchong",address:"12-1 SP 3/5 Taman Saujana Puchong 47100 Puchong, Selangor",lat:3.0068,lng:101.5987,phone:"",from:"",maps:""},
  {id:"cm",name:"Kiosk Bake with Aidan KW07, Central Market",address:"Santa Grand Classic Hotel, No 1 & 3 Lebuh Pudu, 50050 Kuala Lumpur",lat:3.14605,lng:101.6958,phone:"",from:"1:00 PM",maps:"https://maps.google.com/?q=Central+Market+Kuala+Lumpur"}];
const OUTLETS=()=>{const d=DB.delivery||{};return Array.isArray(d.outlets)&&d.outlets.length?d.outlets:OUTLET_DEFAULTS.map(o=>o.id==="hq"?{...o,address:d.pickupAddress||o.address,lat:d.pickupLat||o.lat,lng:d.pickupLng||o.lng}:o);};
const outletOf=o=>OUTLETS().find(x=>x.id===(o&&o.loc||"hq"))||OUTLETS()[0];
const outletShort=x=>x.id==="hq"?"HQ":(x.name.split(",").pop()||x.name).trim();
const outletMaps=x=>x.maps||`https://maps.google.com/?q=${x.lat},${x.lng}`;
const outletBadge=o=>OUTLETS().length>1?`<span class="badge ${outletOf(o).id==="hq"?"b-navy":"b-amber"}">${esc(outletShort(outletOf(o)))}</span>`:"";
const itemNote=i=>i.note?`<div class="inote">↳ ${esc(i.note)}</div>`:"";
function readyMsg(o){const x=outletOf(o);return[`Hi ${o.customer}! Your Aunty Tauhu order ${o.no} is ready for pick up 🎉`,``,`Pick up at: ${x.name}`,`Location: ${outletMaps(x)}`,``,
  ...o.items.map(i=>`${i.qty} x ${i.name}`),``,`Please show this message when you collect. Thank you!`].join("\n");}
function grabMsg(o){return[`Hi ${o.customer}, your Aunty Tauhu order ${o.no} is on the way with a Grab rider 🛵`,``,...paidLines(o),``,`Track your rider here: ${o.grab.link}`,``,`Thank you!`].join("\n");}
/* buttons after the order is made: ready for pick up / Grab link when Lalamove has no rider */
function dispatchBlock(o){if(o.status==="cancelled"||o.channel!=="direct")return"";
  if(!o.delivery)return`<div class="lmbox"><button class="btn wa block" data-a="preReady" data-id="${o.id}" ${o.phone?"":"disabled"}>WhatsApp: order ready for pick up</button>
    <div class="muted" style="margin-top:4px;text-align:center">${o.readyAt?`Sent ${fmtT(o.readyAt)} by ${esc(o.readyBy||"")} · `:""}Includes the ${esc(outletShort(outletOf(o)))} location.</div></div>`;
  const g=o.grab&&o.grab.link?o.grab:null;
  return`<div class="lmbox"><b>Grab rider</b> <span class="muted">(if Lalamove has no rider)</span>
    <div class="row" style="gap:6px;margin-top:6px"><input class="grabin" id="grab_${o.id}" inputmode="url" placeholder="Paste the Grab tracking link" value="${esc(g?g.link:"")}"><button class="btn sm" data-a="preGrabSave" data-id="${o.id}">Save</button></div>
    ${g?`<button class="btn wa block" style="margin-top:8px" data-a="preGrabSend" data-id="${o.id}" ${o.phone?"":"disabled"}>Send Grab link on WhatsApp</button>${g.sentAt?`<div class="muted" style="text-align:center;margin-top:4px">Sent ${fmtT(g.sentAt)} by ${esc(g.sentBy||"")}</div>`:""}`:""}</div>`;}
const dlvOf=o=>(DB.dlv||[]).find(d=>d.order_id===o.id);
const LM_DEAD=["CANCELED","REJECTED","EXPIRED"];
const LM_LABEL={ASSIGNING_DRIVER:["Finding rider","b-amber"],ON_GOING:["Rider on the way to shop","b-navy"],PICKED_UP:["Picked up · on the way","b-navy"],COMPLETED:["Delivered","b-green"],CANCELED:["Booking cancelled","b-red"],REJECTED:["Rider rejected","b-red"],EXPIRED:["No rider found","b-red"]};
const TRACK_URL=o=>location.origin+location.pathname.replace(/[^/]*$/,"")+`track.html?o=${encodeURIComponent(o.no)}&k=${encodeURIComponent(o.track||"")}`;
const hasPin=o=>!!(o.delivery&&o.delivery.lat&&o.delivery.lng);
async function lmCall(body){
  const{data,error}=await Sync.sb.functions.invoke("delivery",{body});
  if(error){let m=error.message;try{const j=await error.context.json();m=j.error||m;}catch(_){}throw new Error(m);}
  if(data&&data.error)throw new Error(data.error);return data;}
function lmKeep(d){if(!d)return;DB.dlv=(DB.dlv||[]).filter(x=>x.order_id!==d.order_id);DB.dlv.push(d);Sync.cache();}
/* what the customer paid (food − points reward + the delivery charge THEY paid) — never the Lalamove price */
function paidLines(o){return[`Order total: ${RM(orderTotal(o))}${custPaid(o)?" (paid, thank you!)":""}`,`  Food ${RM(itemsTotal(o))}${redeemOff(o)?` − points ${RM(redeemOff(o))}`:""}${o.delivery?` + delivery ${RM(o.delivery.fee)}`:""}`];}
function trackMsg(o){const d=dlvOf(o);return[`Hi ${o.customer}, your Aunty Tauhu order ${o.no} is ${d&&d.status==="PICKED_UP"?"on the way":"booked with Lalamove"}!`,``,...paidLines(o),``,
  ...(d&&d.driver&&d.driver.name?[`Rider: ${d.driver.name}${d.driver.plate?` (${d.driver.plate})`:""}`]:[]),...(d&&d.share_link?[`Lalamove live map: ${d.share_link}`]:[]),`Follow your order here: ${TRACK_URL(o)}`,``,`Thank you!`].join("\n");}
function lmBlock(o){if(!LM_ON()||!o.delivery||o.status==="cancelled")return"";
  const d=dlvOf(o),live=d&&d.lm_order_id&&!LM_DEAD.includes(d.status),paid=custPaid(o),t=today(),busy=ui.lmBusy===o.id;
  if(!hasPin(o))return`<div class="lmbox muted">No map pin on this order (came in before Lalamove was on). Book it in the Lalamove app.</div>`;
  if(live){const[l,c]=LM_LABEL[d.status]||[d.status,"b-navy"];
    return`<div class="lmbox"><div class="row between"><b>Lalamove</b><span class="badge ${c}">${l}</span></div>
     ${d.driver&&d.driver.name?`<div style="margin-top:6px">🛵 <b>${esc(d.driver.name)}</b> ${esc(d.driver.plate||"")} ${d.driver.phone?`· <a href="tel:${esc(d.driver.phone)}">${esc(d.driver.phone)}</a>`:""}</div>`:""}
     <div class="muted" style="margin-top:4px">Lalamove RM${s2d(d.price||0)}${d.priority_fee?` + tip RM${s2d(d.priority_fee)}`:""} · customer paid ${RM(o.delivery.fee)} · booked by ${esc(d.booked_by||"")}</div>
     <button class="btn wa block" style="margin-top:8px" data-a="preTrack" data-id="${o.id}">Send Lalamove link on WhatsApp</button>
     <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><button class="btn sm sec" data-a="preLmRefresh" data-id="${o.id}" ${busy?"disabled":""}>↻ Update</button>
      ${d.share_link?`<a class="btn sm sec" style="text-decoration:none" href="${esc(d.share_link)}" target="_blank" rel="noopener">Live map</a>`:""}
      ${d.status==="ASSIGNING_DRIVER"?`<button class="btn sm sec" data-a="preLmTip" data-id="${o.id}" ${busy?"disabled":""}>Tip rider +RM2</button><button class="btn sm ghost" style="color:var(--red)" data-a="preLmCancel" data-id="${o.id}" ${busy?"disabled":""}>Cancel booking</button>`:""}</div></div>`;}
  const lost=d&&LM_DEAD.includes(d.status)?`<div class="muted" style="margin-bottom:6px">${(LM_LABEL[d.status]||[d.status])[0]}. You can book again.</div>`:"";
  if(!paid)return`<div class="lmbox muted">${lost}Book Lalamove after the customer has paid.</div>`;
  if(o.date!==t)return`<div class="lmbox muted">${lost}${o.date>t?`Book Lalamove on the delivery day (${dayName(o.date)} ${fmtDs(o.date)}).`:"Delivery date has passed."}</div>`;
  return`<div class="lmbox">${lost}<button class="btn block" style="background:#f16622" data-a="preLmBook" data-id="${o.id}" ${busy?"disabled":""}>${busy?"Booking…":`Book Lalamove${o.time?` for ${esc(o.time)}`:""}`}</button>
   <div class="muted" style="margin-top:4px;text-align:center">${o.time?`Slot ${esc(slotLong(o.time))}. `:""}Rider picks up ${+DB.delivery.lead?`about ${DB.delivery.lead} min before ${esc(o.time||"the time")}`:`at ${esc(o.time||"the start of the slot")}`}. Customer paid ${RM(o.delivery.fee)} delivery.</div>
   <button class="btn block" style="margin-top:8px;background:#1f7a4d;color:#fff" data-a="preLmNow" data-id="${o.id}" ${busy?"disabled":""}>Food ready? Book rider now</button></div>`;}
/* paid delivery for today with a map pin and no live Lalamove booking yet -> needs "Book Lalamove" */
function lmNeedsBook(o){if(!LM_ON()||o.channel!=="direct"||!o.delivery||o.status==="cancelled"||o.status==="collected"||o.date!==today()||!hasPin(o)||!custPaid(o))return false;
  const d=dlvOf(o);return!(d&&d.lm_order_id&&!LM_DEAD.includes(d.status));}
function lmTodayList(){if(!LM_ON())return[];const t=today();
  return DB.orders.filter(o=>o.src==="form"&&o.date===t&&o.delivery&&o.status!=="cancelled"&&custPaid(o)&&hasPin(o)&&!(dlvOf(o)&&dlvOf(o).status==="COMPLETED"))
    .sort((a,b)=>tMin(a.time)-tMin(b.time));}
async function lmDo(a,o,now){ui.lmBusy=o.id;render();
  try{
    if(a==="book"){if(now&&!confirm(`Book a Lalamove rider now for ${o.no} ${o.customer}? The rider comes straight away, not at ${o.time||"the order time"}.`)){return;}
      let r=await lmCall({action:"book",order_id:o.id,...(now?{now:true}:{})});
      if(r.need_confirm){ui.lmBusy=null;render();
        if(!confirm(`Lalamove now costs RM${s2d(r.price)}. Customer paid RM${s2d(r.charged)} for delivery (RM${s2d(r.extra)} more).\n\nBook anyway?`))return;
        ui.lmBusy=o.id;render();r=await lmCall({action:"book",order_id:o.id,confirm:true,...(now?{now:true}:{})});}
      lmKeep(r.delivery);API.log("Lalamove booked",`${o.no} ${o.customer} · RM${s2d(r.delivery.price||0)}`);save();toast(r.already?"Already booked":"Lalamove booked. Send the tracking link to the customer.");}
    else if(a==="refresh"){const r=await lmCall({action:"refresh",order_id:o.id});lmKeep(r.delivery);toast("Updated");}
    else if(a==="tip"){const r=await lmCall({action:"priority",order_id:o.id,amount:2});lmKeep(r.delivery);API.log("Lalamove tip",`${o.no} +RM2`);save();toast("Tip RM2 added");}
    else if(a==="cancel"){if(!confirm("Cancel the Lalamove booking?")){return;}const r=await lmCall({action:"cancel",order_id:o.id});lmKeep(r.delivery);API.log("Lalamove cancelled",o.no);save();toast("Booking cancelled");}
  }catch(e){toast(e.message||"Couldn't reach Lalamove",true);}
  finally{ui.lmBusy=null;render();}}
/* owner: Settings → Delivery */
function dlvSettingsCard(){const d=Object.assign({...DELIVERY_DEFAULTS},DB.delivery||{});
  return`<div class="card"><b>Delivery charge & Lalamove</b>
   <div class="seg" style="margin:10px 0">${[["manual","Staff type the charge"],["lalamove","Lalamove (automatic)"]].map(([k,l])=>`<button class="${d.mode===k?"on":""}" data-a="preDlvMode" data-id="${k}">${l}</button>`).join("")}</div>
   <p class="muted" style="margin-top:0">${d.mode==="lalamove"?"Customers pin their address and see the delivery charge straight away. Staff book the rider with one tap on the delivery day.":"Staff type the delivery charge for each order (the old way)."}</p>
   <div class="grid3"><div class="field"><label>Extra customer pays (RM)</label><input id="dlB" inputmode="decimal" value="${s2d(d.buffer)}"></div>
    <div class="field"><label>Minimum (RM)</label><input id="dlM" inputmode="decimal" value="${s2d(d.minFee)}"></div>
    <div class="field"><label>Round up to (RM)</label><input id="dlR" inputmode="decimal" value="${s2d(d.roundTo)}"></div></div>
   <div class="hint" style="margin:-4px 0 10px"><b>The customer pays this extra, not you.</b> Delivery charge = Lalamove price + extra, rounded up. E.g. Lalamove RM18.40 → customer pays RM${s2d(Math.max(d.minFee,Math.ceil((1840+d.buffer)/Math.max(1,d.roundTo))*Math.max(1,d.roundTo)))}, you pay Lalamove RM18.40 and keep the rest as a safety margin (prices can go up by the delivery day).</div>
   <div class="grid2"><div class="field"><label>On the day, book without asking if Lalamove costs up to (RM) more than the customer paid</label><input id="dlA" inputmode="decimal" value="${s2d(d.absorb)}"></div>
    <div class="field"><label>Rider picks up (minutes before the slot starts, 0 = at the start)</label><input id="dlL" inputmode="numeric" value="${d.lead}"></div></div>
   <div class="hint" style="margin:-4px 0 10px">Only matters if Lalamove's price rises after the customer paid: up to this amount you cover the difference and the rider is booked straight away; above it, staff are asked first.</div>
   <h3 style="margin:14px 0 6px">Outlets</h3>
   ${OUTLETS().map(x=>{const f=b=>x.id==="hq"?b:b+"_"+x.id;return`<div class="card" style="background:var(--b50)"><b>${esc(x.name)}</b>
     <div class="field" style="margin-top:8px"><label>Name shown to customers</label><input id="${f("dlON")}" value="${esc(x.name)}"></div>
     <div class="field"><label>Lalamove pick up address${x.id==="cm"?" (rider collects at Santa Grand Classic Hotel)":""}</label><input id="${f("dlPA")}" value="${esc(x.address)}"></div>
     <div class="grid2"><div class="field"><label>Latitude</label><input id="${f("dlLat")}" inputmode="decimal" value="${x.lat}"></div><div class="field"><label>Longitude</label><input id="${f("dlLng")}" inputmode="decimal" value="${x.lng}"></div></div>
     <button class="btn sm sec block" style="margin:-4px 0 10px" data-a="preDlvHere" data-id="${x.id}">📍 Use my location here</button>
     <div class="grid2"><div class="field"><label>Staff phone (for the rider)</label><input id="${f("dlOP")}" type="tel" placeholder="${esc(DB.business.phone||"019-311 1128")}" value="${esc(x.phone||"")}"></div>
      <div class="field"><label>Orders from</label><select id="${f("dlOF")}"><option value="">Any time</option>${TIME_SLOTS.map(t=>`<option ${x.from===t?"selected":""}>${t}</option>`).join("")}</select></div></div>
     <div class="field" style="margin:0"><label>Google Maps link for customers (pick up)</label><input id="${f("dlOM")}" inputmode="url" placeholder="Leave empty to use the pin" value="${esc(x.maps||"")}"></div></div>`;}).join("")}
   <button class="btn block" style="margin-top:8px" data-a="preDlvSave">Save delivery settings</button>
   <div class="row" style="gap:6px;margin-top:8px"><button class="btn sm sec grow" data-a="preDlvTest">Test Lalamove keys</button><button class="btn sm sec grow" data-a="preDlvHook">Turn on live rider updates</button></div></div>`;}
const preList=()=>DB.orders.filter(o=>o.src==="form"&&o.status!=="cancelled");
const preNeedsFee=o=>!!(o.delivery&&o.delivery.feeTbc);
const preTodo=()=>preList().filter(o=>!custPaid(o));
const preCount=()=>preTodo().length;
const PAY_URL=o=>location.origin+location.pathname.replace(/[^/]*$/,"")+`pay.html?o=${encodeURIComponent(o.no)}&a=${(orderTotal(o)/100).toFixed(2)}`;
function preMsg(o){const B=DB.business;
  return[`Hi ${o.customer}, thank you for ordering with Aunty Tauhu!`,``,`Order ${o.no}`,`${dayName(o.date)}, ${fmtD(o.date)}${o.time?", "+slotLong(o.time):""}`,o.delivery?`Delivery to: ${o.delivery.address}`:`Self pick up`,``,
    ...o.items.map(i=>`${i.qty} x ${i.name}: ${RM(i.qty*i.price)}`),...(redeemOff(o)?[`Points reward (${o.redeem.points} pts): -${RM(redeemOff(o))}`]:[]),...(o.delivery?[`Delivery: ${RM(o.delivery.fee)}`]:[]),``,`*Total to pay: ${RM(orderTotal(o))}*`,``,`*How to pay*`,
    `DuitNow QR: ${PAY_URL(o)}`,...(B.bank?[`Bank transfer: ${B.bank}`]:[]),``,`Please send the payment receipt here. Thank you!`,...(o.track?[``,`Track your order: ${TRACK_URL(o)}`]:[])].join("\n");}
/* share the total + the DuitNow QR picture (phone share sheet → WhatsApp → customer's chat) */
let QR_FILE=null;
async function preShareQr(o){
  try{if(!QR_FILE){const r=await fetch("icons/duitnow-qr.jpg");QR_FILE=new File([await r.blob()],"Aunty-Tauhu-DuitNow-QR.jpg",{type:"image/jpeg"});}
    const data={files:[QR_FILE],text:preMsg(o)};
    if(!navigator.canShare||!navigator.canShare(data)){toast("This phone can't share pictures from here. Use 'Send total on WhatsApp' (it has the QR link).",true);return false;}
    try{await navigator.clipboard.writeText(preMsg(o));}catch(_){}
    toast("Message copied too. If WhatsApp shows only the picture, paste the message.");await navigator.share(data);return true;}
  catch(e){if(e&&e.name==="AbortError")return false;console.error(e);toast("Couldn't share. Use 'Send total on WhatsApp'.",true);return false;}}
function preCard(o){const own=API.isOwner(),need=preNeedsFee(o),paid=custPaid(o),items=itemsTotal(o);
  return`<div class="card pcard" data-name="${esc((o.customer+" "+o.no+" "+(o.phone||"")).toLowerCase())}">
   <button class="ph" data-a="order" data-id="${o.id}">${o.time?`<div class="tpill">${tShort(o.time)}</div>`:""}<div class="grow"><b>${esc(o.customer)}</b> <span class="muted">${o.no}</span><div class="muted">${dayName(o.date)} ${fmtDs(o.date)}${o.time?" · "+esc(o.time):""} · ${o.delivery?"Delivery":"Pick up"} ${outletBadge(o)}</div></div>
    <span class="badge ${paid?"b-green":need?"b-amber":"b-red"}">${paid?"Paid":need?"Set delivery":"Not paid"}</span></button>
   <div class="pitems">${o.items.map(i=>`<div>${i.qty} × ${esc(i.name)}${itemNote(i)}</div>`).join("")}</div>
   ${o.delivery?`<div class="paddr"><div class="grow"><small>Address</small>${esc(o.delivery.address)}</div><button class="btn sm ghost" data-a="preCopy" data-id="${o.id}">Copy</button></div>`:""}
   ${o.delivery&&o.delivery.note?`<div class="pnote"><b>🛵 Rider:</b> ${esc(o.delivery.note)}</div>`:""}
   ${o.notes?`<div class="pnote"><b>🍳 Kitchen:</b> ${esc(o.notes)}</div>`:""}
   <div class="ptot"><div class="r"><span>Items</span><span>${RM(items)}</span></div>
    ${o.delivery&&hasPin(o)?`<div class="r"><span>Delivery <span class="muted">(auto${o.delivery.km?`, ${o.delivery.km} km`:""})</span></span><span>${RM(o.delivery.fee)}</span></div>`:o.delivery?`<div class="r"><span>Delivery</span>${!paid?`<span class="pfee"><span>RM</span><input id="pfee_${o.id}" inputmode="decimal" placeholder="e.g. 25" value="${need?"":s2d(o.delivery.fee)}"><button class="btn sm" data-a="preFee" data-id="${o.id}">Save</button></span>`:`<span>${need?`<span class="muted">not set</span>`:RM(o.delivery.fee)}</span>`}</div>`:""}
    ${redeemOff(o)?`<div class="r" style="color:var(--green)"><span>🎁 Points reward</span><span>−${RM(redeemOff(o))}</span></div>`:""}
    <div class="r t"><span>Total to pay</span><span>${need?"–":RM(orderTotal(o))}</span></div></div>
   ${paid?"":hasPin(o)||(LM_ON()&&!o.delivery&&o.track)?`<div class="muted" style="margin:0 0 6px">Customer already saw the total and our QR. Check the receipt in WhatsApp, then tap Paid.</div><button class="btn sm ghost block" data-a="preSend" data-id="${o.id}" ${!o.phone?"disabled":""}>Send total again on WhatsApp</button>`:`<button class="btn wa block" data-a="preSend" data-id="${o.id}" ${need||!o.phone?"disabled":""}>${need?"Set the delivery charge first":"Send total on WhatsApp"}</button>
    ${need?"":`<button class="btn sm ghost block" style="margin-top:6px" data-a="preQr" data-id="${o.id}">Send with QR picture</button>`}
    ${o.sentAt?`<div class="muted" style="text-align:center;margin-top:4px">Total sent ${fmtT(o.sentAt)} by ${esc(o.sentBy||"")}${o.sentTotal!==orderTotal(o)?` · <b style="color:var(--red)">total changed since, send again</b>`:""}</div>`:""}`}
   <div class="seg" style="margin:10px 0 0">${[["no","Not paid"],["yes","Paid"]].map(([k,l])=>`<button class="${(k==="yes")===paid?"on":""}" data-a="prePaid" data-id="${o.id}:${k}" ${need&&k==="yes"?"disabled":""}>${l}</button>`).join("")}</div>
   ${paid&&o.paidAt?`<div class="muted" style="text-align:center;margin-top:4px">Paid ${fmtT(o.paidAt)}${o.paidBy?" · "+esc(o.paidBy):""}. You can proceed.</div>`:""}
   ${lmBlock(o)}${paid||o.status==="ready"?dispatchBlock(o):""}</div>`;}
function preView(){const f=ui.preF||"todo",all=preList(),todo=all.filter(o=>!custPaid(o)),t=today();
  let list=f==="todo"?todo:f==="paid"?all.filter(o=>custPaid(o)&&o.date>=t):all;
  const srt=(a,b)=>a.date.localeCompare(b.date)||tMin(a.time)-tMin(b.time);list=[...list].sort(f==="all"?(a,b)=>-srt(a,b):srt);
  const fee=list.filter(preNeedsFee),rest=list.filter(o=>!preNeedsFee(o));
  const sec=(title,l,hint)=>l.length?`<div class="lhead"><h3>${title}</h3><span>${l.length}</span></div>${hint?`<p class="muted" style="margin:-4px 0 8px">${hint}</p>`:""}${l.map(preCard).join("")}`:"";
  return`<div class="row between"><h2 style="margin:0">Pre-orders</h2><button class="btn sm sec" data-a="preLink">Copy form link</button></div>
  <p class="muted">${LM_ON()?"Orders from the order form. The delivery charge is set by Lalamove automatically. Check the receipt and tap Paid. On the delivery day tap Book Lalamove.":"Orders customers send from the order form. Type the delivery charge, send the total on WhatsApp, then tap Paid when the customer has paid."}</p>
  ${Push.card("pre")}
  <div class="chips">${[["todo",`To do (${todo.length})`],["paid","Paid (upcoming)"],["all","All"]].map(([k,l])=>`<button class="chip ${f===k?"on":""}" data-a="preF" data-id="${k}">${l}</button>`).join("")}</div>
  ${all.length>4?`<input class="search" type="search" placeholder="Search name, order no or phone" data-filter="preList" autocomplete="off">`:""}
  ${f==="todo"?sec("Today's deliveries · Lalamove",lmTodayList(),"Paid orders for today. Tap Book Lalamove, then send the tracking link."):""}
  <div id="preList">${f==="todo"?sec("1. Set delivery charge",fee,"Check the address, type the charge and tap Save.")+sec(LM_ON()?"Wait for payment":"2. Send total · wait for payment",rest,LM_ON()?"Check the receipt in WhatsApp, then tap Paid.":""):
    list.map(preCard).join("")}${list.length?`<div class="empty" data-none style="display:none">No order matches.</div>`:`<div class="empty">${f==="todo"?"Nothing to do. New orders from the form will appear here.":"No orders here."}</div>`}</div>`;}
function preClick(a,id,el){if(a.startsWith("prePl")){const r=placeClick(a,id);if(r!==null)return r;}const o=id&&DB.orders.find(x=>x.id===String(id).split(":")[0]);
  switch(a){
    case"preF":ui.preF=id;return;
    case"preLmBook":lmDo("book",o);return false;
    case"preLmNow":lmDo("book",o,true);return false;
    case"preLmRefresh":lmDo("refresh",o);return false;
    case"preLmTip":lmDo("tip",o);return false;
    case"preLmCancel":lmDo("cancel",o);return false;
    case"preTrack":{API.log("Tracking link sent",`${o.no} ${o.customer}`);save();window.open(`https://wa.me/${waNum(o.phone)}?text=${encodeURIComponent(trackMsg(o))}`,"_blank");return false;}
    case"preDlvMode":DB.delivery=Object.assign({...DELIVERY_DEFAULTS},DB.delivery,{mode:id});API.log("Delivery mode",id==="lalamove"?"Lalamove (automatic)":"Staff type the charge");save();toast(id==="lalamove"?"Customers now see the Lalamove charge on the order form":"Back to staff typing the charge");return;
    case"preDlvSave":{const n=(v,lo,hi)=>{const x=Number(String(v).replace(/[^0-9.\-]/g,""));return String(v).trim()!==""&&isFinite(x)&&x>=lo&&x<=hi?x:null;};
      const b=n(val("dlB"),0,50),m=n(val("dlM"),0,100),r=n(val("dlR"),0.1,10),ab=n(val("dlA"),0,50),l=n(val("dlL"),0,180);
      if([b,m,r,ab,l].some(x=>x===null)){toast("Please check the numbers.",true);return false;}
      const outs=[];for(const x of OUTLETS()){const f=k=>x.id==="hq"?k:k+"_"+x.id,la=n(val(f("dlLat")),0.8,7.5),lg=n(val(f("dlLng")),99.5,119.5),pa=val(f("dlPA")).trim(),nm=val(f("dlON")).trim()||x.name,mp=val(f("dlOM")).trim();
        if(la===null||lg===null||pa.length<10){toast(`${nm}: check the address and latitude/longitude (must be in Malaysia).`,true);return false;}
        if(mp&&!/^https:\/\/\S+$/i.test(mp)){toast(`${nm}: the Google Maps link must start with https://`,true);return false;}
        outs.push({...x,name:nm.slice(0,80),address:pa.slice(0,200),lat:la,lng:lg,phone:val(f("dlOP")).trim().slice(0,20),from:val(f("dlOF")),maps:mp});}
      const hq=outs.find(x=>x.id==="hq")||outs[0];
      DB.delivery=Object.assign({...DELIVERY_DEFAULTS},DB.delivery,{buffer:Math.round(b*100),minFee:Math.round(m*100),roundTo:Math.round(r*100),absorb:Math.round(ab*100),lead:Math.round(l),pickupLat:hq.lat,pickupLng:hq.lng,pickupAddress:hq.address,outlets:outs});
      API.log("Delivery settings saved",`+RM${b} · min RM${m}`);save();toast("Delivery settings saved");return;}
    case"preDlvHere":{if(!navigator.geolocation){toast("This phone can't share location",true);return false;}
      const sfx=id&&id!=="hq"?"_"+id:"";navigator.geolocation.getCurrentPosition(p=>{const a=document.getElementById("dlLat"+sfx),b=document.getElementById("dlLng"+sfx);if(a)a.value=p.coords.latitude.toFixed(6);if(b)b.value=p.coords.longitude.toFixed(6);toast("Location filled in. Tap Save delivery settings.");},()=>toast("Location is off for this app",true),{enableHighAccuracy:true,timeout:10000});return false;}
    case"preDlvTest":lmCall({action:"test"}).then(()=>toast("Lalamove keys work ✓")).catch(e=>toast(e.message,true));return false;
    case"preDlvHook":lmCall({action:"webhook_on"}).then(()=>toast("Live rider updates are on ✓")).catch(e=>toast(e.message,true));return false;
    case"preReady":{o.readyAt=Date.now();o.readyBy=API.me.name;if(o.status==="new")o.status="ready";API.log("Ready for pick up sent",`${o.no} ${o.customer}`);save();
      window.open(`https://wa.me/${waNum(o.phone)}?text=${encodeURIComponent(readyMsg(o))}`,"_blank");return;}
    case"preGrabSave":{const v=val("grab_"+o.id).trim();if(v&&!/^https?:\/\/\S+$/i.test(v)){toast("Paste the full Grab link (starts with https://)",true);return false;}
      o.grab=v?{link:v.replace(/^http:/i,"https:"),by:API.me.name,at:Date.now()}:null;if(!v)delete o.grab;API.log(v?"Grab link saved":"Grab link removed",o.no);save();toast(v?"Grab link saved":"Grab link removed");return;}
    case"preGrabSend":{if(!o.grab)return false;o.grab.sentAt=Date.now();o.grab.sentBy=API.me.name;API.log("Grab link sent",`${o.no} ${o.customer}`);save();
      window.open(`https://wa.me/${waNum(o.phone)}?text=${encodeURIComponent(grabMsg(o))}`,"_blank");return;}
    case"preLoyOn":DB.loyalty={...LOYALTY_DEFAULTS,...DB.loyalty,on:!(DB.loyalty&&DB.loyalty.on)};API.log("Loyalty points "+(DB.loyalty.on?"on":"off"),"");save();toast(DB.loyalty.on?"Loyalty points are on":"Loyalty points are off");return;
    case"preLoySave":{const n=Math.round(+val("lyN")),v=Math.round(parseFloat(val("lyV"))*100),st=val("lyS");
      if(!(n>=10&&n<=100000)||!(v>=100&&v<=100000)||!/^\d{4}-\d{2}-\d{2}$/.test(st)){toast("Check the numbers: points 10–100000, reward at least RM1, and a start date.",true);return false;}
      DB.loyalty={...LOYALTY_DEFAULTS,...DB.loyalty,need:n,value:v,start:st};API.log("Loyalty settings saved",`${n} points = ${RM(v)} off, from ${st}`);save();toast("Loyalty settings saved");return;}
    case"preLoyQ":ui.lpq=val("lyQ").trim();return;
    case"prePushOn":Push.on();return false;
    case"prePushOff":Push.off();return false;
    case"prePushTest":Push.test();return false;
    case"prePushPref":Push.pref(id);return false;
    case"preLink":copyText(FORM_URL());return false;
    case"preCopy":copyText(o.delivery.address);return false;
    case"preFee":{const r=API.setDeliveryFee(o.id,val("pfee_"+o.id));if(r.ok)toast(`Delivery ${RM(o.delivery.fee)} saved · total ${RM(orderTotal(o))}`);else toast(r.error,true);return;}
    case"preSend":{if(preNeedsFee(o))return false;o.sentAt=Date.now();o.sentBy=API.me.name;o.sentTotal=orderTotal(o);API.log("Total sent on WhatsApp",`${o.no} ${o.customer} · ${RM(o.sentTotal)}`);save();
      window.open(`https://wa.me/${waNum(o.phone)}?text=${encodeURIComponent(preMsg(o))}`,"_blank");return;}
    case"preQr":{if(preNeedsFee(o))return false;preShareQr(o).then(ok=>{if(ok){o.sentAt=Date.now();o.sentBy=API.me.name;o.sentTotal=orderTotal(o);API.log("Total + QR sent",`${o.no} ${o.customer} · ${RM(o.sentTotal)}`);save();render();}});return false;}
    case"prePaid":{const yes=id.endsWith(":yes");const r=API.setPay(o.id,yes?"paid":"pending");if(!r.ok){toast(r.error,true);return false;}if(yes)o.paidBy=API.me.name;else delete o.paidBy;save();toast(yes?`${o.no} marked as paid`:`${o.no} marked as not paid`);return;}
  }
  return undefined;}

/* ===== LOYALTY POINTS (same rule as loyalty_balance() on the server) =====
   1 point per RM1 of food on PAID direct orders from the start date; a reward reserves its points until the order is cancelled. */
const normPhone=t=>{let d=String(t||"").replace(/\D/g,"");if(d.startsWith("60"))d="0"+d.slice(2);else if(d&&!d.startsWith("0"))d="0"+d;return d;};
const orderPoints=o=>Math.floor(Math.max(0,itemsTotal(o)-redeemOff(o))/100*((DB.loyalty&&DB.loyalty.perRM)||1));
function loyaltyPoints(phone){const L=DB.loyalty||{},p=normPhone(phone);if(p.length<9)return 0;let earn=0,used=0;
  DB.orders.forEach(o=>{if(o.channel!=="direct"||o.status==="cancelled"||normPhone(o.phone)!==p)return;
    if(custPaid(o)&&o.date>=(L.start||"2000-01-01"))earn+=orderPoints(o);if(o.redeem&&o.redeem.points)used+=o.redeem.points;});return earn-used;}
function loyaltyCard(){if(!API.isOwner())return"";const L=Object.assign({...LOYALTY_DEFAULTS},DB.loyalty||{});const q=ui.lpq||"";
  return`<div class="card"><div class="row between"><h3 style="margin:0">⭐ Loyalty points</h3><div class="switch" style="gap:6px"><span class="muted">${L.on?"On":"Off"}</span><button class="${L.on?"on":""}" data-a="preLoyOn"></button></div></div>
   <div class="muted" style="margin:4px 0 10px">Customers log in on the order form with their phone number. RM1 of food = ${L.perRM} point (delivery not counted), only when the order is <b>Paid</b>.</div>
   <div class="grid3"><div class="field"><label>Points needed</label><input id="lyN" inputmode="numeric" value="${L.need}"></div>
    <div class="field"><label>Reward (RM off)</label><input id="lyV" inputmode="decimal" value="${s2d(L.value)}"></div>
    <div class="field"><label>Count from</label><input id="lyS" type="date" value="${esc(L.start)}"></div></div>
   <button class="btn sm block" data-a="preLoySave">Save loyalty settings</button>
   <div class="field" style="margin:12px 0 0"><label>Check a customer's points</label><div class="row" style="gap:6px"><input id="lyQ" type="tel" placeholder="Phone number" value="${esc(q)}" style="flex:1"><button class="btn sm sec" data-a="preLoyQ">Check</button></div>
   ${q?`<div class="note" style="margin-top:8px">${esc(q)}: <b>${loyaltyPoints(q).toLocaleString()} points</b> · ${DB.orders.filter(o=>o.channel==="direct"&&normPhone(o.phone)===normPhone(q)&&o.status!=="cancelled").length} orders</div>`:""}</div></div>`;}

/* ---- Lalamove to / from vendors & suppliers (DD, Kuekas, ayam supplier…) ----
   Owner saves the places (address, map point, contact) in kv 'delivery'.places.
   Owner and kitchen staff tap "Book Lalamove now": the price shows first, then the rider is booked. */
const PLACES=()=>Array.isArray(DB.delivery&&DB.delivery.places)?DB.delivery.places:[];
const placeOf=id=>PLACES().find(p=>p.id===id);
const placeMissing=p=>{const m=[];if(!(Number(p.lat)&&Number(p.lng)))m.push("map point");if(String(p.address||"").trim().length<5)m.push("address");if(String(p.phone||"").replace(/\D/g,"").length<9)m.push("phone");return m;};
const outletById=id=>OUTLETS().find(x=>x.id===id)||OUTLETS()[0];
const placeRoute=(p,loc)=>{const o=outletShort(outletById(loc||p.loc||"hq"));return p.dir==="from"?`${esc(p.name)} → ${esc(o)}`:`${esc(o)} → ${esc(p.name)}`;};
const klDay=t=>new Date(t).toLocaleDateString("en-CA",{timeZone:"Asia/Kuala_Lumpur"});
function placeBookings(pid){const t=today();
  return(DB.dlv||[]).filter(d=>String(d.order_id||"").startsWith(`place:${pid}:`)&&(klDay(d.booked_at||0)===t||["ASSIGNING_DRIVER","ON_GOING","PICKED_UP"].includes(d.status)))
    .sort((a,b)=>String(b.booked_at).localeCompare(String(a.booked_at)));}
function placeMsg(p,d){const m=d.meta||{},to=m.dir!=="from";
  return[`Hi ${p.contact||p.name}, ${to?"your Aunty Tauhu order is coming with Lalamove 🛵":"a Lalamove rider is coming to collect for Aunty Tauhu 🛵"}`,
    ...(m.item?[`Items: ${m.item}`]:[]),...(d.driver&&d.driver.name?[`Rider: ${d.driver.name}${d.driver.plate?` (${d.driver.plate})`:""}${d.driver.phone?` · ${d.driver.phone}`:""}`]:[]),
    ...(d.share_link?[`Live map: ${d.share_link}`]:[]),``,`Thank you!`].join("\n");}
function placeDlvBox(p,d){const[l,c]=LM_LABEL[d.status]||[d.status,"b-navy"],live=!LM_DEAD.includes(d.status)&&d.status!=="COMPLETED",busy=ui.lmBusy===d.order_id,m=d.meta||{};
  return`<div class="lmbox"><div class="row between"><b>${esc(m.dir==="from"?`${p.name} → ${m.outlet||"HQ"}`:`${m.outlet||"HQ"} → ${p.name}`)}</b><span class="badge ${c}">${l}</span></div>
   ${d.driver&&d.driver.name?`<div style="margin-top:6px">🛵 <b>${esc(d.driver.name)}</b> ${esc(d.driver.plate||"")} ${d.driver.phone?`· <a href="tel:${esc(d.driver.phone)}">${esc(d.driver.phone)}</a>`:""}</div>`:""}
   <div class="muted" style="margin-top:4px">${m.item?`${esc(m.item)} · `:""}Lalamove RM${s2d(d.price||0)}${d.priority_fee?` + tip RM${s2d(d.priority_fee)}`:""} · booked ${d.booked_at?fmtT(d.booked_at):""} by ${esc(d.booked_by||"")}</div>
   ${live?`${p.phone?`<button class="btn wa block" style="margin-top:8px" data-a="prePlWa" data-id="${esc(d.order_id)}">WhatsApp the Lalamove link to ${esc(p.name)}</button>`:""}
   <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><button class="btn sm sec" data-a="prePlRefresh" data-id="${esc(d.order_id)}" ${busy?"disabled":""}>↻ Update</button>
    ${d.share_link?`<a class="btn sm sec" style="text-decoration:none" href="${esc(d.share_link)}" target="_blank" rel="noopener">Live map</a>`:""}
    ${d.status==="ASSIGNING_DRIVER"?`<button class="btn sm sec" data-a="prePlTip" data-id="${esc(d.order_id)}" ${busy?"disabled":""}>Tip rider +RM2</button><button class="btn sm ghost" style="color:var(--red)" data-a="prePlCancel" data-id="${esc(d.order_id)}" ${busy?"disabled":""}>Cancel booking</button>`:""}</div>`:""}</div>`;}
function placeCard(p){const ty=(ui.plTyped||{})[p.id]||{},itm=ty.item!=null?ty.item:(p.item||""),lsel=ty.loc||p.loc||"hq",miss=placeMissing(p),own=API.isOwner(),busy=ui.lmBusy===p.id,outs=OUTLETS(),bk=placeBookings(p.id);
  const live=bk.some(d=>["ASSIGNING_DRIVER","ON_GOING","PICKED_UP"].includes(d.status));
  return`<div class="card pcard" style="margin-bottom:12px"><div class="row between" style="align-items:flex-start"><div><b style="font-size:16.5px">${esc(p.name)}</b>
     <div class="muted">${p.dir==="from"?"Collect from here":"Send to here"}${p.contact?` · ${esc(p.contact)}`:""}${p.phone?` · ${esc(p.phone)}`:""}</div></div>
     ${own?`<button class="btn sm ghost" data-a="prePlEdit" data-id="${esc(p.id)}">Edit</button>`:""}</div>
   ${p.address?`<div class="muted" style="margin-top:4px">📍 ${esc(p.address)}</div>`:""}
   ${miss.length?`<div class="note" style="margin:10px 0 0">Needs ${miss.join(", ")} before booking. ${own?"Tap <b>Edit</b>.":"Ask the owner to add it."}</div>`
   :`<div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">${outs.length>1?`<select id="plL_${esc(p.id)}" style="flex:1;min-width:130px;padding:10px;border-radius:10px;border:1px solid var(--b300);background:#fff;font:inherit">${outs.map(o=>`<option value="${esc(o.id)}" ${lsel===o.id?"selected":""}>${p.dir==="from"?"To":"From"} ${esc(outletShort(o))}</option>`).join("")}</select>`:""}
      <input id="plI_${esc(p.id)}" style="flex:2;min-width:150px;padding:10px;border-radius:10px;border:1px solid var(--b300);font:inherit" placeholder="Items (optional)" value="${esc(itm)}"></div>
    <button class="btn block" style="margin-top:8px" data-a="prePlBook" data-id="${esc(p.id)}" ${busy||!LM_ON()?"disabled":""}>${busy?"Checking Lalamove…":live?"Book another Lalamove":`Book Lalamove now · ${placeRoute(p)}`}</button>
    <div class="muted" style="text-align:center;margin-top:4px">Rider comes now. You'll see the price before it's booked.</div>`}
   ${bk.map(d=>placeDlvBox(p,d)).join("")}</div>`;}
function placesSection(){const P=PLACES(),own=API.isOwner();
  return`${LM_ON()?"":`<div class="note">Lalamove is off. ${own?"Turn it on in Settings → Delivery.":"Ask the owner to turn it on."}</div>`}
  ${P.length?P.map(placeCard).join(""):`<div class="card empty">${own?"Add DD, Kuekas or your ayam supplier once (address, map point, phone). Then you or the kitchen can book a rider with one tap.":"No places yet. Ask the owner to add DD / Kuekas."}</div>`}
  ${own?`<button class="btn ghost block" data-a="prePlEdit" data-id="">+ Add place</button>`:""}`;}
function sendView(){return`<p class="muted" style="margin-top:0">Food ready? Book a Lalamove rider to the vendor in one tap.</p>${placesSection()}`;}
function placeSheet(s,err){const p=s.draft||(s.id?placeOf(s.id)||{}:{dir:"to",loc:"hq"}),outs=OUTLETS();
  const vs=(DB.vendors||[]).filter(v=>v.active).map(v=>v.name).filter(n=>!PLACES().some(x=>x.name===n));
  return`<h2>${s.id?`Edit ${esc(p.name||"place")}`:"Add Lalamove place"}</h2>${err}
  <div class="field"><label>Name</label><input id="plN" value="${esc(p.name||"")}" placeholder="e.g. DD, Kuekas, Ayam supplier" list="plVend"><datalist id="plVend">${vs.map(n=>`<option value="${esc(n)}">`).join("")}</datalist></div>
  <div class="field"><label>Rider goes</label><select id="plD"><option value="to" ${p.dir!=="from"?"selected":""}>From our shop → to this place (send food)</option><option value="from" ${p.dir==="from"?"selected":""}>From this place → to our shop (collect, e.g. ayam)</option></select></div>
  ${outs.length>1?`<div class="field"><label>Our shop (usual)</label><select id="plL">${outs.map(o=>`<option value="${esc(o.id)}" ${(p.loc||"hq")===o.id?"selected":""}>${esc(o.name)}</option>`).join("")}</select></div>`:""}
  <div class="field"><label>Find the place</label>
   <div class="row" style="gap:6px"><input id="plQ" style="flex:1" placeholder="Shop name or area, e.g. Kuekas Puchong" enterkeyhint="search" onkeydown="if(event.key==='Enter'){event.preventDefault();plFind();}"><button class="btn sm" data-a="prePlFind">Search</button></div>
   <div class="plres" id="plRes"></div>
   <div id="plMap" style="margin-top:8px;min-height:60px"></div>
   <div class="hint" id="plPinNote">${p.lat||p.ll?"📍 Pin set. Drag the pin or tap the map to move it.":"Search, then tap the right result. Drag the pin onto the shop if it's a bit off."}</div>
   <button class="btn sm sec" style="margin-top:6px" data-a="prePlHere">📍 I'm at the place now: use my location</button></div>
  <div class="field"><label>Address (for the rider)</label><textarea id="plA" rows="2" placeholder="Filled in when you pick a result. You can edit it.">${esc(p.address||"")}</textarea></div>
  <details style="margin:-4px 0 12px"><summary class="muted" style="font-size:13px">Map point numbers</summary>
   <input id="plLL" inputmode="decimal" style="margin-top:6px" placeholder="e.g. 3.03512, 101.62188" value="${esc(p.ll!=null?p.ll:p.lat&&p.lng?`${p.lat}, ${p.lng}`:"")}" oninput="const l=parseLL(this.value);if(l)plSetLL(l[0],l[1],true,true)">
   <button class="btn sm sec" style="margin-top:6px" data-a="prePlMap">Check on Google Maps</button></details>
  <div class="grid2"><div class="field"><label>Contact name</label><input id="plC" value="${esc(p.contact||"")}" placeholder="Who receives"></div>
   <div class="field"><label>Phone</label><input id="plP" inputmode="tel" value="${esc(p.phone||"")}" placeholder="012-345 6789"></div></div>
  <div class="field"><label>Usual items (optional)</label><input id="plI" value="${esc(p.item||"")}" placeholder="e.g. 10 packs tauhu"></div>
  <div class="field"><label>Note for the rider (optional)</label><input id="plR" value="${esc(p.note||"")}" placeholder="e.g. Pass to cashier"></div>
  <button class="btn block" data-a="prePlSave" data-id="${esc(s.id||"")}">Save</button>
  ${s.id?`<button class="btn ghost block" style="margin-top:8px;color:var(--red)" data-a="prePlDel" data-id="${esc(s.id)}">Remove this place</button>`:""}`;}
function parseLL(v){const m=String(v||"").match(/(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{2,3}\.\d+)/);if(!m)return null;const la=+m[1],lg=+m[2];return la>0.8&&la<7.5&&lg>99.5&&lg<119.5?[la,lg]:null;}
async function plBook(p){const sel=document.getElementById("plL_"+p.id),inp=document.getElementById("plI_"+p.id);
  const loc=sel?sel.value:(p.loc||"hq"),item=inp?inp.value.trim().slice(0,200):"";
  ui.plTyped=Object.assign(ui.plTyped||{},{[p.id]:{loc,item}}); // keep what staff typed when the page redraws
  ui.lmBusy=p.id;render();
  try{let r=await lmCall({action:"book_place",place_id:p.id,loc,item});
    let tries=0;
    while(r.need_confirm&&tries<3){tries++;ui.lmBusy=null;render();
      if(!confirm(`Lalamove ${placeRoute(p,loc).replace(/&amp;/g,"&")} costs RM${s2d(r.price)} now. A rider will come straight away.\n\nBook it?`))return;
      ui.lmBusy=p.id;render();r=await lmCall({action:"book_place",place_id:p.id,loc,item,confirm:true,max:r.price});}
    if(!r.delivery)return;
    lmKeep(r.delivery);delete ui.plTyped[p.id];API.log("Lalamove booked",`${p.name} · RM${s2d(r.delivery.price||0)}`);save();toast(`Lalamove booked to ${p.dir==="from"?"collect from":""} ${p.name}`.replace("  "," "));}
  catch(e){toast(e.message||"Couldn't reach Lalamove",true);}
  finally{ui.lmBusy=null;render();}}
async function plDo(a,did){const d=(DB.dlv||[]).find(x=>x.order_id===did);if(!d)return;const nm=(d.meta&&d.meta.name)||"vendor";
  if(a==="cancel"&&!confirm("Cancel this Lalamove booking?"))return;
  ui.lmBusy=did;render();
  try{if(a==="refresh"){const r=await lmCall({action:"refresh",order_id:did});lmKeep(r.delivery);toast("Updated");}
    else if(a==="tip"){const r=await lmCall({action:"priority",order_id:did,amount:2});lmKeep(r.delivery);API.log("Lalamove tip",`${nm} +RM2`);save();toast("Tip RM2 added");}
    else if(a==="cancel"){const r=await lmCall({action:"cancel",order_id:did});lmKeep(r.delivery);API.log("Lalamove cancelled",nm);save();toast("Booking cancelled");}}
  catch(e){toast(e.message||"Couldn't reach Lalamove",true);}
  finally{ui.lmBusy=null;render();}}
function placeClick(a,id){
  switch(a){
    case"prePlBook":{const p=placeOf(id);if(p)plBook(p);return false;}
    case"prePlRefresh":plDo("refresh",id);return false;
    case"prePlTip":plDo("tip",id);return false;
    case"prePlCancel":plDo("cancel",id);return false;
    case"prePlWa":{const d=(DB.dlv||[]).find(x=>x.order_id===id),p=d&&placeOf((d.meta||{}).place||String(id).split(":")[1]);if(!d||!p)return false;
      API.log("Lalamove link sent",p.name);save();window.open(`https://wa.me/${waNum(p.phone)}?text=${encodeURIComponent(placeMsg(p,d))}`,"_blank");return false;}
    case"prePlEdit":if(!API.isOwner())return false;PLRES=[];ui.sheet={type:"place",id:id||""};return;
    case"prePlHere":{if(!navigator.geolocation){toast("This phone can't share location",true);return false;}
      navigator.geolocation.getCurrentPosition(pos=>{plSetLL(pos.coords.latitude,pos.coords.longitude,true);toast("Location added");},()=>toast("Couldn't get your location. Allow location for this app.",true),{enableHighAccuracy:true,timeout:15000});return false;}
    case"prePlFind":plFind();return false;
    case"prePlPick":{const x=(PLRES||[])[+id];if(!x)return false;plSetLL(x.lat,x.lng,true);const a=document.getElementById("plA");if(a)a.value=x.label;
      const n=document.getElementById("plN");if(n&&!n.value.trim())n.value=x.title.slice(0,60);const b=document.getElementById("plRes");if(b)b.innerHTML="";toast("Place set. Check the pin on the map.");return false;}
    case"prePlMap":{const ll=parseLL(val("plLL"));if(!ll){toast("Paste the latitude, longitude first",true);return false;}window.open(`https://www.google.com/maps?q=${ll[0]},${ll[1]}`,"_blank");return false;}
    case"prePlSave":{if(!API.isOwner())return false;const nm=val("plN").trim(),ad=val("plA").trim(),ll=parseLL(val("plLL")),ph=val("plP").trim();
      const bad=!nm?"Please enter a name.":ad.length<5?"Please enter the address.":!ll?"Please add the map point (latitude, longitude in Malaysia).":ph.replace(/\D/g,"").length<9?"Please enter the contact's phone number.":"";
      if(bad){const sl=document.getElementById("plL");ui.sheet.draft={name:nm,dir:val("plD"),loc:sl?sl.value:"hq",address:ad,ll:val("plLL"),contact:val("plC"),phone:ph,item:val("plI"),note:val("plR")};ui.sheet.error=bad;return;}
      const list=PLACES().slice(),pid=id||("pl"+uid()),old=placeOf(pid)||{},sel=document.getElementById("plL");
      const p={...old,id:pid,name:nm.slice(0,60),dir:val("plD")==="from"?"from":"to",loc:sel?sel.value:(old.loc||"hq"),address:ad.slice(0,300),lat:ll[0],lng:ll[1],
        contact:val("plC").trim().slice(0,60),phone:ph.slice(0,20),item:val("plI").trim().slice(0,200),note:val("plR").trim().slice(0,300)};
      const i=list.findIndex(x=>x.id===pid);if(i>=0)list[i]=p;else list.push(p);
      DB.delivery=Object.assign({...DELIVERY_DEFAULTS},DB.delivery,{places:list});API.log(i>=0?"Lalamove place edited":"Lalamove place added",nm);save();ui.sheet=null;toast("Saved");return;}
    case"prePlDel":{if(!API.isOwner())return false;const p=placeOf(id);if(!p||!confirm(`Remove ${p.name}?`))return false;
      DB.delivery=Object.assign({...DELIVERY_DEFAULTS},DB.delivery,{places:PLACES().filter(x=>x.id!==id)});API.log("Lalamove place removed",p.name);save();ui.sheet=null;toast("Removed");return;}
  }
  return null;}

/* place finder, like the Lalamove app: search a name, tap a result, fine-tune the pin on the map */
let PLMAP=null,PLPIN=null,PLBOX=null,LEAF=null,PLRES=[];
const LEAF_URL="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min";
function needLeaflet(){if(window.L)return Promise.resolve();if(LEAF)return LEAF;
  LEAF=new Promise((ok,no)=>{const c=document.createElement("link");c.rel="stylesheet";c.href=LEAF_URL+".css";document.head.appendChild(c);
    const s=document.createElement("script");s.src=LEAF_URL+".js";s.onload=ok;s.onerror=()=>{LEAF=null;no(new Error("map"));};document.head.appendChild(s);});return LEAF;}
function plSetLL(la,lg,fly,keepField){if(!keepField){const i=document.getElementById("plLL");if(i)i.value=`${(+la).toFixed(6)}, ${(+lg).toFixed(6)}`;}
  const n=document.getElementById("plPinNote");if(n)n.textContent="📍 Pin set. Drag the pin or tap the map to move it.";
  if(!PLMAP||!window.L)return;
  if(!PLPIN){PLPIN=L.marker([la,lg],{draggable:true}).addTo(PLMAP);PLPIN.on("dragend",()=>{const p=PLPIN.getLatLng();plSetLL(p.lat,p.lng,false);});}else PLPIN.setLatLng([la,lg]);
  if(fly)PLMAP.setView([la,lg],17);}
async function mountPlaceMap(){const slot=document.getElementById("plMap");if(!slot)return;
  if(PLRES.length){const b=document.getElementById("plRes");if(b&&!b.innerHTML)b.innerHTML=plResHtml();}
  try{await needLeaflet();}catch(e){slot.innerHTML=`<div class="muted" style="padding:8px 2px">The map couldn't load. Search still works.</div>`;return;}
  const sl=document.getElementById("plMap");if(!sl)return;
  if(!PLBOX){PLBOX=document.createElement("div");PLBOX.style.cssText="height:230px;border-radius:12px;overflow:hidden;border:1px solid var(--b200)";}
  sl.innerHTML="";sl.appendChild(PLBOX);
  const ll=parseLL(val("plLL")),d=DB.delivery||{},c=ll||[d.pickupLat||3.0068,d.pickupLng||101.5987];
  if(!PLMAP){PLMAP=L.map(PLBOX,{zoomControl:true}).setView(c,ll?17:12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"&copy; OpenStreetMap"}).addTo(PLMAP);
    PLMAP.on("click",e=>plSetLL(e.latlng.lat,e.latlng.lng,false));}
  else PLMAP.setView(c,ll?17:12);
  if(PLPIN){PLPIN.remove();PLPIN=null;}if(ll)plSetLL(ll[0],ll[1],false,true);
  setTimeout(()=>{try{PLMAP.invalidateSize();}catch(e){}},60);}
const plResHtml=()=>PLRES.map((x,i)=>`<button class="plr" data-a="prePlPick" data-id="${i}"><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></button>`).join("");
async function plFind(){const q=val("plQ").trim(),box=document.getElementById("plRes");if(!box)return;
  if(q.length<3){toast("Type the shop name or area",true);return;}
  box.innerHTML=`<div class="muted" style="padding:10px">Searching…</div>`;
  const d=DB.delivery||{},la=d.pickupLat||3.0068,lo=d.pickupLng||101.5987;let R=[];
  try{const r=await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=10&lang=en&lat=${la}&lon=${lo}`);const j=await r.json();
    R=(j.features||[]).filter(f=>f&&f.properties&&f.properties.countrycode==="MY"&&f.geometry).map(f=>{const p=f.properties,st=[p.housenumber,p.street].filter(Boolean).join(" ");
      const title=p.name||st||p.city||"";const sub=[...new Set([p.name?st:"",p.district||p.locality,p.city,p.postcode,p.state].filter(Boolean))].filter(x=>x!==title).join(", ");
      return{title,sub,label:[title,sub].filter(Boolean).join(", "),lat:+f.geometry.coordinates[1],lng:+f.geometry.coordinates[0]};}).filter(x=>x.title);}catch(e){}
  if(!R.length){try{const r=await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=8&countrycodes=my&q=${encodeURIComponent(q)}`,{headers:{"Accept-Language":"en"}});const j=await r.json();
    R=(j||[]).map(x=>{const parts=String(x.display_name||"").split(", ");return{title:parts[0],sub:parts.slice(1).filter(p=>p!=="Malaysia").join(", "),label:parts.filter(p=>p!=="Malaysia").join(", "),lat:+x.lat,lng:+x.lon};});}catch(e){}}
  PLRES=R.slice(0,8);
  const b=document.getElementById("plRes");if(!b)return;
  b.innerHTML=PLRES.length?plResHtml():`<div class="note" style="margin:0">Not found. Try the area name (e.g. "Bandar Puteri Puchong"), then drag the pin onto the shop.</div>`;}
