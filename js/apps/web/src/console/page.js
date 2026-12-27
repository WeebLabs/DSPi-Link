/*
 * The console page: listen, EQ, outputs, effects, controls and presets for one
 * DSPi, phone first. It draws from `dev.state` and changes it through `dev`,
 * either a LiveDevice (live.js) or the SimDevice below, which the demo uses.
 *
 * Sections: 1 facts, 2 state, 3 simulated device, 4 filter maths, then
 * mountConsole() with 5 plumbing, 6 form pieces, 7 pages, 8 curves,
 * 9 actions and 10 events.
 */

/* ---------- 1. Board facts. This is DSPi_MainBoard_ESP32. ---------- */
const BOARD={name:'RP2354B main board',slots:[36,37,38,39],
  free:[5,6,9,10,16,17,18,19,20,21,22,23,26,27,30],adc:[44,45,46,47]};
/* A demo board's inputs: DSPi source number, name. A real one lists its own. */
const INPUTS=[[0,'USB'],[1,'S/PDIF'],[2,'Sendspin']];
const TYPES={pk:'Peak',ls:'Low shelf',hs:'High shelf',lp:'Low-pass',hp:'High-pass',no:'Notch',ls1:'Low shelf, gentle',hs1:'High shelf, gentle',lp1:'Low-pass, gentle',hp1:'High-pass, gentle',ap:'All-pass',ap1:'All-pass, gentle',lt:'Linkwitz transform'};
const GAINED=/^(pk|[lh]s1?)$/,HASQ=/^(pk|ls|hs|lp|hp|no|ap|lt)$/;
const FAM={off:'Off',lr:'Linkwitz-Riley',bw:'Butterworth',be:'Bessel'};
const ORD={lr:[2,4,6,8],bw:[1,2,3,4,5,6,7,8],be:[2,4,6,8]};
const ROLES=['Full range','Woofer','Midrange','Tweeter','Subwoofer','Unused'];
const PAIRS=[[16,17],[18,19],[20,21],[22,23],[26,27]];
const MAXB=10,MAXC=16,MAXM=8,MAXS=8,FS=48000;

/* ---------- 1b. Effects. Ranges and defaults are those of DSPi 1.1.7-beta4 (pages DYN and FX).
   A parameter is [key, label, 'n', min, max, step, unit, default] or [key, label, 's', options, default]
   or [key, label, 'b', default]. An optional last function says when to show it. ---------- */
const TUBES=[["12AX7",10,3,40,15],["5751",8,3,35,12],["12AT7",5,2,55,10],["12AY7",7,4,25,15],["12AU7",5,5,20,8],["6SN7",7,6,15,10],["6SL7",10,3,30,15],["6DJ8",3,2,60,5],["EF86",2,0,75,12],["6SJ7",3,1,65,15],["EL84",0,0,50,25],["EL34",0,0,60,30],["6L6",0,0,55,18],["6V6",0,0,35,30],["KT88",0,0,45,10],["300B",12,6,10,12]];
const FX={
 tone:{n:'Tone',d:'Bass, treble and tilt',m:'o',on:true,p:[['bass','Bass','n',-12,12,.5,'dB',0],['treble','Treble','n',-12,12,.5,'dB',0],['tilt','Tilt','n',-12,12,.5,'dB',0]]},
 loud:{n:'Loudness',d:'Fuller sound at low volume',m:'o',p:[['amt','Amount','n',0,200,1,'%',100],['ref','Reference level','n',40,100,1,'dB',87],['treb','Lift treble too','b',true]]},
 lev:{n:'Volume leveller',d:'Evens out quiet and loud',p:[['amt','Amount','n',0,100,1,'%',50],['speed','Speed','s',['Slow','Medium','Fast'],0],['max','Most it can add','n',0,35,.5,'dB',15],['gate','Ignore below','n',-96,0,1,'dB',-96],['look','Look ahead','b',true]]},
 sub:{n:'Subharmonic synth',d:'Adds notes an octave lower',m:'o',w:'Start low. This can push woofers and subwoofers very hard.',p:[['low','24 to 36 Hz','n',-30,12,.5,'dB',0],['high','36 to 56 Hz','n',-30,12,.5,'dB',0],['top','56 to 80 Hz','n',-30,12,.5,'dB',-30],['boost','Bass boost at 70 Hz','n',0,6,.5,'dB',0],['sel','React to','s',['Everything','Drums and hits','Held notes'],0],['depth','How selective','n',0,100,1,'%',100,f=>f.sel>0],['hold','Hold','n',50,400,5,'ms',150,f=>f.sel>0],['ceil','Ceiling','n',-40,0,1,'dB',0],['link','Same in left and right','b',true]]},
 psy:{n:'Psychoacoustic bass',d:'Bass illusion for small speakers',m:'o',p:[['cut','Cutoff','n',30,300,1,'Hz',80],['harm','Harmonics','n',-24,12,.5,'dB',0],['drive','Drive','n',0,18,.5,'dB',6],['char','Even to odd','n',0,100,1,'%',50],['orig','Original bass','n',-60,0,1,'dB',0]]},
 tube:{n:'Tube preamp',d:'Valve-style distortion',m:'o',p:[['type','Tube','s',['Custom',...TUBES.map(t=>t[0])],1],['drive','Drive','n',-30,24,.5,'dB',-12],['mix','Mix','n',0,100,1,'%',100],['trim','Output trim','n',-12,12,.5,'dB',0],['bias','Bias','n',-100,100,1,'%',10],['asym','Asymmetry','n',-12,12,.5,'dB',3],['hard','Hardness','n',0,100,1,'%',40],['sag','Supply sag','n',0,100,1,'%',15],['rect','Rectifier','s',["Solid state", "GZ34", "5U4", "5Y3"],1],['xf','Output transformer','b',true],['damp','Damping','n',1,20,.5,'',2,f=>f.xf],['res','Transformer resonance','n',30,150,1,'Hz',95,f=>f.xf]]},
 cross:{n:'Crossfeed',d:'Headphones only',m:'p',p:[['pre','Voicing','s',['Default','Chu Moy','Meier','Custom'],0],['f','Cutoff','n',500,2000,10,'Hz',700,f=>f.pre==3],['feed','Feed','n',0,15,.5,'dB',4.5,f=>f.pre==3],['itd','Delay between ears','b',true]]},
 spat:{n:'Stereo width',d:'Wider or narrower image',m:'p',p:[['mode','Mode','s',['Width','Crosstalk cancelling'],0],['w','Width','n',0,200,1,'%',125,f=>f.mode==0],['bw','Bass width','n',0,200,1,'%',150,f=>f.mode==0],['shelf','Bass below','n',100,1500,10,'Hz',700,f=>f.mode==0],['span','Speaker angle','n',5,30,1,'°',10,f=>f.mode==1],['att','Cancelling loss','n',2.5,20,.5,'dB',3,f=>f.mode==1],['mid','Centre amount','n',0,100,1,'%',100,f=>f.mode==1],['trim','Trim','n',-12,0,.5,'dB',0]]},
 up:{n:'Upmixer',d:'Centre and surround from stereo',p:[['str','Strength','n',0,100,1,'%',100],['cm','Centre','s',['Passive','Adaptive','Off'],1],['cw','Centre width','n',0,100,1,'%',25,f=>f.cm!=2],['pres','Voice presence','n',-12,12,.5,'dB',0,f=>f.cm!=2],['sm','Surround','s',['Off','Passive','Adaptive'],2],['sd','Surround delay','n',0,20,.5,'ms',12,f=>f.sm>0],['rc','Centre plays on','o',0],['rl','Left surround plays on','o',0],['rr','Right surround plays on','o',0]]}
};
const fx0=()=>Object.fromEntries(Object.entries(FX).map(([k,e])=>[k,Object.assign({on:!!e.on},e.m?{m:e.m==='p'?[true,false,false,false]:[true,true,true,true]}:{},Object.fromEntries(e.p.map(p=>[p[0],p[2]==='n'?p[7]:p[2]==='b'?p[3]:p[2]==='o'?p[3]:p[4]])))]));

/* ---------- 1c. Control surfaces. Numbers are DSPi's own noun and action numbers. ---------- */
const PARTS={enc:['Rotary encoder',2],btn:['Button',1],sw:['Switch',1],pot:['Potentiometer',1],led:['LED',1],pwm:['Dimmable LED',1],ir:['Infrared receiver',1],disp:['I2C display',2],aux:['On/off output',1],dim:['Dimmable output',1]};
const A={ADJ:0,STEP:1,INC:2,DEC:3,TOG:4,SET:5,FOL:6,TRIG:7,EQ:8,MOM:9,ABOVE:10,LEVEL:11};
const EVT=['Press','Long press','Double press'];
const MODELS=['','LCD 16×2','LCD 20×4','OLED 16×2 text','OLED 20×2 text','OLED 20×4 text','SSD1306 128×64','SSD1306 128×32','SH1106 128×64'];
/* [number, name, group, kind, options]. kind: c continuous, b on/off, e list, t action. r: read-only, o: needs an output. */
const N=[[0,'Volume','Listening','c',{a:-60,b:0,u:'dB',p:'vol'}],[2,'Mute','Listening','b',{p:'mute'}],[7,'Input','Listening','e',{l:INPUTS.map(i=>i[1])}],[9,'EQ bypass','Listening','b',{}],
 [6,'Preset','Presets','e',{l:Array.from({length:10},(_,i)=>'Slot '+(i+1))}],[109,'Previous preset','Presets','t',{}],[79,'Save preset','Presets','t',{}],[48,'Undo unsaved changes','Presets','t',{}],
 [17,'Output gain','Outputs','c',{a:-24,b:12,u:'dB',o:1,k:'gain'}],[18,'Output mute','Outputs','b',{o:1,k:'mute'}],
 [111,'Tone','Effects','b',{p:'s.fx.tone.on'}],[112,'Bass','Effects','c',{a:-12,b:12,u:'dB',p:'s.fx.tone.bass'}],[113,'Treble','Effects','c',{a:-12,b:12,u:'dB',p:'s.fx.tone.treble'}],[114,'Tilt','Effects','c',{a:-12,b:12,u:'dB',p:'s.fx.tone.tilt'}],
 [3,'Loudness','Effects','b',{p:'s.fx.loud.on'}],[5,'Volume leveller','Effects','b',{p:'s.fx.lev.on'}],[13,'Leveller amount','Effects','c',{a:0,b:100,u:'%',p:'s.fx.lev.amt'}],
 [57,'Subharmonic synth','Effects','b',{p:'s.fx.sub.on'}],[60,'Subharmonic bass boost','Effects','c',{a:0,b:6,u:'dB',p:'s.fx.sub.boost'}],[41,'Psychoacoustic bass','Effects','b',{p:'s.fx.psy.on'}],[43,'Bass harmonics','Effects','c',{a:-24,b:12,u:'dB',p:'s.fx.psy.harm'}],
 [70,'Tube preamp','Effects','b',{p:'s.fx.tube.on'}],[71,'Tube drive','Effects','c',{a:-30,b:24,u:'dB',p:'s.fx.tube.drive'}],[73,'Tube mix','Effects','c',{a:0,b:100,u:'%',p:'s.fx.tube.mix'}],
 [4,'Crossfeed','Effects','b',{p:'s.fx.cross.on'}],[35,'Upmixer','Effects','b',{p:'s.fx.up.on'}],[38,'Upmixer strength','Effects','c',{a:0,b:100,u:'%',p:'s.fx.up.str'}],
 [52,'Macro','Macros and outputs','e',{}],[68,'On/off output','Macros and outputs','b',{x:1}],[69,'Output brightness','Macros and outputs','c',{a:0,b:100,u:'%',x:2}],
 [8,'Clipping','Status','b',{r:1}],[29,'S/PDIF locked','Status','b',{r:1}],[31,'USB playing','Status','b',{r:1}],[51,'Input level','Status','c',{a:-60,b:0,u:'dB',r:1}],[53,'Processor load','Status','c',{a:0,b:100,u:'%',r:1}]];
const NB=new Map(N.map(n=>[n[0],n]));
const BOX=t=>/^(ir|disp|aux|dim)$/.test(t);
/* What a part may do with a setting, as DSPi allows it. 'step' is a macro step. */
function acts(t,n){const [,,,k,o]=NB.get(n),w=!o.r;
  if(t==='pot')return k==='c'&&w?[A.ADJ]:[];
  if(t==='enc')return w&&(k==='c'||(k==='e'&&n!==52))?[A.STEP]:[];
  if(t==='sw')return k==='b'&&w?[A.FOL]:[];
  if(t==='led'||t==='pwm')return k==='t'?[]:k==='c'?(t==='pwm'?[A.LEVEL,A.ABOVE]:[A.ABOVE]):[A.EQ];
  if(!w||(t==='step'&&n===52))return [];
  if(k==='t')return [A.TRIG];if(n===52)return [A.SET];if(k==='b')return t==='step'?[A.SET,A.TOG]:[A.TOG,A.SET,A.MOM];
  return k==='c'?[A.INC,A.DEC,A.SET]:[A.INC,A.DEC,A.SET];}
const VERB=(a,k)=>({[A.ADJ]:'Follow the knob',[A.STEP]:k==='e'?'Step through':'Turn up and down',[A.INC]:k==='e'?'Next':'Up',[A.DEC]:k==='e'?'Previous':'Down',[A.TOG]:'Switch on or off',[A.SET]:'Set to',[A.FOL]:'Follow the switch',[A.TRIG]:'Do it',[A.EQ]:'Light when',[A.MOM]:'On while held',[A.ABOVE]:'Light above',[A.LEVEL]:'Brightness follows'}[a]);
const rec0=(t,o)=>Object.assign({t,pins:[],n:t==='pot'||t==='enc'?0:2,a:acts(BOX(t)?'btn':t,t==='pot'||t==='enc'?0:2)[0],ev:0,val:1,step:1,lo:-60,hi:0,tg:0,inv:false,rev:false,acc:t==='enc',name:'',model:6,on:false,lev:50,wait:0},o);

/* ---------- 2. State ---------- */
const clone=x=>JSON.parse(JSON.stringify(x));
const X=(fam='off',ord=4,f=2000)=>({fam,ord,f});
const ch=(name,role,src)=>({name,role,src,on:role!=='Unused',mute:false,inv:false,gain:0,delay:0,bands:[],hp:X(),lp:X()});
const band=(t,f,g,q,i=0)=>({t,f,g,q,on:true,i,qp:.707});
function sound0(){
  const c=[ch('Input L','Full range','L'),ch('Input R','Full range','R')];
  ['Woofer','Tweeter','Subwoofer','Unused'].forEach((r,i)=>['L','R'].forEach(s=>c.push(ch(r==='Unused'?`Output ${c.length-1}`:`${r==='Subwoofer'?'Sub':r} ${s}`,r,s))));
  const put=(i,o)=>Object.assign(c[i],clone(o));
  [0,1].forEach(i=>put(i,{gain:-4,bands:[band('pk',46,-5.5,4.2,0),band('pk',118,-3,2.4,1),band('pk',640,1.8,1.1,2),band('hs',9000,-1.5,.7,3)]}));
  [2,3].forEach(i=>put(i,{hp:X('lr',4,80),lp:X('lr',4,2200)}));
  [4,5].forEach(i=>put(i,{hp:X('lr',4,2200),gain:-3.5,delay:.12}));
  [6,7].forEach(i=>put(i,{lp:X('lr',4,80),gain:2,src:'M'}));
  return {eq:true,link:[true,true,true,true,true],keep:[0,0,0,0,0],c,fx:fx0()};
}
function state0(){
  const a=sound0(),flat=sound0();flat.c[0].bands=[];flat.c[1].bands=[];flat.c[0].gain=flat.c[1].gain=0;
  const p=Array(10).fill(null);p[0]={name:'Living room',s:clone(a)};p[1]={name:'No room EQ',s:flat};
  return {v:3,name:'Living room DSP',vol:-24,mute:false,ceil:0,source:0,sources:INPUTS.map(i=>[...i]),preset:0,s:a,presets:p,
    lim:Array.from({length:4},()=>({on:false,thr:-1,rel:100})),
    cs:[rec0('enc',{pins:[20,21]}),rec0('btn',{pins:[18]}),rec0('btn',{pins:[18],ev:1,n:52,a:A.SET,val:0}),rec0('led',{pins:[19]})],
    macros:[{name:'Night mode',steps:[rec0('step',{n:3,a:A.SET,val:1}),rec0('step',{n:5,a:A.SET,val:1}),rec0('step',{n:0,a:A.SET,val:-38,wait:200})]},...Array.from({length:7},()=>({name:'',steps:[]}))],
    ir:[],pages:[0,7,6]};
}

/* Settings saved by earlier versions of this page. */
function migrate(o){
  const d=state0();
  if(o?.v===1){const old={vol:0,mute:2,input:7,preset:6,eq:9,lvl:8,lock:29};
    [o.s,...o.presets.filter(Boolean).map(p=>p.s)].forEach(s=>s.fx=fx0());
    const cs=o.cs.map(c=>{const t=c.k,n=old[c.a];return rec0(t,{pins:c.pins,n,a:acts(t,n)[0]});});
    o={...o,v:2,lim:d.lim,cs,macros:d.macros,ir:[],pages:d.pages};}
  if(o?.v===2){[o.s,...o.presets.filter(Boolean).map(p=>p.s)].forEach(s=>{s.keep=[0,0,0,0,0];s.c.forEach(c=>c.bands.forEach((b,i)=>{b.i=i;b.qp=.707;}));});
    const {input,...r}=o;o={...r,v:3,ceil:0,source:Math.max(0,['usb','spdif','i2s'].indexOf(input)),sources:d.sources};}
  return o;
}

/* ---------- 3. Device layer. The page only talks to this object.
   SimDevice keeps everything in the browser. LiveDevice (live.js) has the same methods and a real
   DSPi behind them. ---------- */
export class SimDevice{
  live=false;load=[38,21];
  constructor(saved){this.state=saved||state0();this.info={link:'Simulated',audio:'Simulated',serial:'None'};}
  set(path,val){const k=path.split('.');let o=this.state;while(k.length>1)o=o[k.shift()];o[k[0]]=val;}
  replace(s){this.state=s;}
  mark(){return JSON.stringify(this.state);}
  unchanged(m){return m===this.mark();}
  restore(before){this.state=JSON.parse(before);}
  get dirty(){const p=this.state.presets[this.state.preset];return !p||JSON.stringify(p.s)!==JSON.stringify(this.state.s);}
  async presetSave(i,name){const s=this.state;s.presets[i]={name:name||s.presets[i]?.name||'Preset '+(i+1),s:clone(s.s)};s.preset=i;}
  async presetLoad(i){const s=this.state;s.s=clone(s.presets[i].s);s.preset=i;}
  dispose(){}
  /* Level in dBFS per channel for a pink-noise-like programme. */
  levels(t){
    const S=this.state,n=S.source===2?-15:-12,w=n+3*Math.sin(t*1.9)+2.5*Math.sin(t*5.3+1)+(Math.random()-.5)*3;
    const pre=S.s.c.slice(0,2);
    return S.s.c.map((c,i)=>{
      if(i<2)return w+(i?-.6:0);
      if(!c.on||c.mute||S.mute)return -90;
      let e=0;for(const f of PINK)e+=10**((resp(c,f,S.s.eq)+resp(pre[c.src==='R'?1:0],f,S.s.eq))/10);
      return w+S.vol+10*Math.log10(e/PINK.length)+(i%2?-.6:0);
    });
  }
}

/* ---------- 4. Filter maths (magnitude in dB) ---------- */
function biquad(b,f){
  if(b.t==='ap'||b.t==='ap1')return 0;
  if(/1$/.test(b.t)){const x=Math.tan(Math.PI*Math.min(f,FS*.499)/FS)/Math.tan(Math.PI*Math.min(b.f,FS*.49)/FS),h=10**(b.g/40),d=x*x;
    return 10*Math.log10(Math.max(1e-12,b.t==='lp1'?1/(1+d):b.t==='hp1'?d/(1+d):b.t==='ls1'?(d+h*h)/(d+1/(h*h)):(d*h*h+1)/(d/(h*h)+1)));}
  if(b.t==='lt'){const m=(f0,q)=>(f0*f0-f*f)**2+(f*f0/q)**2;return 10*Math.log10(m(b.f,b.q)/m(b.g||b.f,b.qp));}
  const A=10**(b.g/40),w=2*Math.PI*Math.min(b.f,FS*.49)/FS,cs=Math.cos(w),al=Math.sin(w)/(2*b.q),r=2*Math.sqrt(A)*al;let k;
  if(b.t==='pk')k=[1+al*A,-2*cs,1-al*A,1+al/A,-2*cs,1-al/A];
  else if(b.t==='ls')k=[A*(A+1-(A-1)*cs+r),2*A*(A-1-(A+1)*cs),A*(A+1-(A-1)*cs-r),A+1+(A-1)*cs+r,-2*(A-1+(A+1)*cs),A+1+(A-1)*cs-r];
  else if(b.t==='hs')k=[A*(A+1+(A-1)*cs+r),-2*A*(A-1+(A+1)*cs),A*(A+1+(A-1)*cs-r),A+1-(A-1)*cs+r,2*(A-1-(A+1)*cs),A+1-(A-1)*cs-r];
  else if(b.t==='lp')k=[(1-cs)/2,1-cs,(1-cs)/2,1+al,-2*cs,1-al];
  else if(b.t==='hp')k=[(1+cs)/2,-(1+cs),(1+cs)/2,1+al,-2*cs,1-al];
  else k=[1,-2*cs,1,1+al,-2*cs,1-al];
  const p=2*Math.PI*f/FS,m=(a,b,c)=>(a+b*Math.cos(p)+c*Math.cos(2*p))**2+(b*Math.sin(p)+c*Math.sin(2*p))**2;
  return 10*Math.log10(Math.max(1e-12,m(k[0],k[1],k[2])/m(k[3],k[4],k[5])));
}
const fact=n=>n<2?1:n*fact(n-1),BSC={2:1.3617,4:2.1139,6:2.7034,8:3.1796};
function xo(x,f,high){
  if(x.fam==='off')return 0;
  const r=high?x.f/f:f/x.f,n=x.ord;
  if(x.fam==='bw')return -10*Math.log10(1+r**(2*n));
  if(x.fam==='lr')return -20*Math.log10(1+r**n);
  let re=0,im=0;const s=r*BSC[n];
  for(let k=0;k<=n;k++){const a=fact(2*n-k)/(2**(n-k)*fact(k)*fact(n-k))*s**k;if(k%4===0)re+=a;else if(k%4===1)im+=a;else if(k%4===2)re-=a;else im-=a;}
  return -10*Math.log10((re*re+im*im)/(fact(2*n)/(2**n*fact(n)))**2);
}
const eqdb=(c,f)=>c.bands.reduce((s,b)=>s+(b.on?biquad(b,f):0),0);
const resp=(c,f,eq)=>c.gain+(eq?eqdb(c,f):0)+xo(c.hp,f,true)+xo(c.lp,f,false);
const PINK=Array.from({length:24},(_,i)=>25*2**(i*.4)),GRID=Array.from({length:220},(_,i)=>20*1000**(i/219));

/* ---------- 5. App plumbing ---------- */
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
/* A backup must have the shape this page draws, so compare it with the defaults. */
export function check(o){
  const same=(a,b)=>{if(b===null)return;if(Array.isArray(b)){if(!Array.isArray(a))throw 0;if(b.length===4&&typeof b[0]!=='object'&&a.length!==4)throw 0;}else if(typeof a!==typeof b||a===null)throw 0;else if(typeof b==='object')for(const k in b)same(a[k],b[k]);else if(typeof b==='number'&&!isFinite(a))throw 0;};
  const d=state0(),snd=s=>{same(s,d.s);if(s.c.length!==10||s.link.length!==5||s.keep.length!==5)throw 0;s.c.forEach(c=>{same(c,d.s.c[2]);if(c.bands.length>MAXB)throw 0;if(new Set(c.bands.map(b=>b.i)).size<c.bands.length)throw 0;c.bands.forEach(b=>{same(b,band('pk',1,1,1));if(!(b.i>=0&&b.i<MAXB)||!TYPES[b.t]||!(b.f>0)||!(b.q>0))throw 0;});['hp','lp'].forEach(k=>{const x=c[k];if(!FAM[x.fam]||(x.fam!=='off'&&!ORD[x.fam].includes(x.ord))||!(x.f>0))throw 0;});});};
  same(o,d);if(o.v!==3||!(o.source>=0)||!o.sources.every(x=>Number.isInteger(x[0])&&typeof x[1]==='string')||o.presets.length!==10||!(o.preset in o.presets))throw 0;
  snd(o.s);o.presets.forEach(p=>{if(p){if(typeof p.name!=='string')throw 0;snd(p.s);}});
  const rc=c=>{same(c,rec0('btn'));if(!NB.has(c.n)||c.ev>2||c.tg<0||c.tg>15||c.model<1||c.model>8)throw 0;if(!BOX(c.t)&&!acts(c.t,c.n).includes(c.a))throw 0;if(NB.get(c.n)[4].o&&c.tg>3)throw 0;};
  if(o.lim.length!==4||o.macros.length!==MAXM||o.cs.length>MAXC)throw 0;
  o.cs.forEach(c=>{rc(c);if(!PARTS[c.t]||c.pins.length!==PARTS[c.t][1]||!c.pins.every(Number.isInteger))throw 0;});
  o.ir.forEach(rc);o.macros.forEach(m=>{if(typeof m.name!=='string'||m.steps.length>MAXS)throw 0;m.steps.forEach(rc);});if(!o.pages.every(n=>NB.has(n)))throw 0;return o;
}
export {migrate,state0};

const HTML=`<header><div class="wrap row"><div><h1 id="hname">DSPi</h1><p id="hsub"></p></div>
<button class="sp" id="undo" disabled>Undo</button><button id="gear" aria-label="Device settings"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="display:block"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/></svg></button></div></header>
<div id="page"></div>
<nav aria-label="Pages" id="nav"></nav><dialog id="dlg"></dialog><div id="toast" role="status"></div>`;

/**
 * Opens the console.
 *
 * @param parent Where to put it.
 * @param dev The device to show.
 * @param opts `onSave(state)` after each change, `links` [[text, action]] for the device page, `view` to reopen where it was.
 */
export function mountConsole(parent,dev,opts={}){
const host=document.createElement('div');host.id='console';host.innerHTML=HTML;parent.append(host);const end=new AbortController();
const $=i=>document.getElementById(i);
let page='listen',fxk='',eqc=0,outc=2,sel=0,undo=[],pend=null,held=false;
const S=()=>dev.state,C=i=>S().s.c[i];
const store=()=>opts.onSave?.(S());
const dirty=()=>dev.dirty;
/* One undo step per gesture: begin() before the first change, commit() at the end. */
const begin=()=>{pend??=dev.mark();};
const commit=()=>{if(pend&&!dev.unchanged(pend)){undo.push([pend,dev.mark()]);if(undo.length>50)undo.shift();}pend=null;store();head();if(held){held=false;setTimeout(draw);}};
const act=(fn,msg)=>{begin();fn();commit();draw();if(msg)toast(msg);};
/* For what the device does by itself: preset slots and names. These have no undo here. */
const job=async(p,msg)=>{try{await p;store();draw();toast(msg);}catch(e){toast(e.message);}};
let tt;const toast=m=>{$('toast').textContent=m;clearTimeout(tt);tt=setTimeout(()=>$('toast').textContent='',3500);};
const OWN=/^s\.c\.(\d+)\.(name|src)$/;
function put(path,v){
  const old=/\.(gain|delay)$/.test(path)?get(path):0;dev.set(path,v);
  if(path==='s.fx.tube.type'&&v>0){const t=TUBES[v-1];['bias','asym','hard','sag'].forEach((k,i)=>dev.set('s.fx.tube.'+k,t[i+1]));}
  if(/^s\.fx\.tube\.(bias|asym|hard|sag)$/.test(path))dev.set('s.fx.tube.type',0);
  const m=path.match(/^s\.c\.(\d+)\.(.+)$/);
  if(!m)return;const both=S().s.link[m[1]>>1],mate=m[1]^1;
  // On a real board the kind of speaker is told from the output's name, so it is the same on every phone.
  if(m[2]==='role'&&dev.live)for(const i of both?[+m[1],mate]:[+m[1]])dev.set(`s.c.${i}.name`,v==='Full range'||v==='Unused'?`Output ${i-1}`:`${v==='Subwoofer'?'Sub':v} ${'LR'[i&1]}`);
  if(!both||OWN.test(path))return;
  // A link may keep a difference in gain or delay between the two; then they move together.
  const keep=S().s.keep[m[1]>>1]&(m[2]==='gain'?1:m[2]==='delay'?2:0);
  dev.set(`s.c.${mate}.${m[2]}`,keep?+(C(mate)[m[2]]+v-old).toFixed(2):clone(v));
}
const get=p=>p.split('.').reduce((o,k)=>o[k],S());
const fmtF=f=>f>=1000?+(f/1000).toFixed(f<1e4?2:1)+' kHz':Math.round(f)+' Hz',sg=v=>(v>0?'+':'')+(+v).toFixed(1).replace('-','\u2212');
const title=i=>S().s.link[i>>1]?(i<2?'Input L+R':C(i&~1).name.replace(/ [LR]$/,'')+' L+R'):C(i).name;
const picks=(from)=>{const a=[];for(let i=from;i<10;i+=S().s.link[i>>1]?2:1)a.push(i);return a;};
const head=()=>{const p=S().presets[S().preset];$('hname').textContent=S().name;$('hsub').textContent=`${p?p.name:'Empty preset'}${dirty()?', changed':''}${dev.live?'':' · simulated'}`;$('undo').disabled=!undo.length;};

/* ---------- 6. Form pieces. data-p is the setting's path. ---------- */
const lg=(v,a,b)=>Math.round(1000*Math.log(v/a)/Math.log(b/a));
const num=(l,p,a,b,st,u,log)=>{const v=get(p),id='n-'+p.replace(/\./g,'-');return `<div class="f"><label for="${id}">${l}</label><div class="u"><input id="${id}" type="number" inputmode="decimal" step="any" min="${a}" max="${b}" value="${+v.toFixed(2)}" data-p="${p}"><span>${u}</span></div>
<input type="range" aria-label="${l}" ${log?`min="0" max="1000" step="1" value="${lg(v,a,b)}" data-log="1"`:`min="${a}" max="${b}" step="${st}" value="${v}"`} data-r="${p}" data-a="${a}" data-b="${b}"></div>`;};
const pick=(l,p,o,cast='')=>`<label class="f" style="grid-template-columns:1fr minmax(150px,1.2fr);font-weight:600">${l}<select id="n-${p.replace(/\./g,'-')}" data-p="${p}" data-c="${cast}">${o.map(([k,t])=>`<option value="${k}"${String(get(p))===String(k)?' selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
const sw=(l,p,neg)=>`<label class="sw"><input type="checkbox" id="n-${p.replace(/\./g,'-')}" data-p="${p}" data-neg="${neg?1:''}" ${(neg?!get(p):get(p))?'checked':''}>${l}</label>`;
const chips=(cur,from,f)=>`<div class="chips" role="group" aria-label="Channel">${picks(from).map(i=>`<button data-do="${f}" data-i="${i}" aria-pressed="${i===cur}">${esc(title(i))}</button>`).join('')}</div>`;

/* ---------- 7. Pages ---------- */
const PG={
listen(){const s=S();return `<div class="field"><div class="wrap home"><div><div class="vol num" id="vol">${volt()}</div>
<input type="range" id="volr" aria-label="Volume" min="-60" max="0" step="0.5" value="${s.vol}" data-r="vol" data-a="-60" data-b="0"></div>
<div><div class="row" role="radiogroup" aria-label="Input" style="flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin-bottom:10px">${s.sources.map(([k,t])=>`<button style="flex:1 0 auto;padding:0 10px" role="radio" data-do="input" data-i="${k}" aria-checked="${s.source===k}">${esc(t)}</button>`).join('')}</div>
<div class="row"><button style="flex:1" data-do="mute" aria-pressed="${s.mute}">${s.mute?'Muted':'Mute'}</button><button data-do="vstep" data-i="-1" aria-label="Volume down 1 dB">−1 dB</button><button data-do="vstep" data-i="1" aria-label="Volume up 1 dB">+1 dB</button></div></div></div></div>
<main class="wrap"><section><div class="row" style="margin-bottom:12px"><h2>Levels</h2>${dev.live?'':'<span class="dim sp">Made-up signal, your settings</span>'}</div>${s.ceil<0?`<p class="dim" style="margin:-6px 0 12px">Maximum volume is set to ${s.ceil<=-128?'mute':sg(s.ceil)+' dB'}. <button data-do="go" data-i="device">Change</button></p>`:''}<div class="grid" style="gap:2px 32px">${s.s.c.map((c,i)=>c.on||i<2?`<div class="meter"><span>${esc(c.name)}</span><div class="bar"><i id="m${i}"></i></div><b class="num" id="d${i}"></b></div>`:'').join('')}</div></section>
<section class="row"><div><h2>${esc(s.presets[s.preset]?.name||'Empty preset')}</h2><p class="dim">${dirty()?'Changed since it was saved':'Saved'}</p></div><button class="sp" data-do="save"${dirty()?'':' disabled'}>Save</button><button data-do="go" data-i="presets">Presets</button></section></main>`;},

eq(){const c=C(eqc),b=c.bands[sel],p=`s.c.${eqc}.bands.${sel}`;return `<div class="field"><div class="wrap">${chips(eqc,0,'eqc')}<svg class="plot" id="plot" role="img" aria-label="EQ curve of ${esc(title(eqc))}"></svg>
<div class="chips" style="padding-bottom:0" role="group" aria-label="Bands">${c.bands.map((b,i)=>`<button data-do="sel" data-i="${i}" aria-pressed="${i===sel}" style="${b.on?'':'opacity:.55'}">${i+1} · <span id="bf${i}">${fmtF(b.f)}</span></button>`).join('')}<button data-do="addb" ${c.bands.length>=MAXB?'disabled':''}>Add band</button></div></div></div>
<main class="wrap"><section>${b?`<div class="row" style="margin-bottom:14px"><h2>Band ${sel+1}</h2>${sw('On',p+'.on')}<button class="sp" data-do="delb">Delete</button></div><div class="grid">${pick('Type',p+'.t',Object.entries(TYPES))}${num('Frequency',p+'.f',20,20000,1,'Hz',1)}${GAINED.test(b.t)?num('Gain',p+'.g',-18,18,.1,'dB'):''}${HASQ.test(b.t)?num('Q',p+'.q',.1,16,.01,'',1):''}${b.t==='lt'?num('Target frequency',p+'.g',10,200,.1,'Hz',1)+num('Target Q',p+'.qp',.3,2,.01,'',1):''}</div>`:`<h2>No bands yet</h2><p class="dim" style="margin-top:6px">Add a band, then drag its dot on the curve.</p>`}</section>
<section><div class="grid">${num(eqc<2?'Preamp':'Gain',`s.c.${eqc}.gain`,-24,12,.1,'dB')}<div><div id="hr"></div></div></div></section>
<section class="row">${sw('EQ on for all channels','s.eq')}${sw('Link L and R',`s.link.${eqc>>1}`)}<button class="sp" data-do="copy">Copy EQ to…</button><button data-do="flat" ${c.bands.length?'':'disabled'}>Clear bands</button></section></main>`;},

outputs(){const c=C(outc),p=`s.c.${outc}`,cut=(l,k)=>`<div style="display:grid;gap:12px"><h3>${l}</h3>${pick('Filter',`${p}.${k}.fam`,Object.entries(FAM))}${c[k].fam!=='off'?pick('Slope',`${p}.${k}.ord`,ORD[c[k].fam].map(o=>[o,o*6+' dB/octave']),'n')+num('Frequency',`${p}.${k}.f`,20,20000,1,'Hz',1):''}</div>`;
return `<div class="field"><div class="wrap">${chips(outc,2,'outc')}<svg class="plot" id="plot" role="img" aria-label="Response of every output"></svg></div></div>
<main class="wrap">${c.role==='Tweeter'&&c.on&&c.hp.fam==='off'?'<section><p class="warn"><b>This tweeter has no high-pass filter.</b> Bass can destroy it. Set one before you raise the volume.</p></section>':''}
<section><div class="row" style="margin-bottom:12px"><h2>${esc(title(outc))}</h2><span class="dim">${dev.live?`Outputs ${(outc&~1)-1} and ${outc&~1}`:`DAC slot ${outc>>1}, GPIO ${BOARD.slots[(outc>>1)-1]}`}</span><button class="sp" data-do="ren">Rename</button></div>
<div class="row" style="gap:4px 24px">${sw('On',p+'.on')}${sw('Mute',p+'.mute')}${sw('Invert polarity',p+'.inv')}${sw('Link L and R',`s.link.${outc>>1}`)}</div></section>
<section><div class="grid">${cut('High-pass, removes lows','hp')}${cut('Low-pass, removes highs','lp')}</div></section>
<section><div class="grid">${num('Gain',p+'.gain',-24,12,.1,'dB')}${num('Delay',p+'.delay',0,42,.01,'ms')}${pick('Speaker',p+'.role',ROLES.map(r=>[r,r]))}${pick('Plays',p+'.src',[['L','Left'],['R','Right'],['M','Left + right'],['N','Nothing'],...(c.src==='X'?[['X','Custom mix']]:[])])}</div><p class="dim" id="dist" style="margin-top:10px"></p></section>
<section><h2>Limiter</h2><p class="dim" style="margin:4px 0 8px">Stops this pair going above a set level. Presets don't change it.</p>${sw('On','lim.'+((outc>>1)-1)+'.on')}${S().lim[(outc>>1)-1].on?`<div class="grid">${num('Threshold',`lim.${(outc>>1)-1}.thr`,-30,0,.5,'dB')}${num('Release',`lim.${(outc>>1)-1}.rel`,10,1000,1,'ms',1)}</div>`:''}</section>
<section><h2>Start from a layout</h2><p class="dim" style="margin:4px 0 12px">Replaces the crossovers, gains, delays and EQ of all outputs. Effects stay. Undo brings them back.</p><div class="row">${Object.entries(LAY).map(([k,l])=>`<button data-do="lay" data-i="${k}">${l[0]}</button>`).join('')}</div></section></main>`;},

fx(){const s=S().s,lab=(i)=>`Out ${i*2+1}+${i*2+2}`;
if(!fxk)return `<main class="wrap"><section><h2>Effects</h2><p class="dim">Saved with the preset. ${dev.live?'':'The meters on Listen don\'t show what effects do.'}</p></section><section><ul class="list fx">${Object.entries(FX).map(([k,e])=>`<li><button class="open" data-do="fx" data-i="${k}"><h3>${e.n}</h3><span class="dim">${e.d}</span></button><label class="sw only"><input type="checkbox" id="n-s-fx-${k}-on" data-p="s.fx.${k}.on" ${s.fx[k].on?'checked':''}><span>${e.n}</span></label></li>`).join('')}</ul></section></main>`;
const e=FX[fxk],f=s.fx[fxk],p='s.fx.'+fxk+'.';return `<main class="wrap"><section><div class="row"><button data-do="fx" data-i="">All effects</button><h2>${e.n}</h2><span class="sp">${sw('On',p+'on')}</span></div><p class="dim" style="margin-top:8px">${e.d}</p>${e.w?`<p class="warn" style="margin-top:12px">${e.w}</p>`:''}</section>
<section><div class="grid">${e.p.filter(q=>typeof q.at(-1)!=='function'||q.at(-1)(f)).map(q=>q[2]==='n'?num(q[1],p+q[0],q[3],q[4],q[5],q[6],q[6]==='Hz'):q[2]==='s'?pick(q[1],p+q[0],q[3].map((l,i)=>[i,l]),'n'):q[2]==='o'?pick(q[1],p+q[0],[[0,'Nothing'],...S().s.c.slice(2).map((c,i)=>[i+1,c.name])],'n'):sw(q[1],p+q[0])).join('')}</div></section>
${e.m?`<section><h2>Applies to</h2><div class="row masks" style="margin-top:12px">${f.m.map((v,i)=>`<button data-do="mask" data-i="${i}" aria-pressed="${v}">${esc(title(2+i*2).replace(' L+R',''))} <span style="font-weight:400">${lab(i)}</span></button>`).join('')}</div></section>`:''}<section class="row"><button class="sp" data-do="fxdef">Default settings</button></section></main>`;},

controls(){const s=S(),ir=s.cs.some(c=>c.t==='ir'),dp=s.cs.some(c=>c.t==='disp'),used=s.macros.map((m,i)=>[m,i]).filter(([m])=>m.name);
return `<main class="wrap"><section><div class="row"><div><h2>Controls</h2><p class="dim">${s.cs.length} of ${MAXC} used</p></div><button class="go sp" data-do="addc" ${s.cs.length>=MAXC?'disabled':''}>Add control</button></div></section>
<section><ul class="list">${s.cs.map((c,i)=>`<li style="flex-wrap:wrap"><div style="min-width:190px"><h3>${/^(led|pwm|aux|dim)$/.test(c.t)?`<i class="on-dot" id="l${i}"></i>`:''}${esc(c.name||PARTS[c.t][0])}</h3><p class="dim">${esc(says(c))}<br>GPIO ${c.pins.join(' and ')}</p></div><span class="row">${tryit(c,i)}<button data-do="editc" data-i="${i}">Edit</button></span></li>`).join('')||'<li><p class="dim">Nothing wired yet.</p></li>'}</ul></section>
<section><div class="row"><div><h2>Macros</h2><p class="dim">One button, up to ${MAXS} steps</p></div><button class="sp" data-do="addm" ${used.length>=MAXM?'disabled':''}>Add macro</button></div><ul class="list" style="margin-top:8px">${used.map(([m,i])=>`<li style="flex-wrap:wrap"><div style="min-width:190px"><h3>${esc(m.name)}</h3><p class="dim">${m.steps.map(t=>esc(says(t))).join(', then ')||'No steps yet'}</p></div><span class="row"><button data-do="runm" data-i="${i}">Run</button><button data-do="editm" data-i="${i}">Edit</button></span></li>`).join('')}</ul></section>
${ir?`<section><div class="row"><div><h2>Remote buttons</h2><p class="dim">${s.ir.length} of 16 learned</p></div><button class="sp" data-do="addir" ${s.ir.length>15?'disabled':''}>Learn a button</button></div><ul class="list" style="margin-top:8px">${s.ir.map((c,i)=>`<li><div><h3>${esc(says(c))}</h3><p class="dim">Code ${esc(c.name)}</p></div><button data-do="editir" data-i="${i}">Edit</button></li>`).join('')}</ul></section>`:''}
${dp?`<section><h2>Display pages</h2><p class="dim" style="margin:4px 0 12px">Shown in this order.</p><ul class="list">${s.pages.map((n,i)=>`<li><div><h3>${NB.get(n)[1]}</h3></div><button data-do="pgup" data-i="${i}" ${i?'':'disabled'} aria-label="Move ${NB.get(n)[1]} up">Up</button><button data-do="pgdel" data-i="${i}">Remove</button></li>`).join('')}</ul>${s.pages.length<16?`<select id="pgadd" aria-label="Add a display page"><option value="">Add a page…</option>${N.filter(n=>!s.pages.includes(n[0])&&n[3]!=='t'&&!n[4].o&&!n[4].x&&n[0]!==52).map(n=>`<option value="${n[0]}">${n[1]}</option>`).join('')}</select>`:''}</section>`:''}
<section><details><summary style="min-height:44px;font-weight:600;font-size:18px;cursor:pointer">Pins</summary><dl class="num">${pinmap().map(([p,u])=>`<dt>GPIO ${p}</dt><dd class="${u==='Free'?'dim':''}">${esc(u)}</dd>`).join('')}</dl></details></section></main>`;},

presets(){const s=S();return `<main class="wrap"><section><h2>Presets</h2><p class="dim">A preset holds EQ, crossovers, gains, delays and effects. Volume and input stay as they are.</p></section><section><ul class="list">${s.presets.map((p,i)=>`<li style="flex-wrap:wrap"><span class="slot num">${i+1}</span><div style="min-width:130px"><h3>${esc(p?p.name:'Empty')}</h3>${i===s.preset?`<p class="dim">In use${dirty()?', changed':''}</p>`:''}</div>${p?`<button data-do="load" data-i="${i}">${i===s.preset?'Reload':'Load'}</button>`:''}<button data-do="saveto" data-i="${i}">${p?'Save over':'Save here'}</button></li>`).join('')}</ul></section></main>`;},

device(){const s=S();return `<main class="wrap"><section><h2>Device</h2><div class="grid" style="margin-top:12px"><label style="font-weight:600">Name<input type="text" id="dname" maxlength="31" value="${esc(s.name)}" data-p="name"></label>${num('Maximum volume','ceil',-60,0,.5,'dB')}</div>
<dl><dt>Connection</dt><dd>${esc(dev.info.link)}</dd><dt>Firmware</dt><dd>${esc(dev.info.audio)}</dd><dt>Serial number</dt><dd>${esc(dev.info.serial)}</dd><dt>Processor load</dt><dd class="num" id="cpu">${cpu()}</dd></dl>${opts.links?.length?`<div class="row" style="margin-top:16px">${opts.links.map(([t],i)=>`<button data-do="link" data-i="${i}">${esc(t)}</button>`).join('')}</div>`:''}</section>
<section><h2>Back up settings</h2><p class="dim" style="margin:4px 0 12px">Copy this text somewhere safe. To restore, paste it back and press Restore.${dev.live?' It holds the sound settings and limiters in use now, not the presets.':''}</p><textarea id="bak" aria-label="Settings as text" spellcheck="false">${esc(JSON.stringify(backup()))}</textarea><div class="row" style="margin-top:10px"><button data-do="cpy">Copy</button><button data-do="rest">Restore</button>${dev.live?'':'<button class="sp" data-do="reset">Reset demo</button>'}</div></section></main>`;}
};
const cpu=()=>`${dev.load[0]} % and ${dev.load[1]} %`;
const backup=()=>dev.live?{...state0(),name:S().name,s:S().s,lim:S().lim,presets:Array(10).fill(null)}:S();
const volt=()=>S().mute?'Mute':`${String(+S().vol.toFixed(1)).replace('-','\u2212')}<small> dB</small>`;
const LAY={two:['2-way',c=>{set2(c,1,'Woofer',X(),X('lr',4,2200));set2(c,2,'Tweeter',X('lr',4,2200),X());off2(c,3);off2(c,4);}],
 twosub:['2-way + sub',c=>{set2(c,1,'Woofer',X('lr',4,80),X('lr',4,2200));set2(c,2,'Tweeter',X('lr',4,2200),X());set2(c,3,'Subwoofer',X(),X('lr',4,80),'M');off2(c,4);}],
 three:['3-way',c=>{set2(c,1,'Woofer',X(),X('lr',4,350));set2(c,2,'Midrange',X('lr',4,350),X('lr',4,3000));set2(c,3,'Tweeter',X('lr',4,3000),X());off2(c,4);}],
 four:['3-way + sub',c=>{set2(c,1,'Woofer',X('lr',4,80),X('lr',4,350));set2(c,2,'Midrange',X('lr',4,350),X('lr',4,3000));set2(c,3,'Tweeter',X('lr',4,3000),X());set2(c,4,'Subwoofer',X(),X('lr',4,80),'M');}]};
const set2=(c,n,role,hp,lp,src)=>['L','R'].forEach((s,k)=>{c[n*2+k]=Object.assign(ch(`${role==='Subwoofer'?'Sub':role} ${s}`,role,src||s),{hp:clone(hp),lp:clone(lp)});});
const off2=(c,n)=>['L','R'].forEach((s,k)=>{c[n*2+k]=ch(`Output ${n*2+k-1}`,'Unused',s);});
function pinmap(){
  const u=new Map([[4,'S/PDIF input'],[12,'Control link, transmit'],[13,'Control link, receive'],[32,'I2S input, Sendspin'],[34,'I2S bit clock'],[35,'I2S word clock'],...BOARD.slots.map((p,i)=>[p,`DAC outputs ${i*2+1} and ${i*2+2}`])]);
  [...BOARD.free,...BOARD.adc].forEach(p=>u.set(p,'Free'));
  S().cs.forEach(c=>c.pins.forEach(p=>u.set(p,c.name||PARTS[c.t][0])));
  return [...u].sort((a,b)=>a[0]-b[0]);
}

/* ---------- 8. Curves ---------- */
let geo=null;const COL=['#ffb199','#ff6f52','#fff','#d9b8e6','#ffd98a','#9fd0ff','#f58fc0','#b7a3ff'];
function plot(){
  const v=$('plot');if(!v)return;const W=v.clientWidth,H=v.clientHeight,eq=page==='eq',lo=eq?-18:-42,hi=eq?18:12,st=eq?6:12,L=34,B=24;
  if(!W)return;const x=f=>L+(W-L-6)*Math.log(f/20)/Math.log(1000),y=d=>8+(H-B-8)*(hi-d)/(hi-lo),cl=d=>Math.max(lo-6,Math.min(hi+3,d));geo={x,y,lo,hi,L,W,H,B};
  let h=`<defs><clipPath id="cp"><rect x="${L}" y="4" width="${W-L-6}" height="${H-B-4}"/></clipPath></defs>`;
  for(let d=hi;d>=lo;d-=st)h+=`<path d="M${L} ${y(d)}H${W-6}" stroke="#fff" stroke-opacity="${d?.13:.45}"/><text x="${L-6}" y="${y(d)+4}" text-anchor="end">${String(d).replace('-','\u2212')}</text>`;
  for(const [f,t] of [[20,'20'],[100,'100'],[1000,'1k'],[10000,'10k'],[20000,W<560?'':'20k']])h+=`<path d="M${x(f)} 8V${H-B}" stroke="#fff" stroke-opacity=".13"/><text x="${x(f)}" y="${H-6}" text-anchor="${f===20?'start':f===20000?'end':'middle'}">${t}</text>`;
  const line=(fn,c,w,o=1)=>`<path clip-path="url(#cp)" fill="none" stroke="${c}" stroke-width="${w}" stroke-opacity="${o}" stroke-linejoin="round" d="M${GRID.map(f=>x(f).toFixed(1)+' '+y(cl(fn(f))).toFixed(1)).join('L')}"/>`;
  if(eq){const c=C(eqc),on=S().s.eq,b=c.bands[sel];
    if(b&&b.on)h+=line(f=>biquad(b,f),'#d9b8e6',2,.6);
    h+=line(f=>eqdb(c,f),on?'#ff6f52':'#d9b8e6',3.5,on?1:.5);
    c.bands.forEach((b,i)=>{const px=x(b.f),py=y(cl(GAINED.test(b.t)?b.g:0));h+=`<g data-h="${i}"><circle cx="${px}" cy="${py}" r="${i===sel?14:11}" fill="${i===sel?'#fff':'#3b1a42'}" stroke="${i===sel?'#ff6f52':'#fff'}" stroke-width="2.5" ${b.on?'':'stroke-dasharray="3 3"'}/><text x="${px}" y="${py+5}" text-anchor="middle" style="fill:${i===sel?'#3b1a42':'#fff'};font-weight:700;pointer-events:none">${i+1}</text></g>`;});
  }else picks(2).filter(i=>C(i).on).sort((a,b)=>(a===outc)-(b===outc)).forEach(i=>{const me=i===outc,c=C(i),k=COL[(i-2)%8];h+=line(f=>resp(c,f,S().s.eq),k,me?4:2,me?1:.55);
    let bf=20,bd=-99;GRID.forEach(f=>{const d=resp(c,f,S().s.eq);if(d>bd+.05){bd=d;bf=f;}});const mid=GRID.filter(f=>resp(c,f,S().s.eq)>bd-3),m=mid[mid.length>>1]||bf;
    h+=`<text x="${Math.min(W-60,Math.max(L+30,x(m)))}" y="${y(cl(resp(c,m,S().s.eq)))-9}" text-anchor="middle" style="fill:#fff;font-weight:${me?700:400}">${esc(title(i).replace(' L+R',''))}</text>`;});
  v.innerHTML=h;
}
const peak=c=>Math.max(...GRID.map(f=>eqdb(c,f)));
function live(){
  plot();
  const v=$('vol');if(v)v.innerHTML=volt();
  if(page==='eq'){const c=C(eqc),pk=peak(c),over=+(pk+c.gain).toFixed(1);c.bands.forEach((b,i)=>{const e=$('bf'+i);if(e)e.textContent=fmtF(b.f);});
    const h=$('hr');if(h)h.innerHTML=!S().s.eq?'<p class="dim">EQ is off, so these bands are not heard.</p>':over>0?`<p class="warn">Loud music can clip: the EQ peaks at ${sg(over)} dB. <button data-do="head" style="margin-top:8px">Set to ${sg(c.gain-over)} dB</button></p>`:`<p class="dim">No clipping risk from the EQ. Its highest point is ${sg(over)} dB.</p>`;}
  if(page==='controls')S().cs.forEach((c,i)=>$('l'+i)?.classList.toggle('lit',lit(c)));
  if(page==='outputs'){const d=C(outc).delay;$('dist').textContent=`${d.toFixed(2)} ms of delay is like moving this speaker ${(d*34.3).toFixed(1)} cm further away.`;}
}
function draw(){
  const foc=document.activeElement?.id,sc=[...document.querySelectorAll('.chips')].map(e=>e.scrollLeft);
  sel=Math.max(0,Math.min(sel,C(eqc).bands.length-1));
  if(S().s.link[eqc>>1])eqc&=~1;if(S().s.link[outc>>1])outc&=~1;
  $('page').innerHTML=PG[page]();document.querySelectorAll('.chips').forEach((e,i)=>e.scrollLeft=sc[i]||0);
  $('nav').innerHTML=NAV.filter(n=>!dev.live||n[0]!=='controls').map(([k,t,d])=>`<button data-do="go" data-i="${k}" ${page===k?'aria-current="page"':''}><svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>${t}</button>`).join('');
  head();live();if(foc)$(foc)?.focus({preventScroll:true});
}
const NAV=[['listen','Listen','<path d="M4 10v4h4l5 4V6L8 10zM17 9q2 3 0 6M20 6q4 6 0 12"/>'],['eq','EQ','<path d="M2 14c4 0 4-8 8-8s4 12 8 12c2 0 3-3 4-4"/>'],['outputs','Outputs','<path d="M2 7h7c4 0 5 10 9 10h4M2 17h7c4 0 5-10 9-10h4"/>'],['fx','Effects','<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>'],['controls','Controls','<circle cx="12" cy="12" r="8"/><path d="M12 12l4-5"/>'],['presets','Presets','<path d="M6 3h12v18l-6-4-6 4z"/>']];

/* ---------- 8b. What a control says, shows and does ---------- */
const outn=i=>title(2+i*2).replace(' L+R','');
const vtxt=(n,v)=>{const [,,,k,o]=NB.get(n);return n===52?(S().macros[v]?.name||'Macro '+(v+1)):k==='b'?(v?'on':'off'):k==='e'?(o.l[v]??v):`${String(v).replace('-','\u2212')} ${o.u}`;};
function says(c){
  if(c.t==='ir')return 'Receives remote buttons';if(c.t==='disp')return MODELS[c.model];
  if(c.t==='aux')return c.on?'On':'Off';if(c.t==='dim')return c.on?`On, ${c.lev} %`:'Off';
  const nn=NB.get(c.n),k=nn[3],a=c.a,w=(c.t==='btn'&&c.ev?EVT[c.ev]+': ':'')+(c.wait?`wait ${c.wait} ms, `:'');
  const l=nn[4].o?`${outn(c.tg)} ${nn[1].replace('Output ','')}`:nn[4].x?(S().cs[c.tg]?.name||nn[1]):nn[1];
  if(a===A.TRIG)return w+l;if(c.n===52)return w+(a===A.EQ?'Lit while running ':'Run ')+vtxt(52,c.val);
  if(a===A.SET)return `${w}${l} ${k==='b'?'':'to '}${vtxt(c.n,c.val)}`;if(a===A.EQ)return `${l} ${k==='b'?'':'is '}${vtxt(c.n,c.val)}`;if(a===A.ABOVE)return `${l} above ${vtxt(c.n,c.val)}`;
  if(a===A.INC||a===A.DEC)return `${w}${l} ${VERB(a,k).toLowerCase()}`;if(a===A.TOG)return `${w}${l} on or off`;if(a===A.MOM)return `${w}${l} while held`;if(a===A.ADJ)return `${l}, ${vtxt(c.n,c.lo)} to ${vtxt(c.n,c.hi)}`;return w+l;
}
const tryit=(c,i)=>c.t==='enc'?`<button data-do="turn" data-i="${i}:-1" aria-label="Turn left">−</button><button data-do="turn" data-i="${i}:1" aria-label="Turn right">+</button>`:c.t==='btn'?`<button data-do="press" data-i="${i}">${c.a===A.MOM?'Hold':'Press'}</button>`:c.t==='sw'?`<button data-do="press" data-i="${i}">Flip</button>`:c.t==='aux'||c.t==='dim'?`<button data-do="auxt" data-i="${i}">${c.on?'Off':'On'}</button>`:'';
let running=-1;
function val(n,tg){const o=NB.get(n)[4],s=S();
  if(o.p)return get(o.p);if(o.k)return C(2+tg*2)[o.k];if(o.x)return o.x===1?!!s.cs[tg]?.on:s.cs[tg]?.lev??0;
  return n===7?s.source:n===6?s.preset:n===9?!s.s.eq:n===52?running:n===29?s.source===1:n===31?s.source===0:n===51?-12:n===53?38:0;}
let lastp=1;
function setv(n,tg,v){const o=NB.get(n)[4],k=NB.get(n)[3];
  if(k==='b')v=!!v;if(k==='c')v=+Math.max(o.a,Math.min(o.b,v)).toFixed(2);
  if(o.p)put(o.p,v);else if(o.k){put(`s.c.${2+tg*2}.${o.k}`,v);if(!S().s.link[tg+1])put(`s.c.${3+tg*2}.${o.k}`,v);}
  else if(o.x){if(S().cs[tg])put(`cs.${tg}.${o.x===1?'on':'lev'}`,v);}
  else if(n===7)put('source',v);else if(n===9)put('s.eq',!v);
  else if(n===6&&S().presets[v]){if(v!==S().preset)lastp=S().preset;put('s',clone(S().presets[v].s));put('preset',v);}}
/* Does what a control would do, on the simulated board. dir: an encoder's direction. */
function fire(c,dir=1){
  const {n,a,tg}=c,[,,,k,o]=NB.get(n),v=val(n,tg);
  if(n===52)return run(c.val);
  if(a===A.TRIG){if(n===79)DO.save();else if(n===48){const p=S().presets[S().preset];if(p)put('s',clone(p.s));}else if(n===109)setv(6,0,lastp);return;}
  if(a===A.TOG||a===A.FOL||a===A.MOM)return setv(n,tg,!v);if(a===A.SET)return setv(n,tg,c.val);
  const d=(a===A.DEC?-1:a===A.INC?1:dir)*(c.rev?-1:1);
  if(k==='c')return setv(n,tg,v+d*c.step);
  const z=o.l.length;let x=v;for(let i=0;i<z;i++){x=(x+d+z)%z;if(n!==6||S().presets[x])break;}setv(n,tg,x);
}
async function run(i){const m=S().macros[i];if(!m||running>=0)return;running=i;
  for(const t of m.steps){if(t.wait)await new Promise(q=>setTimeout(q,t.wait));begin();fire(t);commit();}
  running=-1;draw();toast(m.steps.length?m.name+' done':m.name+' has no steps');}
const lit=c=>{if(c.t==='aux'||c.t==='dim')return c.on;const v=val(c.n,c.tg);return c.a===A.EQ?+v===+c.val:c.a===A.ABOVE?v>=c.val:c.a===A.LEVEL?v>NB.get(c.n)[4].a:false;};

/* ---------- 9. Actions ---------- */
const go=p=>{page=p;fxk='';draw();scrollTo(0,0);};
const DO={
  go:i=>go(i),
  input:i=>act(()=>put('source',+i)),link:i=>opts.links[i][1](),mute:()=>act(()=>put('mute',!S().mute)),
  vstep:i=>act(()=>put('vol',Math.max(-60,Math.min(0,S().vol+ +i)))),
  eqc:i=>{eqc=+i;sel=0;draw();},outc:i=>{outc=+i;draw();},sel:i=>{sel=+i;draw();},
  addb:()=>{const fs=C(eqc).bands.map(b=>b.f),f=[1000,100,4000,300,10000,50,2000,500,7000,200].find(f=>!fs.some(g=>Math.abs(Math.log2(g/f))<.4))||1500;const i=Array.from({length:MAXB},(_,i)=>i).find(i=>!C(eqc).bands.some(b=>b.i===i)),l=[...C(eqc).bands,band('pk',f,0,1,i)].sort((a,b)=>a.i-b.i);act(()=>put(`s.c.${eqc}.bands`,l));sel=l.findIndex(b=>b.i===i);draw();},
  delb:()=>act(()=>put(`s.c.${eqc}.bands`,C(eqc).bands.filter((_,i)=>i!==sel)),'Band deleted'),
  flat:()=>act(()=>put(`s.c.${eqc}.bands`,[]),'Bands cleared'),
  head:()=>act(()=>{const c=C(eqc);put(`s.c.${eqc}.gain`,Math.max(-24,Math.floor(-peak(c)*10)/10));}),
  copy:()=>ask(`<h2>Copy EQ from ${esc(title(eqc))}</h2><label>To<select id="cto" name="to">${picks(0).filter(i=>i!==eqc).map(i=>`<option value="${i}">${esc(title(i))}</option>`).join('')}</select></label>`,'Copy',d=>act(()=>put(`s.c.${d.get('to')}.bands`,clone(C(eqc).bands)),'EQ copied')),
  ren:()=>ask(`<h2>Rename output</h2>${(S().s.link[outc>>1]?[outc,outc+1]:[outc]).map(i=>`<label>Output ${i-1}<input type="text" id="r${i}" name="${i}" maxlength="24" required value="${esc(C(i).name)}"></label>`).join('')}`,'Rename',d=>act(()=>{for(const [i,v] of d)if(v.trim())put(`s.c.${i}.name`,v.trim());})),
  lay:k=>act(()=>{const s=clone(S().s);LAY[k][1](s.c);s.link=s.link.map((l,i)=>i?true:l);dev.set('s',s);},`${LAY[k][0]} layout set. Check it at low volume.`),
  save:()=>job(dev.presetSave(S().preset),'Saved'),
  load:i=>{const n=S().presets[i].name,go=()=>{undo=[];return job(dev.presetLoad(+i),`Loaded ${n}`);};return dirty()?ask(`<h2>Load ${esc(n)}?</h2><p>Changes you haven't saved will be lost.</p>`,'Load',go):go();},
  saveto:i=>ask(`<h2>Save to slot ${+i+1}</h2><label>Name<input type="text" id="pn" name="n" maxlength="31" required value="${esc(S().presets[i]?.name||'')}"></label>`,'Save',d=>job(dev.presetSave(+i,d.get('n').trim()||'Preset '+(+i+1)),'Saved')),
  fx:k=>{fxk=k;draw();scrollTo(0,0);},mask:i=>act(()=>put(`s.fx.${fxk}.m.${i}`,!S().s.fx[fxk].m[i])),
  fxdef:()=>act(()=>{const d=fx0()[fxk];d.on=S().s.fx[fxk].on;put('s.fx.'+fxk,d);},'Default settings are back'),
  addc:()=>ctl(-1),editc:i=>ctl(+i),
  press:i=>act(()=>fire(S().cs[i])),turn:x=>{const [i,d]=x.split(':');act(()=>fire(S().cs[i],+d));},auxt:i=>act(()=>put(`cs.${i}.on`,!S().cs[i].on)),
  runm:i=>run(+i),addm:()=>mac(S().macros.findIndex(m=>!m.name)),editm:i=>mac(+i),
  addir:()=>{toast('Press the button on your remote… (simulated)');setTimeout(()=>{const code='NEC 0x'+Math.floor(Math.random()*65536).toString(16).toUpperCase().padStart(4,'0');form(rec0('btn',{name:code}),'ir',`Remote button ${code}`,d=>act(()=>put('ir',[...S().ir,d])));},1200);},
  editir:i=>form(clone(S().ir[i]),'ir','Remote button '+esc(S().ir[i].name),d=>act(()=>put('ir.'+i,d)),()=>act(()=>put('ir',S().ir.filter((_,j)=>j!=i)))),
  pgup:i=>act(()=>{const p=[...S().pages];[p[i-1],p[i]]=[p[i],p[i-1]];put('pages',p);}),pgdel:i=>act(()=>put('pages',S().pages.filter((_,j)=>j!=i))),
  cpy:()=>{navigator.clipboard.writeText($('bak').value).then(()=>toast('Copied'),()=>{$('bak').select();toast('Select the text and copy it');});},
  rest:()=>{let o;try{o=check(migrate(JSON.parse($('bak').value)));}catch(e){return toast('That text is not a settings backup');}act(()=>dev.replace(o),'Settings restored');},
  reset:()=>act(()=>dev.replace(state0()),'Demo settings are back')
};
function ask(html,ok,fn,extra=''){
  const d=$('dlg');d.innerHTML=`<form method="dialog">${html}<div class="row"><button type="button" id="dno">Cancel</button>${extra}<button class="go sp" id="dok">${ok}</button></div></form>`;
  $('dno').onclick=()=>d.close();d.querySelector('form').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);d.close();fn(f);};d.showModal();
}
/* One editor for a wired part, a macro step and a remote button. */
function form(d,mode,head,ok,del,i=-1){
  const all=S().cs.filter((_,j)=>j!==i),dl=$('dlg'),t0=()=>mode==='part'?d.t:mode==='step'?'step':'btn';
  const freeP=()=>{const pool=d.t==='pot'?BOARD.adc:BOARD.free;return pool.filter(p=>{const u=all.filter(c=>c.pins.includes(p));return !u.length||(d.t==='btn'&&u.every(c=>c.t==='btn'&&c.ev!==d.ev));});};
  const auxs=x=>S().cs.map((c,j)=>[j,c]).filter(([,c])=>c.t==='dim'||(x===1&&c.t==='aux')).map(([j,c])=>[j,c.name||`${PARTS[c.t][0]}, GPIO ${c.pins[0]}`]);
  const sel=(l,k,o)=>`<label>${l}<select id="d-${k}" data-d="${k}">${o.map(([v,x])=>`<option value="${v}"${String(d[k])===String(v)?' selected':''}>${esc(x)}</option>`).join('')}</select></label>`;
  const inp=(l,k,a,b,u)=>`<label>${l}${u?`, ${u}`:''}<input type="number" step="any" inputmode="decimal" id="d-${k}" data-d="${k}" min="${a}" max="${b}" value="${d[k]}"></label>`;
  const chk=(l,k)=>`<label class="sw"><input type="checkbox" id="d-${k}" data-d="${k}" ${d[k]?'checked':''}>${l}</label>`;
  const nouns=()=>N.filter(n=>acts(t0(),n[0]).length&&(!n[4].x||auxs(n[4].x).length)&&(n[0]!==52||S().macros.some(m=>m.name)));
  function fix(k){
    if(BOX(d.t)&&mode==='part')return pins();
    if(!nouns().some(n=>n[0]===d.n)){d.n=nouns()[0][0];k='n';}
    const [,,,kd,o]=NB.get(d.n),as=acts(t0(),d.n);if(!as.includes(d.a)){d.a=as[0];k=k||'a';}
    if(k==='n'||k==='t'){d.lo=o.a??0;d.hi=o.b??0;d.step=o.u==='%'?5:1;d.val=kd==='c'?(o.a<0?Math.max(o.a,-20):50):kd==='b'?1:d.n===52?S().macros.findIndex(m=>m.name):0;d.tg=o.x?auxs(o.x)[0][0]:0;}
    if(mode==='part')pins();
  }
  function pins(){const n=PARTS[d.t][1],f=freeP();
    if(d.t==='disp'){const q=PAIRS.filter(p=>p.every(x=>f.includes(x)));if(!q.some(p=>p[0]===d.pins[0]&&p[1]===d.pins[1]))d.pins=q[0]?[...q[0]]:[];return;}
    d.pins=d.pins.slice(0,n).map(p=>f.includes(p)?p:null);for(let j=0;j<n;j++)if(d.pins[j]==null)d.pins[j]=f.find(p=>!d.pins.includes(p));if(d.pins.some(p=>p==null))d.pins=[];}
  function body(){
    let h='';const box=mode==='part'&&BOX(d.t);
    if(mode==='part'){h+=sel('Part','t',Object.entries(PARTS).filter(([k])=>!/ir|disp/.test(k)||!all.some(c=>c.t===k)).map(([k,v])=>[k,v[0]]));if(d.t==='btn')h+=sel('When','ev',EVT.map((e,j)=>[j,e]));}
    if(!box){const [,,,kd,o]=NB.get(d.n),as=acts(t0(),d.n),g=[...new Set(nouns().map(n=>n[2]))];
      h+=`<label>${/led|pwm/.test(d.t)&&mode==='part'?'Shows':'Controls'}<select id="d-n" data-d="n">${g.map(q=>`<optgroup label="${q}">${nouns().filter(n=>n[2]===q).map(n=>`<option value="${n[0]}"${n[0]===d.n?' selected':''}>${n[1]}</option>`).join('')}</optgroup>`).join('')}</select></label>`;
      if(o.o)h+=sel('Output','tg',[0,1,2,3].map(j=>[j,outn(j)]));if(o.x)h+=sel('Which one','tg',auxs(o.x));
      if(as.length>1)h+=sel('Action','a',as.map(a=>[a,VERB(a,kd)]));
      if([A.SET,A.EQ,A.ABOVE].includes(d.a))h+=kd==='c'?inp(d.a===A.ABOVE?'Light above':'Value','val',o.a,o.b,o.u):sel(d.n===52?'Which macro':d.a===A.EQ?'Light when it is':'Set to','val',kd==='b'?[[1,'On'],[0,'Off']]:d.n===52?S().macros.map((m,j)=>[j,m.name]).filter(m=>m[1]):o.l.map((l,j)=>[j,l]));
      if([A.STEP,A.INC,A.DEC].includes(d.a)&&kd==='c')h+=inp('Each step','step',.1,20,o.u);
      if(d.a===A.ADJ)h+=inp('Lowest','lo',o.a,o.b,o.u)+inp('Highest','hi',o.a,o.b,o.u);
      if(mode==='step')h+=inp('Wait before this step','wait',0,60000,'ms');}
    if(mode==='part'){
      const f=freeP();
      if(d.t==='disp')h+=sel('Model','model',MODELS.slice(1).map((m,j)=>[j+1,m]))+`<label>Pins, SDA and SCL<select id="d-pp" data-d="pp">${PAIRS.filter(p=>p.every(x=>f.includes(x))).map(p=>`<option${p[0]===d.pins[0]?' selected':''}>${p.join('/')}</option>`).join('')}</select></label>`;
      else h+=d.pins.map((v,j)=>`<label>${d.pins.length>1?'Pin '+'AB'[j]:'Pin'}<select id="d-p${j}" data-d="p${j}">${f.map(p=>`<option${p===v?' selected':''}>${p}</option>`).join('')}</select></label>`).join('');
      if(!d.pins.length)h+='<p class="warn">No free pins for this part.</p>';
      if(d.t==='dim')h+=inp('Brightness','lev',0,100,'%');
      if(/enc|pot/.test(d.t))h+=chk('Reverse direction','rev');if(d.t==='enc')h+=chk('Faster when spun quickly','acc');
      if(/btn|sw|led|pwm|aux|dim/.test(d.t))h+=chk(/btn|sw/.test(d.t)?'Wired to 3.3 V, not ground':'Active low','inv');
      h+=`<label>Name, optional<input type="text" id="d-name" data-d="name" maxlength="31" value="${esc(d.name)}"></label>`;}
    return h;}
  fix(i<0&&mode==='part'?'t':'');
  dl.innerHTML=`<form method="dialog"><h2>${head}</h2><div id="fb" style="display:grid;gap:14px">${body()}</div><p id="fe" role="alert" style="color:var(--accink)"></p><div class="row"><button type="button" id="dno">Cancel</button>${del?'<button type="button" id="ddel">Remove</button>':''}<button class="go sp" id="dok">Done</button></div></form>`;
  const read=e=>{const k=e.dataset.d;if(k==='pp')d.pins=e.value.split('/').map(Number);else if(/^p\d$/.test(k))d.pins[+k[1]]=+e.value;else d[k]=e.type==='checkbox'?e.checked:k==='t'||k==='name'?e.value:+e.value;return k;};
  $('fb').onchange=e=>{const k=read(e.target);if(k==='name')return;fix(k);const id=e.target.id;$('fb').innerHTML=body();$(id)?.focus();};
  $('dno').onclick=()=>dl.close();if(del)$('ddel').onclick=()=>{dl.close();del();};
  dl.querySelector('form').onsubmit=e=>{e.preventDefault();dl.querySelectorAll('input[data-d]').forEach(read);
    const er=mode==='part'&&!d.pins.length?'There is no free pin for this part.':new Set(d.pins).size<d.pins.length?'Pick two different pins.':d.a===A.ADJ&&d.lo>=d.hi?'Lowest must be below highest.':'';if(er){$('fe').textContent=er;return;}
    d.name=d.name.trim();dl.close();ok(d);};
  if(!dl.open)dl.showModal();
}
function ctl(i){const cur=S().cs[i];form(cur?clone(cur):rec0('btn'),'part',cur?'Edit control':'Add control',d=>act(()=>put('cs',cur?S().cs.map((c,j)=>j===i?d:c):[...S().cs,d])),cur?()=>act(()=>drop(i),'Control removed'):null,i);}
/* Removing a part moves the later ones up, so anything that points at an output follows it. */
function drop(i){const fixr=c=>{if(!NB.get(c.n)[4].x||BOX(c.t))return c;if(c.tg===i)return null;return c.tg>i?{...c,tg:c.tg-1}:c;};const f=l=>l.map(fixr).filter(Boolean);
  const cs=S().cs.filter((_,j)=>j!==i);put('cs',f(cs));put('ir',f(S().ir));put('macros',S().macros.map(m=>({...m,steps:f(m.steps)})));}
/* The macro editor keeps a draft, so Cancel leaves the macro alone. */
function mac(i,m=clone(S().macros[i]),isNew=!S().macros[i].name){
  const d=$('dlg'),back=x=>mac(i,x,isNew);
  d.innerHTML=`<form method="dialog"><h2>${isNew?'Add':'Edit'} macro</h2><label>Name<input type="text" id="mn" maxlength="31" required value="${esc(m.name)}"></label><ul class="list">${m.steps.map((t,j)=>`<li><div>${esc(says(t))}</div><button type="button" data-e="${j}">Edit</button><button type="button" data-u="${j}" ${j?'':'disabled'} aria-label="Move step ${j+1} up">Up</button></li>`).join('')}</ul><button type="button" id="ma" ${m.steps.length>=MAXS?'disabled':''}>Add step</button><div class="row"><button type="button" id="dno">Cancel</button>${isNew?'':'<button type="button" id="ddel">Remove</button>'}<button class="go sp">Done</button></div></form>`;
  const nm=()=>{m.name=$('mn').value;};
  $('dno').onclick=()=>d.close();$('ma').onclick=()=>{nm();form(rec0('step'),'step','Add step',t=>{m.steps.push(t);back(m);});};
  d.querySelectorAll('[data-e]').forEach(b=>b.onclick=()=>{nm();const j=+b.dataset.e;form(clone(m.steps[j]),'step','Edit step',t=>{m.steps[j]=t;back(m);},()=>{m.steps.splice(j,1);back(m);});});
  d.querySelectorAll('[data-u]').forEach(b=>b.onclick=()=>{nm();const j=+b.dataset.u;[m.steps[j-1],m.steps[j]]=[m.steps[j],m.steps[j-1]];back(m);});
  if(!isNew)$('ddel').onclick=()=>{d.close();const hit=c=>!BOX(c.t)&&c.n===52&&c.val===i;act(()=>{for(let j=S().cs.length;j--;)if(hit(S().cs[j]))drop(j);put('ir',S().ir.filter(c=>!hit(c)));put('macros.'+i,{name:'',steps:[]});},'Macro and its buttons removed');};
  d.querySelector('form').onsubmit=e=>{e.preventDefault();nm();m.name=m.name.trim();if(!m.name){$('mn').focus();return;}d.close();act(()=>put('macros.'+i,m));};
  if(!d.open)d.showModal();
}

/* ---------- 10. Events ---------- */
document.addEventListener('click',e=>{const b=e.target.closest('[data-do]');if(b)DO[b.dataset.do](b.dataset.i);},{signal:end.signal});
$('undo').onclick=()=>{if(undo.length){dev.restore(...undo.pop());pend=null;store();draw();toast('Undone');}};
$('gear').onclick=()=>go('device');
$('page').addEventListener('input',e=>{const t=e.target,p=t.dataset.r;if(!p)return;begin();
  const a=+t.dataset.a,b=+t.dataset.b;let v=+t.value;if(t.dataset.log){v=a*(b/a)**(v/1000);v=v>=100?Math.round(v):+v.toFixed(v<20?2:1);}
  put(p,v);const n=$('n-'+p.replace(/\./g,'-'));if(n)n.value=v;live();});
$('page').addEventListener('focusout',()=>{if(held)setTimeout(()=>{if(held&&!pend&&!typing()){held=false;draw();}},50);});
$('page').addEventListener('change',e=>{const t=e.target;if(t.dataset.r){commit();if(page==='fx')draw();return;}
  if(t.id==='pgadd'){if(t.value)act(()=>put('pages',[...S().pages,+t.value]));return;}
  const p=t.dataset.p;if(!p)return;let v;
  if(t.type==='checkbox')v=t.dataset.neg?!t.checked:t.checked;
  else if(t.type==='number'){if(t.value===''||!isFinite(t.value))return draw();v=Math.max(+t.min,Math.min(+t.max,+t.value));}
  else if(p==='name')v=t.value.trim()||S().name;
  else v=t.dataset.c==='n'?+t.value:t.value;
  // A Linkwitz transform keeps its target frequency where other bands keep their gain.
  const kind=/\.bands\.\d+\.t$/.test(p)?p.slice(0,-2):'',was=kind&&get(p);
  act(()=>{put(p,v);
    let m=p.match(/^(s\.c\.\d+\.[hl]p)\.fam$/);if(m&&v!=='off'&&!ORD[v].includes(get(m[1]).ord))put(m[1]+'.ord',4);
    if(kind&&(v==='lt')!==(was==='lt'))put(kind+'.g',v==='lt'?+Math.max(10,get(kind).f*.6).toFixed(1):0);
    m=p.match(/^s\.link\.(\d)$/);if(m)dev.set('s.keep.'+m[1],0);if(m&&v){const i=m[1]*2,a=C(i),b=C(i+1);dev.set('s.c.'+(i+1),{...clone(a),name:b.name,src:b.src,role:b.role});}
  });});
/* Dragging a band on the curve: sideways is frequency, up and down is gain. */
/* The plot itself takes the touch, because its dots are redrawn while they move and a removed
   element would lose the gesture. Touching a dot stops the page scrolling; elsewhere it scrolls. */
let drag=null;
function dot(e){
  if(page!=='eq'||!geo||e.target?.id!=='plot')return -1;
  const r=$('plot').getBoundingClientRect(),X=e.clientX-r.left,Y=e.clientY-r.top;let best=-1,d=28;
  C(eqc).bands.forEach((b,i)=>{const g=GAINED.test(b.t)?b.g:0,q=Math.hypot(geo.x(b.f)-X,geo.y(g)-Y)-(i===sel?4:0);if(q<d){d=q;best=i;}});return best;
}
$('page').addEventListener('touchstart',e=>{const t=e.touches[0];if(drag!==null||dot({target:e.target,clientX:t.clientX,clientY:t.clientY})>=0)e.preventDefault();},{passive:false});
$('page').addEventListener('pointerdown',e=>{if(drag!==null||e.button)return;const i=dot(e);if(i<0)return;sel=i;begin();drag=e.pointerId;$('plot').setPointerCapture(drag);live();});
$('page').addEventListener('mousemove',e=>{const v=$('plot');if(v)v.style.cursor=dot(e)>=0?'grab':'';});
$('page').addEventListener('pointermove',e=>{if(drag!==e.pointerId||!geo)return;const r=$('plot').getBoundingClientRect(),b=C(eqc).bands[sel],p=`s.c.${eqc}.bands.${sel}`;
  const f=20*1000**Math.max(0,Math.min(1,(e.clientX-r.left-geo.L)/(geo.W-geo.L-6)));put(p+'.f',f>=100?Math.round(f):+f.toFixed(1));
  if(GAINED.test(b.t))put(p+'.g',+Math.max(-18,Math.min(18,geo.hi-(e.clientY-r.top-8)/(geo.H-geo.B-8)*(geo.hi-geo.lo))).toFixed(1));live();});
for(const n of ['pointerup','pointercancel'])$('page').addEventListener(n,e=>{if(drag===e.pointerId){drag=null;commit();draw();}});
addEventListener('resize',plot,{signal:end.signal});
/* Meters */
const slow=matchMedia('(prefers-reduced-motion:reduce)');let last=0,raf=0;
function tick(t){if(t-last>(slow.matches?600:66)){last=t;
  if(page==='listen')dev.levels(t/1000)?.forEach((d,i)=>{const m=$('m'+i);if(!m)return;m.style.transform=`scaleX(${Math.max(0,Math.min(1,(d+60)/60))})`;m.className=d>-1?'hot':'';$('d'+i).textContent=d<-60?'\u2212∞':Math.round(d).toString().replace('-','\u2212');});
  if(page==='device'&&dev.live)$('cpu').textContent=cpu();}raf=requestAnimationFrame(tick);}
const typing=()=>/^(number|text|textarea)$/.test(document.activeElement?.type)&&host.contains(document.activeElement);
if(opts.view){const d=opts.view;page=PG[d.page]?d.page:page;fxk=FX[d.fxk]?d.fxk:'';eqc=d.eqc||0;outc=d.outc||2;sel=d.sel||0;}
draw();raf=requestAnimationFrame(tick);
return {
  view:()=>({page,fxk,eqc,outc,sel}),toast,
  /* Something else changed the device. A finger on a control or half-typed text is never taken away. */
  changed(reset){if(reset){undo=[];pend=null;}if(pend||typing()||$('dlg').open){held=true;head();live();}else draw();},
  dispose(){end.abort();cancelAnimationFrame(raf);clearTimeout(tt);host.remove();}
};
}
