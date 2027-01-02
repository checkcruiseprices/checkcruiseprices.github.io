import SwiftUI

/// The Cruises tab. CruisePages.html draws the list; the search box, the + and the screens it opens are the app's.
struct CruiseListView: View {
    @EnvironmentObject var store: Store
    @State private var search = ""
    @State private var adding = false
    @State private var path = NavigationPath()

    enum Screen: String { case finished, keydates, rooms }

    var body: some View {
        NavigationStack(path: $path) {
            page("list")
                .navigationTitle("Cruises")
                .navigationBarTitleDisplayMode(.inline)
                .navigationDestination(for: Int.self) { CruiseDetailView(row: $0) }
                .navigationDestination(for: SignUp.self) { s in
                    switch s {
                    case .row(let row): CruiseDetailView(row: row, new: true)
                    case .lead(let ref): LeadView(ref: ref)
                    }
                }
                .navigationDestination(for: Screen.self) { s in
                    switch s {
                    case .finished: page("finished").navigationTitle("Stopped and sailed").navigationBarTitleDisplayMode(.inline)
                    case .keydates: KeyDatesView()
                    case .rooms: RoomChecksView()
                    }
                }
                .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Guest, ship, date or reservation")
                .toolbar {
                    ToolbarItem(placement: .primaryAction) {
                        Button { adding = true } label: { Label("Add a watch", systemImage: "plus") }
                    }
                }
                .sheet(isPresented: $adding) { AddWatchView(from: nil) }
        }
        .onChange(of: store.signUp, initial: true) { _, s in          // a tapped alert, also one that started the app
            guard let s else { return }
            store.signUp = nil
            adding = false
            path = NavigationPath([s])
        }
        #if DEBUG
        .onAppear {
            let a = CommandLine.arguments
            if a.contains("signup") { path.append(SignUp.row(12)) }
            if a.contains("lead") { path.append(SignUp.lead("demo")) }
            if a.contains("detail") { path.append(100001) }
            if a.contains("signal") { path.append(100002) }
            if a.contains("balcony") { path.append(100008) }
            if a.contains("dates") { path.append(Screen.keydates) }
            if a.contains("rooms") { path.append(Screen.rooms) }
            if a.contains("add") { adding = true }
        }
        #endif
    }

    private func page(_ name: String) -> some View {
        PageView(state: store.page(name, store.cruises, search: name == "list" ? search : ""), ask: ask) {
            await store.refresh()
            await store.refreshQuestions()
        }
        .ignoresSafeArea(.container, edges: .bottom)
    }

    private func ask(_ a: PageAsk) {
        guard a.op == "push" else { return }
        if let row = a.more["row"] as? Int { path.append(row) }
        else if let s = Screen(rawValue: a["screen"]) { path.append(s) }
    }
}
