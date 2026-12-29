import AppIntents
import SwiftUI
import WidgetKit

/// What a widget has to show at a moment.
struct SummaryEntry: TimelineEntry {
    var date: Date
    var state: State
    var look: Look

    enum State {
        case summary(WidgetSummary)
        case signedOut
        /// Signed in, but the site hasn't been reached yet.
        case unreachable
        /// The sample shown while a widget is being chosen or loaded.
        case sample(WidgetSummary)

        var summary: WidgetSummary? {
            switch self {
            case .summary(let summary), .sample(let summary): summary
            case .signedOut, .unreachable: nil
            }
        }
    }
}

/// The colours a widget is drawn in: one of the site's themes, light or dark or as the phone is.
struct Look {
    var palette = Palette.standard
    var scheme: ColorScheme?

    /// The app's own theme, or the one chosen for this widget.
    static func kept(theme id: String?) -> Look {
        guard let kept = OfflineStore.shared.load("session"), let session = try? API.decode(kept.data) as SiteSession else { return Look() }
        let admin = session.appearance.admin
        guard let theme = session.appearance.theme(id ?? admin.theme) else { return Look() }
        let scheme: ColorScheme? = id != nil ? nil : admin.scheme == "light" ? .light : admin.scheme == "dark" ? .dark : nil
        return Look(palette: Palette(theme), scheme: scheme)
    }
}

// MARK: Choosing a theme

struct ThemeChoice: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Theme"
    static let defaultQuery = ThemeQuery()

    var id: String
    var name: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

    static var all: [ThemeChoice] {
        guard let kept = OfflineStore.shared.load("session"), let session = try? API.decode(kept.data) as SiteSession else { return [] }
        return session.appearance.themes.map { ThemeChoice(id: $0.id, name: $0.name) }
    }
}

struct ThemeQuery: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [ThemeChoice] { ThemeChoice.all.filter { identifiers.contains($0.id) } }
    func suggestedEntities() async throws -> [ThemeChoice] { ThemeChoice.all }
}

struct WidgetOptions: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Widget Options"
    static let description = IntentDescription("How the widget looks.")

    @Parameter(title: "Theme", description: "Leave empty to match the app.")
    var theme: ThemeChoice?
}

// MARK: Loading

struct SummaryProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> SummaryEntry {
        SummaryEntry(date: .now, state: .sample(.sample), look: Look.kept(theme: nil))
    }

    func snapshot(for options: WidgetOptions, in context: Context) async -> SummaryEntry {
        if context.isPreview {
            return SummaryEntry(date: .now, state: .sample(Self.kept() ?? .sample), look: .kept(theme: options.theme?.id))
        }
        return await load(options).entry
    }

    func timeline(for options: WidgetOptions, in context: Context) async -> Timeline<SummaryEntry> {
        let (entry, isFresh) = await load(options)
        // “Today” and “Tomorrow” are the site's words, so ask again soon after midnight.
        let midnight = Calendar.current.nextDate(after: .now, matching: DateComponents(hour: 0, minute: 2), matchingPolicy: .nextTime)
        let next = Date.now.addingTimeInterval(isFresh ? 30 * 60 : 10 * 60)
        return Timeline(entries: [entry], policy: .after(min(next, midnight ?? next)))
    }

    private func load(_ options: WidgetOptions) async -> (entry: SummaryEntry, isFresh: Bool) {
        func entry(_ state: SummaryEntry.State) -> SummaryEntry {
            SummaryEntry(date: .now, state: state, look: .kept(theme: options.theme?.id))
        }
        guard let account = SiteAccount.load() else { return (entry(.signedOut), true) }
        do {
            let data = try await API(account: account).data("GET", "summary")
            let summary: WidgetSummary = try API.decode(data)
            OfflineStore.shared.save(data, for: "summary")
            return (entry(.summary(summary)), true)
        } catch APIError.signedOut {
            return (entry(.signedOut), true)
        } catch {
            return (entry(Self.kept().map { .summary($0) } ?? .unreachable), false)
        }
    }

    private static func kept() -> WidgetSummary? {
        OfflineStore.shared.load("summary").flatMap { try? API.decode($0.data) }
    }
}

extension WidgetSummary {
    /// The kind to show with the site's features: one whose feature is off shows the nearest that's on
    /// (`src/lib/widget-kinds.ts`).
    func shown(_ kind: WidgetKind) -> WidgetKind {
        let (jobs, invoices) = (features.jobs, features.invoices)
        switch kind {
        case .jobs: return jobs ? .jobs : .activity
        case .money: return invoices ? .money : .activity
        case .todo: return jobs || invoices ? .todo : .activity
        case .overview: return jobs && invoices ? .overview : jobs ? .jobs : invoices ? .money : .activity
        case .activity: return .activity
        }
    }

    static let sample: WidgetSummary = {
        func job(_ title: String, _ location: String, _ weekday: String, _ date: String, _ time: String, _ days: Int) -> WidgetJob {
            WidgetJob(
                title: title, client: title, location: location, day: "\(weekday) \(date) Jun", weekday: weekday, date: date, time: time,
                daysUntil: days, when: days == 0 ? "Today" : days == 1 ? "Tomorrow" : "In \(days) days", tentative: false, url: "")
        }
        let views = [12, 18, 9, 22, 30, 41, 26, 19, 33, 47, 38, 52, 44, 61]
        return WidgetSummary(
            site: Site(title: "Gallery", url: ""), generatedAt: "", theme: "", siteScheme: "system",
            jobs: [
                job("Summer Ball", "Town Hall", "Fri", "12", "18:30–23:00", 1), job("Team Portraits", "Studio", "Mon", "15", "10:00–12:00", 4),
                job("Harbour Wedding", "The Quay", "Sat", "20", "13:00–22:00", 9), job("Book Launch", "Library", "Thu", "25", "19:00", 14),
            ],
            money: Money(
                outstanding: "£480.00", unpaidCount: 3, overdue: "£120.00", overdueCount: 1, paidThisMonth: "£640.00", paidThisMonthCount: 4,
                paidThisTaxYear: "£3,250.00", taxYear: "2026–27"),
            activity: Activity(
                views: 294, downloads: 86, previousViews: 158, previousDownloads: 51,
                daily: views.enumerated().map { .init(day: String($0.offset), views: $0.element, downloads: $0.element / 3) },
                top: [
                    .init(title: "Harbour Wedding", views: 142, downloads: 51), .init(title: "Summer Ball", views: 96, downloads: 22),
                    .init(title: "Coastal Light", views: 56, downloads: 13),
                ]),
            todo: Todo(
                count: 3,
                tasks: [
                    .init(label: "Northwind", detail: "£120.00 overdue", kind: "overdue", url: ""),
                    .init(label: "Spring Concert", detail: "To deliver", kind: "deliver", url: ""),
                    .init(label: "Awards Night", detail: "To invoice", kind: "invoice", url: ""),
                ]),
            features: Shown(jobs: true, invoices: true))
    }()
}
