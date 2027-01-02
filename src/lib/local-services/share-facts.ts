import {publicPhone,type ShareFact,type ShareInfo} from "../share";
import type {Hours,ServiceRow} from "./catalog";

export const kioskHelpPhone="031-8036-8036";

// Equal published slots can share a label. Blank weekends never inherit a
// holiday or weekday schedule, even when that schedule is 24 hours.
function regularHours(hours:Hours) {
  const labels={weekday:"평일",saturday:"토",sunday:"일",holiday:"공휴일"};
  const slots=new Map<string,string[]>();
  for(const key of Object.keys(labels) as (keyof Hours)[]){
    const time=hours[key];
    if(!time)continue;
    const days=slots.get(time) ?? [];
    days.push(labels[key]);
    slots.set(time,days);
  }
  return [...slots].map(([time,days])=>days.join("·")+" "+(time==="00:00–24:00" ? "24시간" : time)).join(" / ");
}

// Only public, dated catalogue fields belong on the image. The caller supplies
// the public name and address (including entrance, floor or machine location).
export function serviceShareFacts(row:ServiceRow):Required<Pick<ShareInfo,"category"|"facts"|"asOf">> {
  const facts:ShareFact[]=[];
  function add(label:string,value?:string) {
    if(value)facts.push({label,value});
  }
  let category:string;
  switch(row.service){
    case "kiosk":
      category="무인민원발급기";
      add("이용시간",regularHours(row.hours));
      add("발급 서류",row.documents.registry ? "등기사항증명서 발급 가능" : "등기사항증명서 발급 불가");
      if(row.hoursNote) {
        const note=row.hoursNote;
        add("휴무 안내",note==="휴일 미운영" ? "공휴일 휴무" :
          /2.*4.*수요일 정기휴무/.test(note) ? "매월 둘째·넷째 수요일 휴무" : note);
      } else add("시청 대표",kioskHelpPhone);
      break;
    case "shelter":
      category="민방위 대피소";
      add("용도","지진 옥외대피장소와 달라요");
      add("대피 지시","재난문자와 현장 안내를 따라 주세요");
      add("현장 확인","민방위 대피소 표지와 출입구 개방 여부");
      break;
    case "charger":
      category="전동휠체어 급속충전기";
      add("이용시간",regularHours(row.hours));
      add("설비",[row.capacity && "동시 충전 "+row.capacity+"대",row.air && "공기 주입",row.mobile && "휴대전화 충전"].filter(Boolean).join(" · "));
      add("관리 문의",publicPhone(row.phone));
      break;
    case "care":
      category="지역아동센터";
      add("돌봄 신청","센터나 동 행정복지센터에 문의하세요");
      add("상담 준비","아이의 학년과 돌봄이 필요한 시간");
      add("빈자리 문의",publicPhone(row.phone));
      break;
    case "inspection":
      category=row.kind+" 자동차검사소";
      add("검사 항목",row.services.join("·"));
      add("운영시간",row.hoursText);
      add("차종·접수",publicPhone(row.phone));
      break;
    case "ice":
      category="상습 결빙 이력 구간";
      add("구간 길이",row.lengthM.toLocaleString("ko-KR")+"m");
      add("주의 시점","눈비가 그친 뒤 기온이 떨어질 때");
      add("통행 전","현재 결빙·통제 여부는 별도로 확인하세요");
      break;
    case "grit":
      category="도로 제설함";
      add("등록 수량","이 지점에 제설함 "+row.count+"개");
      if(row.detail && !row.detail.includes("제설제 잔량"))add("주변 위치",row.detail);
      add("사용 전","제설제 잔량은 현장에서 확인하세요");
      break;
    case "yellow":
      category="옐로카펫";
      add("용도","어린이가 길을 건너기 전 기다리는 곳");
      if(row.roads.length)add(row.crossingCoincident ? "횡단보도" : "인근 도로",row.roads.join(" · "));
      add("건널 때","현장의 보행 신호를 확인하세요");
      break;
  }
  return {category,facts,asOf:row.asOf};
}
