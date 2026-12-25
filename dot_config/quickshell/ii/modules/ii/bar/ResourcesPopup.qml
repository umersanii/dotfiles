import qs.modules.common
import qs.modules.common.widgets
import qs.services
import QtQuick
import QtQuick.Layouts

StyledPopup {
    id: root

    // Helper function to format KB to GB
    function formatKB(kb) {
        return (kb / (1024 * 1024)).toFixed(1) + " GB";
    }

    // Helper function to format network speed KB/s to MB/s
    function formatSpeed(kbps) {
        if (kbps >= 1024) {
            return (kbps / 1024).toFixed(1) + " MB/s";
        }
        return kbps.toFixed(1) + " KB/s";
    }

    Row {
        anchors.centerIn: parent
        spacing: 12

        Column {
            anchors.top: parent.top
            spacing: 8

            StyledPopupHeaderRow {
                icon: "memory"
                label: "RAM"
            }
            Column {
                spacing: 4
                StyledPopupValueRow {
                    icon: "clock_loader_60"
                    label: Translation.tr("Used:")
                    value: root.formatKB(ResourceUsage.memoryUsed)
                    valueColor: ResourceUsage.memoryUsedPercentage >= 0.85 ? Appearance.colors.colError : (ResourceUsage.memoryUsedPercentage >= 0.70 ? "#FBBC04" : Appearance.colors.colOnSurfaceVariant)
                }
                StyledPopupValueRow {
                    icon: "check_circle"
                    label: Translation.tr("Free:")
                    value: root.formatKB(ResourceUsage.memoryFree)
                }
                StyledPopupValueRow {
                    icon: "empty_dashboard"
                    label: Translation.tr("Total:")
                    value: root.formatKB(ResourceUsage.memoryTotal)
                }
            }
        }

        Column {
            visible: ResourceUsage.swapTotal > 0
            anchors.top: parent.top
            spacing: 8

            StyledPopupHeaderRow {
                icon: "swap_horiz"
                label: "Swap"
            }
            Column {
                spacing: 4
                StyledPopupValueRow {
                    icon: "clock_loader_60"
                    label: Translation.tr("Used:")
                    value: root.formatKB(ResourceUsage.swapUsed)
                    valueColor: ResourceUsage.swapUsedPercentage >= 0.85 ? Appearance.colors.colError : (ResourceUsage.swapUsedPercentage >= 0.70 ? "#FBBC04" : Appearance.colors.colOnSurfaceVariant)
                }
                StyledPopupValueRow {
                    icon: "check_circle"
                    label: Translation.tr("Free:")
                    value: root.formatKB(ResourceUsage.swapFree)
                }
                StyledPopupValueRow {
                    icon: "empty_dashboard"
                    label: Translation.tr("Total:")
                    value: root.formatKB(ResourceUsage.swapTotal)
                }
            }
        }

        Column {
            anchors.top: parent.top
            spacing: 8

            StyledPopupHeaderRow {
                icon: "planner_review"
                label: "CPU"
            }
            Column {
                spacing: 4
                StyledPopupValueRow {
                    icon: "bolt"
                    label: Translation.tr("Load:")
                    value: `${Math.round(ResourceUsage.cpuUsage * 100)}%`
                    valueColor: ResourceUsage.cpuUsage >= 0.85 ? Appearance.colors.colError : (ResourceUsage.cpuUsage >= 0.70 ? "#FBBC04" : Appearance.colors.colOnSurfaceVariant)
                }
            }
        }

        Column {
            anchors.top: parent.top
            spacing: 8

            StyledPopupHeaderRow {
                icon: "developer_board"
                label: "GPU"
            }
            Column {
                spacing: 4
                StyledPopupValueRow {
                    icon: "bolt"
                    label: Translation.tr("Load:")
                    value: `${Math.round(ResourceUsage.gpuUsage * 100)}%`
                    valueColor: ResourceUsage.gpuUsage >= 0.85 ? Appearance.colors.colError : (ResourceUsage.gpuUsage >= 0.70 ? "#FBBC04" : Appearance.colors.colOnSurfaceVariant)
                }
            }
        }

        Column {
            anchors.top: parent.top
            spacing: 8

            StyledPopupHeaderRow {
                icon: "hard_drive"
                label: Translation.tr("Storage")
            }
            Column {
                spacing: 4
                StyledPopupValueRow {
                    icon: "clock_loader_60"
                    label: Translation.tr("Used:")
                    value: root.formatKB(ResourceUsage.diskUsed)
                    valueColor: ResourceUsage.diskUsedPercentage * 100 >= Config.options.bar.resources.diskWarningThreshold ? Appearance.colors.colError : Appearance.colors.colOnSurfaceVariant
                }
                StyledPopupValueRow {
                    icon: "check_circle"
                    label: Translation.tr("Free:")
                    value: root.formatKB(ResourceUsage.diskFree)
                }
                StyledPopupValueRow {
                    icon: "empty_dashboard"
                    label: Translation.tr("Total:")
                    value: root.formatKB(ResourceUsage.diskTotal)
                }
            }
        }

        Column {
            anchors.top: parent.top
            spacing: 8

            StyledPopupHeaderRow {
                icon: "cloud_download"
                label: "Network"
            }
            Column {
                spacing: 4
                StyledPopupValueRow {
                    icon: "arrow_downward"
                    label: Translation.tr("Download:")
                    value: root.formatSpeed(ResourceUsage.networkDownloadSpeed)
                    valueColor: ((ResourceUsage.networkDownloadSpeed + ResourceUsage.networkUploadSpeed) / 2 / 12800 >= 0.8) ? "#22C55E" : Appearance.colors.colOnSurfaceVariant
                }
                StyledPopupValueRow {
                    icon: "arrow_upward"
                    label: Translation.tr("Upload:")
                    value: root.formatSpeed(ResourceUsage.networkUploadSpeed)
                    valueColor: ((ResourceUsage.networkDownloadSpeed + ResourceUsage.networkUploadSpeed) / 2 / 12800 >= 0.8) ? "#22C55E" : Appearance.colors.colOnSurfaceVariant
                }
            }
        }
    }
}
