import Foundation
#if canImport(FoundationModels)
import FoundationModels
#endif

/// Apple's own language model, on the phone: free, no account, and what it reads never leaves the device. iOS 26 with Apple
/// Intelligence on. The Quote tab's web page says what to ask (quote/ai.js), so the wording changes without an app update.
enum OnDeviceAI {
    /// {"answer": {...}} or {"unavailable": why}. fields: [{name, about, type: text | number | list, options}], all optional.
    static func answer(_ m: [String: Any]) async throws -> [String: Any] {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            switch SystemLanguageModel.default.availability {
            case .available: break
            case .unavailable(.appleIntelligenceNotEnabled): return ["unavailable": "off"]
            case .unavailable(.modelNotReady): return ["unavailable": "loading"]
            case .unavailable: return ["unavailable": "device"]
            }
            let prompt = m["prompt"] as? String ?? ""
            if prompt.isEmpty { return ["answer": [String: Any]()] }
            let fields = (m["fields"] as? [[String: Any]] ?? []).compactMap { f -> DynamicGenerationSchema.Property? in
                guard let name = f["name"] as? String else { return nil }
                let options = f["options"] as? [String] ?? []
                let one = options.isEmpty ? DynamicGenerationSchema(type: String.self) : DynamicGenerationSchema(name: name + "Choice", anyOf: options)
                let schema: DynamicGenerationSchema = switch f["type"] as? String {
                case "number": DynamicGenerationSchema(type: Int.self)
                case "list": DynamicGenerationSchema(arrayOf: one)
                default: one
                }
                return .init(name: name, description: f["about"] as? String, schema: schema, isOptional: true)
            }
            let schema = try GenerationSchema(root: DynamicGenerationSchema(name: "Reading", properties: fields), dependencies: [])
            let session = LanguageModelSession(instructions: m["instructions"] as? String ?? "")
            let reply = try await session.respond(to: prompt, schema: schema, options: GenerationOptions(sampling: .greedy))
            return ["answer": try JSONSerialization.jsonObject(with: Data(reply.content.jsonString.utf8))]
        }
        #endif
        return ["unavailable": "ios"]
    }
}
