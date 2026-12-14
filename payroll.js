/* ============ PAYROLL (Gaji) — owner only ============
   Staff list, leave / MC / advances marked by the owner, a payslip per staff per month.
   EPF, SOCSO, EIS, LINDUNG (SKBBK) and PCB are TYPED by the owner from the KWSP / PERKESO
   portals — the app never calculates them, so the payslip always matches the official figures.
   Tables (owner only): pay_staff, pay_marks, pay_slips  (see supabase/payroll.sql) */
const PAY_COLL={payStaff:"pay_staff",payMarks:"pay_marks",paySlips:"pay_slips"};
const payEmpty=()=>({payStaff:[],payMarks:[],paySlips:[]});
const PAY_TYPES={monthly:"Monthly salary",daily:"Daily rate",hourly:"Hourly rate"};
const PAY_UNIT={monthly:"/ month",daily:"/ day",hourly:"/ hour"};
/* kinds of marks: paid = still paid that day; ded = deducted from monthly salary */
const MARKS={AL:{l:"Annual leave",s:"Leave",paid:true,b:"b-navy"},MC:{l:"MC (sick leave)",s:"MC",paid:true,b:"b-amber"},PH:{l:"Public holiday",s:"PH",paid:true,b:"b-green"},
  UL:{l:"Unpaid leave",s:"Unpaid",paid:false,b:"b-red"},ABS:{l:"Absent",s:"Absent",paid:false,b:"b-red"},ADV:{l:"Salary advance",s:"Advance",money:true,b:"b-sand"}};
/* employee deductions typed by the owner, then employer contributions (for cost only) */
const STAT_EE=[["epf","EPF (KWSP) - employee"],["socso","SOCSO (PERKESO) - employee"],["eis","EIS (SIP) - employee"],["lindung","LINDUNG 24 Jam (SKBBK)"],["pcb","PCB / income tax"]];
const STAT_ER=[["erEpf","EPF - employer"],["erSocso","SOCSO - employer"],["erEis","EIS - employer"]];
const MON=["January","February","March","April","May","June","July","August","September","October","November","December"];
const monTxt=m=>`${MON[+m.slice(5,7)-1]} ${m.slice(0,4)}`;
const monShift=(m,n)=>{let y=+m.slice(0,4),mo=+m.slice(5,7)-1+n;y+=Math.floor(mo/12);mo=((mo%12)+12)%12;return`${y}-${String(mo+1).padStart(2,"0")}`;};
const payStaffOf=id=>(DB.payStaff||[]).find(s=>s.id===id);
const payMarksOf=(sid,m)=>(DB.payMarks||[]).filter(x=>x.staffId===sid&&String(x.date).startsWith(m)).sort((a,b)=>a.date.localeCompare(b.date));
const paySlipOf=(sid,m)=>(DB.paySlips||[]).find(x=>x.id===`${m}_${sid}`);
const hrs=v=>{const n=parseFloat(String(v??"").replace(",","."));return isFinite(n)&&n>=0?Math.round(n*100)/100:0;};
const senOr0=v=>{const s=toSen(v);return s==null?0:s;};
/* default OT rate: 1.5 x hourly rate (monthly: salary / working days / hours a day) */
function payHourly(st){const days=st.days||26,h=st.hoursDay||8;return st.type==="hourly"?st.rate:st.type==="daily"?Math.round(st.rate/h):Math.round(st.rate/days/h);}
const payOtRate=st=>st.otRate||Math.round(payHourly(st)*1.5);

/* the numbers for one staff in one month (slip may be missing = not started) */
function payCalc(st,m,sl){sl=sl||{};const mk=payMarksOf(st.id,m),cnt=k=>mk.filter(x=>x.kind===k).length;
  const paidLeave=cnt("AL")+cnt("MC")+cnt("PH"),unpaid=cnt("UL")+cnt("ABS"),adv=mk.filter(x=>x.kind==="ADV").reduce((a,x)=>a+(x.amt||0),0);
  let basic=0,unpaidDed=0,basicNote="";
  if(st.type==="monthly"){basic=st.rate;const dr=st.rate/(st.days||26);unpaidDed=Math.round(dr*unpaid);basicNote=unpaid?`${unpaid} unpaid day${unpaid>1?"s":""} x ${RM(Math.round(dr))}`:"";}
  else if(st.type==="daily"){const d=hrs(sl.days);basic=Math.round(st.rate*(d+paidLeave));basicNote=`${d} day${d===1?"":"s"} worked${paidLeave?` + ${paidLeave} paid leave`:""} x ${RM(st.rate)}`;}
  else{const h=hrs(sl.hours);basic=Math.round(st.rate*h);basicNote=`${h} hour${h===1?"":"s"} x ${RM(st.rate)}`;}
  const otH=hrs(sl.otH),otRate=sl.otRate!=null?sl.otRate:payOtRate(st),ot=Math.round(otH*otRate);
  const allow=(sl.allow||st.allow||[]).filter(a=>a&&a.n&&a.a),allowT=allow.reduce((a,x)=>a+x.a,0);
  const bonus=sl.bonus||0,comm=sl.comm||0;
  const gross=basic-unpaidDed+ot+allowT+bonus+comm;
  const other=(sl.other||[]).filter(a=>a&&a.n&&a.a),otherT=other.reduce((a,x)=>a+x.a,0);
  const stat=STAT_EE.reduce((a,[k])=>a+(sl[k]||0),0),er=STAT_ER.reduce((a,[k])=>a+(sl[k]||0),0);
  const ded=stat+adv+otherT,net=gross-ded;
  return{mk,paidLeave,unpaid,adv,basic,unpaidDed,basicNote,otH,otRate,ot,allow,allowT,bonus,comm,gross,other,otherT,stat,er,ded,net,cost:gross+er,
    cnt:{AL:cnt("AL"),MC:cnt("MC"),PH:cnt("PH"),UL:cnt("UL"),ABS:cnt("ABS")},advN:cnt("ADV")};}

/* ---------- page ---------- */
function payView(){if(!API.isOwner())return`<div class="card empty">Owner only.</div>`;
  const m=ui.payM||(ui.payM=today().slice(0,7)),S=(DB.payStaff||[]).filter(s=>s.active!==false||paySlipOf(s.id,m)).sort((a,b)=>a.name.localeCompare(b.name));
  if(DB.payMissing)return`<div class="note">Payroll tables are not set up yet. Ask Claude to run supabase/payroll.sql.</div>`;
  const rows=S.map(s=>{const sl=paySlipOf(s.id,m),c=payCalc(s,m,sl);return{s,sl,c};});
  const T=rows.reduce((a,{sl,c})=>{if(sl){a.net+=c.net;a.gross+=c.gross;a.er+=c.er;a.stat+=c.stat;a.cost+=c.cost;a.n++;if(sl.status==="paid")a.paid++;}return a;},{net:0,gross:0,er:0,stat:0,cost:0,n:0,paid:0});
  const mk=(DB.payMarks||[]).filter(x=>String(x.date).startsWith(m)).sort((a,b)=>a.date.localeCompare(b.date)||String(payStaffOf(a.staffId)?.name).localeCompare(String(payStaffOf(b.staffId)?.name)));
  return`<div class="row between" style="margin:2px 0 10px"><button class="btn sm sec" data-a="payMon" data-id="-1" aria-label="Previous month">‹</button><b style="font-size:17px">${monTxt(m)}</b><button class="btn sm sec" data-a="payMon" data-id="1" aria-label="Next month">›</button></div>
  <div class="grid2" style="margin-bottom:12px"><div class="stat hl"><div class="l">Net pay to staff</div><div class="v">${RM(T.net)}</div><div class="s">${T.paid}/${T.n} paid${S.length>T.n?` · ${S.length-T.n} not started`:""}</div></div>
   <div class="stat"><div class="l">Total staff cost</div><div class="v">${RM(T.cost)}</div><div class="s">Gross ${RM(T.gross)} + employer ${RM(T.er)}</div></div></div>
  <div class="row" style="gap:8px;margin-bottom:12px;flex-wrap:wrap"><button class="btn" style="flex:1" data-a="payMark" data-id="">+ Leave / MC / advance</button><button class="btn sec" style="flex:1" data-a="payStaffEdit" data-id="">+ Add staff</button></div>
  <div class="lhead"><h3>Staff</h3><span>${S.length}</span></div>
  ${S.length?`<div class="card list">${rows.map(({s,sl,c})=>`<button class="item" data-a="paySlip" data-id="${s.id}"><div class="grow"><b>${esc(s.name)}</b> ${!sl?`<span class="badge b-sand">Not started</span>`:sl.status==="paid"?`<span class="badge b-green">Paid</span>`:`<span class="badge b-amber">Draft</span>`}${s.active===false?` <span class="badge b-navy">Inactive</span>`:""}
     <div class="muted">${esc(s.position||PAY_TYPES[s.type])} · ${RM(s.rate)} ${PAY_UNIT[s.type]}</div>
     ${c.mk.length?`<div class="muted">${Object.entries(c.cnt).filter(([,n])=>n).map(([k,n])=>`${MARKS[k].s} ${n}`).concat(c.advN?[`Advance ${RM(c.adv)}`]:[]).join(" · ")}</div>`:""}</div>
     <div style="text-align:right"><b>${sl?RM(c.net):"–"}</b><div class="muted" style="font-size:11.5px">net pay</div></div></button>`).join("")}</div>`
   :`<div class="card empty">Add your staff first: name, monthly / daily / hourly pay, usual allowances.</div>`}
  ${T.n?`<button class="btn ghost block" style="margin-top:10px" data-a="paySumPdf">Download ${monTxt(m)} payroll summary (PDF)</button>`:""}
  <div class="lhead" style="margin-top:18px"><h3>Leave, MC & advances</h3><span>${mk.length}</span></div>
  ${mk.length?`<div class="card list">${mk.map(x=>`<div class="item"><div class="grow"><b>${esc(payStaffOf(x.staffId)?.name||"?")}</b> <span class="badge ${MARKS[x.kind].b}">${MARKS[x.kind].l}</span>
     <div class="muted">${dayName(x.date).slice(0,3)}, ${fmtD(x.date)}${x.kind==="ADV"?` · ${RM(x.amt||0)}`:""}${x.note?` · ${esc(x.note)}`:""}</div></div>
     <button class="btn sm ghost" data-a="payMarkDel" data-id="${x.id}" aria-label="Remove">✕</button></div>`).join("")}</div>`
   :`<div class="card empty" style="padding:14px">Nothing marked in ${monTxt(m)}.</div>`}
  <p class="muted" style="margin-top:12px">EPF, SOCSO, EIS, LINDUNG and PCB: type the amounts from the KWSP / PERKESO portals inside each payslip. The app doesn't calculate them, so the payslip matches the official figures.</p>`;}

/* ---------- sheets ---------- */
function paySheet(s,err){if(!API.isOwner())return"";
  if(s.type==="payStaff")return payStaffSheet(s,err);if(s.type==="payMark")return payMarkSheet(s,err);if(s.type==="paySlip")return paySlipSheet(s,err);return"";}
function payStaffSheet(s,err){const st=s.draft||(s.id?payStaffOf(s.id):null)||{type:"monthly",days:26,hoursDay:8,allow:[],active:true};
  const al=[...(st.allow||[]),{n:"",a:0},{n:"",a:0}].slice(0,Math.max(3,(st.allow||[]).length+1));
  const m2=v=>v?s2d(v):"";
  return`<h2>${s.id?`Edit ${esc(st.name||"staff")}`:"Add staff"}</h2>${err}
  <div class="field"><label>Name</label><input id="psN" value="${esc(st.name||"")}"></div>
  <div class="grid2"><div class="field"><label>Position</label><input id="psPos" value="${esc(st.position||"")}" placeholder="e.g. Kitchen"></div>
   <div class="field"><label>Phone (WhatsApp)</label><input id="psPh" inputmode="tel" value="${esc(st.phone||"")}"></div></div>
  <div class="grid2"><div class="field"><label>Pay type</label><select id="psT">${Object.entries(PAY_TYPES).map(([k,l])=>`<option value="${k}" ${st.type===k?"selected":""}>${l}</option>`).join("")}</select></div>
   <div class="field"><label>Rate (RM)</label><input id="psR" inputmode="decimal" value="${m2(st.rate)}" placeholder="e.g. 1700.00"></div></div>
  <div class="grid3"><div class="field"><label>Work days / month</label><input id="psD" inputmode="numeric" value="${st.days||26}"></div>
   <div class="field"><label>Hours / day</label><input id="psH" inputmode="decimal" value="${st.hoursDay||8}"></div>
   <div class="field"><label>OT RM / hour</label><input id="psOT" inputmode="decimal" value="${m2(st.otRate)}" placeholder="auto"></div></div>
  <div class="hint" style="margin:-6px 0 12px">Monthly salary: unpaid leave / absent days are taken off at salary ÷ work days. OT "auto" = 1.5 × hourly rate.</div>
  <label style="font-weight:700;font-size:14px">Usual allowances (each month)</label>
  ${al.map((a,i)=>`<div class="row" style="gap:6px;margin-top:6px"><input id="psAn${i}" style="flex:2" placeholder="e.g. Meal / Transport" value="${esc(a.n||"")}"><input id="psAa${i}" style="flex:1" inputmode="decimal" placeholder="RM" value="${m2(a.a)}"></div>`).join("")}
  <input type="hidden" id="psAc" value="${al.length}">
  <div class="grid2" style="margin-top:12px"><div class="field"><label>Bank</label><input id="psB" value="${esc(st.bank||"")}" placeholder="e.g. Maybank"></div>
   <div class="field"><label>Account no.</label><input id="psA" inputmode="numeric" value="${esc(st.acct||"")}"></div></div>
  <div class="field"><label>Start date</label><input id="psS" type="date" value="${esc(st.start||"")}"></div>
  <div class="field"><label><input type="checkbox" id="psAct" ${st.active!==false?"checked":""} style="width:auto;margin-right:6px">Active (still working)</label></div>
  <button class="btn block" data-a="payStaffSave" data-id="${esc(s.id||"")}">Save</button>
  ${s.id?`<button class="btn ghost block" style="margin-top:8px;color:var(--red)" data-a="payStaffDel" data-id="${esc(s.id)}">Delete staff</button>`:""}`;}
function payMarkSheet(s,err){const S=(DB.payStaff||[]).filter(x=>x.active!==false),d=s.draft||{staffId:s.staffId||"",kind:"MC",from:today(),to:today()};
  if(!S.length)return`<h2>Leave / MC / advance</h2><div class="card empty">Add staff first.</div>`;
  return`<h2>Leave / MC / advance</h2>${err}
  <div class="field"><label>Staff</label><select id="pmS">${S.map(x=>`<option value="${x.id}" ${d.staffId===x.id?"selected":""}>${esc(x.name)}</option>`).join("")}</select></div>
  <div class="field"><label>What</label><select id="pmK" onchange="document.getElementById('pmMoney').style.display=this.value==='ADV'?'':'none';document.getElementById('pmTo').style.display=this.value==='ADV'?'none':''">${Object.entries(MARKS).map(([k,v])=>`<option value="${k}" ${d.kind===k?"selected":""}>${v.l}${v.money?"":v.paid?" (paid)":" (no pay)"}</option>`).join("")}</select></div>
  <div class="grid2"><div class="field"><label>Date${d.kind==="ADV"?"":" (from)"}</label><input id="pmF" type="date" value="${esc(d.from)}"></div>
   <div class="field" id="pmTo" ${d.kind==="ADV"?'style="display:none"':""}><label>To (same day = 1 day)</label><input id="pmT" type="date" value="${esc(d.to||d.from)}"></div></div>
  <div class="field" id="pmMoney" ${d.kind==="ADV"?"":'style="display:none"'}><label>Amount (RM)</label><input id="pmA" inputmode="decimal" value="${esc(d.amt||"")}" placeholder="e.g. 200.00"></div>
  <div class="field"><label>Note (optional)</label><input id="pmN" value="${esc(d.note||"")}" placeholder="e.g. demam, cuti kahwin"></div>
  <button class="btn block" data-a="payMarkSave">Save</button>`;}
function paySlipSheet(s,err){const st=payStaffOf(s.id),m=ui.payM,sl0=paySlipOf(st.id,m),sl=s.draft||sl0||{allow:(st.allow||[]).map(a=>({...a}))},c=payCalc(st,m,sl);
  const m2=v=>v?s2d(v):"",paid=sl0&&sl0.status==="paid";
  const al=[...(sl.allow||[]),{n:"",a:0}],ot=[...(sl.other||[]),{n:"",a:0}];
  const inp=(id,v,ph)=>`<input id="${id}" data-pay inputmode="decimal" value="${v}" placeholder="${ph||"0.00"}">`;
  return`<h2>${esc(st.name)} · ${monTxt(m)}</h2><p class="muted" style="margin-top:-8px">${esc(st.position||"")}${st.position?" · ":""}${PAY_TYPES[st.type]} ${RM(st.rate)} ${PAY_UNIT[st.type]} · <a href="#" data-a="payStaffEdit" data-id="${st.id}">Edit staff</a></p>${err}
  ${paid?`<div class="note" style="margin-bottom:10px">✅ Paid${sl0.paidOn?` on ${fmtD(sl0.paidOn)}`:""}. Changes are still saved.</div>`:""}
  <div class="card"><div class="row between"><b>Leave, MC & advances</b><button class="btn sm sec" data-a="payMark" data-id="${st.id}">+ Mark</button></div>
   ${c.mk.length?c.mk.map(x=>`<div class="row between" style="margin-top:6px"><span><span class="badge ${MARKS[x.kind].b}">${MARKS[x.kind].s}</span> ${dayName(x.date).slice(0,3)} ${fmtDs(x.date)}${x.kind==="ADV"?` · ${RM(x.amt||0)}`:""}${x.note?` <span class="muted">${esc(x.note)}</span>`:""}</span><button class="btn sm ghost" data-a="payMarkDel" data-id="${x.id}" aria-label="Remove">✕</button></div>`).join("")
   :`<div class="muted" style="margin-top:6px">Nothing marked this month.</div>`}</div>
  <div class="card"><b>Pay</b>
   ${st.type==="daily"?`<div class="field" style="margin-top:8px"><label>Days worked (not counting paid leave)</label><input id="slD" data-pay inputmode="decimal" value="${sl.days??""}" placeholder="e.g. 24"></div>`:""}
   ${st.type==="hourly"?`<div class="field" style="margin-top:8px"><label>Hours worked</label><input id="slH" data-pay inputmode="decimal" value="${sl.hours??""}" placeholder="e.g. 120"></div>`:""}
   <div class="grid2" style="margin-top:8px"><div class="field"><label>OT hours</label><input id="slOH" data-pay inputmode="decimal" value="${sl.otH||""}" placeholder="0"></div>
    <div class="field"><label>OT RM / hour</label>${inp("slOR",s2d(c.otRate))}</div></div>
   <label style="font-weight:700;font-size:14px">Allowances</label>
   ${al.map((a,i)=>`<div class="row" style="gap:6px;margin-top:6px"><input id="slAn${i}" data-pay style="flex:2" placeholder="e.g. Meal" value="${esc(a.n||"")}"><input id="slAa${i}" data-pay style="flex:1" inputmode="decimal" placeholder="RM" value="${m2(a.a)}"></div>`).join("")}
   <input type="hidden" id="slAc" value="${al.length}">
   <div class="grid2" style="margin-top:10px"><div class="field"><label>Bonus</label>${inp("slB",m2(sl.bonus))}</div><div class="field"><label>Commission</label>${inp("slC",m2(sl.comm))}</div></div></div>
  <div class="card"><b>Deductions (from KWSP / PERKESO portal)</b>
   <div class="grid2" style="margin-top:8px">${STAT_EE.map(([k,l])=>`<div class="field"><label>${l}</label>${inp("sl_"+k,m2(sl[k]))}</div>`).join("")}</div>
   <label style="font-weight:700;font-size:14px">Other deductions</label>
   ${ot.map((a,i)=>`<div class="row" style="gap:6px;margin-top:6px"><input id="slXn${i}" data-pay style="flex:2" placeholder="e.g. Uniform" value="${esc(a.n||"")}"><input id="slXa${i}" data-pay style="flex:1" inputmode="decimal" placeholder="RM" value="${m2(a.a)}"></div>`).join("")}
   <input type="hidden" id="slXc" value="${ot.length}">
   ${c.adv?`<div class="muted" style="margin-top:8px">Salary advance ${RM(c.adv)} is taken off automatically.</div>`:""}</div>
  <div class="card"><b>Employer contributions</b> <span class="muted">(not taken from salary, for your cost only)</span>
   <div class="grid3" style="margin-top:8px">${STAT_ER.map(([k,l])=>`<div class="field"><label>${l.replace(" - employer","")}</label>${inp("sl_"+k,m2(sl[k]))}</div>`).join("")}</div></div>
  <div class="card calc" id="payPrev">${payPrevHtml(st,c)}</div>
  <div class="field"><label>Note on payslip (optional)</label><input id="slN" value="${esc(sl.note||"")}"></div>
  <button class="btn block" data-a="paySlipSave" data-id="${st.id}">Save</button>
  <div class="row" style="gap:8px;margin-top:8px"><button class="btn sec" style="flex:1" data-a="paySlipPdf" data-id="${st.id}">Payslip PDF</button>
   <button class="btn ${paid?"ghost":"sec"}" style="flex:1" data-a="paySlipPaid" data-id="${st.id}">${paid?"Mark not paid":"Mark as paid"}</button></div>
  ${sl0?`<button class="btn ghost block" style="margin-top:8px;color:var(--red)" data-a="paySlipDel" data-id="${st.id}">Delete this payslip</button>`:""}`;}
function payPrevHtml(st,c){const r=(l,v,neg)=>`<div class="r"><span>${l}</span><span>${neg?"−":""}${RM(v)}</span></div>`;
  return`${r(st.type==="monthly"?"Basic salary":"Basic pay",c.basic)}${c.basicNote&&st.type!=="monthly"?`<div class="muted" style="margin:-2px 0 4px">${esc(c.basicNote)}</div>`:""}
  ${c.unpaidDed?r(`Unpaid leave / absent (${c.unpaid} day${c.unpaid>1?"s":""})`,c.unpaidDed,true):""}${c.ot?r(`OT ${c.otH} h × ${RM(c.otRate)}`,c.ot):""}
  ${c.allow.map(a=>r(esc(a.n),a.a)).join("")}${c.bonus?r("Bonus",c.bonus):""}${c.comm?r("Commission",c.comm):""}
  <div class="r" style="font-weight:800;border-top:1px solid var(--b200);margin-top:4px;padding-top:6px"><span>Gross pay</span><span>${RM(c.gross)}</span></div>
  ${c.stat?r("EPF / SOCSO / EIS / LINDUNG / PCB",c.stat,true):""}${c.adv?r("Salary advance",c.adv,true):""}${c.other.map(a=>r(esc(a.n),a.a,true)).join("")}
  <div class="r t"><span>Net pay</span><span>${RM(c.net)}</span></div>${c.er?`<div class="muted">Employer pays ${RM(c.er)} more · total cost ${RM(c.cost)}</div>`:""}`;}
/* read the payslip form (no re-render) */
function paySlipRead(st){const sl={allow:[],other:[]};
  if(st.type==="daily")sl.days=hrs(val("slD"));if(st.type==="hourly")sl.hours=hrs(val("slH"));
  sl.otH=hrs(val("slOH"));const orr=toSen(val("slOR"));sl.otRate=orr==null?payOtRate(st):orr;
  for(let i=0;i<(+val("slAc")||0);i++){const n=val("slAn"+i),a=senOr0(val("slAa"+i));if(n&&a)sl.allow.push({n:n.slice(0,40),a});}
  for(let i=0;i<(+val("slXc")||0);i++){const n=val("slXn"+i),a=senOr0(val("slXa"+i));if(n&&a)sl.other.push({n:n.slice(0,40),a});}
  sl.bonus=senOr0(val("slB"));sl.comm=senOr0(val("slC"));
  [...STAT_EE,...STAT_ER].forEach(([k])=>{sl[k]=senOr0(val("sl_"+k));});
  sl.note=val("slN").slice(0,200);return sl;}
function payInput(ev){const t=ev.target;if(!t||!t.hasAttribute||!t.hasAttribute("data-pay")||!ui.sheet||ui.sheet.type!=="paySlip")return;
  const st=payStaffOf(ui.sheet.id),box=document.getElementById("payPrev");if(!st||!box)return;box.innerHTML=payPrevHtml(st,payCalc(st,ui.payM,paySlipRead(st)));}

/* ---------- PDFs ---------- */
function payslipPdf(st,m){const sl=paySlipOf(st.id,m),c=payCalc(st,m,sl),B=DB.business,pdf=new Pdf(),M=pdf.M,W=pdf.W-2*M;
  pdfHead(pdf,"PAYSLIP",monTxt(m),st.name,`${B.name}${B.ssm?` (${B.ssm})`:""}`);
  const kv=(x,y,l,v)=>{pdf.text(x,y,l,{size:7.5,color:[107,111,120]});pdf.text(x,y+12,v||"-",{size:9.5,bold:true});};
  const y0=pdf.y+4;kv(M,y0,"Employee",st.name);kv(M+W*.36,y0,"Position",st.position||"-");kv(M+W*.68,y0,"Pay period",monTxt(m));
  kv(M,y0+30,"Pay type",`${PAY_TYPES[st.type]} ${RM(st.rate)} ${PAY_UNIT[st.type]}`);kv(M+W*.36,y0+30,"Bank",`${st.bank||""}${st.acct?` ${st.acct}`:""}`.trim()||"-");kv(M+W*.68,y0+30,"Status",sl&&sl.status==="paid"?`Paid${sl.paidOn?` ${fmtD(sl.paidOn)}`:""}`:"Not paid yet");
  pdf.y=y0+62;
  const E=[[st.type==="monthly"?"Basic salary":`Basic pay (${c.basicNote})`,RM(c.basic)]];
  if(c.unpaidDed)E.push([`Unpaid leave / absent: ${c.basicNote}`,"-"+RM(c.unpaidDed)]);
  if(c.ot)E.push([`Overtime ${c.otH} h x ${RM(c.otRate)}`,RM(c.ot)]);
  c.allow.forEach(a=>E.push([a.n,RM(a.a)]));if(c.bonus)E.push(["Bonus",RM(c.bonus)]);if(c.comm)E.push(["Commission",RM(c.comm)]);
  pdf.heading("Earnings");pdf.table([{h:"Item",w:.75},{h:"Amount",w:.25,align:"right"}],E,["Gross pay",RM(c.gross)]);
  const D=[];STAT_EE.forEach(([k,l])=>{if(sl&&sl[k])D.push([l,RM(sl[k])]);});
  c.mk.filter(x=>x.kind==="ADV").forEach(x=>D.push([`Salary advance ${fmtDs(x.date)}`,RM(x.amt||0)]));c.other.forEach(a=>D.push([a.n,RM(a.a)]));
  pdf.heading("Deductions");pdf.table([{h:"Item",w:.75},{h:"Amount",w:.25,align:"right"}],D.length?D:[["No deductions","-"]],["Total deductions",RM(c.ded)]);
  pdf.need(60);pdf.rect(M,pdf.y+4,W,40,[21,33,58]);pdf.text(M+12,pdf.y+28,"NET PAY",{size:11,bold:true,color:[255,255,255]});pdf.text(M+W-12,pdf.y+30,RM(c.net),{size:17,bold:true,align:"right",color:[255,255,255]});pdf.y+=54;
  if(c.er){const R=STAT_ER.filter(([k])=>sl[k]).map(([k,l])=>[l,RM(sl[k])]);pdf.heading("Employer contributions (not deducted from pay)");pdf.table([{h:"Item",w:.75},{h:"Amount",w:.25,align:"right"}],R,["Total",RM(c.er)]);}
  const lv=c.mk.filter(x=>x.kind!=="ADV");
  if(lv.length){pdf.heading("Leave this month");pdf.table([{h:"Date",w:.3},{h:"Type",w:.35},{h:"Note",w:.35}],lv.map(x=>[`${dayName(x.date).slice(0,3)} ${fmtD(x.date)}`,`${MARKS[x.kind].l}${MARKS[x.kind].paid?"":" (no pay)"}`,x.note||""]));}
  if(sl&&sl.note){pdf.need(20);pdf.text(M,pdf.y+10,`Note: ${sl.note}`,{size:8.5});pdf.y+=18;}
  pdf.need(20);pdf.text(M,pdf.y+12,"This payslip is computer generated. EPF, SOCSO, EIS, LINDUNG and PCB amounts follow the KWSP / PERKESO statements.",{size:7.5,color:[107,111,120]});
  pdfFoot(pdf,`Payslip ${st.name} ${monTxt(m)}`);return pdf.build();}
function paySumPdf(m){const pdf=new Pdf(),S=(DB.payStaff||[]).filter(s=>paySlipOf(s.id,m)).sort((a,b)=>a.name.localeCompare(b.name));
  pdfHead(pdf,"Payroll Summary",monTxt(m),`${S.length} staff`,`Generated ${new Date().toLocaleString("en-GB")} by ${API.me.name}`);
  const T={gross:0,stat:0,adv:0,other:0,net:0,er:0,cost:0},rows=S.map(s=>{const sl=paySlipOf(s.id,m),c=payCalc(s,m,sl);["gross","stat","adv","net","er","cost"].forEach(k=>T[k]+=c[k]);T.other+=c.otherT;
    return[s.name,RM(c.gross),RM(c.stat),RM(c.adv+c.otherT),RM(c.net),RM(c.er),RM(c.cost),sl.status==="paid"?"Paid":"Not paid"];});
  pdf.heading("Staff");
  pdf.table([{h:"Staff",w:.2},{h:"Gross",w:.11,align:"right"},{h:"EPF/SOCSO/EIS/PCB",w:.15,align:"right"},{h:"Advance+other",w:.12,align:"right"},{h:"Net pay",w:.11,align:"right"},{h:"Employer",w:.1,align:"right"},{h:"Total cost",w:.11,align:"right"},{h:"Status",w:.1}],
    rows,["Total",RM(T.gross),RM(T.stat),RM(T.adv+T.other),RM(T.net),RM(T.er),RM(T.cost),""]);
  const stat=k=>S.reduce((a,s)=>a+((paySlipOf(s.id,m)||{})[k]||0),0);
  pdf.heading("To pay to KWSP / PERKESO / LHDN (employee + employer)");
  pdf.table([{h:"Item",w:.5},{h:"Employee",w:.17,align:"right"},{h:"Employer",w:.17,align:"right"},{h:"Total",w:.16,align:"right"}],
    [["EPF (KWSP)",RM(stat("epf")),RM(stat("erEpf")),RM(stat("epf")+stat("erEpf"))],["SOCSO (PERKESO)",RM(stat("socso")),RM(stat("erSocso")),RM(stat("socso")+stat("erSocso"))],["EIS (PERKESO)",RM(stat("eis")),RM(stat("erEis")),RM(stat("eis")+stat("erEis"))],["LINDUNG 24 Jam (SKBBK)",RM(stat("lindung")),"-",RM(stat("lindung"))],["PCB (LHDN)",RM(stat("pcb")),"-",RM(stat("pcb"))]]);
  pdfFoot(pdf,`Payroll ${monTxt(m)}`);return pdf.build();}

/* ---------- clicks ---------- */
/* leaving the payslip for another sheet (mark leave, edit staff): keep what was typed */
function payKeep(){const s=ui.sheet;if(!s||s.type!=="paySlip")return null;const st=payStaffOf(s.id);return st?{id:s.id,draft:paySlipRead(st)}:null;}
function payClick(a,id,el,s){if(!API.isOwner())return false;const m=ui.payM||today().slice(0,7);
  switch(a){
    case"payMon":ui.payM=monShift(m,+id);return;
    case"payStaffEdit":ui.sheet={type:"payStaff",id:id||"",back:payKeep()};return;
    case"payMark":ui.sheet={type:"payMark",staffId:id||"",back:payKeep()};return;
    case"paySlip":ui.sheet={type:"paySlip",id};return;
    case"payStaffSave":{const n=val("psN"),r=toSen(val("psR")),t=val("psT"),days=Math.round(+val("psD")||0),h=hrs(val("psH")),otv=val("psOT"),ot=otv?toSen(otv):null;
      const allow=[];for(let i=0;i<(+val("psAc")||0);i++){const an=val("psAn"+i),aa=senOr0(val("psAa"+i));if(an&&aa)allow.push({n:an.slice(0,40),a:aa});}
      const d={...(id?payStaffOf(id):{}),id:id||uid(),name:n.slice(0,60),position:val("psPos").slice(0,40),phone:val("psPh").slice(0,20),type:PAY_TYPES[t]?t:"monthly",rate:r||0,days:days||26,hoursDay:h||8,otRate:ot||null,allow,
        bank:val("psB").slice(0,40),acct:val("psA").replace(/[^\d-]/g,"").slice(0,24),start:val("psS"),active:!!(document.getElementById("psAct")||{}).checked};
      const bad=n.length<2?"Please enter the name.":!r?"Please enter the rate, e.g. 1700.00":days<1||days>31?"Work days per month should be 1 to 31.":otv&&ot==null?"OT rate: type an amount like 10.00, or leave empty.":"";
      if(bad){s.draft={...d,rate:r||0};s.error=bad;return;}
      const i=DB.payStaff.findIndex(x=>x.id===d.id);if(i>=0)DB.payStaff[i]=d;else DB.payStaff.push(d);
      API.log(i>=0?"Payroll staff edited":"Payroll staff added",d.name);save();toast("Saved");ui.sheet=s.back?{type:"paySlip",id:s.back.id,draft:s.back.draft}:null;return;}
    case"payStaffDel":{const st=payStaffOf(id);if(!st)return false;
      if(DB.paySlips.some(x=>x.staffId===id)){toast("This staff has payslips. Untick Active instead, to keep the records.",true);return false;}
      if(!confirm(`Delete ${st.name}?`))return false;DB.payStaff=DB.payStaff.filter(x=>x.id!==id);DB.payMarks=DB.payMarks.filter(x=>x.staffId!==id);API.log("Payroll staff deleted",st.name);save();ui.sheet=null;toast("Deleted");return;}
    case"payMarkSave":{const sid=val("pmS"),k=val("pmK"),f=val("pmF"),t=k==="ADV"?f:(val("pmT")||f),amt=toSen(val("pmA")),note=val("pmN").slice(0,80);
      const draft={staffId:sid,kind:k,from:f,to:t,amt:val("pmA"),note};
      const bad=!payStaffOf(sid)?"Pick the staff.":!MARKS[k]?"Pick what to mark.":!/^\d{4}-\d{2}-\d{2}$/.test(f)?"Pick the date.":t<f?"The 'To' date is before the 'From' date.":k==="ADV"&&!amt?"Type the advance amount, e.g. 200.00":addDays(f,62)<t?"That's more than 2 months. Please split it.":"";
      if(bad){s.draft=draft;s.error=bad;return;}
      let n=0,skip=0;for(let d=f;d<=t;d=addDays(d,1)){
        if(k!=="ADV"&&DB.payMarks.some(x=>x.staffId===sid&&x.date===d&&x.kind!=="ADV")){skip++;continue;}
        DB.payMarks.push({id:uid(),staffId:sid,date:d,kind:k,amt:k==="ADV"?amt:null,note,by:API.me.name});n++;}
      API.log("Payroll marked",`${payStaffOf(sid).name} · ${MARKS[k].l} · ${n} day(s)`);save();
      ui.payM=f.slice(0,7);toast(`${MARKS[k].l} saved${skip?` (${skip} day${skip>1?"s":""} already marked, skipped)`:""}`);ui.sheet=s.back?{type:"paySlip",id:s.back.id,draft:s.back.draft}:null;return;}
    case"payMarkDel":{const x=DB.payMarks.find(y=>y.id===id);if(!x||!confirm(`Remove ${MARKS[x.kind].l} on ${fmtD(x.date)}?`))return false;
      if(ui.sheet&&ui.sheet.type==="paySlip"){const st=payStaffOf(ui.sheet.id);if(st)ui.sheet.draft=paySlipRead(st);}
      DB.payMarks=DB.payMarks.filter(y=>y.id!==id);API.log("Payroll mark removed",`${payStaffOf(x.staffId)?.name||""} · ${MARKS[x.kind].l} ${x.date}`);save();return;}
    case"paySlipSave":case"paySlipPdf":case"paySlipPaid":{const st=payStaffOf(id);if(!st)return false;const r=paySlipRead(st),old=paySlipOf(id,m)||{};
      const sl={...old,...r,id:`${m}_${id}`,staffId:id,month:m,status:old.status||"draft",updatedBy:API.me.name};
      if(a==="paySlipPaid"){if(sl.status==="paid"){sl.status="draft";sl.paidOn=null;}else{sl.status="paid";sl.paidOn=today();}}
      const i=DB.paySlips.findIndex(x=>x.id===sl.id);if(i>=0)DB.paySlips[i]=sl;else DB.paySlips.push(sl);
      API.log(a==="paySlipPaid"?(sl.status==="paid"?"Payslip marked paid":"Payslip marked not paid"):"Payslip saved",`${st.name} · ${monTxt(m)}`);save();delete s.draft;
      if(a==="paySlipPdf"){saveFile(`Payslip ${st.name} ${m}.pdf`.replace(/[\\/:*?"<>|]/g,""),payslipPdf(st,m));return;}
      toast(a==="paySlipPaid"?(sl.status==="paid"?"Marked as paid":"Marked not paid"):"Payslip saved");if(a==="paySlipSave")ui.sheet=null;return;}
    case"paySlipDel":{const sl=paySlipOf(id,m),st=payStaffOf(id);if(!sl||!confirm(`Delete ${st?st.name:""}'s ${monTxt(m)} payslip?`))return false;
      DB.paySlips=DB.paySlips.filter(x=>x.id!==sl.id);API.log("Payslip deleted",`${st?st.name:""} · ${monTxt(m)}`);save();ui.sheet=null;toast("Deleted");return;}
    case"paySumPdf":saveFile(`Payroll ${m}.pdf`,paySumPdf(m));return false;
  }
  return false;}
