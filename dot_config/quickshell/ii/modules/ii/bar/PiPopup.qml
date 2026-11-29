pragma ComponentBehavior: Bound

import qs.modules.common
import qs.modules.common.widgets
import QtQuick
import QtQuick.Layouts

StyledPopup {
    id: root
    property var pi

    readonly property color white: "#ffffff"
    readonly property color grey: "#8a8a8a"
    readonly property color dark: "#262626"
    readonly property color red: "#ff5555"

    function bytes(b) {
        const gb = b / 1024 ** 3;
        return gb >= 10 ? `${Math.round(gb)} GB` : `${gb.toFixed(1)} GB`;
    }
    function compact(n) {
        return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`;
    }
    function duration(s) {
        const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
        return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
    }

    component SectionLabel: StyledText {
        Layout.topMargin: 4
        color: root.grey
        font.pixelSize: Appearance.font.pixelSize.smaller
        font.weight: Font.DemiBold
        font.capitalization: Font.AllUppercase
        font.letterSpacing: 0.6
    }

    component Divider: Rectangle {
        Layout.fillWidth: true
        implicitHeight: 1
        color: root.dark
        Layout.topMargin: 2
        Layout.bottomMargin: 2
    }

    // label · bar · value, the bar filling by brightness (never hue) until it crosses `alarm`
    component Meter: RowLayout {
        id: meter
        property string icon
        property string label
        property string value
        property real fraction: 0
        property real alarm: 0.9
        readonly property bool alarming: fraction >= alarm
        spacing: 8
        Layout.fillWidth: true

        MaterialSymbol {
            text: meter.icon
            iconSize: Appearance.font.pixelSize.large
            color: meter.alarming ? root.red : root.grey
        }
        StyledText {
            Layout.preferredWidth: 44
            text: meter.label
            color: root.grey
            font.pixelSize: Appearance.font.pixelSize.small
        }
        Rectangle {
            Layout.fillWidth: true
            Layout.minimumWidth: 120
            implicitHeight: 6
            radius: 3
            color: root.dark
            Rectangle {
                width: parent.width * Math.max(0, Math.min(1, meter.fraction))
                height: parent.height
                radius: parent.radius
                color: meter.alarming ? root.red : root.white
                Behavior on width { NumberAnimation { duration: 400; easing.type: Easing.OutCubic } }
            }
        }
        StyledText {
            Layout.preferredWidth: 100
            horizontalAlignment: Text.AlignRight
            text: meter.value
            color: meter.alarming ? root.red : root.white
            font.pixelSize: Appearance.font.pixelSize.small
            font.features: { "tnum": 1 }
        }
    }

    // a dot + name, white when fine, red when not
    component StatusItem: RowLayout {
        id: item
        property string name
        property bool ok: true
        property string detail: ""
        spacing: 6
        Layout.fillWidth: true

        Rectangle {
            implicitWidth: 6
            implicitHeight: 6
            radius: 3
            color: item.ok ? root.white : root.red
        }
        StyledText {
            Layout.fillWidth: true
            text: item.name
            elide: Text.ElideRight
            color: item.ok ? root.white : root.red
            font.pixelSize: Appearance.font.pixelSize.small
        }
        StyledText {
            visible: item.detail !== ""
            text: item.detail
            color: root.grey
            font.pixelSize: Appearance.font.pixelSize.smaller
            font.features: { "tnum": 1 }
        }
    }

    component Action: RippleButton {
        id: action
        property string iconName
        property string label
        implicitHeight: 32
        implicitWidth: actionRow.implicitWidth + 20
        buttonRadius: Appearance.rounding.full
        colBackground: root.dark
        colBackgroundHover: Appearance.colors.colLayer1Hover
        colRipple: Appearance.colors.colLayer1Active
        opacity: enabled ? 1 : 0.4

        contentItem: Item {
            RowLayout {
                id: actionRow
                anchors.centerIn: parent
                spacing: 6
                MaterialSymbol {
                    text: action.iconName
                    iconSize: Appearance.font.pixelSize.normal
                    color: root.white
                }
                StyledText {
                    text: action.label
                    color: root.white
                    font.pixelSize: Appearance.font.pixelSize.small
                }
            }
        }
    }

    ColumnLayout {
        anchors.centerIn: parent
        spacing: 4
        implicitWidth: 400

        // ── header ─────────────────────────────────────────────
        RowLayout {
            Layout.fillWidth: true
            StyledPopupHeaderRow {
                icon: "developer_board"
                label: "Raspberry Pi"
            }
            Item { Layout.fillWidth: true }
            StyledText {
                text: !root.pi.reachable ? (root.pi.loaded ? "Unreachable" : "Connecting…")
                    : root.pi.health ? `up ${root.duration(root.pi.health.uptime)}` : ""
                color: root.pi.reachable ? root.grey : root.red
                font.pixelSize: Appearance.font.pixelSize.small
            }
        }

        // ── problems ───────────────────────────────────────────
        Rectangle {
            visible: root.pi.hasProblem
            Layout.fillWidth: true
            Layout.topMargin: 4
            implicitHeight: problemCol.implicitHeight + 16
            radius: Appearance.rounding.small
            color: "transparent"
            border.width: 1
            border.color: root.red
            ColumnLayout {
                id: problemCol
                anchors.fill: parent
                anchors.margins: 8
                spacing: 2
                Repeater {
                    model: root.pi.problems
                    delegate: RowLayout {
                        id: problemRow
                        required property string modelData
                        spacing: 6
                        MaterialSymbol {
                            text: "error"
                            iconSize: Appearance.font.pixelSize.normal
                            color: root.red
                        }
                        StyledText {
                            text: problemRow.modelData
                            color: root.red
                            font.pixelSize: Appearance.font.pixelSize.small
                        }
                    }
                }
            }
        }

        // ── health ─────────────────────────────────────────────
        ColumnLayout {
            visible: root.pi.reachable && root.pi.health !== null
            Layout.fillWidth: true
            spacing: 6
            SectionLabel { text: "Health" }

            Meter {
                icon: "thermostat"
                label: "Temp"
                fraction: (root.pi.health?.temp ?? 0) / 85
                alarm: 80 / 85
                value: `${(root.pi.health?.temp ?? 0).toFixed(1)}°C`
            }
            Meter {
                icon: "speed"
                label: "Load"
                fraction: (root.pi.health?.load[0] ?? 0) / (root.pi.health?.cpus ?? 4)
                alarm: 1
                value: (root.pi.health?.load ?? []).map(l => l.toFixed(2)).join(" ")
            }
            Meter {
                icon: "memory"
                label: "RAM"
                fraction: (root.pi.health?.memUsed ?? 0) / (root.pi.health?.memTotal ?? 1)
                value: `${root.bytes(root.pi.health?.memUsed ?? 0)} / ${root.bytes(root.pi.health?.memTotal ?? 0)}`
            }
            Meter {
                icon: "sd_card"
                label: "Disk"
                fraction: (root.pi.health?.diskUsed ?? 0) / (root.pi.health?.diskTotal ?? 1)
                value: `${root.bytes(root.pi.health?.diskUsed ?? 0)} / ${root.bytes(root.pi.health?.diskTotal ?? 0)}`
            }
            // past power trouble is worth knowing but isn't an emergency: grey, not red
            RowLayout {
                visible: (root.pi.health?.underVoltageSinceBoot || root.pi.health?.throttledSinceBoot) ?? false
                spacing: 8
                MaterialSymbol {
                    text: "bolt"
                    iconSize: Appearance.font.pixelSize.large
                    color: root.grey
                }
                StyledText {
                    text: [
                        root.pi.health?.underVoltageSinceBoot ? "Under-voltage" : "",
                        root.pi.health?.throttledSinceBoot ? "throttling" : ""
                    ].filter(s => s).join(" & ") + " seen since boot · check the PSU"
                    color: root.grey
                    font.pixelSize: Appearance.font.pixelSize.small
                }
            }
            RowLayout {
                spacing: 8
                readonly property bool stale: root.pi.backupAgeDays >= 10
                MaterialSymbol {
                    text: "backup"
                    iconSize: Appearance.font.pixelSize.large
                    color: parent.stale ? root.red : root.grey
                }
                StyledText {
                    text: root.pi.backupAgeDays < 0 ? "No image backup yet"
                        : `Image backup · ${root.pi.backupAgeDays < 1 ? "today" : Math.floor(root.pi.backupAgeDays) + "d ago"}`
                    color: parent.stale ? root.red : root.grey
                    font.pixelSize: Appearance.font.pixelSize.small
                }
            }
        }

        // ── pi-hole ────────────────────────────────────────────
        ColumnLayout {
            visible: root.pi.reachable && root.pi.pihole !== null
            Layout.fillWidth: true
            spacing: 4
            Divider {}
            SectionLabel { text: "Pi-hole" }
            RowLayout {
                Layout.fillWidth: true
                spacing: 16
                Repeater {
                    model: [
                        { v: root.compact(root.pi.pihole?.total ?? 0), k: "queries" },
                        { v: root.compact(root.pi.pihole?.blocked ?? 0), k: "blocked" },
                        { v: `${root.pi.pihole?.percent ?? 0}%`, k: "ratio" },
                        { v: `${root.pi.pihole?.clients ?? "–"}`, k: "clients" }
                    ]
                    delegate: ColumnLayout {
                        id: stat
                        required property var modelData
                        spacing: 0
                        StyledText {
                            text: stat.modelData.v
                            color: root.white
                            font.pixelSize: Appearance.font.pixelSize.larger
                            font.weight: Font.DemiBold
                            font.features: { "tnum": 1 }
                        }
                        StyledText {
                            text: stat.modelData.k
                            color: root.grey
                            font.pixelSize: Appearance.font.pixelSize.smaller
                        }
                    }
                }
                Item { Layout.fillWidth: true }
                StyledText {
                    Layout.alignment: Qt.AlignVCenter
                    // blocking off is a deliberate state, not an error: say it plainly in white
                    text: root.pi.pihole?.blocking ? "Blocking" : "Paused"
                    color: root.pi.pihole?.blocking ? root.grey : root.white
                    font.pixelSize: Appearance.font.pixelSize.small
                    font.weight: root.pi.pihole?.blocking ? Font.Normal : Font.DemiBold
                }
            }
        }

        // ── monitors + services ───────────────────────────────
        ColumnLayout {
            visible: root.pi.reachable
            Layout.fillWidth: true
            spacing: 4
            Divider {}
            RowLayout {
                Layout.fillWidth: true
                spacing: 20

                ColumnLayout {
                    Layout.alignment: Qt.AlignTop
                    Layout.fillWidth: true
                    Layout.preferredWidth: 1
                    spacing: 3
                    SectionLabel { text: "Uptime Kuma" }
                    Repeater {
                        model: root.pi.monitors
                        delegate: StatusItem {
                            required property var modelData
                            name: modelData.name
                            ok: modelData.up
                            detail: modelData.ping !== null ? `${modelData.ping} ms` : ""
                        }
                    }
                    SectionLabel { text: "Containers" }
                    Repeater {
                        model: root.pi.containers
                        delegate: StatusItem {
                            required property var modelData
                            name: modelData.name
                            ok: modelData.running && !modelData.unhealthy
                        }
                    }
                }

                ColumnLayout {
                    Layout.alignment: Qt.AlignTop
                    Layout.fillWidth: true
                    Layout.preferredWidth: 1
                    spacing: 3
                    SectionLabel { text: "Services" }
                    Repeater {
                        model: root.pi.units?.watched ?? []
                        delegate: StatusItem {
                            required property var modelData
                            name: modelData.name
                            ok: modelData.active
                        }
                    }
                }
            }
        }

        // ── actions ────────────────────────────────────────────
        Divider { Layout.topMargin: 6 }
        Flow {
            Layout.fillWidth: true
            spacing: 6

            Action {
                enabled: root.pi.reachable && root.pi.pihole !== null && !root.pi.busy
                iconName: root.pi.pihole?.blocking ?? true ? "pause" : "play_arrow"
                label: root.pi.pihole?.blocking ?? true ? "Pause ads 5m" : "Resume ads"
                onClicked: root.pi.remote(root.pi.pihole?.blocking ? "sudo -n pihole disable 5m" : "sudo -n pihole enable")
            }
            Action {
                iconName: "terminal"
                label: "Shell"
                onClicked: root.pi.openShell()
            }
            Action {
                iconName: "dashboard"
                label: "Homepage"
                onClicked: root.pi.openHomepage()
            }
            Action {
                enabled: !root.pi.busy
                iconName: "refresh"
                label: "Refresh"
                onClicked: root.pi.refresh()
            }
        }
    }
}
