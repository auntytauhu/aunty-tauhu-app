/* Tiny Leaflet stand-in for tests: records the pin. */
(function(){const ev=()=>{const h={};return{on(n,f){(h[n]=h[n]||[]).push(f);return this;},fire(n,e){(h[n]||[]).forEach(f=>f(e));}};};
 window.L={map(el){const m=Object.assign(ev(),{setView(c,z){m.c=c;m.z=z;el.dataset.view=c.join(",");return m;},invalidateSize(){},addLayer(){}});window.__map=m;el.textContent="[map]";return m;},
  tileLayer(){return{addTo(){return this;}};},
  marker(ll){const k=Object.assign(ev(),{ll,addTo(){window.__pin=k;return k;},setLatLng(x){k.ll=x;return k;},getLatLng(){return{lat:k.ll[0],lng:k.ll[1]};}});return k;}};})();
