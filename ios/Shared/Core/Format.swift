import Foundation

/// Dates and words as the site writes them (`src/lib/utils.ts`). Days are `YYYY-MM-DD` and job times
/// are `YYYY-MM-DDTHH:mm`, both without a time zone; everything else is an ISO date in UTC.
enum Format {
    static let locale = Locale(identifier: "en_GB")
    private static let utc = TimeZone(identifier: "UTC")!

    static let utcCalendar: Calendar = {
        var calendar = Calendar(identifier: .iso8601)
        calendar.timeZone = utc
        calendar.locale = locale
        return calendar
    }()

    /// The day at midnight UTC, for formatting and sums without time zones shifting it.
    static func date(day: String?) -> Date? {
        guard let parts = day?.prefix(10).split(separator: "-").compactMap({ Int($0) }), parts.count == 3 else { return nil }
        return utcCalendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }

    static func isoDay(_ date: Date, in calendar: Calendar = .current) -> String {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    static func today(_ now: Date = .now) -> String { isoDay(now) }

    static func addDays(_ day: String, _ days: Int) -> String {
        guard let date = date(day: day), let moved = utcCalendar.date(byAdding: .day, value: days, to: date) else { return day }
        return isoDay(moved, in: utcCalendar)
    }

    static func days(from: String, to: String) -> Int {
        guard let a = date(day: from), let b = date(day: to) else { return 0 }
        return Int((b.timeIntervalSince(a) / 86_400).rounded())
    }

    private static func style(_ template: Date.FormatStyle) -> Date.FormatStyle {
        var style = template
        style.timeZone = utc
        style.locale = locale
        return style
    }

    /// “14 November 2026”.
    static func longDay(_ day: String?) -> String {
        date(day: day)?.formatted(style(.dateTime.day().month(.wide).year())) ?? day ?? ""
    }

    /// “14 Nov 2026”.
    static func shortDay(_ day: String?) -> String {
        date(day: day)?.formatted(style(.dateTime.day().month(.abbreviated).year())) ?? day ?? ""
    }

    static func weekday(_ day: String?) -> String { date(day: day)?.formatted(style(.dateTime.weekday(.abbreviated))) ?? "" }
    static func month(_ day: String?) -> String { date(day: day)?.formatted(style(.dateTime.month(.abbreviated))) ?? "" }
    static func dayNumber(_ day: String?) -> String { date(day: day)?.formatted(style(.dateTime.day())) ?? "" }

    /// “Tue 8 Dec 2026” and “18:15–23:00” from a job's start and end.
    static func jobDate(_ start: String?, _ end: String? = nil) -> (day: String, time: String) {
        guard let start, let date = date(day: start) else { return (start ?? "", "") }
        let weekday = date.formatted(style(.dateTime.weekday(.abbreviated)))
        let day = "\(weekday) \(shortDay(start))"
        let time = clock(start)
        if !time.isEmpty, let end { return (day, "\(time)–\(clock(end))") }
        return (day, time == "00:00" ? "" : time)
    }

    /// The `HH:mm` of a job's start or end, or nothing for a day alone.
    static func clock(_ value: String) -> String {
        guard value.count >= 16, value.dropFirst(10).first == "T" else { return "" }
        return String(value.dropFirst(11).prefix(5))
    }

    static func instant(_ iso: String?) -> Date? {
        guard let iso, !iso.isEmpty else { return nil }
        return (try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(iso))
            ?? (try? Date.ISO8601FormatStyle().parse(iso))
    }

    static func iso(_ date: Date) -> String {
        date.formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true))
    }

    /// “14 Nov 2026, 18:02”, in the phone's own time zone.
    static func dateTime(_ iso: String?) -> String {
        guard let date = instant(iso) else { return iso ?? "" }
        return dateTime(date)
    }

    static func dateTime(_ date: Date) -> String {
        date.formatted(.dateTime.day().month(.abbreviated).year().hour(.twoDigits(amPM: .omitted)).minute(.twoDigits).locale(locale))
    }

    static func ago(_ date: Date) -> String {
        date.formatted(.relative(presentation: .named).locale(locale))
    }

    static func number(_ value: Int) -> String { value.formatted(.number.locale(locale)) }

    static func plural(_ count: Int, _ one: String, _ many: String? = nil) -> String {
        "\(number(count)) \(count == 1 ? one : many ?? one + "s")"
    }

    static func bytes(_ bytes: Int) -> String {
        guard bytes > 0 else { return "0 B" }
        let units = ["B", "KB", "MB", "GB", "TB"]
        let exponent = min(Int(log(Double(bytes)) / log(1024)), units.count - 1)
        let value = Double(bytes) / pow(1024, Double(exponent))
        return (value >= 100 || exponent == 0 ? String(Int(value.rounded())) : String(format: "%.1f", value)) + " \(units[exponent])"
    }

    /// 42 → “0:42”, 3725 → “1:02:05”.
    static func duration(_ seconds: Double?) -> String {
        guard let seconds, seconds.isFinite, seconds > 0 else { return "" }
        let total = Int(seconds.rounded())
        let (hours, minutes, rest) = (total / 3600, total / 60 % 60, total % 60)
        return hours > 0 ? String(format: "%d:%02d:%02d", hours, minutes, rest) : String(format: "%d:%02d", minutes, rest)
    }

    static func hours(_ hours: Double) -> String {
        guard hours > 0 else { return "—" }
        let whole = Int(hours)
        let minutes = Int(((hours - Double(whole)) * 60).rounded())
        if whole == 0 { return "\(minutes)m" }
        return minutes > 0 ? "\(whole)h \(minutes)m" : "\(whole)h"
    }

    /// A short countdown when an expiry date is within the next 30 days.
    static func expiry(_ iso: String?, now: Date = .now) -> String? {
        guard let date = instant(iso) else { return nil }
        let hours = date.timeIntervalSince(now) / 3600
        if hours <= 0 { return "Expired" }
        if hours > 24 * 30 { return nil }
        if hours < 1 { return "Expires in less than an hour" }
        if hours < 48 { return "Expires in \(plural(Int(hours.rounded()), "hour"))" }
        return "Expires in \(Int((hours / 24).rounded())) days"
    }

    /// Records from before invoices were made here can have no number.
    static func invoice(_ number: String) -> String { number.isEmpty ? "No number" : number }

    static func slug(_ text: String) -> String {
        let plain = text.decomposedStringWithCompatibilityMapping.unicodeScalars.filter {
            !(0x300...0x36f).contains($0.value)
        }
        let lower = String(String.UnicodeScalarView(plain)).lowercased().replacing("&", with: " and ")
        let dashed = lower.replacing(/[^a-z0-9]+/, with: "-").trimmingCharacters(in: ["-"])
        return String(dashed.prefix(80))
    }

    private static func fold(_ text: String) -> String {
        text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: locale)
    }

    /// Whether every word of `query` is somewhere in `fields`. An empty query matches everything.
    static func matches(_ query: String, _ fields: String?...) -> Bool { matches(query, in: fields) }

    static func matches(_ query: String, in fields: [String?]) -> Bool {
        let words = fold(query).split(whereSeparator: \.isWhitespace)
        guard !words.isEmpty else { return true }
        let haystack = fold(fields.compactMap { $0 }.joined(separator: " "))
        return words.allSatisfy { haystack.contains($0) }
    }

    static func list(_ parts: String?..., separator: String = " · ") -> String {
        parts.compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: separator)
    }
}
