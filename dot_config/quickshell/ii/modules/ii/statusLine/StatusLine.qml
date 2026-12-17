pragma ComponentBehavior: Bound

import qs
import qs.services
import qs.modules.common
import qs.modules.common.widgets
import qs.modules.common.functions
import QtQuick
import QtQuick.Layouts
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import Quickshell.Hyprland

/**
 * Stand-in for the bar on monitors that don't have one.
 * Open it without the mouse: qs -c ii ipc call statusLine toggle
 *
 * Rest:    a 3px line in the gap above the windows, one segment per workspace. Takes no space.
 * Message: grows briefly when something happens (workspace switch, new track, timer, battery).
 * Open:    the segments grow into workspace buttons, with time, brightness and media below.
 */
Scope {
    id: scope

    property bool pinned: false // Opened via IPC, stays open without hover

    readonly property color white: "#ffffff"
    readonly property color grey: "#8a8a8a"
    readonly property color dark: "#262626"
    readonly property color surface: "#0f0f0f"
    readonly property color alert: "#ff5555"

    IpcHandler {
        target: "statusLine"

        function toggle(): void { scope.pinned = !scope.pinned }
        function open(): void { scope.pinned = true }
        function close(): void { scope.pinned = false }
    }

    component IconButton: Rectangle {
        id: iconButton
        property string icon
        signal clicked()
        implicitWidth: 30
        implicitHeight: 30
        radius: 10
        opacity: enabled ? 1 : 0.35
        color: iconButtonArea.pressed ? "#333333" : iconButtonArea.containsMouse ? scope.dark : "transparent"
        Behavior on color {
            animation: Appearance.animation.elementMoveFast.colorAnimation.createObject(this)
        }
        MaterialSymbol {
            anchors.centerIn: parent
            text: iconButton.icon
            iconSize: 20
            fill: 1
            color: scope.white
        }
        MouseArea {
            id: iconButtonArea
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: iconButton.clicked()
        }
    }

    Variants {
        model: {
            const barScreens = Config.options.bar.screenList;
            if (!barScreens || barScreens.length === 0) return []; // Bar is everywhere
            return Quickshell.screens.filter(s => !barScreens.includes(s.name));
        }

        PanelWindow {
            id: win
            required property ShellScreen modelData
            screen: modelData
            visible: !GlobalStates.screenLocked

            readonly property HyprlandMonitor monitor: Hyprland.monitorFor(modelData)
            readonly property int activeWs: Math.max(1, monitor?.activeWorkspace?.id ?? 1)
            readonly property int firstWs: Math.floor((activeWs - 1) / 10) * 10 + 1
            readonly property var occupied: {
                const ids = {};
                HyprlandData.windowList.forEach(w => ids[w.workspace.id] = true);
                return ids;
            }
            readonly property var player: MprisController.activePlayer
            readonly property bool hasMedia: (player?.trackTitle ?? "") !== ""
            readonly property var brightness: Brightness.getMonitorForScreen(modelData)

            // ── State ──────────────────────────────────────────────────────
            property bool hoverOpen: false
            readonly property bool open: hoverOpen || scope.pinned
            property var message: null // { icon, text, critical } or { workspace: true }
            readonly property bool showingMessage: message !== null && !open
            readonly property bool expanded: open || showingMessage

            function announce(msg, duration: int): void {
                if (win.open) return;
                // A workspace switch shouldn't wipe a warning
                if (win.showingMessage && win.message.critical && !msg.critical) return;
                win.message = msg;
                messageTimer.interval = duration;
                messageTimer.restart();
            }
            onOpenChanged: if (open) message = null

            Timer {
                id: messageTimer
                onTriggered: win.message = null
            }
            Timer { // Don't announce the initial values while the shell loads
                id: settleTimer
                property bool settled: false
                interval: 3000
                running: true
                onTriggered: settled = true
            }
            Timer {
                id: openTimer
                interval: 120
                onTriggered: win.hoverOpen = true
            }
            Timer {
                id: closeTimer
                interval: 250
                onTriggered: win.hoverOpen = false
            }

            onActiveWsChanged: if (settleTimer.settled) announce({ workspace: true }, 1100)

            Connections {
                target: MprisController
                property string lastTitle: MprisController.activePlayer?.trackTitle ?? ""
                function onTrackChanged() {
                    const title = win.player?.trackTitle ?? "";
                    if (title === "" || title === lastTitle) return;
                    lastTitle = title;
                    if (!settleTimer.settled || !MprisController.isPlaying) return;
                    const artist = win.player?.trackArtist ?? "";
                    win.announce({
                        icon: "music_note",
                        text: StringUtils.cleanMusicTitle(title) + (artist ? ` · ${artist}` : "")
                    }, 2800);
                }
            }
            Connections {
                target: TimerService
                function onPomodoroBreakChanged() {
                    if (!settleTimer.settled || !TimerService.pomodoroRunning) return;
                    win.announce({
                        icon: "timer",
                        text: TimerService.pomodoroBreak ? Translation.tr("Focus done, take a break") : Translation.tr("Break over, back to focus")
                    }, 5000);
                }
            }
            Connections {
                target: Battery
                function onIsCriticalAndNotChargingChanged() {
                    if (!Battery.isCriticalAndNotCharging) return;
                    win.announce({
                        icon: "battery_alert",
                        text: Translation.tr("Battery at %1%, plug in").arg(Math.round(Battery.percentage * 100)),
                        critical: true
                    }, 6000);
                }
            }

            // ── Window ─────────────────────────────────────────────────────
            exclusionMode: ExclusionMode.Ignore
            WlrLayershell.namespace: "quickshell:statusLine"
            WlrLayershell.layer: WlrLayer.Top
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.None
            color: "transparent"
            anchors.top: true
            implicitWidth: 520
            implicitHeight: 180

            // At rest only the gap above the windows reacts to the mouse. Messages are click-through.
            mask: Region { item: hoverArea }

            Component.onCompleted: GlobalFocusGrab.addPersistent(win)
            Component.onDestruction: GlobalFocusGrab.removePersistent(win)

            Item {
                id: content
                anchors.fill: parent

                // On the common ancestor, since the buttons' MouseAreas would block hover for a sibling.
                // The mask already limits this to hoverArea.
                HoverHandler {
                    id: hover
                    onHoveredChanged: {
                        if (hovered) {
                            closeTimer.stop();
                            openTimer.restart();
                        } else {
                            openTimer.stop();
                            if (!brightnessSlider.pressed) closeTimer.restart();
                        }
                    }
                }

                Rectangle {
                    id: surfaceRect
                    anchors.horizontalCenter: parent.horizontalCenter
                    y: -border.width
                    width: win.open ? panel.width : win.showingMessage ? Math.max(line.width + 24, messageRow.implicitWidth + 32) : line.width
                    height: win.open ? panel.height : win.showingMessage ? 42 : 6
                    topLeftRadius: 0
                    topRightRadius: 0
                    bottomLeftRadius: Math.min(18, height / 2)
                    bottomRightRadius: Math.min(18, height / 2)
                    color: scope.surface
                    border.width: 1
                    border.color: scope.dark
                    opacity: win.expanded ? 1 : 0

                    Behavior on width { SizeAnimation {} }
                    Behavior on height { SizeAnimation {} }
                    Behavior on opacity {
                        animation: Appearance.animation.elementMoveFast.numberAnimation.createObject(this)
                    }
                }

                // Exits are faster than entrances
                component SizeAnimation: NumberAnimation {
                    duration: win.expanded ? 350 : 200
                    easing.type: Easing.BezierSpline
                    easing.bezierCurve: win.expanded ? Appearance.animationCurves.emphasizedDecel : Appearance.animationCurves.emphasizedAccel
                }

                Item {
                    id: hoverArea
                    anchors.horizontalCenter: parent.horizontalCenter
                    width: win.open ? panel.width : line.width + 48
                    height: win.open ? panel.height : 6
                }

                // ── Workspaces: thin segments at rest, buttons when open ────────
                Row {
                    id: line
                    anchors.horizontalCenter: parent.horizontalCenter
                    y: win.open ? 12 : 2
                    spacing: 4
                    Behavior on y { SizeAnimation {} }

                    WheelHandler {
                        enabled: win.open
                        acceptedDevices: PointerDevice.Mouse | PointerDevice.TouchPad
                        onWheel: event => {
                            if (event.angleDelta.y === 0) return;
                            const next = win.activeWs + (event.angleDelta.y < 0 ? 1 : -1);
                            if (next < win.firstWs || next > win.firstWs + 9) return;
                            Hyprland.dispatch(`hl.dsp.focus({ workspace = "${next}" })`);
                        }
                    }

                    Repeater {
                        model: 10
                        Rectangle {
                            id: segment
                            required property int index
                            readonly property int ws: win.firstWs + index
                            readonly property bool active: ws === win.activeWs
                            readonly property bool hasWindows: win.occupied[ws] ?? false

                            width: win.open ? 36 : 22
                            height: win.open ? 30 : 3
                            radius: win.open ? 10 : 1.5
                            color: {
                                if (active) return Battery.isCriticalAndNotCharging && !win.open ? scope.alert : scope.white;
                                if (!win.open) return hasWindows ? scope.grey : scope.dark;
                                if (segmentArea.containsMouse) return "#333333";
                                return hasWindows ? scope.dark : "transparent";
                            }

                            Behavior on width { SizeAnimation {} }
                            Behavior on height { SizeAnimation {} }
                            Behavior on radius { SizeAnimation {} }
                            Behavior on color {
                                animation: Appearance.animation.elementMoveFast.colorAnimation.createObject(this)
                            }

                            StyledText {
                                anchors.centerIn: parent
                                text: segment.ws
                                font.pixelSize: Appearance.font.pixelSize.smallie
                                color: segment.active ? "#000000" : segment.hasWindows || segmentArea.containsMouse ? scope.white : scope.grey
                                opacity: win.open ? 1 : 0
                                visible: opacity > 0
                                Behavior on opacity {
                                    animation: Appearance.animation.elementMoveFast.numberAnimation.createObject(this)
                                }
                            }

                            MouseArea {
                                id: segmentArea
                                anchors.fill: parent
                                enabled: win.open
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onClicked: Hyprland.dispatch(`hl.dsp.focus({ workspace = "${segment.ws}" })`)
                            }
                        }
                    }
                }

                // ── Message ────────────────────────────────────────────────────
                Row {
                    id: messageRow
                    anchors.horizontalCenter: parent.horizontalCenter
                    y: 7
                    height: 32
                    spacing: 8
                    opacity: win.showingMessage ? 1 : 0
                    visible: opacity > 0
                    Behavior on opacity {
                        animation: Appearance.animation.elementMoveFast.numberAnimation.createObject(this)
                    }

                    // Keeps the last message on screen while it fades out
                    property var shown: ({})
                    Connections {
                        target: win
                        function onMessageChanged() {
                            if (win.message) messageRow.shown = win.message;
                        }
                    }
                    readonly property string appName: {
                        const cls = HyprlandData.biggestWindowForWorkspace(win.activeWs)?.class ?? "";
                        return DesktopEntries.heuristicLookup(cls)?.name ?? cls;
                    }

                    MaterialSymbol {
                        visible: !messageRow.shown.workspace
                        anchors.verticalCenter: parent.verticalCenter
                        text: messageRow.shown.icon ?? ""
                        iconSize: 18
                        fill: 1
                        color: messageRow.shown.critical ? scope.alert : scope.white
                    }
                    StyledText {
                        visible: messageRow.shown.workspace ?? false
                        anchors.verticalCenter: parent.verticalCenter
                        text: win.activeWs
                        color: scope.white
                    }
                    StyledText {
                        anchors.verticalCenter: parent.verticalCenter
                        width: Math.min(implicitWidth, 420)
                        elide: Text.ElideRight
                        textFormat: Text.PlainText
                        text: messageRow.shown.workspace ? (messageRow.appName || Translation.tr("Empty")) : (messageRow.shown.text ?? "")
                        font.pixelSize: Appearance.font.pixelSize.smallie
                        color: messageRow.shown.workspace ? scope.grey : scope.white
                    }
                }

                // ── Open panel, below the workspace row ─────────────────────────
                Item {
                    id: panel
                    anchors.horizontalCenter: parent.horizontalCenter
                    width: 36 * 10 + 4 * 9 + 24
                    height: 12 + 30 + 10 + details.implicitHeight + 10
                    opacity: win.open ? 1 : 0
                    visible: opacity > 0
                    Behavior on opacity {
                        animation: Appearance.animation.elementMoveFast.numberAnimation.createObject(this)
                    }

                    ColumnLayout {
                        id: details
                        spacing: 6
                        anchors {
                            left: parent.left
                            right: parent.right
                            bottom: parent.bottom
                            leftMargin: 18
                            rightMargin: 18
                            bottomMargin: 10
                        }

                        RowLayout {
                            Layout.fillWidth: true
                            Layout.preferredHeight: 32
                            spacing: 8

                            StyledText {
                                text: DateTime.time
                                font.family: Appearance.font.family.numbers
                                font.pixelSize: Appearance.font.pixelSize.larger
                                color: scope.white
                            }
                            StyledText {
                                text: Qt.locale().toString(DateTime.clock.date, "ddd d MMM")
                                font.pixelSize: Appearance.font.pixelSize.smallie
                                color: scope.grey
                            }
                            Item { Layout.fillWidth: true }
                            MaterialSymbol {
                                text: "light_mode"
                                iconSize: 18
                                color: scope.grey
                            }
                            StyledSlider {
                                id: brightnessSlider
                                Layout.preferredWidth: 150
                                configuration: StyledSlider.Configuration.XS
                                handleHeight: 22
                                stopIndicatorValues: []
                                highlightColor: scope.white
                                handleColor: scope.white
                                trackColor: scope.dark
                                enabled: win.brightness?.ready ?? false
                                value: win.brightness?.brightness ?? 0
                                onMoved: win.brightness?.setBrightness(value)
                                onPressedChanged: if (!pressed && !hover.hovered) closeTimer.restart()
                            }
                            StyledText {
                                Layout.preferredWidth: 26
                                horizontalAlignment: Text.AlignRight
                                text: win.brightness?.ready ? Math.round(win.brightness.brightness * 100) : "–"
                                font.pixelSize: Appearance.font.pixelSize.smallie
                                color: scope.white
                            }
                        }

                        RowLayout {
                            visible: win.hasMedia
                            Layout.fillWidth: true
                            Layout.preferredHeight: 32
                            spacing: 4

                            StyledText {
                                Layout.fillWidth: true
                                elide: Text.ElideRight
                                textFormat: Text.PlainText
                                text: StringUtils.cleanMusicTitle(win.player?.trackTitle ?? "") + (win.player?.trackArtist ? ` · ${win.player.trackArtist}` : "")
                                font.pixelSize: Appearance.font.pixelSize.smallie
                                color: MprisController.isPlaying ? scope.white : scope.grey
                            }
                            IconButton {
                                icon: "skip_previous"
                                enabled: MprisController.canGoPrevious
                                onClicked: MprisController.previous()
                            }
                            IconButton {
                                icon: MprisController.isPlaying ? "pause" : "play_arrow"
                                enabled: MprisController.canTogglePlaying
                                onClicked: MprisController.togglePlaying()
                            }
                            IconButton {
                                icon: "skip_next"
                                enabled: MprisController.canGoNext
                                onClicked: MprisController.next()
                            }
                        }
                    }
                }
            }
        }
    }
}
