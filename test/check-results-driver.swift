// Drives the iPhone app's check results (mobile/ios/ClassDash/CheckResults.swift)
// from test/check-results.test.js: a JSON list of questions in, a JSON list of
// answers out. Compiled together with the real file.

import Foundation

@main struct Driver {
    struct Question: Codable { var checks: [String: APICheck]?; var before: [String: APICheck]? }
    struct Answer: Codable { var problems: [String]; var ended: Bool }

    static func main() throws {
        let asked = try JSONDecoder().decode([Question].self, from: FileHandle.standardInput.readDataToEndOfFile())
        let answers = asked.map { Answer(problems: CheckResults.problems($0.checks), ended: CheckResults.ended(since: $0.before, now: $0.checks)) }
        FileHandle.standardOutput.write(try JSONEncoder().encode(answers))
    }
}
