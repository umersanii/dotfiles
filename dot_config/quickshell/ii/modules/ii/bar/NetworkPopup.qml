pragma ComponentBehavior: Bound

import qs.services
import qs.modules.common
import qs.modules.common.widgets
import QtQuick
import QtQuick.Layouts
import Quickshell
import Quickshell.Io

StyledPopup {
    id: root
    property var net

    // facts from scripts/network/details.sh, refreshed while the popup is open
    property var facts: ({})
    readonly property bool cable: Network.ethernet

    function latency(key) {
        if (facts[key] === undefined) return "…";
        return facts[key] === "" ? "No reply" : `${Math.round(Number(facts[key]))} ms`;
    }

    property Timer poll: Timer {
        interval: 3000
        running: root.active
        repeat: true
        triggeredOnStart: true
        onTriggered: root.detailsProc.running = true
    }
    property Process detailsProc: Process {
        command: [Quickshell.shellPath("scripts/network/details.sh")]
        stdout: StdioCollector {
            onStreamFinished: {
                const f = {};
                for (const line of text.trim().split("\n")) {
                    const i = line.indexOf("=");
                    if (i > 0) f[line.slice(0, i)] = line.slice(i + 1);
                }
                root.facts = f;
            }
        }
    }

    ColumnLayout {
        anchors.centerIn: parent
        spacing: 4

        StyledPopupHeaderRow {
            icon: root.net.icon
            label: root.net.problem || (root.cable ? "Cable" : (root.facts.ssid || "Wi-Fi"))
        }

        StyledPopupValueRow {
            visible: root.cable && Number(root.facts.linkspeed) > 0
            icon: "cable"
            label: "Link:"
            value: `${root.facts.linkspeed} Mbit/s`
        }
        StyledPopupValueRow {
            visible: !!root.facts.ssid
            icon: "wifi"
            label: root.cable ? "Wi-Fi also on:" : "Signal:"
            value: root.cable ? `${root.facts.ssid}, ${root.facts.signal}%` : `${root.facts.signal}%`
        }
        StyledPopupValueRow {
            icon: "shield_lock"
            label: "Proton VPN:"
            value: Network.vpnServer || "Off"
            valueColor: Network.vpnServer ? "#ffffff" : "#8a8a8a"
        }
        StyledPopupValueRow {
            icon: "swap_vert"
            label: "Speed:"
            value: `↓ ${root.net.formatSpeed(ResourceUsage.networkDownloadSpeed)}   ↑ ${root.net.formatSpeed(ResourceUsage.networkUploadSpeed)}`
        }
        StyledPopupValueRow {
            visible: !!root.facts.gateway
            icon: "router"
            label: "Router:"
            value: root.latency("router")
            valueColor: root.facts.router === "" ? "#ff5555" : Appearance.colors.colOnSurfaceVariant
        }
        StyledPopupValueRow {
            icon: "public"
            label: "Internet:"
            value: root.latency("internet")
            valueColor: root.facts.internet === "" ? "#ff5555" : Appearance.colors.colOnSurfaceVariant
        }
        StyledPopupValueRow {
            visible: !!root.facts.ip
            icon: "lan"
            label: "Local IP:"
            value: root.facts.ip ?? ""
        }
    }
}
