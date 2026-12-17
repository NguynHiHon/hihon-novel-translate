// Generates the 1-click Bookmarklet that extracts a chapter from the user's open browser tab
// and sends it to /import via window.open + postMessage (no CORS, no URL length limit).

export interface ImportedChapterPayload {
  type: "hihon-import-chapter";
  title: string;
  text: string;
  sourceUrl?: string;
  nextUrl?: string;
  prevUrl?: string;
}

/** Client-side StorySeedling cipher decoder (mirrors server/services/scraper.ts). */
export function decodeStorySeedlingClient(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const cp = text.codePointAt(i) || 0;
    if (cp >= 0x2f5c && cp <= 0x2f75) out += String.fromCharCode(cp - 0x2f5c + 97);
    else if (cp >= 0x2f42 && cp <= 0x2f5b) out += String.fromCharCode(cp - 0x2f42 + 65);
    else out += text[i];
  }
  return out;
}

/**
 * Builds a self-contained, single-line `javascript:...` URL targeting `appOrigin`.
 * Written as an explicit string (not Function.toString) so bundler minification never injects
 * external helpers or breaks semicolons.
 */
export function buildBookmarkletCode(appOrigin: string): string {
  const origin = JSON.stringify(appOrigin.replace(/\/+$/, ""));
  const body = [
    `(function(O){`,
    `try{`,
    `var dec=function(s){var r="",i,c;for(i=0;i<s.length;i++){c=s.codePointAt(i)||0;if(c>=0x2f5c&&c<=0x2f75)r+=String.fromCharCode(c-0x2f5c+97);else if(c>=0x2f42&&c<=0x2f5b)r+=String.fromCharCode(c-0x2f42+65);else r+=s[i];}return r;};`,
    `var pickTitle=function(){var ss=[".widget-episodeTitle",".p-novel__title",".novel_subtitle","h1.entry-title","h1.post-title","h1.chapter-title","h1"],i,el,t;for(i=0;i<ss.length;i++){el=document.querySelector(ss[i]);t=el&&el.textContent?el.textContent.trim():"";if(t.length>1&&t.length<200)return dec(t);}return dec(document.title||"Chương mới").slice(0,200);};`,
    `var cs=["#storyseedling-injected-content",".prose",".widget-episodeBody",".js-episode-body",".p-novel__body","#novel_honbun",".chapter-content",".chapter-inner","#chapter-content","#chp_raw",".chp_raw",".post-body",".entry-content",".reading-content",".chapter-c","#chapter-c","article","main"],box=null,i,el;`,
    `for(i=0;i<cs.length;i++){el=document.querySelector(cs[i]);if(el&&el.textContent&&el.textContent.trim().length>100){box=el;break;}}`,
    `if(!box)box=document.body;`,
    `var cl=box.cloneNode(true);`,
    `cl.querySelectorAll("script,style,iframe,noscript,svg,header,footer,nav,rt,rp,.ads,.ad,.comments,#comments,.share-buttons").forEach(function(n){n.remove();});`,
    `cl.querySelectorAll("span").forEach(function(sp){var t=sp.textContent?sp.textContent.trim():"";if(t.indexOf("cls")===0&&t.length>10)sp.remove();});`,
    `var ps=[],pn=cl.querySelectorAll("p,div.p,.paragraph,div[dir='ltr']");`,
    `var pushLines=function(raw){dec(raw||"").split(/\\n+/).forEach(function(l){var c=l.replace(/^[\\s\\u3000]+|[\\s\\u3000]+$/g,"");if(c)ps.push(c);});};`,
    `if(pn.length>=3){pn.forEach(function(n){pushLines(n.innerText||n.textContent);});}`,
    `if(ps.length<3){ps=[];pushLines(cl.innerText||cl.textContent);}`,
    `var clean=ps.filter(function(p,idx,arr){var low=p.toLowerCase();if(low.indexOf("story seedling")>=0||low.indexOf("storyseedling")>=0||low.indexOf("report it to us")>=0||/^cls[a-f0-9]+$/i.test(p)||p.indexOf("http://")===0||p.indexOf("https://")===0)return false;return idx===0||arr[idx-1]!==p;});`,
    `var text=clean.join("\\n\\n");`,
    `if(!text||text.length<20){alert("HiHon: Không tìm thấy nội dung chương trên trang này.");return;}`,
    `var nx="",pv="";`,
    `document.querySelectorAll("a[href]").forEach(function(a){var h=a.href;if(!h||h.indexOf("javascript:")===0||h===location.href)return;var tx=(a.textContent||"").toLowerCase().trim(),rl=(a.getAttribute("rel")||"").toLowerCase();if(!nx&&(rl==="next"||tx==="next"||tx.indexOf("next chapter")>=0||tx.indexOf("chương sau")>=0||tx.indexOf("tiếp theo")>=0||tx==="→"||tx==="»"))nx=h;if(!pv&&(rl==="prev"||tx==="prev"||tx.indexOf("prev chapter")>=0||tx.indexOf("previous chapter")>=0||tx.indexOf("chương trước")>=0||tx==="←"||tx==="«"))pv=h;});`,
    `var payload={type:"hihon-import-chapter",title:pickTitle(),text:text,sourceUrl:location.href};`,
    `if(nx)payload.nextUrl=nx;if(pv)payload.prevUrl=pv;`,
    `var w=window.open(O+"/import","hihon_import");`,
    `if(!w){if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(payload.title+"\\n\\n"+payload.text).then(function(){alert("Trình duyệt đang chặn mở tab mới. Đã tự sao chép chương vào bộ nhớ tạm — hãy mở trang HiHon (/import) và bấm Dán!");},function(){alert("Trình duyệt đang chặn popup. Hãy cho phép popup cho trang này rồi bấm lại Bookmarklet.");});}else{alert("Trình duyệt đang chặn popup. Hãy cho phép popup cho trang này rồi bấm lại Bookmarklet.");}return;}`,
    `var sent=false,send=function(){try{w.postMessage(payload,O);}catch(_){}};`,
    `var onM=function(ev){if(ev.origin===O&&ev.data&&ev.data.type==="hihon-import-ready"){sent=true;send();window.removeEventListener("message",onM);}};`,
    `window.addEventListener("message",onM);`,
    `setTimeout(function(){if(!sent)send();},900);`,
    `setTimeout(function(){if(!sent)send();},2000);`,
    `setTimeout(function(){window.removeEventListener("message",onM);},15000);`,
    `}catch(e){alert("HiHon Bookmarklet lỗi: "+(e&&e.message?e.message:e));}`,
    `})(${origin});`,
  ];
  const raw = body.join("");
  // Escape all non-ASCII characters as \uXXXX and percent-encode the URI so iOS Safari
  // never rejects the bookmarklet with "JavaScript cannot be used in this way".
  const ascii = raw.replace(/[^\x20-\x7E]/g, (ch) => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
  return "javascript:" + encodeURIComponent(ascii);
}
