const response=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function onRequest({request,env}){
 let stage="auth";
 try{
 const jwt=request.headers.get('cookie')?.match(/(?:^|; *)__Host-caipir=([\w.-]+)/)?.[1];
 if(!jwt||!env.ADMIN_UID||!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(env.SUPABASE_URL||'')||!env.SUPABASE_ANON_KEY)return response({error:'Acesso restrito'},403);
 const auth=await fetch(new URL('/auth/v1/user',env.SUPABASE_URL).href,{headers:{apikey:env.SUPABASE_ANON_KEY.trim(),Authorization:'Bearer '+jwt},redirect:'manual',signal:AbortSignal.timeout(8000)});
 if(!auth.ok)return response({error:'Sessão inválida'},403);const u=await auth.json();if(u.id!==env.ADMIN_UID||!u.email_confirmed_at)return response({error:'Acesso restrito'},403);
 stage='binding';
 if(!env.DEBUG_LOGS)return response({error:'Configure o binding KV DEBUG_LOGS'},503);
 if(request.method==='GET'&&new URL(request.url).searchParams.get('test')==='1'){const key='test:'+crypto.randomUUID();stage='kv-test-write';await env.DEBUG_LOGS.put(key,'ok',{expirationTtl:60});stage='kv-test-read';const value=await env.DEBUG_LOGS.get(key);return response({binding:true,write:true,read:value==='ok'});}
 if(request.method==='GET'){stage='kv-list';const list=await env.DEBUG_LOGS.list({prefix:'event:',limit:100});stage='kv-read';const events=await Promise.all(list.keys.map(k=>env.DEBUG_LOGS.get(k.name,'json')));return response({events:events.filter(Boolean).sort((a,b)=>String(b.time||'').localeCompare(String(a.time||''))),partial:!list.list_complete});}
 if(request.method!=='POST'||request.headers.get('origin')!==new URL(request.url).origin||!request.headers.get('content-type')?.startsWith('application/json'))return response({error:'Solicitação inválida'},403);
 const raw=await request.text();if(raw.length>1000)return response({error:'Limite excedido'},413);const x=JSON.parse(raw);
 const kinds=['js-error','promise-error','api-http','github-http','agent-error','agent-timeout','self-test','agent-start','agent-finish'];if(!kinds.includes(x.kind))return response({error:'Evento inválido'},400);
 const event={time:new Date().toISOString(),kind:x.kind,source:['index.html','api','github-agent'].includes(x.source)?x.source:'index.html',line:Number.isInteger(x.line)&&x.line>0&&x.line<100000?x.line:null,status:Number.isInteger(x.status)&&x.status>=100&&x.status<=599?x.status:null};
 stage='kv-write';
 await env.DEBUG_LOGS.put('event:'+String(9999999999999-Date.now())+':'+crypto.randomUUID(),JSON.stringify(event),{expirationTtl:604800});return response({ok:true});
 }catch(e){return response({error:'Falha no diagnóstico',stage,type:['TypeError','TimeoutError','AbortError'].includes(e.name)?e.name:'Error'},500);}
}
