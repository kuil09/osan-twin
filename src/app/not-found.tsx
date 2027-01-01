import Link from "next/link";

export default function NotFound() {
  return <main className="missing-guide">
    <h1>페이지를 찾을 수 없어요</h1>
    <p>주소가 잘못되었거나 안내가 끝난 장소일 수 있어요.</p>
    <Link href="/" prefetch={false}>오산 트윈 지도 열기</Link>
  </main>;
}
