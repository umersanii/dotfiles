pragma Singleton
pragma ComponentBehavior: Bound

import qs.modules.common
import qs.modules.common.functions
import QtQuick
import Quickshell
import Quickshell.Io

/**
 * Antigravity (Gemini) quota. ~/.local/bin/gemini-usage-fetch.py pulls it from
 * Google's internal cloudcode-pa API using agy's keyring login and caches it to
 * ~/.cache/gemini-usage.json, which this service watches.
 */
Singleton {
    id: root

    property real weeklyUsedPercentage: 0     // 0-1, Gemini models group
    property real fiveHourUsedPercentage: -1  // 0-1, or -1 when Google sends no 5h bucket
    property string weeklyResetsAt: ""        // ISO date string
    property string fiveHourResetsAt: ""
    property string tier: ""
    property string accountEmail: ""
    property string error: ""

    function formatResetAt(isoString) {
        if (!isoString) return "—"
        const d = new Date(isoString)
        if (isNaN(d.getTime())) return "—"
        if (d.getTime() <= Date.now()) return "now"
        const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
        const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })
        return (d.getTime() - Date.now() < 86400000) ? time : `${months[d.getMonth()]} ${d.getDate()}, ${time}`
    }

    function parseUsage() {
        const raw = usageFile.text()
        if (!raw) return
        try {
            const d = JSON.parse(raw)
            const group = (d.groups ?? []).find(g => g.name.toLowerCase().includes("gemini")) ?? d.groups?.[0]
            const weekly = group?.buckets?.find(b => b.window === "weekly")
            const fiveHour = group?.buckets?.find(b => b.window === "5h")
            root.weeklyUsedPercentage = weekly ? 1 - weekly.remaining : 0
            root.weeklyResetsAt = weekly?.resets_at ?? ""
            root.fiveHourUsedPercentage = fiveHour ? 1 - fiveHour.remaining : -1
            root.fiveHourResetsAt = fiveHour?.resets_at ?? ""
            root.tier = d.tier ?? ""
            root.accountEmail = d.email ?? ""
            root.error = d.error ?? ""
        } catch (e) {
            console.warn("[GeminiUsage] parse error:", e.message)
        }
    }

    function refresh() {
        if (!fetchProc.running) fetchProc.running = true
    }

    Process {
        id: fetchProc
        running: true
        command: [FileUtils.trimFileProtocol(`${Directories.home}/.local/bin/gemini-usage-fetch.py`)]
    }

    Timer {
        interval: 5 * 60 * 1000
        running: true
        repeat: true
        onTriggered: root.refresh()
    }

    Timer {
        id: readTimer
        interval: 100
        repeat: false
        onTriggered: root.parseUsage()
    }

    FileView {
        id: usageFile
        path: Qt.resolvedUrl(FileUtils.trimFileProtocol(`${Directories.genericCache}/gemini-usage.json`))
        watchChanges: true
        onFileChanged: {
            this.reload()
            readTimer.start()
        }
        onLoaded: root.parseUsage()
    }
}
