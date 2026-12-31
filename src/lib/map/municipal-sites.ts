import { facilities } from "./municipal";
import type { Site } from "./sites";

// Coordinates of separate public buildings are part of the facility directory.
// Tenants sharing a building appear in its details without stamping it twice.
const doors: [string,string,string,string,string?][] = [
  ["오산아이드림센터","osan-idream","playroom","어린이 놀이체험"],
  ["오산미니어처빌리지","osan-miniature-village","miniature","가족 전시관"],
  ["오산문화예술회관","arts-hall","theatre","공연장"],
  ["오산오색문화체육센터","osaek-sports","sports","체육시설"],
  ["죽미체육공원","jukmi-gym","sports","다목적체육관","죽미체육공원 다목적체육관"],
  ["원동초 스포츠센터","wondong-sports","sports","체육시설"],
  ["유엔군 초전기념관","un-memorial","museum","기념관"],
  ["스미스평화관","smith-hall","museum","전시관"],
  ["오산에코리움","ecorium","observatory","생태전시관"],
  ["무지개도서관","rainbow-library","small_library","공립 작은도서관"],
  ["쌍용예가도서관","yega-library","small_library","공립 작은도서관"],
  ["오산종합사회복지관","welfare-centre","welfare","복지관"],
  ["오산남부종합사회복지관","southern-welfare","welfare","복지관"],
  ["꿈빛나래청소년문화의집","youth-centre","welfare","청소년시설"],
  ["오산장애인종합복지관","segyo-welfare","welfare","복지·생활체육","세교복지타운"],
  ["오산일자리센터","jobs-centre","welfare","취업 지원","오산고용복지플러스센터"],
];

export const municipalSites: Site[] = doors.map(([source,id,model,category,parent]) => {
  const f = facilities.find(item=>item.name===source);
  if (!f || f.lat==null || f.lon==null || !f.address) throw Error("Missing campus anchor "+source);
  return {
    id, name:parent??f.name, model, category, address:parent ? f.address.replace(/\s+\d+층$/,"") : f.address,
    lat:f.lat, lon:f.lon, url:f.homepage, coordSource:f.coordSource ?? f.sources?.[0] ?? f.homepage,
    referenceDate:f.referenceDate, coordDate:f.coordDate, checkedAt:f.checkedAt, phone:parent?undefined:f.phone, note:"",
  };
});
