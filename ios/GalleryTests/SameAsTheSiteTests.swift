import Foundation
import Testing

@testable import Gallery

/// Code the app has its own copy of gives what the site's gives.
struct SameAsTheSiteTests {
    let site = Reference.site

    /// Within a step or two out of 255: the two round differently in the last place.
    private func expectSame(_ mine: [String: String], _ theirs: [String: String], _ what: String) {
        #expect(Set(mine.keys) == Set(theirs.keys), "\(what)")
        for (key, value) in theirs {
            guard let a = RGBA(mine[key]), let b = RGBA(value) else {
                Issue.record("\(what) \(key): \(mine[key] ?? "nothing") and \(value)")
                continue
            }
            let furthest = max(abs(a.r - b.r), abs(a.g - b.g), abs(a.b - b.b))
            #expect(furthest <= 1.01 && abs(a.a - b.a) < 0.01, "\(what) \(key): \(mine[key]!), not \(value)")
        }
    }

    @Test func themeColours() {
        for theme in site.colors {
            expectSame(ThemeColors.derive(theme.seeds, .light), theme.light, "\(theme.seeds.bg) light")
            expectSame(ThemeColors.derive(theme.seeds, .dark), theme.dark, "\(theme.seeds.bg) dark")
        }
    }

    @Test func theOtherSideOfATheme() {
        func colors(_ seeds: Seeds) -> [String: String] { ["bg": seeds.bg, "text": seeds.text, "accent": seeds.accent] }
        for theme in site.colors {
            expectSame(colors(ThemeColors.opposite(theme.seeds, from: .light)), colors(theme.oppositeOfLight), "\(theme.seeds.bg) to dark")
            expectSame(colors(ThemeColors.opposite(theme.seeds, from: .dark)), colors(theme.oppositeOfDark), "\(theme.seeds.bg) to light")
        }
    }

    @Test func shuffling() {
        for shuffle in site.shuffles { #expect(PhotoSort.shuffled(Array(0..<20), seed: shuffle.seed) == shuffle.order) }
    }

    @Test func words() {
        for sample in site.slugs { #expect(Format.slug(sample.input) == sample.output) }
        for sample in site.bytes { #expect(Format.bytes(sample.input) == sample.output) }
        for sample in site.durations { #expect(Format.duration(sample.input) == sample.output) }
    }

    @Test func dates() throws {
        for sample in site.days { #expect(Format.longDay(sample.input) == sample.output) }
        for sample in site.shortDays { #expect(Format.shortDay(sample.input) == sample.output) }
        for sample in site.jobDates {
            let mine = Format.jobDate(sample.input[0], sample.input[1])
            // Whether there's a comma after the weekday depends on the version of Node.
            #expect(mine.day == sample.output.day.replacing(",", with: ""))
            #expect(mine.time == sample.output.time)
        }
        for sample in site.jobHours { #expect(Format.jobHours(sample.input[0], sample.input[1]) == sample.output) }
        let now = try #require(Format.instant("2026-06-01T12:00:00Z"))
        for sample in site.expiries { #expect(Format.expiry(sample.input, now: now) == sample.output) }
    }

    @Test func money() {
        for sample in site.money { #expect(Money.format(sample.input) == sample.output) }
        for sample in site.parsed { #expect(Money.parse(sample.input) == sample.output) }
        for sample in site.quantities { #expect(Money.quantity(sample.input) == sample.output) }
        let items = [InvoiceItem(description: "", quantity: 2.5, rate: 6000), InvoiceItem(description: "", quantity: 1, rate: 1999)]
        #expect(Money.total(items, nil) == site.total)
        for sample in site.totals { #expect(Money.total(items, sample.discount) == sample.total) }
    }
}
