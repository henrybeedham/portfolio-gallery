import SwiftUI

struct CalendarFeedView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL

    private struct Feed: Codable, Sendable { var feedUrl: String }

    var body: some View {
        ResourceView("jobs/calendar", as: Feed.self) { data in
            ThemedList {
                Section {
                    Text(data.feedUrl).font(.footnote.monospaced()).textSelection(.enabled)
                    Button("Add to Calendar", systemImage: "calendar.badge.plus") {
                        if let url = URL(string: data.feedUrl.replacing(/^https?:/, with: "webcal:")) { openURL(url) }
                    }
                    CopyButton(title: "Copy Link", text: data.feedUrl, done: "Link copied")
                } header: {
                    Text("Your Private Link")
                } footer: {
                    Text("Anyone with this link can see your jobs. Calendar keeps itself up to date from it.")
                }
                Section {
                    Button("Reset Link", systemImage: "arrow.counterclockwise", role: .destructive) {
                        Task {
                            guard
                                await Confirm.ask(
                                    "Reset the Calendar Link?",
                                    "The current link stops working, and you’ll need to subscribe again with the new one.", action: "Reset Link")
                            else { return }
                            await app.perform("Calendar link reset") { try await $0.post("jobs/calendar", ["action": "reset"]) }
                        }
                    }
                }
            }
        }
        .navigationTitle("Calendar Subscription")
        .navigationBarTitleDisplayMode(.inline)
    }
}
