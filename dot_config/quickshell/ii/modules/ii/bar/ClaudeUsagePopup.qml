import qs.modules.common
import qs.modules.common.widgets
import qs.services
import QtQuick
import QtQuick.Layouts
import Quickshell

StyledPopup {
    id: root

    function formatPercent(v) {
        return Math.round(v * 100) + "%"
    }

    Row {
        anchors.centerIn: parent
        spacing: 12

        Column {
            anchors.top: parent.top
            spacing: 8

            StyledPopupHeaderRow {
                icon: ""
                iconSource: Quickshell.shellPath("assets/icons/claude-symbolic.svg")
                label: "Claude 5h"
            }
            Column {
                spacing: 4
                StyledPopupValueRow {
                    icon: "account_circle"
                    label: Translation.tr("Account:")
                    value: ClaudeUsage.accountEmail
                    visible: ClaudeUsage.accountEmail !== ""
                }
                StyledPopupValueRow {
                    icon: "clock_loader_60"
                    label: Translation.tr("Used:")
                    value: root.formatPercent(ClaudeUsage.fiveHourUsedPercentage)
                    valueColor: ClaudeUsage.fiveHourUsedPercentage >= 0.85 ? Appearance.colors.colError : (ClaudeUsage.fiveHourUsedPercentage >= 0.70 ? "#FBBC04" : Appearance.colors.colOnSurfaceVariant)
                }
                StyledPopupValueRow {
                    icon: "timer"
                    label: Translation.tr("Resets at:")
                    value: ClaudeUsage.formatResetAt(ClaudeUsage.fiveHourResetsAt)
                }
            }
        }

        Column {
            anchors.top: parent.top
            spacing: 8

            StyledPopupHeaderRow {
                icon: ""
                iconSource: Quickshell.shellPath("assets/icons/claude-symbolic.svg")
                label: "Claude 7d"
            }
            Column {
                spacing: 4
                StyledPopupValueRow {
                    icon: "clock_loader_60"
                    label: Translation.tr("Used:")
                    value: root.formatPercent(ClaudeUsage.sevenDayUsedPercentage)
                    valueColor: ClaudeUsage.sevenDayUsedPercentage >= 0.85 ? Appearance.colors.colError : (ClaudeUsage.sevenDayUsedPercentage >= 0.70 ? "#FBBC04" : Appearance.colors.colOnSurfaceVariant)
                }
                StyledPopupValueRow {
                    icon: "timer"
                    label: Translation.tr("Resets at:")
                    value: ClaudeUsage.formatResetAt(ClaudeUsage.sevenDayResetsAt)
                }
                StyledPopupValueRow {
                    icon: "event"
                    label: Translation.tr("Reset date:")
                    readonly property string _resetDate: ClaudeUsage.formatResetDate(ClaudeUsage.sevenDayResetsAt)
                    value: _resetDate
                    visible: _resetDate !== ""
                }
            }
        }

        Column {
            anchors.top: parent.top
            spacing: 8

            StyledPopupHeaderRow {
                icon: ""
                iconSource: Quickshell.shellPath("assets/icons/copilot-symbolic.svg")
                label: "Copilot"
            }
            Column {
                spacing: 4
                StyledPopupValueRow {
                    icon: "clock_loader_60"
                    label: Translation.tr("Used:")
                    value: root.formatPercent(CopilotUsage.premiumUsedPercentage)
                    valueColor: CopilotUsage.premiumUsedPercentage >= 0.85 ? Appearance.colors.colError : (CopilotUsage.premiumUsedPercentage >= 0.70 ? "#FBBC04" : Appearance.colors.colOnSurfaceVariant)
                }
                StyledPopupValueRow {
                    icon: "check_circle"
                    label: Translation.tr("Remaining:")
                    value: CopilotUsage.premiumRemaining + " / " + CopilotUsage.premiumEntitlement
                }
                StyledPopupValueRow {
                    icon: "event"
                    label: Translation.tr("Resets:")
                    value: CopilotUsage.resetDate !== "" ? CopilotUsage.resetDate : "—"
                }
            }
        }

        Column {
            anchors.top: parent.top
            spacing: 8

            StyledPopupHeaderRow {
                icon: ""
                iconSource: Quickshell.shellPath("assets/icons/google-gemini-symbolic.svg")
                label: "Gemini"
            }
            Column {
                spacing: 4
                StyledPopupValueRow {
                    icon: "clock_loader_60"
                    label: Translation.tr("Week used:")
                    value: root.formatPercent(GeminiUsage.weeklyUsedPercentage)
                    valueColor: GeminiUsage.weeklyUsedPercentage >= 0.85 ? Appearance.colors.colError : Appearance.colors.colOnSurfaceVariant
                }
                StyledPopupValueRow {
                    icon: "clock_loader_20"
                    label: Translation.tr("5h used:")
                    value: root.formatPercent(GeminiUsage.fiveHourUsedPercentage)
                    valueColor: GeminiUsage.fiveHourUsedPercentage >= 0.85 ? Appearance.colors.colError : Appearance.colors.colOnSurfaceVariant
                    visible: GeminiUsage.fiveHourUsedPercentage >= 0
                }
                StyledPopupValueRow {
                    icon: "event"
                    label: Translation.tr("Resets:")
                    value: GeminiUsage.formatResetAt(GeminiUsage.weeklyResetsAt)
                }
                StyledPopupValueRow {
                    icon: "workspace_premium"
                    label: Translation.tr("Tier:")
                    value: GeminiUsage.tier.replace("Antigravity ", "")
                    visible: GeminiUsage.tier !== ""
                }
                StyledPopupValueRow {
                    icon: "error"
                    label: Translation.tr("Error:")
                    value: GeminiUsage.error
                    valueColor: Appearance.colors.colError
                    visible: GeminiUsage.error !== ""
                }
            }
        }
    }
}
