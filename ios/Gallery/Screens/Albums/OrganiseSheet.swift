import SwiftUI

/// An album's tags and sections: made, named, ordered and deleted.
struct OrganiseSheet: View {
    var albumId: Int
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ResourceView("albums/\(albumId)", as: AlbumDetail.self) { OrganiseList(data: $0) }
                .navigationTitle("Tags and Sections")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) { EditButton() }
                    ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
                }
        }
    }
}

private struct OrganiseList: View {
    var data: AlbumDetail
    @State private var newTag = ""
    @State private var newSection = ""
    @State private var editing: AlbumSection?
    @State private var order: [AlbumSection] = []
    @Environment(AppModel.self) private var app
    @Environment(\.palette) private var palette

    private var path: String { "albums/\(data.album.id)" }

    var body: some View {
        ThemedList {
            Section {
                ForEach(order) { section in
                    Button { editing = section } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(section.title).foregroundStyle(palette.text)
                            if !section.description.isEmpty { Text(section.description).font(.footnote).foregroundStyle(palette.muted) }
                        }
                    }
                    .badge(count(section: section.id))
                    .swipeActions { Button("Delete", systemImage: "trash") { delete(section) }.tint(.red) }
                    .accessibilityHint("Edits this section")
                }
                .onMove(perform: move)
                .onDelete { $0.forEach { delete(order[$0]) } }
                AddRow(prompt: "New section, e.g. Day 1 — Film", limit: 80, text: $newSection) { title in
                    await app.perform { try await $0.post(path, ["action": "create-section", "title": .string(title)]) }
                }
            } header: {
                Text("Sections")
            } footer: {
                let loose = data.photos.filter { $0.section == nil }.count
                if !data.sections.isEmpty, loose > 0 {
                    Text("\(Format.plural(loose, "photo")) \(loose == 1 ? "isn’t" : "aren’t") in a section.")
                }
            }
            Section("Tags") {
                ForEach(data.tags) { tag in
                    Text(tag.name)
                        .badge(data.photos.filter { $0.tags?.contains(tag.id) == true }.count)
                        .swipeActions { Button("Delete", systemImage: "trash") { delete(tag) }.tint(.red) }
                }
                .onDelete { $0.forEach { delete(data.tags[$0]) } }
                AddRow(prompt: "New tag, e.g. Ceremony", limit: 60, text: $newTag) { name in
                    await app.perform { try await $0.post(path, ["action": "create-tag", "name": .string(name)]) }
                }
            }
        }
        .onChange(of: data.sections, initial: true) { order = data.sections }
        .sheet(item: $editing) { SectionEditor(section: $0, path: path).presentationDetents([.medium]) }
    }

    private func count(section: Int) -> Int { data.photos.filter { $0.section == section }.count }

    private func move(_ from: IndexSet, _ to: Int) {
        order.move(fromOffsets: from, toOffset: to)
        let ids = order.map(\.id)
        Task {
            if !(await app.perform(nil, { try await $0.post(path, ["action": "reorder-sections", "ids": .ints(ids)]) })) {
                order = data.sections
            }
        }
    }

    private func delete(_ section: AlbumSection) {
        Task {
            guard
                await Confirm.ask(
                    "Delete the Section “\(section.title)”?", "Its photos stay in the album without a section, so they move to the top of the gallery.", action: "Delete Section")
            else { return }
            await app.perform("Section deleted") {
                try await $0.post(path, ["action": "delete-section", "sectionId": .int(section.id)])
            }
        }
    }

    private func delete(_ tag: Tag) {
        Task {
            guard
                await Confirm.ask(
                    "Delete the Tag “\(tag.name)”?", "It will be removed from every photo. The photos themselves aren’t affected.",
                    action: "Delete Tag")
            else { return }
            await app.perform("Tag deleted") { try await $0.post(path, ["action": "delete-tag", "tagId": .int(tag.id)]) }
        }
    }
}

private struct AddRow: View {
    var prompt: String
    var limit: Int
    @Binding var text: String
    var add: (String) async -> Bool
    @State private var isBusy = false

    private var value: String { String(text.trimmingCharacters(in: .whitespaces).prefix(limit)) }

    var body: some View {
        HStack {
            TextField(prompt, text: $text).submitLabel(.done).onSubmit(submit)
            Button("Add", action: submit).disabled(value.isEmpty || isBusy)
        }
    }

    private func submit() {
        guard !value.isEmpty, !isBusy else { return }
        isBusy = true
        Task {
            if await add(value) { text = "" }
            isBusy = false
        }
    }
}

private struct SectionEditor: View {
    var section: AlbumSection
    var path: String
    @State private var title: String
    @State private var description: String
    @State private var isSaving = false
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss

    init(section: AlbumSection, path: String) {
        self.section = section
        self.path = path
        _title = State(initialValue: section.title)
        _description = State(initialValue: section.description)
    }

    var body: some View {
        SheetForm(
            title: "Edit Section", action: "Save", isWorking: isSaving, canSave: !title.trimmingCharacters(in: .whitespaces).isEmpty
        ) {
            isSaving = true
            Task {
                let saved = await app.perform("Section saved") {
                    try await $0.post(
                        path,
                        [
                            "action": "update-section", "sectionId": .int(section.id), "title": .string(title),
                            "description": .string(description),
                        ])
                }
                isSaving = false
                if saved { dismiss() }
            }
        } content: {
            Section {
                TextInput("Title", text: $title)
                TextInput("Description", text: $description, prompt: "Optional line shown under the heading", lines: 2...5)
            }
        }
    }
}
