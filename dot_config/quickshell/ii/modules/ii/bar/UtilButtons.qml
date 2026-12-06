import qs
import qs.modules.common
import qs.modules.common.widgets
import QtQuick
import QtQuick.Layouts
import Quickshell
import Quickshell.Hyprland
import Quickshell.Services.Pipewire
import qs.services

Item {
    id: root
    property bool borderless: Config.options.bar.borderless
    implicitWidth: rowLayout.implicitWidth + rowLayout.spacing * 2
    implicitHeight: rowLayout.implicitHeight

    RowLayout {
        id: rowLayout

        spacing: 4
        anchors.centerIn: parent

        MouseArea {
            id: aiUsageHover
            Layout.alignment: Qt.AlignVCenter
            implicitWidth: aiUsageRow.implicitWidth
            implicitHeight: aiUsageRow.implicitHeight
            hoverEnabled: !Config.options.bar.tooltips.clickToShow
            acceptedButtons: Qt.LeftButton

            RowLayout {
                id: aiUsageRow
                spacing: 0

                Resource {
                    Layout.alignment: Qt.AlignVCenter
                    iconName: ""
                    iconSource: Quickshell.shellPath("assets/icons/claude-symbolic.svg")
                    percentage: ClaudeUsage.fiveHourUsedPercentage
                    warningThreshold: 80
                }

                Resource {
                    Layout.alignment: Qt.AlignVCenter
                    Layout.leftMargin: 3
                    iconName: ""
                    iconSource: Quickshell.shellPath("assets/icons/claude-symbolic.svg")
                    percentage: ClaudeUsage.sevenDayUsedPercentage
                    warningThreshold: 80
                }

                Resource {
                    Layout.alignment: Qt.AlignVCenter
                    Layout.leftMargin: 3
                    iconName: ""
                    iconSource: Quickshell.shellPath("assets/icons/copilot-symbolic.svg")
                    percentage: CopilotUsage.premiumUsedPercentage
                    warningThreshold: 80
                }

                Resource {
                    Layout.alignment: Qt.AlignVCenter
                    Layout.leftMargin: 3
                    iconName: ""
                    iconSource: Quickshell.shellPath("assets/icons/google-gemini-symbolic.svg")
                    percentage: GeminiUsage.weeklyUsedPercentage
                    warningThreshold: 80
                }
            }

            ClaudeUsagePopup {
                hoverTarget: aiUsageHover
            }
        }

        Loader {
            active: Config.options.bar.utilButtons.showColorPicker
            visible: Config.options.bar.utilButtons.showColorPicker
            sourceComponent: CircleUtilButton {
                Layout.alignment: Qt.AlignVCenter
                onClicked: Quickshell.execDetached(["hyprpicker", "-a"])
                MaterialSymbol {
                    horizontalAlignment: Qt.AlignHCenter
                    fill: 1
                    text: "colorize"
                    iconSize: Appearance.font.pixelSize.large
                    color: Appearance.colors.colOnLayer2
                }
            }
        }

        Loader {
            active: Config.options.bar.utilButtons.showKeyboardToggle
            visible: Config.options.bar.utilButtons.showKeyboardToggle
            sourceComponent: CircleUtilButton {
                Layout.alignment: Qt.AlignVCenter
                onClicked: GlobalStates.oskOpen = !GlobalStates.oskOpen
                MaterialSymbol {
                    horizontalAlignment: Qt.AlignHCenter
                    fill: 0
                    text: "keyboard"
                    iconSize: Appearance.font.pixelSize.large
                    color: Appearance.colors.colOnLayer2
                }
            }
        }

        Loader {
            active: Config.options.bar.utilButtons.showMicToggle
            visible: Config.options.bar.utilButtons.showMicToggle
            sourceComponent: CircleUtilButton {
                Layout.alignment: Qt.AlignVCenter
                onClicked: Quickshell.execDetached(["wpctl", "set-mute", "@DEFAULT_SOURCE@", "toggle"])
                MaterialSymbol {
                    horizontalAlignment: Qt.AlignHCenter
                    fill: 0
                    text: Pipewire.defaultAudioSource?.audio?.muted ? "mic_off" : "mic"
                    iconSize: Appearance.font.pixelSize.large
                    color: Appearance.colors.colOnLayer2
                }
            }
        }

        Loader {
            active: Config.options.bar.utilButtons.showDarkModeToggle
            visible: Config.options.bar.utilButtons.showDarkModeToggle
            sourceComponent: CircleUtilButton {
                Layout.alignment: Qt.AlignVCenter
                onClicked: event => {
                    if (Appearance.m3colors.darkmode) {
                        Hyprland.dispatch(`hl.dsp.exec_cmd("${Directories.wallpaperSwitchScriptPath} --mode light --noswitch")`);
                    } else {
                        Hyprland.dispatch(`hl.dsp.exec_cmd("${Directories.wallpaperSwitchScriptPath} --mode dark --noswitch")`);
                    }
                }
                MaterialSymbol {
                    horizontalAlignment: Qt.AlignHCenter
                    fill: 0
                    text: Appearance.m3colors.darkmode ? "light_mode" : "dark_mode"
                    iconSize: Appearance.font.pixelSize.large
                    color: Appearance.colors.colOnLayer2
                }
            }
        }


    }
}
