import SwiftUI

struct NewJobSheet: View {
    var body: some View {
        ResourceView("jobs/new", as: NewJob.self) { JobFormSheet(new: $0) }
    }
}

struct JobFormSheet: View {
    private let id: Int?
    private let addresses: [BillingAddress]
    private let clients: [ClientChoice]
    private let others: [ClashJob]
    private let start: JobForm
    @State private var form: JobForm
    /// Once an address is chosen by hand, the client's usual one doesn't replace it.
    @State private var addressIsOwn: Bool
    @State private var problem: APIError?
    @State private var isSaving = false
    @FocusState private var isNamingClient: Bool
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss

    init(new data: NewJob) {
        id = nil
        (addresses, clients, others, start) = (data.addresses, data.clients, data.others, data.initial)
        _form = State(initialValue: data.initial)
        _addressIsOwn = State(initialValue: data.initial.billingAddressId != nil)
    }

    init(editing data: JobDetail) {
        id = data.booking.id
        (addresses, clients, others, start) = (data.addresses, data.clients, data.others, data.initial)
        _form = State(initialValue: data.initial)
        _addressIsOwn = State(initialValue: data.initial.billingAddressId != nil)
    }

    private var clashes: [Clash] {
        Clash.find(
            id: id, startsAt: form.date.isEmpty ? nil : form.time.isEmpty ? form.date : "\(form.date)T\(form.time)",
            endsAt: form.date.isEmpty || form.time.isEmpty || form.endTime.isEmpty ? nil : "\(form.date)T\(form.endTime)",
            status: form.status, among: others)
    }

    private var suggestions: [ClientChoice] {
        guard isNamingClient else { return [] }
        return clients.filter { $0.client != form.client && Format.matches(form.client, $0.client) }.prefix(5).map { $0 }
    }

    var body: some View {
        SheetForm(
            title: id == nil ? "New Job" : "Edit Job", action: "Save", isWorking: isSaving,
            canSave: !form.title.trimmingCharacters(in: .whitespaces).isEmpty, hasChanges: form != start, save: save
        ) {
            if let problem, problem.field == nil { Section { Notice(problem.localizedDescription, kind: .danger) } }
            Section("Job") {
                TextInput("Name", text: $form.title, prompt: "Boxing Christmas Dinner", error: error("title"))
                DayField("Date", day: $form.date)
                TimeField("Start Time", time: $form.time, suggestion: "18:00")
                TimeField("End Time", time: $form.endTime, suggestion: laterThanStart)
                if !form.time.isEmpty, !form.endTime.isEmpty, form.endTime < form.time {
                    Text("This job finishes the next day.").font(.footnote).foregroundStyle(palette.muted)
                }
                ForEach(["date", "time", "end_time"], id: \.self) { field in
                    if let message = error(field) { Text(message).font(.footnote).foregroundStyle(palette.danger) }
                }
                if !clashes.isEmpty { ClashNotices(clashes: clashes) }
                TextInput("Location", text: $form.location, prompt: "Town Hall")
            }
            Section("Client") {
                TextInput("Client", text: $form.client, prompt: "Boxing")
                    .focused($isNamingClient)
                    .autocorrectionDisabled()
                    .onChange(of: form.client, useUsualAddress)
                ForEach(suggestions, id: \.self) { choice in
                    Button(choice.client) {
                        form.client = choice.client
                        isNamingClient = false
                    }
                }
                if app.has(.invoices) {
                    Picker("Billing Address", selection: Binding { form.billingAddressId } set: {
                        form.billingAddressId = $0
                        addressIsOwn = true
                    }) {
                        ForEach(addresses) { Text($0.label).tag(Int?.some($0.id)) }
                        Text("Other").tag(Int?.none)
                    }
                    if let address = addresses.first(where: { $0.id == form.billingAddressId }) {
                        Text(([address.organisation] + address.address.split(separator: "\n").map(String.init)).joined(separator: ", "))
                            .font(.footnote).foregroundStyle(palette.muted)
                    }
                }
            }
            Section("Progress") {
                Picker("Booking", selection: $form.status) {
                    ForEach(["confirmed", "tentative", "cancelled"], id: \.self) { Text($0.capitalized).tag($0) }
                }
                Toggle("Delivered", isOn: $form.delivered)
                TextInput("Notes", text: $form.notes, prompt: "Optional", lines: 3...12)
            }
        }
    }

    private var laterThanStart: String {
        guard let hour = form.time.split(separator: ":").first.flatMap({ Int($0) }) else { return "22:00" }
        return String(format: "%02d:%@", (hour + 3) % 24, String(form.time.suffix(2)))
    }

    private func useUsualAddress() {
        guard !addressIsOwn else { return }
        let name = form.client.trimmingCharacters(in: .whitespaces).lowercased()
        if let usual = clients.first(where: { $0.client.lowercased() == name })?.billingAddressId, addresses.contains(where: { $0.id == usual }) {
            form.billingAddressId = usual
        }
    }

    private func error(_ field: String) -> String? { problem?.field == field ? problem?.localizedDescription : nil }

    private func save() {
        guard let api = app.api else { return }
        isSaving = true
        problem = nil
        Task {
            defer { isSaving = false }
            do {
                if let id {
                    try await api.put("jobs/\(id)", form.body)
                    app.changed()
                    dismiss()
                } else {
                    let made = try await api.post("jobs", form.body, as: Created.self)
                    app.changed()
                    dismiss()
                    if let id = made.id { router.open(.job(id)) }
                }
                Toast.show("Job saved")
            } catch {
                problem = error as? APIError
                if problem?.field == nil { app.failed(error) }
            }
        }
    }
}
