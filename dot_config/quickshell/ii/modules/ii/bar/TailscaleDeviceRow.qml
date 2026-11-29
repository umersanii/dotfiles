import qs.modules.common
import qs.modules.common.widgets
import QtQuick
import QtQuick.Layouts

// A device row in TailscalePopup: click anywhere on it to copy its tailscale ip.
MouseArea {
    id: root
    property string icon
    property string name
    property string ip
    property bool online: true
    property bool bold: false
    property bool copied: false
    readonly property color fg: online ? "#ffffff" : "#8a8a8a"

    Layout.fillWidth: true
    implicitWidth: rowContent.implicitWidth + 12
    implicitHeight: rowContent.implicitHeight + 6
    hoverEnabled: true
    enabled: ip !== ""
    cursorShape: Qt.PointingHandCursor

    Rectangle {
        anchors.fill: parent
        radius: Appearance.rounding.small
        color: root.containsMouse ? Appearance.colors.colLayer1Hover : "transparent"
        Behavior on color { ColorAnimation { duration: 120 } }
    }

    RowLayout {
        id: rowContent
        anchors.fill: parent
        anchors.leftMargin: 6
        anchors.rightMargin: 6
        spacing: 8

        MaterialSymbol {
            text: root.icon
            iconSize: Appearance.font.pixelSize.normal
            color: root.fg
        }
        StyledText {
            Layout.minimumWidth: 110
            Layout.fillWidth: true
            text: root.name
            font.pixelSize: Appearance.font.pixelSize.small
            font.weight: root.bold ? Font.Medium : Font.Normal
            color: root.fg
        }
        MaterialSymbol {
            visible: root.copied || root.containsMouse
            text: root.copied ? "check" : "content_copy"
            iconSize: Appearance.font.pixelSize.small
            color: root.copied ? "#ffffff" : "#8a8a8a"
        }
        StyledText {
            horizontalAlignment: Text.AlignRight
            text: root.copied ? "Copied" : root.ip
            font.pixelSize: Appearance.font.pixelSize.small
            font.features: { "tnum": 1 }
            color: root.copied ? "#ffffff" : root.fg
        }
    }
}
