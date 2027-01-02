import QtQuick
import QtQuick.Layouts
import Qt5Compat.GraphicalEffects
import Quickshell
import Quickshell.Io
import qs.modules.common
import qs.modules.common.widgets
import qs.modules.common.functions

Item {
    id: root
    implicitWidth: 28
    implicitHeight: 28

    property bool deviceReachable: false
    property string deviceName: ""
    property string deviceId: ""
    property int batteryLevel: -1
    property bool popupOpen: false

    // Poll device status every 15 seconds
    Timer {
        interval: 15000
        running: true
        repeat: true
        triggeredOnStart: true
        onTriggered: statusProc.running = true
    }

    property bool _foundDevice: false

    Process {
        id: statusProc
        command: ["kdeconnect-cli", "-a", "--name-only"]
        onStarted: root._foundDevice = false
        stdout: SplitParser {
            onRead: data => {
                const line = data.trim();
                if (line.length > 0) {
                    root._foundDevice = true;
                    root.deviceName = line;
                }
            }
        }
        onExited: (code, status) => {
            root.deviceReachable = root._foundDevice;
            if (root.deviceReachable) idProc.running = true;
        }
    }

    Process {
        id: idProc
        command: ["kdeconnect-cli", "-a", "--id-only"]
        stdout: SplitParser {
            onRead: data => {
                const id = data.trim();
                if (id.length > 0) {
                    root.deviceId = id;
                    batteryProc.running = true;
                }
            }
        }
    }

    Process {
        id: batteryProc
        command: ["qdbus6", "org.kde.kdeconnect",
            "/modules/kdeconnect/devices/" + root.deviceId + "/battery",
            "org.kde.kdeconnect.device.battery.charge"]
        stdout: SplitParser {
            onRead: data => {
                const val = parseInt(data.trim());
                if (!isNaN(val) && val >= 0) root.batteryLevel = val;
            }
        }
    }

    // same rule as the other bar icons: white = fine, red = needs you (phone battery low)
    property color batteryColor: root.batteryLevel >= 0 && root.batteryLevel <= 15 ? "#ff5555" : "#ffffff"

    MouseArea {
        id: buttonMouseArea
        anchors.fill: parent
        hoverEnabled: true
        acceptedButtons: Qt.LeftButton
        onPressed: event => {
            event.accepted = true;
            root.popupOpen = !root.popupOpen;
        }

        MaterialSymbol {
            id: phoneIcon
            anchors.centerIn: parent
            text: root.deviceReachable ? "smartphone" : "phonelink_off"
            iconSize: Appearance.font.pixelSize.larger
            color: root.batteryColor
        }
    }

    KdeConnectPopup {
        id: popup
        hoverTarget: buttonMouseArea
        popupOpen: root.popupOpen
        deviceName: root.deviceName
        deviceReachable: root.deviceReachable
        deviceId: root.deviceId
        batteryLevel: root.batteryLevel
        onClosed: root.popupOpen = false
    }
}
