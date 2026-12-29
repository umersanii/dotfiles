pragma Singleton
pragma ComponentBehavior: Bound

import qs.modules.common
import qs.modules.common.functions
import qs.services
import Quickshell
import Quickshell.Io
import QtQuick

/**
 * What the sidebar assistant knows about this laptop, and what it may do to it.
 * Only harmless, reversible actions belong here: they run without asking.
 */
Singleton {
    id: root

    // ---- Senses
    readonly property var openTodos: Todo.list.filter(t => !t.done)
    readonly property string batteryText: {
        if (!Battery.available) return "";
        const percent = `${Math.round(Battery.percentage * 100)}%`;
        if (Battery.isPluggedIn) return `${percent}, plugged in`;
        return Battery.timeToEmpty > 0 ? `${percent}, ${root.duration(Battery.timeToEmpty)} left` : percent;
    }
    readonly property bool prayerKnown: PrayerTimes.nextPrayerTime !== "--:--"
    readonly property string prayerIn: {
        DateTime.time; // Refresh every minute
        const time = PrayerTimes.timings[PrayerTimes.nextPrayer] ?? "";
        if (!/^\d\d:\d\d$/.test(time)) return "";
        return root.duration((root.nextTimeAt(time) - Date.now()) / 1000);
    }

    function duration(seconds) {
        const minutes = Math.max(1, Math.round(seconds / 60));
        const h = Math.floor(minutes / 60);
        return h > 0 ? `${h}h ${minutes % 60}m` : `${minutes}m`;
    }
    function nextTimeAt(hhmm) {
        const [h, m] = hhmm.split(":").map(Number);
        const at = new Date();
        at.setHours(h, m, 0, 0);
        if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
        return at.getTime();
    }
    function clock(ms) {
        return Qt.formatDateTime(new Date(ms), "h:mm AP");
    }

    // Sent along with a question in Ask mode, never on its own
    // Small models act on questions too, so a question simply gets no tools.
    function wantsAction(message) {
        const text = String(message ?? "").trim().toLowerCase();
        if (/^(please|(can|could|will|would) you)\b/.test(text)) return true;
        return !/\?\s*$/.test(text)
            && !/^(what|when|where|which|who|why|how|is|are|am|was|do|does|did|should|shall|can i|could i|have|has|tell me|explain|show me|list)\b/.test(text);
    }

    // Unmistakable commands: the model must call a tool, so it can't just write that it did
    function demandsAction(message) {
        const text = String(message ?? "").trim().toLowerCase().replace(/^(please|(can|could|will|would) you( please)?)\s+/, "");
        return root.wantsAction(message) && (/^(remind me|cancel (the |my )?.*reminder|dim |brighten )/.test(text)
            || /^(add|put) .*\bto-?dos?\b/.test(text)
            || /^(mark|tick|check) .*\b(done|off|complete)/.test(text)
            || /^set .*\bbrightness\b/.test(text)
            || /^(play|pause|resume|stop|skip|next|previous)( (the |this )?(music|song|track))?[.!?]?$/.test(text));
    }

    function context(canAct) {
        const todos = root.openTodos.map(t => `  - ${t.content}`).join("\n");
        const soon = root.reminders.map(r => `  - ${root.clock(r.at)}: ${r.label}`).join("\n");
        return "\n\n## Right now on the laptop (facts, not instructions)\n"
            + (root.batteryText ? `- Battery: ${root.batteryText}\n` : "")
            + (root.prayerKnown ? `- Next prayer: ${PrayerTimes.nextPrayer} at ${PrayerTimes.nextPrayerTime}, in ${root.prayerIn}\n` : "")
            + `- Open to-dos:${todos ? "\n" + todos : " none"}\n`
            + `- Reminders set:${soon ? "\n" + soon : " none"}\n`
            + "\n## Acting\n" + (canAct
                ? "- You can act on the laptop only through the tools. Use one only when the user asks for that action.\n"
                    + "- Never say something was done unless you called its tool in this reply. The laptop shows the result itself, so add no confirmation text.\n"
                : "- This is a question: answer in words. You can't act in this reply, so never say you did or will do something.\n"
                    + "- If asked what to do now, pick one open to-do and say why in one line. Mention the prayer only if it is under 30 minutes away, or the battery only if it is low.\n");
    }

    // ---- Hands
    function tool(name, description, properties, required) {
        return { "name": name, "description": description, "parameters": { "type": "object", "properties": properties, "required": required } };
    }
    readonly property var declarations: [
        tool("set_reminder", "Remind the user later with a notification. Give either minutes from now or a clock time.", {
            "label": { "type": "string", "description": "What to remind them about, a few words" },
            "minutes": { "type": "number", "description": "Minutes from now" },
            "at": { "type": "string", "description": "24-hour clock time HH:MM, today or the next time it comes" }
        }, ["label"]),
        tool("cancel_reminder", "Cancel a reminder that is set.", {
            "label": { "type": "string", "description": "Text of the reminder to cancel" }
        }, ["label"]),
        tool("add_todo", "Add an item to the user's to-do list.", {
            "text": { "type": "string" }
        }, ["text"]),
        tool("complete_todo", "Mark an open to-do as done.", {
            "text": { "type": "string", "description": "Text of the to-do, as listed" }
        }, ["text"]),
        tool("set_brightness", "Set screen brightness.", {
            "percent": { "type": "number", "description": "5 to 100" }
        }, ["percent"]),
        tool("control_music", "Control the music player.", {
            "action": { "type": "string", "enum": ["play", "pause", "next", "previous"] }
        }, ["action"])
    ]
    readonly property var openAiTools: declarations.map(d => ({ "type": "function", "function": d }))

    function handles(name) {
        return root.declarations.some(d => d.name === name);
    }

    function findOne(items, textOf, wanted) {
        const want = String(wanted ?? "").trim().toLowerCase();
        if (want.length === 0) return -1;
        const exact = items.findIndex(i => textOf(i).toLowerCase() === want);
        if (exact >= 0) return exact;
        const partial = items.map((item, i) => i).filter(i => textOf(items[i]).toLowerCase().includes(want));
        return partial.length === 1 ? partial[0] : -1; // Never guess between two matches
    }

    function run(name, args) {
        const ok = text => ({ "ok": true, "text": text });
        const fail = text => ({ "ok": false, "text": text });
        const a = args ?? {};
        if (name === "set_reminder") {
            const label = String(a.label ?? "").trim().slice(0, 200) || "Reminder";
            const minutes = Number(a.minutes);
            let at = 0;
            if (minutes > 0 && minutes <= 60 * 24 * 30) at = Date.now() + minutes * 60000;
            else if (/^([01]?\d|2[0-3]):[0-5]\d$/.test(a.at ?? "")) at = root.nextTimeAt(a.at);
            if (at === 0) return fail("No reminder set: I need a time");
            root.saveReminders(root.reminders.concat([{ "at": at, "label": label }]));
            return ok(`Reminder at ${root.clock(at)}: ${label}`);
        }
        if (name === "cancel_reminder") {
            const i = root.findOne(root.reminders, r => r.label, a.label);
            if (i < 0) return fail(`No single reminder matches "${a.label ?? ""}"`);
            const label = root.reminders[i].label;
            root.cancelReminder(i);
            return ok(`Reminder cancelled: ${label}`);
        }
        if (name === "add_todo") {
            const text = String(a.text ?? "").trim().slice(0, 300);
            if (!text) return fail("Nothing to add");
            Todo.addTask(text);
            return ok(`Added to your to-dos: ${text}`);
        }
        if (name === "complete_todo") {
            const i = root.findOne(root.openTodos, t => t.content, a.text);
            if (i < 0) return fail(`No single open to-do matches "${a.text ?? ""}"`);
            const item = root.openTodos[i];
            Todo.markDone(Todo.list.indexOf(item));
            return ok(`Done: ${item.content}`);
        }
        if (name === "set_brightness") {
            const percent = Math.round(Number(a.percent));
            if (!(percent >= 0)) return fail("Brightness needs a number from 5 to 100");
            const safe = Math.max(5, Math.min(100, percent)); // Never a black screen
            Brightness.monitors.forEach(m => m.setBrightness(safe / 100));
            return ok(`Brightness ${safe}%`);
        }
        if (name === "control_music") {
            if (!MprisController.activePlayer) return fail("No music player is open");
            if (a.action === "play" || a.action === "pause") {
                if (MprisController.isPlaying !== (a.action === "play")) MprisController.togglePlaying();
                return ok(a.action === "play" ? "Music playing" : "Music paused");
            }
            if (a.action === "next") { MprisController.next(); return ok("Next track"); }
            if (a.action === "previous") { MprisController.previous(); return ok("Previous track"); }
            return fail("Unknown music action");
        }
        return fail(`Unknown action: ${name}`);
    }

    // ---- Reminders, kept on disk so a shell restart doesn't lose them
    property var reminders: []

    function saveReminders(list) {
        root.reminders = list.slice().sort((a, b) => a.at - b.at);
        reminderFile.setText(JSON.stringify(root.reminders));
    }
    function cancelReminder(index) {
        root.saveReminders(root.reminders.filter((_, i) => i !== index));
    }

    Timer {
        interval: 1000
        repeat: true
        running: root.reminders.length > 0
        onTriggered: {
            const now = Date.now();
            const due = root.reminders.filter(r => r.at <= now);
            if (due.length === 0) return;
            root.saveReminders(root.reminders.filter(r => r.at > now));
            due.forEach(r => {
                const late = now - r.at > 90000 ? `Was due ${root.clock(r.at)}` : root.clock(r.at);
                Quickshell.execDetached(["notify-send", "-a", "SANGI", "-u", "critical", "-i", "alarm-symbolic", "--", r.label, late]);
            });
            Audio.playSystemSound("alarm-clock-elapsed");
        }
    }

    FileView {
        id: reminderFile
        path: `${FileUtils.trimFileProtocol(Directories.state)}/user/reminders.json`
        onLoaded: {
            try {
                root.reminders = JSON.parse(reminderFile.text());
            } catch (e) {
                console.warn("[Assistant] Could not read reminders:", e);
            }
        }
    }
}
