/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: "widget",
  name: "RelentlessWidget",
  displayName: "Relentless",
  bundleIdentifier: ".widget",
  deploymentTarget: "17.0",
  frameworks: ["SwiftUI", "WidgetKit"],
  entitlements: {
    "com.apple.security.application-groups":
      config.ios?.entitlements?.["com.apple.security.application-groups"] ?? [
        "group.com.relentlessmentaltoughness.relentless",
      ],
  },
  colors: {
    $accent: "#7059B8",
    $widgetBackground: "#1A1A1B",
  },
  images: {
    Mark: "../../assets/images/relentless-mark.png",
  },
});
