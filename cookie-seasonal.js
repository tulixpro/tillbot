(()=> {
 "use strict";
 const banner=document.getElementById("tbCookieBanner");
 const reopen=document.getElementById("tbCookieReopen");
 if(banner&&reopen){
  const options=document.getElementById("tbCookieOptions");
  const analytics=document.getElementById("tbCookieAnalytics");
  const readCookie=()=>document.cookie.split("; ").find(x=>x.startsWith("tb-consent="))?.slice("tb-consent=".length)||"";
  const writeConsent=value=>{
   const payload=encodeURIComponent(JSON.stringify({version:1,necessary:true,analytics:false,updatedAt:new Date().toISOString(),choice:value}));
   document.cookie="tb-consent="+payload+"; Max-Age=15552000; Path=/; SameSite=Lax; Secure";
  };
  const show=()=>{banner.hidden=false;reopen.hidden=true};
  const hide=()=>{banner.hidden=true;reopen.hidden=false};
  const existing=readCookie();
  if(!existing)show();else hide();
  document.getElementById("tbCookieNecessary")?.addEventListener("click",()=>{writeConsent("necessary-only");hide()});
  document.getElementById("tbCookieSettings")?.addEventListener("click",()=>{options.hidden=!options.hidden});
  document.getElementById("tbCookieAccept")?.addEventListener("click",()=>{writeConsent("saved");hide()});
  reopen.addEventListener("click",show);
  if(analytics)analytics.checked=false;
 }
 // Seasonal accent: full strength through Dec 24, then a gradual fade through Jan 7.
 const root=document.body;
 const seasonalUpdate=()=>{
  const now=new Date(),year=now.getFullYear();
  const start=new Date(year,11,1,0,0,0),christmasEnd=new Date(year,11,25,0,0,0),fadeEnd=new Date(year+1,0,8,0,0,0);
  let strength=0;
  if(now>=start&&now<christmasEnd)strength=1;
  else if(now>=christmasEnd&&now<fadeEnd)strength=1-(now-christmasEnd)/(fadeEnd-christmasEnd);
  root.classList.toggle("tb-winter",strength>0.005);
  root.style.setProperty("--tb-season-strength",String(Math.max(0,Math.min(1,strength))));
 };
 seasonalUpdate();
 window.setInterval(seasonalUpdate,60*60*1000);
})();