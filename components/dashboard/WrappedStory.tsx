"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, X, Pause, Play, Volume2, VolumeX, Download } from "lucide-react";
import { year, type Wrapped } from "@/lib/wrapped";

type Scene = { id:string; title:string; value:string; detail:string; pose:string; color:string };
const format = (n:number) => n.toLocaleString("id-ID");
function scenes(d: Wrapped): Scene[] {
  const result = [{id:"opening",title:"Eureka Wrapped",value:String(year),detail:d.days ? "Tahun belajarmu bersama Momo." : "Perjalanan belajarmu baru dimulai.",pose:"wave",color:"violet"}];
  if (d.days) result.push({id:"days",title:"Kamu datang belajar selama",value:format(d.days),detail:"hari aktif tahun ini",pose:"wave",color:"lime"});
  if (d.topics.length) result.push({id:"topics",title:"Topik catatan teratasmu",value:d.topics[0][0],detail:d.topics.slice(1).map(t=>t[0]).join(" · ") || "Dari catatan yang kamu buat tahun ini.",pose:"read",color:"ink"});
  if (d.features.length) result.push({id:"feature",title:"Aktivitas yang paling sering tercatat",value:d.features[0][0],detail:format(d.features[0][1])+" aktivitas",pose:"read",color:"peach"});
  if (d.days) result.push({id:"streak",title:"Rangkaian belajar terpanjangmu",value:format(d.streak),detail:"hari berturut-turut",pose:"star",color:"ink"});
  result.push({id:"summary",title:"Eureka Wrapped",value:d.days ? "Tahunmu." : "Bab pertama.",detail:d.days ? "Perjalanan belajar dalam angka." : "Mulai dari satu pertanyaan untuk Momo.",pose:"star",color:"violet"});
  return result;
}

function Count({value}:{value:string}) {
  const ref=useRef<HTMLSpanElement>(null);
  useEffect(()=>{
    if (!/^\d+$/.test(value) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start=performance.now();
    let frame=0;
    function tick(now:number) {
      const t=Math.min(1,(now-start)/620);
      if(ref.current) ref.current.textContent=format(Math.round(Number(value)*(1-(1-t)**3)));
      if(t<1) frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[value]);
  return <span ref={ref}>{value}</span>;
}

function shareMetrics(d: Wrapped) {
  return [{label:"hari aktif",n:d.days},{label:"hari beruntun",n:d.streak},{label:"catatan",n:d.notes},{label:"XP",n:d.xp}];
}

async function exportStory(d: Wrapped, topic:boolean, selected:string[]) {
  const c=document.createElement("canvas"); c.width=1080; c.height=1920;
  const g=c.getContext("2d"); if(!g) throw Error();
  const mascot=new Image(); mascot.src="/wrapped/star.webp"; await mascot.decode();
  g.fillStyle="#5424c6"; g.fillRect(0,0,1080,1920);
  g.fillStyle="#8752da"; for(let y=0;y<1920;y+=20) for(let x=0;x<1080;x+=20) if(y<110 || y>1800) g.fillRect(x+(y%40)/2,y,7,7);
  g.textAlign="center"; g.fillStyle="#f7efdf"; g.font="bold 72px sans-serif"; g.fillText("Eureka Wrapped",540,275);
  g.font="bold 172px Georgia"; g.fillText(String(year),540,450);
  g.drawImage(mascot,320,520,440,440*mascot.height/mascot.width);
  const lines=shareMetrics(d).filter(m=>selected.includes(m.label)).map(m=>format(m.n)+" "+m.label);
  if(topic && d.topics.length) lines.push(d.topics[0][0]);
  g.font="bold 66px sans-serif"; lines.forEach((s,i)=>g.fillText(s,540,1130+i*125,880));
  g.font="36px sans-serif";g.fillText("eureka-ai.web.id",540,1740);
  const blob=await new Promise<Blob>((ok,no)=>c.toBlob(b=>b?ok(b):no()));
  const url=URL.createObjectURL(blob); const link=document.createElement("a");link.href=url;link.download="Eureka-Wrapped-2026.png";link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}

export default function WrappedStory({data}:{data:Wrapped}) {
  const cards=scenes(data);
  const [selected,setSelected]=useState(["hari aktif","hari beruntun","catatan"]);
  const [i,setI]=useState(0), [paused,setPaused]=useState(false), [held,setHeld]=useState(false), [muted,setMuted]=useState(true);
  const [hidden,setHidden]=useState(false),[reduced,setReduced]=useState(false),[topic,setTopic]=useState(false),[exporting,setExporting]=useState(false),[error,setError]=useState("");
  const bar=useRef<HTMLSpanElement>(null), elapsed=useRef(0),audio=useRef<AudioContext|null>(null);
  const rail=useRef<HTMLDivElement>(null);
  const origin=useRef<{x:number;y:number;t:number;pointer:number}|null>(null);
  function releaseDrag() {
    origin.current=null;
    rail.current?.style.removeProperty("--pull");
    rail.current?.removeAttribute("data-dragging");
    setHeld(false);
  }
  const last=i===cards.length-1;
  useEffect(()=>{
    const pref=matchMedia("(prefers-reduced-motion: reduce)");
    const update=()=>setReduced(pref.matches), visibility=()=>setHidden(document.hidden);
    update(); visibility(); pref.addEventListener("change",update);document.addEventListener("visibilitychange",visibility);
    return ()=>{pref.removeEventListener("change",update);document.removeEventListener("visibilitychange",visibility);void audio.current?.close();audio.current=null;};
  },[]);
  useEffect(()=>{elapsed.current=0; if(bar.current)bar.current.style.transform="scaleX(0)";},[i]);
  useEffect(()=>{
    if(last || paused || held || hidden || reduced) return;
    let frame=0, prev=performance.now();
    function tick(now:number){elapsed.current+=now-prev;prev=now;
      if(bar.current)bar.current.style.transform="scaleX("+Math.min(1,elapsed.current/6200)+")";
      if(elapsed.current>=6200)setI(v=>Math.min(cards.length-1,v+1));else frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);return ()=>cancelAnimationFrame(frame);
  },[i,last,paused,held,hidden,reduced,cards.length]);
  useEffect(()=>{
    const ctx=audio.current;if(muted || !ctx || ctx.state!=="running") return;
    const o=ctx.createOscillator(),g=ctx.createGain();o.frequency.value=392+i*49;
    g.gain.setValueAtTime(.045,ctx.currentTime);g.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.14);
    o.connect(g).connect(ctx.destination);o.start();o.stop(ctx.currentTime+.15);
  },[i,muted]);
  const go=(n:number)=>setI(Math.max(0,Math.min(cards.length-1,n)));
  return <main className="wr-shell" onKeyDown={e=>{
    if(e.target instanceof HTMLInputElement) return;
    if(["ArrowLeft","ArrowUp","ArrowRight","ArrowDown"].includes(e.key)){
      e.preventDefault();go(i+(e.key==="ArrowLeft"||e.key==="ArrowUp"?-1:1));
    }
  }}>
    <div className="wr-viewport"><div className="wr-rail" ref={rail} style={{translate:"0 calc("+(-i*100)+"% + var(--pull, 0px))"}}>
    {cards.map((card,index)=>{
      const active=index===i, finalCard=index===cards.length-1;
      return <section key={card.id} inert={!active} aria-hidden={!active} data-active={active} className={"wr-story "+card.color} aria-label="Eureka Wrapped 2026">
      <header><div className="wr-tracks" aria-hidden>{cards.map((s,n)=><i key={s.id}><span ref={active && n===i?bar:undefined} style={{transform:"scaleX("+(n<i || (last && n===i)?1:0)+")"}}/></i>)}</div>
      <div className="wr-tools"><b>eureka!</b><button aria-label={muted?"Aktifkan suara":"Matikan suara"} onClick={()=>{if(muted){try{audio.current??=new AudioContext();void audio.current.resume().catch(()=>{});}catch{return;}}setMuted(!muted);}}>{muted?<VolumeX/>:<Volume2/>}</button>{!last && !reduced && <button onClick={()=>setPaused(!paused)} aria-label={paused?"Putar":"Jeda"}>{paused?<Play/>:<Pause/>}</button>}<Link href="/dashboard-v2" aria-label="Tutup Wrapped"><X/></Link></div></header>
      <article className={"wr-stage "+card.id}
        onPointerDown={e=>{
          if(!e.isPrimary || e.button!==0)return;
          origin.current={x:e.clientX,y:e.clientY,t:performance.now(),pointer:e.pointerId};
          e.currentTarget.setPointerCapture(e.pointerId);setHeld(true);
        }}
        onPointerMove={e=>{
          const start=origin.current, track=rail.current;
          if(!start || start.pointer!==e.pointerId || !track || reduced)return;
          const dy=e.clientY-start.y;
          if(Math.abs(dy)<4 || Math.abs(dy)<Math.abs(e.clientX-start.x))return;
          const blocked=(dy>0 && i===0)||(dy<0 && last);
          const h=track.clientHeight;
          track.setAttribute("data-dragging","");
          track.style.setProperty("--pull",Math.max(-h,Math.min(h,dy*(blocked ? .14 : 1)))+"px");
        }}
        onLostPointerCapture={()=>{if(origin.current)releaseDrag();}}
        onPointerCancel={releaseDrag}
        onPointerUp={e=>{
          const start=origin.current;if(!start || start.pointer!==e.pointerId)return;
          const dy=e.clientY-start.y,dx=e.clientX-start.x,ms=performance.now()-start.t;
          releaseDrag();
          const distance=Math.abs(dy)>=Math.abs(dx)?dy:dx;
          if(Math.abs(distance)>Math.min(78,e.currentTarget.clientHeight*.16) || (Math.abs(distance)>20 && Math.abs(distance)/Math.max(ms,1)>.45))go(i+(distance<0?1:-1));
          else if(Math.max(Math.abs(dx),Math.abs(dy))<8 && ms<300 && !last){
            const box=e.currentTarget.getBoundingClientRect();go(i+(e.clientX<box.left+box.width*.35?-1:1));
          }
        }}>
      <h1>{card.title}</h1><strong className="wr-value">{card.id==="days"||card.id==="streak"?(active?<Count value={card.value}/>:<span>{card.value}</span>):card.value}</strong><p>{card.detail}</p>
      {card.id==="days" && <div className="wr-chart" aria-label="Hari aktif per bulan">{data.months.map((v,k)=><div key={k} title={format(v)+" hari"}><i style={{height:Math.max(2,v/Math.max(1,...data.months)*64)+"px",animationDelay:k*30+"ms"}}/><small>{"JFMAMJJASOND"[k]}</small></div>)}</div>}
      <img className="wr-momo" src={"/wrapped/"+card.pose+".webp"} draggable={false} alt=""/>
      {finalCard && <div className="wr-stats">{shareMetrics(data).filter(m=>selected.includes(m.label)).map(({n,label})=><div key={label}><b>{n}</b><small>{label}</small></div>)}</div>}
      </article>
      <footer>{finalCard && <div className="wr-export"><details><summary>Pilih statistik Story</summary><fieldset><legend>Tampilkan hingga tiga statistik</legend>{shareMetrics(data).map(({label})=><label key={label}><input type="checkbox" checked={selected.includes(label)} disabled={selected.includes(label)?selected.length===1:selected.length===3} onChange={e=>setSelected(e.target.checked?[...selected,label]:selected.filter(s=>s!==label))}/>{label}</label>)}</fieldset></details>{data.topics.length>0 && <label><input type="checkbox" checked={topic} onChange={e=>setTopic(e.target.checked)}/> Sertakan topik teratas di Story</label>}<button disabled={exporting} onClick={async()=>{setExporting(true);setError("");try{await exportStory(data,topic,selected);}catch{setError("Gambar gagal disimpan. Coba lagi.");}finally{setExporting(false);}}}><Download size={18}/>{exporting?"Menyiapkan…":"Simpan untuk Story"}</button>{error && <small role="alert">{error}</small>}</div>}
      <nav aria-label="Halaman Wrapped"><button aria-label="Sebelumnya" disabled={!i} onClick={()=>go(i-1)}><ChevronLeft/></button><span aria-live="polite">{index+1} / {cards.length}</span><button aria-label={last?"Putar ulang":"Berikutnya"} onClick={()=>go(last?0:i+1)}>{last?"Ulangi":<ChevronRight/>}</button></nav></footer>
    </section>;})}</div></div></main>;
}