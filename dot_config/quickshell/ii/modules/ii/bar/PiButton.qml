pragma ComponentBehavior: Bound

import qs.modules.common
import qs.modules.common.widgets
import qs.modules.common.functions
import QtQuick
import Quickshell
import Quickshell.Io

// Raspberry Pi health at a glance. The status script lives in this config
// (scripts/pi/pi-status.py) and is piped over SSH on every poll, so there is
// nothing to deploy on the Pi.
// Monochrome: white = healthy, red = something needs you. Hidden from the bar
// (BarContent: visible: reachable) while unreachable; polling keeps running.
MouseArea {
    id: root
    implicitWidth: 28
    implicitHeight: Appearance.sizes.barHeight

    hoverEnabled: !Config.options.bar.tooltips.clickToShow
    acceptedButtons: Qt.LeftButton | Qt.RightButton | Qt.MiddleButton

    readonly property string host: "umersani@100.122.154.96"
    readonly property string homepageUrl: "https://home.saniraspi.dpdns.org"
    readonly property var sshOpts: [
        "-o", "BatchMode=yes", "-o", "ConnectTimeout=5",
        "-o", "ControlMaster=auto", "-o", "ControlPath=~/.ssh/cm-%C", "-o", "ControlPersist=5m"
    ]

    property bool reachable: false
    property bool loaded: false
    property bool busy: false
    property var info: ({})
    property double lastUpdate: 0
    // written by ~/.local/bin/pi-image-backup (root timer) after each good image
    property string lastBackup: ""
    readonly property real backupAgeDays: lastBackup ? (Date.now() - Date.parse(lastBackup)) / 86400000 : -1

    readonly property var health: info.health ?? null
    readonly property var pihole: info.pihole ?? null
    readonly property var monitors: info.monitors ?? []
    readonly property var units: info.units ?? null
    readonly property var containers: info.containers ?? []

    // everything that should turn the icon red, as readable lines for the popup
    readonly property var problems: {
        const p = [];
        if (!reachable) return p;
        const h = health;
        if (h) {
            if (h.temp >= 80) p.push(`CPU at ${Math.round(h.temp)}°C`);
            if (h.underVoltageNow) p.push("Under-voltage right now");
            if (h.throttledNow) p.push("CPU throttled right now");
            if (h.diskUsed / h.diskTotal >= 0.9) p.push("Disk over 90%");
        }
        for (const m of monitors) if (!m.up) p.push(`${m.name} is down`);
        for (const u of (units?.watched ?? [])) if (!u.active) p.push(`${u.name} inactive`);
        for (const f of (units?.failed ?? [])) if (!(units.watched ?? []).some(u => f.startsWith(u.name + "."))) p.push(`${f} failed`);
        for (const c of containers) {
            if (!c.running) p.push(`${c.name} stopped`);
            else if (c.unhealthy) p.push(`${c.name} unhealthy`);
        }
        // the job is weekly; 10+ days means it has been failing
        if (backupAgeDays >= 10) p.push(`Image backup ${Math.floor(backupAgeDays)} days old`);
        return p;
    }
    readonly property bool hasProblem: problems.length > 0

    readonly property color fg: !reachable ? "#8a8a8a" : hasProblem ? "#ff5555" : "#ffffff"

    function refresh() {
        backupProc.running = true;
        if (statusProc.running) return;
        statusProc.running = true;
    }

    // run a command on the Pi, then refresh so the popup reflects it
    function remote(cmd) {
        if (actionProc.running) return;
        busy = true;
        actionProc.command = ["ssh", ...sshOpts, host, cmd];
        actionProc.running = true;
    }

    function openShell() {
        Quickshell.execDetached(["kitty", "--title", "raspberrypi", "ssh", host]);
    }

    function openHomepage() {
        Quickshell.execDetached(["xdg-open", homepageUrl]);
    }

    onPressed: mouse => {
        if (mouse.button === Qt.RightButton) {
            refresh();
            mouse.accepted = false;
        } else if (mouse.button === Qt.MiddleButton) {
            openShell();
        }
    }

    Timer {
        interval: 30000
        running: true
        repeat: true
        triggeredOnStart: true
        onTriggered: root.refresh()
    }

    Process {
        id: statusProc
        command: ["bash", "-c",
            `ssh ${root.sshOpts.join(" ")} ${root.host} python3 - < "${FileUtils.trimFileProtocol(Directories.scriptPath)}/pi/pi-status.py"`]
        stdout: StdioCollector {
            id: collector
            onStreamFinished: {
                const raw = collector.text.trim();
                try {
                    root.info = JSON.parse(raw);
                    root.reachable = true;
                    root.loaded = true;
                    root.lastUpdate = Date.now();
                } catch (e) {
                    root.reachable = false;
                }
            }
        }
    }

    Process {
        id: backupProc
        command: ["cat", `${Quickshell.env("HOME")}/Backups/pi/last-success`]
        stdout: StdioCollector {
            onStreamFinished: root.lastBackup = text.trim()
        }
    }

    Process {
        id: actionProc
        onExited: {
            root.busy = false;
            root.refresh();
        }
    }

    MaterialSymbol {
        anchors.centerIn: parent
        text: "developer_board"
        iconSize: Appearance.font.pixelSize.larger
        color: root.fg
        Behavior on color { ColorAnimation { duration: 200 } }
    }

    PiPopup {
        hoverTarget: root
        pi: root
    }
}
