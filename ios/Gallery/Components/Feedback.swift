import SwiftUI
import UIKit

/// A short message over everything, sheets included, that goes by itself.
@MainActor
enum Toast {
    private static var window: UIWindow?
    private static var hide: Task<Void, Never>?

    static func show(_ message: String, isError: Bool = false) {
        guard let scene = UIApplication.shared.activeScene else { return }
        hide?.cancel()
        let window = UIWindow(windowScene: scene)
        window.windowLevel = .alert + 1
        window.isUserInteractionEnabled = false
        window.overrideUserInterfaceStyle = AppModel.shared.colorScheme.map { $0 == .dark ? .dark : .light } ?? .unspecified
        let palette = AppModel.shared.palette
        let host = UIHostingController(rootView: ToastView(message: message, isError: isError).environment(\.palette, palette))
        host.view.backgroundColor = .clear
        window.rootViewController = host
        window.isHidden = false
        self.window = window
        UINotificationFeedbackGenerator().notificationOccurred(isError ? .error : .success)
        UIAccessibility.post(notification: .announcement, argument: message)
        hide = Task {
            // Long messages stay long enough to read.
            try? await Task.sleep(for: .seconds(min(8, max(isError ? 4 : 2.4, Double(message.count) / 16))))
            guard !Task.isCancelled else { return }
            UIView.animate(withDuration: 0.3) { window.alpha = 0 } completion: { _ in
                if self.window === window { self.window = nil }
            }
        }
    }
}

private struct ToastView: View {
    var message: String
    var isError: Bool
    @Environment(\.palette) private var palette
    @State private var shown = false

    var body: some View {
        VStack {
            Label {
                Text(message).foregroundStyle(palette.text)
            } icon: {
                Image(systemName: isError ? "exclamationmark.triangle" : "checkmark")
                    .foregroundStyle(isError ? palette.danger : palette.success)
            }
            .font(.subheadline)
            .padding(.horizontal, 18)
            .padding(.vertical, 12)
            .glassEffect(.regular, in: .rect(cornerRadius: 22))
            .padding(.horizontal, 20)
            .offset(y: shown ? 6 : -60)
            .opacity(shown ? 1 : 0)
            Spacer()
        }
        .onAppear { withAnimation(.smooth(duration: 0.35)) { shown = true } }
    }
}

/// Asking before something that can't be undone.
@MainActor
enum Confirm {
    static func ask(_ title: String, _ message: String? = nil, action: String, destructive: Bool = true) async -> Bool {
        guard let presenter = UIApplication.shared.topController else { return false }
        return await withCheckedContinuation { answer in
            let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in answer.resume(returning: false) })
            alert.addAction(
                UIAlertAction(title: action, style: destructive ? .destructive : .default) { _ in answer.resume(returning: true) })
            presenter.present(alert, animated: true)
        }
    }
}

extension UIApplication {
    var activeScene: UIWindowScene? {
        let scenes = connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
    }

    var topController: UIViewController? {
        var top = (activeScene?.windows.first(where: \.isKeyWindow) ?? activeScene?.windows.first)?.rootViewController
        while let next = top?.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }
}

/// Something worth knowing, above the thing it's about.
struct Notice: View {
    enum Kind { case info, warning, danger, success }
    var message: LocalizedStringKey
    var kind: Kind
    @Environment(\.palette) private var palette

    init(_ message: String, kind: Kind = .info) {
        self.message = LocalizedStringKey(message)
        self.kind = kind
    }

    var body: some View {
        Label {
            Text(message).foregroundStyle(palette.text)
        } icon: {
            Image(systemName: icon).foregroundStyle(color)
        }
        .font(.subheadline)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(color.opacity(0.1), in: .rect(cornerRadius: 14))
    }

    private var icon: String {
        switch kind {
        case .info: "info.circle"
        case .warning: "exclamationmark.circle"
        case .danger: "exclamationmark.triangle"
        case .success: "checkmark.circle"
        }
    }
    private var color: Color {
        switch kind {
        case .info: palette.muted
        case .warning: palette.warning
        case .danger: palette.danger
        case .success: palette.success
        }
    }
}
