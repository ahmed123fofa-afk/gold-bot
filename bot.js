process.env.TG_TOKEN=((process.env.TG_TOKEN||'').replace(/Ø/g,'0').replace(/\s/g,'').match(/\d{8,12}:[\w-]{35}/)||[''])[0];console.log('Token found:',process.env.TG_TOKEN?'YES':'NO');
// Gold signal bot: same rules as the app (15 min, 4 confirmations, reward 2, killzones, $10 risk)
const set={kz:{checked:true},need:{value:4},rr:{value:2}};
const $=id=>set[id];
const RISK=10;
function prep(d){
 let f=d[0].c,s=d[0].c;
 d.forEach((x,i)=>{
  f+=(x.c-f)*2/51; s+=(x.c-s)*2/201; x.f=f; x.s=s;
  const a=d.slice(Math.max(0,i-13),i+1);
  x.atr=a.reduce((m,y)=>m+y.h-y.l,0)/a.length;
 });
}
// Swing points use only candles up to i, so the backtest cannot see the future
function swing(d,i,key,cmp){
 for(let j=i-2;j>Math.max(2,i-60);j--){
  if([j-2,j-1,j+1,j+2].every(n=>cmp(d[j][key],d[n][key]))) return {j,v:d[j][key]};
 }
}
function signal(d,i){
 const x=d[i]; if(i<200) return null;
 const h=new Date(x.t).getUTCHours();
 if($('kz').checked && !((h>=7&&h<10)||(h>=12&&h<15))) return null;
 const up=x.f>x.s, q=up?1:-1;
 const why=[];
 const ext=up?'l':'h', opp=up?'h':'l';
 const beyond=(a,b)=>up?a<b:a>b;
 // ICT: liquidity sweep in the last 5 candles
 for(let n=i-4;n<=i;n++){const w=swing(d,n-1,ext,beyond);
  if(w&&beyond(d[n][ext],w.v)&&!beyond(d[n].c,w.v)){why.push('ICT liquidity sweep');break}}
 // SMC: break of structure in the last 10 candles
 for(let n=i-9;n<=i;n++){const w=swing(d,n-1,opp,(a,b)=>up?a>b:a<b);
  if(w&&(d[n].c-w.v)*q>0&&(d[n-1].c-w.v)*q<=0){why.push('SMC break of structure');break}}
 // FVG: price returns into a recent fair value gap
 for(let n=i-12;n<i;n++){
  const near=up?d[n-2].h:d[n-2].l, far=up?d[n].l:d[n].h;
  if((far-near)*q>x.atr*0.2 && beyond(x[ext],far) && (x.c-near)*q>0){why.push('Fair value gap retest');break}}
 // MSNR: rejection of a close-based swing level
 const lv=swing(d,i-3,'c',beyond);
 if(lv&&beyond(x[ext],lv.v+q*x.atr*0.2)&&(x.c-lv.v)*q>0&&(x.c-x.o)*q>0) why.push('MSNR level rejection');
 // Order block: return to the last opposite candle before a strong move
 for(let n=i-12;n<i-1;n++){const o=d[n];
  if((o.c-o.o)*q<0&&(d[n+1].c-d[n+1].o)*q>x.atr&&beyond(x[ext],o[opp])&&(x.c-o[ext])*q>0){why.push('Order block');break}}
 // OTE: close in the discount (buy) or premium (sell) half of the range
 const rg=d.slice(i-40,i+1),hi=Math.max(...rg.map(y=>y.h)),lo=Math.min(...rg.map(y=>y.l));
 if((x.c-(hi+lo)/2)*q<0) why.push('Discount or premium zone');
 // EMA 50 pullback
 if(beyond(x[ext],x.f)&&(x.c-x.f)*q>0) why.push('EMA pullback');
 // RSI 14 turning with the trend
 const rsi=k=>{let g=0,l=0;for(let n=k-13;n<=k;n++){const c=d[n].c-d[n-1].c;c>0?g+=c:l-=c}return 100*g/(g+l||1)};
 if((rsi(i)-rsi(i-1))*q>0&&(rsi(i-1)-50)*q<0) why.push('RSI turn');
 // Engulfing candle
 const pc=d[i-1];
 if((x.c-x.o)*q>0&&(pc.c-pc.o)*q<0&&(x.c-pc.o)*q>0) why.push('Engulfing candle');
 // Asian range sweep (00:00 to 06:00 UTC)
 const day=new Date(x.t).toISOString().slice(0,10);
 const asia=d.slice(Math.max(0,i-300),i).filter(y=>new Date(y.t).toISOString().startsWith(day)&&new Date(y.t).getUTCHours()<6);
 if(h>=7&&asia.length){const a=up?Math.min(...asia.map(y=>y.l)):Math.max(...asia.map(y=>y.h));
  if(beyond(x[ext],a)&&(x.c-a)*q>0) why.push('Asian range sweep')}
 if(why.length<+$('need').value) return null;
 const r=d.slice(i-9,i+1).map(y=>y[ext]);
 const sl=(up?Math.min(...r):Math.max(...r))-q*x.atr*0.3;
 const risk=(x.c-sl)*q; if(risk<=0) return null;
 return {q,entry:x.c,sl,tp:x.c+q*risk*+$('rr').value,risk,why};
}

async function send(text){
 const r=await fetch(`https://api.telegram.org/bot${process.env.TG_TOKEN.match(/\d+:[\w-]{30,}/)}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:process.env.TG_CHAT,text})});
 if(!r.ok) throw Error('Telegram error '+r.status+': check TG_TOKEN and TG_CHAT');
}
async function main(){
 const j=await (await fetch(`https://api.twelvedata.com/time_series?symbol=XAU/USD&interval=15min&outputsize=5000&timezone=UTC&apikey=${process.env.TD_KEY}`)).json();
 if(!j.values) throw Error(j.message||'No data');
 const open=t=>{const z=new Date(t),w=z.getUTCDay(),h=z.getUTCHours();return !(w===6||(w===0&&h<23)||(w===5&&h>=22))};
 const d=j.values.reverse().map(v=>({t:Date.parse(v.datetime.replace(' ','T')+'Z'),o:+v.open,h:+v.high,l:+v.low,c:+v.close})).filter(x=>x.t+9e5<=Date.now()&&open(x.t));
 if(d.length<250) throw Error('Not enough candles');
 prep(d);
 const i=d.length-1, age=(Date.now()-d[i].t-9e5)/60000, s=age<=20?signal(d,i):null;
 if(s) await send(`GOLD ${s.q>0?'BUY':'SELL'} (demo)\nEntry ${s.entry.toFixed(2)}\nStop loss ${s.sl.toFixed(2)}\nTake profit ${s.tp.toFixed(2)}\nLot ${(RISK/(s.risk*100)).toFixed(3)}\n${s.why.join(', ')}\nCandle closed ${Math.round(age)} min ago. Check the price before entering.`);
 else if(process.env.TEST==='true') await send(`Bot works. Last price ${d[i].c.toFixed(2)}. No trade now.`);
 console.log(s?'Signal sent':'No signal');
}
main().catch(e=>{console.error(e.message);process.exit(1)});
// TP and SL messages
async function results(){
 const j=await (await fetch(`https://api.twelvedata.com/time_series?symbol=XAU/USD&interval=15min&outputsize=5000&timezone=UTC&apikey=${process.env.TD_KEY}`)).json();
 if(!j.values) throw Error(j.message||'No data');
 const open=t=>{const z=new Date(t),w=z.getUTCDay(),h=z.getUTCHours();return !(w===6||(w===0&&h<23)||(w===5&&h>=22))};
 const d=j.values.reverse().map(v=>({t:Date.parse(v.datetime.replace(' ','T')+'Z'),o:+v.open,h:+v.high,l:+v.low,c:+v.close})).filter(x=>x.t+9e5<=Date.now()&&open(x.t));
 prep(d);
 const i=d.length-1;
 if((Date.now()-d[i].t-9e5)/60000>20) return;
 for(let k=Math.max(200,i-1000);k<i;k++){
  const s=signal(d,k); if(!s) continue;
  for(let n=k+1;n<=i;n++){
   const lost=s.q>0?d[n].l<=s.sl:d[n].h>=s.sl, won=s.q>0?d[n].h>=s.tp:d[n].l<=s.tp;
   if(lost||won){
    if(n===i) await send(`${lost?'❌ SL hit':'✅ TP hit'}\nGOLD ${s.q>0?'BUY':'SELL'} from ${s.entry.toFixed(2)} (${new Date(d[k].t+9e5).toISOString().slice(0,16).replace('T',' ')} UTC)\n${lost?'Stop loss '+s.sl.toFixed(2):'Take profit '+s.tp.toFixed(2)}`);
    break;
   }
  }
 }
}
results().catch(e=>{console.error(e.message);process.exitCode=1});
