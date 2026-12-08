// 광고 성과 측정(메타 SDK). 앱을 설치하고 켠 사실만 보낸다 — 적은 내용·계정·광고 식별자는 보내지 않는다.
// 개인정보처리방침(2026-12-15 시행)에 맞춰 켠다:
//  · 시행일 뒤에 새로 깐 사람: 바로
//  · 그 전부터 쓰던 사람: 이 버전을 처음 켠 날(알림을 본 날)에서 7일 뒤, 그리고 시행일 뒤
//  · 메뉴 › 계정에서 끄면 보내지 않는다
// 메타 SDK가 빌드에 없으면(예전 테스트용 빌드) 아무 일도 하지 않는다.
import Foundation
#if canImport(FBSDKCoreKit)
import FBSDKCoreKit
#endif

enum DualAds {
    private static let offKey = "dp_ads_off"
    private static let seenKey = "dp_ads_seen"
    private static let testKey = "dp_ads_test"

    private static let effective: Date = {
        var c = DateComponents(); c.year = 2026; c.month = 12; c.day = 15
        c.timeZone = TimeZone(identifier: "Asia/Seoul")
        return Calendar(identifier: .gregorian).date(from: c) ?? Date.distantFuture
    }()

    static var available: Bool {
        #if canImport(FBSDKCoreKit)
        return Bundle.main.object(forInfoDictionaryKey: "FacebookAppID") != nil
        #else
        return false
        #endif
    }

    static var off: Bool {
        get { UserDefaults.standard.bool(forKey: offKey) }
        set { UserDefaults.standard.set(newValue, forKey: offKey) }
    }

    // 앱을 깐 날: 문서 폴더가 만들어진 날
    private static var installed: Date {
        let dir = NSSearchPathForDirectoriesInDomains(.documentDirectory, .userDomainMask, true).first ?? ""
        let a = try? FileManager.default.attributesOfItem(atPath: dir)
        return (a?[.creationDate] as? Date) ?? Date()
    }

    static var startsAt: Date {
        let d = UserDefaults.standard
        var seen = d.object(forKey: seenKey) as? Date
        if seen == nil { seen = Date(); d.set(seen, forKey: seenKey) }
        if installed >= effective { return installed }
        return max(effective, (seen ?? Date()).addingTimeInterval(7 * 86400))
    }

    // TestFlight로 깐 앱인지(상점에서 받은 앱은 영수증 이름이 다르다)
    static var testFlight: Bool { Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt" }

    // 「지금 보내기(테스트)」: TestFlight 빌드에서 이 기기 주인이 직접 켠 때만 시행일 전에도 보낸다. 기본은 끔
    static var testNow: Bool {
        get { testFlight && UserDefaults.standard.bool(forKey: testKey) }
        set { UserDefaults.standard.set(newValue, forKey: testKey) }
    }

    static var on: Bool { available && !off && (Date() >= startsAt || testNow) }

    static func apply() {
        #if canImport(FBSDKCoreKit)
        guard available else { return }
        let want = on
        Settings.shared.isAdvertiserIDCollectionEnabled = false
        Settings.shared.isAutoLogAppEventsEnabled = want
        if want { AppEvents.shared.activateApp() }
        #endif
    }

    static var state: [String: Any] {
        return ["available": available, "off": off, "on": on, "testFlight": testFlight, "test": testNow, "startsAt": ISO8601DateFormatter().string(from: startsAt)]
    }
}
