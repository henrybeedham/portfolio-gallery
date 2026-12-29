import Charts
import SwiftUI

struct ChartCard<Content: View>: View {
    var title: String
    var note: String = ""
    @ViewBuilder var content: Content
    @Environment(\.palette) private var palette

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.heading(18, relativeTo: .headline))
                if !note.isEmpty { Text(note).font(.caption).foregroundStyle(palette.muted) }
            }
            content
        }
        .padding(.vertical, 6)
    }
}

/// A line over days, with the day under your finger read out.
struct DailyChart: View {
    var points: [(day: String, value: Int)]
    var unit: String
    var series = 1
    @State private var chosen: Date?
    @Environment(\.palette) private var palette

    private struct Point: Identifiable {
        var date: Date
        var value: Int
        var id: Date { date }
    }
    private var data: [Point] { points.compactMap { point in Format.localDate(point.day).map { Point(date: $0, value: point.value) } } }

    var body: some View {
        if points.count < 2 {
            Text("A chart appears after the second day.").font(.subheadline).foregroundStyle(palette.muted)
        } else {
            let near = chosen.flatMap { date in data.min { abs($0.date.timeIntervalSince(date)) < abs($1.date.timeIntervalSince(date)) } }
            Chart(data) { point in
                AreaMark(x: .value("Day", point.date), y: .value(unit, point.value))
                    .foregroundStyle(palette.series(series).opacity(0.12))
                LineMark(x: .value("Day", point.date), y: .value(unit, point.value))
                    .foregroundStyle(palette.series(series))
                    .lineStyle(StrokeStyle(lineWidth: 2, lineJoin: .round))
                if let near, near.id == point.id {
                    RuleMark(x: .value("Day", point.date))
                        .foregroundStyle(palette.border)
                        .annotation(position: .top, overflowResolution: .init(x: .fit(to: .chart), y: .disabled)) {
                            ChartNote(title: Format.shortDay(Format.isoDay(point.date)), lines: ["\(Format.number(point.value)) \(unit.lowercased())"])
                        }
                    PointMark(x: .value("Day", point.date), y: .value(unit, point.value)).foregroundStyle(palette.series(series))
                }
            }
            .chartXSelection(value: $chosen)
            .themedAxes(palette)
            .frame(height: 170)
        }
    }
}

struct ChartNote: View {
    var title: String
    var lines: [String]
    @Environment(\.palette) private var palette
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).foregroundStyle(palette.muted)
            ForEach(lines, id: \.self) { Text($0).foregroundStyle(palette.text) }
        }
        .font(.caption)
        .monospacedDigit()
        .padding(8)
        .background(palette.surface, in: .rect(cornerRadius: 8))
    }
}

extension View {
    func themedAxes(_ palette: Palette) -> some View {
        chartXAxis {
            AxisMarks { _ in
                AxisValueLabel().foregroundStyle(palette.muted)
            }
        }
        .chartYAxis {
            AxisMarks(values: .automatic(desiredCount: 4)) { _ in
                AxisGridLine().foregroundStyle(palette.border)
                AxisValueLabel().foregroundStyle(palette.muted)
            }
        }
    }
}

/// Things ranked by how much, each with a bar.
struct BarList: View {
    var items: [Share]
    var series = 1
    var empty: String
    var format: (Int) -> String
    @Environment(\.palette) private var palette

    var body: some View {
        if items.isEmpty {
            Text(empty).font(.subheadline).foregroundStyle(palette.muted)
        } else {
            let top = max(items.map(\.value).max() ?? 1, 1)
            ForEach(items) { item in
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(item.label).lineLimit(1)
                        Spacer()
                        VStack(alignment: .trailing, spacing: 0) {
                            Text(format(item.value)).monospacedDigit().foregroundStyle(palette.muted)
                            if let note = item.note { Text(note).font(.caption2).foregroundStyle(palette.muted) }
                        }
                    }
                    .font(.subheadline)
                    GeometryReader { space in
                        Capsule().fill(palette.series(series))
                            .frame(width: max(3, space.size.width * CGFloat(item.value) / CGFloat(top)))
                    }
                    .frame(height: 5)
                    .background(palette.surface, in: .capsule)
                }
                .padding(.vertical, 2)
                .accessibilityElement(children: .combine)
            }
        }
    }
}
