import qs.modules.common
import qs.modules.common.widgets
import QtQuick
import QtQuick.Layouts

// One session: its title, what was last asked, where, and how it stands.
Rectangle {
    id: row
    property string title
    property color  tint: Appearance.colors.colOnSurface   // of the title; matches the statusline
    property string detail
    property string folder
    property string status
    property color  statusColor: Appearance.colors.colOnSurfaceVariant
    property color  dotColor: "transparent"
    property string icon: ""        // shown instead of the dot
    signal picked()

    implicitHeight: rowCol.implicitHeight + 16
    radius: Appearance.rounding.small
    color: rowHover.hovered ? Appearance.colors.colLayer1Hover : "transparent"

    HoverHandler { id: rowHover; cursorShape: Qt.PointingHandCursor }
    TapHandler { onTapped: row.picked() }

    Item {
        id: lead
        width: 18
        anchors { left: parent.left; leftMargin: 10; top: parent.top; bottom: parent.bottom }
        Rectangle {
            visible: row.icon === ""
            anchors.centerIn: parent
            width: 10; height: 10; radius: 5
            color: row.dotColor
        }
        MaterialSymbol {
            visible: row.icon !== ""
            anchors.centerIn: parent
            text: row.icon
            font.pixelSize: Appearance.font.pixelSize.larger
            color: rowHover.hovered ? Appearance.colors.colOnSurface : Appearance.colors.colOutline
        }
    }
    ColumnLayout {
        id: rowCol
        anchors { left: lead.right; leftMargin: 12; right: parent.right; rightMargin: 12; verticalCenter: parent.verticalCenter }
        spacing: 1
        RowLayout {
            Layout.fillWidth: true
            spacing: 12
            StyledText {
                Layout.fillWidth: true
                text: row.title
                textFormat: Text.PlainText
                font.pixelSize: Appearance.font.pixelSize.normal
                font.weight: Font.Medium
                color: row.tint
                elide: Text.ElideRight
            }
            StyledText {
                text: row.status
                font.pixelSize: Appearance.font.pixelSize.small
                font.weight: Font.Medium
                color: row.statusColor
            }
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: 12
            StyledText {
                Layout.fillWidth: true
                text: row.detail
                textFormat: Text.PlainText
                font.pixelSize: Appearance.font.pixelSize.small
                color: Appearance.colors.colOnSurfaceVariant
                elide: Text.ElideRight
            }
            StyledText {
                Layout.maximumWidth: 260
                text: row.folder
                textFormat: Text.PlainText
                font.pixelSize: Appearance.font.pixelSize.small
                color: Appearance.colors.colOutline
                elide: Text.ElideMiddle
            }
        }
    }
}
