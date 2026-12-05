/* Test double for supabase-js (no internet in the test box). Tables live in window.__T. */
(function(){
  const T=window.__T=window.__T||{};const calls=window.__calls=[];
  function q(table){let rows=()=>(T[table]||[]);const f=[];let single=null,head=false,cnt=false;
    const api={select(_c,o){if(o&&o.head)head=true;if(o&&o.count)cnt=true;return api;},eq(k,v){f.push(r=>(k.includes("->>")?String((r[k.split("->>")[0]]||{})[k.split("->>")[1]]):r[k])===String(v));return api;},
      gt(){return api;},order(){return api;},limit(){return api;},in(k,vs){f.push(r=>vs.includes(r[k]));return api;},
      range(a,b){return api;},maybeSingle(){single="maybe";return api;},single(){single="one";return api;},
      upsert(rs){rs=Array.isArray(rs)?rs:[rs];calls.push({upsert:table,rs});T[table]=T[table]||[];rs.forEach(r=>{const i=T[table].findIndex(x=>x.id===r.id);if(i>=0)T[table][i]=r;else T[table].push(r);});return Promise.resolve({error:null});},
      delete(){return{in:(k,vs)=>{T[table]=(T[table]||[]).filter(r=>!vs.includes(r[k]));return Promise.resolve({error:null});}};},
      then(res,rej){let d=rows().filter(r=>f.every(fn=>fn(r)));const out=single?{data:d[0]||null,error:null}:{data:d,error:null,count:d.length};return Promise.resolve(out).then(res,rej);}};
    return api;}
  window.supabase={createClient(){return{
    from:q,
    rpc:async(n,a)=>{calls.push({rpc:n,a});const h=(window.__rpc||{})[n];if(!h)return{data:null,error:null};try{return{data:await h(a),error:null};}catch(e){return{data:null,error:{message:e.message}};}},
    functions:{invoke:async(n,{body})=>{calls.push({fn:n,body});const h=window.__fn;if(!h)return{data:null,error:{message:"no fn",context:{json:async()=>({error:"no fn"})}}};
      const r=await h(body);if(r&&r.error)return{data:null,error:{message:"Edge Function returned a non-2xx status code",context:{json:async()=>r}}};return{data:r,error:null};}},
    auth:{getSession:async()=>({data:{session:window.__session||null}}),signOut:async()=>({}),signInWithPassword:async()=>({error:{message:"x"}}),onAuthStateChange(){return{data:{subscription:{unsubscribe(){}}}};}},
    channel(){const c={on(){return c;},subscribe(){return c;}};return c;},removeChannel(){}
  };}};
})();
