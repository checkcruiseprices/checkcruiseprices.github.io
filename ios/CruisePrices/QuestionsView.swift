import SwiftUI

/// What the hourly email importer is waiting on. Answers go out as one email from the Ships Afloat account, which is where
/// the importer looks for them.
struct QuestionsView: View {
    @EnvironmentObject var store: Store
    @Environment(\.openURL) private var openURL
    @State private var answers: [String: String] = [:]
    @State private var noMail = false

    private var body_: String {
        (store.questions?.questions ?? []).compactMap { q in
            let a = (answers[q.code] ?? "").trimmingCharacters(in: .whitespaces)
            return a.isEmpty ? nil : "\(q.code): \(a)"
        }.joined(separator: "\n")
    }

    var body: some View {
        NavigationStack {
            List {
                if let list = store.questions {
                    ForEach(list.questions) { q in question(q) }
                }
                if let e = store.questionsError { Label(e, systemImage: "exclamationmark.triangle").foregroundStyle(Color.watch) }
            }
            .readable()
            .overlay {
                if let list = store.questions {
                    if list.questions.isEmpty {
                        ContentUnavailableView("Nothing to answer", systemImage: "checkmark.bubble", description: Text("Bookings the importer isn't sure about show up here."))
                    }
                } else if store.questionsError == nil { ProgressView() }
            }
            .navigationTitle("Questions")
            .refreshable { await store.refreshQuestions() }
            .safeAreaInset(edge: .bottom) {
                if !body_.isEmpty {
                    Button(action: send) { Text("Open the answer in Gmail").frame(maxWidth: .infinity) }
                        .buttonStyle(.borderedProminent).controlSize(.large).padding()
                        .background(.bar)
                }
            }
            .alert("No mail app could open", isPresented: $noMail) { Button("OK") {} } message: {
                Text("The answer was copied. Paste it into a reply to the importer's email.")
            }
        }
    }

    private func question(_ q: Question) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 4) {
                Text(q.title).font(.headline)
                Text(q.facts).font(.subheadline).foregroundStyle(.secondary)
                Text(q.why).font(.subheadline).padding(.top, 2)
            }
            if q.answered.isEmpty {
                let text = Binding(get: { answers[q.code] ?? "" }, set: { answers[q.code] = $0 })
                HStack {
                    ForEach(q.quickAnswers + ["skip"], id: \.self) { a in
                        Button(a.capitalized) { text.wrappedValue = text.wrappedValue == a ? "" : a }
                            .buttonStyle(.bordered).tint(text.wrappedValue == a ? Color.brand : .secondary)
                    }
                }
                TextField(q.quickAnswers.isEmpty ? "For example \(q.example)" : "Or type an answer", text: text)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
            } else {
                Label("Answered: \(q.answered)", systemImage: "checkmark").foregroundStyle(Color.good)
            }
            if let url = URL(string: q.link), !q.link.isEmpty { Link("Open the confirmation email", destination: url) }
        } footer: {
            if !q.answered.isEmpty { Text("The importer reads answers once an hour.") }
        }
    }

    private func send() {
        guard let list = store.questions else { return }
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        let enc = { (s: String) in s.addingPercentEncoding(withAllowedCharacters: allowed) ?? "" }
        let query = "subject=\(enc(list.subject))&body=\(enc(body_))"
        let gmail = URL(string: "googlegmail:///co?to=\(enc(list.to))&\(query)")!
        let mail = URL(string: "mailto:\(list.to)?\(query)")!
        UIPasteboard.general.string = body_
        openURL(gmail) { ok in if !ok { openURL(mail) { if !$0 { noMail = true } } } }
    }
}
