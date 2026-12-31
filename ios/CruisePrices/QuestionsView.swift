import SwiftUI

/// What the hourly email importer is waiting on. An answer goes straight to its next run. A bridge without that (before
/// Dec 31, 2026) gets them as one email from the Ships Afloat account instead.
struct QuestionsView: View {
    @EnvironmentObject var store: Store
    @Environment(\.openURL) private var openURL
    @State private var answers: [String: String] = [:]
    @State private var noMail = false
    @State private var sending: String?
    @State private var problem: String?
    private var direct: Bool { store.questions?.direct == true }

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
                if !direct, !body_.isEmpty {
                    Button(action: send) { Text("Open the answer in Gmail").frame(maxWidth: .infinity) }
                        .buttonStyle(.borderedProminent).controlSize(.large).padding()
                        .background(.bar)
                }
            }
            .alert("The answer wasn't sent", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) { Button("OK") {} } message: {
                Text(problem ?? "")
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
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        ForEach(q.quickAnswers + ["skip"], id: \.self) { a in
                            Button(q.name(a)) { if direct { answer(q, a) } else { text.wrappedValue = text.wrappedValue == a ? "" : a } }
                                .buttonStyle(.bordered).tint(a != "skip" && direct || text.wrappedValue == a ? Color.brand : .secondary)
                        }
                    }
                }
                HStack {
                    TextField(q.quickAnswers.isEmpty ? "For example \(q.example)" : "Or type an answer", text: text)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                        .submitLabel(.send).onSubmit { if direct { answer(q, text.wrappedValue) } }
                    if direct, !text.wrappedValue.trimmingCharacters(in: .whitespaces).isEmpty {
                        Button("Send") { answer(q, text.wrappedValue) }.buttonStyle(.borderedProminent)
                    }
                }
            } else {
                HStack {
                    Label("Answered: \(q.name(q.answered))", systemImage: "checkmark").foregroundStyle(Color.good)
                    Spacer()
                    if direct { Button("Change") { answer(q, "") }.buttonStyle(.borderless) }
                }
            }
            if let url = URL(string: q.link), !q.link.isEmpty { Link("Open the confirmation email", destination: url) }
        } footer: {
            if !q.answered.isEmpty { Text("The importer reads answers once an hour, while your Mac is on.") }
        }
        .disabled(sending == q.code)
    }

    /// An empty answer takes back the last one
    private func answer(_ q: Question, _ text: String) {
        let t = text.trimmingCharacters(in: .whitespaces)
        guard sending == nil, !t.isEmpty || !q.answered.isEmpty else { return }
        sending = q.code
        Task {
            do { try await store.answer(q.code, t); answers[q.code] = nil }
            catch is CancellationError {} catch { problem = error.localizedDescription }
            sending = nil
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
