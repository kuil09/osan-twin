// Local, read-only launcher. No login item, background server or scheduled work.
// Open the self-contained report with the default browser after a manual refresh.
import AppKit
import Foundation

private enum Failure: Error {
    case missingKey, connection, unavailable, unexpected, template
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

private struct Report: Codable {
    struct Row: Codable {
        let day: String
        let feature: String
        let total: Int
    }
    struct Freshness: Codable {
        struct Item: Codable {
            let id, name, group, state, status, detail: String
            let count: Int?
            let successAt, attemptedAt, observedAt, retryAt: Int64?

            var valid: Bool {
                id.range(of:#"^[a-z0-9-]{1,40}$"#,options:.regularExpression) != nil &&
                name.count <= 100 && status.count <= 50 && detail.count <= 280 &&
                ["정기 점검","생활 정보","교통","수동 검토"].contains(group) &&
                ["ok","waiting","attention","error"].contains(state) &&
                (0...100_000_000).contains(count ?? 0) &&
                [successAt,attemptedAt,observedAt,retryAt].compactMap({ $0 }).allSatisfy({ $0 > 0 && $0 < 100_000_000_000_000 })
            }
        }
        struct Budget: Codable {
            let name, period: String
            let used, limit: Int
        }
        struct Change: Codable {
            let id, name, kind: String
            let fields: [String]
        }
        let items: [Item]
        let budgets: [Budget]
        let changes: [Change]

        var valid: Bool {
            items.count <= 32 && budgets.count <= 20 && changes.count <= 64 &&
            items.allSatisfy({ $0.valid }) &&
            budgets.allSatisfy({ $0.name.count <= 100 && ["일","월"].contains($0.period) &&
                (0...100_000_000).contains($0.used) && (0...100_000_000).contains($0.limit) }) &&
            changes.allSatisfy({ $0.name.count <= 160 &&
                $0.id.range(of:#"^[0-9]{7,8}$"#,options:.regularExpression) != nil &&
                ["changed","failed"].contains($0.kind) && $0.fields.count <= 12 &&
                $0.fields.allSatisfy({ $0.count <= 40 }) })
        }
    }
    let freshness: Freshness?
    let today: String
    let generatedAt: String
    let rows: [Row]

    func json() throws -> String {
        let date = #"^\d{4}-\d{2}-\d{2}$"#
        guard today.range(of: date, options: .regularExpression) != nil,
              generatedAt.range(of: #"^\d{4}-\d{2}-\d{2}T[\d:.]+Z$"#, options: .regularExpression) != nil,
              freshness?.valid != false, rows.count <= 90*64,
              rows.allSatisfy({ $0.total >= 0 && $0.day <= today &&
                $0.day.range(of: date, options: .regularExpression) != nil &&
                $0.feature.range(of: #"^[a-z0-9_]{1,20}$"#, options: .regularExpression) != nil })
        else { throw Failure.unexpected }
        return String(decoding: try JSONEncoder().encode(self), as: UTF8.self)
            .replacingOccurrences(of: "<", with: #"\u003c"#)
    }
}

@main
private struct Launcher {
    static let files = FileManager.default
    static let support = files.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/Application Support/osan-twin/analytics",isDirectory:true)

    static func fetch() async throws -> Data {
        let path = support.appendingPathComponent("read.key")
        guard let attributes = try? files.attributesOfItem(atPath:path.path),
              attributes[.type] as? FileAttributeType == .typeRegular,
              (attributes[.posixPermissions] as? NSNumber)?.intValue == 0o600,
              let token = try? String(contentsOf:path,encoding:.utf8), token.utf8.count == 64,
              token.range(of:#"^[a-f0-9]{64}$"#, options:.regularExpression) != nil
        else { throw Failure.missingKey }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpShouldSetCookies = false
        configuration.httpCookieStorage = nil
        configuration.urlCache = nil
        configuration.urlCredentialStorage = nil
        configuration.timeoutIntervalForResource = 20
        let session = URLSession(configuration:configuration,delegate:NoRedirect(),delegateQueue:nil)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url:URL(string:"https://osan-twin.vercel.app/api/usage")!)
        request.setValue("Bearer " + token,forHTTPHeaderField:"Authorization")
        request.setValue("application/json",forHTTPHeaderField:"Accept")
        request.setValue("2",forHTTPHeaderField:"X-Osan-Freshness")
        let (body,response) = try await session.data(for:request)
        guard let http = response as? HTTPURLResponse else { throw Failure.connection }
        guard http.statusCode != 404 else { throw Failure.missingKey }
        guard http.statusCode == 200 else { throw Failure.unavailable }
        guard http.mimeType == "application/json", body.count < 524288 else { throw Failure.unexpected }
        return body
    }

    static func render(_ data: Data) throws -> Data {
        let report = try JSONDecoder().decode(Report.self,from:data)
        guard let page = Bundle.main.url(forResource:"dashboard",withExtension:"html"),
              let icon = Bundle.main.url(forResource:"osan-twin",withExtension:"png")
        else { throw Failure.template }
        let html = try String(contentsOf:page,encoding:.utf8)
        guard html.components(separatedBy:"@@DATA@@").count == 2,
              html.components(separatedBy:"@@CLAY@@").count == 2 else { throw Failure.template }
        let result = html.replacingOccurrences(of:"@@DATA@@",with:try report.json())
            .replacingOccurrences(of:"@@CLAY@@",with:try Data(contentsOf:icon).base64EncodedString())
        return Data(result.utf8)
    }

    @MainActor
    static func main() async {
        umask(0o077)
        let silent = CommandLine.arguments.contains("--snapshot")
        let check = CommandLine.arguments.contains("--check")
        let output = support.appendingPathComponent("report.html")
        do {
            if check {
                let fixture = Data(#"{"today":"2027-01-02","generatedAt":"2027-01-02T01:00:00Z","rows":[{"day":"2027-01-02","feature":"news","total":1}]}"#.utf8)
                _ = try render(fixture)
                let sample = #"{"today":"2027-01-02","generatedAt":"2027-01-02T01:00:00Z","rows":[],"freshness":{"items":[{"id":"daily","group":"정기 점검","name":"공식 자료","state":"waiting","status":"다음 점검 대기","detail":"<mark>","retryAt":1798851600000}],"budgets":[{"name":"나이스","used":1,"limit":900,"period":"일"}],"changes":[{"id":"15097803","name":"수수료","kind":"changed","fields":["수정일"]}]}}"#
                let page = try render(Data(sample.utf8))
                guard String(decoding:page,as:UTF8.self).contains(#"\u003cmark>"#) else { throw Failure.template }
                let invalid = sample.replacingOccurrences(of:"15097803",with:"https://example.invalid")
                guard (try? render(Data(invalid.utf8))) == nil else { throw Failure.unexpected }
                print("report template OK")
                return
            }
            let result = try await render(fetch())
            try result.write(to:output,options:.atomic)
            try files.setAttributes([.posixPermissions:0o600],ofItemAtPath:output.path)
            if silent { print("report saved"); return }
            guard NSWorkspace.shared.open(output) else { throw Failure.template }
        } catch {
            let message: String
            switch error {
            case Failure.missingKey:
                message = "이 Mac의 통계 전용 읽기 키를 확인해 주세요."
            case Failure.unavailable:
                message = "지금은 통계를 가져올 수 없어요. 잠시 후 다시 열어 주세요."
            case Failure.template, Failure.unexpected, is DecodingError:
                message = "통계 자료나 보고서 파일의 형식을 확인해 주세요."
            default:
                message = "네트워크 연결과 이 Mac의 보고서 저장 권한을 확인해 주세요."
            }
            if silent || check { print(message); exit(1) }
            let app = NSApplication.shared
            app.setActivationPolicy(.accessory)
            app.activate(ignoringOtherApps:true)
            let alert = NSAlert()
            alert.messageText = "오산 트윈 통계를 갱신하지 못했어요"
            alert.informativeText = message
            alert.addButton(withTitle:"닫기")
            if files.fileExists(atPath:output.path) {
                alert.addButton(withTitle:"이전 보고서 열기")
            }
            if alert.runModal() == .alertSecondButtonReturn { NSWorkspace.shared.open(output) }
        }
    }
}
