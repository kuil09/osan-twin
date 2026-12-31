"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isUsageEvent, usageConsent, type UsageEvent } from "@/lib/usage";
import "./usage.css";

const choice = { statistics: "osan:statistics:v1", marketing: "osan:marketing:v1" };
const changed = "osan:privacy-change";
type Purpose = keyof typeof choice;
const pending = new Set<AbortController>();
const disabled = new Set<Purpose>();

function allowed(purpose: Purpose) {
  if (disabled.has(purpose) || typeof window === "undefined") return false;
  try { return window.localStorage.getItem(choice[purpose]) === "yes"; }
  catch { return false; }
}

function cancelRequests() {
  for (const controller of pending) controller.abort();
  pending.clear();
}

function subscribe(notify: () => void) {
  function sync() {
    if (!allowed("statistics")) cancelRequests();
    notify();
  }
  window.addEventListener(changed, sync);
  window.addEventListener("storage", sync);
  window.addEventListener("pageshow", sync);
  return () => {
    window.removeEventListener(changed, sync);
    window.removeEventListener("storage", sync);
    window.removeEventListener("pageshow", sync);
  };
}

function useChoice(purpose: Purpose) {
  return useSyncExternalStore(subscribe, () => allowed(purpose), () => false);
}

export function useMarketingConsent() {
  return useChoice("marketing");
}

function save(purpose: Purpose, enabled: boolean) {
  try {
    if (enabled) window.localStorage.setItem(choice[purpose], "yes");
    else window.localStorage.removeItem(choice[purpose]);
    disabled.delete(purpose);
    return true;
  } catch {
    disabled.add(purpose);
    return false;
  } finally {
    if (!allowed("statistics")) cancelRequests();
    window.dispatchEvent(new Event(changed));
  }
}

export function recordUsage(event: UsageEvent) {
  if (!isUsageEvent(event) || !allowed("statistics") || document.visibilityState !== "visible") return;
  const controller = new AbortController();
  pending.add(controller);
  void fetch("/api/usage", {
    method: "POST",
    mode: "same-origin",
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    redirect: "error",
    headers: { "Content-Type": "text/plain", "X-Osan-Consent": usageConsent },
    body: event,
    signal: controller.signal,
  }).catch(() => {}).finally(() => pending.delete(controller));
}

export function UsagePageView() {
  const counted = useRef(false);
  useEffect(() => {
    function visible() {
      if (counted.current || document.visibilityState !== "visible") return;
      counted.current = true;
      recordUsage("pageview");
    }
    visible();
    document.addEventListener("visibilitychange", visible);
    const stop = subscribe(() => {});
    return () => {
      document.removeEventListener("visibilitychange", visible);
      stop();
    };
  }, []);
  return null;
}

export function PrivacyChoices({marketingAvailable = false}: {marketingAvailable?:boolean} = {}) {
  const statistics = useChoice("statistics");
  const marketing = useMarketingConsent();
  const [status, setStatus] = useState("");
  const update = (purpose: Purpose, enabled: boolean) => {
    const label = purpose === "statistics" ? "이용 통계" : "마케팅";
    setStatus(save(purpose, enabled)
      ? label + (enabled ? "에 동의했습니다." : " 동의를 철회했습니다.")
      : "설정을 저장하지 못해 이 화면에서는 껐습니다. 브라우저의 사이트 데이터 설정을 확인해 주세요.");
  };
  return (
    <section className="usage-choices" id="privacy" aria-labelledby="privacy-heading">
      <h2 id="privacy-heading">개인정보와 이용 통계</h2>
      <p>동의하지 않아도 모든 기능을 쓸 수 있어요.</p>
      <label>
        <input type="checkbox" checked={statistics} onChange={e => update("statistics", e.target.checked)} />
        <span><b>익명 이용 통계에 동의합니다</b>
          <small>자주 쓰는 기능을 개선하기 위해 앱을 연 횟수와 지도·버스·교통·소식 등 메뉴를 선택한 횟수를 날짜별로 합산합니다.</small>
        </span>
      </label>
      {marketingAvailable && <label>
        <input type="checkbox" checked={marketing} onChange={e => update("marketing", e.target.checked)} />
        <span><b>마케팅 안내에 동의합니다</b>
          <small>향후 앱 안에서 홍보 안내를 받는 선택입니다. 현재 광고를 요청하거나 연락처를 수집하지 않습니다. 외부 광고 서비스의 동의는 별도입니다.</small>
        </span>
      </label>}
      <p>선택은 이 브라우저에만 저장합니다. 체크를 해제하면 즉시 철회되며 이미 합산한 횟수는 개인별로 나눌 수 없습니다.</p>
      <div role="status">{status}</div>
      <HomeStorage/>
      <details>
        <summary>수집 범위와 보관 방식</summary>
        <p>통계 요청에는 기능 코드와 통계 동의 표시만 담습니다. 집 위치, 주소, 정류장, 의료기관·시설명, 방문한 화면 주소, 검색어, 쿠키를 담지 않습니다.</p>
        <p>통계 저장소 연결 시 최근 90일의 합계만 유지하며 다음 집계 때 오래된 자료를 지웁니다. 미연결 시 서버 메모리에서 같은 날 같은 기능 10회씩 합산한 수만 운영 로그에 남깁니다.</p>
        <p>호스팅 서비스는 요청 처리와 보안을 위해 IP 주소와 접속 시각 등을 별도로 처리할 수 있습니다. 통계 집계에는 이 정보를 사용하지 않습니다.</p>
      </details>
    </section>
  );
}

function HomeStorage() {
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
    <p>선택한 위치와 이름은 이 브라우저에 저장합니다. 주변 시설과 직선거리를 계산할 때 위치 좌표를 앱 서버로 보내며 이용 통계에는 넣지 않습니다.</p>
    {stored && (confirm ? <>
      <p>다음에 지도를 열면 집을 다시 선택해야 해요. 이 기기에서 집 위치를 지울까요?</p>
      <button type="button" className="chip-btn" onClick={()=>setConfirm(false)}>취소</button>
      <button type="button" className="chip-btn" onClick={clear}>집 위치 지우기</button>
    </> : <button type="button" className="chip-btn" onClick={()=>setConfirm(true)}>이 기기의 집 위치 삭제</button>)}
    <span role="status">{message}</span>
  </details>;
}
