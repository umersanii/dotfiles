import qs.services
import qs.modules.common
import qs.modules.common.widgets
import QtQuick
import QtQuick.Layouts

// Connection at a glance: link type, a shield while Proton VPN is up, and the
// live speed while something is really transferring. Red = no internet.
MouseArea {
    id: root
    implicitWidth: row.implicitWidth + 10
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

    // shown from 100 KB/s, kept until traffic has been quiet for a while
    readonly property real down: ResourceUsage.networkDownloadSpeed
    readonly property real up: ResourceUsage.networkUploadSpeed
    readonly property bool busy: Math.max(down, up) >= 100
    property bool showSpeed: false
    onBusyChanged: if (busy) showSpeed = true

    function formatSpeed(kbps) {
        return kbps >= 1000 ? `${(kbps / 1024).toFixed(1)} MB/s` : `${Math.round(kbps)} KB/s`;
    }

    Timer {
        interval: 6000
        running: root.showSpeed && !root.busy
        onTriggered: root.showSpeed = false
    }

    RowLayout {
        id: row
        anchors.centerIn: parent
        spacing: 3

        MaterialSymbol {
            text: root.icon
            iconSize: Appearance.font.pixelSize.larger
            color: root.problem ? "#ff5555" : "#ffffff"
        }
        MaterialSymbol {
            visible: Network.vpnServer !== ""
            text: "shield_lock"
            iconSize: Appearance.font.pixelSize.normal
            color: "#8a8a8a"
        }
        StyledText {
            id: speedText
            visible: root.showSpeed && !root.problem
            // fixed width, so the bar doesn't shuffle as digits change
            Layout.preferredWidth: speedMetrics.width
            horizontalAlignment: Text.AlignRight
            font.pixelSize: Appearance.font.pixelSize.smaller
            color: "#8a8a8a"
            text: (root.up > root.down ? "↑" : "↓") + root.formatSpeed(Math.max(root.down, root.up))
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
