import {seed,toggle,route,winner,rows,cols,rotateBoard,reverseOwners,mirrorColumn} from './logic.mjs?v6';
import {chooseMove,chooseInlet,key,levels} from './cpu.mjs?v8';
import {setAudio,oneShot,rolling,adjust,stop,stopAll} from './sound.mjs';
const $=s=>document.querySelector(s), colors=['','#a12a41','#2c54a7','#7a745f'], names=['','赤','青'];
const DRAW=3;
const normalX=[70,175,279,383,487], normalY=[203,247,291,335,379,423];
let X,Y,top,bottom;
const startNode=$('#holes'),rungNode=$('#rungs'),traces=$('#traces'),ballLayer=$('#balls'),status=$('#status'),badge=$('#badge'),boardEl=$('#board'),flipButton=$('#flip');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let first,starts,board,owns,turn,completed,busy,flipped,stock,run=0,muted=true;
let online=null, onlineBusy=false, onlinePoll=null, onlineError='', onlineEpoch=0, waitingPractice='', pendingRoom=null, arrivalNoticeUntil=0;
let cpuTimer, mode='local', human=1, difficulty='normal', recent=new Map();
X=normalX;Y=normalY;top=156;bottom=538;
const pos=(el,x,y)=>{el.style.left=x/5.6+'%';el.style.top=y/6.5+'%';return el};
const make=(tag,cl,parent)=>{const e=document.createElement(tag);e.className=cl;parent.append(e);return e};
function contact(name,rate,pan=0){if(!muted)oneShot(name,rate,pan)}
const holes=X.map((x,c)=>{const e=pos(make('button','hole',startNode),x,top);e.type='button';e.setAttribute('aria-label','上の穴 '+(c+1));e.onclick=()=>pick(c);return e});
const rungButtons=Y.map((y,r)=>Array.from({length:cols-1},(_,c)=>{const e=pos(make('button','rung',rungNode),(X[c]+X[c+1])/2,y);e.type='button';e.onclick=()=>move(r,c);return e}));
// One model for the complete frame. Canvas layers are never detached, hidden,
// or moved individually during a drop or rotation.
const traceContext=traces.getContext('2d'), ballContext=ballLayer.getContext('2d');
const sprites=[null,...['red','blue'].map(c=>{const image=new Image();image.src=c+'.webp';return image})];
let lastScene={settled:[],moving:[],paths:[]};
function drawScene(scene=lastScene){
 lastScene=scene;
 for(const [canvas,ctx] of [[traces,traceContext],[ballLayer,ballContext]]){
  // Use a fixed 2x logical resolution so the layer remains stable through rotation.
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.setTransform(canvas.width/560,0,0,canvas.height/650,0,0);
 }
 traceContext.globalAlpha=.64;traceContext.lineWidth=5;
 traceContext.lineCap='round';traceContext.lineJoin='round';
 for(const {color,points} of scene.paths){
  if(points.length<2)continue;
  traceContext.beginPath();traceContext.moveTo(...points[0]);
  for(const xy of points.slice(1))traceContext.lineTo(...xy);
  traceContext.strokeStyle=colors[color];traceContext.stroke();
 }
 function ball({color,x,y,opacity=1}){
  const img=sprites[color];if(!img)return;
  // Fallback is only visible until the local sprite has decoded.
  ballContext.save();ballContext.globalAlpha=opacity;ballContext.shadowColor='#33200b80';ballContext.shadowOffsetX=1;
  ballContext.shadowOffsetY=3;ballContext.shadowBlur=2;
  if(img.complete&&img.naturalWidth)ballContext.drawImage(img,x-23.1,y-23.1,46.2,46.2);
  else{ballContext.fillStyle=colors[color];ballContext.beginPath();ballContext.arc(x,y,22,0,Math.PI*2);ballContext.fill()}
  ballContext.restore();
 }
 scene.settled.forEach(ball);(scene.ghosts||[]).forEach(ball);scene.moving.forEach(ball);
}
sprites.slice(1).forEach(img=>img.addEventListener('load',()=>drawScene()));
const settledBalls=()=>owns.flatMap((color,i)=>color?[{color,x:X[i],y:bottom}]:[]);
const startBalls=()=>starts.flatMap((start,i)=>start==null?[]:[{color:i+1,x:X[start],y:top}]);
function paintIdle(){drawScene({settled:settledBalls(),moving:completed?[]:startBalls(),paths:[]})}
function captions(t){status.textContent=t}
function orient(){
 X=flipped?[...normalX].reverse().map(x=>560-x):normalX;
 Y=flipped?[...normalY].reverse().map(y=>650-y):normalY;
 top=flipped?112:156;bottom=flipped?494:538;
 boardEl.toggleAttribute('data-reversed',flipped);
 holes.forEach((e,i)=>pos(e,X[i],top));
 rungButtons.forEach((row,r)=>row.forEach((e,c)=>pos(e,(X[c]+X[c+1])/2,Y[r])));
}
const selected=()=>starts.filter(Number.isInteger).length;
const choosing=()=>starts[first-1]==null?first:3-first;
const cpuColor=()=>mode==='cpu'?3-human:0;
const cpuAct=()=>Boolean(first&&!busy&&!completed&&!(waitingPractice&&onlineBusy)&&cpuColor()===(selected()<2?choosing():turn));
const position=()=>({board,owns,starts,turn,stock});
function queueCPU(){
 clearTimeout(cpuTimer);
 if(!cpuAct()||pendingRoom)return;
 const ticket=run;
 cpuTimer=setTimeout(()=>{
  if(ticket!==run||!cpuAct())return;
  if(selected()<2){pick(chooseInlet(board,starts,choosing(),difficulty),true);return}
  const m=chooseMove(position(),recent,difficulty);
  if(m?.flip)flip(true);else if(m)move(m.r,m.c,true);
 },selected()<2?390:520);
}
const remoteAct=()=>Boolean(pendingRoom||waitingPractice&&onlineBusy)||mode==='online'&&(!online?.joined||online?.closed||onlineBusy||online.state?.completed||online.side!==(selected()<2?choosing():turn));
function canFlip(){return !busy&&!completed&&selected()===2&&(waitingPractice==='free'||stock[turn])}
function paint(){
 [1,2].forEach((c,i)=>{
  $(['#red-score','#blue-score'][i]).textContent=owns.filter(x=>x===c).length;
 });
 if(!busy)paintIdle();
 $('#starter').hidden=Boolean(first)||mode==='online'||Boolean(waitingPractice);
 $('#online-hud').hidden=!online;
 if(online)paintOnline();
 const active=!busy&&first&&!completed?(selected()<2?choosing():turn):0;
 boardEl.style.setProperty('--active-paint',colors[active]||'#fcf0d7');
 for(const e of document.querySelectorAll('.score'))e.toggleAttribute('data-active',Number(e.dataset.side)===active);
 $('#next').disabled=waitingPractice==='free'?busy||Boolean(pendingRoom):!completed||Boolean(pendingRoom)||mode==='online'&&(!online?.joined||online?.closed||onlineBusy||online.state.ready[online.side]);
 $('#next').toggleAttribute('data-practice-reset',waitingPractice==='free');
 const nextLabel=waitingPractice==='free'?'練習盤を初期化':mode==='online'&&online?.state?.seriesWinner?'次の三番勝負':'次の試合';$('#next').setAttribute('aria-label',nextLabel);$('#next').title=nextLabel;
 holes.forEach((e,i)=>{e.disabled=!first||busy||cpuAct()||remoteAct()||(waitingPractice!=='free'&&selected()===2)||starts.includes(i)});
 rungButtons.forEach((row,r)=>row.forEach((e,c)=>{
  const placed=board[r]===c; e.toggleAttribute('data-placed',placed);
  e.disabled=busy||cpuAct()||remoteAct()||completed>0||selected()<2||(!placed&&board[r]>=0);
  e.setAttribute('aria-label',(r+1)+'段目、左から'+(c+1)+'番目の横棒を'+(placed?'外す':'置く'));
 }));
 flipButton.disabled=!canFlip()||cpuAct()||remoteAct();
 flipButton.style.setProperty('--turn-paint',colors[turn]);
 flipButton.setAttribute('aria-label',(!first||stock[turn])?'盤を反転':'反転済み');
 flipButton.toggleAttribute('data-used',Boolean(first&&!stock[turn]&&waitingPractice!=='free'));
 flipButton.title=(!first||stock[turn])?'棒を動かす代わりに板を返す':'この色は反転を使いました';
 badge.hidden=!completed;badge.toggleAttribute('data-draw',completed===DRAW);if(completed)badge.style.setProperty('--paint',colors[completed]);
}
function reset(nextFirst=0){
 ++run;clearTimeout(cpuTimer);recent=new Map();stopAll();boardEl.style.transform='';busy=false;starts=[null,null];board=seed();owns=Array(cols).fill(0);first=0;turn=0;completed=0;
 flipped=false;stock=[false,true,true];orient();paint();captions('先攻を選ぶ');
 if(nextFirst)setFirst(nextFirst);
}
function setFirst(c){
 if(first||busy)return;
 first=turn=c;paint();captions(names[c]+'の球を置く穴を選ぶ');queueCPU();
}
function pick(c,automated=false){
 if(pendingRoom)return;
 if(waitingPractice==='free'&&!busy&&!starts.includes(c)){starts[turn-1]=c;contact('well',.96,(X[c]-280)/350);roll(false);return}
 if(mode==='online'&&!automated){submitOnline({type:'pick',c});return}
 if(!first||(cpuAct()&&!automated)||busy||selected()===2||starts.includes(c))return;
 starts[choosing()-1]=c;contact('well',.96,(X[c]-280)/350);
 if(selected()===2){paint();roll(true)}else{paint();captions(names[choosing()]+'の球を置く穴を選ぶ');queueCPU()}
}
function move(r,c,automated=false){
 if(pendingRoom)return;
 if(mode==='online'&&!automated){submitOnline({type:'move',r,c});return}
 if((cpuAct()&&!automated)||busy||completed||selected()<2)return;
 const next=toggle(board,r,c);if(!next)return;
 board=next;contact('wood',1.04,(X[c]-230)/350);roll(false);
}
function trajectory(start){
 const {end,hops}=route(board,start);
 const points=[[X[start],top],...hops.flatMap(([r,a,b])=>[[X[a],Y[r]],[X[b],Y[r]]]),[X[end],bottom]];
 const seg=points.slice(1).map(([x,y],i)=>{const [px,py]=points[i],len=Math.hypot(x-px,y-py),side=y===py;return {x,y,px,py,side,len,ms:side?205:len*(i===0?1.75:1.37)}});
 return {end,points,seg,time:seg.reduce((a,s)=>a+s.ms,0)};
}
const ease=t=>t*t*(3-2*t);
function motionAt(plan,u){
 const p=[plan.points[0]];
 let t=Math.max(0,u);
 for(const s of plan.seg){
  const v=Math.min(1,t/s.ms),q=s.side?ease(v):v*(.61+.39*v);
  p.push([s.px+(s.x-s.px)*q,s.py+(s.y-s.py)*q]);if(v<1)break;t-=s.ms;
 }
 const [x,y]=p.at(-1),at=plan.seg[Math.min(p.length-2,plan.seg.length-1)];
 return {points:p,side:at?.side??false,x,y,v:at?.side ? .50 : .59+.41*Math.min(1,t/(at?.ms||1))};
}
// A single render pass per animation frame; only the animation model determines
// whether each ball is moving or settled. No score repaint can revive a landed ball.
function flip(automated=false){
 if(pendingRoom)return;
 if(mode==='online'&&!automated){submitOnline({type:'flip'});return}
 if(!canFlip()||(cpuAct()&&!automated))return;
 const tick=++run,old=[...owns];busy=true;if(waitingPractice!=='free')stock[turn]=false;
 paint();captions('');contact('wood',.76);
 drawScene({settled:settledBalls(),moving:[],paths:[]});
 const angle=flipped?-1:1,begin=performance.now();
 function beginMigration(){
  if(run!==tick)return;
  flipped=!flipped;board=rotateBoard(board);starts=starts.map(mirrorColumn);orient();
  // Keep the visible rungs synchronized before drawing the migration frame.
  paint();boardEl.style.transform='';
  const rotating=[...old].reverse(),next=reverseOwners(board,rotating);
  const migrating=rotating.flatMap((color,i)=>color?[{color,plan:trajectory(i),done:false,voice:null}]:[]);
  const when=performance.now(),markers=startBalls().map(b=>({...b,opacity:.26}));
  function materialize(paths){
   // The launcher positions stay visibly marked as the migrated territory settles.
   // Turn those same marks into solid balls before the normal roll begins.
   if(reduced.matches){roll(false);return}
   const from=performance.now();
   function reveal(now){
    if(run!==tick)return;
    const q=Math.min(1,(now-from)/220),opacity=.26+.74*ease(q);
    drawScene({settled:settledBalls(),moving:[],paths,ghosts:markers.map(b=>({...b,opacity}))});
    if(q===1)roll(false);else requestAnimationFrame(reveal);
   }
   reveal(from);
  }
  function frame(now){
   if(run!==tick)return;
   let done=true;
   const moving=[],paths=[];
   migrating.forEach((m,i)=>{
    const p=m.plan,t=reduced.matches?p.time:Math.max(0,now-when-i*82);
    const motion=motionAt(p,Math.min(t,p.time));
    moving.push({color:m.color,x:motion.x,y:motion.y});paths.push({color:m.color,points:motion.points});
    if(!m.done){
     if(!muted&&i<2&&t>0&&t<p.time&&!reduced.matches){
      m.voice??=rolling();if(m.voice)adjust(m.voice,.22*Math.min(1,t/110,(p.time-t)/96)*motion.v,.84+.24*motion.v,(motion.x-280)/380);
     }
     if(t>=p.time){m.done=true;stop(m.voice);m.voice=null;contact('well',.85+i*.077,(X[p.end]-280)/355)}
    }
    if(!reduced.matches&&t<p.time+280)done=false;
   });
   drawScene({settled:[],moving,paths,ghosts:markers});
   if(done){
    migrating.forEach(m=>stop(m.voice));owns=next;paint();materialize(paths);
   }else requestAnimationFrame(frame);
  }
  // Establish the mirrored starting scene in the same frame that resets transform.
  frame(when);
 }
 if(reduced.matches){beginMigration();return}
 function rotate(now){
  if(run!==tick)return;
  const t=Math.min(1,(now-begin)/500),q=ease(t);
  if(t===1){beginMigration();return}
  // A rigid half-turn. Never scale, squeeze, or bounce the board.
  boardEl.style.transform='rotate('+angle*180*q+'deg)';
  requestAnimationFrame(rotate);
 }
 requestAnimationFrame(rotate);
}
function roll(initial){
 busy=true;paint();captions('');
 const tick=++run,plans=starts.map(trajectory),when=performance.now(),hitDone=[false,false],voices=[null,null];
 function frame(now){
  if(run!==tick)return;
  let done=true;
  const moving=[],paths=[];
  plans.forEach((p,i)=>{
   const c=i+1,delay=reduced.matches?0:130*i,t=reduced.matches?p.time:Math.max(0,now-when-delay);
   const motion=motionAt(p,Math.min(t,p.time));
   paths.push({color:c,points:motion.points});
   if(!reduced.matches&&!muted&&t>0&&t<p.time){
    voices[i]??=rolling();
    if(voices[i])adjust(voices[i],.33*Math.min(1,t/140,(p.time-t)/105)*motion.v,.84+.24*motion.v,(motion.x-280)/380);
   }else if(voices[i]){stop(voices[i]);voices[i]=null}
   if(t>=p.time&&!hitDone[i]){
    hitDone[i]=true;owns[p.end]=c;paint();contact('well',.93+i*.12,(X[p.end]-280)/355);
   }
   if(!hitDone[i])moving.push({color:c,x:motion.x,y:motion.y});
   if(t<p.time+245&&!reduced.matches)done=false;
  });
  drawScene({settled:settledBalls(),moving,paths});
  if(!done){requestAnimationFrame(frame);return}
  voices.forEach(stop);
  completed=waitingPractice==='free'?0:winner(owns);if(!initial)turn=3-turn;
  // Count only resolved game positions. The turn, both inlet coordinates,
  // owners, every rung and remaining flips must all match.
  if(!completed&&waitingPractice!=='free'){const k=key(position()),count=(recent.get(k)||0)+1;recent.set(k,count);if(count>=3)completed=DRAW}
  busy=false;paint();
  // Keep the latest route until the next move, just as in the original game.
  drawScene({settled:settledBalls(),moving:completed?[]:startBalls(),paths});
  if(completed){recordResult();captions(completed===DRAW?'引き分け':names[completed]+'の勝ち')}
  else {captions(names[turn]+'の番');queueCPU()}
  if(pendingRoom){const data=pendingRoom;pendingRoom=null;acceptRoom(data,true)}
 }
 frame(when);
}
// Migrate existing records without deleting or overwriting the legacy data.
const storeKey='amidama.series.v2', legacyStoreKey='amidama.series.v1';
const menu=$('#menu-panel');
const wins=$('#history-list');
let series=[];
function normalizeRecord(m){
 if(!m||![1,2].includes(m.first)||!Number.isInteger(m.red)||m.red<0||m.red>5)return null;
 const blue=m.blue??(5-m.red),result=m.result??(m.red>=3?1:2);
 if(!Number.isInteger(blue)||blue<0||blue>5||m.red+blue>5||![1,2,DRAW].includes(result))return null;
 if(result!==DRAW&&(m.red+blue!==5||result!==(m.red>=3?1:2)))return null;
 return {red:m.red,blue,result,first:m.first,cpu:m.cpu===1||m.cpu===2?m.cpu:0};
}
try{
 const current=localStorage.getItem(storeKey),legacy=current===null?localStorage.getItem(legacyStoreKey):null;
 const saved=JSON.parse(current??legacy??'[]');
 if(Array.isArray(saved))series=saved.map(normalizeRecord).filter(Boolean);
 if(current===null&&legacy!==null)saveSeries();
}catch{}
function saveSeries(){try{localStorage.setItem(storeKey,JSON.stringify(series))}catch{}}
function renderSeries(){
 const red=series.filter(m=>m.result===1).length;
 const blue=series.filter(m=>m.result===2).length;
 const draws=series.filter(m=>m.result===DRAW).length;
 $('#red-wins').textContent=red;
 $('#blue-wins').textContent=blue;
 $('#draw-wins').textContent=draws;$('#draw-summary').hidden=!draws;
 $('#series-score').setAttribute('aria-label','赤 '+red+'勝 青 '+blue+'勝');
 $('#draw-summary').setAttribute('aria-label','引き分け '+draws+'回');
 const fragment=document.createDocumentFragment();
 series.forEach((m,i)=>{
  const e=make('li','result-row',fragment);
  const meta=make('span','match-meta',e);
  const no=make('span','match-no',meta);no.textContent=String(i+1).padStart(2,'0');
  if(m.cpu===1||m.cpu===2)make('small','history-cpu',meta).textContent='CPU';
  const result=make('span','match-score',e);result.textContent=m.red+' - '+m.blue;
  const chip=make('i',m.result===DRAW?'draw':m.result===1?'red':'blue',e);
  chip.setAttribute('aria-label',m.result===DRAW?'引き分け':names[m.result]+'の勝ち');
 });
 wins.replaceChildren(fragment);
}
function recordResult(){
 if(waitingPractice)return;
 if(mode==='online'){try{const k='amidama.online.result.'+online.code+'.'+online.token.slice(0,12)+'.'+online.state.match;if(localStorage.getItem(k))return;localStorage.setItem(k,'1')}catch{}}
 series.push({red:owns.filter(c=>c===1).length,blue:owns.filter(c=>c===2).length,result:completed,first,cpu:cpuColor()});saveSeries();renderSeries();
}
$('#sound').onclick=e=>{
 muted=!muted;e.currentTarget.setAttribute('aria-pressed',!muted);
 const label=muted?'音をオン':'音をオフ';
 e.currentTarget.setAttribute('aria-label',label);e.currentTarget.title=label;
 setAudio(!muted)
};
flipButton.onclick=()=>flip();
const preferencesKey='amidama.preferences.v1';
try{const p=JSON.parse(localStorage.getItem(preferencesKey)||'null');if(p){mode=p.mode==='cpu'?'cpu':'local';human=p.human===2?2:1;difficulty=levels.includes(p.difficulty)?p.difficulty:'normal'}}catch{}
function syncMode(){
 try{localStorage.setItem(preferencesKey,JSON.stringify({mode,human,difficulty}))}catch{}
 $('#mode-local').setAttribute('aria-pressed',mode==='local');
 $('#mode-cpu').setAttribute('aria-pressed',mode==='cpu');
 $('#human-color').hidden=mode!=='cpu';
 $('#cpu-level').hidden=mode!=='cpu';
 for(const level of levels)$('#cpu-'+level).setAttribute('aria-pressed',level===difficulty);
 $('#human-red').setAttribute('aria-pressed',human===1);
 $('#human-blue').setAttribute('aria-pressed',human===2);
}
$('#mode-local').onclick=()=>{mode='local';syncMode()};
$('#mode-cpu').onclick=()=>{mode='cpu';syncMode()};
$('#mode-online').onclick=()=>{openRoom()};
$('#human-red').onclick=()=>{human=1;syncMode()};
$('#human-blue').onclick=()=>{human=2;syncMode()};
for(const level of levels)$('#cpu-'+level).onclick=()=>{difficulty=level;syncMode()};
$('#first-red').onclick=()=>setFirst(1);
$('#first-blue').onclick=()=>setFirst(2);
$('#next').onclick=()=>{if(waitingPractice==='free'){startPractice('free');return}if(mode==='online'){submitOnline({type:'next'});return}if(completed&&!busy)reset(3-first)};
$('#match-settings').onclick=()=>{if(completed&&!busy){menu.close();reset()}};
$('#menu').onclick=()=>{renderSeries();$('#match-settings').hidden=!!online||!completed||busy;$('#restart').hidden=!!online;$('#menu-leave-room').hidden=!online;$('#menu-leave-room').disabled=onlineBusy;$('#reset-confirm').hidden=true;menu.showModal()};
function resetSeries(){
 series=[];saveSeries();renderSeries();menu.close();reset();
}
$('#restart').onclick=()=>{
 if(series.length){$('#reset-confirm').hidden=false;$('#cancel-reset').focus()}else resetSeries();
};
$('#cancel-reset').onclick=()=>{$('#reset-confirm').hidden=true;$('#restart').focus()};
$('#commit-reset').onclick=resetSeries;
syncMode();reset();renderSeries();
const roomPanel=$('#room-panel'), roomKey='amidama.online.room.v1';
function roomMessage(t){$('#room-error').textContent=t||''}
function restoreRoom(){
 try{const saved=JSON.parse(localStorage.getItem(roomKey)||'null');if(saved&&/^\d{5}$/.test(saved.code)&&typeof saved.token==='string'){online={...saved,version:-1,joined:false};mode='online';paint();openRoom();pollOnline();startPolling();}}catch{}
}
function rememberRoom(){try{if(online)localStorage.setItem(roomKey,JSON.stringify({code:online.code,token:online.token,side:online.side}));else localStorage.removeItem(roomKey)}catch{}}
function paintOnline(){
 const o=online;if(!o)return;
 const best=o.state?.seriesMode==='best3',sw=o.state?.seriesWins||[0,0,0];
 $('#room-label').textContent=o.code+'  /  '+names[o.side]+(best?'  '+sw[1]+'-'+sw[2]:'');
 let label=o.closed?'対戦終了':!o.joined?'相手を待っています':busy||onlineBusy?'同期中':completed?(o.state?.ready[o.side]?'相手を待っています':'次の試合'):(selected()<2?choosing():turn)===o.side?'あなたの番':'相手の番';
 if(waitingPractice)label=pendingRoom?'相手が入室しました':waitingPractice==='cpu'?'CPU対戦中・入室待ち':'自由練習中・入室待ち';
 if(o.state?.seriesWinner&&!waitingPractice)label=names[o.state.seriesWinner]+'の優勝'+(o.state.ready[o.side]?'・待機中':'');
 if(o.joined&&!o.closed&&!waitingPractice&&performance.now()<arrivalNoticeUntil)label='相手が入室しました';
 if(onlineError)label=onlineError;
 $('#online-turn').textContent=label;
 $('#room-number').textContent=o.code;
 $('#room-seat').textContent='あなたは'+names[o.side]+(best?'・三番勝負':'');
 $('#room-series').hidden=!best;$('#room-series').textContent=best?'三番勝負　赤 '+sw[1]+' - '+sw[2]+' 青':'';
 $('#waiting-actions').hidden=o.joined||o.closed||Boolean(pendingRoom)||!o.state;
 $('#room-state').textContent=label;
 $('#room-setup').hidden=true;$('#room-wait').hidden=false;
 $('#return-game').hidden=!o.joined||o.closed;$('#leave-room').disabled=onlineBusy;$('#menu-leave-room').disabled=onlineBusy;
}
function openRoom(){
 $('#room-setup').hidden=!!online;$('#room-wait').hidden=!online;
 roomMessage('');if(online)paintOnline();
 if(!roomPanel.open)roomPanel.showModal();
}
function startPractice(kind){
 if(!online||online.joined||online.closed||pendingRoom||!online.state||onlineBusy)return;
 waitingPractice=kind;mode=kind==='cpu'?'cpu':'local';roomPanel.close();
 reset(kind==='cpu'?human:1);
 if(kind==='free'){starts=[0,4];owns=Array(cols).fill(0);paint();captions('自由練習')}
}
$('#practice-cpu').onclick=()=>startPractice('cpu');
$('#practice-free').onclick=()=>startPractice('free');
$('#room-info').onclick=openRoom;
$('#room-close').onclick=()=>roomPanel.close();
$('#return-game').onclick=()=>roomPanel.close();
$('#copy-room').onclick=async()=>{if(!online)return;try{await navigator.clipboard.writeText(online.code);roomMessage('コピーしました')}catch{roomMessage('番号を長押ししてコピーしてください')}};
async function callRoom(path,data){
 const roomApi=location.hostname==='winky-biscuit-planet.github.io'?'https://amidama-online.nooooonchan.chatgpt.site/api/':'/api/';
 const res=await fetch(roomApi+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
 let j;try{j=await res.json()}catch{throw new Error('通信に失敗しました')}
 if(!res.ok){const e=new Error(j.error||'通信エラー');e.status=res.status;throw e}
 return j;
}
function applySnapshot(s){
 ++run;clearTimeout(cpuTimer);stopAll();boardEl.style.transform='';busy=false;
 first=s.first;turn=s.turn;starts=[...s.starts];board=[...s.board];owns=[...s.owns];completed=s.completed;stock=[...s.stock];flipped=s.flipped;recent=new Map(Object.entries(s.recent));orient();paint();captions(completed?(completed===DRAW?'引き分け':names[completed]+'の勝ち'):names[selected()<2?choosing():turn]+'の番');if(completed)recordResult();
}
function acceptRoom(data,force=false){
 if(!online||data.code!==online.code||data.version<online.version)return;
 if(data.version===online.version&&!force){if(onlineError){onlineError='';paint()}return;}
 if(waitingPractice&&!data.joined&&!data.closed&&!force){online={...data,token:online.token};onlineError='';paint();return}
 if(waitingPractice&&data.joined&&!data.closed&&busy&&!force){pendingRoom=data;clearTimeout(cpuTimer);paint();return;}
 if(busy&&!force)return;
 const prev=online;const wasPractice=Boolean(waitingPractice);
 if(wasPractice&&(data.joined||data.closed)){waitingPractice='';pendingRoom=null;mode='online';if(menu.open)menu.close();}const shouldAnimate=!force&&!busy&&data.joined&&prev.joined&&!data.closed&&data.version===prev.version+1&&data.state.match===prev.state?.match&&['pick','move','flip'].includes(data.last?.type);
 online={...data,token:prev.token};onlineError='';rememberRoom();
 if(data.joined&&!prev.joined&&!data.closed){arrivalNoticeUntil=performance.now()+1800;setTimeout(()=>{if(online&&online.joined)paint()},1850);}
 if(shouldAnimate){const a=data.last;if(a.type==='pick')pick(a.c,true);else if(a.type==='move')move(a.r,a.c,true);else flip(true)}
 else applySnapshot(data.state);
 if(data.joined&&!prev.joined&&!data.closed&&roomPanel.open)roomPanel.close();
 paint();
}
function startPolling(){clearInterval(onlinePoll);onlinePoll=setInterval(pollOnline,1300)}
let polling=false;
async function pollOnline(){
 if(!online||polling||(!waitingPractice&&busy)||pendingRoom||onlineBusy||online.closed)return;
 const epoch=onlineEpoch;polling=true;
 try{const r=await callRoom('state',{code:online.code,token:online.token});if(epoch===onlineEpoch&&online&&!onlineBusy)acceptRoom(r)}
 catch(e){if(epoch!==onlineEpoch||!online)return;if(e.status===404||e.status===403){onlineError='部屋の有効期限切れ';online.closed=true;paint();openRoom()}else{onlineError='再接続中…';paint()}}
 finally{polling=false}
}
async function enterRoom(path,code){
 if(onlineBusy||online)return;onlineBusy=true;roomMessage('通信中…');
 $('#create-room').disabled=true;$('#join-form button').disabled=true;
 try{const d=await callRoom(path,code?{code}:{seriesMode:document.querySelector('input[name=series-mode]:checked')?.value||'normal'});++onlineEpoch;online={code:d.code,token:d.token,side:d.side,version:-1,joined:false};mode='online';acceptRoom(d,true);roomMessage('');if(!d.joined)openRoom();else roomPanel.close();startPolling()}
 catch(e){roomMessage(e.message)}finally{onlineBusy=false;$('#create-room').disabled=false;$('#join-form button').disabled=false;paint()}
}
$('#create-room').onclick=()=>enterRoom('create');
$('#join-form').onsubmit=e=>{e.preventDefault();enterRoom('join',$('#join-code').value.trim())};
async function submitOnline(action){
 if(!online||!online.joined||online.closed||busy||onlineBusy)return;
 if(action.type!=='next'&&remoteAct())return;
 if(action.type==='next'&&(!completed||online.state.ready[online.side]))return;
 const epoch=onlineEpoch;onlineBusy=true;paint();
 try{const r=await callRoom('action',{code:online.code,token:online.token,version:online.version,action});if(epoch===onlineEpoch&&online){onlineBusy=false;acceptRoom(r)}}
 catch(e){if(epoch===onlineEpoch){onlineError=e.message;}}
 finally{if(epoch===onlineEpoch){onlineBusy=false;paint();pollOnline()}}
}
async function leaveRoom(){
 if(!online||onlineBusy)return;const old=online;if(!old.closed&&!confirm('部屋を出るとこの対戦は終了します。よろしいですか？'))return;
 onlineBusy=true;clearTimeout(cpuTimer);paint();try{if(!old.closed)await callRoom('leave',{code:old.code,token:old.token})}catch(e){onlineBusy=false;if(menu.open)menu.close();openRoom();roomMessage(e.message);paint();queueCPU();pollOnline();return}
 ++onlineEpoch;clearInterval(onlinePoll);online=null;onlineBusy=false;onlineError='';waitingPractice='';pendingRoom=null;arrivalNoticeUntil=0;rememberRoom();if(roomPanel.open)roomPanel.close();if(menu.open)menu.close();mode='local';syncMode();reset();
}
$('#leave-room').onclick=leaveRoom;$('#menu-leave-room').onclick=leaveRoom;
document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollOnline()});
window.addEventListener('online',pollOnline);
restoreRoom();
