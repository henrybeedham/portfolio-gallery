import SwiftUI

/// A theme as a little page in its own colours.
struct ThemeCard: View {
    var theme: ThemeSummary
    var scheme: String = "system"
    var isSelected = false
    @Environment(\.colorScheme) private var current
    @Environment(\.palette) private var palette

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 0) {
                if scheme == "system" {
                    side(theme.swatch.light)
                    side(theme.swatch.dark)
                } else {
                    side(scheme == "dark" ? theme.swatch.dark : theme.swatch.light)
                }
            }
            .frame(height: 74)
            .clipShape(.rect(cornerRadius: 12))
            .overlay {
                RoundedRectangle(cornerRadius: 12)
                    .strokeBorder(isSelected ? palette.tint : palette.border, lineWidth: isSelected ? 2.5 : 1)
            }
            HStack(spacing: 4) {
                Text(theme.name).font(.subheadline).foregroundStyle(palette.text).lineLimit(1)
                if isSelected { Image(systemName: "checkmark").font(.caption.bold()).foregroundStyle(palette.tint) }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(theme.name)
        .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
    }

    private func side(_ swatch: ThemeSwatch) -> some View {
        ZStack(alignment: .topLeading) {
            Color(css: swatch.bg)
            VStack(alignment: .leading, spacing: 5) {
                Text("Aa").font(.heading(19)).foregroundStyle(Color(css: swatch.text))
                Capsule().fill(Color(css: swatch.muted)).frame(width: 26, height: 3)
                Capsule().fill(Color(css: swatch.accent)).frame(width: 34, height: 9)
            }
            .padding(9)
        }
    }
}

extension Color {
    init(css: String) {
        let color = RGBA(css) ?? .black
        self.init(.sRGB, red: color.r / 255, green: color.g / 255, blue: color.b / 255, opacity: color.a)
    }
}

/// A row that opens the themes to choose from. '' follows whatever `inherit` names.
struct ThemePickerRow: View {
    var title: String
    var themes: [ThemeSummary]
    @Binding var selection: String
    var scheme = "system"
    var inherit: String?

    var body: some View {
        NavigationLink {
            ThemeChooser(title: title, themes: themes, selection: $selection, scheme: scheme, inherit: inherit)
        } label: {
            LabeledContent(title, value: themes.first { $0.id == selection }?.name ?? inherit ?? "")
        }
    }
}

private struct ThemeChooser: View {
    var title: String
    var themes: [ThemeSummary]
    @Binding var selection: String
    var scheme: String
    var inherit: String?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.palette) private var palette

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if let inherit {
                    Button {
                        choose("")
                    } label: {
                        HStack {
                            Text(inherit)
                            Spacer()
                            if selection.isEmpty { Image(systemName: "checkmark").foregroundStyle(palette.tint) }
                        }
                        .padding(16)
                        .background(palette.card, in: .rect(cornerRadius: 14))
                    }
                    .buttonStyle(.plain)
                }
                ThemeGrid(themes: themes, selection: selection, scheme: scheme, choose: choose)
            }
            .padding(20)
        }
        .themed()
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
    }

    private func choose(_ id: String) {
        selection = id
        dismiss()
    }
}

struct ThemeGrid: View {
    var themes: [ThemeSummary]
    var selection: String
    var scheme = "system"
    var choose: (String) -> Void

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 140), spacing: 14)], spacing: 18) {
            ForEach(themes) { theme in
                Button { choose(theme.id) } label: { ThemeCard(theme: theme, scheme: scheme, isSelected: theme.id == selection) }
                    .buttonStyle(.plain)
            }
        }
    }
}
