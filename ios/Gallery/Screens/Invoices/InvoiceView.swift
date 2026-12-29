import PDFKit
import QuickLook
import SwiftUI

struct InvoiceView: View {
    var id: Int
    var body: some View {
        ResourceView("invoices/\(id)", as: InvoiceDetail.self) { InvoiceContent(id: id, data: $0) }
            .navigationBarTitleDisplayMode(.inline)
    }
}

private struct InvoiceContent: View {
    var id: Int
    var data: InvoiceDetail
    @State private var isEditing = false
    @State private var isPaying = false
    @State private var file: SharedFile?
    @State private var preview: URL?
    @State private var pdf: Data?
    @State private var isWorking = false
    @Environment(AppModel.self) private var app
    @Environment(Router.self) private var router
    @Environment(\.palette) private var palette
    @Environment(\.dismiss) private var dismiss

    private var invoice: InvoiceDraft { data.invoice }
    private var label: String { Format.invoice(invoice.number) }

    var body: some View {
        ThemedList {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text(invoice.imported ? "Imported record" : invoice.draft ? "Draft invoice" : "Invoice")
                        .font(.footnote).foregroundStyle(palette.muted)
                    HStack(alignment: .firstTextBaseline) {
                        Text(Money.format(invoice.total)).font(.heading(34, relativeTo: .largeTitle)).monospacedDigit()
                        Spacer()
                        Badge(data.state)
                    }
                    Text(invoice.billToName.isEmpty ? "No client" : invoice.billToName)
                }
                .padding(.vertical, 4)
                Fact("Number", label)
                if !invoice.draft { Fact(invoice.imported ? "Dated" : "Issued", Format.shortDay(invoice.issueDate)) }
                if let due = invoice.dueDate { Fact("Due", Format.shortDay(due)) }
                if let paid = invoice.paidAt { Fact("Paid", "\(Money.format(invoice.paidAmount)) on \(Format.shortDay(paid))") }
                if data.state == .partPaid { Fact("Still owed", Money.format(invoice.total - invoice.paidAmount)) }
            }
            if invoice.imported {
                Section {
                    Notice(
                        "An invoice sent from another platform, or converted from a job’s old fee, paid tick or earlier invoice numbers. There’s no PDF, because it wasn’t made here."
                    )
                }
            }
            actions
            if app.has(.jobs), !data.linked.isEmpty {
                Section("Jobs") {
                    ForEach(data.linked) { job in
                        NavigationLink(value: Route.job(job.id)) { RowText(job.title, Format.jobDate(job.startsAt).day) }
                    }
                }
            }
            Section("Items") {
                ForEach(Array(invoice.items.enumerated()), id: \.offset) { _, item in
                    HStack {
                        RowText(
                            item.description.isEmpty ? "Item" : item.description,
                            "\(Money.quantity(item.quantity)) × \(Money.format(item.rate))")
                        Text(Money.format(Money.line(quantity: item.quantity, rate: item.rate))).monospacedDigit()
                    }
                }
                let subtotal = Money.subtotal(invoice.items)
                let off = Money.discount(subtotal, invoice.discount)
                if off > 0 {
                    Fact("Subtotal", Money.format(subtotal))
                    Fact(
                        "Discount\(invoice.discount?.kind == .percent ? " (\(Money.quantity(invoice.discount?.value ?? 0))%)" : "")",
                        "−\(Money.format(off))")
                }
                LabeledContent("Total") { Text(Money.format(invoice.total)).font(.headline).monospacedDigit() }
            }
            if !invoice.notes.isEmpty { Section("Notes") { Text(invoice.notes) } }
            if !invoice.imported {
                Section("Preview") {
                    PDFPage(data: pdf)
                        .aspectRatio(210 / 297, contentMode: .fit)
                        .clipShape(.rect(cornerRadius: 8))
                        .onTapGesture { openPDF() }
                        .accessibilityLabel("Invoice as a PDF")
                        .accessibilityAddTraits(.isButton)
                }
            }
        }
        .navigationTitle(invoice.number.isEmpty ? label : "No. \(invoice.number)")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) { Button("Edit") { isEditing = true } }
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Invoice", systemImage: "ellipsis") {
                    if !invoice.imported {
                        Button("Duplicate", systemImage: "plus.square.on.square") { router.editor = .newInvoice(job: nil, from: id) }
                    }
                    Button("Delete", systemImage: "trash", role: .destructive) {
                        Task { if await app.deleteInvoice(id, invoice.number, isDraft: invoice.draft) { dismiss() } }
                    }
                }
            }
        }
        .task(id: invoice) {
            guard !invoice.imported, let api = app.api else { return }
            pdf = try? await api.data("GET", "invoices/\(id)/pdf")
        }
        .quickLookPreview($preview)
        .sheet(isPresented: $isEditing) { InvoiceEditorSheet(data: data.editor, id: id) }
        .sheet(isPresented: $isPaying) { PaymentSheet(id: id, invoice: invoice) }
        .sheet(item: $file) { ShareSheet(items: [$0.url]) }
    }

    private var actions: some View {
        Section {
            if invoice.draft {
                Button("Issue Invoice", systemImage: "paperplane", action: issue)
            } else {
                if data.state != .paid {
                    Button("Mark as Paid", systemImage: "checkmark.circle") { setPaid(true) }
                    Button("Record a Payment", systemImage: "sterlingsign.arrow.trianglehead.counterclockwise.rotate.90") { isPaying = true }
                } else {
                    Button("Mark as Unpaid", systemImage: "arrow.uturn.backward") { setPaid(false) }
                }
            }
            if !invoice.imported {
                Button("Share PDF", systemImage: "square.and.arrow.up") {
                    Task { file = await app.invoicePDF(id, invoice.number).map(SharedFile.init) }
                }
                Button("Open PDF", systemImage: "doc.text.magnifyingglass", action: openPDF)
            }
        }
        .disabled(isWorking)
    }

    private func openPDF() { Task { preview = await app.invoicePDF(id, invoice.number) } }

    private func setPaid(_ paid: Bool) {
        isWorking = true
        Task {
            await app.perform("\(label) marked \(paid ? "paid" : "unpaid")") {
                try await $0.post("invoices/\(id)", ["action": "set-paid", "paid": .bool(paid)])
            }
            isWorking = false
        }
    }

    private func issue() {
        Task {
            let due = invoice.dueDate.map { " and due \(Format.shortDay($0))" } ?? ""
            guard
                await Confirm.ask(
                    "Issue Invoice \(label)?", "It’ll be dated today\(due). You can still change the dates afterwards.",
                    action: "Issue Invoice", destructive: false)
            else { return }
            isWorking = true
            await app.perform("Invoice \(label) issued") { try await $0.post("invoices/\(id)", ["action": "issue"]) }
            isWorking = false
        }
    }
}

struct PDFPage: UIViewRepresentable {
    var data: Data?

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.autoScales = true
        view.displayMode = .singlePage
        view.displaysPageBreaks = false
        view.backgroundColor = .clear
        view.isUserInteractionEnabled = false
        return view
    }

    func updateUIView(_ view: PDFView, context: Context) {
        guard context.coordinator.shown != data else { return }
        context.coordinator.shown = data
        view.document = data.flatMap(PDFDocument.init(data:))
        view.autoScales = true
    }

    func makeCoordinator() -> Coordinator { Coordinator() }
    @MainActor final class Coordinator { var shown: Data? }
}

private struct PaymentSheet: View {
    var id: Int
    var invoice: InvoiceDraft
    @State private var date = Format.today()
    @State private var amount: String
    @State private var isSaving = false
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss

    init(id: Int, invoice: InvoiceDraft) {
        self.id = id
        self.invoice = invoice
        _amount = State(initialValue: Money.input(invoice.total))
    }

    var body: some View {
        let pence = Money.parse(amount) ?? 0
        SheetForm(title: "Record a Payment", action: "Save", isWorking: isSaving, canSave: Money.parse(amount) != nil) {
            isSaving = true
            Task {
                let saved = await app.perform("Payment recorded") {
                    try await $0.post(
                        "invoices/\(id)", ["action": "set-paid", "paid": true, "date": .string(date), "amount": .int(pence)])
                }
                isSaving = false
                if saved { dismiss() }
            }
        } content: {
            Section {
                DayField("Paid On", day: $date, optional: false)
                MoneyField("Amount paid in total", text: $amount)
            } footer: {
                Text(
                    "The whole \(Money.format(invoice.total)) if it’s paid in full, or part of it."
                        + (pence < invoice.total ? " \(Money.format(invoice.total - pence)) will stay outstanding." : ""))
            }
        }
        .presentationDetents([.medium])
    }
}
