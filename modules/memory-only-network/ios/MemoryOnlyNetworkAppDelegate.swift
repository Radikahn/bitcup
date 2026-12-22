import ExpoModulesCore

/// iOS saves replies to disk by default, together with the headers of the requests that fetched them.
/// Ours hold private source code and sign-in details, so the shared cache keeps nothing. React Query
/// caches in memory instead. Runs before anything can make a request.
public class MemoryOnlyNetworkAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    willFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    URLCache.shared = URLCache(memoryCapacity: 0, diskCapacity: 0)
    return true
  }
}
