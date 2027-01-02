// Build with swiftc -O qrapple.swift -o qrapple
// Usage: qrapple <folder>. JSON Lines on stdout, diagnostics on stderr.
import Foundation
import CoreImage
import ImageIO
import Vision

struct Scan: Encodable {
    let file: String
    var vision: [String] = []
    var ci: [String] = []
}

func warn(_ message: String) {
    FileHandle.standardError.write(Data((message + "\n").utf8))
}

func scan(_ url: URL, detector: CIDetector) -> Scan {
    var row = Scan(file: url.lastPathComponent)
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        warn("\(row.file): cannot decode image")
        return row
    }
    // Decode once at original resolution. Respect JPEG orientation in both readers.
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    let raw = (properties?[kCGImagePropertyOrientation] as? NSNumber)?.uint32Value ?? 1
    let orientation = CGImagePropertyOrientation(rawValue: raw) ?? .up
    let request = VNDetectBarcodesRequest()
    request.symbologies = [.qr]
    do {
        try VNImageRequestHandler(cgImage: image, orientation: orientation).perform([request])
        row.vision = (request.results ?? []).compactMap(\.payloadStringValue).sorted()
    } catch {
        warn("\(row.file): Vision: \(error.localizedDescription)")
    }
    let options = [CIDetectorImageOrientation: orientation.rawValue]
    let features = detector.features(in: CIImage(cgImage: image), options: options)
    row.ci = features.compactMap { ($0 as? CIQRCodeFeature)?.messageString }.sorted()
    return row
}

guard CommandLine.arguments.count == 2 else {
    warn("Usage: qrapple <folder>")
    exit(64)
}

let folder = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let context = CIContext(options: [.cacheIntermediates: false])
guard let detector = CIDetector(ofType: CIDetectorTypeQRCode, context: context,
                                options: [CIDetectorAccuracy: CIDetectorAccuracyHigh]) else {
    warn("Could not initialize the Core Image QR detector.")
    exit(1)
}
let encoder = JSONEncoder()
encoder.outputFormatting = [.withoutEscapingSlashes]
let extensions = Set(["png", "jpg", "jpeg"])
do {
    let entries = try FileManager.default.contentsOfDirectory(
        at: folder, includingPropertiesForKeys: [.isRegularFileKey], options: [.skipsHiddenFiles])
    let files = entries.filter {
        extensions.contains($0.pathExtension.lowercased()) &&
            (try? $0.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true
    }.sorted { $0.lastPathComponent < $1.lastPathComponent }
    // Keep the two frameworks' intermediate images local to each file.
    for file in files {
        try autoreleasepool {
            var line = try encoder.encode(scan(file, detector: detector))
            line.append(0x0a)
            try FileHandle.standardOutput.write(contentsOf: line)
        }
    }
} catch {
    warn(error.localizedDescription)
    exit(1)
}
