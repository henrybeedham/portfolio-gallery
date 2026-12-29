import Foundation

/// Where a job is in the process, most pressing first (`src/lib/job-stage.ts`).
enum Stage: String, CaseIterable, Sendable {
    case overdue, deliver, invoice, awaiting, upcoming, tentative, done

    var label: String {
        switch self {
        case .overdue: "Overdue"
        case .deliver: "To deliver"
        case .invoice: "To invoice"
        case .awaiting: "Awaiting payment"
        case .upcoming: "Upcoming"
        case .tentative: "Tentative"
        case .done: "Done"
        }
    }
}

extension Job {
    /// Cancelled jobs have no stage. Without invoices, a job is done once it's delivered.
    func stage(invoices: Bool) -> Stage? {
        if status == "cancelled" { return nil }
        if invoices, payment == "overdue" { return .overdue }
        if status == "tentative" { return .tentative }
        if upcoming { return .upcoming }
        if !delivered { return .deliver }
        if !invoices { return .done }
        if payment == "not-invoiced" || payment == "draft" { return .invoice }
        return payment == "paid" ? .done : .awaiting
    }

    var clash: ClashJob { ClashJob(id: id, title: title, startsAt: startsAt, endsAt: endsAt, status: status) }
}

/// Jobs booked on top of each other (`src/lib/job-clash.ts`): the same day is worth a mention, and
/// overlapping times are a clash.
struct Clash: Hashable, Sendable {
    var job: ClashJob
    var overlap: Bool

    private static func minutes(_ value: String) -> Int {
        let parts = Format.clock(value).split(separator: ":").compactMap { Int($0) }
        return parts.count == 2 ? parts[0] * 60 + parts[1] : 0
    }

    /// Minutes from midnight. An end before the start is the next day; with none, two hours are assumed.
    private static func span(_ start: String?, _ end: String?) -> (Int, Int)? {
        guard let start, start.count > 10 else { return nil }
        let from = minutes(start)
        guard let end else { return (from, from + 120) }
        let to = minutes(end)
        return (from, to < from ? to + 1440 : to)
    }

    static func find(id: Int?, startsAt: String?, endsAt: String?, status: String, among others: [ClashJob]) -> [Clash] {
        guard let startsAt, !startsAt.isEmpty, status != "cancelled" else { return [] }
        let mine = span(startsAt, endsAt)
        return others.filter { $0.id != id && $0.status != "cancelled" && $0.startsAt?.prefix(10) == startsAt.prefix(10) }
            .map { other in
                guard let mine, let theirs = span(other.startsAt, other.endsAt) else { return Clash(job: other, overlap: false) }
                return Clash(job: other, overlap: mine.0 < theirs.1 && theirs.0 < mine.1)
            }
            .sorted { $0.overlap && !$1.overlap }
    }
}

/// How photos can be ordered in the admin (`src/lib/sort.ts`).
enum PhotoSort: String, CaseIterable, Sendable {
    case oldest, newest, downloads, opens, random, name

    var label: String {
        switch self {
        case .oldest: "Oldest first"
        case .newest: "Newest first"
        case .downloads: "Most downloaded"
        case .opens: "Most opened"
        case .random: "Random"
        case .name: "File name"
        }
    }

    func apply(_ photos: [Photo], seed: UInt32 = 1) -> [Photo] {
        func time(_ photo: Photo) -> String { photo.takenAt ?? photo.createdAt ?? "" }
        switch self {
        case .oldest: return photos.sorted { (time($0), $0.id) < (time($1), $1.id) }
        case .newest: return photos.sorted { (time($0), $0.id) > (time($1), $1.id) }
        case .downloads: return photos.sorted { ($1.downloads ?? 0, $0.id) < ($0.downloads ?? 0, $1.id) }
        case .opens:
            return photos.sorted {
                ($1.opens ?? 0, $1.downloads ?? 0, $0.id) < ($0.opens ?? 0, $0.downloads ?? 0, $1.id)
            }
        case .name: return photos.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        case .random: return Self.shuffled(photos, seed: seed)
        }
    }

    /// The site's own shuffle, so the same seed gives the same order.
    static func shuffled<Item>(_ items: [Item], seed: UInt32) -> [Item] {
        var state = seed
        func random() -> Double {
            state = state &+ 0x6d2b_79f5
            var t = state
            t = (t ^ (t >> 15)) &* (t | 1)
            t ^= t &+ ((t ^ (t >> 7)) &* (t | 61))
            return Double(t ^ (t >> 14)) / 4_294_967_296
        }
        var result = items
        for i in stride(from: result.count - 1, to: 0, by: -1) {
            result.swapAt(i, Int(random() * Double(i + 1)))
        }
        return result
    }
}
