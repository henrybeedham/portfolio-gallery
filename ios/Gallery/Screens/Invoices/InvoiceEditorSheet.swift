import SwiftUI

struct NewInvoiceSheet: View {
    var jobId: Int?
    var fromId: Int?
    var body: some View {
        let query = [jobId.map { "job=\($0)" }, fromId.map { "from=\($0)" }].compactMap { $0 }.joined(separator: "&")
        ResourceView("invoices/new\(query.isEmpty ? "" : "?\(query)")", as: InvoiceEditorData.self) { InvoiceEditorSheet(data: $0, id: nil) }
    }
}

/// An invoice being written, with the PDF it will be alongside (or a tap away on an iPhone).
struct InvoiceEditorSheet: View {
    var data: InvoiceEditorData
    var id: Int?
    @State private var editor: InvoiceEditor
    @State private var isChoosingJob = false
    @State private var isPreviewing = false
    @State private var saving: Saving?
    @State private var pdf: Data?
    @State private var previewProblem: String?
    @State private var isDrawing = false
    @FocusState private var isNamingClient: Bool
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss
    @Environment(\.horizontalSizeClass) private var width

    private enum Saving { case draft, invoice }

    init(data: InvoiceEditorData, id: Int?) {
        self.data = data
        self.id = id
        _editor = State(initialValue: InvoiceEditor(data: data, isNew: id == nil))
    }

    private var isImported: Bool { data.initial.imported }

    var body: some View {
        NavigationStack {
            HStack(spacing: 0) {
                form
                if width == .regular, !isImported {
                    Divider()
                    preview.padding(20).frame(maxWidth: 420, maxHeight: .infinity, alignment: .top).background(palette.background)
                }
            }
            .navigationTitle(id == nil ? "New Invoice" : "Edit Invoice")
            .navigationSubtitle(data.initial.number.isEmpty ? "" : "No. \(data.initial.number)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { toolbar }
        }
        .presentationSizing(.page)
        .interactiveDismissDisabled(editor.hasChanges)
        .task(id: editor.payload) { await draw() }
        .sheet(isPresented: $isPreviewing) {
            NavigationStack {
                ScrollView { preview.padding(20) }
                    .background(palette.background)
                    .navigationTitle("Preview")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { isPreviewing = false } } }
            }
        }
        .sheet(isPresented: $isChoosingJob) {
            ChoiceSheet(
                title: "Link a Job",
                choices: editor.availableJobs.map {
                    .init(id: $0.id, title: $0.title, detail: Format.list(Format.jobDate($0.startsAt).day, $0.client))
                }, choose: editor.addJob)
        }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) {
            Button("Cancel", role: .cancel) {
                Task {
                    if editor.hasChanges, !(await Confirm.ask("Discard Changes?", "What you’ve filled in won’t be saved.", action: "Discard")) { return }
                    dismiss()
                }
            }
        }
        if width == .compact, !isImported {
            ToolbarItem(placement: .topBarTrailing) { Button("Preview", systemImage: "eye") { isPreviewing = true } }
        }
        if id == nil {
            ToolbarItem(placement: .topBarTrailing) { Button("Save Draft") { save(asDraft: true) }.disabled(saving != nil) }
        }
        ToolbarItem(placement: .confirmationAction) {
            SaveButton(title: id == nil ? "Create" : "Save", isWorking: saving == .invoice) { save(asDraft: false) }
                .disabled(saving != nil || (id != nil && !editor.hasChanges))
        }
    }

    // MARK: The form

    private var form: some View {
        ThemedForm {
            if id == nil, data.invoiceSettings.sender.name.isEmpty {
                Section { Notice("Your details aren’t filled in yet, so invoices won’t say who they’re from. Add them under Invoices → Settings.", kind: .warning) }
            }
            billTo
            details
            items
            if !isImported { sender }
            payment
        }
    }

    private var billTo: some View {
        Section("Bill To") {
            if app.has(.jobs) {
                ForEach(editor.linkedJobs) { job in
                    HStack {
                        RowText(job.title, Format.jobDate(job.startsAt).day)
                        ClearButton(label: "Remove \(job.title)") { editor.removeJob(job.id) }
                    }
                }
                Button(editor.linkedJobs.isEmpty ? "Link a Job" : "Add Another Job", systemImage: "briefcase") { isChoosingJob = true }
                if editor.linkedJobs.count > 1 { Text("Split evenly between these jobs.").font(.footnote).foregroundStyle(palette.muted) }
            }
            TextInput("Client", text: $editor.billToName, prompt: "Society, business or person")
                .focused($isNamingClient)
                .autocorrectionDisabled()
                .onChange(of: editor.billToName, editor.useUsualAddress)
            if isNamingClient {
                ForEach(
                    data.clients.filter { $0.client != editor.billToName && Format.matches(editor.billToName, $0.client) }.prefix(5), id: \.self
                ) { choice in
                    Button(choice.client) {
                        editor.billToName = choice.client
                        isNamingClient = false
                    }
                }
            }
            Picker("Billing Address", selection: Binding { editor.billingAddressId } set: { editor.choose(address: $0) }) {
                ForEach(data.addresses) { Text($0.label).tag(Int?.some($0.id)) }
                Text("Other").tag(Int?.none)
            }
            TextInput(
                "Address",
                text: Binding { editor.billToAddress } set: {
                    if $0 != editor.billToAddress { editor.addressIsOwn = true }
                    editor.billToAddress = $0
                }, prompt: "Organisation, street, town, postcode", lines: 3...8)
        }
    }

    private var details: some View {
        Section("Details") {
            DayField("Date", day: $editor.issueDate, optional: false)
            DayField("Due Date", day: $editor.dueDate, suggestion: Format.addDays(editor.issueDate, 30))
        }
    }

    private var items: some View {
        Section {
            ForEach($editor.items) { $item in
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        TextField("Description", text: $item.description, axis: .vertical)
                        if editor.items.count > 1 { ClearButton(label: "Remove \(item.description)") { editor.remove(item.id) } }
                    }
                    HStack(spacing: 12) {
                        TextField("Quantity", text: Binding { item.quantity } set: {
                            if $0 != item.quantity { editor.hoursAreOwn = true }
                            item.quantity = $0
                        })
                        .keyboardType(.decimalPad)
                        .frame(width: 60)
                        .accessibilityLabel("Quantity")
                        Text("×").foregroundStyle(palette.muted)
                        HStack(spacing: 2) {
                            Text("£").foregroundStyle(palette.muted)
                            TextField("0.00", text: $item.rate).keyboardType(.decimalPad).accessibilityLabel("Rate in pounds")
                        }
                        Spacer()
                        Text(Money.format(item.amount)).foregroundStyle(palette.muted)
                    }
                    .monospacedDigit()
                }
                .padding(.vertical, 2)
            }
            .onDelete { offsets in if editor.items.count > offsets.count { editor.items.remove(atOffsets: offsets) } }
            Button("Add Item", systemImage: "plus", action: editor.addItem)
            Picker("Discount", selection: $editor.discountKind) {
                Text("None").tag(InvoiceDiscount.Kind?.none)
                Text("Percentage").tag(InvoiceDiscount.Kind?.some(.percent))
                Text("Fixed amount").tag(InvoiceDiscount.Kind?.some(.amount))
            }
            .onChange(of: editor.discountKind) { editor.discountValue = "" }
            if editor.discountKind == .percent {
                Field("Percentage off") { TextField("10", text: $editor.discountValue).keyboardType(.decimalPad) }
            } else if editor.discountKind == .amount {
                MoneyField("Amount off", text: $editor.discountValue)
            }
            if editor.discountAmount > 0 {
                Fact("Subtotal", Money.format(editor.subtotal))
                Fact("Discount", "−\(Money.format(editor.discountAmount))")
            }
            LabeledContent("Total") { Text(Money.format(editor.total)).font(.heading(22)).foregroundStyle(palette.text).monospacedDigit() }
            TextInput("Notes", text: $editor.notes, prompt: "Optional", lines: 2...8)
        } header: {
            Text("Items")
        }
    }

    private var sender: some View {
        Section("Your Details") {
            DisclosureGroup(editor.sender.name.isEmpty ? "Not filled in" : editor.sender.name) {
                TextInput("Name", text: $editor.sender.name)
                TextInput("Email", text: $editor.sender.email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                TextInput("Address", text: $editor.sender.address, lines: 2...6)
                TextInput("Phone", text: $editor.sender.phone).keyboardType(.phonePad)
                TextInput("Payment information", text: $editor.paymentDetails, prompt: "Name, account number, sort code", lines: 3...8)
                Button("Use Defaults", systemImage: "arrow.counterclockwise") {
                    editor.sender = data.invoiceSettings.sender
                    editor.paymentDetails = data.invoiceSettings.paymentDetails
                    Toast.show("Filled in from your invoice settings")
                }
            }
        }
    }

    private var payment: some View {
        Section(isImported ? "Payment" : "Style and Payment") {
            if !isImported { ThemePickerRow(title: "Style", themes: data.themes, selection: $editor.style, scheme: "light") }
            if data.initial.draft {
                Text("Issue the invoice before marking it paid.").font(.footnote).foregroundStyle(palette.muted)
            } else {
                Toggle("Paid", isOn: $editor.isPaid)
                if editor.isPaid {
                    DayField("Paid On", day: $editor.paidAt, optional: false)
                    MoneyField(
                        "Amount paid", text: $editor.paidText,
                        note: "The whole \(Money.format(editor.total)) if it’s paid in full, or part of it."
                            + (editor.stillOwed > 0 ? " \(Money.format(editor.stillOwed)) will stay outstanding." : ""))
                }
            }
        }
    }

    // MARK: Preview

    private var preview: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Preview").font(.heading(18, relativeTo: .headline))
                Spacer()
                if isDrawing { ProgressView().controlSize(.small) }
            }
            if let previewProblem { Notice(previewProblem, kind: .warning) }
            PDFPage(data: pdf)
                .aspectRatio(210 / 297, contentMode: .fit)
                .background(palette.card)
                .clipShape(.rect(cornerRadius: 8))
                .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(palette.border) }
                .accessibilityLabel("Invoice as a PDF")
        }
    }

    /// Asks the site to draw the PDF, once typing has paused.
    private func draw() async {
        guard !isImported, let api = app.api else { return }
        if pdf != nil { try? await Task.sleep(for: .milliseconds(450)) }
        guard !Task.isCancelled else { return }
        isDrawing = true
        defer { isDrawing = false }
        struct Drawn: Decodable { var path: String }
        do {
            let drawn = try await api.post("invoices/preview", editor.payload, as: Drawn.self)
            pdf = try await api.data("GET", drawn.path)
            previewProblem = nil
        } catch is CancellationError {
        } catch {
            previewProblem = error.localizedDescription
        }
    }

    // MARK: Saving

    private func save(asDraft: Bool) {
        guard let api = app.api else { return }
        saving = asDraft ? .draft : .invoice
        Task {
            defer { saving = nil }
            do {
                if let id {
                    try await api.post("invoices/\(id)", ["action": "save", "invoice": editor.payload])
                    app.changed()
                    Toast.show("Invoice saved")
                    dismiss()
                } else {
                    struct Made: Decodable {
                        var id: Int
                        var number: String
                    }
                    let made = try await api.post("invoices", editor.payload.setting("draft", .bool(asDraft)), as: Made.self)
                    app.changed()
                    Toast.show(asDraft ? "Draft \(made.number) saved" : "Invoice \(made.number) created")
                    dismiss()
                    router.open(.invoice(made.id))
                }
            } catch {
                app.failed(error)
            }
        }
    }
}

/// What's in the editor. The numbers are kept as they're typed.
@MainActor @Observable
final class InvoiceEditor {
    struct Line: Identifiable {
        let id = UUID()
        var description: String
        var quantity: String
        var rate: String

        var item: InvoiceItem {
            InvoiceItem(description: description, quantity: InvoiceEditor.number(quantity), rate: Money.parse(rate) ?? 0)
        }
        var amount: Int { Money.line(quantity: item.quantity, rate: item.rate) }
    }

    private let data: InvoiceEditorData
    private let isNew: Bool
    private var start: JSONValue = .null

    var bookingIds: [Int]
    var billingAddressId: Int?
    var billToName: String
    var billToAddress: String
    var issueDate: String
    var dueDate: String
    var items: [Line]
    var discountKind: InvoiceDiscount.Kind?
    var discountValue: String
    var notes: String
    var sender: InvoiceSender
    var paymentDetails: String
    var style: String
    var isPaid: Bool
    var paidAt: String
    /// What's been typed for the amount paid. Until something is, it's the whole total.
    private var ownPaid: String?
    /// Changed by hand, so a job or client doesn't fill them in again.
    var addressIsOwn: Bool
    var hoursAreOwn = false

    init(data: InvoiceEditorData, isNew: Bool) {
        self.data = data
        self.isNew = isNew
        let invoice = data.initial
        bookingIds = invoice.bookingIds
        billingAddressId = invoice.billingAddressId
        billToName = invoice.billToName
        billToAddress = invoice.billToAddress
        issueDate = invoice.issueDate
        dueDate = invoice.dueDate ?? ""
        items = invoice.items.map { Line(description: $0.description, quantity: Money.quantity($0.quantity), rate: Money.input($0.rate)) }
        discountKind = invoice.discount?.kind
        discountValue = invoice.discount.map { $0.kind == .amount ? Money.input(Int($0.value)) : Money.quantity($0.value) } ?? ""
        notes = invoice.notes
        sender = invoice.sender
        paymentDetails = invoice.paymentDetails
        style = invoice.style
        isPaid = invoice.paidAt != nil
        paidAt = invoice.paidAt ?? Format.today()
        ownPaid = invoice.paidAmount > 0 && invoice.paidAmount < invoice.total ? Money.input(invoice.paidAmount) : nil
        addressIsOwn = !isNew
        start = payload
    }

    var hasChanges: Bool { payload != start }

    nonisolated static func number(_ text: String) -> Double {
        Double(text.replacing(",", with: ".").replacing("%", with: "").trimmingCharacters(in: .whitespaces)) ?? 0
    }

    // MARK: Sums

    var discount: InvoiceDiscount? {
        discountKind.map { InvoiceDiscount(kind: $0, value: $0 == .amount ? Double(Money.parse(discountValue) ?? 0) : Self.number(discountValue)) }
    }
    var subtotal: Int { Money.subtotal(items.map(\.item)) }
    var discountAmount: Int { Money.discount(subtotal, discount) }
    var total: Int { subtotal - discountAmount }
    var paidText: String {
        get { ownPaid ?? Money.input(total) }
        set { if newValue != paidText { ownPaid = newValue } }
    }
    private var paidAmount: Int { isPaid ? Money.parse(paidText) ?? total : 0 }
    var stillOwed: Int { isPaid ? total - min(max(paidAmount, 0), total) : 0 }

    var payload: JSONValue {
        [
            "number": .string(data.initial.number), "bookingIds": .ints(bookingIds.sorted()),
            "billingAddressId": .optional(billingAddressId), "issueDate": .string(issueDate),
            "dueDate": dueDate.isEmpty ? .null : .string(dueDate), "billToName": .string(billToName),
            "billToAddress": .string(billToAddress),
            "sender": [
                "name": .string(sender.name), "address": .string(sender.address), "phone": .string(sender.phone),
                "email": .string(sender.email),
            ],
            "paymentDetails": .string(paymentDetails), "notes": .string(notes),
            "items": .array(
                items.map(\.item).map {
                    ["description": .string($0.description), "quantity": .number($0.quantity), "rate": .int($0.rate)]
                }),
            "discount": discount.map { ["kind": .string($0.kind.rawValue), "value": .number($0.value)] } ?? .null,
            "style": .string(style), "paidAt": isPaid ? .string(paidAt.isEmpty ? Format.today() : paidAt) : .null,
            "paidAmount": .int(paidAmount),
        ]
    }

    // MARK: Addresses

    func choose(address id: Int?) {
        addressIsOwn = true
        apply(address: id)
    }

    private func apply(address id: Int?) {
        billingAddressId = id
        if let address = data.addresses.first(where: { $0.id == id }) {
            billToAddress = [address.organisation, address.address].filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
                .joined(separator: "\n")
        }
    }

    func useUsualAddress() {
        guard !addressIsOwn else { return }
        let name = billToName.trimmingCharacters(in: .whitespaces).lowercased()
        if let usual = data.clients.first(where: { $0.client.lowercased() == name })?.billingAddressId { apply(address: usual) }
    }

    // MARK: Jobs

    var linkedJobs: [InvoiceJob] { bookingIds.compactMap { id in data.jobs.first { $0.id == id } } }
    var availableJobs: [InvoiceJob] { data.jobs.filter { $0.status != "cancelled" && !bookingIds.contains($0.id) } }

    func addJob(_ id: Int) {
        bookingIds.append(id)
        fillFromJobs()
    }

    func removeJob(_ id: Int) {
        bookingIds.removeAll { $0 == id }
        fillFromJobs()
    }

    /// A new invoice takes its client and hours from its jobs; one that exists is only linked.
    private func fillFromJobs() {
        guard isNew else { return }
        let jobs = linkedJobs
        if jobs.count == 1, let job = jobs.first {
            billToName = job.client.isEmpty ? job.title : job.client
            if let address = job.billingAddressId { apply(address: address) }
        }
        let hours = (jobs.compactMap { Format.jobHours($0.startsAt, $0.endsAt) }.reduce(0, +) * 100).rounded() / 100
        if !data.duplicate, !hoursAreOwn, items.count == 1, hours > 0 { items[0].quantity = Money.quantity(hours) }
    }

    // MARK: Items

    func addItem() {
        items.append(Line(description: data.invoiceSettings.itemDescription, quantity: "1", rate: Money.input(data.invoiceSettings.hourlyRate)))
    }

    func remove(_ id: UUID) { items.removeAll { $0.id == id } }
}

extension Format {
    /// How long a job lasts. Both ends are local times, with the end's own day already right.
    static func jobHours(_ start: String?, _ end: String?) -> Double? {
        func minutes(_ value: String?) -> Double? {
            guard let value, let date = date(day: value) else { return nil }
            let time = clock(value).split(separator: ":").compactMap { Double($0) }
            return date.timeIntervalSince1970 / 60 + (time.count == 2 ? time[0] * 60 + time[1] : 0)
        }
        guard let from = minutes(start), let to = minutes(end), to > from else { return nil }
        return ((to - from) / 60 * 100).rounded() / 100
    }
}
