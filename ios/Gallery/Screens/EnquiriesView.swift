import SwiftUI

struct EnquiriesView: View {
    @State private var archived = false
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    var body: some View {
        ResourceView("enquiries", as: EnquiryList.self) { data in
            let shown = data.enquiries.filter { $0.archived == archived }
            let inbox = data.enquiries.filter { !$0.archived }.count
            ThemedList {
                FilterRow(
                    options: [
                        .init(value: false, label: "Inbox", count: inbox),
                        .init(value: true, label: "Archived", count: data.enquiries.count - inbox),
                    ], selection: $archived)
                if shown.isEmpty {
                    EmptyRow(
                        title: archived ? "Nothing Archived" : "No Enquiries Yet",
                        message: archived ? "Enquiries you archive are kept here." : "They arrive from the form on your homepage.", icon: "tray")
                }
                ForEach(shown) { enquiry in EnquirySection(enquiry: enquiry) }
            }
        }
        .navigationTitle("Enquiries")
    }
}

private struct EnquirySection: View {
    var enquiry: Enquiry
    @State private var isBusy = false
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette
    @Environment(\.openURL) private var openURL

    var body: some View {
        Section {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(enquiry.name).font(.heading(22)).accessibilityAddTraits(.isHeader)
                    Text(Format.dateTime(enquiry.createdAt)).font(.footnote).foregroundStyle(palette.muted)
                }
                Spacer()
                if !enquiry.read { Badge("New", .tint) }
                Menu("Enquiry", systemImage: "ellipsis") {
                    Button(enquiry.read ? "Mark as Unread" : "Mark as Read", systemImage: enquiry.read ? "envelope.badge" : "envelope.open") {
                        send("set-read", !enquiry.read)
                    }
                    Button(enquiry.archived ? "Move to Inbox" : "Archive", systemImage: enquiry.archived ? "tray.and.arrow.up" : "archivebox") {
                        send("set-archived", !enquiry.archived, enquiry.archived ? "Enquiry moved to the inbox" : "Enquiry archived")
                    }
                    Button("Delete Enquiry", systemImage: "trash", role: .destructive, action: remove)
                }
                .labelStyle(.iconOnly)
            }
            if let mail = URL(string: "mailto:\(enquiry.email)") {
                LabeledContent("Email") { Link(enquiry.email, destination: mail) }
            }
            if !enquiry.phone.isEmpty, let call = URL(string: "tel:\(enquiry.phone.filter { $0.isNumber || $0 == "+" })") {
                LabeledContent("Phone") { Link(enquiry.phone, destination: call) }
            }
            if let day = enquiry.eventDate { Fact("Date", Format.longDay(day)) }
            if !enquiry.location.isEmpty { Fact("Location", enquiry.location) }
            Text(enquiry.message).textSelection(.enabled)
            Button("Reply by Email", systemImage: "arrowshape.turn.up.left", action: reply)
            if app.has(.jobs) {
                if let job = enquiry.bookingId {
                    Button("View Job", systemImage: "briefcase") { router.open(.job(job)) }
                } else {
                    Button("Make Job", systemImage: "briefcase", action: makeJob)
                }
            }
        }
        .unavailable(isBusy)
        .swipeActions {
            Button(enquiry.archived ? "Inbox" : "Archive", systemImage: enquiry.archived ? "tray.and.arrow.up" : "archivebox") {
                send("set-archived", !enquiry.archived, enquiry.archived ? "Enquiry moved to the inbox" : "Enquiry archived")
            }
            .tint(palette.tint)
        }
    }

    private func send(_ action: String, _ value: Bool, _ done: String? = nil) {
        isBusy = true
        Task {
            await app.perform(done) {
                try await $0.post("enquiries", ["action": .string(action), "id": .int(enquiry.id), "value": .bool(value)])
            }
            isBusy = false
        }
    }

    private func reply() {
        var mail = URLComponents()
        mail.scheme = "mailto"
        mail.path = enquiry.email
        mail.queryItems = [
            URLQueryItem(name: "subject", value: "Re: your enquiry" + (enquiry.eventDate.map { " for \(Format.longDay($0))" } ?? ""))
        ]
        if let url = mail.url { openURL(url) }
        if !enquiry.read { send("set-read", true) }
    }

    private func makeJob() {
        struct Made: Decodable { var bookingId: Int? }
        guard let api = app.api else { return }
        isBusy = true
        Task {
            defer { isBusy = false }
            do {
                let made = try await api.post("enquiries", ["action": "make-job", "id": .int(enquiry.id)], as: Made.self)
                app.changed()
                Toast.show("Job made, as tentative")
                if let job = made.bookingId { router.open(.job(job)) }
            } catch {
                app.failed(error)
            }
        }
    }

    private func remove() {
        Task {
            guard
                await Confirm.ask(
                    "Delete the Enquiry From \(enquiry.name)?", "It’s deleted for good. A job made from it is kept.", action: "Delete Enquiry")
            else { return }
            await app.perform("Enquiry deleted") { try await $0.post("enquiries", ["action": "delete", "id": .int(enquiry.id)]) }
        }
    }
}
