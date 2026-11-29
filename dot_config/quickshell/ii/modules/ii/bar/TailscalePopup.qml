pragma ComponentBehavior: Bound

import qs.modules.common
import qs.modules.common.widgets
import QtQuick
import QtQuick.Layouts
import Quickshell

StyledPopup {
    id: root
    property var ts

    // ip of the row just copied; that row shows "Copied" for a moment
    property string copiedIp: ""
    // held in a property: StyledPopup's default slot is the single content item
    property Timer copiedReset: Timer {
        interval: 1200
        onTriggered: root.copiedIp = ""
    }
    function copy(ip) {
        Quickshell.clipboardText = ip;
        copiedIp = ip;
        copiedReset.restart();
    }

    ColumnLayout {
        anchors.centerIn: parent
        spacing: 4

        StyledPopupHeaderRow {
            icon: "vpn_lock"
            label: "Tailscale"
        }

        StyledPopupValueRow {
            icon: "power_settings_new"
            label: "Status:"
            value: root.ts.running ? "Connected" : "Disconnected"
            valueColor: root.ts.running ? "#ffffff" : "#8a8a8a"
        }
        TailscaleDeviceRow {
            visible: root.ts.hostName !== ""
            icon: "computer"
            name: root.ts.hostName
            ip: root.ts.selfIp
            bold: true
            copied: root.copiedIp !== "" && root.copiedIp === ip
            onClicked: root.copy(ip)
        }
        StyledPopupValueRow {
            visible: root.ts.tailnet !== ""
            icon: "lan"
            label: "Tailnet:"
            value: root.ts.tailnet
        }
        StyledPopupValueRow {
            icon: "alt_route"
            label: "Exit node:"
            value: root.ts.exitNode !== "" ? root.ts.exitNode : "None"
        }

        Rectangle {
            Layout.fillWidth: true
            implicitHeight: 1
            color: Appearance.colors.colOutlineVariant
            Layout.topMargin: 2
            Layout.bottomMargin: 2
        }

        StyledText {
            text: `Devices · ${root.ts.onlineCount}/${root.ts.peers.length} online`
            color: Appearance.colors.colOnSurfaceVariant
            font.pixelSize: Appearance.font.pixelSize.small
        }

        Repeater {
            model: root.ts.peers
            delegate: TailscaleDeviceRow {
                required property var modelData
                copied: root.copiedIp !== "" && root.copiedIp === ip
                onClicked: root.copy(ip)
                icon: modelData.os === "android" || modelData.os === "iOS" ? "smartphone" : "computer"
                name: modelData.name
                ip: modelData.ip
                online: modelData.online
                bold: modelData.online
            }
        }
    }
}
