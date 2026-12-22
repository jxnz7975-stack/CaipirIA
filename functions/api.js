const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
const reply=(data,status=200,cookie)=>Response.json(data,{status,headers:{'Cache-Control':'private,no-store',...(cookie?{'Set-Cookie':cookie}:{})}})
const cookie=(token='',seconds=0)=>'__Host-caipir='+token+'; Max-Age='+seconds+'; Secure; HttpOnly; SameSite=Strict; Path=/'
const err=(status)=>reply({error:true},status)
const info=u=>({id:u.id,email:u.email,last:u.last_sign_in_at,premium:u.app_metadata?.premium===true})

async function animeCatalog19(genre){
 const allowed=new Set(['adventure','action','comedy','sports','fantasy','science-fiction','mystery'])
 const params={'filter[ageRating]':'PG','sort':'-averageRating','page[limit]':'20','fields[anime]':'slug,canonicalTitle,ageRating,averageRating,episodeCount,subtype'}
 if(allowed.has(genre))params['filter[categories]']=genre
 let unavailable=false
 for(const host of ['https://kitsu.io','https://kitsu.app']){
 try{
 const r=await fetch(host+'/api/edge/anime?'+new URLSearchParams(params),{headers:{Accept:'application/vnd.api+json'},redirect:'follow',signal:AbortSignal.timeout(7000)})
 if(!r.ok){unavailable=true;continue}
 const data=(await r.json()).data;if(!Array.isArray(data)){unavailable=true;continue}
 const seen=new Set(),results=[]
 for(const entry of data){
 const a=entry?.attributes;if(!a||!['G','PG'].includes(a.ageRating)||!/^[a-z0-9-]+$/i.test(a.slug||'')||typeof a.canonicalTitle!=='string'||seen.has(a.slug))continue
 if(a.subtype&&a.subtype!=='TV')continue
 const score=Number(a.averageRating),eps=Number(a.episodeCount)
 const details=['Série de anime',Number.isFinite(score)&&score>0&&score<=100?'avaliação da comunidade: '+(score/10).toFixed(1).replace('.',',')+'/10':'',Number.isInteger(eps)&&eps>0?'episódios: '+eps:''].filter(Boolean).join(' · ')
 seen.add(a.slug);
 results.push({title:a.canonicalTitle.slice(0,145),url:'https://kitsu.app/anime/'+a.slug,excerpt:details})
 if(results.length===3)break
 }
 if(results.length)return reply({results,provider:'kitsu'})
 }catch{unavailable=true}
 }
 return unavailable?err(502):reply({results:[]})
}

async function search(q,recent,env,headlines=false,scope="recent"){
 if(typeof q!=='string'||!q.trim()||q.length>180)return err(400)
 q=q.trim();if(/@|https?:\/\/|\b(?:senha|password|cpf|token|api key|chave api|telefone|cartao de credito)\b|\d{8,}|[a-z0-9_-]{32,}/i.test(q.normalize('NFD').replace(/[\u0300-\u036f]/g,'')))return err(400);recent=recent===true;headlines=headlines===true&&recent&&q.toLowerCase()==='brasil'
 const {BRAVE_SEARCH_KEY:key,GOOGLE_SEARCH_KEY:g,GOOGLE_CX:cx}=env
 const fromXml=s=>String(s||'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,' ').replace(/&(?:amp|lt|gt|quot|apos|#39|nbsp);/g,x=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&#39;':"'",'&nbsp;':' '})[x]).replace(/\s+/g,' ').trim()
 const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
 const userAgent='CaipirIA/0.21 (https://caipiria.pages.dev)'
 const providers=[]
 const add=(name,url,params,headers={})=>providers.push({name,url:url+(params?'?'+new URLSearchParams(params):''),headers:{Accept:'application/json',...headers}})
 const rss=()=>add('agencia-brasil','https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml',null,{Accept:'application/rss+xml, application/xml', 'User-Agent':userAgent})
 if(headlines)rss()
 if(key)add('brave','https://api.search.brave.com/res/v1/web/search',{q,count:6,country:'BR',search_lang:'pt-br',safesearch:'strict',...(recent?{freshness:'pd'}:{})},{'X-Subscription-Token':key})
 if(g&&cx)add('google','https://customsearch.googleapis.com/customsearch/v1',{q,key:g,cx,num:6,safe:'active',...(recent?{dateRestrict:'d3'}:{})})
 if(recent){
 if(!headlines)rss()
 // GDELT uses English translations; headlines can be retrieved by a source-language filter.
 const safeQ=q.replace(/[^\p{L}\p{N} -]/gu,' ').trim()
 add('gdelt','https://api.gdeltproject.org/api/v2/doc/doc',{query:(headlines?'sourcecountry:brazil':safeQ)+' sourcelang:portuguese',mode:'artlist',format:'json',timespan:'3d',sort:'datedesc',maxrecords:8})
 }else add('wiki','https://pt.wikipedia.org/w/api.php',{action:'query',generator:'search',gsrsearch:q,gsrlimit:6,prop:'extracts',exintro:1,explaintext:1,exchars:380,exlimit:6,format:'json',formatversion:2},{'User-Agent':userAgent})
 const budget=Date.now()+21000
 let limited=false,success=false
 for(const provider of providers){
 const remaining=budget-Date.now();if(remaining<1000)break
 try{
 const r=await fetch(provider.url,{headers:provider.headers,redirect:provider.name==='agencia-brasil'||provider.name==='wiki'?'follow':'manual',signal:AbortSignal.timeout(Math.min(5500,remaining))})
 if(!r.ok){limited ||= r.status===429;continue}
 let items
 if(provider.name==='agencia-brasil'){
 const xml=await r.text();if(xml.length>2000000)continue
 const fields=(item,tag)=>fromXml(item.match(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+tag+'>','i'))?.[1])
 const terms=normalize(q).split(/\s+/).filter(w=>w.length>2&&!['brasil','noticias','sobre','hoje','recentes'].includes(w))
 items=[...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map(m=>{
 const x=m[1],title=fields(x,'title'),link=fields(x,'link'),desc=fields(x,'description'),pub=Date.parse(fields(x,'pubDate'))
 return {title,url:link,description:desc,pub}
 }).filter(x=>Number.isFinite(x.pub)&&x.pub<=Date.now()+300000&&x.pub>=Date.now()-72*3600000&&(headlines||terms.length&&terms.every(w=>normalize(x.title+' '+x.description).includes(w))))
 .sort((a,b)=>b.pub-a.pub)
 if(headlines&&(scope==='today'||scope==='yesterday')){
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
 const requested=day.format(new Date(Date.now()-(scope==='yesterday'?86400000:0))),matching=items.filter(x=>day.format(new Date(x.pub))===requested);
 if(matching.length)items=matching;
 }
 items=items.map(x=>({...x,description:new Date(x.pub).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})+' · '+x.description}))
 }else{
 const j=await r.json()
 items=j.items||j.web?.results||j.articles||j.query?.pages||[]
 }
 if(!Array.isArray(items))continue
 success=true
 const results=[],seen=new Set()
 for(const x of items){
 try{
 const link=new URL(x.link||x.url||(x.pageid?'https://pt.wikipedia.org/?curid='+Number(x.pageid):''))
 if(!/^https?:$/.test(link.protocol)||link.username||link.password||!x.title||link.href.length>1800||seen.has(link.href))continue
 if(provider.name==='agencia-brasil'&&link.hostname!=='agenciabrasil.ebc.com.br')continue
 const title=fromXml(x.title).slice(0,145)
 if(!title)continue
 let date=''
 if(/^\d{8}T\d{6}Z$/.test(x.seendate||''))date='Data de registro: '+x.seendate.slice(6,8)+'/'+x.seendate.slice(4,6)+'/'+x.seendate.slice(0,4)
 const excerpt=fromXml(x.snippet||x.description||x.extract||date).slice(0,360)
 const publishedAt=provider.name==='agencia-brasil'&&Number.isFinite(x.pub)?new Date(x.pub).toISOString():undefined;
 const stamp=provider.name==='gdelt'&&/^\d{8}T\d{6}Z$/.test(x.seendate||'')?x.seendate.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,'$1-$2-$3T$4:$5:$6Z'):'';
 const seenAt=stamp&&Number.isFinite(Date.parse(stamp))?new Date(stamp).toISOString():undefined;
 seen.add(link.href);results.push({title,url:link.href,excerpt,publishedAt,seenAt})
 if(results.length===4)break
 }catch{}
 }
 if([g,key].some(k=>k&&JSON.stringify(results).includes(k)))continue
 if(results.length)return reply({results,provider:provider.name})
 }catch{ /* Try next independent source; never expose credentials or provider errors. */ }
 }
 return success?reply({results:[]}):err(limited?429:502)
}

async function body20(req){
 const length=req.headers.get('content-length');
 if(length&&Number(length)>2400)throw {status:413};
 if(!req.body)throw {status:400};
 const reader=req.body.getReader(),decoder=new TextDecoder();let size=0,raw='';
 try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>2400){await reader.cancel();throw {status:413}}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode()}finally{reader.releaseLock()}
 let payload;try{payload=JSON.parse(raw)}catch{throw {status:400}}
 if(!payload||typeof payload!=='object'||Array.isArray(payload))throw {status:400};
 return payload
}
export async function onRequest({request:req,env}){
 if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin||!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return err(403)
 try{
 const {action,email,code,q,recent,page,id,premium,headlines,catalog,genre,scope}=await body20(req)
 if(action==='search'){if(catalog==='anime'&&q==='anime')return await animeCatalog19(genre);return await search(q,recent,env,headlines,scope)}
 const {SUPABASE_URL:base,SUPABASE_ANON_KEY:anon,SUPABASE_SERVICE_ROLE_KEY:service,ADMIN_UID:owner}=env
 if(!base||!anon||!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(base))return err(503)
 const auth=async(path,body,bearer=anon,method=body?'POST':'GET')=>{
 const r=await fetch(new URL('/auth/v1/'+path,base),{method,headers:{apikey:bearer===service?service:anon,Authorization:'Bearer '+bearer,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'manual',signal:AbortSignal.timeout(8000)})
 if(!r.ok)throw {status:r.status}
 return r.status===204?{}:r.json()
 }
 if(action==='exchange'){
 const verifier=req.headers.get('cookie')?.match(/(?:^|; *)__Host-caipir-pkce=([A-Za-z0-9_-]{64})(?:;|$)/)?.[1]
 if(!verifier||typeof code!=='string'||!/^[a-zA-Z0-9_-]{16,256}$/.test(code))return err(400)
 const s=await auth('token?grant_type=pkce',{auth_code:code,code_verifier:verifier})
 if(!s.access_token||!s.user?.email_confirmed_at||!s.user.id||!(s.expires_in>0))return err(401)
 const res=reply({id:s.user.id},200,cookie(s.access_token,Math.min(s.expires_in,3600)))
 res.headers.append('Set-Cookie','__Host-caipir-pkce=; Max-Age=0; Secure; HttpOnly; SameSite=Lax; Path=/')
 return res
 }
 if(action==='send'||action==='verify'){
 if(typeof email!=='string'||!/^\S+@\S+\.\S+$/.test(email)||email.length>254)return err(400)
 if(action==='send'){
 const verifier=base64url(crypto.getRandomValues(new Uint8Array(48)))
 const challenge=base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))))
 await auth('otp',{email,create_user:true,code_challenge:challenge,code_challenge_method:'s256'})
 return reply({ok:true},200,'__Host-caipir-pkce='+verifier+'; Max-Age=3600; Secure; HttpOnly; SameSite=Lax; Path=/')
 }
 if(typeof code!=='string'||!/^\d{6,10}$/.test(code))return err(400)
 const s=await auth('verify',{email,token:code,type:'email'})
 if(!s.access_token||!s.user?.email_confirmed_at)return err(401)
 return reply({ok:true},200,cookie(s.access_token,Math.min(s.expires_in||3600,3600)))
 }
 const jwt=req.headers.get('cookie')?.match(/(?:^|; *)__Host-caipir=([\w.-]+)/)?.[1]
 if(action==='logout'){
 if(jwt)await auth('logout?scope=local',{},jwt).catch(()=>{})
 return reply({ok:true},200,cookie())
 }
 if(!jwt)return err(401)
 const u=await auth('user',undefined,jwt)
 if(!u.id||!u.email_confirmed_at)return err(401)
 const admin=u.id===owner
 if(action==='me')return reply({...info(u),admin})
 if(!admin)return err(403)
 if(!service)return err(503)
 if(action==='users'){
 const n=Number.isSafeInteger(page)&&page>0?page:1
 const j=await auth('admin/users?page='+n+'&per_page=20',undefined,service)
 return reply({users:j.users.map(info)})
 }
 if(action==='reward'&&typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id)&&typeof premium==='boolean'){
 await auth('admin/users/'+id,{app_metadata:{premium}},service,'PUT')
 return reply({ok:true})
 }
 return err(400)
 }catch(e){
  console.error("Falha na API", {
    status: e.status || 502,
    tipo: e.name || "AuthError",
mensagem: 'Falha ao atender a solicitação'
  });
  return err([400,401,403,413,422,429].includes(e.status)?e.status:502);
 }
}
