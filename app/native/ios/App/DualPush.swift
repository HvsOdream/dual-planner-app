// 아이폰 알림(APNs) 기기 토큰: 비서가 앱 밖에서 적은 것을 서버가 폰으로 알릴 때 쓴다. 알림을 켠 사람만 웹(syncPush)이 부른다
import UIKit

enum DualPush {
    private static var waiting: [(Result<String, Error>) -> Void] = []

    static func token(_ done: @escaping (Result<String, Error>) -> Void) {
        DispatchQueue.main.async {
            waiting.append(done)
            UIApplication.shared.registerForRemoteNotifications()
        }
    }

    static func finish(_ r: Result<String, Error>) {
        DispatchQueue.main.async {
            let w = waiting; waiting = []
            w.forEach { $0(r) }
        }
    }
}

extension AppDelegate {
    @objc(application:didRegisterForRemoteNotificationsWithDeviceToken:)
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        DualPush.finish(.success(deviceToken.map { String(format: "%02x", $0) }.joined()))
    }

    @objc(application:didFailToRegisterForRemoteNotificationsWithError:)
    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        DualPush.finish(.failure(error))
    }
}
