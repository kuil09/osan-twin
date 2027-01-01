"""Gyeonggi Data Dream official Sheet exports -> bounded input to the API adapter.
No HTML, website requests, personal data, or 180MB feed in the application.
Example: python3 scripts/import-jobaba.py 2027-01-01 jobs.csv public.csv
"""
import csv
import datetime as dt
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

PRIVATE = dict(zip(
    "기업명 공고명 급여조건 공고형태 근무지역코드 근무지역 경력 학력 모집분야 채용인원 접수시작일 접수종료일 URL".split(),
    "ENTRPRS_NM PBANC_CONT SALARY_COND PBANC_FORM_DIV WORK_REGION_CD_CONT WORK_REGION_CONT CAREER_DIV ACDMCR_DIV RECRUT_FIELD_NM EMPLMNT_PSNCNT RCPT_BGNG_DE RCPT_END_DE URL".split()))
PUBLIC = dict(zip(
    "공고명 기관명 모집시작일자 모집종료일자 상세페이지URL(잡아바)".split(),
    "PBLANC_TITLE INST_NM RECRUT_BEGIN_DE RECRUT_END_DE DETAIL_PAGE_URL".split()))


def read(path, asof, public=False):
    names = PUBLIC if public else PRIVATE
    unique = {}
    with path.open("rb") as raw:
        encoding = "utf-8-sig" if raw.read(3) == b"\xef\xbb\xbf" else "cp949"
    with path.open(encoding=encoding, newline="") as f:
        reader = csv.DictReader(f, strict=True)
        if not reader.fieldnames or not names.keys() <= set(reader.fieldnames):
            raise ValueError("Check official CSV header and encoding")
        for row in reader:
            if public:
                if not re.match(r"^\[오산시\]", row["공고명"]):
                    continue
            elif row["근무지역"] != "오산시" or row["근무지역코드"] != "4137":
                continue
            url = row["상세페이지URL(잡아바)" if public else "URL"]
            if not url or urlsplit(url).hostname not in {"www.work.go.kr", "www.jobkorea.co.kr", "job.gg.go.kr"}:
                continue
            try:
                start, end = [dt.datetime.strptime(row[k], "%Y%m%d").date() for k in
                              (["모집시작일자", "모집종료일자"] if public else ["접수시작일", "접수종료일"])]
            except (ValueError, TypeError):
                continue
            if end < asof or not 0 <= (end - start).days <= 365 or end > asof + dt.timedelta(days=365):
                continue
            if len(unique) >= 2000:
                raise ValueError("Unexpected number of active Osan records")
            unique[url] = {v: row[k].strip() for k, v in names.items() if row[k]}
        print(path.name, len(unique), "Osan candidates")
    return [unique[k] for k in sorted(unique)]


def main(date, private, public):
    day = dt.date.fromisoformat(date)
    payload = {"date": day.isoformat(), "GGJOBABARECRUSTM": read(Path(private), day),
               "JobFndtnPublJob": read(Path(public), day, True)}
    if not payload["GGJOBABARECRUSTM"]:
        raise ValueError("No private jobs, keeping the last verified data")
    dest = Path(__file__).resolve().parents[1] / "src/lib/live/jobaba-open.json"
    dest.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(*sys.argv[1:])
