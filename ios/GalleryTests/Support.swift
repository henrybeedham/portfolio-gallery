import Foundation

@testable import Gallery

private final class Here {}

/// The site's own answers, saved from a sample one (`GalleryTests/Fixtures`).
func fixture(_ name: String) throws -> Data {
    let bundle = Bundle(for: Here.self)
    let url = bundle.url(forResource: name, withExtension: "json") ?? bundle.url(forResource: name, withExtension: "json", subdirectory: "Fixtures")
    return try Data(contentsOf: url ?? URL(filePath: "/missing/\(name).json"))
}

func load<Value: Decodable>(_ name: String, as type: Value.Type = Value.self) throws -> Value {
    try JSONDecoder().decode(Value.self, from: try fixture(name))
}

/// What the site's TypeScript makes of the same inputs (`ios/scripts/reference.ts`).
struct Reference: Decodable {
    struct Case<Input: Decodable, Output: Decodable>: Decodable {
        var input: Input
        var output: Output
    }
    struct Colors: Decodable {
        var seeds: Seeds
        var light: [String: String]
        var dark: [String: String]
        var oppositeOfLight: Seeds
        var oppositeOfDark: Seeds
    }
    struct Shuffle: Decodable {
        var seed: UInt32
        var order: [Int]
    }
    struct Date: Decodable {
        var day: String
        var time: String
    }
    struct Total: Decodable {
        var discount: InvoiceDiscount
        var total: Int
    }
    var colors: [Colors]
    var shuffles: [Shuffle]
    var slugs: [Case<String, String>]
    var bytes: [Case<Int, String>]
    var durations: [Case<Double, String>]
    var days: [Case<String, String>]
    var shortDays: [Case<String, String>]
    var jobDates: [Case<[String?], Date>]
    var jobHours: [Case<[String?], Double?>]
    var expiries: [Case<String, String?>]
    var money: [Case<Int, String>]
    var parsed: [Case<String, Int?>]
    var quantities: [Case<Double, String>]
    var totals: [Total]
    var total: Int

    nonisolated(unsafe) static let site: Reference = {
        do { return try load("reference") } catch { fatalError("Run bun ios/scripts/reference.ts: \(error)") }
    }()
}
