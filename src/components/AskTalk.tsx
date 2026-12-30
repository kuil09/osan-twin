"use client";
import {useState} from "react";

export function AskTalk({question}:{question:string}) {
  const [message,setMessage]=useState("");
  return <details className="talk-help">
    <summary>톡톡박사에 물어보기</summary>
    <p className="small">질문을 복사해 톡톡박사에 붙여넣으세요. 자동 전송되지 않습니다.</p>
    <p>{question}</p>
    <button type="button" onClick={async()=>{
      try{await navigator.clipboard.writeText(question);setMessage("복사했습니다.")}
      catch{setMessage("위 질문을 직접 선택해 복사하세요.")}
    }}>질문 복사</button>
    <a href="https://ai4all.kakao.com/" target="_blank" rel="noreferrer">톡톡박사 열기</a>
    <span role="status">{message}</span>
  </details>;
}
