// Annotations are ours. Attach only to a post still in the publisher's
// public RSS. The full description, images and tracking links stay out.
const notes:Record<string,[string,string]> = {
  "yooa0618/224539127872":["2027-01-01","조용호 시장은 가정마다 건강과 웃음이 가득하길 기원했습니다."],
  "yooa0618/224538304564":["2026-12-31","오산시 종무식에서 직원들에게 고마움을 전했습니다. 시민들의 응원과 쓴소리가 시정의 방향을 잡는 데 도움이 됐다고 밝혔습니다."],
  "yooa0618/224537879326":["2026-12-31","강풍과 궂은 날씨가 예상돼 1월 1일 독산성에서 열기로 한 공식 해맞이 행사를 취소했습니다."],
  "yooa0618/224536914347":["2026-12-31","취업 준비에 어려움을 겪는 청년을 돕는 오산시 사업이 고용노동부 평가에서 2년 연속 우수 이상 등급을 받았습니다."],
  "yooa0618/224527894233":["2026-12-31","오산문화재단 유료회원은 재단이 주최하는 기획공연을 최대 50% 할인받을 수 있습니다."],
  "yooa0618/224534953182":["2026-12-30","1월 1일은 휴관입니다. 1월 5일 오전에는 놀이시설 변경 작업으로 일부 공간 이용이 제한될 수 있습니다."],
  "chajiho5301/224391002473":["2026-08-26","차지호 의원은 자신이 대표 발의한 기후 관련 법안 두 건이 국회 본회의를 통과했다고 전했습니다. 기후과학위원회 설치와 기후위기에 취약한 지역에 대한 지원을 소개했습니다."],
  "chajiho5301/224347738444":["2026-07-15","국회 기후특위에서 폭염 피해를 줄이기 위한 대책을 서두르고 더위에 취약한 사람들을 보호해야 한다고 말했습니다."],
  "chajiho5301/224347716100":["2026-07-15","고용노동부 토론회에서 인공지능이 일하는 방식을 바꾸는 만큼 노동과 사회보장 제도에도 변화가 필요하다고 제안했습니다."],
  "chajiho5301/224338344451":["2026-07-06","오산시와 국내외 전문가들이 기후·보건 분야의 AI 기술을 오산에서 시험하는 방안을 논의했다고 전했습니다."],
};

export function blogSummary(url:string,date:string) {
  if (!url.startsWith("https://blog.naver.com/")) return "";
  const note=notes[url.slice("https://blog.naver.com/".length)];
  return note?.[0]===date ? note[1] : "";
}

// Never relay an arbitrary sentence from an untrusted feed. Short, reviewed
// quotations must still occur in the source excerpt, including punctuation.
const quotes:Record<string,string>={
  "yooa0618/224539127872":"2027년에는 더 많이 듣고 더 부지런히 뛰겠습니다.",
  "yooa0618/224535406969":"새해에도 시민의 목소리에 귀 기울이며 현장에서 늘 함께하겠습니다.",
  "chajiho5301/224347738444":"지금 가장 시급한 과제는 기후적응입니다.",
};
export function blogQuote(url:string,description:string) {
  if (!url.startsWith("https://blog.naver.com/")) return;
  const line=quotes[url.slice("https://blog.naver.com/".length)];
  if (line && description.includes(line)) return line;
}
