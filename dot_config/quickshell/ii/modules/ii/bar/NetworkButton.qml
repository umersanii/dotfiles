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

    function formatSpeed(kbps) {
        return kbps >= 1000 ? `${(kbps / 1024).toFixed(1)} MB/s` : `${Math.round(kbps)} KB/s`;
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
