set -eu
cd "$(mktemp -d)"
mkdir -p Ensayo.app
cat > main.swift <<'SWIFT'
import UIKit
class App: UIResponder,UIApplicationDelegate {
 func application(_ application:UIApplication,configurationForConnecting session:UISceneSession,options:UIScene.ConnectionOptions)->UISceneConfiguration {
  let config=UISceneConfiguration(name:nil,sessionRole:session.role)
  config.delegateClass=Scene.self
  return config
 }
}
class Scene:UIResponder, UIWindowSceneDelegate {
 var window:UIWindow?
 func scene(_ scene:UIScene,willConnectTo session:UISceneSession,options:UIScene.ConnectionOptions) {
  let w=UIWindow(windowScene:scene as! UIWindowScene)
  let vc=UIViewController()
  vc.view.backgroundColor = .systemBackground
  let b=UIButton(type:.system)
  b.frame=CGRect(x:40,y:160,width:240,height:60)
  b.isAccessibilityElement=true
  b.accessibilityTraits.insert(.button)
  b.setTitle("Ver saldo",for:.normal)
  b.accessibilityLabel="Ver saldo"
  b.addAction(UIAction{_ in b.setTitle("Saldo 5000",for:.normal); b.accessibilityLabel="Saldo 5000"},for:.touchUpInside)
  vc.view.addSubview(b)
  w.rootViewController=vc
  w.makeKeyAndVisible()
  self.window=w
  DispatchQueue.main.asyncAfter(deadline:.now()+1) {
    func check(_ pass:Bool,line:Int = #line) {
      if !pass {
        try! "Falló la línea \(line)".write(to:URL.documentsDirectory.appendingPathComponent("ok.txt"),atomically:true,encoding:.utf8)
        exit(1)
      }
    }
    check(b.isAccessibilityElement && b.accessibilityLabel=="Ver saldo" && b.accessibilityTraits.contains(.button))
    check(b.bounds.height>=44 && vc.view.bounds.contains(b.frame))
    let pt=CGPoint(x:b.frame.midX,y:b.frame.midY)
    check(vc.view.hitTest(pt,with:nil) === b)
    b.sendActions(for:.touchUpInside)
    check(b.currentTitle=="Saldo 5000" && b.accessibilityLabel==b.currentTitle)
    try! "OK".write(to:URL.documentsDirectory.appendingPathComponent("ok.txt"),atomically:true,encoding:.utf8)
  }

 }
}
UIApplicationMain(CommandLine.argc,CommandLine.unsafeArgv,nil,NSStringFromClass(App.self))
SWIFT
cat > Ensayo.app/Info.plist <<'PLIST'
<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>org.example.sdd45</string><key>CFBundleExecutable</key><string>Ensayo</string><key>CFBundleVersion</key><string>1</string><key>CFBundlePackageType</key><string>APPL</string><key>UIApplicationSceneManifest</key><dict><key>UIApplicationSupportsMultipleScenes</key><false/></dict><key>UILaunchScreen</key><dict/></dict></plist>
PLIST
xcrun --sdk iphonesimulator swiftc -target arm64-apple-ios17.0-simulator -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" main.swift -o Ensayo.app/Ensayo
codesign -s - Ensayo.app
device=$(xcrun simctl create SDD45 com.apple.CoreSimulator.SimDeviceType.iPhone-17)
echo "$device"
trap 'xcrun simctl shutdown "$device" || true; xcrun simctl delete "$device"' EXIT
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" Ensayo.app
xcrun simctl launch "$device" org.example.sdd45
dir=$(xcrun simctl get_app_container "$device" org.example.sdd45 data)
for i in {1..65}; do if test -f "$dir/Documents/ok.txt"; then break; fi; sleep 1; done
cat "$dir/Documents/ok.txt"
test "$(cat "$dir/Documents/ok.txt")" = OK
xcrun simctl io "$device" screenshot screen.png
sips -Z 380 screen.png --out preview.png
echo 'iOS OK'
