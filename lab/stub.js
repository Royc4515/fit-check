// Lab only: answers like Supabase for a signed-in test user, so the signed-in screens run on the emulator.
const http=require('http'),fs=require('fs');
const w=JSON.parse(fs.readFileSync('packages/engine/__fixtures__/wardrobe.json')).map(i=>({...i,cutout_path:`c/${i.id}.png`,thumb_path:`t/${i.id}.webp`}));
const uid='00000000-0000-4000-8000-000000000001',b=o=>Buffer.from(JSON.stringify(o)).toString('base64url'),now=Math.floor(Date.now()/1000);
const user={id:uid,aud:'authenticated',role:'authenticated',email:'t@example.com',app_metadata:{},user_metadata:{},created_at:new Date().toISOString()};
const session={access_token:`${b({alg:'HS256',typ:'JWT'})}.${b({sub:uid,exp:now+864000,role:'authenticated'})}.x`,token_type:'bearer',expires_in:864000,expires_at:now+864000,refresh_token:'r',user};
if(process.argv[2]==='session'){console.log(JSON.stringify(session));process.exit()}
http.createServer((q,r)=>{const u=new URL(q.url,'http://x'),one=(q.headers.accept||'').includes('pgrst.object');console.log(q.method,q.url.slice(0,120));
 const J=(x,s=200)=>{r.writeHead(s,{'content-type':'application/json'});r.end(JSON.stringify(x))};
 q.resume();
 if(u.pathname.startsWith('/r2/')||u.pathname.startsWith('/storage/')){const f='/tmp/pics/'+u.pathname.split('/').pop().replace(/\.\w+$/,'')+'.webp';const at=w.findIndex(i=>u.pathname.includes(i.id));if(fs.existsSync('/tmp/nopics')||!fs.existsSync(f)||(at%10===5&&(u.pathname.startsWith('/r2/')||at%20===5))){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':'image/webp','cache-control':'public, max-age=31536000, immutable'});return r.end(fs.readFileSync(f));}
 if(u.pathname.startsWith('/auth'))return J(u.pathname.endsWith('/user')?user:session);
 if(u.pathname.startsWith('/functions'))return J({ok:false},500);
 const t=u.pathname.slice(9);
 if(q.method!=='GET')return J(one?{id:'x'+Date.now()}:[],201);
 if(t==='items')return J(w);
 if(t==='profile')return J(one?{observes_shabbat:true}:[{observes_shabbat:true}]);
 J(one?null:[]);
}).listen(54321,()=>console.log('stub up'));
