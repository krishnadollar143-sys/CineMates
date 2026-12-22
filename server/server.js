const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
// Load local .env without an extra dependency. Existing process variables win.
try {
  const envText = fs.readFileSync(path.join(ROOT, ".env"), "utf8");
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2");
  }
} catch {}
const WEB = path.join(ROOT, "website");
const PORT = Number(process.env.PORT || 8787);
const TOKEN = process.env.TMDB_BEARER_TOKEN || "";
const rooms = new Map();
const rateLimits = new Map();
function allowRate(req, route, limit=60) {
  const now=Date.now(), ip=String(req.headers["x-forwarded-for"]||req.socket.remoteAddress||"unknown").split(",")[0].trim(), key=ip+":"+route;
  const record=rateLimits.get(key);
  if(!record||now-record.start>60000){rateLimits.set(key,{start:now,count:1});return true;}
  if(record.count>=limit)return false;
  record.count++;return true;
}
const mime = {".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".json":"application/json; charset=utf-8",".png":"image/png",".jpg":"image/jpeg",".svg":"image/svg+xml",".webmanifest":"application/manifest+json",".txt":"text/plain; charset=utf-8",".xml":"application/xml; charset=utf-8"};

function send(res, status, data, type="application/json; charset=utf-8") {
  res.writeHead(status, {"Content-Type":type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"strict-origin-when-cross-origin","X-Frame-Options":"SAMEORIGIN","Permissions-Policy":"camera=(), microphone=(), geolocation=()"});
  res.end(typeof data === "string" ? data : JSON.stringify(data));
}
function code() { return crypto.randomBytes(3).toString("hex").toUpperCase(); }
function roomFor(c) { const key=String(c||"").toUpperCase(),room=rooms.get(key);if(room&&Date.now()-room.created>12*60*60*1000){rooms.delete(key);return null;}return room; }
async function tmdb(pathname) {
  if (!TOKEN || TOKEN.includes("PASTE_")) throw new Error("TMDB token is not configured on the server.");
  const r = await fetch("https://api.themoviedb.org/3" + pathname, {
    headers: {Authorization: "Bearer " + TOKEN, Accept:"application/json"}
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.status_message || "TMDB request failed");
  return data;
}
const server = http.createServer(async (req,res) => {
  const u = new URL(req.url, "http://localhost");
  try {
    if (u.pathname === "/api/health") return send(res,200,{ok:true,service:"CineMates"});
    const siteUrl = String(process.env.SITE_URL || "").replace(/\/$/, "");
    if (u.pathname === "/robots.txt") {
      const base = siteUrl || `https://${u.headers.host || "localhost"}`;
      const body = `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${base}/sitemap.xml\n`;
      return send(res,200,body,"text/plain; charset=utf-8");
    }
    if (u.pathname === "/sitemap.xml") {
      const base = siteUrl || `https://${u.headers.host || "localhost"}`;
      const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${base}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url><url><loc>${base}/player.html</loc><changefreq>monthly</changefreq><priority>0.5</priority></url></urlset>`;
      return send(res,200,body,"application/xml; charset=utf-8");
    }
    if (u.pathname === "/api/official-catalog") {
      const channels = [{id:"UCBOmfqgTZi7yDp4-3Lr_3lA",name:"Shemaroo Movies"},{id:"UCOF23vGxkbhN4wl7ROrgXsA",name:"Goldmines Bollywood"}];
      const decode = value => String(value||"").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">");
      const tag = (block,name) => { const start=block.indexOf("<"+name+">"); if(start<0)return ""; const from=start+name.length+2, end=block.indexOf("</"+name+">",from); return end<0?"":block.slice(from,end); };
      const feeds = await Promise.allSettled(channels.map(async c => {
        const r=await fetch("https://www.youtube.com/feeds/videos.xml?channel_id="+c.id,{headers:{"User-Agent":"CineMates/1.0","Accept":"application/atom+xml"},signal:AbortSignal.timeout(10000)});
        if(!r.ok)throw new Error("Channel feed unavailable");
        const xml=await r.text();
        return xml.split("<entry>").slice(1).map(part=>part.split("</entry>")[0]).map(block=>{const id=tag(block,"yt:videoId"),title=decode(tag(block,"title"));return id?{id,title,channel:c.name,url:"https://www.youtube.com/watch?v="+id,thumbnail:"https://i.ytimg.com/vi/"+id+"/hqdefault.jpg"}:null;}).filter(v=>v && /full movie|full film|full hindi movie|full length/i.test(v.title));
      }));
      const results=feeds.flatMap(f=>f.status==="fulfilled"?f.value:[]).slice(0,40);
      return send(res,200,{results,channels:channels.map(c=>c.name),notice:"Official studio channel uploads. YouTube determines individual embed availability."});
    }
    if (u.pathname === "/api/discover") {
      const type = String(u.searchParams.get("type") || "trending");
      const language = u.searchParams.get("language") === "hi-IN" ? "hi-IN" : "en-US";
      const original = String(u.searchParams.get("original_language") || "");
      const page = Math.max(1, Math.min(500, Number(u.searchParams.get("page") || 1)));
      const safeOriginal = /^[a-z]{2}$/.test(original) ? original : "";
      const base = "include_adult=false&language="+language+"&page="+page+"&sort_by=popularity.desc";
      const lang = safeOriginal ? "&with_original_language="+safeOriginal : "";
      let data;
      if (type === "trending") data = await tmdb("/trending/all/week?language="+language+"&page="+page);
      else if (type === "latest") {
        const [m,t] = await Promise.all([tmdb("/movie/now_playing?language="+language+"&page="+page),tmdb("/tv/on_the_air?language="+language+"&page="+page)]);
        data = {...m,results:[...(m.results||[]).map(x=>({...x,media_type:"movie"})),...(t.results||[]).map(x=>({...x,media_type:"tv"}))].sort((a,b)=>String(b.release_date||b.first_air_date||"").localeCompare(String(a.release_date||a.first_air_date||"")))};
      } else if (type === "popular" || type === "top_rated") {
        const suffix = type === "popular" ? "popular" : "top_rated";
        const [m,t] = await Promise.all([tmdb("/movie/"+suffix+"?language="+language+"&page="+page),tmdb("/tv/"+suffix+"?language="+language+"&page="+page)]);
        data = {...m,results:[...(m.results||[]).map(x=>({...x,media_type:"movie"})),...(t.results||[]).map(x=>({...x,media_type:"tv"}))].sort((a,b)=>type==="popular"?(b.popularity||0)-(a.popularity||0):(b.vote_average||0)-(a.vote_average||0))};
      } else if (["movie","tv","anime","animation","documentary","hollywood","bollywood","south","cartoons"].includes(type)) {
        let paths;
        if (type === "movie") paths=["/discover/movie?"+base+lang];
        else if (type === "tv") paths=["/discover/tv?"+base+lang];
        else if (type === "anime") paths=["/discover/tv?"+base+"&with_genres=16&with_original_language=ja","/discover/movie?"+base+"&with_genres=16&with_original_language=ja"];
        else if (type === "animation" || type === "cartoons") paths=["/discover/movie?"+base+"&with_genres=16"+lang,"/discover/tv?"+base+"&with_genres=16"+lang];
        else if (type === "documentary") paths=["/discover/movie?"+base+"&with_genres=99"+lang,"/discover/tv?"+base+"&with_genres=99"+lang];
        else if (type === "hollywood") paths=["/discover/movie?"+base+"&with_original_language=en","/discover/tv?"+base+"&with_original_language=en"];
        else if (type === "bollywood") paths=["/discover/movie?"+base+"&with_original_language=hi","/discover/tv?"+base+"&with_original_language=hi"];
        else paths=["ta","te","ml","kn"].flatMap(code=>["/discover/movie?"+base+"&with_original_language="+code,"/discover/tv?"+base+"&with_original_language="+code]);
        const responses = await Promise.all(paths.map(p=>tmdb(p)));
        data = {...(responses[0]||{}),results:responses.flatMap((x,i)=>(x.results||[]).map(v=>({...v,media_type:paths[i].includes("/tv?")?"tv":"movie"}))).sort((a,b)=>(b.popularity||0)-(a.popularity||0))};
      } else return send(res,400,{error:"Unsupported discovery category."});
      if (safeOriginal && ["popular","top_rated","trending","latest"].includes(type)) data.results=(data.results||[]).filter(x=>x.original_language===safeOriginal);
      return send(res,200,data);
    }
    if (u.pathname === "/api/search") {
      const q = u.searchParams.get("q") || "";
      if (!q.trim()) return send(res,400,{error:"Enter a title to search."});
      const language = u.searchParams.get("language") === "hi-IN" ? "hi-IN" : "en-US";
      const original = u.searchParams.get("original_language") || "";
      const data = await tmdb("/search/multi?include_adult=false&language="+language+"&page=1&query="+encodeURIComponent(q));
      if (original) data.results = (data.results || []).filter(x => x.original_language === original);
      return send(res,200,data);
    }
    if (u.pathname === "/api/trending") { const language = u.searchParams.get("language") === "hi-IN" ? "hi-IN" : "en-US"; return send(res,200,await tmdb("/trending/all/week?language="+language)); }
    if (u.pathname === "/api/genre") { const language = u.searchParams.get("language") === "hi-IN" ? "hi-IN" : "en-US"; const original = u.searchParams.get("original_language") || ""; return send(res,200,await tmdb("/discover/movie?include_adult=false&language="+language+"&sort_by=popularity.desc&with_genres="+encodeURIComponent(u.searchParams.get("id")||"")+(original?"&with_original_language="+encodeURIComponent(original):""))); }
    if (u.pathname === "/api/details") {
      const kind = u.searchParams.get("kind") === "tv" ? "tv" : "movie";
      const rawId = String(u.searchParams.get("id") || "");
      if (!/^\d{1,12}$/.test(rawId)) return send(res,400,{error:"A valid title ID is required."});
      const id = rawId;
      const [d,v] = await Promise.all([
        tmdb(`/${kind}/${id}?append_to_response=credits&language=en-US`),
        tmdb(`/${kind}/${id}/videos?language=en-US`)
      ]);
      return send(res,200,{...d,videos:v.results || []});
    }
    if (u.pathname === "/api/recommendations") {
      const id=String(u.searchParams.get("id")||""),kind=u.searchParams.get("kind")==="tv"?"tv":"movie";
      if(!/^\d{1,12}$/.test(id))return send(res,400,{error:"A valid title ID is required."});
      const language=u.searchParams.get("language")==="hi-IN"?"hi-IN":"en-US";
      return send(res,200,await tmdb("/"+kind+"/"+id+"/recommendations?language="+language+"&page=1"));
    }
    if (u.pathname === "/api/season") {
      const id=String(u.searchParams.get("id")||""), season=String(u.searchParams.get("season")||"");
      if (!/^\d{1,12}$/.test(id) || !/^\d{1,3}$/.test(season)) return send(res,400,{error:"Invalid series or season."});
      const language=u.searchParams.get("language")==="hi-IN"?"hi-IN":"en-US";
      return send(res,200,await tmdb("/tv/"+id+"/season/"+season+"?language="+language));
    }
    if (u.pathname === "/api/providers") {
      const kind = u.searchParams.get("kind") === "tv" ? "tv" : "movie";
      const id = String(u.searchParams.get("id") || "");
      const region = String(u.searchParams.get("region") || "IN").toUpperCase();
      if (!/^\d{1,12}$/.test(id)) return send(res,400,{error:"A valid title ID is required."});
      if (!/^[A-Z]{2}$/.test(region)) return send(res,400,{error:"Invalid region code."});
      const data = await tmdb(`/${kind}/${id}/watch/providers`);
      const availability = data.results?.[region] || null;
      return send(res,200,{region,availability,source:"TMDB watch-provider data powered by JustWatch",attribution:"Streaming availability data by JustWatch via TMDB. Availability can change; confirm on the provider's site."});
    }
    if (u.pathname === "/api/open-movies") {
      const apiUrl=new URL("https://commons.wikimedia.org/w/api.php");
      for (const [k,v] of Object.entries({action:"query",generator:"categorymembers",gcmtitle:"Category:Blender_movies",gcmtype:"file",gcmlimit:"50",prop:"imageinfo",iiprop:"url|extmetadata",format:"json"})) apiUrl.searchParams.set(k,v);
      const response=await fetch(apiUrl,{headers:{"User-Agent":"CineMates/1.0 (open movie discovery)","Accept":"application/json"}});
      if(!response.ok) throw new Error("Open movie catalogue is temporarily unavailable.");
      const payload=await response.json();
      const allowed=["CC BY 3.0","CC BY-SA 3.0","CC BY 4.0","CC BY-SA 4.0","CC0"];
      const results=Object.values(payload.query?.pages||{}).map(page=>{
        const info=page.imageinfo?.[0]; if(!info)return null;
        const meta=info.extmetadata||{}, license=String(meta.LicenseShortName?.value||"").replace(/<[^>]*>/g,"").trim();
        const artist=String(meta.Artist?.value||"").replace(/<[^>]*>/g," ").trim().replaceAll("  "," "), url=info.url||"";
        if(!allowed.includes(license)||!(url.toLowerCase().endsWith(".webm")||url.toLowerCase().endsWith(".ogv")||url.toLowerCase().endsWith(".mp4")))return null;
        return {title:page.title.replace(/^File:/,""),url,pageUrl:info.descriptionurl||"",license,licenseUrl:meta.LicenseUrl?.value||"",artist};
      }).filter(Boolean);
      return send(res,200,{results,source:"Wikimedia Commons Blender movies category",notice:"Only files with recognized Creative Commons metadata are listed. Verify the file page and follow attribution/share-alike terms."});
    }
    if (u.pathname === "/api/free-films") {
      const q = encodeURIComponent((u.searchParams.get("q") || "public domain film").slice(0,120));
      const ar = await fetch(`https://archive.org/advancedsearch.php?q=${q}+AND+mediatype%3Amovies&fl%5B%5D=identifier&fl%5B%5D=title&rows=24&page=1&output=json`);
      if (!ar.ok) throw new Error("Open collection is temporarily unavailable.");
      const data = await ar.json();
      return send(res,200,data.response?.docs || []);
    }
    if (u.pathname === "/api/archive-files") {
      const identifier = String(u.searchParams.get("identifier") || "");
      if (!/^[a-zA-Z0-9._-]{1,120}$/.test(identifier)) return send(res,400,{error:"Invalid archive item."});
      const ar = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);
      if (!ar.ok) throw new Error("Archive item metadata is unavailable.");
      const data = await ar.json();
      const files = (data.files || []).filter(f => /\.(mp4|webm)$/i.test(f.name || "") && Number(f.size || 0) < 5*1024*1024*1024).slice(0,30).map(f => ({name:f.name,size:Number(f.size||0),format:f.format||"Video",url:`https://archive.org/download/${encodeURIComponent(identifier)}/${f.name.split('/').map(encodeURIComponent).join('/')}`}));
      return send(res,200,{identifier,title:data.metadata?.title||identifier,licenseurl:data.metadata?.licenseurl||data.metadata?.rights||"",files});
    }
    if (req.method === "POST" && ["/api/rooms","/api/join","/api/chat","/api/playback"].includes(u.pathname)) {
      const limit=u.pathname==="/api/chat"?30:u.pathname==="/api/playback"?100:20;
      if(!allowRate(req,u.pathname,limit))return send(res,429,{error:"Too many requests. Please wait a moment."});
      let raw=""; for await (const chunk of req) { raw += chunk; if(raw.length > 12000) return send(res,413,{error:"Request too large."}); }
      const b = JSON.parse(raw || "{}");
      if (u.pathname === "/api/rooms") {
        for(const [key,value] of rooms)if(Date.now()-value.created>12*60*60*1000)rooms.delete(key);
        if(rooms.size>=1000)return send(res,503,{error:"Room capacity is temporarily full. Try again later."});
        let c=code(); while(rooms.has(c)) c=code();
        rooms.set(c,{events:[],seq:1,created:Date.now()});
        return send(res,200,{code:c});
      }
      const c=String(b.code||"").toUpperCase(), room=roomFor(c);
      if (!room) return send(res,404,{error:"Room not found. Create a new room."});
      if (u.pathname === "/api/join") return send(res,200,{ok:true});
      const ev={id:room.seq++,at:Date.now(),senderId:String(b.senderId||"").slice(0,80),nickname:String(b.nickname||"Guest").replace(/[<>]/g,"").slice(0,24)||"Guest"};
      if (u.pathname === "/api/chat") {
        ev.type="chat"; ev.message=String(b.message||"").trim().slice(0,300);
        if(!ev.message) return send(res,400,{error:"Message is empty."});
      } else {
        const source=String(b.source||"").slice(0,1200);
        if (source) { let parsed; try { parsed=new URL(source); } catch { return send(res,400,{error:"Video source must be a valid HTTP or HTTPS URL."}); } if(!["http:","https:"].includes(parsed.protocol)) return send(res,400,{error:"Only HTTP and HTTPS video sources are supported."}); }
        ev.type="playback"; ev.time=Math.max(0,Math.min(86400,Number(b.time)||0)); ev.paused=!!b.paused;
        ev.title=String(b.title||"Shared video").slice(0,160); ev.source=source;
      }
      room.events.push(ev); if(room.events.length>300) room.events=room.events.slice(-200);
      return send(res,200,{ok:true,id:ev.id});
    }
    if (u.pathname === "/api/events") {
      if(!allowRate(req,"/api/events",120))return send(res,429,{error:"Room polling limit reached. Please wait."});
      const room=roomFor(u.searchParams.get("code"));
      if(!room) return send(res,404,{error:"Room not found."});
      const since=Number(u.searchParams.get("since")||0);
      return send(res,200,{events:room.events.filter(e=>e.id>since)});
    }

    const requested = decodeURIComponent(u.pathname === "/" ? "/index.html" : u.pathname);
    const target = path.resolve(WEB, "." + requested);
    if (!target.startsWith(WEB + path.sep) && target !== path.join(WEB,"index.html")) return send(res,403,"Forbidden","text/plain");
    fs.readFile(target,(err,buf)=>{
      if(err) return send(res,404,"Not found","text/plain; charset=utf-8");
      res.writeHead(200,{"Content-Type":mime[path.extname(target)]||"application/octet-stream","X-Content-Type-Options":"nosniff","Referrer-Policy":"strict-origin-when-cross-origin","X-Frame-Options":"SAMEORIGIN","Permissions-Policy":"camera=(), microphone=(), geolocation=()"});
      res.end(buf);
    });
  } catch(e) { send(res,500,{error:e.message || "Server error"}); }
});
server.listen(PORT,"0.0.0.0",()=>console.log(`CineMates running at http://localhost:${PORT}`));