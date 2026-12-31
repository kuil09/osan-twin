import type { Site } from "./sites";

export const landmarks: Site[] = [
  {
    id:"osan-stadium", name:"오산종합운동장", model:"stadium", category:"체육시설",
    lat:37.1573642158621, lon:127.07412366465, address:"경기도 오산시 경기동로 15",
    url:"https://www.osuc.or.kr/cms/content/view/229", coordSource:"https://www.osuc.or.kr/cms/content/view/236",
    note:"", phone:"031-371-1880",
  },
  {
    id:"osan-fire", name:"오산소방서", model:"fire", category:"소방서",
    lat:37.1753074, lon:127.053823, address:"경기도 오산시 문헌공로 30", phone:"031-8059-7119",
    url:"https://119.gg.go.kr/osan/prog/direction/dirct.do?menuId=os_006_007",
    coordSource:"https://findby.co.kr/details/18110-413703198048-st-652c0f64f27008be2c5f2945",
    note:"화재·구조·구급 신고는 119로 전화해 주세요.",
  },
  {
    id:"osan-police", name:"오산경찰서", model:"police", category:"경찰서",
    lat:37.153602, lon:127.082252, address:"경기도 오산시 동부대로 596", phone:"182",
    url:"https://ggpolice.go.kr/os/index.do",
    coordSource:"https://www.openstreetmap.org/?mlat=37.153602&mlon=127.082252#map=18/37.153602/127.082252",
    note:"경찰 민원 상담은 182, 긴급 신고는 112로 전화해 주세요.",
  },
  {
    id:"gwollisa", name:"오산 궐리사", model:"shrine", category:"문화유산",
    lat:37.159032, lon:127.062298, address:"경기도 오산시 궐동 147",
    url:"https://encykorea.aks.ac.kr/Article/E0038311",
    coordSource:"https://dh.aks.ac.kr/Edu/wiki/index.php/오산_궐리사",
    note:"정조가 공자의 영정을 모시기 위해 세운 사당이에요. 앞마당의 은행나무에는 제자들에게 공부를 독려하던 공서린의 이야기가 전해져요.",
  },
  {
    id:"doksanseong", name:"독산성과 세마대지", model:"fortress", category:"문화유산",
    lat:37.1828, lon:127.019, address:"경기도 오산시 지곶동 155",
    url:"https://korean.visitkorea.or.kr/detail/rem_detail.do?cotid=85f34942-0f71-4a42-b677-5515c7f71970",
    coordSource:"https://oscc.or.kr/heritage/1087",
    note:"성벽을 따라 걸으면 오산 시내와 수원, 화성 방면을 내려다볼 수 있어요.",
  },
  {
    id:"geumam-dolmens", name:"금암리 지석묘군", model:"dolmen", category:"문화유산",
    lat:37.17235, lon:127.04895, address:"경기도 오산시 수목원로 449 (금암동)", phone:"031-8036-7648",
    url:"https://access.visitkorea.or.kr/ms/detail.do?cotId=7326c965-c984-480d-bb09-df3282c5cc0b",
    coordSource:"https://www.data.go.kr/data/15012890/standard.do",
    note:"고인돌공원 안에 흩어져 있는 청동기시대 무덤을 살펴볼 수 있어요.",
  },
  {
    id:"osan-college-station", model:"station", name:"오산대역", category:"수도권 전철 1호선",
    lat:37.16944, lon:127.06306, address:"경기도 오산시 청학로 236",
    url:"https://www.korail.com/", coordSource:"https://ko.wikipedia.org/wiki/오산대역", note:"",
  },
  {
    id:"sema-station", model:"station", name:"세마역", category:"수도권 전철 1호선",
    lat:37.1875, lon:127.04333, address:"경기도 오산시 세마역로 88",
    url:"https://www.korail.com/", coordSource:"https://ko.wikipedia.org/wiki/세마역", note:"",
  },
];
