import { findOsaekPay, osaekPayCheckedOn, osaekPayUrl } from "@/lib/osaek-pay";
import styles from "./osaek-pay.module.css";

export function OsaekPay({ name, address }: { name: string; address: string }) {
  const merchant = findOsaekPay(name, address);
  if (!merchant) return null;
  return (
    <a className={styles.payment} href={osaekPayUrl(merchant)} target="_blank" rel="noopener noreferrer"
      aria-label={name + " 오색전 가맹점, 경기도 목록 " + osaekPayCheckedOn + " 조회. 오산시에서 검색 (새 창)"}>
      <span className={styles.card} aria-hidden="true" />
      <span className={styles.label}>
        <strong>오색전 가맹점</strong>
        <time dateTime={osaekPayCheckedOn}>경기도 목록 · {osaekPayCheckedOn.replaceAll("-", ".")} 조회</time>
      </span>
      <span className={styles.verify}>시청에서 검색 <span aria-hidden="true">↗</span></span>
    </a>
  );
}

export default OsaekPay;
