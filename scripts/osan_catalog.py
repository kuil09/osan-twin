"""Build the public Osan catalogue with Python 3.9+.

python3 scripts/osan_catalog.py --cache /tmp/osansrc
python3 scripts/osan_catalog.py --api --request-budget 20
python3 scripts/osan_catalog.py --verify-files /tmp/osansrc

API mode uses ODCLOUD_SERVICE_KEY from the environment and refreshes only
displayable API-backed tables. All other records retain their prior snapshot.

Only keep allowlisted display fields. Raw files stay outside the repository.
"""
import argparse
import csv
import hashlib
from datetime import datetime, timedelta, timezone
import io
import json
import os
import re
from pathlib import Path
from urllib.parse import urlencode, unquote
from urllib.request import HTTPRedirectHandler, Request, build_opener

OUT = Path(__file__).resolve().parents[1] / 'src/lib/osan-catalog.json'
NAMES = {
    '15097803': '대형폐기물 수수료', '15097809': '대형폐기물 수거업체',
    '3082153': '착한가격업소', '15139670': '공영주차장', '15127124': '의류수거함',
    '15142404': '반려동물 배변봉투함', '3072088': '복지시설', '15128240': '실내 놀이터',
    '15033610': '체육시설', '15131101': '병원·의원', '15004587': '오산·원동초 강습표(2020년)',
    '15034207': '세교복지타운 수영 강습표(2020년)', '15155301': '오산역 유동인구',
    '3082160': '공동주택', '15116967': '지식산업센터', '15085140': '도로 굴착허가',
    '15152164': '실내공기질 관리시설', '15033599': '등록 공장', '15085719': '통신판매업체',
    '15125239': '주정차 단속', '15024724': '폐기물 요금표(2020년)', '15033608': '액화석유가스',
    '15033607': '공중위생업소', '3063140': '부동산 중개업소', '15049971': '부서별 문자 발송',
    '15083479': '고압가스', '15124327': '기초생활수급 통계', '15102090': '국제물류주선업',
    '15124641': '기계설비 성능점검', '15167884': '함께온 스마트온 모니터링',
    '15159168': '지방세 비과세·감면', '15178010': '사물인터넷 중계기',
}


# Fail closed on column changes so a new personal field cannot replace a public one.
HEADERS = {
    '15097803': '폐기물구분|폐기물명|폐기물규격|수수료|데이터기준일자',
    '15097809': '업체명|담당구역(행정동)|담당구역(법정동)|주소지|전화번호',
    '3082153': '업소명|업종|대표자|시도|시군구|소재지도로명주소|연락처|품목1|가격1|품목2|가격2|품목3|가격3|품목4|가격4|최초지정시기|관리부서|데이터기준일자',
    '15139670': '주차장관리번호|주차장명|주차장구분|주차장유형|소재지도로명주소|소재지지번주소|주차구획수|급지구분|부제시행구분|운영요일|평일운영시작시각|평일운영종료시각|토요일운영시작시각|토요일운영종료시각|공휴일운영시작시각|공휴일운영종료시각|요금정보|주차기본시간|주차기본요금|추가단위시간|추가단위요금|일일주차권요금적용시간|일일주차권요금|월정기권요금|결제방법|특이사항|관리기관명|전화번호|위도|경도|장애인전용주차구역보유여부|데이터기준일자',
    '15127124': '관리번호|시도명|시군구명|소재지도로명주소|소재지지번주소|위도|경도|관리기관명|데이터기준일자',
    '15142404': '시설명|소재지지번주소|주변 상세설명|관리부서명|데이터기준일자',
    '3072088': '명칭|시설구분|전화번호|주소(도로명)|주소(지번)|위도|경도|데이터정비기준일자',
    '15128240': '놀이시설명|주소1|주소2|설치장소|운영구분|최종안전검사일|안전검사여부|기준일자',
    '15033610': '업종|상호|시설주소|시설전화번호|데이터기준일자',
    '15131101': '의료기관명|의료기관종별|의료기관주소(도로명)|의료기관전화번호|기준일자',
    '15004587': '센터명|번호|프로그램 과정|프로그램명|강습일|강습시간|대상|정원|수강료(원) 경로(만 65세~)|수강료(원) 성인|수강료(원) 중ㆍ고생|수강료(원) 초등학생|기준일|비고',
    '15034207': '센터명|번호|프로그램 과정|프로그램명|강습일|강습시간|대상|정원|수강료(원) 경로(만 65세~)|수강료(원) 성인|수강료(원) 중ㆍ고생|수강료(원) 초등학생|기준일|비고',
    '15155301': '날짜|전체|오산 시내버스 터미널|오산역|기준일자',
    '3082160': '아파트명|도로명주소|동수|세대수|사업승인일|사용검사일|전화번호|팩스번호',
    '15116967': '시군명|지식산업센터명칭|소재지지번주소|소재지도로명주소|전화번호|위도|경도|용도지역|부지면적|건축면적|층수|공장시설면적|지원시설면적|공동시설면적|유치가능업체수|입주업체수|분양형태|공사진행상황|허가일자|착공일자|준공일자|준공연도|사용승인일|사업자등록번호|데이터기준일자',
    '15085140': '연번|사업명|위치|총구간연장|아스팔트연장|콘크리트연장|보도연장|본선관로구경(mm)|본선관로개수|지선관로구경(mm)|지선관로개수',
    '15152164': '시군명|시설구분|시설명|소재지도로명주소|전화번호|연면적|데이터기준일자',
}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class OdCloud:
    """Only query published, named endpoints for displayable datasets."""
    page_size = 500
    max_pages = 10

    def __init__(self, budget):
        key = unquote(os.environ.get('ODCLOUD_SERVICE_KEY', '').strip())
        if not key or not re.fullmatch(r'[A-Za-z0-9+/=_-]+', key):
            raise ValueError('Set a valid ODCLOUD_SERVICE_KEY for --api')
        if not 1 <= budget <= 150:
            raise ValueError('Specify --request-budget between 1 and 150')
        self.key = key
        self.remaining = budget
        self.opener = build_opener(NoRedirect())

    def page(self, pk, endpoint, number):
        if self.remaining <= 0:
            raise ValueError('API request budget exhausted before completion')
        self.remaining -= 1
        query = urlencode(dict(page=number, perPage=self.page_size, returnType='JSON'))
        req = Request(endpoint + '?' + query)
        req.add_unredirected_header('Authorization', 'Infuser ' + self.key)
        try:
            with self.opener.open(req, timeout=30) as response:
                payload = json.loads(response.read(8_000_000))
        except Exception:
            raise ValueError('ODcloud request failed for ' + pk) from None
        if not isinstance(payload, dict) or self.key in json.dumps(payload, ensure_ascii=False):
            raise ValueError('Invalid ODcloud response for ' + pk)
        return payload

    def rows(self, item):
        pk = item['id']
        endpoint = item['api']
        if pk not in HEADERS or not re.fullmatch(
                r'https://api\.odcloud\.kr/api/' + re.escape(pk) + r'/v1/uddi:[a-f0-9-]{36}', endpoint):
            raise ValueError('Invalid ODcloud endpoint')
        header = HEADERS[pk].split('|')
        expected = None
        for number in range(1, self.max_pages + 1):
            payload = self.page(pk, endpoint, number)
            data = payload.get('data')
            total = payload.get('totalCount')
            if (not isinstance(data, list) or type(total) is not int or total <= 0
                    or payload.get('page') != number or payload.get('perPage') != self.page_size
                    or (expected is not None and expected != total)
                    or total > self.max_pages * self.page_size
                    or len(data) != min(self.page_size, total - (number - 1) * self.page_size)):
                raise ValueError('Invalid or incomplete ODcloud page for ' + pk)
            expected = total
            for record in data:
                if not isinstance(record, dict):
                    raise ValueError('Invalid ODcloud row for ' + pk)
                fields = {k.strip(): v for k, v in record.items()}
                if len(fields) != len(record) or set(fields) != set(header):
                    raise ValueError('Review changed columns for ' + pk)
                if any(v is not None and type(v) not in (str, int, float) for v in fields.values()):
                    raise ValueError('Invalid ODcloud field for ' + pk)
                yield ['' if fields[k] is None else str(fields[k]) for k in header]
            if number * self.page_size >= total:
                return


def join(*values):
    return ' · '.join(v for v in values if v and v != '-')


def won(value):
    value = value.replace(',', '')
    return f'{int(value):,}원' if value.isdecimal() else value


def address(value):
    return re.sub(r'^경기도\s*오산시\s*', '', value)


def display(pk, r):
    date = r[-1] if re.fullmatch(r'\d{4}-\d\d-\d\d', r[-1]) else ''
    if pk == '15097803':
        return r[1], join(r[2], won(r[3]), r[0]), date
    if pk == '15097809':
        phone = r[4] if re.fullmatch(r'031-\d{3,4}-\d{4}', r[4]) else ''
        return r[0], join('행정동 ' + r[1], '법정동 ' + r[2], phone), ''
    if pk == '3082153':
        prices = [r[i] + ' ' + won(r[i+1]) for i in range(7, 15, 2) if r[i] and r[i+1]]
        return r[0], join(r[1], address(r[5]), *prices), date
    if pk == '15139670':
        return r[1], join(address(r[4] or r[5]), r[6] + '면', r[16], r[17] + ' ' + r[18], r[19] + ' ' + r[20]), date
    if pk == '15127124':
        return '의류수거함 ' + r[0], address(r[3] or r[4]), date
    if pk == '15142404':
        return r[0], join(r[2], address(r[1])), date
    if pk == '3072088':
        return r[0], join(r[1], address(r[3] or r[4])), date
    if pk == '15128240':
        return r[0], join(r[3], address(r[1] or r[2]), r[4]), date
    if pk == '15033610':
        return r[1], join(r[0], address(r[2])), date
    if pk == '15131101':
        return r[0], join(r[1], address(r[2])), date
    if pk in ('15004587', '15034207'):
        return join(r[0], r[2], r[3]), join(r[4], r[5], r[6]), r[12]
    if pk == '15155301':
        return r[0], join('전체 ' + r[1] + '명', '버스터미널 ' + r[2] + '명', '오산역 ' + r[3] + '명'), date
    if pk == '3082160':
        return r[0], join(address(r[1]), r[3] + '세대'), ''
    if pk == '15116967':
        return r[1], join(address(r[3] or r[2]), r[17]), date
    if pk == '15085140':
        return r[1], r[2], ''
    if pk == '15152164':
        return r[2], join(r[1], address(r[3])), date
    return None


# One release is missing a label. Do not carry a name down to the next row.
# Both prices and their common category were independently verified at
# https://www.osuc.or.kr/brd/board/339/L/menu/211 on 2027-01-01 (품명 카페트).
def match_carpet_fee(records):
    blank = ['', '', '1㎡ 미만', '2000', '2026-08-25']
    large = ['기타', '카페트', '1㎡ 이상', '4000', '2026-08-25']
    if not any(not r[1] for r in records):
        return
    if (records.count(blank) != 1 or records.count(large) != 1
            or sum(1 for r in records if r[1] == '카페트') != 1):
        raise ValueError('Review fee names, edition and amounts for 15097803')
    records[records.index(large)][:2] = ['생활용품', '카페트']
    records[records.index(blank)][:2] = ['생활용품', '카페트']


def csv_rows(pk, raw):
    encoding = 'utf-8-sig'
    try:
        text = raw.decode(encoding)
    except UnicodeDecodeError:
        encoding = 'cp949'
        text = raw.decode(encoding)
    reader = csv.reader(io.StringIO(text, newline=''))
    header = [v.strip() for v in next(reader, [])]
    if len(header) < 2 or (pk in HEADERS and '|'.join(header) != HEADERS[pk]):
        raise ValueError('Review changed columns for ' + pk)
    return encoding, header, reader


def project_rows(pk, header, reader):
    records = []
    count = 0
    for row in reader:
        if not any(row):
            continue
        count += 1
        if pk not in HEADERS:
            continue
        if len(row) != len(header):
            raise ValueError('Unaligned columns for ' + pk)
        records.append([' '.join(v.split()) for v in row])
    if pk == '15097803':
        match_carpet_fee(records)
    rows = []
    for row in records:
        entry = display(pk, row)
        if not entry or not entry[0]:
            raise ValueError('Review empty display row for ' + pk)
        rows.append(list(entry))
    if pk == '15155301':
        rows.reverse()
    return count, rows


def fingerprint(content):
    return hashlib.sha256(content).hexdigest()


def verify_files(folder, candidate=None):
    """Rebuild only displayable columns. Never copy raw CSVs into the repository."""
    checked_on = datetime.now(timezone(timedelta(hours=9))).date().isoformat()
    saved = json.loads(OUT.read_text(encoding='utf-8'))
    index = {row['id']: row for row in saved['items'] if row['rows']}
    if set(index) != set(HEADERS):
        raise ValueError('Review catalogue membership')
    records = {}
    for pk in sorted(HEADERS):
        item = index[pk]
        raw = (folder / (pk + '.csv')).read_bytes()
        encoding, header, reader = csv_rows(pk, raw)
        count, rows = project_rows(pk, header, reader)
        if count != item['count'] or rows != item['rows']:
            raise ValueError('Review source and display rows for ' + pk)
        output = json.dumps(rows, ensure_ascii=False, separators=(',', ':')).encode()
        records[pk] = dict(encoding=encoding, bytes=len(raw), sha256=fingerprint(raw),
                           updated=item['updated'], rows=len(rows), publicSha256=fingerprint(output))
    evidence = OUT.parents[2] / 'docs' / 'osan-file-audit.json'
    if candidate is not None:
        target = candidate.resolve()
        if (target.suffix != '.json' or OUT.parents[2] in target.parents
                or target.exists() or candidate.is_symlink()):
            raise ValueError('Choose a new .json file outside the repository')
        with target.open('x', encoding='utf-8') as stream:
            json.dump(dict(checkedOn=checked_on, items=records), stream, ensure_ascii=False, indent=2)
            stream.write('\n')
        print('Wrote review candidate. Compare it to docs/osan-file-audit.json before committing.')
    elif json.loads(evidence.read_text(encoding='utf-8'))['items'] != records:
        raise ValueError('Review file bytes or date changes against docs/osan-file-audit.json')
    print(len(records), 'official files,', sum(v['rows'] for v in records.values()), 'display rows match')


def build(cache, client=None):
    source = json.loads((cache / 'catalog.json' if cache else OUT).read_text(encoding='utf-8'))
    index = {item['id']: item for item in source['items']}
    result = []
    for pk, name in NAMES.items():
        item = index[pk]
        if client is not None:
            if pk not in HEADERS or not item.get('api'):
                result.append(item)
                continue
            header = HEADERS[pk].split('|')
            reader = client.rows(item)
        else:
            raw = (cache / (pk + '.csv')).read_bytes()
            _, header, reader = csv_rows(pk, raw)
        count, rows = project_rows(pk, header, reader)
        result.append(dict(id=pk, name=name, provider=item['provider'], url=item['url'],
                           updated=item['updated'], count=count, rows=rows,
                           **({'api': item['api']} if item.get('api') else {})))
    as_of = datetime.now(timezone(timedelta(hours=9))).date().isoformat() if client is not None else source['asOf']
    payload = json.dumps(dict(asOf=as_of, items=result), ensure_ascii=False, separators=(',', ':'))
    size = len(payload.encode())
    if size >= 600_000 or re.search(r'01[016789]-?\d{3,4}-?\d{4}', payload):
        raise ValueError('Review output size and personal contact fields')
    OUT.write_text(payload + '\n', encoding='utf-8')
    print(len(result), 'datasets,', sum(len(i['rows']) for i in result), 'rows,', size, 'bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--cache', type=Path)
    mode.add_argument('--api', action='store_true', help='Refresh only public display tables with an API')
    parser.add_argument('--request-budget', type=int, help='Total ODcloud requests allowed across tables (1-150)')
    mode.add_argument('--verify-files', type=Path, help='Verify the 17 published tables against their official CSVs')
    parser.add_argument('--evidence-candidate', type=Path, help='Create a separate digest record for review')
    args = parser.parse_args()
    if args.evidence_candidate and not args.verify_files:
        parser.error('Use --evidence-candidate with --verify-files')
    if args.api != (args.request_budget is not None):
        parser.error('Use --api and --request-budget together')
    try:
        if args.verify_files:
            verify_files(args.verify_files, args.evidence_candidate)
        else:
            build(args.cache, OdCloud(args.request_budget) if args.api else None)
    except (OSError, UnicodeError, csv.Error, json.JSONDecodeError):
        parser.error('Check file paths, encoding and source formats')
    except ValueError as exc:
        parser.error(str(exc))
