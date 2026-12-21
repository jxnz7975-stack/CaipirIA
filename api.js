const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
const reply=(data,status=200,cookie)=>Response.json(data,{status,headers:{'Cache-Control':'private,no-store',...(cookie?{'Set-Cookie':cookie}:{})}})
const cookie=(token='',seconds=0)=>'__Host-caipir='+token+'; Max-Age='+seconds+'; Secure; HttpOnly; SameSite=Strict; Path=/'
const err=(status)=>reply({error:true},status)
const info=u=>({id:u.id,email:u.email,last:u.last_sign_in_at,premium:u.app_metadata?.premium===true})

async function search(q,recent,env){
 if(typeof q!=='string'||!q.trim()||q.length>180)return err(400)
 const {BRAVE_SEARCH_KEY:key,GOOGLE_SEARCH_KEY:g,GOOGLE_CX:cx}=env
 let url,params,headers={Accept:'application/json'}
 if(g&&cx){
 url='https://customsearch.googleapis.com/customsearch/v1'
 params={q,key:g,cx,num:4,safe:'active',...(recent?{dateRestrict:'w1'}:{})}
 }else if(key){
 url='https://api.search.brave.com/res/v1/web/search'
 params={q,count:4,country:'BR',safesearch:'strict',...(recent?{freshness:'pw'}:{})}
 headers['X-Subscription-Token']=key
 }else if(recent){
 url='https://api.gdeltproject.org/api/v2/doc/doc'
 params={query:q+' sourcelang:portuguese',mode:'artlist',format:'json',timespan:'3d',sort:'datedesc',maxrecords:6}
 }else{
 url='https://pt.wikipedia.org/w/api.php'
 params={action:'query',generator:'search',gsrsearch:q,gsrlimit:4,prop:'extracts',exintro:1,explaintext:1,exchars:380,exlimit:4,format:'json',formatversion:2}
 headers['User-Agent']='CaipirIA/0.12 ('+(env.URL||'https://caipiria.pages.dev')+')'
 }
 const r=await fetch(url+'?'+new URLSearchParams(params),{headers,redirect:'error',signal:AbortSignal.timeout(8000)})
 if(!r.ok)return err(r.status===429?429:502)
 const j=await r.json(),results=[]
 for(const x of j.items||j.web?.results||j.articles||j.query?.pages||[]){
 try{
 const link=new URL(x.link||x.url||(x.pageid?'https://pt.wikipedia.org/?curid='+Number(x.pageid):''))
 if(!/^https?:$/.test(link.protocol)||link.username||link.password||!x.title||link.href.length>1800)continue
 const clean=s=>String(s||'').replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim()
 results.push({title:clean(x.title).slice(0,145),url:link.href,excerpt:clean(x.snippet||x.description||x.extract||x.seendate).slice(0,360)})
 if(results.length===4)break
 }catch{}
 }
 if([g,key].some(k=>k&&JSON.stringify(results).includes(k)))return err(502)
 return reply({results})
}

export async function onRequest({request:req,env}){
 if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin||!req.headers.get('content-type')?.startsWith('application/json'))return err(403)
 try{
 const raw=await req.text()
 if(raw.length>1800)return err(413)
 const {action,email,code,q,recent,page,id,premium}=JSON.parse(raw)
 if(action==='search')return await search(q,recent,env)
 const {SUPABASE_URL:base,SUPABASE_ANON_KEY:anon,SUPABASE_SERVICE_ROLE_KEY:service,ADMIN_UID:owner}=env
 if(!base||!anon||!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(base)){
 console.error('Auth config invalid',{hasUrl:!!base,hasAnon:!!anon,validUrl:!!base&&/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(base)});
 return err(503)
 }
 const auth=async(path,body,bearer=anon,method=body?'POST':'GET')=>{
 const r=await fetch(new URL('/auth/v1/'+path,base),{method,headers:{apikey:bearer===service?service:anon,Authorization:'Bearer '+bearer,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(8000)})
 if(!r.ok){
 const details=await r.json().catch(()=>({}));
 const code=details.error_code||details.code;
 console.error('Supabase Auth failed',{status:r.status,code:typeof code==='string'&&/^[a-zA-Z0-9_]{1,80}$/.test(code)?code:'unknown'});
 throw {status:r.status}
 }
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
 console.error('API failure',{status:e.status||502,type:e.name||'AuthError'});
 return err([400,401,403,422,429].includes(e.status)?e.status:502)
 }
}
