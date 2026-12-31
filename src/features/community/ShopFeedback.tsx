"use client";
import { useEffect, useState } from "react";
import { formatDateTime } from "@/lib/format";
import "./feedback.css";

type Report = {
  id:string; kind:"closed"|"construction"; created_at:string; expires_at:string;
  target_id:string; yes_count:number; no_count:number;
};
type Post = {id:string; place_id:string; place_name:string; body:string; created_at:string};
const labels = {closed:"문 닫음",construction:"공사 중"};
type Result = {ok:boolean; status:number; message:string};

async function send(path:"posts"|"reports", data:object, success:string, method="POST"): Promise<Result> {
  try {
    const response = await fetch("/api/"+path,{method,headers:{"Content-Type":"application/json"},
      body:JSON.stringify(data),referrerPolicy:"no-referrer",cache:"no-store"});
    if (response.ok) return {ok:true,status:response.status,message:success};
    const failure=await response.json().catch(()=>null);
    const message=typeof failure?.error==="string" && response.status<500 ? failure.error :
      "지금은 처리할 수 없어요. 잠시 후 다시 시도하세요.";
    return {ok:false,status:response.status,message};
  } catch {
    return {ok:false,status:0,message:"전송 결과를 받지 못했어요. 연결 상태와 목록을 확인하세요."};
  }
}

function useFeedback<T>(url:string,field:"reports"|"posts") {
  const [state,setState] = useState<{rows:T[];failed:boolean}>({rows:[],failed:false});
  const [revision,update] = useState(0);
  const reload=()=>update(n=>n+1);
  useEffect(()=>{
    const controller=new AbortController();
    const read=async()=>{
      try {
        const response=await fetch(url,{signal:controller.signal,cache:"no-store",referrerPolicy:"no-referrer"});
        if (!response.ok) throw Error();
        const data=await response.json();
        if (!Array.isArray(data[field])) throw Error();
        if (!controller.signal.aborted) setState({rows:data[field],failed:false});
      } catch { if (!controller.signal.aborted) setState({rows:[],failed:true}); }
    };
    void read();
    return ()=>controller.abort();
  },[url,field,revision]);
  return {...state,reload};
}

function FeedbackResult({value}:{value?:Result}) {
  return value?<p className="feedback-result" role="status" data-success={value.ok}>{value.message}</p>:null;
}

export function ShopFeedback({id,name}:{id:string;name:string}) {
  const suffix="?placeId="+encodeURIComponent(id);
  const reports=useFeedback<Report>("/api/reports"+suffix,"reports");
  const posts=useFeedback<Post>("/api/posts"+suffix,"posts");
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<Result>();
  const [text,setText]=useState("");
  const [kind,setKind]=useState<keyof typeof labels>();
  const [now,update]=useState(Date.now);
  useEffect(()=>{
    const upcoming=reports.rows.map(r=>Date.parse(r.expires_at)).filter(t=>t>now);
    const tick=()=>update(Date.now());
    const timer=upcoming.length?window.setTimeout(tick,Math.max(0,Math.min(...upcoming)-Date.now()+10)):undefined;
    document.addEventListener("visibilitychange",tick);
    return ()=>{window.clearTimeout(timer);document.removeEventListener("visibilitychange",tick)};
  },[reports.rows,now]);

  const submit=async (payload:object,success:string,post=false) => {
    if(busy) return;
    setBusy(true);
    setResult(undefined);
    const next=await send(post?"posts":"reports",payload,success);
    setBusy(false);
    setResult(next);
    if (next.ok && post) setText("");
    if (!post && (next.ok || next.status===404 || next.status===409)) {
      setKind(undefined);
      reports.reload();
    }
  };
  const active=reports.rows.filter(row=>row.target_id===id && Date.parse(row.expires_at)>now);
  return <section className="shop-feedback" aria-label={name+" 주민 소식"}>
    {(posts.failed || reports.failed) && <button type="button" onClick={()=>{reports.reload();posts.reload()}}>가게 소식을 다시 불러오기</button>}
    {posts.rows.filter(post=>post.place_id===id).map(post=><article key={post.id}>
      <h3>가게 소식</h3>
      <p>{post.body}</p><small>{formatDateTime(post.created_at)} 제안</small>
    </article>)}
    {active.map(row=><article key={row.id}>
      <h3>주민 제보 · {labels[row.kind]}</h3>
      <small>{formatDateTime(row.created_at)} 등록 · 6시간 동안 표시</small>
      <div className="feedback-buttons">
        {(["yes","no"] as const).map(vote=><button key={vote} type="button" disabled={busy}
          onClick={()=>void submit({report_id:row.id,vote},"의견을 반영했어요.")}>
          {vote==="yes"?"맞아요 "+row.yes_count:"아니에요 "+row.no_count}
        </button>)}
        <button type="button" disabled={busy} onClick={()=>void submit({report_id:row.id,flag:true},"신고를 접수했어요.")}>신고</button>
      </div>
    </article>)}
    <details>
      <summary>가게 상황 알리기</summary>
      <p>이 가게에서 직접 본 상황을 선택하세요. 등록하면 다른 주민에게 6시간 동안 보여요.</p>
      <div className="feedback-buttons">
        {(["closed","construction"] as const).map(k=><button key={k} type="button" disabled={busy} aria-pressed={kind===k}
          onClick={()=>setKind(k)}>{labels[k]}</button>)}
      </div>
      {kind && <button className="feedback-send" type="button" disabled={busy}
        onClick={()=>void submit({kind,target_id:id},"제보를 등록했어요.")}>{name} · {labels[kind]} 제보하기</button>}
    </details>
    <details>
      <summary>가게 소식 제안하기</summary>
      <form onSubmit={event=>{
        event.preventDefault();
        if (text.trim()) void submit({place_id:id,body:text},"검토를 요청했어요. 승인된 소식만 공개돼요.",true);
      }}>
        <label>검토 후 공개할 내용
          <textarea value={text} onChange={e=>setText(e.target.value)} rows={3} required maxLength={200} />
        </label>
        <small>개인정보, 연락처, 주소와 링크는 빼 주세요. {text.length}/200자</small>
        <button className="feedback-send" disabled={busy||!text.trim()} type="submit">검토 요청</button>
      </form>
    </details>
    <FeedbackResult value={result}/>
  </section>;
}

export function LocalReview() {
  const pending=useFeedback<Post>("/api/posts?review=1","posts");
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<Result>();
  const review=async (id:string,status:"published"|"rejected")=>{
    if (busy) return;
    setBusy(true);
    const next=await send("posts",{id,status},status==="published"?"공개했어요.":"반려했어요.","PATCH");
    setResult(next);
    setBusy(false);
    if (next.ok || next.status===404) pending.reload();
  };
  if (!pending.rows.length && !pending.failed && !result) return null;
  return <section className="shop-feedback" aria-label="가게 소식 검토">
    <h3>가게 소식 검토</h3><FeedbackResult value={result}/>
    {pending.failed && <button type="button" onClick={pending.reload}>제안 다시 불러오기</button>}
    {pending.rows.map(post=><article key={post.id}>
      <strong>{post.place_name}</strong><p>{post.body}</p>
      <div className="feedback-buttons">
        <button type="button" disabled={busy} onClick={()=>void review(post.id,"published")}>공개</button>
        <button type="button" disabled={busy} onClick={()=>void review(post.id,"rejected")}>반려</button>
      </div>
    </article>)}
  </section>;
}
