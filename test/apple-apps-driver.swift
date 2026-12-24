// Runs the iPhone app's planning for Apple's Reminders and Calendar
// (mobile/ios/ClassDash/AppleAppsPlan.swift) against made-up lists kept in
// memory. Compiled and run by test/apple-apps.test.js.
import Foundation

// In the models but no part of this (GradeGame.swift and GradeCards.swift have the real ones).
struct GradeGameInfo: Codable {}
struct GradeStats: Codable {}
struct GradeGuessing: Codable {}

let owner = "aaaaaaaaaaaa"
let cal: Calendar = { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "America/Los_Angeles")!; return c }()

func check(_ good: Bool, _ what: String, _ seen: @autoclosure () -> Any = "") { print(good ? "PASS" : "FAIL", what, good ? "" : "\(seen())") }

func snapshot(_ change: (inout [String: Any]) -> Void = { _ in }) -> Snapshot {
    var s: [String: Any] = ["at": 0, "status": [:], "dueSoon": [], "overdue": [], "ahead": [], "reminders": [], "notUrgent": [],
                            "grades": ["classes": []], "schedule": [:], "calendar": ["available": false, "upcoming": []]]
    change(&s)
    return try! JSONDecoder().decode(Snapshot.self, from: JSONSerialization.data(withJSONObject: s))
}
func work(_ id: String, _ more: [String: Any] = [:]) -> [String: Any] {
    ["id": id, "title": "Made-up \(id)", "class": "Art", "platform": "Canvas", "due": "2026-12-24T07:59:00.000Z", "tags": [], "link": "https://canvas.example.test/\(id)"].merging(more) { $1 }
}
func own(_ id: String, _ more: [String: Any] = [:]) -> [String: Any] {
    work(id, ["platform": "Virtual", "link": NSNull(), "rawDue": "2026-12-24T07:59:00.000Z"].merging(more) { $1 })
}

/// A list in Apple's Reminders, as iCloud would show it to every device.
final class List {
    var items: [FoundWork] = []
    nonisolated(unsafe) static var next = 0
    func put(_ w: AppleWork, _ home: String, completed: Bool = false) {
        Self.next += 1
        items.append(FoundWork(id: "i\(Self.next)", shared: String(format: "s%04d", Self.next), mark: .init(kind: .work, key: w.key, home: home), title: w.title, notes: w.notes, due: w.due, completed: completed))
    }
    func edit(_ id: String, _ f: (inout FoundWork) -> Void) { if let i = items.firstIndex(where: { $0.id == id }) { f(&items[i]) } }
    func tick(_ key: String, _ on: Bool = true) { for i in items.indices where items[i].mark.key == key { items[i].completed = on } }
    subscript(_ key: String) -> [FoundWork] { items.filter { $0.mark.key == key } }
    func apply(_ p: ReminderPlan, _ home: String) {
        for a in p.add { put(a.work, home, completed: a.completed) }
        for c in p.change { edit(c.id) { $0.title = c.work.title; $0.notes = c.work.notes; $0.due = c.work.due; $0.mark.home = home } }
        for id in p.complete { edit(id) { $0.completed = true } }
        for id in p.reopen { edit(id) { $0.completed = false } }
        items.removeAll { p.remove.contains($0.id) }
    }
}
/// One phone with the switch on.
final class Phone {
    var state = AppleState(on: true)
    var home = owner + ".1"
    @discardableResult func sync(_ s: Snapshot, _ list: List, at: Double = 0, merging: [FoundWork] = [], turnedIn: Set<String>? = nil) -> ReminderPlan {
        let p = ReminderPlan.make(AppleWorkWants(s)!, found: list.items, merging: merging, state: state, home: home, turnedIn: turnedIn, at: Date(timeIntervalSince1970: at))
        list.apply(p, home)
        state = p.state
        return p
    }
}
func quiet(_ p: ReminderPlan) -> Bool { p.add.isEmpty && p.change.isEmpty && p.complete.isEmpty && p.reopen.isEmpty && p.remove.isEmpty && p.tellDone.isEmpty && !p.needsDone }

func marks() {
    let m = AppleMark(kind: .work, key: "canvas:1/2?a=b&c=d+e %é#", home: owner + ".x")
    check(AppleMark(m.url) == m, "a mark reads back as it was written, odd ids too", m.url as Any)
    check(AppleMark(URL(string: "https://example.test/?item=a&home=b")) == nil && AppleMark(URL(string: "classdash://today")) == nil && AppleMark(nil) == nil, "other addresses aren't marks")
}

func homes() {
    let a = AppleHome(id: "A", marks: [owner + ".2", owner + ".2"], others: 0), b = AppleHome(id: "B", marks: [owner + ".1"], others: 0)
    let users = AppleHome(id: "U", marks: [owner + ".1"], others: 5)
    let sibling = AppleHome(id: "S", marks: ["bbbbbbbbbbbb.0", "bbbbbbbbbbbb.0"], others: 0)
    check(AppleHome.pick([users, sibling], stored: nil, owner: owner) == nil, "a list of the user's own, or someone else's shared ClassDash, is never taken")
    check(AppleHome.pick([users, a], stored: nil, owner: owner)?.use.id == "A", "after a reinstall it's found by its marks")
    let one = AppleHome.pick([a, b, sibling], stored: "A", owner: owner)!, two = AppleHome.pick([b, a, sibling], stored: "B", owner: owner)!
    check(one.use.id == "B" && two.use.id == "B" && one.merge.map(\.id) == ["A"] && two.merge.map(\.id) == ["A"], "two devices with a list each keep the same one")
    let empty = AppleHome(id: "E", marks: [], others: 0)
    check(AppleHome.pick([empty], stored: "E", owner: owner)?.use.id == "E", "the saved one counts even while empty")
    check(AppleHome.pick([empty], stored: "gone", owner: owner) == nil, "a deleted one isn't replaced by another")
    check(!AppleHome(id: "M", marks: [owner + ".1"], others: 1).onlyOwn(owner) && a.onlyOwn(owner), "a list with something of the user's in it isn't dropped")
}

func reminders() {
    let list = List(), phone = Phone()
    let first = snapshot {
        $0["overdue"] = [work("late"), work("hid", ["tags": ["hidden"]]), work("closed", ["locked": ["why": "closed"]])]
        $0["dueSoon"] = [work("soon"), work("undated", ["noDueDate": true]), work("late")]
        $0["ahead"] = [work("ahead")]
        $0["notUrgent"] = [work("muted", ["tags": ["muted"], "due": NSNull()])]
        $0["reminders"] = [own("mine"), own("mineUndated", ["rawDue": NSNull()]), own("mineDone", ["tags": ["done"]])]
    }
    phone.sync(first, list)
    check(Set(list.items.map(\.mark.key)) == ["late", "soon", "undated", "ahead", "muted", "mine", "mineUndated"] && list.items.count == 7, "open work goes in once; hidden, closed and done work doesn't", list.items.map(\.mark.key))
    let soon = list["soon"][0]
    check(soon.title == "Made-up soon" && soon.notes == "Art · Canvas\nhttps://canvas.example.test/soon" && soon.due == ISO.date("2026-12-24T07:59:00Z"), "with title, class, link and time due", soon)
    check(list["undated"][0].due == nil && list["mineUndated"][0].due == nil && list["mine"][0].due != nil, "a stand-in due date isn't written")
    check(quiet(phone.sync(first, list)), "the same again changes nothing")

    // A second device, and this one reinstalled: neither has a memory, both find the marks.
    check(quiet(Phone().sync(first, list)), "a phone that never saw the list adds nothing twice")

    phone.sync(snapshot { $0["dueSoon"] = [work("soon", ["title": "Renamed", "due": "2026-12-26T07:59:00.000Z"]), work("undated", ["noDueDate": true])]; $0["overdue"] = [work("late", ["tags": ["hidden"]])]; $0["reminders"] = [own("mine", ["tags": ["done"]])] }, list, turnedIn: ["ahead"])
    check(list["soon"][0].title == "Renamed" && list["soon"][0].due == ISO.date("2026-12-26T07:59:00Z"), "a new title and date are updated")
    check(list["late"].isEmpty, "work hidden later is taken out")
    check(list["mine"][0].completed && list["ahead"][0].completed, "done and turned-in work is ticked")
    check(list["muted"].isEmpty && list["mineUndated"].isEmpty, "work that's gone is taken out")
}

func gone() {
    let list = List(), phone = Phone()
    phone.sync(snapshot { $0["dueSoon"] = [work("a"), work("b")] }, list)
    let p = phone.sync(snapshot(), list)
    check(p.needsDone && list.items.count == 2 && !list.items.contains(where: \.completed), "work in no list stays as it is until the computer says why")
    phone.sync(snapshot(), list, turnedIn: ["a"])
    check(list["a"][0].completed && list["b"].isEmpty, "then it's ticked or taken out")
    phone.sync(snapshot { $0["dueSoon"] = [work("a")] }, list, at: 10)
    check(!list["a"][0].completed && list["a"].count == 1, "handed back, it's open again")
}

func ticks() {
    let list = List(), phone = Phone()
    let open = snapshot { $0["dueSoon"] = [work("w")]; $0["reminders"] = [own("mine")] }
    let done = snapshot { $0["dueSoon"] = [work("w")]; $0["reminders"] = [own("mine", ["tags": ["done"]])] }
    phone.sync(open, list)
    list.tick("w"); list.tick("mine")
    let p = phone.sync(open, list, at: 100)
    check(p.tellDone == ["mine"], "a tick is sent for the student's own reminder only", p.tellDone)
    check(list["w"][0].completed, "other work keeps the user's tick")
    check(phone.sync(open, list, at: 101).tellDone == ["mine"], "one that couldn't be sent is sent again")
    phone.state.settled["mine"] = Date(timeIntervalSince1970: 200) // sent
    check(quiet(phone.sync(open, list, at: 199)), "a sync that asked before that changes nothing")
    phone.sync(done, list, at: 201)
    let back = phone.sync(open, list, at: 300)
    check(!list["mine"][0].completed && back.tellDone.isEmpty, "brought back on the computer, it's unticked, not sent again")
    phone.sync(done, list, at: 400)
    list.tick("mine", false)
    check(phone.sync(done, list, at: 500).tellDone.isEmpty && list["mine"][0].completed, "unticking sends nothing")
}

func deleted() {
    let list = List(), phone = Phone()
    let s = snapshot { $0["dueSoon"] = [work("a"), work("b")] }
    phone.sync(s, list)
    list.items.removeAll { $0.mark.key == "a" }
    phone.sync(s, list)
    check(quiet(phone.sync(s, list)) && list["a"].isEmpty, "a reminder the user deleted isn't put back")
    phone.sync(snapshot { $0["dueSoon"] = [work("b")]; $0["overdue"] = [work("a", ["tags": ["hidden"]])] }, list)
    phone.sync(s, list)
    check(list["a"].count == 1, "until it's hidden and restored in ClassDash")
}

func twoDevices() {
    // The same work added by both before iCloud showed either the other's.
    let list = List(), a = Phone(), b = Phone()
    let s = snapshot { $0["dueSoon"] = [work("x")]; $0["reminders"] = [own("mine")] }
    a.sync(s, list); let fromA = list.items
    list.items = []; b.sync(s, list)
    list.items += fromA
    list.edit(list["mine"][1].id) { $0.completed = true }
    let copy = List(); copy.items = list.items.reversed()
    let pa = a.sync(s, list), pb = b.sync(s, copy)
    check(list["x"].count == 1 && list["mine"].count == 1 && Set(list.items.map(\.id)) == Set(copy.items.map(\.id)), "two copies become the same one on both devices", (list.items.map(\.id), copy.items.map(\.id)))
    check(list["mine"][0].completed && pa.tellDone == ["mine"] && pb.tellDone == ["mine"], "a tick on either copy counts")

    // A list each: the other one is folded in.
    let kept = List(), other = List(), c = Phone()
    c.sync(s, kept)
    let d = Phone(); d.home = owner + ".2"
    d.sync(snapshot { $0["dueSoon"] = [work("x"), work("y")]; $0["reminders"] = [own("mine")] }, other)
    other.tick("y"); other.tick("mine")
    let p = c.sync(snapshot { $0["dueSoon"] = [work("x"), work("y")]; $0["reminders"] = [own("mine")] }, kept, merging: other.items)
    check(kept.items.count == 3 && kept["y"][0].completed && kept["mine"][0].completed && p.tellDone == ["mine"], "folding a second list in keeps its ticks")
    let e = Phone(); e.home = owner + ".9"
    e.sync(s, kept)
    check(kept.items.allSatisfy { $0.mark.home == owner + ".9" || $0.completed }, "marks from before pairing again are renewed")
}

func held() {
    let list = List(), phone = Phone()
    let hidden: (inout [String: Any]) -> Void = { $0["grades"] = ["classes": [["class": "Art", "guessing": true]]] }
    phone.sync(snapshot { hidden(&$0); $0["dueSoon"] = [work("a"), work("b", ["class": "Biology"])] }, list)
    check(list["a"].isEmpty && list["b"].count == 1, "nothing is written for a class whose grade is hidden")
    phone.sync(snapshot { $0["dueSoon"] = [work("a")] }, list, turnedIn: [])
    phone.sync(snapshot { hidden(&$0); $0["dueSoon"] = [work("a", ["title": "New"])] }, list)
    check(list["a"].count == 1 && list["a"][0].title == "Made-up a", "what was there before stays as it was")
    check(AppleWorkWants(try! JSONDecoder().decode(Snapshot.self, from: JSONSerialization.data(withJSONObject: ["at": 0, "status": [:], "dueSoon": [], "overdue": [], "ahead": [], "grades": [:], "schedule": [:], "calendar": [:]]))) == nil, "a copy without reminders decides nothing")
}

func calendar() {
    func day(_ date: String, _ label: String?, _ classes: [[String: Any]], school: Bool = true) -> [String: Any] {
        ["date": date, "schoolDay": school, "label": label as Any? ?? NSNull(), "classes": classes]
    }
    func at(_ d: Int, _ h: Int, _ m: Int) -> Date { cal.date(from: DateComponents(year: 2026, month: 12, day: d, hour: h, minute: m))! }
    let art: [String: Any] = ["class": "Art", "period": 1, "start": "08:30", "end": "09:20"], bio: [String: Any] = ["class": "Biology", "period": 2, "start": "09:25", "end": "10:15"]
    let s = snapshot {
        $0["schedule"] = ["today": day("2026-12-18", "A", [art, bio, ["class": "No times", "period": 3]]), "nextSchoolDay": day("2026-12-21", "B", [bio])]
        $0["calendar"] = ["available": true, "upcoming": [["from": "2026-12-24", "to": "2026-12-28", "kind": "noSchool", "label": "Winter break"], ["from": "2026-12-22", "to": "2026-12-22", "kind": "minimumDay", "label": "Minimum"]]]
        $0["grades"] = ["classes": [["class": "Art", "grade": "A", "percent": 97.5]]]
    }
    let want = AppleLessonWants(s, calendar: cal)!
    check(want.lessons.map(\.key) == ["2026-12-18/day", "2026-12-18/p1", "2026-12-18/p2", "2026-12-21/day", "2026-12-21/p2", "2026-12-24/off", "2026-12-25/off", "2026-12-28/off"], "classes with bell times, A/B days, and days off without the weekend", want.lessons.map(\.key))
    check(want.lessons[1].start == at(18, 8, 30) && want.lessons[1].end == at(18, 9, 20) && want.lessons[0].title == "A day" && want.lessons[5].title == "Winter break", "at the right times")
    check(!want.lessons.contains { ($0.title + $0.notes).contains("97") }, "no grades")

    var n = 0
    func found(_ l: AppleLesson, _ home: String = owner + ".1") -> FoundLesson {
        n += 1
        // As EventKit gives an all-day event back.
        return FoundLesson(id: "e\(n)", shared: "s\(n)", mark: .init(kind: .lesson, key: l.key, home: home), title: l.title, notes: l.notes, start: l.start, end: l.allDay ? l.end.addingTimeInterval(86399) : l.end, allDay: l.allDay)
    }
    let none = AppleState(on: true)
    let plan = CalendarPlan.make(want, found: [], state: none, home: owner + ".1", calendar: cal)
    var there = plan.add.map { found($0) }
    let again = CalendarPlan.make(want, found: there, state: none, home: owner + ".1", calendar: cal)
    check(plan.add.count == 8 && again.add.isEmpty && again.change.isEmpty && again.remove.isEmpty, "added once, then left alone", again)

    // New bell times, a day off added, yesterday over.
    let past = found(AppleLesson(key: "2026-12-17/p1", title: "Art", notes: "Period 1", start: at(17, 8, 30), end: at(17, 9, 20), allDay: false))
    there.append(past)
    let later = snapshot {
        $0["schedule"] = ["today": day("2026-12-18", "A", [["class": "Art", "period": 1, "start": "10:30", "end": "11:20"], bio]), "nextSchoolDay": day("2026-12-22", "B", [bio])]
        $0["calendar"] = ["available": true, "upcoming": [["from": "2026-12-21", "to": "2026-12-21", "kind": "noSchool", "label": NSNull()]]]
    }
    let moved = CalendarPlan.make(AppleLessonWants(later, calendar: cal)!, found: there, state: again.state, home: owner + ".1", calendar: cal)
    check(moved.change.map(\.lesson.key) == ["2026-12-18/p1"] && moved.change[0].lesson.start == at(18, 10, 30), "a class whose bell moved is moved", moved.change)
    let removed = Set(there.filter { moved.remove.contains($0.id) }.map(\.mark.key))
    check(removed == ["2026-12-21/day", "2026-12-21/p2", "2026-12-24/off", "2026-12-25/off", "2026-12-28/off"], "what's no longer on is taken out, days that are over aren't", removed)
    check(moved.add.contains { $0.key == "2026-12-21/off" && $0.title == "No school" }, "the new day off goes in")

    let less = there.filter { $0.mark.key != "2026-12-18/p2" }
    check(CalendarPlan.make(want, found: less, state: again.state, home: owner + ".1", calendar: cal).add.isEmpty, "an event the user deleted isn't put back")
    let twice = there + [found(want.lessons[1])]
    let deduped = CalendarPlan.make(want, found: twice, state: none, home: owner + ".1", calendar: cal), backwards = CalendarPlan.make(want, found: twice.reversed(), state: none, home: owner + ".1", calendar: cal)
    check(deduped.remove.count == 1 && deduped.remove == backwards.remove, "of two copies every device removes the same one")
    let guessing = snapshot { $0["schedule"] = ["today": day("2026-12-18", nil, [art, bio])]; $0["grades"] = ["classes": [["class": "Art", "guessing": true]]] }
    check(CalendarPlan.make(AppleLessonWants(guessing, calendar: cal)!, found: [], state: none, home: "h", calendar: cal).add.map(\.title) == ["Biology"], "nor a class whose grade is hidden")
    check(AppleLessonWants(snapshot(), calendar: cal) == nil, "no schedule in the sync decides nothing")
    let spring = snapshot { $0["schedule"] = ["today": day("2027-03-14", nil, [art])] }
    let clock = cal.dateComponents([.hour, .minute], from: AppleLessonWants(spring, calendar: cal)!.lessons[0].start)
    check(clock.hour == 8 && clock.minute == 30, "8:30 is 8:30 on the day the clocks change")
}

@main struct Driver { static func main() { marks(); homes(); reminders(); gone(); ticks(); deleted(); twoDevices(); held(); calendar(); print("END") } }
