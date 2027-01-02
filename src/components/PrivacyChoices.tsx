"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { allowed, subscribe, saveChoice, watchUsage, type Purpose } from "@/lib/usage-client";
export { recordUsage } from "@/lib/usage-client";
import { savePins, useHomePins } from "@/lib/home-pins";
import "./usage.css";

function useChoice(purpose: Purpose) {
  return useSyncExternalStore(subscribe, () => allowed(purpose), () => false);
}

export function useMarketingConsent() {
  return useChoice("marketing");
}

export function UsagePageView() {
  const counted = useRef(false);
  useEffect(()=>watchUsage(counted),[]);
  return null;
}

export function PrivacyChoices({marketingAvailable = false}: {marketingAvailable?:boolean} = {}) {
  const statistics = useChoice("statistics");
  const detail = useChoice("detail");
  const marketing = useMarketingConsent();
  const [status, setStatus] = useState("");
  const update = (purpose: Purpose, enabled: boolean) => {
    const label = purpose === "statistics" ? "이용 통계" : purpose === "detail" ? "방문·활용 통계" : "마케팅";
    setStatus(saveChoice(purpose, enabled)
      ? label + (enabled ? "에 동의했습니다." : " 동의를 철회했습니다.")
      : "설정을 저장하지 못해 이 화면에서는 껐습니다. 브라우저의 사이트 데이터 설정을 확인해 주세요.");
  };
  return (
    <section className="usage-choices" id="privacy" aria-labelledby="privacy-heading">
      <h2 id="privacy-heading">개인정보와 이용 통계</h2>
      <p>통계 참여는 선택 사항이에요. 동의하지 않아도 모든 기능을 쓸 수 있어요.</p>
      <label>
        <input type="checkbox" checked={statistics} onChange={e => update("statistics", e.target.checked)} />
        <span><b>기본 이용 통계에 동의합니다</b>
          <small>자주 쓰는 기능을 개선하기 위해 앱을 연 횟수와 지도·버스·교통·소식 등 메뉴를 선택한 횟수를 날짜별로 합산합니다.</small>
        </span>
      </label>
      {statistics && <label>
        <input type="checkbox" checked={detail} onChange={e => update("detail", e.target.checked)} />
        <span><b>방문·활용 통계에도 동의합니다</b>
          <small>재방문 여부와 유입 유형, 화면을 10초·1분 이상 본 횟수, 시정·의정 등 세부 메뉴와 공유·길찾기 사용 횟수를 더해요. 마지막 방문일만 이 기기에 저장해요.</small>
        </span>
      </label>}
      {marketingAvailable && <label>
        <input type="checkbox" checked={marketing} onChange={e => update("marketing", e.target.checked)} />
        <span><b>마케팅 안내에 동의합니다</b>
          <small>향후 앱 안에서 홍보 안내를 받는 선택입니다. 현재 광고를 요청하거나 연락처를 수집하지 않습니다. 외부 광고 서비스의 동의는 별도입니다.</small>
        </span>
      </label>}
      <p>미국의 Neon 데이터베이스에 최근 90일의 합계만 남겨요. 기간이 지난 합계는 다음 집계 때 지워요. 기본 통계를 끄면 방문·활용 통계도 꺼지고 이 기기의 방문일이 지워져요.</p>
      <div role="status">{status}</div>
      <HomeStorage/>
      <details>
        <summary>수집 범위와 보관 방식</summary>
        <p>기능별 횟수와 동의한 통계 종류만 보냅니다. 집 위치, 주소, 정류장, 의료기관·시설명, 검색어, 방문 주소, 쿠키는 보내지 않습니다.</p>
        <p>방문·활용 통계에 동의한 뒤 다음에 앱을 열면 최근 90일 이내 다시 온 브라우저인지 이 기기에서 판단합니다. 유입은 검색·소셜·공유 링크 등으로만 구분합니다. 링크 복사나 지도 앱 선택은 세지만 어떤 장소를 누구에게 보냈는지는 기록하지 않습니다.</p>
        <p>선택은 이 브라우저에만 저장됩니다. 동의를 철회하면 전송을 중단하고 대기 중인 횟수를 지웁니다. 개인별 기록이 없어 이미 합산한 횟수는 따로 분리할 수 없습니다.</p>
        <p>과도한 요청을 막기 위해 호스팅 서비스는 IP 주소와 접속 시각을 처리합니다. 앱 서버는 IP 주소로 만든 임시 코드와 요청 수를 메모리에서만 최대 10분간 사용합니다. 이 정보는 이용 통계에 포함하지 않습니다.</p>
      </details>
    </section>
  );
}

function HomeStorage() {
  const pins=useHomePins();
  const [confirmPins,setConfirmPins]=useState(false);
  const [stored, setStored] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(()=>{
    try { setStored(Boolean(localStorage.getItem("osan-home"))); } catch {}
  },[]);
  function clear() {
    try {
      localStorage.removeItem("osan-home");
      setStored(false);
      setMessage("이 기기에서 집 위치를 지웠어요.");
    } catch { setMessage("브라우저의 사이트 데이터 설정에서 집 위치를 지워 주세요."); }
    setConfirm(false);
  }
  return <details className="home-storage">
    <summary>집 위치 저장과 삭제</summary>
    <p>주소와 아파트 이름은 이 기기에서 검색합니다. ‘현재 위치’를 누른 경우에만 기기의 위치를 한 번 요청합니다. 검색어와 저장 전 위치를 앱 서버로 보내지 않습니다.</p>
    <p>집 등록이나 변경을 누르면 선택한 위치와 이름, 주소를 이 브라우저에 저장합니다. 저장한 집 주변을 안내할 때 좌표를 앱 서버로 보내며 이용 통계에는 넣지 않습니다.</p>
    {stored && (confirm ? <>
      <p>다음에 지도를 열면 집을 다시 선택해야 해요. 이 기기에서 집 위치를 지울까요?</p>
      <button type="button" className="chip-btn" onClick={()=>setConfirm(false)}>취소</button>
      <button type="button" className="chip-btn" onClick={clear}>집 위치 지우기</button>
    </> : <button type="button" className="chip-btn" onClick={()=>setConfirm(true)}>이 기기의 집 위치 삭제</button>)}
    <p>고정 장소는 이 브라우저에 장소 식별 번호로 저장합니다. 집 위치를 바꾸거나 삭제해도 고정 목록은 남아요. 버스 도착을 조회할 때 해당 정류장 번호를 앱 서버로 보냅니다.</p>
    {!!pins.length && (confirmPins ? <>
      <p>이 기기에 고정한 {pins.length}곳을 모두 지울까요?</p>
      <button type="button" className="chip-btn" onClick={()=>setConfirmPins(false)}>취소</button>
      <button type="button" className="chip-btn" onClick={()=>{
        setMessage(savePins([])?"고정한 장소를 지웠어요.":"브라우저의 사이트 데이터 설정을 확인해 주세요.");
        setConfirmPins(false);
      }}>모두 고정 해제</button>
    </> : <button type="button" className="chip-btn" onClick={()=>setConfirmPins(true)}>고정 장소 {pins.length}곳 삭제</button>)}
    <span role="status">{message}</span>
  </details>;
}
