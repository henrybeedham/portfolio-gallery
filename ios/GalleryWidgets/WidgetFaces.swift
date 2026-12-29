import SwiftUI
import WidgetKit

/// A widget of any kind, in any size.
struct WidgetFace: View {
    var kind: WidgetKind
    var entry: SummaryEntry
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var phone

    private var isOnLockScreen: Bool { [.accessoryCircular, .accessoryRectangular, .accessoryInline].contains(family) }

    var body: some View {
        let ink = Ink(palette: entry.look.palette, scheme: entry.look.scheme ?? phone)
        Group {
            if let summary = entry.state.summary {
                let kind = summary.shown(kind)
                Group {
                    if isOnLockScreen { LockFace(kind: kind, summary: summary) } else { HomeFace(kind: kind, summary: summary) }
                }
                .widgetURL(link(kind, summary))
            } else {
                Missing(isSignedOut: { if case .signedOut = entry.state { true } else { false } }())
            }
        }
        .environment(\.ink, ink)
        .containerBackground(for: .widget) { ink.background }
    }
}

extension WidgetFace {
    /// A small widget is all one link, so one about a job opens that job.
    private func link(_ kind: WidgetKind, _ summary: WidgetSummary) -> URL? {
        guard kind == .jobs, family == .systemSmall || isOnLockScreen, let job = summary.jobs.first else { return kind.link }
        return appLink(job.url) ?? kind.link
    }
}

/// The page in the app that one of the site's admin addresses is for.
private func appLink(_ address: String) -> URL? {
    guard let path = URL(string: address)?.path(), path.hasPrefix("/admin/") else { return nil }
    return URL(string: "portfolio-gallery://" + path.dropFirst("/admin/".count))
}

/// The theme's colours, for the side this widget is drawn in.
struct Ink {
    var palette = Palette.standard
    var scheme = ColorScheme.light

    var background: Color { palette.color("bg", scheme) }
    var text: Color { palette.color("text", scheme) }
    var muted: Color { palette.color("text-muted", scheme) }
    var border: Color { palette.color("border", scheme) }
    var tint: Color { palette.tint(scheme) }
    var danger: Color { palette.color("danger", scheme) }
    var warning: Color { palette.color("warning", scheme) }

    func task(_ kind: String) -> Color { kind == "overdue" ? danger : kind == "deliver" ? warning : muted }
}

extension EnvironmentValues {
    @Entry var ink = Ink()
}

private struct Missing: View {
    var isSignedOut: Bool
    @Environment(\.ink) private var ink
    @Environment(\.widgetFamily) private var family

    var body: some View {
        switch family {
        case .accessoryInline: Text(isSignedOut ? "Sign in to Gallery" : "Gallery is offline")
        case .accessoryCircular: Image(systemName: isSignedOut ? "person.crop.circle" : "wifi.slash")
        default:
            VStack(spacing: 6) {
                Image(systemName: isSignedOut ? "person.crop.circle" : "wifi.slash").font(.title3)
                Text(isSignedOut ? "Open Gallery to sign in." : "Couldn’t reach the site.")
                    .font(.footnote).multilineTextAlignment(.center)
            }
            .foregroundStyle(ink.muted)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

// MARK: - Home Screen

private struct HomeFace: View {
    var kind: WidgetKind
    var summary: WidgetSummary

    var body: some View {
        switch kind {
        case .overview: OverviewFace(summary: summary)
        case .jobs: JobsFace(jobs: summary.jobs)
        case .money: MoneyFace(money: summary.money)
        case .activity: ActivityFace(activity: summary.activity)
        case .todo: TodoFace(todo: summary.todo)
        }
    }
}

private struct Caption: View {
    var text: String
    var note: String?
    @Environment(\.ink) private var ink

    init(_ text: String, note: String? = nil) {
        self.text = text
        self.note = note
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(text).foregroundStyle(ink.tint).widgetAccentable()
            Spacer(minLength: 4)
            if let note { Text(note).foregroundStyle(ink.muted) }
        }
        .font(.caption.weight(.medium))
        .lineLimit(1)
    }
}

/// A figure in the site's heading font, with what it is underneath.
private struct Figure: View {
    var value: String
    var label: String
    var size: CGFloat = 28
    var color: Color?
    var isPrivate = false
    @Environment(\.ink) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(value)
                .font(.widgetHeading(size))
                .foregroundStyle(color ?? ink.text)
                .contentTransition(.numericText())
                .privacySensitive(isPrivate)
            Text(label).font(.caption).foregroundStyle(ink.muted)
        }
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .accessibilityElement(children: .combine)
    }
}

private struct Nothing: View {
    var text: String
    @Environment(\.ink) private var ink

    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text).font(.footnote).foregroundStyle(ink.muted).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

/// Opens the page in the app that a site address is for.
private struct PageLink<Label: View>: View {
    var address: String
    @ViewBuilder var label: Label

    var body: some View {
        if let url = appLink(address) { Link(destination: url) { label } } else { label }
    }
}

private struct JobRow: View {
    var job: WidgetSummary.WidgetJob
    @Environment(\.ink) private var ink

    var body: some View {
        PageLink(address: job.url) {
            HStack(spacing: 10) {
                VStack(spacing: 0) {
                    Text(job.weekday).font(.caption2).foregroundStyle(job.daysUntil <= 1 ? ink.tint : ink.muted).widgetAccentable()
                    Text(job.date).font(.widgetHeading(18)).foregroundStyle(ink.text)
                }
                .frame(width: 30)
                VStack(alignment: .leading, spacing: 1) {
                    Text(job.title).font(.subheadline.weight(.medium)).foregroundStyle(ink.text)
                    Text(Format.list(job.daysUntil <= 1 ? job.when : nil, job.time, job.tentative ? "Tentative" : nil, job.location))
                        .font(.caption).foregroundStyle(ink.muted)
                }
                .lineLimit(1)
                Spacer(minLength: 0)
            }
            .accessibilityElement(children: .combine)
        }
    }
}

private struct TaskRow: View {
    var task: WidgetSummary.Todo.Task
    @Environment(\.ink) private var ink

    var body: some View {
        PageLink(address: task.url) {
            HStack(spacing: 10) {
                Capsule().fill(ink.task(task.kind)).frame(width: 3, height: 26).widgetAccentable()
                VStack(alignment: .leading, spacing: 1) {
                    Text(task.label).font(.subheadline.weight(.medium)).foregroundStyle(ink.text)
                    Text(task.detail).font(.caption).foregroundStyle(task.kind == "overdue" ? ink.danger : ink.muted)
                        .privacySensitive(task.kind == "overdue")
                }
                .lineLimit(1)
                Spacer(minLength: 0)
            }
            .accessibilityElement(children: .combine)
        }
    }
}

/// Rows with a hairline between them, kept to the top.
private struct Rows<Item: Hashable, Row: View>: View {
    var items: [Item]
    @ViewBuilder var row: (Item) -> Row
    @Environment(\.ink) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                if index > 0 { Rectangle().fill(ink.border).frame(height: 0.5) }
                row(item)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

private struct JobsFace: View {
    var jobs: [WidgetSummary.WidgetJob]
    @Environment(\.ink) private var ink
    @Environment(\.widgetFamily) private var family

    var body: some View {
        if family == .systemSmall {
            VStack(alignment: .leading, spacing: 0) {
                Caption(jobs.first?.when ?? "Jobs")
                if let job = jobs.first {
                    Spacer(minLength: 6)
                    Text(job.title).font(.widgetHeading(20)).foregroundStyle(ink.text).lineLimit(3).minimumScaleFactor(0.8)
                    Spacer(minLength: 6)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(job.day)
                        if !job.time.isEmpty { Text(job.time) }
                        if !job.location.isEmpty { Text(job.location) }
                    }
                    .font(.caption).foregroundStyle(ink.muted).lineLimit(1)
                } else {
                    Nothing("No jobs coming up.")
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        } else {
            VStack(alignment: .leading, spacing: 9) {
                Caption("Jobs")
                if jobs.isEmpty {
                    Nothing("No jobs coming up.")
                } else {
                    Rows(items: Array(jobs.prefix(family == .systemMedium ? 2 : 6))) { JobRow(job: $0) }
                }
            }
        }
    }
}

private struct MoneyFace: View {
    var money: WidgetSummary.Money
    /// Drawn as if in this size, inside a bigger widget.
    var size: WidgetFamily?
    @Environment(\.ink) private var ink
    @Environment(\.widgetFamily) private var widget
    private var family: WidgetFamily { size ?? widget }

    private var unpaid: String { money.unpaidCount == 0 ? "Nothing outstanding" : Format.plural(money.unpaidCount, "invoice") }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Caption("Outstanding")
            Spacer(minLength: 4)
            Figure(value: money.outstanding, label: unpaid, size: family == .systemSmall ? 28 : 36, isPrivate: true)
            Spacer(minLength: 6)
            switch family {
            case .systemSmall:
                if money.overdueCount > 0 {
                    Text("\(money.overdue) overdue").font(.caption).foregroundStyle(ink.danger).lineLimit(1).privacySensitive()
                } else {
                    Text("\(money.paidThisMonth) paid this month").font(.caption).foregroundStyle(ink.muted).lineLimit(2).privacySensitive()
                }
            case .systemMedium:
                Rectangle().fill(ink.border).frame(height: 0.5).padding(.bottom, 8)
                HStack(alignment: .top, spacing: 12) { overdue; month; year }
            default:
                Rectangle().fill(ink.border).frame(height: 0.5)
                Spacer(minLength: 6)
                overdue
                Spacer(minLength: 6)
                Rectangle().fill(ink.border).frame(height: 0.5)
                Spacer(minLength: 6)
                month
                Spacer(minLength: 6)
                Rectangle().fill(ink.border).frame(height: 0.5)
                Spacer(minLength: 6)
                year
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var figure: CGFloat { family == .systemMedium ? 17 : 26 }
    private var overdue: some View {
        Figure(value: money.overdue, label: "Overdue", size: figure, color: money.overdueCount > 0 ? ink.danger : nil, isPrivate: true)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
    private var month: some View {
        Figure(value: money.paidThisMonth, label: "This month", size: figure, isPrivate: true).frame(maxWidth: .infinity, alignment: .leading)
    }
    private var year: some View {
        Figure(value: money.paidThisTaxYear, label: money.taxYear, size: figure, isPrivate: true).frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct ActivityFace: View {
    var activity: WidgetSummary.Activity
    var size: WidgetFamily?
    @Environment(\.ink) private var ink
    @Environment(\.widgetFamily) private var widget
    private var family: WidgetFamily { size ?? widget }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Caption("This Week")
            HStack(alignment: .top, spacing: 14) {
                Figure(value: Format.number(activity.views), label: change(activity.views, activity.previousViews, "views"))
                if family != .systemSmall {
                    Figure(value: Format.number(activity.downloads), label: change(activity.downloads, activity.previousDownloads, "downloads"))
                }
                Spacer(minLength: 0)
            }
            Columns(daily: activity.daily).frame(maxHeight: family == .systemLarge ? 90 : .infinity)
            if family == .systemSmall {
                Text(Format.plural(activity.downloads, "download")).font(.caption).foregroundStyle(ink.muted)
            }
            if family == .systemLarge, !activity.top.isEmpty {
                Rows(items: Array(activity.top.prefix(4))) { album in
                    HStack {
                        Text(album.title).font(.subheadline).foregroundStyle(ink.text)
                        Spacer()
                        Text(Format.plural(album.views, "view")).font(.caption).foregroundStyle(ink.muted)
                    }
                    .lineLimit(1)
                }
                .padding(.top, 4)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    /// “views, up 12%”, against the week before.
    private func change(_ now: Int, _ before: Int, _ what: String) -> String {
        guard family != .systemSmall, before > 0, now != before else { return what }
        let percent = Int((Double(abs(now - before)) / Double(before) * 100).rounded())
        return "\(what), \(now > before ? "up" : "down") \(percent)%"
    }
}

/// Views on each of the last fourteen days, this week in the theme's highlight.
private struct Columns: View {
    var daily: [WidgetSummary.Activity.Day]
    @Environment(\.ink) private var ink

    var body: some View {
        let most = max(daily.map(\.views).max() ?? 0, 1)
        GeometryReader { space in
            HStack(alignment: .bottom, spacing: 3) {
                ForEach(Array(daily.enumerated()), id: \.offset) { index, day in
                    let isThisWeek = index >= daily.count - 7
                    RoundedRectangle(cornerRadius: 2)
                        .fill(isThisWeek ? ink.tint : ink.muted.opacity(0.3))
                        .frame(height: max(2, space.size.height * Double(day.views) / Double(most)))
                        .widgetAccentable(isThisWeek)
                }
            }
            .frame(maxHeight: .infinity, alignment: .bottom)
        }
        .accessibilityHidden(true)
    }
}

private struct TodoFace: View {
    var todo: WidgetSummary.Todo
    @Environment(\.ink) private var ink
    @Environment(\.widgetFamily) private var family

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            Caption("To Do", note: todo.count > 0 && family != .systemSmall ? Format.number(todo.count) : nil)
            if todo.tasks.isEmpty {
                Nothing("Nothing needs doing.")
            } else if family == .systemSmall {
                Spacer(minLength: 0)
                Figure(value: Format.number(todo.count), label: todo.count == 1 ? "thing to do" : "things to do", size: 34)
                Spacer(minLength: 0)
                if let task = todo.tasks.first {
                    Text("\(task.label): \(task.detail)").font(.caption).foregroundStyle(ink.muted).lineLimit(2).privacySensitive(task.kind == "overdue")
                }
            } else {
                Rows(items: Array(todo.tasks.prefix(family == .systemMedium ? 2 : 6))) { TaskRow(task: $0) }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

private struct OverviewFace: View {
    var summary: WidgetSummary
    @Environment(\.ink) private var ink
    @Environment(\.widgetFamily) private var family

    var body: some View {
        switch family {
        case .systemMedium:
            HStack(alignment: .top, spacing: 16) {
                VStack(alignment: .leading, spacing: 8) {
                    Caption(summary.jobs.first.map { "Next Job · \($0.when)" } ?? "Next Job")
                    if let job = summary.jobs.first {
                        PageLink(address: job.url) {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(job.title).font(.widgetHeading(20)).foregroundStyle(ink.text).lineLimit(2)
                                Text(Format.list(job.day, job.time)).font(.caption).foregroundStyle(ink.muted).lineLimit(2)
                                if !job.location.isEmpty { Text(job.location).font(.caption).foregroundStyle(ink.muted).lineLimit(1) }
                            }
                        }
                    } else {
                        Nothing("No jobs coming up.")
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                VStack(alignment: .leading, spacing: 0) { figures }.frame(width: 104, alignment: .leading)
            }
        case .systemExtraLarge:
            HStack(alignment: .top, spacing: 28) {
                column
                VStack(alignment: .leading, spacing: 9) {
                    MoneyFace(money: summary.money, size: .systemMedium).frame(height: 130)
                    Rectangle().fill(ink.border).frame(height: 0.5)
                    ActivityFace(activity: summary.activity, size: .systemMedium)
                }
            }
        default: column
        }
    }

    @ViewBuilder private var figures: some View {
        Figure(value: summary.money.outstanding, label: "Outstanding", size: 19, isPrivate: true)
        Spacer(minLength: 4)
        Figure(value: Format.number(summary.todo.count), label: "To do", size: 19)
        Spacer(minLength: 4)
        Figure(value: Format.number(summary.activity.views), label: "Views this week", size: 19)
    }

    private var column: some View {
        VStack(alignment: .leading, spacing: 9) {
            if family == .systemLarge {
                HStack(alignment: .top, spacing: 12) {
                    Figure(value: summary.money.outstanding, label: "Outstanding", size: 20, isPrivate: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Figure(value: summary.money.paidThisMonth, label: "Paid this month", size: 20, isPrivate: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Figure(value: Format.number(summary.activity.views), label: "Views this week", size: 20)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                Rectangle().fill(ink.border).frame(height: 0.5)
            }
            Caption("Jobs")
            if summary.jobs.isEmpty { Nothing("No jobs coming up.") } else { Rows(items: Array(summary.jobs.prefix(2))) { JobRow(job: $0) } }
            Rectangle().fill(ink.border).frame(height: 0.5)
            Caption("To Do", note: summary.todo.count > 0 ? Format.number(summary.todo.count) : nil)
            if summary.todo.tasks.isEmpty {
                Nothing("Nothing needs doing.")
            } else {
                Rows(items: Array(summary.todo.tasks.prefix(2))) { TaskRow(task: $0) }
            }
        }
    }
}

// MARK: - Lock Screen

private struct LockFace: View {
    var kind: WidgetKind
    var summary: WidgetSummary
    @Environment(\.widgetFamily) private var family

    var body: some View {
        switch family {
        case .accessoryInline: inline
        case .accessoryCircular: circle
        default: rectangle.frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder private var inline: some View {
        switch kind {
        case .money: Label("\(summary.money.outstanding) owed", systemImage: "sterlingsign.circle").privacySensitive()
        case .activity: Label("\(Format.plural(summary.activity.views, "view")) this week", systemImage: "eye")
        case .todo: Label(summary.todo.count == 0 ? "Nothing to do" : "\(Format.number(summary.todo.count)) to do", systemImage: "checklist")
        case .jobs, .overview:
            Label(summary.jobs.first.map { "\($0.when): \($0.title)" } ?? "No jobs", systemImage: "camera")
        }
    }

    private var circle: some View {
        let (value, label, icon): (String, String, String) =
            switch kind {
            case .money: (Format.number(summary.money.unpaidCount), "unpaid", "sterlingsign")
            case .activity: (Format.number(summary.activity.views), "views", "eye")
            case .todo: (Format.number(summary.todo.count), "to do", "checklist")
            case .jobs, .overview: (summary.jobs.first.map { String($0.daysUntil) } ?? "–", summary.jobs.first?.daysUntil == 1 ? "day" : "days", "camera")
            }
        return ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: -1) {
                Image(systemName: icon).font(.system(size: 11, weight: .medium)).widgetAccentable()
                Text(value).font(.system(size: 20, weight: .semibold)).minimumScaleFactor(0.5).lineLimit(1)
                Text(label).font(.system(size: 10))
            }
            .padding(6)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var rectangle: some View {
        switch kind {
        case .money:
            VStack(alignment: .leading) {
                Text("Outstanding").font(.headline).widgetAccentable()
                Text(summary.money.outstanding).privacySensitive()
                Text(summary.money.overdueCount > 0 ? "\(summary.money.overdue) overdue" : Format.plural(summary.money.unpaidCount, "invoice"))
                    .foregroundStyle(.secondary).privacySensitive()
            }
        case .activity:
            VStack(alignment: .leading) {
                Text("This Week").font(.headline).widgetAccentable()
                Text(Format.plural(summary.activity.views, "view"))
                Text(Format.plural(summary.activity.downloads, "download")).foregroundStyle(.secondary)
            }
        case .todo:
            VStack(alignment: .leading) {
                Text(summary.todo.count == 0 ? "Nothing to Do" : "\(Format.number(summary.todo.count)) to Do").font(.headline).widgetAccentable()
                ForEach(summary.todo.tasks.prefix(2), id: \.self) { Text($0.label).lineLimit(1) }
            }
        case .jobs, .overview:
            if let job = summary.jobs.first {
                VStack(alignment: .leading) {
                    Text(job.title).font(.headline).widgetAccentable()
                    Text(Format.list(job.when, job.time))
                    Text(job.location.isEmpty ? job.client : job.location).foregroundStyle(.secondary)
                }
                .lineLimit(1)
            } else {
                Text("No jobs coming up")
            }
        }
    }
}
