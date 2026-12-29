import Charts
import SwiftUI

/// Stacked columns, with the one under your finger read out.
struct ColumnChart: View {
    struct Series: Identifiable {
        var label: String
        var color: Int
        var id: String { label }
    }
    struct Column: Identifiable {
        var id: String
        var short: String
        var long: String
        /// One for each series.
        var values: [Int]
        var note: String?
        /// A month that hasn't happened yet.
        var isMuted = false
    }

    var label: String
    var series: [Series]
    var columns: [Column]
    var empty: String
    var height: CGFloat = 200
    var format: (Int) -> String
    var axisFormat: (Int) -> String = Format.number
    @State private var chosen: String?
    @Environment(\.palette) private var palette

    var body: some View {
        if columns.allSatisfy({ $0.values.allSatisfy { $0 == 0 } }) {
            Text(empty).font(.subheadline).foregroundStyle(palette.muted)
        } else {
            VStack(alignment: .leading, spacing: 10) {
                if series.count > 1 { legend }
                chart
            }
        }
    }

    private var legend: some View {
        FlowLayout(spacing: 12) {
            ForEach(series) { item in
                HStack(spacing: 5) {
                    Circle().fill(palette.series(item.color)).frame(width: 8, height: 8)
                    Text(item.label).font(.caption).foregroundStyle(palette.muted)
                }
            }
        }
        .accessibilityHidden(true)
    }

    private var chart: some View {
        Chart {
            ForEach(columns) { column in
                ForEach(Array(series.enumerated()), id: \.offset) { index, item in
                    BarMark(x: .value("Period", column.id), y: .value(item.label, column.values[index]), width: columns.count < 5 ? .fixed(44) : .ratio(0.62))
                        .foregroundStyle(palette.series(item.color).opacity(opacity(column)))
                        .accessibilityLabel(column.long)
                        .accessibilityValue("\(item.label), \(format(column.values[index]))")
                }
            }
            if let column = columns.first(where: { $0.id == chosen }) {
                RuleMark(x: .value("Period", column.id))
                    .foregroundStyle(.clear)
                    .annotation(position: .top, overflowResolution: .init(x: .fit(to: .chart), y: .fit(to: .chart))) {
                        ChartNote(title: column.long, lines: lines(column))
                    }
            }
        }
        .chartXSelection(value: $chosen)
        .chartXScale(domain: columns.map(\.id))
        .chartXAxis {
            AxisMarks(values: ticks) { mark in
                AxisValueLabel {
                    if let id = mark.as(String.self), let column = columns.first(where: { $0.id == id }) { Text(column.short) }
                }
                .foregroundStyle(palette.muted)
            }
        }
        .chartYAxis {
            AxisMarks(values: .automatic(desiredCount: 4)) { mark in
                AxisGridLine().foregroundStyle(palette.border)
                AxisValueLabel { if let value = mark.as(Int.self) { Text(axisFormat(value)) } }.foregroundStyle(palette.muted)
            }
        }
        .frame(height: height)
        .accessibilityLabel(label)
    }

    /// Every label when they fit, otherwise every second or third.
    private var ticks: [String] {
        let step = max(1, Int((Double(columns.count) / 12).rounded(.up)))
        return columns.enumerated().filter { $0.offset % step == 0 }.map(\.element.id)
    }

    private func opacity(_ column: Column) -> Double {
        if let chosen { return chosen == column.id ? 1 : 0.4 }
        return column.isMuted ? 0.55 : 1
    }

    private func lines(_ column: Column) -> [String] {
        let parts = zip(series, column.values).filter { $0.1 > 0 }.map { series.count > 1 ? "\($0.0.label): \(format($0.1))" : format($0.1) }
        return (parts.isEmpty ? [format(0)] : parts) + [column.note].compactMap { $0 }
    }
}
