import CoreSpotlight
import SwiftUI

@main
struct GalleryApp: App {
    @State private var app = AppModel.shared
    @State private var router = Router.shared
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(app)
                .environment(router)
                .onOpenURL { router.open($0) }
                #if DEBUG
                    // Opens a page straight away, for screenshots and tests.
                    .task { if let page = ProcessInfo.processInfo.environment["GALLERY_OPEN"].flatMap(URL.init(string:)) { router.open(page) } }
                #endif
                .onContinueUserActivity(CSSearchableItemActionType) { activity in
                    if let id = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String, let url = URL(string: id) {
                        router.open(url)
                    }
                }
        }
        .commands { AppCommands(router: router, app: app) }
        .onChange(of: phase) { _, phase in
            guard phase == .active else { return }
            Task {
                await app.refresh()
                await SpotlightIndex.refresh(app)
                await PhotoLoader.shared.tidy()
                await OfflineCopies.refresh(app)
            }
        }
    }
}

/// Keyboard shortcuts, for an iPad with a keyboard.
private struct AppCommands: Commands {
    let router: Router
    let app: AppModel

    var body: some Commands {
        CommandGroup(replacing: .newItem) {
            if app.has(.jobs) { Button("New Job") { router.editor = .newJob }.keyboardShortcut("n") }
            Button("New Album") { router.editor = .newAlbum(job: nil) }.keyboardShortcut("n", modifiers: [.command, .shift])
            if app.has(.invoices) {
                Button("New Invoice") { router.editor = .newInvoice(job: nil, from: nil) }
                    .keyboardShortcut("n", modifiers: [.command, .option])
            }
        }
        CommandGroup(after: .toolbar) {
            Button("Search") { router.editor = .search }.keyboardShortcut("k")
            ForEach(Array(([AppSection.dashboard] + AppSection.work).enumerated()), id: \.element) { index, section in
                if section.feature.map(app.has) ?? true {
                    Button(section.label) { router.show(section) }
                        .keyboardShortcut(KeyEquivalent(Character(String(index + 1))))
                }
            }
        }
    }
}
