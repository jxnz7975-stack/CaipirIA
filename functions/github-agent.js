// Owner-only GitHub integration. Credentials never reach the browser.
const reply=(x,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store'}});
const enc=new TextEncoder();
const b64=x=>btoa(String.fromCharCode(...new Uint8Array(x))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
function der(tag,bytes){let n=bytes.length;return new Uint8Array([tag,...(n<128?[n]:n<256?[129,n]:[130,n>>8,n&255]),...bytes]);}
async function appJWT(env){let pem=env.GITHUB_PRIVATE_KEY||'';let raw=Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g,'').replace(/\s/g,'')),c=>c.charCodeAt(0));if(pem.includes('BEGIN RSA PRIVATE KEY'))raw=der(48,new Uint8Array([2,1,0,48,13,6,9,42,134,72,134,247,13,1,1,1,5,0,...der(4,raw)]));const key=await crypto.subtle.importKey('pkcs8',raw,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);const now=Math.floor(Date.now()/1000);const data=b64(enc.encode(JSON.stringify({alg:'RS256',typ:'JWT'})))+'.'+b64(enc.encode(JSON.stringify({iat:now-60,exp:now+540,iss:String(env.GITHUB_APP_ID)})));return data+'.'+b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,enc.encode(data)));}
const repo='/repos/jxnz7975-stack/CaipirIA';
async function gh(path,token,method='GET',body){
 const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'CaipirIA-Code-Agent','X-GitHub-Api-Version':'2022-11-28'};
 const options={method,headers,redirect:'manual',signal:AbortSignal.timeout(12000)};
 if(body!==undefined){headers['Content-Type']='application/json';options.body=JSON.stringify(body);}
 let r;try{r=await fetch('https://api.github.com'+path,options);}catch(e){throw Error('GitHub transporte '+(e.name==='TimeoutError'?'timeout':'falhou'));}
 if(!r.ok)throw Error('GitHub HTTP '+r.status);
 try{return await r.json();}catch{throw Error('GitHub resposta inválida');}
}
export async function onRequest({request,env}){let stage="validação da solicitação";try{
if(request.method!=='POST'||request.headers.get('origin')!==new URL(request.url).origin||!request.headers.get('content-type')?.startsWith('application/json'))return reply({error:'Solicitação inválida'},403);
const jwt=request.headers.get('cookie')?.match(/(?:^|; *)__Host-caipir=([\w.-]+)/)?.[1];if(!jwt||!env.ADMIN_UID||!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(env.SUPABASE_URL||''))return reply({error:'Acesso exclusivo do administrador'},403);
stage="autenticação Supabase";if(typeof env.SUPABASE_ANON_KEY!=="string"||!env.SUPABASE_ANON_KEY.trim())return reply({error:"SUPABASE_ANON_KEY ausente no ambiente publicado"},503);const auth=await fetch(new URL('/auth/v1/user',env.SUPABASE_URL).href,{headers:{apikey:env.SUPABASE_ANON_KEY.trim(),Authorization:'Bearer '+jwt},redirect:'manual',signal:AbortSignal.timeout(8000)});if(auth.status>=300&&auth.status<400)return reply({error:"Supabase retornou redirecionamento inesperado"},502);if(!auth.ok)return reply({error:'Sessão inválida'},401);const u=await auth.json();if(u.id!==env.ADMIN_UID||!u.email_confirmed_at)return reply({error:'Acesso exclusivo do administrador'},403);
const {action,path}=await request.json();if(!['status','tree','read'].includes(action))return reply({error:'Operação indisponível'},400);
stage="configuração GitHub App";if(!env.GITHUB_APP_ID||!env.GITHUB_PRIVATE_KEY)return reply({error:"Variáveis GitHub ausentes no ambiente publicado"},503);stage="importação da chave e assinatura JWT";const app=await appJWT(env);stage="localização da instalação GitHub";const install=await gh(repo+'/installation',app);stage="emissão do token de leitura";const {token}=await gh('/app/installations/'+install.id+'/access_tokens',app,'POST',{repositories:['CaipirIA'],permissions:{contents:'read'}});
stage="consulta ao repositório";if(action==='status'){const r=await gh(repo,token);return reply({connected:true,repository:r.full_name,branch:r.default_branch});}
if(action==='tree'){const r=await gh(repo+'/git/trees/main?recursive=1',token);return reply({files:r.tree.filter(x=>x.type==='blob').map(x=>x.path).slice(0,500),truncated:r.truncated});}
if(typeof path!=='string'||path.length>240||path.split('/').some(p=>!p||p==='.'||p==='..'||p.startsWith('.env'))||/\.(pem|key|p12|zip|png|jpg)$/i.test(path))return reply({error:'Arquivo não permitido'},400);
const r=await gh(repo+'/contents/'+path.split('/').map(encodeURIComponent).join('/')+'?ref=main',token);if(r.type!=='file'||r.encoding!=='base64'||r.size>300000)return reply({error:'Arquivo não suportado'},400);return reply({path,content:new TextDecoder().decode(Uint8Array.from(atob(r.content.replace(/\s/g,'')),c=>c.charCodeAt(0)))});
}catch(e){return reply({error:'Falha em '+stage+': '+(/^GitHub (HTTP \d+|transporte (timeout|falhou)|resposta inválida)$/.test(e.message)?e.message:'erro interno ('+(['DataError','InvalidCharacterError','TypeError','OperationError','NotSupportedError'].includes(e.name)?e.name:'Error')+')')},502)}}
