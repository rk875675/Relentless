import WidgetKit
import SwiftUI

private enum W {
    static let bg = Color(red: 26 / 255, green: 26 / 255, blue: 27 / 255)
    static let text = Color(red: 242 / 255, green: 242 / 255, blue: 247 / 255)
    static let muted = Color(red: 154 / 255, green: 154 / 255, blue: 154 / 255)
    static let accent = Color(red: 155 / 255, green: 130 / 255, blue: 212 / 255)
    static let bar = Color(red: 112 / 255, green: 89 / 255, blue: 184 / 255)
    static let track = Color(red: 44 / 255, green: 44 / 255, blue: 46 / 255)
    static let ok = Color(red: 74 / 255, green: 222 / 255, blue: 128 / 255)
    static let bad = Color(red: 239 / 255, green: 68 / 255, blue: 68 / 255)
    static let flame = Color(red: 245 / 255, green: 158 / 255, blue: 11 / 255)
    static let mind = Color(red: 96 / 255, green: 165 / 255, blue: 250 / 255)
    static let accept = Color(red: 240 / 255, green: 232 / 255, blue: 208 / 255)
    static let commit = Color(red: 212 / 255, green: 175 / 255, blue: 55 / 255)
    static let appGroup = "group.com.relentlessmentaltoughness.relentless"
    static let storageKey = "relentless.widget"
}

private struct Payload: Codable {
    var kind: String
    var packTitle: String
    var programDay: Int?
    var programTotal: Int?
    var lessonTitle: String
    var completedToday: Bool
    var programComplete: Bool
    var hasPack: Bool
    var streak: Int
    var streakLost: Bool
    var mind: Int
    var accept: Int
    var commit: Int
    var goalDays: Int?
    var localDate: String
    // Road mode fields. All optional so snapshots without them still decode.
    var mode: String?
    var roadDay: Int?
    var roadLessonTitle: String?
    var roadTodayDone: Bool?
    var rScore: Int?
    var nextMeetDays: Int?
    var nextMeetName: String?
    var nextMeetKind: String?

    enum CodingKeys: String, CodingKey {
        case kind
        case packTitle
        case programDay
        case programTotal
        case lessonTitle
        case completedToday
        case programComplete
        case hasPack
        case streak
        case streakLost
        case mind
        case accept
        case commit
        case goalDays
        case localDate
        case mode
        case roadDay = "road_day"
        case roadLessonTitle = "road_lesson_title"
        case roadTodayDone = "road_today_done"
        case rScore = "r_score"
        case nextMeetDays = "next_meet_days"
        case nextMeetName = "next_meet_name"
        case nextMeetKind = "next_meet_kind"
    }

    static let empty = Payload(
        kind: "empty",
        packTitle: "",
        programDay: nil,
        programTotal: nil,
        lessonTitle: "",
        completedToday: false,
        programComplete: false,
        hasPack: false,
        streak: 0,
        streakLost: false,
        mind: 0,
        accept: 0,
        commit: 0,
        goalDays: nil,
        localDate: ""
    )

    func forDisplay(on date: Date) -> Payload {
        var copy = self
        if copy.completedToday && copy.localDate != Self.localYmd(date) {
            copy.completedToday = false
        }
        if copy.roadTodayDone == true && copy.localDate != Self.localYmd(date) {
            copy.roadTodayDone = false
        }
        return copy
    }

    private static func localYmd(_ date: Date) -> String {
        let parts = Calendar.current.dateComponents([.year, .month, .day], from: date)
        let year = parts.year ?? 0
        let month = parts.month ?? 0
        let day = parts.day ?? 0
        return String(format: "%04d-%02d-%02d", year, month, day)
    }
}

private struct WidgetEntry: TimelineEntry {
    let date: Date
    let payload: Payload
}

private struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> WidgetEntry {
        WidgetEntry(date: Date(), payload: .empty)
    }

    func getSnapshot(in context: Context, completion: @escaping (WidgetEntry) -> Void) {
        let now = Date()
        completion(WidgetEntry(date: now, payload: load().forDisplay(on: now)))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<WidgetEntry>) -> Void) {
        let now = Date()
        let entry = WidgetEntry(date: now, payload: load().forDisplay(on: now))
        let next = Calendar.current.nextDate(
            after: now,
            matching: DateComponents(hour: 0, minute: 5),
            matchingPolicy: .nextTime
        ) ?? now.addingTimeInterval(60 * 60)
        completion(Timeline(entries: [entry], policy: .after(next)))
    }

    private func load() -> Payload {
        guard
            let raw = UserDefaults(suiteName: W.appGroup)?.string(forKey: W.storageKey),
            let data = raw.data(using: .utf8),
            let payload = try? JSONDecoder().decode(Payload.self, from: data)
        else {
            return .empty
        }
        return payload
    }
}

private struct ScoreRing: View {
    var value: Int
    var color: Color
    var label: String
    var diameter: CGFloat

    var body: some View {
        VStack(spacing: 1) {
            ZStack {
                Circle()
                    .stroke(W.track, lineWidth: diameter > 32 ? 3.4 : 2.4)
                Circle()
                    .trim(from: 0, to: CGFloat(min(max(value, 0), 100)) / 100)
                    .stroke(color, style: StrokeStyle(lineWidth: diameter > 32 ? 3.4 : 2.4, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Text("\(value)")
                    .font(.system(size: diameter > 32 ? 11 : 8, weight: .bold))
                    .foregroundStyle(W.text)
                    .minimumScaleFactor(0.6)
            }
            .frame(width: diameter, height: diameter)
            Text(label)
                .font(.system(size: diameter > 32 ? 11 : 9, weight: .semibold))
                .foregroundStyle(W.muted)
        }
    }
}

private struct RingRow: View {
    var payload: Payload
    var diameter: CGFloat

    var body: some View {
        HStack(spacing: diameter > 32 ? 0 : 8) {
            ScoreRing(value: payload.mind, color: W.mind, label: "M", diameter: diameter)
            if diameter > 32 { Spacer(minLength: 0) }
            ScoreRing(value: payload.accept, color: W.accept, label: "A", diameter: diameter)
            if diameter > 32 { Spacer(minLength: 0) }
            ScoreRing(value: payload.commit, color: W.commit, label: "C", diameter: diameter)
        }
    }
}

private struct StreakMark: View {
    var payload: Payload
    var size: CGFloat

    private var tint: Color { payload.streakLost ? W.bad : W.text }
    private var flameTint: Color { payload.streakLost ? W.bad : W.flame }

    var body: some View {
        HStack(spacing: 5) {
            Text("\(payload.streak)")
                .font(.system(size: size, weight: .bold))
                .foregroundStyle(tint)
                .minimumScaleFactor(0.7)
            Image(systemName: "flame.fill")
                .font(.system(size: size * 0.62))
                .foregroundStyle(flameTint)
            Text("day streak")
                .font(.system(size: 12, weight: .regular))
                .foregroundStyle(W.muted)
                .lineLimit(1)
        }
    }
}

private struct BrandFill: View {
    var wide: Bool

    var body: some View {
        if wide {
            HStack(spacing: 0) {
                Image("Mark")
                    .resizable()
                    .scaledToFill()
                    .frame(width: 158, height: 158)
                    .clipped()
                Text("RELENTLESS")
                    .font(.system(size: 15, weight: .bold))
                    .tracking(2.4)
                    .foregroundStyle(W.text)
                    .frame(maxWidth: .infinity)
            }
        } else {
            ZStack(alignment: .bottom) {
                Image("Mark")
                    .resizable()
                    .scaledToFill()
                LinearGradient(
                    colors: [.clear, .black.opacity(0.72)],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: 54)
                .frame(maxHeight: .infinity, alignment: .bottom)
                Text("RELENTLESS")
                    .font(.system(size: 9, weight: .bold))
                    .tracking(1.4)
                    .foregroundStyle(W.text)
                    .padding(.bottom, 12)
            }
        }
    }
}

private struct LapsedCard: View {
    var wide: Bool

    var body: some View {
        if wide {
            HStack(spacing: 14) {
                Image("Mark")
                    .resizable()
                    .scaledToFill()
                    .frame(width: 72, height: 72)
                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                VStack(alignment: .leading, spacing: 4) {
                    Text("RELENTLESS")
                        .font(.system(size: 11, weight: .bold))
                        .tracking(2)
                        .foregroundStyle(W.muted)
                    Text("Come back when you're ready.")
                        .font(.system(size: 18, weight: .bold))
                        .foregroundStyle(W.text)
                        .lineLimit(2)
                        .minimumScaleFactor(0.8)
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16)
        } else {
            VStack(alignment: .leading, spacing: 8) {
                Image("Mark")
                    .resizable()
                    .scaledToFill()
                    .frame(width: 28, height: 28)
                    .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
                Text("RELENTLESS")
                    .font(.system(size: 9, weight: .bold))
                    .tracking(1.6)
                    .foregroundStyle(W.muted)
                Text("Come back when you're ready.")
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(W.text)
                    .lineLimit(3)
                    .minimumScaleFactor(0.75)
                Spacer(minLength: 0)
            }
            .padding(14)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
    }
}

private struct SmallReady: View {
    var payload: Payload

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top) {
                Text("\(payload.streak)")
                    .font(.system(size: 38, weight: .bold))
                    .foregroundStyle(payload.streakLost ? W.bad : W.text)
                    .minimumScaleFactor(0.6)
                Spacer(minLength: 0)
                Image(systemName: "flame.fill")
                    .font(.system(size: 16))
                    .foregroundStyle(payload.streakLost ? W.bad : W.flame)
                    .padding(.top, 6)
            }
            HStack {
                Text("day streak")
                    .font(.system(size: 12))
                    .foregroundStyle(W.muted)
                Spacer(minLength: 0)
                if payload.programComplete || payload.completedToday {
                    Text("Complete")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(W.ok)
                } else if payload.hasPack {
                    Text("Today")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(W.accent)
                }
            }
            .padding(.top, 2)
            Spacer(minLength: 4)
            RingRow(payload: payload, diameter: 42)
        }
        .padding(.horizontal, 12)
        .padding(.top, 12)
        .padding(.bottom, 10)
    }
}

private struct MediumReady: View {
    var payload: Payload

    private var fraction: CGFloat {
        let total = payload.programTotal ?? 0
        let day = payload.programDay ?? 0
        guard total > 0 else { return 0 }
        return CGFloat(min(max(day, 0), total)) / CGFloat(total)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if payload.hasPack {
                HStack(alignment: .firstTextBaseline) {
                    Text(payload.packTitle.isEmpty ? "Pack" : payload.packTitle)
                        .font(.system(size: 11, weight: .bold))
                        .foregroundStyle(W.muted)
                        .lineLimit(1)
                    Spacer(minLength: 8)
                    if let days = payload.goalDays {
                        HStack(spacing: 3) {
                            Image(systemName: "scope")
                                .font(.system(size: 11, weight: .bold))
                            Text("\(days)d")
                                .font(.system(size: 12, weight: .bold))
                        }
                        .foregroundStyle(W.accent)
                    }
                }
                HStack(alignment: .firstTextBaseline) {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text("Day \(payload.programDay ?? 0)")
                            .font(.system(size: 22, weight: .bold))
                            .foregroundStyle(W.text)
                        if let total = payload.programTotal, total > 0 {
                            Text("of \(total)")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(W.muted)
                        }
                    }
                    Spacer(minLength: 8)
                    if payload.programComplete || payload.completedToday {
                        Text("Complete")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(W.ok)
                    } else {
                        Text("Today")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(W.accent)
                    }
                }
                .padding(.top, 2)
                Color.clear
                    .frame(height: 4)
                    .overlay {
                        GeometryReader { geo in
                            ZStack(alignment: .leading) {
                                Capsule().fill(W.track)
                                Capsule()
                                    .fill(W.bar)
                                    .frame(width: max(geo.size.width * fraction, 4))
                            }
                        }
                    }
                    .padding(.top, 7)
                Text(payload.programComplete ? "Choose another pack" : payload.lessonTitle)
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(payload.programComplete ? W.accent : W.text)
                    .lineLimit(1)
                    .padding(.top, 7)
            } else {
                HStack {
                    Spacer(minLength: 0)
                    if let days = payload.goalDays {
                        HStack(spacing: 3) {
                            Image(systemName: "scope")
                                .font(.system(size: 11, weight: .bold))
                            Text("\(days)d")
                                .font(.system(size: 12, weight: .bold))
                        }
                        .foregroundStyle(W.accent)
                    }
                }
                Spacer(minLength: 0)
                Text("Start a pack")
                    .font(.system(size: 22, weight: .bold))
                    .foregroundStyle(W.text)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Spacer(minLength: 0)
            }
            Spacer(minLength: 0)
            HStack(alignment: .center) {
                StreakMark(payload: payload, size: 22)
                Spacer(minLength: 8)
                RingRow(payload: payload, diameter: 26)
            }
            .padding(.top, 7)
            .overlay(alignment: .top) {
                if payload.hasPack {
                    Rectangle()
                        .fill(Color.white.opacity(0.08))
                        .frame(height: 1)
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 11)
        .padding(.bottom, 9)
    }
}

private struct LockReady: View {
    var payload: Payload

    var body: some View {
        VStack(spacing: 0) {
            Image(systemName: "flame.fill")
                .font(.system(size: 12))
                .foregroundStyle(payload.streakLost ? W.bad : W.flame)
            Text("\(payload.streak)")
                .font(.system(size: 20, weight: .bold))
                .foregroundStyle(payload.streakLost ? W.bad : W.text)
                .minimumScaleFactor(0.6)
        }
    }
}

private struct RoadLessonLine: View {
    var payload: Payload
    var size: CGFloat

    private var isDone: Bool {
        return payload.roadTodayDone ?? payload.completedToday
    }

    private var title: String {
        let raw: String = payload.roadLessonTitle ?? payload.lessonTitle
        return raw.isEmpty ? "[Free day]" : raw
    }

    var body: some View {
        if isDone {
            Text("You're good for today")
                .font(.system(size: size, weight: .semibold))
                .foregroundStyle(W.ok)
                .lineLimit(2)
                .minimumScaleFactor(0.8)
        } else {
            Text(title)
                .font(.system(size: size, weight: .bold))
                .foregroundStyle(W.text)
                .lineLimit(3)
                .minimumScaleFactor(0.8)
        }
    }
}

private struct RoadSmallReady: View {
    var payload: Payload

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 6) {
                Text("Day \(payload.roadDay ?? 0)")
                    .font(.system(size: 24, weight: .bold))
                    .foregroundStyle(W.text)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Spacer(minLength: 0)
                ScoreRing(value: payload.rScore ?? 0, color: W.accent, label: "R", diameter: 42)
            }
            RoadLessonLine(payload: payload, size: 13)
                .padding(.top, 4)
            Spacer(minLength: 4)
            StreakMark(payload: payload, size: 18)
        }
        .padding(.horizontal, 12)
        .padding(.top, 12)
        .padding(.bottom, 10)
    }
}

private struct RoadMediumReady: View {
    var payload: Payload

    private var meetText: String? {
        guard let days = payload.nextMeetDays, days >= 0 else { return nil }
        let fallback: String = payload.nextMeetKind == "time_trial" ? "Time trial" : "Meet"
        let raw: String = payload.nextMeetName ?? ""
        let name: String = raw.isEmpty ? fallback : raw
        return "\(days)d · \(name)"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Day \(payload.roadDay ?? 0)")
                        .font(.system(size: 22, weight: .bold))
                        .foregroundStyle(W.text)
                        .lineLimit(1)
                    RoadLessonLine(payload: payload, size: 13)
                }
                Spacer(minLength: 8)
                ScoreRing(value: payload.rScore ?? 0, color: W.accent, label: "R", diameter: 52)
            }
            Spacer(minLength: 0)
            HStack(alignment: .center) {
                StreakMark(payload: payload, size: 22)
                Spacer(minLength: 8)
                if let meet = meetText {
                    HStack(spacing: 4) {
                        Image(systemName: "flag.fill")
                            .font(.system(size: 11, weight: .bold))
                        Text(meet)
                            .font(.system(size: 12, weight: .bold))
                            .lineLimit(1)
                    }
                    .foregroundStyle(W.commit)
                }
            }
            .padding(.top, 7)
            .overlay(alignment: .top) {
                Rectangle()
                    .fill(Color.white.opacity(0.08))
                    .frame(height: 1)
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 11)
        .padding(.bottom, 9)
    }
}

private struct RoadLockReady: View {
    var payload: Payload

    var body: some View {
        ScoreRing(value: payload.rScore ?? 0, color: W.accent, label: "R", diameter: 44)
    }
}

private struct WidgetFace: View {
    var entry: WidgetEntry
    @Environment(\.widgetFamily) private var family

    private var payload: Payload { entry.payload.forDisplay(on: entry.date) }

    private var isRoad: Bool {
        return payload.kind == "ready" && payload.mode == "road"
    }

    var body: some View {
        face
            .containerBackground(W.bg, for: .widget)
            .widgetURL(destination)
    }

    @ViewBuilder
    private var face: some View {
        switch family {
        case .accessoryCircular:
            if isRoad {
                RoadLockReady(payload: payload)
            } else if payload.kind == "ready" {
                LockReady(payload: payload)
            } else {
                Image("Mark")
                    .resizable()
                    .scaledToFill()
            }
        case .systemMedium:
            if payload.kind == "lapsed" {
                LapsedCard(wide: true)
            } else if isRoad {
                RoadMediumReady(payload: payload)
            } else if payload.kind == "ready" {
                MediumReady(payload: payload)
            } else {
                BrandFill(wide: true)
            }
        default:
            if payload.kind == "lapsed" {
                LapsedCard(wide: false)
            } else if isRoad {
                RoadSmallReady(payload: payload)
            } else if payload.kind == "ready" {
                SmallReady(payload: payload)
            } else {
                BrandFill(wide: false)
            }
        }
    }

    private var destination: URL {
        if payload.kind == "ready" && !isRoad && (payload.programComplete || !payload.hasPack) {
            return URL(string: "relentless://programs")!
        }
        return URL(string: "relentless://")!
    }
}

struct RelentlessWidget: Widget {
    let kind = "RelentlessWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: Provider()) { entry in
            WidgetFace(entry: entry)
        }
        .configurationDisplayName("Relentless")
        .description("Your pack, streak, and rings.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular])
        .contentMarginsDisabled()
    }
}

@main
struct RelentlessWidgetBundle: WidgetBundle {
    var body: some Widget {
        RelentlessWidget()
    }
}
