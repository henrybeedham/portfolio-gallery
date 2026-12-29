import SwiftUI

struct InvoiceSettingsView: View {
    var body: some View {
        ResourceView("invoices/settings", as: InvoicingSettings.self) { InvoiceSettingsForm(data: $0) }
            .navigationTitle("Invoice Settings")
            .navigationBarTitleDisplayMode(.inline)
    }
}

private struct InvoiceSettingsForm: View {
    var data: InvoicingSettings
    @State private var settings: InvoiceSettings
    @State private var rate: String
    @State private var isSaving = false
    @State private var editing: BillingAddress?
    @Environment(AppModel.self) private var app

    init(data: InvoicingSettings) {
        self.data = data
        _settings = State(initialValue: data.current)
        _rate = State(initialValue: data.rate)
    }

    var body: some View {
        ThemedForm {
            Section("Your Details") {
                TextInput("Name", text: $settings.sender.name)
                TextInput("Email", text: $settings.sender.email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                TextInput("Address", text: $settings.sender.address, lines: 2...6)
                TextInput("Phone", text: $settings.sender.phone).keyboardType(.phonePad)
                TextInput("Payment information", text: $settings.paymentDetails, prompt: "Name, account number, sort code", lines: 3...8)
            }
            Section("Defaults") {
                TextInput("Line item", text: $settings.itemDescription)
                MoneyField("Hourly rate", text: $rate)
                TextInput("Notes", text: $settings.notes, lines: 2...6)
                ThemePickerRow(title: "Style", themes: data.themes, selection: $settings.style, scheme: "light")
            }
            Section {
                ForEach(data.addresses) { address in
                    Button { editing = address } label: { RowText(address.label, address.organisation) }
                        .swipeActions { Button("Delete", systemImage: "trash") { remove(address) }.tint(.red) }
                }
                Button("Add Address", systemImage: "plus") { editing = BillingAddress(id: 0, label: "", organisation: "", address: "") }
            } header: {
                Text("Saved Addresses")
            } footer: {
                Text("Clients you bill often, to pick on a job or an invoice.")
            }
        }
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                SaveButton(isWorking: isSaving, action: save).disabled(settings == data.current && rate == data.rate)
            }
        }
        .sheet(item: $editing) { AddressSheet(address: $0) }
    }

    private func save() {
        isSaving = true
        Task {
            await app.perform("Invoice settings saved") {
                try await $0.post(
                    "invoices/settings",
                    [
                        "action": "save", "senderName": .string(settings.sender.name), "senderEmail": .string(settings.sender.email),
                        "senderAddress": .string(settings.sender.address), "senderPhone": .string(settings.sender.phone),
                        "paymentDetails": .string(settings.paymentDetails), "itemDescription": .string(settings.itemDescription),
                        "hourlyRate": .string(rate), "notes": .string(settings.notes), "style": .string(settings.style),
                    ])
            }
            isSaving = false
        }
    }

    private func remove(_ address: BillingAddress) {
        Task {
            guard
                await Confirm.ask(
                    "Delete “\(address.label)”?", "Existing invoices keep their copy of the address. Jobs using it will switch to “Other”.",
                    action: "Delete Address")
            else { return }
            await app.perform("Address deleted") {
                try await $0.post("invoices/settings", ["action": "deleteAddress", "id": .int(address.id)])
            }
        }
    }
}

private struct AddressSheet: View {
    @State var address: BillingAddress
    @State private var isSaving = false
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        SheetForm(
            title: address.id == 0 ? "New Address" : "Edit Address", action: "Save", isWorking: isSaving,
            canSave: !address.label.isEmpty && !address.organisation.isEmpty
        ) {
            isSaving = true
            Task {
                let saved = await app.perform("Address saved") {
                    try await $0.post(
                        "invoices/settings",
                        [
                            "action": address.id == 0 ? "addAddress" : "updateAddress", "id": .int(address.id),
                            "label": .string(address.label), "organisation": .string(address.organisation), "address": .string(address.address),
                        ])
                }
                isSaving = false
                if saved { dismiss() }
            }
        } content: {
            Section {
                TextInput("Short name", text: $address.label, prompt: "Acme")
                TextInput("Organisation", text: $address.organisation)
                TextInput("Address", text: $address.address, lines: 3...8)
            }
        }
        .presentationDetents([.medium, .large])
    }
}
