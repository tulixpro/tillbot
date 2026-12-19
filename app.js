const API="https://tillbot.onrender.com", $=id=>document.getElementById(id);
// Keep the app shell inside iOS Safari's visible viewport when its keyboard opens.
const syncVisualViewport=()=>{if(window.visualViewport&&matchMedia("(max-width: 820px)").matches){document.documentElement.style.setProperty("--tb-visual-height",Math.round(window.visualViewport.height)+"px")}else{document.documentElement.style.removeProperty("--tb-visual-height")}};
syncVisualViewport();window.visualViewport?.addEventListener("resize",syncVisualViewport);window.addEventListener("orientationchange",()=>setTimeout(syncVisualViewport,180));let token=localStorage.getItem("tb-token"),user=null,registerMode=false,activeId=null,chats=[],busy=false,history=[],photoData=null,photoMime="image/jpeg",selectedChatModel="openai/gpt-oss-120b";
const headers=()=>({"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})});
// SHA-256 fallback for older iOS and in-app browsers without Web Crypto.
function sha256Fallback(message){
 const primes=[],isPrime=n=>{for(let j=2;j*j<=n;j++)if(n%j===0)return false;return true};
 for(let n=2;primes.length<64;n++)if(isPrime(n))primes.push(n);
 let H=primes.slice(0,8).map(n=>((Math.sqrt(n)%1)*0x100000000)|0);
 const K=primes.map(n=>((Math.cbrt(n)%1)*0x100000000)|0);
 const bitLength=message.length*8,words=new Array((((bitLength+64)>>9)<<4)+16).fill(0);
 for(let i=0;i<message.length;i++)words[i>>2]|=(message.charCodeAt(i)&255)<<(24-(i%4)*8);
 words[bitLength>>5]|=0x80<<(24-bitLength%32);
 words[words.length-1]=bitLength;
 const rotr=(x,n)=>(x>>>n)|(x<<(32-n));
 for(let offset=0;offset<words.length;offset+=16){
  const w=words.slice(offset,offset+16),old=H.slice();
  for(let i=0;i<64;i++){
   if(i>=16){const x=w[i-15],y=w[i-2];w[i]=(w[i-16]+(rotr(x,7)^rotr(x,18)^(x>>>3))+w[i-7]+(rotr(y,17)^rotr(y,19)^(y>>>10)))|0}
   const [a,b,c,d,e,f,g,h]=H;
   const t1=(h+(rotr(e,6)^rotr(e,11)^rotr(e,25))+((e&f)^(~e&g))+K[i]+w[i])|0;
   const t2=((rotr(a,2)^rotr(a,13)^rotr(a,22))+((a&b)^(a&c)^(b&c)))|0;
   H=[(t1+t2)|0,a,b,c,(d+t1)|0,e,f,g];
  }
  H=H.map((v,i)=>(v+old[i])|0);
 }
 return H.map(v=>(v>>>0).toString(16).padStart(8,"0")).join("");
}
// Shared JSON API client used by authenticated workspace requests.
async function api(path, options={}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const response = await fetch(API + path, {
      ...options,
      signal: controller.signal,
      headers: { ...headers(), ...(options.headers || {}) }
    });
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch {}
    if (!response.ok) {
      const error = new Error(data.error || data.message || "HTTP " + response.status);
      error.status = response.status;
      throw error;
    }
    return data;
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Zeitüberschreitung: Der Server antwortet gerade nicht. Bitte erneut versuchen.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
// Expose compatibility globals for any inline/legacy workspace handlers.
window.api = api;
window.TILLBOTAI_API = API;

function authMode(reg){
 registerMode=reg;
 $("tabLogin").classList.toggle("selected",!reg);$("tabRegister").classList.toggle("selected",reg);
 $("tabLogin").setAttribute("aria-selected",String(!reg));$("tabRegister").setAttribute("aria-selected",String(reg));
 $("authTitle").textContent=reg?"Erstelle dein Konto.":"Dein Platz für neue Ideen.";
 $("authDescription").textContent=reg?"Erstelle kostenlos dein Konto mit einem Benutzernamen und einem sicheren Passwort.":"Melde dich an und setze deine Chats genau dort fort, wo du aufgehört hast.";
 $("authSubmitText").textContent=reg?"Konto erstellen":"Anmelden";
 $("password").autocomplete=reg?"new-password":"current-password";
 $("passwordHint").textContent=reg?"Mindestens 10 Zeichen":"Dein Kontopasswort";
 $("confirmPasswordRow").classList.toggle("hidden",!reg);
 $("confirmPassword").required=reg;
 $("forgotPassword").classList.toggle("hidden",reg);
 $("usernameHint").textContent=reg?"3–20 Zeichen: Kleinbuchstaben, Zahlen und Unterstrich.":"Gib deinen Benutzernamen ein.";
 $("authMsg").textContent="";
}
window.tillbotAuthMode=authMode;$("tabLogin").onclick=()=>authMode(false);$("tabRegister").onclick=()=>authMode(true);
async function authRequest(path,body){let last;for(let attempt=0;attempt<2;attempt++){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);try{const response=await fetch(API+path,{method:"POST",headers:headers(),body:JSON.stringify(body),signal:controller.signal});const raw=await response.text();let data={};try{data=raw?JSON.parse(raw):{}}catch{}if(response.ok)return data;const err=Error(data.error||data.answer||"HTTP "+response.status);err.status=response.status;if(attempt===0&&[502,503,504].includes(response.status)&&!["/api/login","/api/register"].includes(path)){last=err;await new Promise(r=>setTimeout(r,1800));continue}throw err}catch(e){last=e;if(attempt===0&&(!e.status||e.name==="AbortError")&&!["/api/login","/api/register"].includes(path)){await new Promise(r=>setTimeout(r,1800));continue}if(e.name==="AbortError")throw Error("Der Server braucht zu lange zum Aufwachen. Bitte 1 Minute warten und erneut anmelden.");throw e}finally{clearTimeout(timer)}}throw last||Error("Anmeldung fehlgeschlagen")}

async function checkAuthStatus(){
 const msg=$("authMsg");
 try{
  const response=await fetch(API+"/api/auth/status",{cache:"no-store"});
  if(!response.ok)throw Error("HTTP "+response.status);
  const status=await response.json();
  if(!status.databaseReady){msg.textContent="Anmeldung gerade nicht verfügbar: Die Datenbank antwortet momentan nicht.";return}
  msg.textContent="";
 }catch{
  msg.textContent="TILLBOT-Server nicht erreichbar. Bitte später erneut versuchen.";
 }
}
const guestStartButton=document.getElementById("guestStartBtn");guestStartButton?.addEventListener("click",()=>{localStorage.setItem("tb-guest-mode","1");localStorage.removeItem("tb-token");token=null;user=null;start()});checkAuthStatus();
window.tillbotAuthSubmit=async()=>{
 const b=$("authSubmit"),username=$("username").value.trim().toLowerCase(),password=$("password").value;
 if(registerMode&&!/^[a-z0-9_]{3,20}$/.test(username)){ $("authMsg").textContent="Benutzername: 3–20 Zeichen (a–z, 0–9, _).";$("username").focus();return; } if(!registerMode&&(!username||username.length>254)){ $("authMsg").textContent="Bitte gib deinen Benutzernamen ein.";$("username").focus();return; }
 if(registerMode){
  if(password.length<10||password.length>128){$("authMsg").textContent="Das Passwort muss 10–128 Zeichen haben.";$("password").focus();return;}
  if(password!==$("confirmPassword").value){$("authMsg").textContent="Die Passwörter stimmen nicht überein.";$("confirmPassword").focus();return;}
 }else if(!password){$("authMsg").textContent="Bitte gib dein Passwort ein.";$("password").focus();return;}
 b.disabled=true;$("authMsg").textContent=registerMode?"Dein Konto wird sicher erstellt …":"Du wirst sicher angemeldet …";
 try{
  const path=registerMode?"/api/register":"/api/login";
  $("authMsg").textContent="Sicherheitsprüfung läuft …";
  const challengeResponse=await fetch(API+"/api/auth/challenge",{cache:"no-store"});
  if(!challengeResponse.ok)throw Error("Sicherheitsprüfung momentan nicht verfügbar. Bitte später erneut versuchen.");
  const challenge=await challengeResponse.json();
  const prefix="0".repeat(Math.max(1,Math.min(5,Number(challenge.difficulty)||3)));
  let solution=null;
  for(let nonce=0;nonce<200000;nonce++){
    const input=challenge.nonce+":"+nonce;
    let digest;
    if(window.crypto?.subtle&&window.TextEncoder){
      const bytes=await window.crypto.subtle.digest("SHA-256",new TextEncoder().encode(input));
      digest=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,"0")).join("");
    }else{
      digest=sha256Fallback(input);
      if(nonce%256===255)await new Promise(resolve=>setTimeout(resolve,0));
    }
    if(digest.startsWith(prefix)){solution=String(nonce);break;}
  }
  if(solution===null)throw Error("Sicherheitsprüfung konnte nicht abgeschlossen werden. Bitte erneut versuchen.");
  const d=await authRequest(path,{username,password,website:$("website").value,challengeToken:challenge.token,challengeSolution:solution});
  $("website").value="";
  if(registerMode&&d.recoveryCode)window.prompt("WICHTIG: Speichere diesen Wiederherstellungscode sicher. Er wird nur jetzt angezeigt.",d.recoveryCode);
  token=d.token;user=d.user;localStorage.setItem("tb-token",token);
  $("authMsg").textContent="Erfolgreich! Dein Workspace wird geöffnet …";await start();
 }catch(e){
  $("authMsg").textContent=e.message||"Das hat nicht geklappt. Bitte versuche es erneut.";
 }finally{$("website").value="";b.disabled=false}
};
$("authSubmit").onclick=window.tillbotAuthSubmit;
$("forgotPassword").onclick=async()=>{const username=prompt("Dein TILLBOT-Benutzername:");if(!username)return;const recoveryCode=prompt("Dein 48-stelliger Wiederherstellungscode:");if(!recoveryCode)return;const password=prompt("Neues Passwort (mindestens 10 Zeichen):");if(!password)return;if(password!==prompt("Neues Passwort wiederholen:")){$("authMsg").textContent="Die Passwörter stimmen nicht überein.";return;}const b=$("forgotPassword");b.disabled=true;$("authMsg").textContent="Wiederherstellung wird geprüft …";try{const d=await authRequest("/api/auth/reset-password",{username,recoveryCode:recoveryCode.trim(),password});window.prompt("Passwort geändert. Speichere deinen NEUEN Wiederherstellungscode sicher. Der alte Code ist ungültig.",d.recoveryCode);$("authMsg").textContent=d.message||"Passwort geändert. Bitte melde dich erneut an.";}catch(e){$("authMsg").textContent=e.message||"Wiederherstellung fehlgeschlagen."}finally{b.disabled=false}};


$("password").onkeydown=e=>{if(e.key==="Enter")$("authSubmit").click()};
$("confirmPassword").onkeydown=e=>{if(e.key==="Enter")$("authSubmit").click()};
$("generateRecoveryCode")?.addEventListener("click",async()=>{const button=$("generateRecoveryCode"),msg=$("recoveryCodeMsg");button.disabled=true;msg.textContent="Code wird erstellt …";try{const data=await api("/api/auth/recovery-code",{method:"POST"});window.prompt("Speichere diesen Wiederherstellungscode sicher. Der bisherige Code ist jetzt ungültig.",data.recoveryCode);msg.textContent=data.message||"Wiederherstellungscode erstellt.";}catch(error){msg.textContent=error.message||"Code konnte nicht erstellt werden."}finally{button.disabled=false}});
const passwordToggle=$("togglePassword");passwordToggle.onclick=()=>{const visible=$("password").type==="text";$("password").type=visible?"password":"text";passwordToggle.textContent=visible?"Anzeigen":"Verbergen";passwordToggle.setAttribute("aria-pressed",String(!visible));passwordToggle.setAttribute("aria-label",visible?"Passwort anzeigen":"Passwort verbergen")};
async function loadSystemNotice(){try{const n=await fetch(API+"/api/notifications",{cache:"no-store"}).then(r=>r.json());const el=$("systemNotice"),txt=$("systemNoticeText");const text=[n.announcement,n.notice].filter(Boolean).join(" · ");if(text){txt.textContent=text;el.className="systemNotice "+(n.level==="critical"?"critical":"warning");el.dataset.notice=text;if(localStorage.getItem("tb-dismissed-notice")===text)el.classList.add("hidden")}else{txt.textContent="";el.className="systemNotice hidden";el.dataset.notice=""}}catch{}}$("dismissNotice").onclick=()=>{localStorage.setItem("tb-dismissed-notice",$("systemNotice").dataset.notice||"");$("systemNotice").classList.add("hidden")};
async function checkMaintenance(){try{const m=await fetch(API+"/api/maintenance").then(r=>r.json());$("maintenanceText").textContent=m.message||"TILLBOT wird gerade gewartet.";const isAdmin=user&&user.role==="admin";$("maintenanceScreen").classList.toggle("hidden",!m.enabled||isAdmin);document.body.classList.toggle("maintenanceActive",m.enabled&&!isAdmin);return m}catch{return {enabled:false}}}
async function start(){
 if(!token){
  user=null;
  if(localStorage.getItem("tb-guest-mode")==="1"){
   $("auth").classList.add("hidden");$("app").classList.remove("hidden");
   $("who").textContent="Gastmodus";$("sideUser").textContent="Nur auf diesem Gerät";
   $("logout").textContent="Gastmodus beenden";
   $("admin").classList.add("hidden");$("studioShortcut").classList.add("hidden");
   document.querySelector('[data-menu-action="admin"]')?.classList.add("hidden");
   await checkMaintenance();await loadSystemNotice();await loadChats();await loadQuota();return;
  }
  $("auth").classList.remove("hidden");$("app").classList.add("hidden");return;
 }
 let d;try{d=await api("/api/me")}catch(e){if(e.status===401){token=null;localStorage.removeItem("tb-token");user=null;return start()}$("auth").classList.remove("hidden");$("app").classList.add("hidden");$("authMsg").textContent="Serververbindung fehlgeschlagen: "+e.message+" · Seite nach Wiederherstellung neu laden.";await checkMaintenance();return}
 user=d.user;window.currentUserId=user.id;
 $("logout").textContent="Abmelden";$("auth").classList.add("hidden");$("app").classList.remove("hidden");
 $("who").textContent="@"+user.username;$("sideUser").textContent=user.username;
 const isAdmin=user.role==="admin";
 $("admin").classList.toggle("hidden",!isAdmin);$("admin").setAttribute("aria-hidden",String(!isAdmin));$("admin").tabIndex=isAdmin?0:-1;
 $("studioShortcut").classList.toggle("hidden",!isAdmin);$("studioShortcut").setAttribute("aria-hidden",String(!isAdmin));$("studioShortcut").tabIndex=isAdmin?0:-1;
 document.querySelector('[data-menu-action="admin"]')?.classList.toggle("hidden",!isAdmin);
 document.querySelector('[data-menu-action="admin"]')?.setAttribute("aria-hidden",String(!isAdmin));
 document.querySelector('[data-menu-action="admin"]')?.setAttribute("tabindex",isAdmin?"0":"-1");
 await checkMaintenance();await loadSystemNotice();
 try{await loadChats()}catch(e){$("history").textContent="Chats konnten nicht geladen werden: "+e.message}
 await loadQuota();
 await Promise.all([loadPreferences(),loadMemories(),loadWorkspaces(),loadFeatureAvailability()]);
}
const GUEST_CHAT_KEY="tb-local-chats-v1";
function readGuestChats(){try{const rows=JSON.parse(localStorage.getItem(GUEST_CHAT_KEY)||"[]");return Array.isArray(rows)?rows.filter(c=>c&&typeof c.id==="string"&&Array.isArray(c.history)).slice(0,40):[]}catch{return []}}
function writeGuestChats(rows){const safe=rows.slice(0,20).map(c=>({id:String(c.id),title:String(c.title||"Neuer Chat").slice(0,100),history:(Array.isArray(c.history)?c.history:[]).slice(-30).map(m=>({role:m.role==="assistant"?"assistant":"user",content:String(m.content||"").slice(0,4000)}))}));localStorage.setItem(GUEST_CHAT_KEY,JSON.stringify(safe));chats=safe;}
function saveGuestChat(){if(!activeId)return;const rows=readGuestChats();const title=String(history.find(m=>m.role==="user")?.content||"Neuer Chat").slice(0,70);const item={id:String(activeId),title,history:history.slice(-100)};const index=rows.findIndex(c=>c.id===String(activeId));if(index>=0)rows[index]=item;else rows.unshift(item);writeGuestChats(rows)}
async function loadChats(){const result=token?await api("/api/chats"):readGuestChats();if(!Array.isArray(result))throw new Error("Ungültige Chatliste vom Server.");chats=result;if(!activeId){const saved=localStorage.getItem("tb-active-chat-id");if(saved&&chats.some(c=>String(c.id)===saved))activeId=saved;else if(saved)localStorage.removeItem("tb-active-chat-id")}const hist=$("history");let search=$("chatSearch");if(!search){search=document.createElement("input");search.id="chatSearch";search.type="search";search.placeholder="Chats durchsuchen…";search.setAttribute("aria-label","Chats durchsuchen");search.style.cssText="width:100%;box-sizing:border-box;margin:8px 0;padding:10px;border-radius:10px;background:var(--panel, #171b29);color:var(--text, #fff);border:1px solid var(--border, #30364a)";hist.before(search);search.addEventListener("input",()=>{const q=search.value.trim();clearTimeout(window.__tbSearchTimer);window.__tbSearchTimer=setTimeout(async()=>{try{const rows=token?await api("/api/chats?search="+encodeURIComponent(q)):readGuestChats();if(Array.isArray(rows)){chats=rows;renderChatList()}}catch(e){console.warn("Chat-Suche fehlgeschlagen",e)}},220)})}renderChatList();if(activeId&&chats.some(c=>String(c.id)===String(activeId)))await openChat(activeId);else{activeId=null;localStorage.removeItem("tb-active-chat-id");history=[];render()}}function renderChatList(){const hist=$("history");hist.innerHTML="";let exportAll=$("exportAllChats");if(!exportAll){exportAll=document.createElement("button");exportAll.id="exportAllChats";exportAll.type="button";exportAll.textContent="⬇ Alle Chats exportieren (JSON)";exportAll.style.cssText="width:100%;margin:4px 0 10px;padding:9px;border-radius:10px";hist.before(exportAll);exportAll.onclick=async()=>{exportAll.disabled=true;exportAll.textContent="Export wird vorbereitet…";try{const all=token?await Promise.all(chats.map(async c=>{const d=await api("/api/chats/"+encodeURIComponent(c.id));return {id:c.id,title:c.title,history:d.chat.history||[]}})):chats;const blob=new Blob([JSON.stringify({app:"TILLBOT",exportedAt:new Date().toISOString(),chats:all},null,2)],{type:"application/json"});const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="tillbot-chats-"+new Date().toISOString().slice(0,10)+".json";a.click();URL.revokeObjectURL(url);exportAll.textContent="Export fertig ✓"}catch(e){alert("Export fehlgeschlagen: "+e.message);exportAll.textContent="⬇ Alle Chats exportieren (JSON)"}finally{exportAll.disabled=false}}}const q=($("chatSearch")?.value||"").trim().toLowerCase();const visibleChats=chats.filter(c=>String(c.title||"").toLowerCase().includes(q));if(!visibleChats.length){const empty=document.createElement("div");empty.className="historyEmpty";empty.textContent=q?"Keine passenden Chats gefunden.":"Noch keine Chats – starte mit „Neuer Chat“.";hist.append(empty)}visibleChats.forEach(c=>{const wrap=document.createElement("div");wrap.className="historyItem";const b=document.createElement("button");b.className="historyOpen";b.dataset.chatId=String(c.id);b.type="button";b.textContent="☁  "+(c.title||"Neuer Chat");b.title=c.title||"Neuer Chat";b.setAttribute("aria-label","Chat öffnen: "+(c.title||"Neuer Chat"));b.setAttribute("aria-current",activeId===c.id?"page":"false");if(activeId===c.id)wrap.classList.add("active");b.onclick=()=>openChat(c.id).catch(()=>{});const actions=document.createElement("div");actions.className="historyActions";const rename=document.createElement("button");rename.type="button";rename.textContent="✎";rename.title="Chat umbenennen";rename.onclick=async e=>{e.stopPropagation();const title=prompt("Neuer Chatname:",c.title);if(!title||!title.trim())return;try{if(token){await api("/api/chats/"+c.id,{method:"PUT",body:JSON.stringify({title:title.trim().slice(0,100),history:(activeId===c.id?history:(await api("/api/chats/"+c.id)).chat.history)})})}else{const rows=readGuestChats(),item=rows.find(x=>x.id===String(c.id));if(item)item.title=title.trim().slice(0,100);writeGuestChats(rows)}await loadChats()}catch(err){alert(err.message)}};const del=document.createElement("button");del.type="button";del.textContent="×";del.title="Chat löschen";del.onclick=async e=>{e.stopPropagation();if(!confirm('"'+c.title+'" wirklich löschen?'))return;try{if(token)await api("/api/chats/"+c.id,{method:"DELETE"});else writeGuestChats(readGuestChats().filter(x=>x.id!==String(c.id)));if(activeId===c.id){activeId=null;localStorage.removeItem("tb-active-chat-id");history=[];render()}await loadChats()}catch(err){alert(err.message)}};actions.append(rename,del);wrap.append(b,actions);$("history").append(wrap)})}async function openChat(id){if(!id)return;const previous=activeId;const target=$("history")?.querySelector('[data-chat-id="'+CSS.escape(String(id))+'"]');if(target){target.disabled=true;target.classList.add("isLoading")}try{const d=token?await api("/api/chats/"+encodeURIComponent(id)):{chat:readGuestChats().find(c=>c.id===String(id))};if(!d||!d.chat)throw new Error("Der Chat wurde nicht gefunden.");activeId=id;localStorage.setItem("tb-active-chat-id",String(id));history=Array.isArray(d.chat.history)?d.chat.history:[];render();$("sidebar").classList.remove("open");renderChatList()}catch(err){activeId=previous;const notice=$("systemNotice"),msg=$("systemNoticeText");if(notice&&msg){msg.textContent="Chat konnte nicht geöffnet werden: "+(err.message||"Unbekannter Fehler");notice.className="systemNotice warning";}else alert("Chat konnte nicht geöffnet werden: "+(err.message||"Unbekannter Fehler"));throw err}finally{const again=$("history")?.querySelector('[data-chat-id="'+CSS.escape(String(id))+'"]');if(again){again.disabled=false;again.classList.remove("isLoading")}}}
function renderPlainAssistant(root,text){
 const lines=String(text||"").split("\n");let list=null,paragraph=[];
 const flush=()=>{if(paragraph.length){const p=document.createElement("p");p.textContent=paragraph.join(" ");p.className="assistantParagraph";root.append(p);paragraph=[]}};
 const closeList=()=>{if(list){root.append(list);list=null}};
 lines.forEach(line=>{
  const s=line.trim();if(!s){flush();closeList();return}
  const h=s.match(/^(#{1,3})\s+(.+)$/);if(h){flush();closeList();const el=document.createElement("h"+Math.min(4,h[1].length+1));el.className="assistantHeading";el.textContent=h[2];root.append(el);return}
  const bullet=s.match(/^[-*•]\s+(.+)$/),number=s.match(/^\d+[.)]\s+(.+)$/);
  if(bullet||number){flush();const ordered=!!number;if(list&&list.tagName!==(ordered?"OL":"UL"))closeList();if(!list)list=document.createElement(ordered?"ol":"ul");const li=document.createElement("li");li.textContent=(bullet||number)[1];list.append(li);return}
  closeList();paragraph.push(s)
 });flush();closeList();
}
let tillbotZipLoader=null;
function ensureJSZip(){
 if(window.JSZip)return Promise.resolve(window.JSZip);
 if(tillbotZipLoader)return tillbotZipLoader;
 tillbotZipLoader=new Promise((resolve,reject)=>{
  const script=document.createElement("script");script.src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";script.async=true;
  script.onload=()=>window.JSZip?resolve(window.JSZip):reject(new Error("ZIP-Modul nicht verfügbar"));
  script.onerror=()=>{tillbotZipLoader=null;reject(new Error("ZIP-Modul konnte nicht geladen werden"))};
  document.head.append(script);
 });
 return tillbotZipLoader;
}
function renderAssistant(root,text){
 const raw=String(text||""),match=raw.match(/\\[\\[CORE_MEMORY:(\\{[\\s\\S]*?\\})\\]\\]/);
 const visible=match?raw.replace(match[0],"").trim():raw;
 const chunks=visible.split(String.fromCharCode(96,96,96));
 chunks.forEach((chunk,i)=>{
  if(i%2===0){if(chunk.trim())renderPlainAssistant(root,chunk);return}
  const nl=chunk.indexOf("\n"),code=nl<0?"":chunk.slice(nl+1).replace(/\s+$/,"");
  const pre=document.createElement("pre"),cb=document.createElement("code");
  cb.textContent=code;pre.append(cb);root.append(pre);
 });
 if(match){
  let suggestion=null;try{suggestion=JSON.parse(match[1])}catch{}
  if(suggestion&&typeof suggestion.title==="string"&&typeof suggestion.content==="string"&&suggestion.content.trim()){
   const action=document.createElement("button");action.type="button";action.className="secondaryButton";action.textContent=token?"Erinnerung speichern":"Zum Speichern bitte anmelden";action.disabled=!token;
   action.addEventListener("click",async()=>{action.disabled=true;try{await api("/api/memories",{method:"POST",body:JSON.stringify({title:suggestion.title.slice(0,80),content:suggestion.content.slice(0,1000)})});action.textContent="Erinnerung gespeichert ✓";const index=history.findIndex(item=>item.role==="assistant"&&item.content===raw);if(index>=0){history[index].content=visible;if(token&&activeId){try{await api("/api/chats/"+encodeURIComponent(activeId),{method:"PUT",body:JSON.stringify({title:history.find(x=>x.role==="user")?.content?.slice(0,70)||"Chat",history})})}catch{}}} }catch(e){action.disabled=false;action.textContent="Speichern fehlgeschlagen – erneut versuchen";}});
   root.append(action);
  }
 }
}
function render(){let el=$("chat");el.innerHTML="";if(!history.length){el.innerHTML='<div class="welcome"><div class="cloud"><img src="./icons/tillbot.svg" alt="TILLBOT Wolke"></div><span class="eyebrow">DEIN KI-ASSISTENT</span><h1 id="homeTitle">Was möchtest du heute erschaffen?</h1><p id="homeSubtitleText" class="muted">Frag drauf los. Ideen, Wissen und Kreativität – alles an einem Ort.</p><div class="suggestions" aria-label="Schnell starten"><button type="button" data-prompt="Erkläre mir ein Thema Schritt für Schritt">Lernen <span aria-hidden="true">↗</span></button><button type="button" data-prompt="Hilf mir, einen klaren und guten Text zu schreiben">Schreiben <span aria-hidden="true">↗</span></button><button type="button" data-prompt="Hilf mir beim Programmieren und erkläre den Code">Programmieren <span aria-hidden="true">↗</span></button><button type="button" data-prompt="Lass uns Ideen sammeln und einen Plan entwickeln">Ideen entwickeln <span aria-hidden="true">↗</span></button><button type="button" data-prompt="Gib mir kreative Weihnachtsideen für Dekoration, Musik, gemütliche Aktivitäten und kleine Geschenke.">🎁 Weihnachtsideen <span aria-hidden="true">↗</span></button></div></div>';el.querySelectorAll("[data-prompt]").forEach(b=>b.onclick=()=>{$("prompt").value=b.dataset.prompt;$("prompt").focus()});return}history.slice(-60).forEach((m,index)=>{let div=document.createElement("div");div.className="bubble "+(m.role==="user"?"user":"bot");if(m.role==="assistant"){renderAssistant(div,m.content);}else div.textContent=m.content;el.append(div)});el.scrollTop=el.scrollHeight}
async function loadQuota(){const el=$("quotaStatus"),premium=$("premiumAccountStatus");if(!token){if(el){el.textContent="Gastmodus · Chats nur auf diesem Gerät gespeichert";el.className="quotaStatus"}if(premium)premium.textContent="Ohne Konto nutzbar · keine Synchronisierung";if(!busy&&$("send"))$("send").disabled=false;return}try{const q=await api("/api/usage");if(q.unlimited){if(el){el.textContent="Admin · unbegrenzte Nachrichten";el.className="quotaStatus adminQuota"}if(premium)premium.textContent="Admin-Konto · unbegrenzte KI-Nutzung.";if(!busy&&$("send"))$("send").disabled=false;return}const tierNames={premium:"Premium",premium_plus:"Premium Plus",premium_pro:"Premium Pro"};if(premium){const tier=q.premiumActive?tierNames[q.premiumTier]||"Premium":"Free";const expiry=q.premiumExpiresAt?" · gültig bis "+new Date(q.premiumExpiresAt).toLocaleDateString("de-DE"):"";premium.textContent=tier+" · "+(q.remaining??0)+" von "+(q.limit||30)+" Nachrichten heute übrig"+expiry+(q.blocked?" · Tageslimit erreicht":"");premium.classList.toggle("premiumActive",!!q.premiumActive)}if(el){if(q.blocked){el.textContent="Pause bis "+new Date(q.until).toLocaleString("de-DE");el.className="quotaStatus quotaBlocked";$("send").disabled=true;return}el.textContent="Tagesbudget: "+q.remaining+" von "+(q.limit||30)+" Nachrichten übrig";el.className="quotaStatus";if(!busy)$("send").disabled=false}}catch(error){if(el)el.textContent="Nutzung derzeit nicht verfügbar";if(premium)premium.textContent="Premium-Status konnte gerade nicht geladen werden."}}
async function send(){
 if(busy)return;
 const input=$("prompt"),sendButton=$("send"),chatPane=$("chat");
 const text=input.value.trim();
 if(!text&&!photoData)return;
 busy=true;sendButton.disabled=true;input.value="";
 history.push({role:"user",content:text+(photoData?" [Foto angehängt]":"")});render();
 const wait=document.createElement("div");wait.className="bubble bot thinkingBubble";
 wait.innerHTML='<span class="thinkingLabel"><span class="thinkingOrb"></span><strong>TILLBOT denkt nach</strong></span><span class="thinkingStatus">Nachricht wird vorbereitet …</span><span class="thinkingDots" aria-hidden="true"><i></i><i></i><i></i></span>';
 chatPane.append(wait);chatPane.scrollTop=chatPane.scrollHeight;
 let statusTimer=setInterval(()=>{const s=wait.querySelector(".thinkingStatus");if(!s)return;const stages=["Moment, ich schaue mir deine Nachricht genau an …","Ich ordne die wichtigsten Punkte …","Ich prüfe, welcher Lösungsweg am besten passt …","Ich formuliere die Lösung verständlich und Schritt für Schritt …"];s.textContent=stages[(Number(wait.dataset.stage||0)+1)%stages.length];wait.dataset.stage=String(Number(wait.dataset.stage||0)+1)},1800);
 let streamTimeout=null;
 try{
  if(!activeId){if(token){const created=await api("/api/chats",{method:"POST",body:JSON.stringify({title:text.slice(0,70)||"Neuer Chat"})});if(!created||!created.id)throw new Error("Der neue Chat konnte nicht angelegt werden.");activeId=created.id}else{activeId="guest-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,8)}localStorage.setItem("tb-active-chat-id",String(activeId))}
  const streamController=new AbortController();
  streamTimeout=setTimeout(()=>streamController.abort(),90000);
  let answer="";
  const useCore=!photoData&&text.length<=20000;
  if(useCore){
   // CORE is the default text assistant. The authenticated workspace still stores the conversation below.
   let response;
   try{response=await fetch(API+"/api/core/chat",{method:"POST",headers:headers(),signal:streamController.signal,body:JSON.stringify({message:text,history:history.slice(-9,-1),answerMode:"balanced"})})}
   catch(coreError){if(coreError.name==="AbortError")throw new Error("CORE antwortet gerade nicht rechtzeitig. Bitte versuche es erneut.");throw coreError}
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(data.error||"CORE konnte gerade nicht antworten.");
   answer=String(data.answer||"");
   const statusEl=wait.querySelector(".thinkingStatus");if(statusEl)statusEl.textContent="TILLBOT CORE hat geantwortet";
   wait.textContent=answer;
  }else{
   let response;
   try{response=await fetch(API+"/api/chat",{method:"POST",headers:headers(),signal:streamController.signal,body:JSON.stringify({message:text,history:history.slice(0,-1),image:photoData?{data:photoData,mime:photoMime}:null,model:selectedChatModel,stream:true})})}
   catch(streamError){if(streamError.name==="AbortError")throw new Error("Die Antwort dauert zu lange. Bitte prüfe deine Verbindung und versuche es erneut.");throw streamError}
   if(!response.ok){let er={};try{er=await response.json()}catch{}throw Error(er.error||er.answer||"HTTP "+response.status)}
   if(!response.body)throw Error("Streaming wird vom Browser nicht unterstützt.");
   const reader=response.body.getReader(),decoder=new TextDecoder();let pending="";
   const statusEl=wait.querySelector(".thinkingStatus");if(statusEl)statusEl.textContent="Antwort wird generiert …";wait.querySelector(".thinkingDots")?.remove();
   while(true){const {done,value}=await reader.read();if(done)break;pending+=decoder.decode(value,{stream:true});const events=pending.split("\n\n");pending=events.pop()||"";for(const event of events){const line=event.split("\n").find(x=>x.startsWith("data:"));if(!line)continue;try{const data=JSON.parse(line.slice(5).trim());if(data.delta){answer+=data.delta;wait.textContent=answer}}catch{}}}
  }
  clearTimeout(streamTimeout);streamTimeout=null;
  if(!answer)throw Error("Die KI hat keine Antwort geliefert.");
  history.push({role:"assistant",content:answer});if(autoSpeakEnabled)speakAssistantText(answer);photoData=null;$("photoPreview").classList.add("hidden");$("photoPreview").innerHTML="";
  // Persist without calling loadChats(), which reopens the active chat and resets the view.
  if(token){await api("/api/chats/"+encodeURIComponent(activeId),{method:"PUT",body:JSON.stringify({title:history.find(x=>x.role==="user")?.content?.slice(0,70)||"Chat",history})});try{const list=await api("/api/chats");if(Array.isArray(list)){chats=list;renderChatList()}}catch(listError){console.warn("Chatliste konnte nicht aktualisiert werden:",listError)}}else{saveGuestChat();renderChatList()}
  try{await loadQuota()}catch{}
 }catch(e){
  history.push({role:"assistant",content:"Die Nachricht konnte nicht vollständig verarbeitet werden: "+e.message});if(!token){try{saveGuestChat();renderChatList()}catch(storageError){console.warn("Lokales Speichern nicht möglich",storageError)}}
  try{await loadQuota()}catch{}
 }finally{
  clearInterval(statusTimer);if(streamTimeout)clearTimeout(streamTimeout);busy=false;if(!$("quotaStatus").classList.contains("quotaBlocked"))sendButton.disabled=false;
  render();input.focus();chatPane.scrollTop=chatPane.scrollHeight;
 }
}
$("send").onclick=send;
let enterToSend=localStorage.getItem("tb-enter-send")!=="false";
$("prompt").onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey&&enterToSend){e.preventDefault();send()}};

const promptBox=$("prompt");
const quickTools=document.createElement("div");quickTools.className="tbQuickTools";quickTools.setAttribute("aria-label","KI-Schnellaktionen");
const quickActions=[["✨ Verbessern","Verbessere zuerst meinen folgenden Prompt und bearbeite dann die Aufgabe klar, präzise und vollständig:\n\n"],["🧭 Schritte","Bearbeite die folgende Aufgabe Schritt für Schritt und nummeriere die Schritte verständlich:\n\n"],["💡 Ideen","Entwickle mehrere unterschiedliche, kreative Ideen zu diesem Thema und erkläre kurz die Vorteile:\n\n"],["🪶 Kurz","Antworte möglichst knapp, klar und ohne unnötige Wiederholungen:\n\n"],["🎓 Einfach","Erkläre das Thema einfach und verständlich, mit einem passenden Beispiel:\n\n"]];
quickActions.forEach(([label,prefix])=>{const b=document.createElement("button");b.type="button";b.className="tbQuickAction";b.textContent=label;b.addEventListener("click",()=>{const value=promptBox.value.trim();if(!value){promptBox.focus();promptBox.placeholder="Schreib zuerst deine Aufgabe …";return}promptBox.value=prefix+value;promptBox.dispatchEvent(new Event("input"));promptBox.focus();promptBox.setSelectionRange(promptBox.value.length,promptBox.value.length)});quickTools.append(b)});
const shortcutButton=document.createElement("button");shortcutButton.type="button";shortcutButton.className="tbQuickAction tbShortcutButton";shortcutButton.textContent="⌘ Tastenkürzel";shortcutButton.setAttribute("aria-expanded","false");
const shortcutPanel=document.createElement("div");shortcutPanel.className="tbShortcutPanel";shortcutPanel.hidden=true;shortcutPanel.innerHTML="<strong>Tastatursteuerung</strong><span><kbd>Enter</kbd> Senden</span><span><kbd>Shift</kbd> + <kbd>Enter</kbd> Neue Zeile</span><span><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> Eingabe fokussieren</span><span><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Enter</kbd> Senden</span><span><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Shift</kbd> + <kbd>N</kbd> Neuer Chat</span><span><kbd>Esc</kbd> Hilfe schließen";
shortcutButton.addEventListener("click",()=>{shortcutPanel.hidden=!shortcutPanel.hidden;shortcutButton.setAttribute("aria-expanded",String(!shortcutPanel.hidden))});
quickTools.append(shortcutButton);promptBox.insertAdjacentElement("afterend",quickTools);quickTools.insertAdjacentElement("afterend",shortcutPanel);
const promptMeta=document.createElement("div");promptMeta.className="tbPromptMeta";promptMeta.innerHTML='<span>Dein Arbeitsbereich · TILLBOT CORE</span><span class="tbPromptCount">0 Zeichen</span>';shortcutPanel.insertAdjacentElement("afterend",promptMeta);
function updatePromptMeta(){promptMeta.querySelector(".tbPromptCount").textContent=promptBox.value.length.toLocaleString("de-DE")+" Zeichen";promptBox.style.height="auto";promptBox.style.height=Math.min(promptBox.scrollHeight,180)+"px"}
promptBox.addEventListener("input",updatePromptMeta);updatePromptMeta();
$("clearPrompt")?.addEventListener("click",()=>{promptBox.value="";updatePromptMeta();promptBox.focus()});
document.addEventListener("keydown",e=>{const mod=e.ctrlKey||e.metaKey;if(mod&&e.key.toLowerCase()==="k"){e.preventDefault();promptBox.focus()}else if(mod&&e.key==="Enter"){e.preventDefault();send()}else if(mod&&e.shiftKey&&e.key.toLowerCase()==="n"){e.preventDefault();$("newChat")?.click()}else if(e.key==="Escape"&&!shortcutPanel.hidden){shortcutPanel.hidden=true;shortcutButton.setAttribute("aria-expanded","false")}});

$("newChat").onclick=()=>{activeId=null;localStorage.removeItem("tb-active-chat-id");history=[];renderChatList();render();$("prompt").focus();$("sidebar").classList.remove("open")};$("logout").onclick=()=>{if(!token){localStorage.removeItem("tb-guest-mode");activeId=null;history=[];authMode(false);$("auth").classList.remove("hidden");$("app").classList.add("hidden");return}localStorage.removeItem("tb-token");token=null;user=null;start()};
const sidebar=$("sidebar"),menuButton=$("menu");
const sidebarScrim=document.createElement("button");sidebarScrim.type="button";sidebarScrim.className="sidebarScrim";sidebarScrim.setAttribute("aria-label","Menü schließen");sidebarScrim.tabIndex=-1;sidebar.after(sidebarScrim);
function closeSidebar(){sidebar.classList.remove("open");menuButton?.setAttribute("aria-expanded","false")}
function toggleSidebar(){if(matchMedia("(max-width: 820px)").matches){const open=!sidebar.classList.contains("open");sidebar.classList.toggle("open",open);menuButton?.setAttribute("aria-expanded",String(open));if(open)$("closeMenu")?.focus()}else{document.body.classList.toggle("sidebar-collapsed");menuButton?.setAttribute("aria-expanded",String(!document.body.classList.contains("sidebar-collapsed")))}}
menuButton?.setAttribute("aria-label","Menü öffnen oder schließen");menuButton?.setAttribute("aria-expanded","false");menuButton?.addEventListener("click",toggleSidebar);$("closeMenu").onclick=closeSidebar;sidebarScrim.onclick=closeSidebar;const themes=["light","ocean","forest","night"];const savedTheme=localStorage.getItem("tb-theme");let themeIndex=Math.max(0,themes.indexOf(!savedTheme||savedTheme==="ocean"?"light":savedTheme));function applyTheme(){document.body.dataset.theme=themes[themeIndex];localStorage.setItem("tb-theme",themes[themeIndex]);$("themeSelect").value=themes[themeIndex]}$("themeSelect").onchange=e=>{themeIndex=themes.indexOf(e.target.value);applyTheme()};applyTheme();$("theme").onclick=()=>{themeIndex=(themeIndex+1)%themes.length;applyTheme()};const workspaceModes=["comfortable","compact","focus"];let workspaceMode=localStorage.getItem("tb-workspace")||"comfortable";function applyWorkspace(){document.body.dataset.workspace=workspaceMode;$("workspaceMode").value=workspaceMode;localStorage.setItem("tb-workspace",workspaceMode)}$("workspaceMode").onchange=e=>{workspaceMode=workspaceModes.includes(e.target.value)?e.target.value:"comfortable";applyWorkspace()};applyWorkspace();const savedFont=localStorage.getItem("tb-font")||"17";$("fontSize").value=savedFont;document.documentElement.style.fontSize=savedFont+"px";$("fontSize").onchange=e=>{document.documentElement.style.fontSize=e.target.value+"px";localStorage.setItem("tb-font",e.target.value)};
let installPrompt=null;window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();installPrompt=e;const b=$("installApp");if(b)b.disabled=false});window.addEventListener("appinstalled",()=>{$("installMsg").textContent="TILLBOT wurde installiert.";installPrompt=null});$("installApp").onclick=async()=>{const msg=$("installMsg");if(installPrompt){installPrompt.prompt();const result=await installPrompt.userChoice;msg.textContent=result.outcome==="accepted"?"Installation gestartet.":"Installation abgebrochen.";installPrompt=null}else if(/iphone|ipad|ipod/i.test(navigator.userAgent)&&!window.MSStream){msg.textContent="iPhone/iPad: In Safari auf Teilen → Zum Home-Bildschirm."; }else if(/android/i.test(navigator.userAgent)){msg.textContent="Android: Im Browser-Menü „App installieren“ oder „Zum Startbildschirm“ wählen."}else{msg.textContent="Installieren ist hier nicht direkt verfügbar. Nutze Browser-Menü → App installieren / Zum Startbildschirm."}};
function esc(v){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function loadMyTickets(){const el=$("myTickets");el.textContent="Tickets laden …";try{const ts=await api("/api/support/tickets");el.innerHTML=ts.length?ts.map(t=>'<article class="ticketCard"><b>#'+t.id+' · '+esc(t.subject)+'</b><span class="ticketStatus">'+esc(t.status)+'</span><p>'+esc(t.message)+'</p>'+(t.admin_reply?'<p class="ticketReply"><b>Support:</b> '+esc(t.admin_reply)+'</p>':'')+'</article>').join(""):"Noch keine Tickets."}catch(e){el.textContent=e.message}}
$("ticketSend").onclick=async()=>{const b=$("ticketSend");b.disabled=true;try{await api("/api/support/tickets",{method:"POST",body:JSON.stringify({subject:$("ticketSubject").value,message:$("ticketMessage").value})});$("ticketMsg").textContent="Ticket erstellt!";$("ticketSubject").value="";$("ticketMessage").value="";await loadMyTickets()}catch(e){$("ticketMsg").textContent=e.message}finally{b.disabled=false}};
$("exportChat").onclick=()=>{if(!history.length){$("exportMsg").textContent="Dieser Chat ist noch leer.";return}const lines=history.map(m=>(m.role==="user"?"Du":"TILLBOT")+": "+m.content).join("\n\n");const blob=new Blob([lines],{type:"text/plain;charset=utf-8"}),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download="tillbot-chat-"+new Date().toISOString().slice(0,10)+".txt";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);$("exportMsg").textContent="Chat wurde heruntergeladen."};
const homeDefaults={greeting:"Was möchtest du heute erschaffen?",subtitle:"Frag drauf los. Ideen, Wissen und Kreativität – alles an einem Ort.",accent:"blue",layout:"classic"};function applyHomeCustomize(){let cfg;try{cfg={...homeDefaults,...JSON.parse(localStorage.getItem("tb-home-custom")||"{}")}}catch{cfg=homeDefaults}const title=$("homeTitle"),sub=$("homeSubtitleText");if(title)title.textContent=cfg.greeting;if(sub)sub.textContent=cfg.subtitle;document.body.dataset.homeAccent=cfg.accent;document.body.dataset.homeLayout=cfg.layout;$("homeGreeting").value=cfg.greeting;$("homeSubtitle").value=cfg.subtitle;$("homeAccent").value=cfg.accent;$("homeLayout").value=cfg.layout}function saveHomeCustomize(){const cfg={greeting:$("homeGreeting").value.trim().slice(0,70)||homeDefaults.greeting,subtitle:$("homeSubtitle").value.trim().slice(0,160)||homeDefaults.subtitle,accent:["blue","mint","violet","rose"].includes($("homeAccent").value)?$("homeAccent").value:"blue",layout:["classic","minimal","focus"].includes($("homeLayout").value)?$("homeLayout").value:"classic"};localStorage.setItem("tb-home-custom",JSON.stringify(cfg));applyHomeCustomize();$("homeCustomizeMsg").textContent="Deine Startseite wurde gespeichert ✓"}$("saveHomeCustomize").onclick=saveHomeCustomize;$("resetHomeCustomize").onclick=()=>{localStorage.removeItem("tb-home-custom");applyHomeCustomize();$("homeCustomizeMsg").textContent="Standard wiederhergestellt."};applyHomeCustomize();$("settingsBtn").onclick=()=>{$("settingsDialog").showModal();loadMyTickets()};
$("closeSettings").onclick=()=>$("settingsDialog").close();
$("refreshPremiumStatus")?.addEventListener("click",loadQuota);
const enterSetting=$("enterToSend"),motionSetting=$("reduceMotion");
enterSetting.checked=enterToSend;
enterSetting.onchange=()=>{enterToSend=enterSetting.checked;localStorage.setItem("tb-enter-send",String(enterToSend))};
function applyReducedMotion(){const enabled=localStorage.getItem("tb-reduce-motion")==="true";document.body.dataset.reduceMotion=String(enabled);motionSetting.checked=enabled}
motionSetting.onchange=()=>{localStorage.setItem("tb-reduce-motion",String(motionSetting.checked));applyReducedMotion()};
applyReducedMotion();
$("clearLocalSettings").onclick=()=>{if(!confirm("Lokale Design- und Bedienungseinstellungen zurücksetzen? Chats und dein Konto bleiben erhalten."))return;["tb-theme","tb-workspace","tb-font","tb-home-custom","tb-enter-send","tb-reduce-motion"].forEach(k=>localStorage.removeItem(k));$("localSettingsMsg").textContent="Lokale Einstellungen zurückgesetzt. Seite wird aktualisiert …";setTimeout(()=>location.reload(),400)};

$("bootstrapAdmin").onclick=async()=>{let b=$("bootstrapAdmin");b.disabled=true;$("bootstrapMsg").textContent="";try{await api("/api/admin/bootstrap",{method:"POST",body:JSON.stringify({setupSecret:$("adminSetupCode").value})});$("bootstrapMsg").textContent="Admin aktiviert! Bitte abmelden und neu anmelden.";$("adminSetupCode").value=""}catch(e){$("bootstrapMsg").textContent=e.message}finally{b.disabled=false}};

async function loadMetrics(){const el=$("serverMetrics");el.innerHTML="<p>Messwerte laden …</p>";try{const m=await api("/api/admin/metrics");const fmt=n=>{if(n<1024)return n+" B";if(n<1048576)return (n/1024).toFixed(1)+" KB";return (n/1048576).toFixed(1)+" MB"};el.innerHTML='<div class="metricGrid"><article><small>STATUS</small><strong style="color:#35d99c">● ONLINE</strong></article><article><small>CPU (Prozess)</small><strong>'+m.cpuProcessPercent+'%</strong></article><article><small>RAM (RSS)</small><strong>'+fmt(m.memory.rss)+'</strong></article><article><small>Heap</small><strong>'+fmt(m.memory.heapUsed)+' / '+fmt(m.memory.heapTotal)+'</strong></article><article><small>DB-Dateigröße</small><strong>'+fmt(m.databaseBytes)+'</strong></article><article><small>Uptime</small><strong>'+Math.floor(m.uptimeSeconds/3600)+' h '+Math.floor(m.uptimeSeconds%3600/60)+' min</strong></article><article><small>Accounts</small><strong>'+m.users+'</strong></article><article><small>Chats</small><strong>'+m.chats+'</strong></article><article><small>Node</small><strong>'+m.node+'</strong></article></div><p class="metricsNote">CPU bezieht sich auf den Node-Prozess. Messwerte sind Momentaufnahmen.</p>'}catch(e){el.textContent="Monitoring-Fehler: "+e.message}try{const g=await api("/api/admin/guard");const panel=document.createElement("section");panel.className="guardAdminSummary";const heading=document.createElement("strong");heading.textContent="TILLBOT GUARD · Schutzübersicht";const summary=document.createElement("p");summary.textContent=g.activeBlocks+" aktive 24-Stunden-Sperren · "+g.events.length+" aktuelle Schutzereignisse";panel.append(heading,summary);const list=document.createElement("div");list.className="guardAdminEvents";g.events.slice(0,6).forEach(item=>{const row=document.createElement("p");row.textContent=item.subject+" · "+item.strikes+" Anfragen · "+(item.blockedUntil?"gesperrt bis "+new Date(item.blockedUntil).toLocaleString("de-DE"):"beobachtet");list.append(row)});panel.append(list);el.append(panel)}catch(e){const note=document.createElement("p");note.className="metricsNote";note.textContent="GUARD-Status nicht verfügbar: "+e.message;el.append(note)}}async function loadDailyQuotaAdmin(){try{const q=await api("/api/admin/quota");$("dailyQuotaInput").value=q.limit;$("dailyQuotaMsg").textContent=""}catch(e){$("dailyQuotaMsg").textContent=e.message}}
$("saveDailyQuota").onclick=async()=>{const btn=$("saveDailyQuota");btn.disabled=true;try{const q=await api("/api/admin/quota",{method:"PUT",body:JSON.stringify({limit:$("dailyQuotaInput").value})});$("dailyQuotaInput").value=q.limit;$("dailyQuotaMsg").textContent="Budget gespeichert: "+q.limit+" pro Tag";await loadQuota()}catch(e){$("dailyQuotaMsg").textContent=e.message}finally{btn.disabled=false}};
async function loadMaintenanceControl(){try{const m=await api("/api/maintenance");$("maintenanceAdminStatus").textContent=m.enabled?"● AKTIV – KI ist für Nutzer pausiert":"● AUS – KI ist verfügbar";$("maintenanceAdminStatus").className="maintenanceStatus "+(m.enabled?"isOn":"isOff");$("maintenanceAdminMessage").value=m.message||"";$("maintenanceToggle").textContent=m.enabled?"Wartungsmodus deaktivieren":"Wartungsmodus aktivieren";$("maintenanceToggle").dataset.enabled=String(m.enabled)}catch(e){$("maintenanceAdminStatus").textContent=e.message}}
$("applyMaintenancePreset").onclick=()=>{const p=$("maintenancePreset").value;const texts={maintenance:"Wir verbessern TILLBOT gerade für dich. In Kürze sind wir wieder da.",update:"TILLBOT erhält gerade ein Update mit Verbesserungen. Wir sind bald wieder verfügbar.",short:"TILLBOT ist kurz pausiert. Bitte schau in wenigen Minuten wieder vorbei.",custom:""};if(p!=="custom")$("maintenanceAdminMessage").value=texts[p]};
$("maintenanceToggle").onclick=async()=>{const btn=$("maintenanceToggle"),enabled=btn.dataset.enabled!=="true";btn.disabled=true;$("maintenanceAdminMsg").textContent="";try{await api("/api/admin/maintenance",{method:"PUT",body:JSON.stringify({enabled,message:$("maintenanceAdminMessage").value})});$("maintenanceAdminMsg").textContent=enabled?"Wartungsmodus aktiviert.":"Wartungsmodus deaktiviert.";await loadMaintenanceControl();await checkMaintenance()}catch(e){$("maintenanceAdminMsg").textContent=e.message}finally{btn.disabled=false}};
async function runSecurityAudit(){const el=$("securityAuditResult"),btn=$("runSecurityAudit");btn.disabled=true;el.textContent="Prüfung läuft …";try{const a=await api("/api/admin/security-audit");el.innerHTML="";const head=document.createElement("p");head.className="auditSummary";head.textContent=a.score+"/"+a.total+" ohne Warnung · "+(a.warnings||0)+" Hinweise · "+(a.failures||0)+" Fehler · "+new Date(a.checkedAt).toLocaleString("de-DE");el.append(head);a.checks.forEach(c=>{const row=document.createElement("div");row.className="auditRow "+(c.status==="warning"?"auditWarning":c.ok?"auditOk":"auditFail");const title=document.createElement("strong");title.textContent=(c.ok?"✓ ":c.status==="warning"?"△ HINWEIS: ":"⚠ FEHLER: ")+c.name;const detail=document.createElement("small");detail.textContent=c.detail;row.append(title,detail);el.append(row)});const note=document.createElement("small");note.className="auditDisclaimer";note.textContent=a.note;el.append(note)}catch(e){el.textContent="Prüfung fehlgeschlagen: "+e.message}finally{btn.disabled=false}}
$("runSecurityAudit").onclick=runSecurityAudit;
// Admin command palette: every action uses existing admin-authenticated API endpoints.
const commandInput=$("adminCommand"),commandOutput=$("adminCommandOutput");
async function executeAdminCommand(){const raw=(commandInput.value||"").trim(),cmd=raw.toLowerCase();if(!cmd)return;commandOutput.textContent="> "+raw+"\n";commandInput.value="";try{switch(cmd){case"help":commandOutput.textContent+="Befehle: help · status · audit · maintenance on · maintenance off · shutdown · metrics · users";break;case"status":{const m=await api("/api/maintenance");commandOutput.textContent+=m.enabled?"Wartungsmodus AKTIV: "+m.message:"Systemstatus: normal";break}case"audit":await runSecurityAudit();commandOutput.textContent+="Sicherheitsprüfung im Audit-Bereich ausgeführt.";break;case"maintenance on":case"shutdown":{await api("/api/admin/maintenance",{method:"PUT",body:JSON.stringify({enabled:true,message:cmd==="shutdown"?"TILLBOT ist vorübergehend offline (Wartungsmodus).":"TILLBOT wird gerade gewartet. Bitte später erneut versuchen."})});commandOutput.textContent+="Wartungsmodus aktiviert. KI-Anfragen normaler Nutzer pausiert; Render-Prozess läuft weiter.";await loadMaintenanceControl();await checkMaintenance();break}case"maintenance off":{await api("/api/admin/maintenance",{method:"PUT",body:JSON.stringify({enabled:false})});commandOutput.textContent+="Wartungsmodus deaktiviert.";await loadMaintenanceControl();await checkMaintenance();break}case"metrics":await loadMetrics();commandOutput.textContent+="Metriken aktualisiert (siehe Systemmetriken).";break;case"users":await loadAdminUsers();commandOutput.textContent+="Benutzerliste aktualisiert.";break;default:commandOutput.textContent+="Unbekannter Befehl. help zeigt alle Befehle."}}catch(e){commandOutput.textContent+="Fehler: "+e.message+" (Admin-Login/API prüfen)"}}
$("runAdminCommand").onclick=executeAdminCommand;commandInput.addEventListener("keydown",e=>{if(e.key==="Enter")executeAdminCommand()});

const studioDefaults={title:"TILLBOT Control Center",accent:"ocean",density:"normal",metrics:true,security:true,users:true,tickets:true,quota:true,maintenance:true};function applyStudio(){let c;try{c={...studioDefaults,...JSON.parse(localStorage.getItem("tb-admin-studio")||"{}")}}catch{c=studioDefaults}$("studioTitle").value=c.title||studioDefaults.title;$("adminDashboardTitle").textContent=c.title||studioDefaults.title;Object.entries({studioAccent:c.accent,studioDensity:c.density}).forEach(([id,v])=>$(id).value=v);Object.entries({studioMetrics:c.metrics,studioSecurity:c.security,studioUsers:c.users,studioTickets:c.tickets,studioQuota:c.quota,studioMaintenance:c.maintenance}).forEach(([id,v])=>$(id).checked=v);$("adminDialog").dataset.studioAccent=c.accent;$("adminDialog").dataset.studioDensity=c.density;const sections={studioMetrics:"serverMetrics",studioSecurity:".securityAudit",studioUsers:".userAdmin",studioTickets:"#loadTickets",studioQuota:".quotaAdmin",studioMaintenance:".maintenanceAdmin"};Object.entries(sections).forEach(([key,sel])=>{const target=$(sel)||$("adminDialog").querySelector(sel);if(target){const section=target.matches("section")?target:target.closest("section");if(section)section.classList.toggle("studioHidden",!$(key).checked)}})}function saveStudio(){const c={title:$("studioTitle").value.trim().slice(0,45)||studioDefaults.title,accent:$("studioAccent").value,density:$("studioDensity").value,metrics:$("studioMetrics").checked,security:$("studioSecurity").checked,users:$("studioUsers").checked,tickets:$("studioTickets").checked,quota:$("studioQuota").checked,maintenance:$("studioMaintenance").checked};localStorage.setItem("tb-admin-studio",JSON.stringify(c));applyStudio();$("studioMsg").textContent="Admin Studio gespeichert ✓"}$("saveStudio").onclick=saveStudio;$("resetStudio").onclick=()=>{localStorage.removeItem("tb-admin-studio");applyStudio();$("studioMsg").textContent="Studio-Standard wiederhergestellt."};["studioAccent","studioDensity","studioMetrics","studioSecurity","studioUsers","studioTickets","studioQuota","studioMaintenance"].forEach(id=>$(id).addEventListener("change",applyStudio));$("studioInstall").onclick=()=>$("installApp").click();$("studioExport").onclick=()=>{const blob=new Blob([JSON.stringify(JSON.parse(localStorage.getItem("tb-admin-studio")||"{}"),null,2)],{type:"application/json"});const url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download="tillbot-studio-settings.json";link.click();URL.revokeObjectURL(url)};$("studioImport").onclick=()=>$("studioImportFile").click();$("studioImportFile").onchange=async e=>{try{const cfg=JSON.parse(await e.target.files[0].text());if(!cfg||typeof cfg!=="object"||Array.isArray(cfg))throw Error("Ungültige Datei");localStorage.setItem("tb-admin-studio",JSON.stringify({...studioDefaults,...cfg}));applyStudio();$("studioMsg").textContent="Einstellungen importiert ✓"}catch(err){$("studioMsg").textContent="Import fehlgeschlagen: "+err.message}e.target.value=""};$("studioShortcut").onclick=()=>location.href="./studio.html";async function loadAdminOverview(){const grid=$("adminOverviewGrid"),users=$("adminRecentUsers"),tickets=$("adminRecentTickets"),msg=$("adminOverviewMsg"),btn=$("refreshAdminOverview");if(btn)btn.disabled=true;grid.textContent="Aktivitätsdaten werden geladen …";try{const x=await api("/api/admin/overview");const cards=[["Konten gesamt",x.users.total],["Neue Konten · 7 Tage",x.users.newLast7Days],["E-Mail bestätigt",x.users.verified],["Aktive Nutzer · heute",x.activeUsersToday],["Chats aktiv · 24 h",x.chats.activeLast24Hours],["Offene Tickets",x.tickets.open]];grid.replaceChildren();cards.forEach(([label,value])=>{const card=document.createElement("article"),small=document.createElement("small"),strong=document.createElement("strong");small.textContent=label;strong.textContent=String(value);card.append(small,strong);grid.append(card)});const addRows=(root,items,format,empty)=>{root.replaceChildren();if(!items.length){root.textContent=empty;return}items.forEach(item=>{const row=document.createElement("div");row.className="adminOverviewRow";row.textContent=format(item);root.append(row)})};addRows(users,x.recentUsers,u=>u.username+" · "+u.role+" · "+(u.created_at?new Date(u.created_at).toLocaleDateString("de-DE"):"Datum n. v."),"Noch keine Konten.");addRows(tickets,x.recentTickets,t=>"#"+t.id+" · "+t.username+" · "+t.subject+" ("+t.status+")","Noch keine Tickets.");msg.textContent="Aktualisiert · "+new Date(x.checkedAt).toLocaleString("de-DE")+" · Tickets gesamt: "+x.tickets.total+" · In Bearbeitung: "+x.tickets.inProgress+" · Geschlossen: "+x.tickets.closed}catch(e){msg.textContent="Übersicht nicht verfügbar: "+e.message;grid.textContent="Keine Daten verfügbar."}finally{if(btn)btn.disabled=false}}$("refreshAdminOverview").onclick=loadAdminOverview;


async function loadFeatureAvailability(){try{const f=await api("/api/features");$("voiceBtn").hidden=!f.voice_mode;$("speakLastBtn").hidden=!f.voice_mode;$("photoBtn").hidden=!f.file_analysis;$("cameraBtn").hidden=!f.file_analysis;const code=$("powerTools")?.querySelector('[data-tool="code"]');if(code)code.hidden=!f.code_mode;const memory=$("memorySettings");if(memory)memory.hidden=!f.memory;const workspace=$("workspaceSettings");if(workspace)workspace.hidden=!f.workspaces}catch(e){console.warn("Feature-Status nicht geladen",e)}}
function enableAdminWidgetSorting(){const dialog=$("adminDialog");if(!dialog)return;let nodes=[...dialog.querySelectorAll(":scope > section.adminActions")];nodes.forEach((node,index)=>{node.dataset.widgetId=node.dataset.widgetId||"widget-"+index});let order=[];try{order=JSON.parse(localStorage.getItem("tb-admin-widget-order")||"[]")}catch{}order.forEach(id=>{const node=nodes.find(x=>x.dataset.widgetId===id);if(node)dialog.append(node)});nodes=[...dialog.querySelectorAll(":scope > section.adminActions")];nodes.forEach(node=>{if(node.dataset.sortReady==="true")return;node.dataset.sortReady="true";node.draggable=true;node.title="Ziehen, um dieses Dashboard-Widget zu verschieben";node.addEventListener("dragstart",e=>{e.dataTransfer.setData("text/plain",node.dataset.widgetId);e.dataTransfer.effectAllowed="move";node.classList.add("widgetDragging")});node.addEventListener("dragend",()=>node.classList.remove("widgetDragging"));node.addEventListener("dragover",e=>{e.preventDefault();e.dataTransfer.dropEffect="move"});node.addEventListener("drop",e=>{e.preventDefault();const id=e.dataTransfer.getData("text/plain"),dragged=[...dialog.querySelectorAll(":scope > section.adminActions")].find(x=>x.dataset.widgetId===id);if(!dragged||dragged===node)return;const rect=node.getBoundingClientRect();dialog.insertBefore(dragged,e.clientY<rect.top+rect.height/2?node:node.nextSibling);localStorage.setItem("tb-admin-widget-order",JSON.stringify([...dialog.querySelectorAll(":scope > section.adminActions")].map(x=>x.dataset.widgetId)))})})}
enableAdminWidgetSorting();
async function loadPreferences(){try{const p=await api("/api/preferences");selectedChatModel=p.model||selectedChatModel;$("personalModel").replaceChildren();p.models.forEach(m=>{const o=document.createElement("option");o.value=m;o.textContent=({"openai/gpt-oss-120b":"GPT-OSS 120B · Starkes Allround-Modell","openai/gpt-oss-20b":"GPT-OSS 20B · Schnell und effizient","qwen/qwen3.8-27b":"Qwen 3.8 27B · Denken und multimodal"})[m]||m;$("personalModel").append(o)});$("personalModel").value=selectedChatModel;const hub=$("modelHub");if(hub){hub.replaceChildren();p.models.forEach(m=>{const card=document.createElement("button");card.type="button";card.className="modelHubCard"+(m===selectedChatModel?" active":"");const name=document.createElement("strong"),desc=document.createElement("small");name.textContent=({"openai/gpt-oss-120b":"GPT-OSS 120B","openai/gpt-oss-20b":"GPT-OSS 20B","qwen/qwen3.8-27b":"Qwen 3.8 27B"})[m]||m;desc.textContent=({"openai/gpt-oss-120b":"Starkes Reasoning für komplexe Aufgaben und Code","openai/gpt-oss-20b":"Schnelle Antworten für den Alltag","qwen/qwen3.8-27b":"Reasoning, Code und Bildverständnis"})[m]||"Über Groq bereitgestelltes Modell";card.append(name,desc);card.addEventListener("click",()=>{$("personalModel").value=m;hub.querySelectorAll(".modelHubCard").forEach(x=>x.classList.toggle("active",x===card));$("modelPickerBtn")?.replaceChildren(document.createTextNode("TILLBOT CORE "),Object.assign(document.createElement("span"),{textContent:"⌄"}))});hub.append(card)})}$("personalInstructions").value=p.instructions||"";$("preferencesMsg").textContent="Deine Einstellungen sind geladen."}catch(e){$("preferencesMsg").textContent=e.message}}
$("savePreferences").onclick=async()=>{const b=$("savePreferences");b.disabled=true;try{const p=await api("/api/preferences",{method:"PUT",body:JSON.stringify({model:$("personalModel").value,instructions:$("personalInstructions").value})});selectedChatModel=p.model;$("preferencesMsg").textContent="Persönliche KI-Einstellungen gespeichert ✓"}catch(e){$("preferencesMsg").textContent=e.message}finally{b.disabled=false}};
async function loadMemories(){try{const rows=await api("/api/memories"),root=$("memoryList");root.replaceChildren();if(!rows.length){root.textContent="Noch keine Erinnerungen gespeichert.";return}rows.forEach(m=>{const card=document.createElement("div");card.className="memoryRow";const title=document.createElement("strong"),content=document.createElement("p"),del=document.createElement("button");title.textContent=m.title;content.textContent=m.content;del.type="button";del.textContent="Erinnerung löschen";del.onclick=async()=>{del.disabled=true;try{await api("/api/memories/"+m.id,{method:"DELETE"});await loadMemories();$("memoryMsg").textContent="Erinnerung gelöscht."}catch(e){$("memoryMsg").textContent=e.message}finally{del.disabled=false}};card.append(title,content,del);root.append(card)})}catch(e){$("memoryMsg").textContent=e.message}}
$("saveMemory").onclick=async()=>{const b=$("saveMemory");b.disabled=true;try{await api("/api/memories",{method:"POST",body:JSON.stringify({title:$("memoryTitle").value,content:$("memoryContent").value})});$("memoryTitle").value="";$("memoryContent").value="";$("memoryMsg").textContent="Erinnerung gespeichert ✓";await loadMemories()}catch(e){$("memoryMsg").textContent=e.message}finally{b.disabled=false}};
async function loadWorkspaces(){try{const rows=await api("/api/workspaces"),root=$("workspaceList");root.replaceChildren();if(!rows.length){root.textContent="Noch keine Workspaces angelegt.";return}rows.forEach(w=>{const card=document.createElement("div");card.className="memoryRow";const title=document.createElement("strong"),desc=document.createElement("p"),del=document.createElement("button");title.textContent=w.title;desc.textContent=w.description||"Keine Beschreibung";del.type="button";del.textContent="Workspace löschen";del.onclick=async()=>{if(!confirm("Workspace „"+w.title+"“ wirklich löschen?"))return;del.disabled=true;try{await api("/api/workspaces/"+w.id,{method:"DELETE"});await loadWorkspaces()}catch(e){$("workspaceMsg").textContent=e.message}finally{del.disabled=false}};card.append(title,desc,del);root.append(card)})}catch(e){$("workspaceMsg").textContent=e.message}}
$("createWorkspace").onclick=async()=>{const b=$("createWorkspace");b.disabled=true;try{await api("/api/workspaces",{method:"POST",body:JSON.stringify({title:$("workspaceTitle").value,description:$("workspaceDescription").value})});$("workspaceTitle").value="";$("workspaceDescription").value="";$("workspaceMsg").textContent="Workspace erstellt ✓";await loadWorkspaces()}catch(e){$("workspaceMsg").textContent=e.message}finally{b.disabled=false}};
$("exportPdf").onclick=()=>{if(!history.length){$("exportMsg").textContent="Dieser Chat ist noch leer.";return}window.print()};

async function loadAdminPermissions(){const root=$("adminPermissionsList");root.textContent="Admin-Berechtigungen werden geladen …";try{const rows=await api("/api/admin/permissions");root.replaceChildren();const labels={users:"Benutzerverwaltung",support:"Support-Tickets",features:"Feature-Steuerung",system:"System & Einstellungen"};rows.forEach(user=>{const card=document.createElement("div");card.className="permissionCard";const title=document.createElement("strong");title.textContent=user.username+" · #"+user.id;card.append(title);Object.keys(labels).forEach(key=>{const label=document.createElement("label"),text=document.createElement("span"),input=document.createElement("input");text.textContent=labels[key];input.type="checkbox";input.checked=user.permissions[key]!==false;input.disabled=Number(user.id)===Number(window.currentUserId);input.onchange=async()=>{input.disabled=true;try{await api("/api/admin/permissions/"+user.id,{method:"PUT",body:JSON.stringify({permission:key,enabled:input.checked})});$("adminPermissionsMsg").textContent=labels[key]+" für "+user.username+" aktualisiert ✓"}catch(e){input.checked=!input.checked;$("adminPermissionsMsg").textContent=e.message}finally{input.disabled=Number(user.id)===Number(window.currentUserId)}};label.append(text,input);card.append(label)});root.append(card)})}catch(e){root.textContent=e.message}}
$("refreshPermissions").onclick=loadAdminPermissions;
async function loadAdminAnalytics(){const root=$("analyticsCharts");root.textContent="Analytics werden geladen …";try{const d=await api("/api/admin/analytics");root.replaceChildren();[["Neue Konten",d.users],["Neue Chats",d.chats],["Nachrichten",d.messages]].forEach(([label,rows])=>{const card=document.createElement("div");card.className="analyticsCard";const title=document.createElement("strong");title.textContent=label;const max=Math.max(1,...rows.map(x=>Number(x.value)||0));const bars=document.createElement("div");bars.className="analyticsBars";rows.forEach(x=>{const col=document.createElement("div");col.className="analyticsBarCol";const val=document.createElement("span");val.textContent=x.value;const bar=document.createElement("i");bar.style.height=Math.max(3,Number(x.value)/max*100)+"%";const day=document.createElement("small");day.textContent=x.label;col.append(val,bar,day);bars.append(col)});card.append(title,bars);root.append(card)});$("analyticsMsg").textContent="Zuletzt aktualisiert: "+new Date(d.checkedAt).toLocaleString("de-DE")}catch(e){root.textContent=e.message}}
async function loadFeatureFlags(){const root=$("featureFlagsList");root.textContent="Funktionen werden geladen …";try{const rows=await api("/api/admin/features");root.replaceChildren();rows.forEach(f=>{const row=document.createElement("label");row.className="featureFlagRow";const text=document.createElement("span");text.innerHTML="";const strong=document.createElement("strong");strong.textContent=f.key;const small=document.createElement("small");small.textContent=f.description;text.append(strong,small);const input=document.createElement("input");input.type="checkbox";input.checked=f.enabled;const unavailable=["image_generation","web_search","public_api"].includes(f.key);if(unavailable){input.disabled=true;small.textContent+=" · wartet auf Anbieter-/API-Konfiguration"}input.onchange=async()=>{input.disabled=true;try{const r=await api("/api/admin/features/"+encodeURIComponent(f.key),{method:"PUT",body:JSON.stringify({enabled:input.checked})});input.checked=r.enabled;$("featureFlagsMsg").textContent=f.key+" aktualisiert ✓"}catch(e){input.checked=!input.checked;$("featureFlagsMsg").textContent=e.message}finally{input.disabled=unavailable}};row.append(text,input);root.append(row)})}catch(e){root.textContent=e.message}}
async function loadAdminActivity(){const root=$("activityList");root.textContent="Protokoll wird geladen …";try{const rows=await api("/api/admin/activity");root.replaceChildren();if(!rows.length){root.textContent="Noch keine Admin-Aktionen protokolliert.";return}rows.forEach(x=>{const row=document.createElement("div");row.className="logRow";row.textContent=(x.username||"System")+" · "+x.action+" · "+new Date(x.created_at).toLocaleString("de-DE");root.append(row)})}catch(e){root.textContent=e.message}}
async function loadSecurityAuditLog(){
 const root=$("securityAuditList");root.textContent="Sicherheitsprotokoll wird geladen …";
 try{
  const rows=await api("/api/admin/audit?limit=150");root.replaceChildren();
  if(!rows.length){root.textContent="Noch keine Sicherheitsereignisse gespeichert.";return}
  rows.forEach(x=>{
   const row=document.createElement("article");row.className="logRow";
   const who=x.actor_label||"System",fields=Array.isArray(x.changed_fields)&&x.changed_fields.length?" · Felder: "+x.changed_fields.join(", "):"";
   const details=[x.event_type,x.action,x.target||"",x.outcome||"",x.status_code?"HTTP "+x.status_code:"",fields].filter(Boolean).join(" · ");
   row.textContent=who+" · "+details+" · "+new Date(x.created_at).toLocaleString("de-DE");root.append(row);
  });
 }catch(e){root.textContent="Sicherheitsprotokoll nicht verfügbar: "+e.message}
}
async function loadGuardAdmin(){
 const status=$("guardAdminStatus"),summary=$("guardAdminSummary"),btn=$("guardEmergencyToggle");
 try{
  const g=await api("/api/admin/guard");const active=!!g.emergencyMode;
  status.textContent=active?"● NOTFALLMODUS AKTIV":"● GUARD AKTIV · NORMALBETRIEB";
  status.className="maintenanceStatus "+(active?"isOn":"isOff");
  btn.dataset.enabled=String(active);btn.textContent=active?"Notfallmodus beenden":"Notfallmodus aktivieren";
  summary.textContent=(g.activeBlocks||0)+" aktive Sperren · "+(g.warningCount30d||0)+" Verwarnungen in 30 Tagen · "+(g.events?.length||0)+" GUARD-Einträge";
  if(g.warnings?.length){
   const list=document.createElement("div");list.className="guardAdminEvents";
   g.warnings.slice(0,8).forEach(w=>{const row=document.createElement("p");row.textContent="Verwarnung "+w.warningNumber+"/3 · "+w.displayLabel+" · "+w.subject+" · "+new Date(w.createdAt).toLocaleString("de-DE");list.append(row)});
   summary.append(list);
  }
 }catch(e){status.textContent="GUARD-Status nicht verfügbar: "+e.message;btn.disabled=false}
}
$("guardEmergencyToggle")?.addEventListener("click",async()=>{
 const btn=$("guardEmergencyToggle"),msg=$("guardAdminMsg"),enabled=btn.dataset.enabled!=="true";
 if(enabled&&!window.confirm("Notfallmodus aktivieren? Normale API-Funktionen werden vorübergehend gesperrt."))return;
 if(!enabled&&!window.confirm("Notfallmodus wirklich beenden und TILLBOT wieder freigeben?"))return;
 btn.disabled=true;msg.textContent="GUARD-Einstellung wird gespeichert …";
 try{await api("/api/admin/guard/emergency",{method:"PUT",body:JSON.stringify({enabled})});msg.textContent=enabled?"Notfallmodus aktiviert.":"Notfallmodus beendet.";await loadGuardAdmin();await loadSecurityAuditLog()}
 catch(e){msg.textContent=e.message}
 finally{btn.disabled=false}
});
$("refreshSecurityAudit")?.addEventListener("click",()=>{loadSecurityAuditLog();loadGuardAdmin()});
async function loadErrorLogs(){const root=$("errorLogsList");root.textContent="Fehler werden geladen …";try{const rows=await api("/api/admin/logs");root.replaceChildren();if(!rows.length){root.textContent="Keine gespeicherten Fehler.";return}rows.forEach(x=>{const row=document.createElement("div");row.className="logRow";row.textContent="["+x.level+"] "+x.source+" · "+x.message+" · "+new Date(x.created_at).toLocaleString("de-DE");root.append(row)})}catch(e){root.textContent=e.message}}
$("refreshAnalytics").onclick=loadAdminAnalytics;$("refreshActivity").onclick=loadAdminActivity;$("refreshLogs").onclick=loadErrorLogs;
async function loadFeedback(){const root=$("adminFeedback"),msg=$("adminFeedbackMsg"),btn=$("loadFeedback");if(btn)btn.disabled=true;root.textContent="Feedback wird geladen …";try{const rows=await api("/api/admin/feedback");root.replaceChildren();if(!rows.length){root.textContent="Noch kein Feedback vorhanden.";return}rows.forEach(item=>{const card=document.createElement("article");card.className="adminFeedbackCard";const head=document.createElement("strong");head.textContent=(item.category||"Sonstiges").toUpperCase()+" · "+new Date(item.created_at).toLocaleString("de-DE");const body=document.createElement("p");body.textContent=item.message;card.append(head,body);root.append(card)});msg.textContent=rows.length+" Einträge geladen."}catch(error){root.textContent="Feedback konnte nicht geladen werden.";msg.textContent=error.message}finally{if(btn)btn.disabled=false}}
$("loadFeedback")?.addEventListener("click",loadFeedback);
$("admin").onclick=async()=>{if(!user||user.role!=="admin"){ $("adminDialog").close(); $("admin").classList.add("hidden"); document.querySelector('[data-menu-action="admin"]')?.classList.add("hidden"); return; }$("adminDialog").showModal();enableAdminWidgetSorting();if(window.tbAdminRefreshTimer)clearInterval(window.tbAdminRefreshTimer);window.tbAdminRefreshTimer=setInterval(()=>{if($("adminDialog").open){loadMetrics();loadAdminOverview();loadAdminAnalytics()}},20000);applyStudio();loadAnnouncement();try{let s=await api("/api/admin/stats");$("adminStats").textContent="Accounts: "+s.users+" · Chats: "+s.chats}catch(e){$("adminStats").textContent=e.message}loadMetrics();loadAdminOverview();loadMaintenanceControl();loadDailyQuotaAdmin();loadAdminUsers();loadAiSettings();loadAiStatus();loadAdminAnalytics();loadFeatureFlags();loadAdminActivity();loadErrorLogs();loadAdminPermissions();loadGuardAdmin();loadSecurityAuditLog()};$("saveAnnouncement").onclick=async()=>{const msg=$("announcementMsg"),btn=$("saveAnnouncement");btn.disabled=true;try{const r=await api("/api/admin/announcement",{method:"PUT",body:JSON.stringify({message:$("announcementInput").value})});msg.textContent=r.message;await loadSystemNotice()}catch(e){msg.textContent=e.message}finally{btn.disabled=false}};
async function loadAiStatus(){const grid=$("aiStatusGrid"),note=$("aiStatusNote"),btn=$("refreshAiStatus");if(btn)btn.disabled=true;grid.textContent="KI-Status wird geladen …";try{const s=await api("/api/admin/ai-status");const items=[["Anbieter",s.provider],["API-Schlüssel",s.providerKeyConfigured?"Konfiguriert":"Nicht gesetzt"],["Chat-Modell",s.model],["Vision-Modell",s.visionModel],["Datenbank",s.databaseReady?"Erreichbar":"Nicht erreichbar"],["Antwortstil",s.responseStyle],["Server-Laufzeit",Math.floor(s.uptimeSeconds/3600)+" h "+Math.floor(s.uptimeSeconds%3600/60)+" min"],["Node.js",s.node]];grid.replaceChildren();items.forEach(([label,value])=>{const card=document.createElement("article"),small=document.createElement("small"),strong=document.createElement("strong");small.textContent=label.toUpperCase();strong.textContent=String(value);card.append(small,strong);grid.append(card)});note.textContent=s.note+" Zuletzt geprüft: "+new Date(s.checkedAt).toLocaleString("de-DE")}catch(e){grid.textContent="KI-Status konnte nicht geladen werden: "+e.message;note.textContent="Bitte Admin-Anmeldung und Serververbindung prüfen."}finally{if(btn)btn.disabled=false}}
$("refreshAiStatus").onclick=loadAiStatus;
async function loadAiSettings(){try{const cfg=await api("/api/admin/ai-settings");$("aiResponseStyle").value=cfg.style;$("aiSettingsMsg").textContent="Aktiver KI-Stil: "+cfg.style}catch(e){$("aiSettingsMsg").textContent=e.message}}
$("saveAiResponseStyle").onclick=async()=>{const btn=$("saveAiResponseStyle");btn.disabled=true;try{const cfg=await api("/api/admin/ai-settings",{method:"PUT",body:JSON.stringify({style:$("aiResponseStyle").value})});$("aiSettingsMsg").textContent="KI-Antwortstil gespeichert ✓";$("aiResponseStyle").value=cfg.style}catch(e){$("aiSettingsMsg").textContent=e.message}finally{btn.disabled=false}};
async function loadAnnouncement(){try{const n=await api("/api/notifications");$("announcementInput").value=n.announcement||""}catch{}}
$("refreshMetrics").onclick=loadMetrics;$("closeAdmin").onclick=()=>{$("adminDialog").close();if(window.tbAdminRefreshTimer)clearInterval(window.tbAdminRefreshTimer)};$("loadTickets").onclick=loadAdminTickets;

let adminUsersCache=[];
function renderAdminUsers(){const el=$("adminUsers"),summary=$("adminUserSummary"),q=($("adminUserSearch").value||"").trim().toLowerCase();const filtered=adminUsersCache.filter(u=>String(u.id).includes(q)||u.username.toLowerCase().includes(q));summary.textContent=filtered.length+" von "+adminUsersCache.length+" Accounts · "+adminUsersCache.filter(u=>u.role==="admin").length+" Admins";el.innerHTML="";if(!filtered.length){el.textContent=q?"Keine passenden Accounts gefunden.":"Keine Benutzer.";return}filtered.forEach(u=>{const row=document.createElement("div");row.className="adminUserRow";const info=document.createElement("div"),name=document.createElement("strong"),meta=document.createElement("small");name.textContent="@"+u.username;meta.textContent="ID "+u.id+" · "+(u.role==="admin"?"Administrator":"Nutzer");info.append(name,meta);const select=document.createElement("select");select.setAttribute("aria-label","Rolle für "+u.username);[["user","Nutzer"],["admin","Admin"]].forEach(([v,l])=>{const o=document.createElement("option");o.value=v;o.textContent=l;o.selected=u.role===v;select.append(o)});select.disabled=Number(u.id)===Number(user.id);select.onchange=async()=>{const previous=u.role;select.disabled=true;try{await api("/api/admin/users/"+u.id+"/role",{method:"PUT",body:JSON.stringify({role:select.value})});u.role=select.value;$("usersMsg").textContent="@"+u.username+" ist jetzt "+(select.value==="admin"?"Admin":"Nutzer")+".";renderAdminUsers()}catch(e){$("usersMsg").textContent=e.message;select.value=previous;select.disabled=Number(u.id)===Number(user.id)}};row.append(info,select);el.append(row)})}
async function loadAdminUsers(){const el=$("adminUsers"),msg=$("usersMsg");el.textContent="Benutzer werden geladen …";msg.textContent="";try{adminUsersCache=await api("/api/admin/users");renderAdminUsers()}catch(e){el.textContent="Fehler: "+e.message;$("adminUserSummary").textContent=""}}
$("loadUsers").onclick=loadAdminUsers;$("adminUserSearch").oninput=renderAdminUsers;$("exportAdminUsers").onclick=()=>{if(!adminUsersCache.length){$("usersMsg").textContent="Bitte zuerst die Benutzerliste laden.";return}const rows=[["ID","Username","Rolle"],...adminUsersCache.map(u=>[u.id,u.username,u.role])];const csv=rows.map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(";")).join("\r\n");const blob=new Blob(["\\uFEFF"+csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download="tillbot-accounts.csv";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);$("usersMsg").textContent=adminUsersCache.length+" Accounts als CSV exportiert."};
let adminTicketsCache=[];
function renderAdminTickets(){const el=$("adminTickets"),q=($("adminTicketSearch").value||"").trim().toLowerCase(),filter=$("adminTicketFilter").value;const filtered=adminTicketsCache.filter(t=>(filter==="all"||t.status===filter)&&[t.id,t.username,t.subject,t.message,t.admin_reply||""].some(v=>String(v).toLowerCase().includes(q)));const counts={open:adminTicketsCache.filter(t=>t.status==="open").length,in_progress:adminTicketsCache.filter(t=>t.status==="in_progress").length,closed:adminTicketsCache.filter(t=>t.status==="closed").length};$("adminTicketSummary").textContent=filtered.length+" von "+adminTicketsCache.length+" Tickets · "+counts.open+" offen · "+counts.in_progress+" in Bearbeitung · "+counts.closed+" geschlossen";el.replaceChildren();if(!filtered.length){el.textContent=adminTicketsCache.length?"Keine passenden Tickets.":"Keine Tickets.";return}filtered.forEach(t=>{const card=document.createElement("article");card.className="ticketCard";const title=document.createElement("b");title.textContent="#"+t.id+" · "+t.username+" · "+t.subject;const p=document.createElement("p");p.textContent=t.message;const reply=document.createElement("textarea");reply.rows=2;reply.placeholder="Antwort (optional)";reply.value=t.admin_reply||"";const status=document.createElement("select");[["open","Offen"],["in_progress","In Bearbeitung"],["closed","Geschlossen"]].forEach(([v,l])=>{const o=document.createElement("option");o.value=v;o.textContent=l;o.selected=t.status===v;status.append(o)});const save=document.createElement("button");save.className="primary";save.textContent="Speichern";save.onclick=async()=>{save.disabled=true;try{await api("/api/admin/tickets/"+t.id,{method:"PATCH",body:JSON.stringify({reply:reply.value,status:status.value})});save.textContent="Gespeichert ✓";await loadAdminTickets()}catch(e){alert(e.message)}finally{save.disabled=false}};card.append(title,p,reply,status,save);el.append(card)})}
async function loadAdminTickets(){const el=$("adminTickets");el.textContent="Tickets laden …";try{adminTicketsCache=await api("/api/support/tickets");renderAdminTickets()}catch(e){el.textContent=e.message;$("adminTicketSummary").textContent=""}}
$("adminTicketSearch").oninput=renderAdminTickets;$("adminTicketFilter").onchange=renderAdminTickets;
start();
setInterval(loadSystemNotice,30000);setInterval(checkMaintenance,30000);setInterval(loadQuota,60000);
// Fotos: Kamera oder Galerie, lokal verkleinert und vor dem Senden als Vorschau angezeigt.
async function preparePhoto(file){
 if(!file)return;
 if(!file.type.startsWith("image/")){ $("voiceMsg").textContent="Bitte eine Bilddatei auswählen.";return; }
 if(file.size>12*1024*1024){$("voiceMsg").textContent="Das Bild ist zu groß (max. 12 MB).";return;}
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();img.src=url;
  if(typeof img.decode==="function")await img.decode();
  else await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error("Bild konnte nicht geladen werden"))});
  const scale=Math.min(1,1200/Math.max(img.width,img.height)),canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
  const ctx=canvas.getContext("2d");if(!ctx)throw Error("Bildverarbeitung nicht verfügbar");
  ctx.drawImage(img,0,0,canvas.width,canvas.height);
  const encoded=canvas.toDataURL("image/jpeg",.68);
  photoData=encoded.split(",")[1];photoMime="image/jpeg";
  $("photoPreview").replaceChildren();
  const preview=document.createElement("img");preview.alt="Ausgewähltes Foto";preview.src=encoded;
  const info=document.createElement("span");info.textContent="Foto bereit · "+canvas.width+" × "+canvas.height;
  const remove=document.createElement("button");remove.type="button";remove.id="removePhoto";remove.textContent="Entfernen";
  remove.onclick=()=>{photoData=null;$("photoPreview").classList.add("hidden");$("photoPreview").replaceChildren();$("photoInput").value="";$("cameraInput").value=""};
  $("photoPreview").append(preview,info,remove);$("photoPreview").classList.remove("hidden");$("voiceMsg").textContent="Foto angehängt. Du kannst noch eine Frage dazu schreiben.";
 }catch(err){$("voiceMsg").textContent="Foto konnte nicht verarbeitet werden: "+(err.message||"unbekannter Fehler")}
 finally{URL.revokeObjectURL(url)}
}
$("photoBtn").onclick=()=>$("photoInput").click();
$("cameraBtn").onclick=()=>$("cameraInput").click();
$("photoInput").onchange=e=>{preparePhoto(e.target.files?.[0]);e.target.value=""};
$("cameraInput").onchange=e=>{preparePhoto(e.target.files?.[0]);e.target.value=""};
$("prompt").addEventListener("paste",e=>{const item=[...(e.clipboardData?.items||[])].find(x=>x.type.startsWith("image/"));if(item){const file=item.getAsFile();if(file)preparePhoto(file)}});

// Spracheingabe per Browser-Spracherkennung (Chrome/Edge unterstützen sie meist).
let activeRecognition=null;
$("voiceBtn").onclick=()=>{const SR=window.SpeechRecognition||window.webkitSpeechRecognition;if(!SR){$("voiceMsg").textContent="Diktieren wird hier nicht unterstützt. Bitte Chrome/Edge verwenden oder Text eingeben.";return}if(activeRecognition){activeRecognition.stop();return}try{const rec=new SR();activeRecognition=rec;rec.lang="de-DE";rec.interimResults=true;rec.continuous=false;rec.maxAlternatives=1;let base=$("prompt").value.trim(),finalText="";$("voiceBtn").textContent="■ Stop";$("voiceMsg").textContent="🎙️ Höre zu …";rec.onresult=e=>{let interim="";for(let i=e.resultIndex;i<e.results.length;i++){const t=e.results[i][0].transcript;if(e.results[i].isFinal)finalText+=t+" ";else interim+=t}$("prompt").value=(base+" "+finalText+" "+interim).trim();$("prompt").dispatchEvent(new Event("input"))};rec.onerror=e=>{$("voiceMsg").textContent=e.error==="not-allowed"?"Mikrofon verweigert – Browserberechtigung prüfen.":"Spracherkennung: "+e.error};rec.onend=()=>{activeRecognition=null;$("voiceBtn").textContent="Sprache";if(finalText)$("voiceMsg").textContent="Diktat eingefügt ✓"};rec.start()}catch(e){activeRecognition=null;$("voiceMsg").textContent="Mikrofonstart fehlgeschlagen: "+e.message}};



// Keyboard helpers: quick new conversation and close mobile drawer.
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeSidebar();if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();$("newChat").click()}});

/* TILLBOT Power-Tools: funktionale Prompt-Aktionen */
const toolsToggle=document.getElementById("togglePowerTools");
const toolsPanel=document.getElementById("powerTools");
if(toolsToggle&&toolsPanel){
 toolsToggle.addEventListener("click",()=>{
  const expanded=toolsToggle.getAttribute("aria-expanded")==="true";
  toolsToggle.setAttribute("aria-expanded",String(!expanded));
  toolsPanel.classList.toggle("toolsExpanded",!expanded);
  toolsToggle.textContent=expanded?"Werkzeuge anzeigen":"Werkzeuge ausblenden";
 });
}
document.querySelectorAll("[data-tool]").forEach(btn=>btn.addEventListener("click",()=>{
 const p=$("prompt"), text=p.value.trim(), tool=btn.dataset.tool;
 const templates={
 study:"Du bist mein geduldiger Lerncoach. Erkläre Schritt für Schritt, stelle Verständnisfragen und gib am Ende eine kurze Übung. Thema: "+(text||"[Thema eintragen]"),
 rewrite:"Verbessere meinen Text sprachlich, klar und natürlich. Erhalte die Aussage und gib zuerst die optimierte Version aus. Text: "+(text||"[Text einfügen]"),
 summary:"Fasse das folgende Thema übersichtlich zusammen: wichtigste Punkte, einfache Erklärung und Merksatz. Thema/Text: "+(text||"[Inhalt einfügen]"),
 creative:"Arbeite im Kreativmodus: entwickle mehrere originelle Ideen und einen konkreten Vorschlag. Thema: "+(text||"[Idee eintragen]"),
 code:"Hilf mir beim Programmieren. Erkläre den Ansatz, schreibe sauberen Code und kommentiere wichtige Stellen. Aufgabe: "+(text||"[Programmieraufgabe]"),
 quiz:"Erstelle ein interaktives Lernquiz mit 5 Fragen zum Thema. Stelle immer nur eine Frage auf einmal, warte auf meine Antwort, korrigiere freundlich und erkläre kurz. Thema: "+(text||"[Thema]"),
 translate:"Übersetze den folgenden Text ins Englische. Gib zuerst die Übersetzung aus und nenne bei Bedarf wichtige Nuancen. Text: "+(text||"[Text]"),
 plan:"Erstelle einen realistischen Schritt-für-Schritt-Plan mit Etappen, Prioritäten und kleinen Aufgaben. Ziel: "+(text||"[Ziel]"),
 explain:"Erkläre das Thema super verständlich, mit einem Alltagsbeispiel und einer kurzen Zusammenfassung. Thema: "+(text||"[Thema]"),
 brainstorm:"Brainstorme mit mir: gib 10 unterschiedliche Ideen, gruppiere sie nach Ansatz und markiere 3 besonders spannende. Thema: "+(text||"[Thema]"),
 story:"Schreibe eine spannende, originelle Geschichte mit Figuren, Atmosphäre und überraschendem Ende. Vorgaben: "+(text||"[Genre oder Idee]"),
 exam:"Bereite mich auf eine Prüfung vor: Lernziele, kompakte Wiederholung, typische Fragen und danach aktives Abfragen. Fach/Thema: "+(text||"[Thema]"),
 email:"Hilf mir, eine klare und höfliche E-Mail zu schreiben. Erstelle Betreff und Nachricht, passend zum Kontext. Inhalt: "+(text||"[Was soll drinstehen?]"),
 debug:"Analysiere den Code/Fehler systematisch. Erkläre Ursache, Lösung und verbesserten Code. Bitte nichts erfinden, fehlende Infos nachfragen. Code/Fehler: "+(text||"[Code oder Fehlermeldung]"),
 flashcards:"Erstelle aus dem folgenden Lernstoff 10 Karteikarten. Nutze pro Karte genau die Felder Frage und Antwort. Halte die Antworten kurz und fachlich korrekt. Inhalt: "+(text||"[Lernstoff einfügen]"),
compare:"Vergleiche die genannten Optionen in einer übersichtlichen Tabelle. Nutze Kriterien, Gemeinsamkeiten, Unterschiede, Vor- und Nachteile und schließe mit einer begründeten Einordnung. Vergleich: "+(text||"[Was soll verglichen werden?]"),
interview:"Simuliere ein realistisches Übungsgespräch. Stelle immer nur eine Frage, warte auf meine Antwort und gib danach konkretes, respektvolles Feedback. Rolle und Thema: "+(text||"[Rolle oder Thema]"),
math:"Hilf mir bei der Mathematikaufgabe. Erkläre den Lösungsweg Schritt für Schritt, zeige Zwischenschritte und prüfe das Ergebnis. Wenn Angaben fehlen, frage nach. Aufgabe: "+(text||"[Matheaufgabe]"),
presentation:"Erstelle eine Präsentationsstruktur mit Titel, Ziel, Folienüberschriften, Stichpunkten und kurzem Sprechtext je Folie. Thema: "+(text||"[Präsentationsthema]"),
research:"Erstelle einen Rechercheplan mit Leitfrage, Unterfragen, Suchbegriffen, zuverlässigen Quellentypen und Kriterien zur Quellenbewertung. Erfinde keine Quellen. Thema: "+(text||"[Recherchethema]"),
checklist:"Wandle mein Vorhaben in eine praktische Checkliste mit Phasen, konkreten Aufgaben und überprüfbaren Ergebnissen um. Vorhaben: "+(text||"[Vorhaben]"),
feedback:"Gib konstruktives Feedback zu meinem Entwurf. Nenne zuerst Stärken, dann konkrete Verbesserungen und zum Schluss eine überarbeitete Beispielversion. Entwurf: "+(text||"[Text oder Idee]"),
 website:"Du bist ein hilfreicher Website-Bau-Assistent. Entwickle eine moderne, responsive und barrierearme Website. Frage bei fehlenden Angaben gezielt nach Zweck, Zielgruppe, gewünschtem Stil und Seiten. Wenn genug Angaben vorliegen, liefere vollständige, zusammenhängende HTML-, CSS- und JavaScript-Dateien, erkläre wie sie lokal getestet werden und verwende keine kostenpflichtigen Dienste oder erfundenen APIs. Verwende nur Platzhalter für persönliche Daten und niemals echte Zugangsdaten. Website-Projekt: "+(text||"[Beschreibe deine Website-Idee]"),
 factcheck:"Prüfe die folgende Aussage kritisch. Trenne gesicherte Fakten, plausible Einschätzungen und unklare Punkte. Nenne, welche Belege nötig wären, markiere mögliche Denkfehler und erfinde keine Quellen. Wenn du keinen Webzugriff hast, sage klar, dass du die Aktualität nicht verifizieren kannst. Aussage: "+(text||"[Aussage einfügen]"),
 simplify:"Erkläre den folgenden Inhalt in einfacher, gut verständlicher Sprache. Behalte die wichtigen Details, erkläre Fachbegriffe und gib danach ein kurzes Beispiel sowie eine Zusammenfassung. Inhalt: "+(text||"[Text oder Thema]"),
 proscons:"Analysiere die Optionen sachlich. Erstelle eine Tabelle mit Vorteilen, Nachteilen, Aufwand, Risiken und offenen Fragen. Triff keine voreilige Entscheidung und nenne, welche Informationen noch fehlen. Optionen: "+(text||"[Optionen einfügen]"),
 decision:"Hilf mir, eine durchdachte Entscheidung zu treffen. Kläre zuerst Ziel und wichtige Kriterien, vergleiche die Möglichkeiten, benenne Unsicherheiten und schlage einen kleinen, risikoarmen nächsten Schritt vor. Entscheidung: "+(text||"[Worum geht es?]"),
 data:"Analysiere die folgenden Daten oder Tabellen. Beschreibe Struktur, erkennbare Muster, Auffälligkeiten und mögliche Fehler. Berechne nur Werte, die aus den gelieferten Daten ableitbar sind, kennzeichne Annahmen und schlage passende Visualisierungen vor. Daten: "+(text||"[Daten einfügen]"),
 meeting:"Wandle meine Notizen in ein übersichtliches Gesprächsprotokoll um: Thema, wichtigste Punkte, Entscheidungen, offene Fragen und Aufgaben. Weise Aufgaben nur dann Personen zu, wenn sie in den Notizen ausdrücklich genannt sind. Notizen: "+(text||"[Notizen einfügen]"),
 social:"Erstelle drei unterschiedliche, passende Social-Media-Textvarianten: informativ, locker und kurz. Ergänze einen passenden Call-to-Action und optionale Hashtags. Erfinde keine Fakten und verwende keine persönlichen Daten. Thema: "+(text||"[Thema und Plattform]"),
 promptbuilder:"Hilf mir, aus meiner Idee einen starken KI-Prompt zu machen. Ermittle Ziel, Kontext, gewünschtes Format, Ton und Einschränkungen. Stelle höchstens drei gezielte Rückfragen, wenn nötig. Gib anschließend einen klar strukturierten Prompt zum Kopieren aus. Meine Idee: "+(text||"[Was soll die KI tun?]"),
 brainstormplus:"Entwickle 15 unterschiedliche Ideen und ordne sie nach Kategorien. Bewerte sie grob nach Nutzen, Aufwand und Originalität. Wähle anschließend drei realistische Favoriten und erkläre, wie ich sie testen kann. Thema: "+(text||"[Thema]"),
 taskbreakdown:"Zerlege mein Vorhaben in kleine, konkrete Aufgaben. Gruppiere sie nach Reihenfolge, geschätztem Aufwand und Priorität. Markiere Abhängigkeiten und definiere ein klares Ergebnis für jeden Schritt. Vorhaben: "+(text||"[Vorhaben]"),
 code_review:"Prüfe meinen Code auf Verständlichkeit, mögliche Fehler, Wartbarkeit und grundlegende Sicherheit. Erkläre jeden gefundenen Punkt mit Bezug auf den Code, schlage konkrete Verbesserungen vor und erfinde keine Laufzeittests. Code: "+(text||"[Code einfügen]"),
 glossary:"Erstelle ein Glossar der wichtigsten Begriffe aus dem folgenden Text. Erkläre jeden Begriff in einfacher Sprache und gib ein kurzes Beispiel. Ergänze nur Begriffe, die im Inhalt vorkommen oder für das Verständnis nötig sind. Inhalt: "+(text||"[Text oder Thema]"),
 study_schedule:"Erstelle einen realistischen Lernplan mit kurzen Lerneinheiten, Wiederholungen und Pausen. Teile den Stoff in sinnvolle Etappen und baue am Ende jeder Etappe eine kleine Selbstkontrolle ein. Fach, Stoff und verfügbarer Zeitraum: "+(text||"[Angaben einfügen]"),
 email_reply:"Formuliere eine passende Antwort auf diese Nachricht. Achte auf einen höflichen, klaren Ton, greife die wichtigen Punkte auf und erfinde keine Zusagen oder Fakten. Gib bei Bedarf eine kurze und eine ausführlichere Version. Nachricht und gewünschte Wirkung: "+(text||"[Nachricht einfügen]"),
 outline:"Erstelle eine klare Gliederung mit Einleitung, logisch aufgebauten Hauptpunkten und Schluss. Ergänze zu jedem Abschnitt Stichpunkte und weise auf mögliche Lücken oder Wiederholungen hin. Thema: "+(text||"[Thema]"),
 optimize:"Du bist Produkt- und UX-Optimierer für die Anwendung TILLBOT. Hilf mir, TILLBOT sinnvoll zu verbessern. Nenne konkrete Verbesserungen für Nutzen, Bedienung, Zuverlässigkeit, Datenschutz und Sicherheit. Priorisiere nach Wirkung und Aufwand und bevorzuge kostenlose, realistisch umsetzbare Änderungen. Behaupte nicht, Zugriff auf den Quellcode oder die Einstellungen zu haben. Wenn wichtige Informationen fehlen, stelle gezielte Rückfragen. Mein Vorschlag oder Problem: "+(text||"[Beschreibe, was an TILLBOT besser werden soll]")
 };
 p.value=templates[tool]||text;p.focus();p.dispatchEvent(new Event("input"));
}));


/* TILLBOT Learn — personal flashcards and active recall */
(()=>{
 const lang=()=> $("language")?.value==="English"?"en":"de";
 const copy=()=>lang()==="en"?{
  button:"🧠 TILLBOT Learn",title:"Your learning space",intro:"Create flashcards from notes or a photo, then test yourself.",source:"Paste notes or describe what you want to learn",placeholder:"Paste your notes, vocabulary or topic here…",photo:"Add a photo",create:"Create flashcards",deck:"Your flashcards",empty:"No flashcards yet. Add notes above to create your first deck.",start:"Start quiz",front:"Question",reveal:"Show answer",known:"I knew it",again:"Practice again",next:"Next card",close:"Close",working:"Creating your flashcards…",fail:"Could not create flashcards. Please try again.",saved:"Flashcards saved on this device.",count:"cards",remove:"Clear deck",photoReady:"Photo added ✓",noContent:"Add notes or a photo first.",done:"Round complete!",score:"You knew",of:"of"
 }:{
  button:"🧠 TILLBOT Lernen",title:"Dein Lernbereich",intro:"Erstelle Karteikarten aus Lernzetteln oder Fotos und teste dein Wissen.",source:"Füge Lernstoff ein oder beschreibe dein Thema",placeholder:"Lernzettel, Vokabeln oder Thema hier einfügen …",photo:"Foto hinzufügen",create:"Karteikarten erstellen",deck:"Deine Karteikarten",empty:"Noch keine Karteikarten. Füge oben Lernstoff ein, um dein erstes Set zu erstellen.",start:"Abfrage starten",front:"Frage",reveal:"Antwort anzeigen",known:"Wusste ich",again:"Noch üben",next:"Nächste Karte",close:"Schließen",working:"Deine Karteikarten werden erstellt …",fail:"Karteikarten konnten nicht erstellt werden. Bitte erneut versuchen.",saved:"Karteikarten wurden auf diesem Gerät gespeichert.",count:"Karten",remove:"Set leeren",photoReady:"Foto hinzugefügt ✓",noContent:"Füge zuerst Text oder ein Foto hinzu.",done:"Runde geschafft!",score:"Du konntest",of:"von"
 };
 let sourceImage=null,deck=[],position=0,known=0,revealed=false,quiz=false;
 try{deck=JSON.parse(localStorage.getItem("tb-learn-deck")||"[]");if(!Array.isArray(deck))deck=[]}catch{deck=[]}
 const button=$("learnModeBtn")||document.createElement("button");button.id="learnModeBtn";button.className="learnModeBtn";button.type="button";button.textContent=copy().button;
 if(!button.isConnected)$("newChat")?.after(button);
 const dialog=document.createElement("dialog");dialog.id="learnDialog";dialog.className="learnDialog";
 dialog.innerHTML='<div class="learnHead"><span class="learnKicker">TILLBOT · STUDY SPACE</span><h2 id="learnTitle"></h2><p id="learnIntro"></p></div><section id="learnCreator" class="learnCreator"><label id="learnSourceLabel" for="learnSource"></label><textarea id="learnSource" rows="5"></textarea><div class="learnControls"><input id="learnPhoto" type="file" accept="image/*" hidden><button id="learnPhotoBtn" type="button"></button><span id="learnPhotoStatus" aria-live="polite"></span><button id="learnCreateBtn" class="primary" type="button"></button></div><p id="learnMessage" class="learnMessage" aria-live="polite"></p></section><section class="learnDeck"><div class="learnDeckHead"><h3 id="learnDeckTitle"></h3><span id="learnCount"></span></div><div id="learnCards"></div><div id="learnQuiz" class="learnQuiz hidden"><span id="learnProgress"></span><article class="learnFlashcard"><small id="learnFaceLabel"></small><div id="learnFaceText"></div></article><div class="learnQuizActions"><button id="learnReveal" class="primary" type="button"></button><button id="learnKnown" type="button" class="hidden"></button><button id="learnAgain" type="button" class="hidden"></button></div></div><div class="learnFooter"><button id="learnStart" class="primary" type="button"></button><button id="learnClear" type="button"></button></div></section><button id="learnClose" class="secondaryButton learnClose" type="button"></button>';
 document.body.append(dialog);
 const $l=id=>document.getElementById(id);
 function paint(){
  const t=copy();$l("learnTitle").textContent=t.title;$l("learnIntro").textContent=t.intro;$l("learnSourceLabel").textContent=t.source;$l("learnSource").placeholder=t.placeholder;$l("learnPhotoBtn").textContent="＋ "+t.photo;$l("learnCreateBtn").textContent=t.create;$l("learnDeckTitle").textContent=t.deck;$l("learnStart").textContent=t.start;$l("learnClear").textContent=t.remove;$l("learnClose").textContent=t.close;$l("learnCount").textContent=deck.length+" "+t.count;
  $l("learnCards").innerHTML="";
  if(!deck.length){$l("learnCards").textContent=t.empty}
  deck.forEach((c,i)=>{const row=document.createElement("article");row.className="learnCardRow";const q=document.createElement("strong"),a=document.createElement("p");q.textContent=(i+1)+". "+c.front;a.textContent=c.back;row.append(q,a);$l("learnCards").append(row)});
  $l("learnStart").disabled=!deck.length;$l("learnClear").disabled=!deck.length;
 }
 function persist(){localStorage.setItem("tb-learn-deck",JSON.stringify(deck));paint()}
 function show(){paint();$l("learnMessage").textContent="";dialog.showModal()}
 button.addEventListener("click",show);
 $l("learnClose").onclick=()=>dialog.close();
 $l("learnPhotoBtn").onclick=()=>$l("learnPhoto").click();
 $l("learnPhoto").onchange=async e=>{
  const f=e.target.files?.[0];if(!f)return;
  if(!f.type.startsWith("image/")){ $l("learnMessage").textContent=copy().fail;return}
  try{const img=new Image(),url=URL.createObjectURL(f);img.src=url;await img.decode();const scale=Math.min(1,1200/Math.max(img.width,img.height)),canvas=document.createElement("canvas");canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);sourceImage={data:canvas.toDataURL("image/jpeg",.72).split(",")[1],mime:"image/jpeg"};$l("learnPhotoStatus").textContent=copy().photoReady;URL.revokeObjectURL(url)}catch{$l("learnMessage").textContent=copy().fail}e.target.value="";
 };
 async function createCards(){
  const notes=$l("learnSource").value.trim();if(!notes&&!sourceImage){$l("learnMessage").textContent=copy().noContent;return}
  const b=$l("learnCreateBtn");b.disabled=true;$l("learnMessage").textContent=copy().working;
  try{
   const instruction=lang()==="en"?"Create 8 to 12 useful study flashcards from the supplied notes/image. Return ONLY valid JSON, an array of objects with exactly the keys front and back. Questions should be clear, answers concise but explanatory. Do not invent details not present in the source.":"Erstelle 8 bis 12 hilfreiche Lern-Karteikarten aus den Notizen/dem Foto. Gib AUSSCHLIESSLICH gültiges JSON zurück: ein Array aus Objekten mit genau den Schlüsseln front und back. Fragen klar formulieren, Antworten kurz und verständlich erklären. Erfinde keine Informationen, die nicht in der Vorlage stehen.";
   const response=await fetch(API+"/api/chat",{method:"POST",headers:headers(),body:JSON.stringify({message:instruction+(notes?"\n\nLernstoff:\n"+notes:""),history:[],image:sourceImage,stream:true})});
   if(!response.ok){const er=await response.json();throw Error(er.error||"HTTP "+response.status)}
   const reader=response.body.getReader(),decoder=new TextDecoder();let pending="",answer="";
   while(true){const {done,value}=await reader.read();if(done)break;pending+=decoder.decode(value,{stream:true});const events=pending.split("\n\n");pending=events.pop()||"";for(const ev of events){const line=ev.split("\n").find(x=>x.startsWith("data:"));if(!line)continue;try{const d=JSON.parse(line.slice(5).trim());if(d.delta)answer+=d.delta}catch{}}}
   const match=answer.match(/\[[\s\S]*\]/);if(!match)throw Error("JSON missing");const parsed=JSON.parse(match[0]).filter(c=>c&&typeof c.front==="string"&&typeof c.back==="string").slice(0,30);if(!parsed.length)throw Error("No cards");
   deck=parsed.map(c=>({front:c.front.slice(0,700),back:c.back.slice(0,1200)}));persist();$l("learnMessage").textContent=copy().saved;sourceImage=null;$l("learnPhotoStatus").textContent="";
  }catch(e){$l("learnMessage").textContent=copy().fail+" ("+e.message+")"}
  finally{b.disabled=false}
 }
 $l("learnCreateBtn").onclick=createCards;
 $l("learnClear").onclick=()=>{deck=[];persist();$l("learnQuiz").classList.add("hidden");$l("learnStart").classList.remove("hidden")};
 function showCard(){const c=deck[position];revealed=false;$l("learnProgress").textContent=(position+1)+" / "+deck.length;$l("learnFaceLabel").textContent=copy().front;$l("learnFaceText").textContent=c.front;$l("learnReveal").classList.remove("hidden");$l("learnKnown").classList.add("hidden");$l("learnAgain").classList.add("hidden");$l("learnReveal").textContent=copy().reveal}
 function reveal(){if(revealed)return;revealed=true;$l("learnFaceLabel").textContent=lang()==="en"?"Answer":"Antwort";$l("learnFaceText").textContent=deck[position].back;$l("learnReveal").classList.add("hidden");$l("learnKnown").classList.remove("hidden");$l("learnAgain").classList.remove("hidden");$l("learnKnown").textContent=copy().known;$l("learnAgain").textContent=copy().again}
 function mark(knew){if(knew)known++;position++;if(position>=deck.length){$l("learnFaceLabel").textContent=copy().done;$l("learnFaceText").textContent=copy().score+" "+known+" "+copy().of+" "+deck.length+"."; $l("learnReveal").classList.add("hidden");$l("learnKnown").classList.add("hidden");$l("learnAgain").classList.add("hidden");$l("learnProgress").textContent="✓";return}showCard()}
 $l("learnStart").onclick=()=>{position=0;known=0;quiz=true;$l("learnQuiz").classList.remove("hidden");$l("learnStart").classList.add("hidden");showCard()};
 $l("learnReveal").onclick=reveal;$l("learnKnown").onclick=()=>mark(true);$l("learnAgain").onclick=()=>mark(false);
 const langSelect=$("language");langSelect?.addEventListener("change",()=>{if(dialog.open)paint()});
})();

(()=>{const launch=document.getElementById("coreLaunchBtn"),dialog=document.getElementById("coreFullscreen"),frame=document.getElementById("coreFullscreenFrame"),close=document.getElementById("closeCoreFullscreen");if(!launch||!dialog||!frame||!close)return;launch.addEventListener("click",()=>{if(frame.src==="about:blank")frame.src=frame.dataset.src;dialog.showModal();document.getElementById("sidebar")?.classList.remove("open")});const shut=()=>dialog.close();close.addEventListener("click",shut);dialog.addEventListener("click",e=>{if(e.target===dialog)shut()})})();
