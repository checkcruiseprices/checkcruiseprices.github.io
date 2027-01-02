import SwiftUI

/// A sign-up from a tapped alert: cruiseprices://signup?row=57 (a row of the tracker) or ?lead=… (the price watch page, by a code).
/// The link says nothing about the person; the details come from the tracker, for a signed-in phone.
enum SignUp: Hashable {
    case row(Int), lead(String)

    init?(_ link: URL) {
        let items = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems ?? []
        if let row = items.first(where: { $0.name == "row" })?.value.flatMap({ Int($0) }), row > 1 { self = .row(row) }
        else if let ref = items.first(where: { $0.name == "lead" })?.value, ref.count == 16 { self = .lead(ref) }
        else { return nil }
    }
}

/// Someone from the price watch page. They aren't in the tracker, so this is everything there is. CruisePages.html draws it.
struct LeadView: View {
    @EnvironmentObject var store: Store
    let ref: String
    @State private var facts: [[String]]?
    @State private var problem: String?
    @State private var copied = false

    var body: some View {
        Group {
            if let facts {
                PageView(state: ["screen": "lead", "today": Day.string(Date()), "cruises": [Any](), "lead": facts], ask: ask, refresh: load)
                    .ignoresSafeArea(.container, edges: .bottom)
            } else if let problem {
                ContentUnavailableView {
                    Label("The sign-up didn't open", systemImage: "exclamationmark.triangle")
                } description: { Text(problem) } actions: {
                    Button("Try again") { self.problem = nil }
                }
            } else {
                ProgressView("Getting this sign-up…").task { await load() }
            }
        }
        .navigationTitle("Price watch sign-up")
        .navigationBarTitleDisplayMode(.inline)
        .alert("Copied", isPresented: $copied) { Button("OK") {} }
    }

    private func load() async {
        do { facts = try await store.lead(ref) } catch is CancellationError {} catch { if facts == nil { problem = error.localizedDescription } }
    }

    private func ask(_ a: PageAsk) {
        guard a.op == "copy" else { return }
        UIPasteboard.general.string = a["text"]
        copied = true
    }
}
