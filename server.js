const http=require('http'),fs=require('fs'),path=require('path');
const {WebSocketServer}=require('ws');
const PORT=process.env.PORT||3000;
const FILE=path.join(__dirname,'ranking.json');
const servers=new Map();
try{for(const [c,v] of Object.entries(JSON.parse(fs.readFileSync(FILE))))servers.set(c,{code:c,rank:Object.assign(Object.create(null),v)})}catch{}
const save=()=>fs.writeFile(FILE,JSON.stringify(Object.fromEntries([...servers].map(([c,s])=>[c,s.rank]))),()=>{});
const server=http.createServer((q,res)=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8'});fs.createReadStream(path.join(__dirname,'index.html')).pipe(res)});
const wss=new WebSocketServer({server,maxPayload:30000});
const rooms=new Map(),C=320,R=300,BR=11,REACH=56;
const tell=(u,o)=>u.ws.readyState===1&&u.ws.send(JSON.stringify(o));
const all=(r,o)=>r.users.forEach(u=>tell(u,o));
const players=r=>[...r.users].filter(u=>!u.teacher);
const top=s=>Object.entries(s.rank).sort((a,b)=>b[1][0]-a[1][0]).map(([n,v])=>[n,v[0],v[1],v[2],v[3]||0]);
const info=r=>all(r,{t:'room',lv:r.lv,mode:r.mode,total:r.total,users:players(r).map(u=>[u.id,u.name,u.team]),rank:top(r.srv).slice(0,300)});

function start(r){
 const hs=players(r);if(!hs.length)return;
 const n=Math.max(2,r.total,hs.length);r.PR=n>14?12:16;
 const list=[];
 for(let i=0;i<n;i++){const u=hs[i];list.push({id:u?u.id:-i,u,name:u?u.name:'컴'+(i-hs.length+1),team:r.mode===1&&u?u.team:-1})}
 if(r.mode===1)for(const p of list)if(p.team<0)p.team=list.filter(q=>q.team===0).length<=list.filter(q=>q.team===1).length?0:1;
 if(r.mode===1&&(list.every(p=>p.team===0)||list.every(p=>p.team===1)))return tell(r.owner,{t:'err',m:'두 팀에 모두 사람이 있어야 해요.'});
 const count=[0,0],size=[0,1].map(k=>list.filter(p=>p.team===k).length);
 list.forEach((p,i)=>{
  let a=i/n*Math.PI*2;
  if(p.team>=0)a=(p.team?0:Math.PI)+((count[p.team]++ +.5)/size[p.team]-.5)*2.6;
  Object.assign(p,{x:C+Math.cos(a)*(R-r.PR-4),y:C+Math.sin(a)*(R-r.PR-4),dx:-Math.cos(a),dy:-Math.sin(a),out:false,lock:false,atk:0,kx:0,ky:0,wait:0,side:Math.random()<.5?1:-1});
  if(p.u){p.u.keys={};p.u.ch=null;p.u.swing=null}
 });
 Object.assign(r,{ps:list,ball:{x:C,y:C,vx:0,vy:0,z:90,vz:0},last:null,clear:true,side:-1,order:[],time:0,result:'',state:'count',
  solo:r.mode===2?list[Math.floor(Math.random()*hs.length)]:null});
 r.msg=r.solo?'혼자 맞서는 사람: '+r.solo.name:'';
}
function finish(r,result,winTeam){
 r.state='over';r.result=result;
 const humans=r.ps.filter(p=>p.u),n=humans.length;
 if(n<2)return;
 const places=[...humans.filter(p=>!p.out),...r.order.slice().reverse()];
 places.forEach((p,i)=>{
  const win=r.mode===1?p.team===winTeam:i===0&&!p.out;
  const pts=r.mode===1?n*5-(win?0:5):(n-i)*5;
  const v=r.srv.rank[p.name]||(r.srv.rank[p.name]=[0,0,0,0]);
  v[0]+=pts;v[1]++;if(win)v[2]++;v[3]=(v[3]||0)+(p.atk||0);
 });
 save();
 rooms.forEach(o=>o.srv===r.srv&&info(o));
}
function eliminate(r,p,why){
 if(p.out||r.state!=='play')return;
 p.out=true;r.msg=p.name+' 아웃! '+why;
 if(p.u)r.order.push(p);
 const left=r.ps.filter(q=>!q.out);
 if(r.mode===1){
  const t=left[0]?left[0].team:0;
  if(left.every(q=>q.team===t))finish(r,(t?'빨강':'파랑')+'팀 승리!',t);
 }else if(r.solo&&r.solo.out)finish(r,'도전자 팀 승리!');
 else if(left.length<2)finish(r,(left[0]?left[0].name:'')+' 승리!');
}
function hit(r,p,dx,dy,pow){
 const b=r.ball,x=b.x-p.x,y=b.y-p.y,d=Math.hypot(x,y);
 if(p.out||p.lock||r.state!=='play'||d>REACH||x*p.dx+y*p.dy<-.2*d)return;
 const s=260+pow*330;b.vx=dx*s;b.vy=dy*s;b.vz=40+pow*90;
 r.ps.forEach(q=>q.lock=q===p);r.last=p;r.clear=false;r.side=p.team;
}
function turn(p,x,y,max){
 const a=Math.atan2(p.dy,p.dx);let d=Math.atan2(y,x)-a;d=Math.atan2(Math.sin(d),Math.cos(d));
 const n=a+Math.max(-max,Math.min(max,d));p.dx=Math.cos(n);p.dy=Math.sin(n);
}
function bot(r,p,dt){
 const b=r.ball,x=b.x-p.x,y=b.y-p.y,d=Math.hypot(x,y),sp=Math.hypot(b.vx,b.vy);
 let mx=0,my=0;
 if(sp>90&&d<200&&(-b.vx*x-b.vy*y)>sp*d*.85){mx=-b.vy*p.side;my=b.vx*p.side}
 else if(!p.lock&&(sp<250||d<90)){if(d>40){mx=x;my=y}}
 else if(d<150){mx=-x;my=-y}
 if(d<REACH&&!p.lock){
  if((p.wait+=dt)>[.35,.2,.1][r.lv]){
   let foes=r.ps.filter(q=>q!==p&&!q.out&&(p.team<0||q.team!==p.team));
   if(r.solo&&p!==r.solo)foes=[r.solo];
   const f=foes[Math.floor(Math.random()*foes.length)];
   if(f){const a=Math.atan2(f.y-b.y,f.x-b.x)+(Math.random()-.5)*[1.2,.6,.25][r.lv];hit(r,p,Math.cos(a),Math.sin(a),[.2,.45,.75][r.lv])}
   p.wait=0;
  }
 }else p.wait=0;
 return[mx,my];
}
function walls(o,rad,bounce){
 let touched=false;
 for(let k=0;k<8;k++){
  const nx=Math.cos(k*Math.PI/4),ny=Math.sin(k*Math.PI/4),over=(o.x-C)*nx+(o.y-C)*ny-(R-rad);
  if(over>0){
   o.x-=nx*over;o.y-=ny*over;touched=true;
   const v=bounce?o.vx*nx+o.vy*ny:0;
   if(v>0){o.vx-=1.9*v*nx;o.vy-=1.9*v*ny}
  }
 }
 return touched;
}
function update(r,dt){
 const b=r.ball,PR=r.PR;
 if(r.state==='count'){
  r.time+=dt;const f=(r.time%.8)/.8;b.z=360*f*(1-f);
  if(r.time>=2.4){r.state='play';const a=Math.random()*7;b.vx=Math.cos(a)*170;b.vy=Math.sin(a)*170;b.z=0}
  return;
 }
 for(const p of r.ps){
  if(p.out||r.state!=='play')continue;
  let mx=0,my=0,sp=180;
  if(p.u){
   const k=p.u.keys;mx=(k.r?1:0)-(k.l?1:0);my=(k.d?1:0)-(k.u?1:0);
   if(p.u.ch!==null)p.u.ch+=dt;
   const s=p.u.swing;
   if(s){s.t-=dt;hit(r,p,p.dx,p.dy,s.pow);if(p.lock||s.t<=0)p.u.swing=null}
  }else{[mx,my]=bot(r,p,dt);sp=[115,140,175][r.lv]}
  const l=Math.hypot(mx,my);
  if(l){p.x+=mx/l*sp*dt;p.y+=my/l*sp*dt}
  if(!p.u&&Math.hypot(b.x-p.x,b.y-p.y)<130)turn(p,b.x-p.x,b.y-p.y,[2.5,4,6][r.lv]*dt);
  else if(l)turn(p,mx,my,14*dt);
  p.x+=p.kx*dt;p.y+=p.ky*dt;p.kx*=Math.pow(.01,dt);p.ky*=Math.pow(.01,dt);
  for(const q of r.ps){
   const d=Math.hypot(p.x-q.x,p.y-q.y);
   if(q!==p&&!q.out&&d<PR*2&&d>0){const k=(PR*2-d)/2/d;p.x+=(p.x-q.x)*k;p.y+=(p.y-q.y)*k}
  }
  walls(p,PR,false);
 }
 if(r.state!=='play')return;
 b.x+=b.vx*dt;b.y+=b.vy*dt;b.vz-=500*dt;b.z+=b.vz*dt;
 if(b.z<0){b.z=0;b.vz=b.vz<-40?-b.vz*.55:0}
 const fr=Math.pow(.72,dt);b.vx*=fr;b.vy*=fr;
 if(r.ps.every(p=>p.out||p.lock)){
  const v=Math.hypot(b.vx,b.vy),a=v>1?Math.atan2(b.vy,b.vx):Math.atan2(b.y-C,b.x-C),s=Math.max(v,Math.min(340,v+500*dt));
  b.vx=Math.cos(a)*s;b.vy=Math.sin(a)*s;
 }
 if(walls(b,BR,true)){r.last=null;r.clear=true;r.ps.forEach(p=>p.lock=false)}
 for(const p of r.ps){
  if(p.out||r.state!=='play')continue;
  const x=b.x-p.x,y=b.y-p.y,d=Math.hypot(x,y)||1;
  if(p===r.last&&!r.clear){if(d>PR+BR+6)r.clear=true;continue}
  if(d>=PR+BR)continue;
  const sp=Math.hypot(b.vx,b.vy);
  b.x=p.x+x/d*(PR+BR);b.y=p.y+y/d*(PR+BR);
  const mate=p.team>=0&&p.team===r.side&&p!==r.last;
  const safe=mate||x*p.dx+y*p.dy>=.4*d;
  const k=sp>35?Math.max(90,sp*.35):30;b.vx=x/d*k;b.vy=y/d*k;
  if(sp<=35)continue;
  const atk=r.last;r.last=null;r.clear=true;
  if(!safe){if(atk&&atk!==p)atk.atk=(atk.atk||0)+1;eliminate(r,p,'다리에 맞았어요')}
  else if(!mate){p.lock=true;p.kx=-x/d*320;p.ky=-y/d*320}
 }
}
function leave(u){
 const r=u.room;if(!r)return;
 const p=r.ps.find(q=>q.u===u);if(p){eliminate(r,p,'접속 끊김');p.out=true}
 r.users.delete(u);u.room=null;
 if(!r.users.size)return rooms.delete(r.code);
 if(r.owner===u){r.owner=players(r)[0]||[...r.users][0];tell(r.owner,{t:'boss'})}
 info(r);
}
function newRoom(srv){
 let code;do code=String(1000+Math.floor(Math.random()*9000));while(rooms.has(code));
 const r={srv,code,users:new Set(),owner:null,mode:0,total:0,lv:1,state:'lobby',ps:[],ball:{x:C,y:C,z:0},PR:16,msg:'',result:'',time:0};
 rooms.set(code,r);return r;
}
let nextId=1;
wss.on('connection',ws=>{
 const u={ws,id:nextId++,name:'',team:-1,keys:{},ch:null,swing:null,room:null,teacher:false,srv:null,staff:false};
 const err=m=>tell(u,{t:'err',m});
 ws.on('message',raw=>{
  let m;try{m=JSON.parse(raw)}catch{return}
  if(!m)return;
  let r=u.room;
  if(m.t==='server'){
   if(u.srv)return;
   let c=String(m.code||'').trim().slice(0,8);const staff=!!m.teacher;
   if(m.create&&!staff)return err('서버는 교사용에서만 만들 수 있어요.');
   if(m.create&&!c)do c=String(1000+Math.floor(Math.random()*9000));while(servers.has(c));
   if(!c)return err('서버 코드를 써 주세요.');
   let sv=servers.get(c);
   if(m.create){if(sv)return err('이미 있는 서버 코드예요. 다른 코드를 써 주세요.');servers.set(c,sv={code:c,rank:Object.create(null)})}
   else if(!sv)return err(staff?'그런 서버가 없어요. "새 서버 만들기"를 눌러 주세요.':'그런 서버 코드가 없어요. 선생님께 코드를 다시 물어보세요.');
   if(staff&&!Object.keys(sv.rank).length&&Array.isArray(m.backup))
    for(const e of m.backup.slice(0,300)){if(!Array.isArray(e))continue;const [n,...v]=e;if((v.length===3||v.length===4)&&v.every(Number.isFinite))sv.rank[String(n).slice(0,6)]=[v[0],v[1],v[2],v[3]||0]}
   if(staff)save();
   u.srv=sv;u.staff=staff;return tell(u,{t:'srv',code:c,created:!!m.create,teacher:staff,rank:top(sv)});
  }
  if(m.t==='make'||m.t==='join'||m.t==='teacher'){
   const teacher=u.staff;
   if(!u.srv)return err('서버 코드를 먼저 입력하세요.');
   if((m.t==='teacher')!==teacher)return;
   const name=String(m.name||'').trim().slice(0,6);
   if(!teacher&&!name)return err('이름을 써 주세요.');
   const code=String(m.code||'');
   const next=m.t==='make'||(teacher&&!code)?null:rooms.get(code);
   if(next===undefined)return err('그런 방 코드가 없어요.');
   if(next&&next.srv!==u.srv)return err('그런 방 코드가 없어요.');
   if(!teacher&&next&&players(next).length>=26)return err('방이 꽉 찼어요.');
   if(!teacher&&next&&players(next).some(q=>q!==u&&q.name===name))return err('같은 이름이 있어요.');
   leave(u);r=next||newRoom(u.srv);
   Object.assign(u,{room:r,teacher,name:teacher?'교사':name,team:-1});
   r.users.add(u);if(!r.owner)r.owner=u;
   tell(u,{t:'in',id:u.id,code:r.code,boss:r.owner===u,teacher});
   if(m.cpu&&!next)r.total=4;
   return info(r);
  }
  if(!r)return;
  if(m.t==='leave'){leave(u);return tell(u,{t:'out',rank:top(u.srv)})}
  if(m.t==='key'&&['u','d','l','r'].includes(m.k))u.keys[m.k]=!!m.d;
  if(m.t==='hit'){
   if(m.d)u.ch=0;else if(u.ch!==null){u.swing={t:.3,pow:Math.min(u.ch/.4,1)};u.ch=null}
  }
  const idle=r.state==='lobby'||r.state==='over';
  if(m.t==='team'&&idle){u.team=m.v?1:0;info(r)}
  if(r.owner!==u&&!u.teacher)return;
  if(m.t==='assign'&&idle){const q=players(r).find(q=>q.id===m.id);if(q){q.team=q.team===0?1:0;info(r)}}
  if(m.t==='mode'&&idle){r.mode=(r.mode+1)%3;info(r)}
  if(m.t==='total'&&idle){r.total=Math.max(0,Math.min(26,r.total+(m.s>0?1:-1)));info(r)}
  if(m.t==='level'&&idle){r.lv=(r.lv+1)%3;info(r)}
  if(m.t==='start'&&idle)start(r);
  if(m.t==='lobby'){r.state='lobby';r.ps=[];r.msg=r.result='';r.ball={x:C,y:C,z:0}}
 });
 ws.on('close',()=>leave(u));
});
let tick=0;
setInterval(()=>{
 tick++;
 rooms.forEach(r=>{
  if(r.state==='count'||r.state==='play')update(r,1/60);
  if(tick%2)return;
  all(r,{t:'s',s:r.state,time:r.time,msg:r.msg,result:r.result,PR:r.PR,b:[r.ball.x,r.ball.y,r.ball.z].map(Math.round),
   p:r.ps.filter(p=>!p.out).map(p=>[p.id,p.name,Math.round(p.x),Math.round(p.y),+p.dx.toFixed(2),+p.dy.toFixed(2),p.u&&p.u.ch!==null?+p.u.ch.toFixed(1):-1,p.lock?1:0,p.team])});
 });
},1000/60);
server.listen(PORT,()=>console.log('http://localhost:'+PORT));
