import SwiftUI

/// A figure with what it is and a word about it.
struct Stat: Identifiable {
    var label: String
    var value: String
    var note: String = ""
    var isDanger = false
    var action: (() -> Void)?
    var id: String { label }
}

struct StatGrid: View {
    var stats: [Stat]
    @Environment(\.palette) private var palette
    @Environment(\.dynamicTypeSize) private var type
    @State private var width: CGFloat = 0

    /// As many as fit, without leaving one alone on the last row.
    private var columns: Int {
        let least: CGFloat = type.isAccessibilitySize ? 260 : 150
        let fit = min(max(1, Int((width + 12) / (least + 12))), stats.count)
        return fit > 2 && stats.count % fit == 1 ? fit - 1 : max(fit, 1)
    }

    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: columns), spacing: 12) {
            ForEach(stats) { stat in
                if let action = stat.action {
                    Button(action: action) { cell(stat) }.buttonStyle(.plain)
                } else {
                    cell(stat)
                }
            }
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }

    private func cell(_ stat: Stat) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(stat.label).font(.caption).foregroundStyle(palette.muted)
            Text(stat.value)
                .font(.heading(26))
                .foregroundStyle(stat.isDanger ? palette.danger : palette.text)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .contentTransition(.numericText())
            if !stat.note.isEmpty { Text(stat.note).font(.caption).foregroundStyle(palette.muted).lineLimit(2) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding(14)
        .background(palette.card, in: .rect(cornerRadius: 16))
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }
}

/// Stats at the top of a list, outside its cards.
struct StatRows: View {
    var stats: [Stat]
    var body: some View {
        Section {
            StatGrid(stats: stats).listRowInsets(EdgeInsets()).listRowBackground(Color.clear).listRowSeparator(.hidden)
        }
    }
}

/// A small word on a tint of its own colour.
struct Badge: View {
    enum Kind { case plain, tint, success, warning, danger }
    var text: String
    var kind = Kind.plain
    @Environment(\.palette) private var palette

    init(_ text: String, _ kind: Kind = .plain) {
        self.text = text
        self.kind = kind
    }

    var body: some View {
        Text(text)
            .font(.caption2.weight(.medium))
            .foregroundStyle(color)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(color.opacity(0.12), in: .capsule)
            .fixedSize()
    }

    private var color: Color {
        switch kind {
        case .plain: palette.muted
        case .tint: palette.tint
        case .success: palette.success
        case .warning: palette.warning
        case .danger: palette.danger
        }
    }
}

extension Badge {
    init(_ state: InvoiceState) {
        self.init(state.label, state == .paid ? .success : state == .overdue ? .danger : state == .draft ? .plain : .warning)
    }
}

/// A coloured bar down the side of a job or invoice, for where it's got to.
struct StageBar: View {
    var color: Color
    var body: some View {
        Capsule().fill(color).frame(width: 4).frame(minHeight: 34).accessibilityHidden(true)
    }
}

/// The little calendar page beside a job.
struct DayTile: View {
    var day: String?
    @Environment(\.palette) private var palette

    var body: some View {
        VStack(spacing: 0) {
            if let day {
                Text(Format.weekday(day)).font(.caption2).foregroundStyle(palette.muted)
                Text(Format.dayNumber(day)).font(.heading(22)).foregroundStyle(palette.text)
                Text(Format.month(day)).font(.caption2).foregroundStyle(palette.muted)
            } else {
                Image(systemName: "calendar.badge.exclamationmark").foregroundStyle(palette.subtle)
            }
        }
        .frame(width: 46)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(day.map(Format.longDay) ?? "No date")
    }
}

/// Filters across the top of a list, one at a time, with how many are in each.
struct FilterBar<Value: Hashable>: View {
    struct Option: Identifiable {
        var value: Value
        var label: String
        var count: Int?
        var id: Value { value }
    }
    var options: [Option]
    @Binding var selection: Value
    @Environment(\.palette) private var palette

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(options) { option in
                    let isOn = option.value == selection
                    Button {
                        withAnimation(.snappy) { selection = option.value }
                    } label: {
                        HStack(spacing: 6) {
                            Text(option.label)
                            if let count = option.count { Text("\(count)").opacity(0.7).monospacedDigit() }
                        }
                        .font(.subheadline)
                        .padding(.horizontal, 14)
                        .frame(minHeight: 36)
                        .foregroundStyle(isOn ? palette.onTint : palette.text)
                        .background(isOn ? palette.tint : palette.card, in: .capsule)
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(isOn ? .isSelected : [])
                }
            }
            .padding(.vertical, 2)
        }
        .scrollClipDisabled()
    }
}

/// The filters as the first thing in a list.
struct FilterRow<Value: Hashable>: View {
    var options: [FilterBar<Value>.Option]
    @Binding var selection: Value
    var body: some View {
        Section {
            FilterBar(options: options, selection: $selection)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
        }
    }
}

struct EmptyRow: View {
    var title: String
    var message: String
    var icon: String
    var body: some View {
        ContentUnavailableView(title, systemImage: icon, description: Text(message))
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
    }
}

/// A label and its value, with the value allowed to wrap.
struct Fact: View {
    var label: String
    var value: String
    @Environment(\.palette) private var palette
    init(_ label: String, _ value: String) {
        self.label = label
        self.value = value
    }
    var body: some View {
        LabeledContent(label) { Text(value).foregroundStyle(palette.muted).multilineTextAlignment(.trailing).textSelection(.enabled) }
    }
}

/// Follows work the site is doing in the background until it's finished.
struct TaskProgressRow: View {
    var task: SiteTask

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(task.label)
                Spacer()
                Text(task.isRunning ? "\(Format.number(task.done)) of \(Format.number(task.total))" : task.status == "error" ? "Failed" : "Done")
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }
            .font(.subheadline)
            ProgressView(value: Double(task.done), total: Double(max(task.total, 1)))
            if task.failed > 0 { Text("\(Format.number(task.failed)) couldn’t be done").font(.footnote).foregroundStyle(.secondary) }
            if let message = task.message { Text(message).font(.footnote).foregroundStyle(.secondary) }
        }
        .accessibilityElement(children: .combine)
    }
}

extension AppModel {
    /// Asks how a task is getting on every second until it's finished.
    func follow(_ task: SiteTask, update: (SiteTask) -> Void) async {
        var task = task
        update(task)
        var misses = 0
        while task.isRunning, !Task.isCancelled, let api {
            try? await Task.sleep(for: .seconds(1))
            do {
                task = try await api.get("tasks/\(task.id)", as: TaskAnswer.self).job
                misses = 0
                update(task)
            } catch {
                misses += 1
                if misses > 5 { return failed(error) }
            }
        }
        if !Task.isCancelled { changed() }
    }
}

/// A share sheet for a file that's been downloaded.
struct SharedFile: Identifiable {
    var url: URL
    var id: URL { url }
}

struct ShareSheet: UIViewControllerRepresentable {
    var items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

extension View {
    /// Disables a control and fades it. A list button with its own tint looks the same disabled
    /// as enabled otherwise.
    func unavailable(_ isUnavailable: Bool) -> some View {
        disabled(isUnavailable).opacity(isUnavailable ? 0.45 : 1)
    }
}
