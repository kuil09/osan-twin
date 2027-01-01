// Notes written from the individual speaker turns and sponsorship fields,
// reviewed 2027-01-01. Attendance or appearing in a group photo isn't a turn.
type Statement = { date:string; minutes:number; title:string; summary:string };
type Proposal = { date:string; uid:number; title:string; joint?:boolean };
const records: Record<string,{statement:Statement; bill:Proposal}> = {
  김종욱:{
    statement:{date:"2026-11-25",minutes:4118,title:"2027년 예산, 필요한 곳에 먼저 쓰도록",
      summary:"정례회 개회사에서 해마다 관행적으로 잡는 예산이 있는지 살피고, 시민에게 필요한 사업부터 배정했는지 검토해 달라고 요청했습니다."},
    bill:{date:"2026-10-02",uid:4055,title:"오산시의회 인사청문회 조례 개정안"},
  },
  정윤영:{
    statement:{date:"2026-12-04",minutes:4119,title:"청사 출입 장치 이용 상황과 남은 임차 기간",
      summary:"출입 장치가 자주 꺼져 있다며 실제 이용 상황을 짚고, 임차 계약이 얼마나 남았는지 물었습니다."},
    bill:{date:"2026-07-10",uid:3962,title:"오산시 인공지능 기본 조례 개정안",joint:true},
  },
  조미선:{
    statement:{date:"2026-12-04",minutes:4119,title:"세대가 함께 체험하는 평화 교육 제안",
      summary:"평화통일골든벨을 실질적인 교육 기회로 만들고, 평화한마당에는 모든 연령이 참여할 수 있는 체험을 마련해 달라고 요청했습니다."},
    bill:{date:"2026-08-21",uid:4006,title:"발달장애인의 사회활동 배상책임보험 지원 조례안"},
  },
  유종대:{
    statement:{date:"2026-12-21",minutes:4120,title:"대형 사업, 행사 이후의 비용까지 따져야",
      summary:"7분 자유발언에서 경기도종합체육대회가 끝난 뒤의 재정 부담을 검토했는지 물었습니다. 시의 재정 운영을 투명하게 공개해 달라고 요구했습니다."},
    bill:{date:"2026-08-21",uid:4018,title:"예산결산특별위원회 구성 결의안"},
  },
  박창선:{
    statement:{date:"2026-12-02",minutes:4117,title:"벌음동 일대 병목 구간 조사 제안",
      summary:"벌음동 일대와 주요 연결도로의 교통량을 조사해 교차로 정비와 부분 확장을 단계적으로 추진하자고 제안했습니다."},
    bill:{date:"2026-08-21",uid:4007,title:"찾아가는 보건복지서비스 활성화 조례안"},
  },
  김상미:{
    statement:{date:"2026-12-04",minutes:4119,title:"시청 전산망에 남는 노후 장비 점검",
      summary:"기술 지원이 끝난 장비가 고장 나면 홈페이지가 멈출 수 있다며, 예산안대로 두 대를 교체한 뒤에도 몇 대가 더 남는지 물었습니다."},
    bill:{date:"2026-08-21",uid:4008,title:"경기도종합체육대회 지원 조례안"},
  },
  권혁만:{
    statement:{date:"2026-12-04",minutes:4119,title:"AI 심리상담 기기, 도입 뒤에도 개선할 수 있나",
      summary:"도입 효과를 검증할 필요가 있다고 지적하고, 새 프로그램이 나왔을 때 기기를 업데이트할 수 있는지 물었습니다."},
    bill:{date:"2026-08-21",uid:4012,title:"개인형 이동장치 이용 안전 조례 개정안"},
  },
  김민희:{
    statement:{date:"2026-12-04",minutes:4119,title:"통장단·주민자치위원 연수를 당일 일정으로",
      summary:"예산 부담을 줄이기 위해 1박 2일 연수를 당일 일정으로 바꾸는 방안을 주민들에게 설명하고 양해를 구하자고 제안했습니다."},
    bill:{date:"2026-08-21",uid:4013,title:"식품 기부 활성화와 지원에 관한 조례안"},
  },
};

export function councilRecords(name:string,profile:string,today:string) {
  const id=profile.match(/^https:\/\/www\.osancouncil\.go\.kr\/council\/member\/(\d{5})\/main\.do$/)?.[1];
  if (!id || !Object.hasOwn(records,name)) return [];
  const {statement,bill}=records[name];
  const base="https://www.osancouncil.go.kr/council/";
  return [
    {kind:"시의회 발언 요약",date:statement.date,title:statement.title,summary:statement.summary,
      url:base+"viewer/minutes/"+statement.minutes+".do?mem_sch="+id,action:"회의록"},
    {kind:bill.joint?"공동 발의":"대표 발의",date:bill.date,title:bill.title,summary:"",
      url:base+"assembly/minutes/billview.do?uid="+bill.uid,action:"의안"},
  ].filter(row=>row.date<=today);
}
