(function(){
  var bar=document.getElementById("netbar");
  if(!bar)return;
  var bases=[window.CHATX_API||"", "", "https://chatx-6r9.pages.dev"].filter(function(b,i,a){return b===""?a.indexOf(b)===i:a.indexOf(b)===i;});
  var lines=[];
  function log(s,ok){lines.push((ok?"✓ ":"✗ ")+s);bar.textContent=lines.join("\n");}
  var show=function(){bar.classList.add("show")};
  setTimeout(function(){ if(lines.length) show(); },4000);
  bases.forEach(function(b){
    var url=(b.replace(/\/$/,"")||"")+"/api?ping="+Date.now();
    var t0=performance.now();
    var ctrl=new AbortController();
    setTimeout(function(){ctrl.abort()},8000);
    fetch(url,{signal:ctrl.signal,cache:"no-store"}).then(function(r){
      log((b||"(этот сайт)")+" "+r.status+" "+Math.round(performance.now()-t0)+"мс", r.ok);
    }).catch(function(e){
      log((b||"(этот сайт)")+" "+(e.name==="AbortError"?"таймаут 8с":"недоступен"), false);
    });
  });
  window.__netdiag=lines;
})();