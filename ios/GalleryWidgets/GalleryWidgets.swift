import SwiftUI
import WidgetKit

@main
struct GalleryWidgets: WidgetBundle {
    var body: some Widget {
        OverviewWidget()
        JobsWidget()
        MoneyWidget()
        ActivityWidget()
        TodoWidget()
    }
}

enum WidgetKind: String {
    case overview, jobs, money, activity, todo

    var label: String {
        switch self {
        case .overview: "Overview"
        case .jobs: "Jobs"
        case .money: "Money"
        case .activity: "Activity"
        case .todo: "To-Do"
        }
    }

    var link: URL? {
        let page =
            switch self {
            case .overview, .todo: "dashboard"
            case .jobs: "jobs"
            case .money: "invoices"
            case .activity: "analytics"
            }
        return URL(string: "portfolio-gallery://\(page)")
    }
}

private let home: [WidgetFamily] = [.systemSmall, .systemMedium, .systemLarge]
private let lock: [WidgetFamily] = [.accessoryCircular, .accessoryRectangular, .accessoryInline]

@MainActor private func configuration(_ kind: WidgetKind, _ about: LocalizedStringResource, _ families: [WidgetFamily]) -> some WidgetConfiguration {
    AppIntentConfiguration(kind: kind.rawValue, intent: WidgetOptions.self, provider: SummaryProvider()) { entry in
        WidgetFace(kind: kind, entry: entry)
    }
    .configurationDisplayName(LocalizedStringResource(stringLiteral: kind.label))
    .description(about)
    .supportedFamilies(families)
}

struct OverviewWidget: Widget {
    var body: some WidgetConfiguration {
        configuration(.overview, "Your next job, what’s owed and what needs doing.", [.systemMedium, .systemLarge, .systemExtraLarge])
    }
}

struct JobsWidget: Widget {
    var body: some WidgetConfiguration { configuration(.jobs, "The jobs coming up.", home + lock) }
}

struct MoneyWidget: Widget {
    var body: some WidgetConfiguration { configuration(.money, "What’s outstanding, overdue and paid.", home + lock) }
}

struct ActivityWidget: Widget {
    var body: some WidgetConfiguration { configuration(.activity, "Gallery views and downloads this week.", home + lock) }
}

struct TodoWidget: Widget {
    var body: some WidgetConfiguration { configuration(.todo, "Jobs to deliver and invoice, and overdue invoices.", home + lock) }
}
