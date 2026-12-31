import SwiftUI

/// What the hourly email importer is waiting on. CruisePages.html draws the questions and their buttons, and reads what's typed;
/// an answer goes straight to the importer's next run.
struct QuestionsView: View {
    @EnvironmentObject var store: Store
    @State private var tick = 0
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            PageView(state: store.questionsPage(tick), ask: ask) { await store.refreshQuestions() }
                .ignoresSafeArea(.container, edges: .bottom)
                .navigationTitle("Questions")
                .navigationBarTitleDisplayMode(.inline)
                .alert("The answer wasn't sent", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) { Button("OK") {} } message: {
                    Text(problem ?? "")
                }
        }
    }

    private func ask(_ a: PageAsk) {
        let all = store.questions?.questions ?? []
        switch a.op {
        case "answer":         // an empty one takes back the last
            guard all.contains(where: { $0.code == a["code"] }) else { tick += 1; return }
            Task {
                do { try await store.answer(a["code"], a["text"]) } catch is CancellationError {} catch { problem = error.localizedDescription }
                tick += 1
            }
        case "safari":         // only the confirmation email of a question
            if all.contains(where: { $0.link == a["url"] }), let u = URL(string: a["url"]), u.scheme == "https" { UIApplication.shared.open(u) }
        default: break
        }
    }
}
