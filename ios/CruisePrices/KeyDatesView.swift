import SwiftUI

struct KeyDateRow: View {
    let date: KeyDate
    var cruise: String?

    var body: some View {
        let urgent = date.status == "Check now" || date.kind == .due && (Day.until(date.date).map { (0...14).contains($0) } ?? false)
        let over = date.status == "Passed"
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
                Text(date.name)
                if let cruise { Text(cruise).font(.subheadline).foregroundStyle(.secondary) }
                if !date.note.isEmpty && !over { Text(date.note).font(.footnote).foregroundStyle(.secondary) }
            }
            Spacer(minLength: 12)
            VStack(alignment: .trailing, spacing: 2) {
                Text((date.about ? "About " : "") + Day.long(date.date))
                Text(date.status).font(.subheadline)
                    .foregroundStyle(urgent ? Color.watch : date.status == "Open now" ? Color.good : .secondary)
            }
            .multilineTextAlignment(.trailing)
        }
        .foregroundStyle(over ? .secondary : .primary)
        .accessibilityElement(children: .combine)
    }
}

/// Every cruise's key dates in one list, soonest first.
struct KeyDatesView: View {
    @EnvironmentObject var store: Store

    var body: some View {
        let coming = KeyDate.coming(store.cruises)
        let months = Dictionary(grouping: coming) { String($0.date.prefix(7)) }.sorted { $0.key < $1.key }
        List(months, id: \.key) { month, dates in
            Section(Day.month(month + "-01")) {
                ForEach(dates) { d in
                    NavigationLink(value: d.row) {
                        KeyDateRow(date: d, cruise: store.cruises.first { $0.row == d.row }.map { [$0.title, $0.who].filter { !$0.isEmpty }.joined(separator: " · ") })
                    }
                }
            }
        }
        .readable()
        .overlay { if coming.isEmpty { ContentUnavailableView("Nothing coming up", systemImage: "calendar", description: Text("Key dates for booked cruises show up here.")) } }
        .navigationTitle("Key dates")
        .navigationBarTitleDisplayMode(.inline)
    }
}
