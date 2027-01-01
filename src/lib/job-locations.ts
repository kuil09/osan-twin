// Reviewed on 2027-01-01. Coordinates are facility/complex representative
// points (civic-places.ts, facilities.geojson and apt_profiles.json). Never
// infer the work site from the employer's address or from the city centroid.
type Workplace={street:string;name:string;lon:number;lat:number;ids:string[];badge:[number,number]};
export const workplaces:Workplace[]=[
  {street:"세마문학로",name:"e편한세상 오산세교",lon:127.026017,lat:37.168408,ids:["jobaba-KJKW002612080005"],badge:[85,100]},
  {street:"내삼미로",name:"아이야어린이집",lon:127.0678293,lat:37.1748312,ids:["child-2377575"],badge:[268,79]},
  {street:"죽담로",name:"파라곤햇살어린이집",lon:127.04822,lat:37.161607,ids:["child-2379222"],badge:[122,149]},
  {street:"대호로",name:"드라마타워",lon:127.05399,lat:37.15776,ids:["jobaba-KJKW002612080001"],badge:[103,207]},
  {street:"청학로",name:"오산대학교",lon:127.06407,lat:37.15595,ids:["osan-u-99","osan-u-100","osan-u-101"],badge:[233,135]},
  {street:"청학로",name:"오산고등학교",lon:127.06261,lat:37.15431,ids:["osan-hs-70564"],badge:[233,135]},
  {street:"청학로",name:"오산시가족센터",lon:127.0654768,lat:37.1562238,ids:["jobaba-94152"],badge:[233,135]},
  {street:"운암로",name:"운암대동황토방",lon:127.078382,lat:37.152214,ids:["jobaba-K180012612210064"],badge:[313,180]},
  {street:"운암로",name:"산새소리어린이집",lon:127.0780192,lat:37.1517767,ids:["child-2378701"],badge:[313,180]},
  {street:"오산로",name:"오산역 e편한세상 1단지",lon:127.071071,lat:37.140222,ids:["jobaba-K180012612210066"],badge:[194,250]},
  {street:"원당로",name:"오산롯데캐슬스카이파크",lon:127.093608,lat:37.140903,ids:["jobaba-K180522612140056"],badge:[309,233]},
  {street:"경기대로",name:"원동119안전센터",lon:127.072241,lat:37.13362361,ids:["fire-6152"],badge:[262,306]},
];
export function workplaceFor(id:string) {
  return workplaces.find(p=>p.ids.includes(id));
}
