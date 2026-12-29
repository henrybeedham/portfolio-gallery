import SwiftUI

struct JobView: View {
    var id: Int
    var body: some View {
        ResourceView("jobs/\(id)", as: JobDetail.self) { JobContent(data: $0) }
            .navigationBarTitleDisplayMode(.inline)
    }
}

private struct JobContent: View {
    var data: JobDetail
    @State private var isEditing = false
    @State private var isRecording = false
    @State private var linking: Linking?
    @State private var file: SharedFile?
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss

    private enum Linking: String, Identifiable {
        case album, invoice
        var id: String { rawValue }
    }

    private var job: Job { data.booking }
    private var invoicing: Bool { app.has(.invoices) }

    var body: some View {
        let when = Format.jobDate(job.startsAt, job.endsAt)
        ThemedList {
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    Text(job.name).font(.heading(28, relativeTo: .title)).accessibilityAddTraits(.isHeader)
                    FlowLayout(spacing: 6) {
                        if job.status != "confirmed" { Badge(job.status.capitalized, job.status == "cancelled" ? .danger : .warning) }
                        if invoicing { Badge(paymentLabel, paymentKind) }
                        if job.delivered { Badge("Delivered", .success) }
                    }
                }
                .padding(.vertical, 4)
                Fact("Date", when.day.isEmpty ? "To be confirmed" : when.day)
                if !when.time.isEmpty { Fact("Time", when.time) }
                if !job.client.isEmpty { Fact("Client", job.client) }
                if !job.location.isEmpty {
                    LabeledContent("Location") {
                        if let map = URL(string: "maps://?q=\(job.location.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")") {
                            Link(job.location, destination: map).multilineTextAlignment(.trailing)
                        }
                    }
                }
                if invoicing, let address = data.addresses.first(where: { $0.id == job.billingAddressId }) {
                    Fact("Billing address", address.label)
                }
                if invoicing, !job.invoices.isEmpty { Fact("Fee", Money.format(job.total)) }
            }
            clashes
            Section {
                Toggle("Delivered", isOn: Binding { job.delivered } set: { on in Task { await app.setDelivered(job.id, on) } })
            }
            if !job.notes.isEmpty { Section("Notes") { Text(job.notes).textSelection(.enabled) } }
            if invoicing { invoices }
            albums
        }
        .navigationTitle(job.name)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) { Button("Edit") { isEditing = true } }
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Job", systemImage: "ellipsis") {
                    if invoicing { Button("New Invoice", systemImage: "sterlingsign.circle") { router.editor = .newInvoice(job: job.id, from: nil) } }
                    Button("New Album", systemImage: "photo.on.rectangle.angled") { router.editor = .newAlbum(job: job.id) }
                    Divider()
                    Button("Delete Job", systemImage: "trash", role: .destructive, action: remove)
                }
            }
        }
        .sheet(isPresented: $isEditing) { JobFormSheet(editing: data) }
        .sheet(isPresented: $isRecording) { ExternalInvoiceSheet(job: job) }
        .sheet(item: $file) { ShareSheet(items: [$0.url]) }
        .sheet(item: $linking) { kind in
            switch kind {
            case .album:
                ChoiceSheet(
                    title: "Link an Album",
                    choices: data.albums.filter { album in !job.albums.contains { $0.id == album.id } }
                        .map { .init(id: $0.id, title: $0.title, detail: "/\($0.slug)") }
                ) { id in update(["action": "link-album", "albumId": .int(id)], "Album linked") }
            case .invoice:
                ChoiceSheet(
                    title: "Link an Invoice",
                    choices: data.invoices.filter { invoice in !job.invoices.contains { $0.id == invoice.id } }
                        .map {
                            .init(
                                id: $0.id, title: "\(Format.invoice($0.number)) — \($0.billToName.isEmpty ? "No client" : $0.billToName)",
                                detail: Money.format($0.total))
                        }
                ) { id in update(["action": "link-invoice", "invoiceId": .int(id)], "Invoice linked") }
            }
        }
    }

    @ViewBuilder private var clashes: some View {
        let found = Clash.find(id: job.id, startsAt: job.startsAt, endsAt: job.endsAt, status: job.status, among: data.others)
        if !found.isEmpty { Section { ClashNotices(clashes: found) } }
    }

    private var paymentLabel: String {
        switch job.payment {
        case "not-invoiced": "Not invoiced"
        case "part-paid": "Part paid"
        default: job.payment.capitalized
        }
    }
    private var paymentKind: Badge.Kind {
        switch job.payment {
        case "paid": .success
        case "overdue": .danger
        case "unpaid", "part-paid": .warning
        default: .plain
        }
    }

    // MARK: Invoices and albums

    private var invoices: some View {
        Section {
            ForEach(job.invoices) { invoice in
                NavigationLink(value: Route.invoice(invoice.id)) {
                    HStack {
                        RowText(Format.invoice(invoice.number), detail(invoice))
                        Badge(invoice.state)
                    }
                }
                .swipeActions {
                    Button("Unlink", systemImage: "link.badge.minus") {
                        update(["action": "unlink-invoice", "invoiceId": .int(invoice.id)], "Invoice unlinked")
                    }
                    .tint(.red)
                }
                .contextMenu {
                    if invoice.state != .draft, !invoice.imported {
                        Button("Share PDF", systemImage: "square.and.arrow.up") {
                            Task { file = await app.invoicePDF(invoice.id, invoice.number).map(SharedFile.init) }
                        }
                    }
                    ForEach(invoice.sharedWith) { other in
                        Button("Open “\(other.title)”", systemImage: "briefcase") { router.push(.job(other.id)) }
                    }
                    Button("Unlink Invoice", systemImage: "link.badge.minus", role: .destructive) {
                        update(["action": "unlink-invoice", "invoiceId": .int(invoice.id)], "Invoice unlinked")
                    }
                }
            }
            if job.invoices.isEmpty {
                Text("No invoices yet. The fee lives on an invoice: start one and save it as a draft until you send it.")
                    .font(.subheadline).foregroundStyle(palette.muted)
            }
            Button("New Invoice", systemImage: "plus") { router.editor = .newInvoice(job: job.id, from: nil) }
            if data.invoices.contains(where: { invoice in !job.invoices.contains { $0.id == invoice.id } }) {
                Button("Link an Existing Invoice", systemImage: "link") { linking = .invoice }
            }
            Button("Invoiced Elsewhere", systemImage: "tray.and.arrow.down") { isRecording = true }
        } header: {
            Text("Invoices")
        }
    }

    private func detail(_ invoice: InvoiceRef) -> String {
        var parts = [Money.format(invoice.total)]
        switch invoice.state {
        case .draft: parts.append("not sent yet")
        case .paid: parts.append("paid \(Format.shortDay(invoice.paidAt))")
        case .partPaid: parts.append("\(Money.format(invoice.paidAmount)) paid of it")
        default: if let due = invoice.dueDate { parts.append("due \(Format.shortDay(due))") }
        }
        if invoice.imported { parts.append("imported") }
        if !invoice.sharedWith.isEmpty {
            parts.append("\(Money.format(invoice.share)) counts here, shared with \(invoice.sharedWith.map(\.title).joined(separator: ", "))")
        }
        return parts.joined(separator: " · ")
    }

    private var albums: some View {
        Section("Albums") {
            ForEach(job.albums) { album in
                NavigationLink(value: Route.album(album.id)) { RowText(album.title, "/\(album.slug)") }
                    .swipeActions {
                        Button("Unlink", systemImage: "link.badge.minus") {
                            update(["action": "unlink-album", "albumId": .int(album.id)], "Album unlinked")
                        }
                        .tint(.red)
                    }
                    .contextMenu {
                        Button("Unlink Album", systemImage: "link.badge.minus", role: .destructive) {
                            update(["action": "unlink-album", "albumId": .int(album.id)], "Album unlinked")
                        }
                    }
            }
            if job.albums.isEmpty {
                Text("No album linked. Delivering without one is fine.").font(.subheadline).foregroundStyle(palette.muted)
            }
            Button("New Album", systemImage: "plus") { router.editor = .newAlbum(job: job.id) }
            if data.albums.contains(where: { album in !job.albums.contains { $0.id == album.id } }) {
                Button("Link an Existing Album", systemImage: "link") { linking = .album }
            }
        }
    }

    private func update(_ body: JSONValue, _ done: String) {
        Task { await app.perform(done) { try await $0.post("jobs/\(job.id)", body) } }
    }

    private func remove() {
        Task {
            guard
                await Confirm.ask(
                    "Delete “\(job.name)”?",
                    invoicing && !job.invoices.isEmpty
                        ? "The job is deleted. Its invoices are kept, but they won’t be linked to a job any more."
                        : "This permanently deletes the job.", action: "Delete Job")
            else { return }
            if await app.perform("Deleted “\(job.name)”", { try await $0.delete("jobs/\(job.id)") }) { dismiss() }
        }
    }
}

struct ClashNotices: View {
    var clashes: [Clash]

    var body: some View {
        let overlapping = clashes.filter(\.overlap)
        let sameDay = clashes.filter { !$0.overlap }
        if !overlapping.isEmpty {
            Notice("Clashes with \(overlapping.map { name($0, "(", ")") }.formatted(.list(type: .and).locale(Format.locale))).", kind: .warning)
        }
        if !sameDay.isEmpty { Notice("Also on this day: \(sameDay.map { name($0, "at ", "") }.joined(separator: ", ")).") }
    }

    private func name(_ clash: Clash, _ before: String, _ after: String) -> String {
        let time = Format.jobDate(clash.job.startsAt, clash.job.endsAt).time
        return clash.job.title + (time.isEmpty ? "" : " \(before)\(time)\(after)") + (clash.job.status == "tentative" ? " (tentative)" : "")
    }
}

/// Something to pick from a long list, with a search.
struct ChoiceSheet: View {
    struct Choice: Identifiable, Hashable {
        var id: Int
        var title: String
        var detail: String
    }
    var title: String
    var choices: [Choice]
    var choose: (Int) -> Void
    @State private var query = ""
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            let shown = choices.filter { Format.matches(query, $0.title, $0.detail) }
            ThemedList {
                if shown.isEmpty { EmptyRow(title: "Nothing Here", message: "Nothing matches “\(query)”.", icon: "magnifyingglass") }
                ForEach(shown) { choice in
                    Button {
                        dismiss()
                        choose(choice.id)
                    } label: { RowText(choice.title, choice.detail) }
                }
            }
            .searchable(text: $query)
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
    }
}

/// An invoice sent some other way, recorded so the job counts as invoiced.
private struct ExternalInvoiceSheet: View {
    var job: Job
    @State private var number = ""
    @State private var date: String
    @State private var amount: String
    @State private var paidAt = ""
    @State private var isSaving = false
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss

    private var draft: InvoiceRef? { job.invoices.first { $0.state == .draft } }

    init(job: Job) {
        self.job = job
        let today = Format.today()
        let shoot = job.startsAt.map { String($0.prefix(10)) }
        _date = State(initialValue: shoot.map { $0 < today ? $0 : today } ?? today)
        _amount = State(initialValue: job.invoices.first { $0.state == .draft }.map { Money.input($0.total) } ?? "")
    }

    var body: some View {
        SheetForm(title: "Invoiced Elsewhere", action: "Record", isWorking: isSaving, save: save) {
            Section {
                TextInput("Invoice number (optional)", text: $number)
                DayField("Date Invoiced", day: $date, optional: false)
                MoneyField("Amount (optional)", text: $amount)
                DayField("Paid On", day: $paidAt)
            } footer: {
                if let draft { Text("This replaces draft \(Format.invoice(draft.number)).") }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func save() {
        let given = amount.trimmingCharacters(in: .whitespaces)
        let pence = given.isEmpty ? nil : Money.parse(given)
        if !given.isEmpty, pence == nil { return Toast.show("Check the amount.", isError: true) }
        isSaving = true
        Task {
            let saved = await app.perform("Invoice recorded") {
                try await $0.post(
                    "jobs/\(job.id)",
                    [
                        "action": "record-external-invoice", "number": .string(number), "date": .string(date),
                        "amount": .optional(pence), "paidAt": .string(paidAt),
                    ])
            }
            isSaving = false
            if saved { dismiss() }
        }
    }
}

/// Pounds, typed as text so a half-written amount isn't fought with.
struct MoneyField: View {
    var label: String
    @Binding var text: String
    var note: String?

    init(_ label: String, text: Binding<String>, note: String? = nil) {
        self.label = label
        _text = text
        self.note = note
    }

    var body: some View {
        Field(label, note: note, error: text.isEmpty || Money.parse(text) != nil ? nil : "Enter an amount in pounds.") {
            HStack(spacing: 4) {
                Text("£").foregroundStyle(.secondary).accessibilityHidden(true)
                TextField("0.00", text: $text).keyboardType(.decimalPad).monospacedDigit()
            }
        }
    }
}
