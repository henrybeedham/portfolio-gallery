import SwiftUI

struct InvoicesView: View {
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette
    @State private var query = ""
    @State private var filter = Filter.all

    enum Filter: String, CaseIterable {
        case all, drafts, unpaid, overdue, paid

        func matches(_ invoice: InvoiceSummary) -> Bool {
            switch self {
            case .all: true
            case .drafts: invoice.state == .draft
            case .unpaid: [.unpaid, .overdue, .partPaid].contains(invoice.state)
            case .overdue: invoice.state == .overdue
            case .paid: invoice.state == .paid
            }
        }
    }

    var body: some View {
        ResourceView("invoices", as: InvoiceList.self) { data in
            let matching = data.invoices.filter {
                Format.matches(query, in: [$0.number, $0.billToName, Money.format($0.total)] + (app.has(.jobs) ? $0.jobs.map(\.title) : []))
            }
            let shown = matching.filter(filter.matches)
            ThemedList {
                StatRows(stats: stats(data.stats))
                FilterRow(
                    options: Filter.allCases.map { filter in
                        .init(value: filter, label: filter.rawValue.capitalized, count: matching.filter(filter.matches).count)
                    }, selection: $filter)
                if shown.isEmpty {
                    if data.invoices.isEmpty {
                        EmptyRow(title: "No Invoices Yet", message: "Make one here, or from a job.", icon: "sterlingsign.circle")
                    } else {
                        EmptyRow(
                            title: "Nothing Here",
                            message: query.isEmpty ? "No invoices match “\(filter.rawValue.capitalized)”." : "No invoices match “\(query)”.",
                            icon: "magnifyingglass")
                    }
                }
                ForEach(shown) { invoice in
                    NavigationLink(value: Route.invoice(invoice.id)) { InvoiceRow(invoice: invoice) }
                        .swipeActions(edge: .leading) {
                            if invoice.state != .draft {
                                Button(invoice.state == .paid ? "Unpaid" : "Paid", systemImage: invoice.state == .paid ? "arrow.uturn.backward" : "checkmark") {
                                    togglePaid(invoice)
                                }
                                .tint(palette.success)
                            }
                        }
                        .swipeActions { Button("Delete", systemImage: "trash") { remove(invoice) }.tint(.red) }
                        .contextMenu {
                            if invoice.state != .draft {
                                Button(invoice.state == .paid ? "Mark as Unpaid" : "Mark as Paid", systemImage: "checkmark.circle") { togglePaid(invoice) }
                            }
                            if !invoice.imported {
                                Button("Duplicate", systemImage: "plus.square.on.square") { router.editor = .newInvoice(job: nil, from: invoice.id) }
                            }
                            Button("Delete", systemImage: "trash", role: .destructive) { remove(invoice) }
                        }
                }
                let hidden = matching.count - shown.count
                if !query.isEmpty, hidden > 0 {
                    Button("\(Format.plural(hidden, "more match", "more matches")) in other filters. Search all invoices") { filter = .all }
                }
            }
            .searchable(text: $query, prompt: app.has(.jobs) ? "Number, client, job" : "Number or client")
        }
        .navigationTitle("Invoices")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("More", systemImage: "ellipsis") {
                    Button("Tax Year", systemImage: "tablecells") { router.push(.taxYear) }
                    Button("Invoice Settings", systemImage: "gearshape") { router.push(.invoiceSettings) }
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button("New Invoice", systemImage: "plus") { router.editor = .newInvoice(job: nil, from: nil) }
            }
        }
        .onChange(of: router.filters[.invoices], initial: true) { _, wanted in
            if let wanted = wanted.flatMap(Filter.init(rawValue:)) { filter = wanted }
            router.filters[.invoices] = nil
        }
    }

    private func stats(_ stats: InvoiceList.Stats) -> [Stat] {
        [
            Stat(label: "Outstanding", value: Money.format(stats.outstanding), note: Format.plural(stats.unpaidCount, "invoice")) { filter = .unpaid },
            Stat(
                label: "Overdue", value: Money.format(stats.overdue), note: Format.plural(stats.overdueCount, "invoice"),
                isDanger: stats.overdueCount > 0
            ) { filter = .overdue },
            Stat(label: "Paid in \(stats.year)", value: Money.format(stats.paidThisYear), note: Format.plural(stats.paidThisYearCount, "invoice")) {
                filter = .paid
            },
            Stat(label: "Drafts", value: Money.format(stats.drafted), note: "\(Format.plural(stats.draftCount, "draft")), not sent yet") {
                filter = .drafts
            },
        ]
    }

    private func togglePaid(_ invoice: InvoiceSummary) {
        let isPaid = invoice.state == .paid
        Task {
            await app.perform("\(Format.invoice(invoice.number)) marked \(isPaid ? "unpaid" : "paid")") {
                try await $0.post("invoices/\(invoice.id)", ["action": "set-paid", "paid": .bool(!isPaid)])
            }
        }
    }

    private func remove(_ invoice: InvoiceSummary) {
        Task { _ = await app.deleteInvoice(invoice.id, invoice.number, isDraft: invoice.state == .draft) }
    }
}

struct InvoiceRow: View {
    var invoice: InvoiceSummary
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(invoice.billToName.isEmpty ? "No client" : invoice.billToName).foregroundStyle(palette.text)
                Text(
                    Format.list(
                        Format.invoice(invoice.number), app.has(.jobs) ? invoice.jobs.map(\.title).joined(separator: ", ") : nil,
                        invoice.imported ? "Imported" : nil)
                )
                .font(.footnote).foregroundStyle(palette.muted).lineLimit(2)
                Text(when).font(.footnote).foregroundStyle(palette.muted)
            }
            Spacer(minLength: 0)
            VStack(alignment: .trailing, spacing: 5) {
                Text(Money.format(invoice.total)).monospacedDigit()
                Badge(invoice.state)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var when: String {
        switch invoice.state {
        case .draft: "Not sent yet"
        case .paid: "Paid \(Format.shortDay(invoice.paidAt))"
        case .partPaid: "\(Money.format(invoice.owed)) still owed"
        default: invoice.dueDate.map { "Due \(Format.shortDay($0))" } ?? "Issued \(Format.shortDay(invoice.issueDate))"
        }
    }
}

extension AppModel {
    func deleteInvoice(_ id: Int, _ number: String, isDraft: Bool) async -> Bool {
        let kind = isDraft ? "draft" : "invoice"
        let label = Format.invoice(number)
        guard
            await Confirm.ask(
                "Delete \(kind.capitalized) \(label)?", "This permanently deletes the \(kind).", action: "Delete \(kind.capitalized)")
        else { return false }
        return await perform("Deleted \(kind) \(label)") { try await $0.delete("invoices/\(id)") }
    }

    func invoicePDF(_ id: Int, _ number: String) async -> URL? {
        guard let api else { return nil }
        do { return try await api.download("invoices/\(id)/pdf", as: "Invoice \(number).pdf") } catch {
            failed(error)
            return nil
        }
    }
}

// MARK: Tax year

struct TaxYearView: View {
    @State private var year: Int?
    @State private var basis = "paid"
    @State private var file: SharedFile?
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    private var query: String { "?basis=\(basis)" + (year.map { "&year=\($0)" } ?? "") }

    var body: some View {
        ResourceView("invoices/tax-year\(query)", as: TaxYear.self) { data in
            ThemedList {
                Section {
                    Picker("Tax Year", selection: Binding { data.year } set: { year = $0 }) {
                        ForEach(data.years, id: \.value) { Text($0.label).tag($0.value) }
                    }
                    Picker("Count Invoices", selection: $basis) {
                        Text("Paid in the year").tag("paid")
                        Text("Issued in the year").tag("issued")
                    }
                } footer: {
                    Text(verbatim: "6 April \(data.year) to 5 April \(data.year + 1). Drafts are left out.")
                }
                StatRows(
                    stats: [
                        Stat(label: "Invoices", value: "\(data.invoices.count)"),
                        Stat(label: data.basis == "paid" ? "Received" : "Invoiced", value: Money.format(data.total)),
                    ] + (data.basis == "issued" ? [Stat(label: "Still unpaid", value: Money.format(data.unpaid))] : []))
                Section {
                    if data.invoices.isEmpty {
                        EmptyRow(
                            title: "Nothing in \(data.label)",
                            message: "No invoices were \(data.basis == "paid" ? "paid" : "issued") in this tax year.", icon: "tablecells")
                    }
                    ForEach(data.invoices) { invoice in
                        NavigationLink(value: Route.invoice(invoice.id)) {
                            HStack {
                                RowText(
                                    invoice.client.isEmpty ? "No client" : invoice.client,
                                    Format.list(
                                        Format.invoice(invoice.number), invoice.jobs, "issued \(Format.shortDay(invoice.issueDate))",
                                        invoice.paidAt.map { "paid \(Format.shortDay($0))" }))
                                Text(Money.format(invoice.total)).monospacedDigit()
                            }
                        }
                    }
                }
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Download CSV", systemImage: "square.and.arrow.up") {
                        Task {
                            guard let api = app.api else { return }
                            do {
                                file = SharedFile(
                                    url: try await api.download(
                                        "invoices/tax-year/csv?year=\(data.year)&basis=\(data.basis)", as: "Tax year \(data.label).csv"))
                            } catch {
                                app.failed(error)
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle("Tax Year")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $file) { ShareSheet(items: [$0.url]) }
    }
}
