import qs.services
import qs.modules.common
import qs.modules.common.widgets
import QtQuick
import QtQuick.Layouts

// Connection at a glance, in one icon: link type and signal, with a lock on it
// while Proton VPN is up. Next to it, the live speed while something is really transferring. Red = no internet.
MouseArea {
    id: root
    implicitWidth: Math.max(28, row.implicitWidth + 10)
    implicitHeight: Appearance.sizes.barHeight

    hoverEnabled: !Config.options.bar.tooltips.clickToShow
    acceptedButtons: Qt.LeftButton

    readonly property string problem: {
        if (!Network.ethernet && Network.wifiStatus === "connecting") return "";
        if (Network.connectivity === "portal") return "Sign-in needed";
        if (Network.connectivity === "limited") return "No internet";
        if (Network.connectivity === "none") return "Offline";
        return "";
    }
    readonly property string icon: problem ? (Network.connectivity === "none" ? Network.materialSymbol : "cloud_off") : Network.materialSymbol

    readonly property bool vpn: Network.vpnServer !== "" && !problem
    readonly property var lockedIcons: ({
        "signal_wifi_4_bar": "network_wifi_locked",
        "network_wifi_3_bar": "network_wifi_3_bar_locked",
        "network_wifi_2_bar": "network_wifi_2_bar_locked",
        "network_wifi_1_bar": "network_wifi_1_bar_locked",
        "signal_wifi_0_bar": "network_wifi_1_bar_locked"
    })

    function formatSpeed(kbps) {
        return kbps >= 1000 ? `${(kbps / 1024).toFixed(1)} MB/s` : `${Math.round(kbps)} KB/s`;
    }

    RowLayout {
        id: row
        anchors.centerIn: parent
        spacing: 3

        MaterialSymbol {
            text: (root.vpn && root.lockedIcons[root.icon]) || root.icon
            iconSize: Appearance.font.pixelSize.larger
            color: root.problem ? "#ff5555" : "#ffffff"

            // the font has no locked cable icon, so add the lock here
            Rectangle {
                visible: root.vpn && !root.lockedIcons[root.icon]
                anchors {
                    right: parent.right
                    bottom: parent.bottom
                    rightMargin: -4
                    bottomMargin: 1
                }
                width: 10
                height: 10
                radius: 5
                color: Appearance.colors.colLayer0
                MaterialSymbol {
                    anchors.centerIn: parent
                    text: "lock"
                    fill: 1
                    iconSize: 10
                    color: "#ffffff"
                }
            }
        }
        StyledText {
            id: speedText
            visible: ResourceUsage.networkActive && !root.problem
            // fixed width, so the bar doesn't shuffle as digits change
            Layout.preferredWidth: speedMetrics.width
            horizontalAlignment: Text.AlignRight
            font.pixelSize: Appearance.font.pixelSize.smaller
            color: "#8a8a8a"
            text: (ResourceUsage.networkUploading ? "↑" : "↓") + root.formatSpeed(ResourceUsage.networkPeakSpeed)
        }
    }

    TextMetrics {
        id: speedMetrics
        font: speedText.font
        text: "↓88.8 MB/s"
    }

    NetworkPopup {
        hoverTarget: root
        net: root
    }
}
