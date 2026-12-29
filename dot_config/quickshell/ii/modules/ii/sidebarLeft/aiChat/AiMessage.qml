import qs.services
import qs.modules.common
import qs.modules.common.widgets
import qs.modules.common.functions
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Quickshell

Item {
    id: root
    property int messageIndex
    property var messageData
    property var messageInputField

    property string copyText: root.messageData?.content ?? ""
    readonly property bool isUser: root.messageData?.role === "user"
    readonly property bool isAssistant: root.messageData?.role === "assistant"
    readonly property bool isCoachedPrompt: root.isAssistant && root.copyText !== (root.messageData?.content ?? "")

    property real messagePadding: 8
    property real contentSpacing: 3

    property bool enableMouseSelection: true
    property bool renderMarkdown: true
    property bool editing: false

    // Text arrives in uneven bursts. Reveal it word by word at a steady pace that speeds up when behind.
    readonly property string fullText: root.messageData?.content ?? ""
    property bool streamed: false
    property int shownLength: 0
    readonly property bool revealing: root.streamed && root.shownLength < root.fullText.length
    readonly property bool writing: root.isAssistant && (!(root.messageData?.done ?? true) || root.revealing)
    readonly property string shownText: root.revealing ? root.tidyPartial(root.fullText.slice(0, root.shownLength)) : root.fullText
    property var messageBlocks: StringUtils.splitMarkdownBlocks(root.shownText)

    Component.onCompleted: {
        if (root.isAssistant && !(root.messageData?.done ?? true)) {
            root.shownLength = root.fullText.length;
            root.streamed = true;
        }
    }

    Timer {
        interval: 40
        repeat: true
        running: root.revealing
        onTriggered: {
            const behind = root.fullText.length - root.shownLength;
            let next = root.shownLength + Math.max(3, Math.ceil(behind / (root.messageData?.done ? 8 : 14)));
            // Stop at the end of a word
            const space = root.fullText.slice(next, next + 16).search(/\s/);
            if (space > 0) next += space;
            root.shownLength = Math.min(next, root.fullText.length);
        }
    }

    // Close unfinished bold/code on the last line so raw ** and ` never flash by
    function tidyPartial(text) {
        if ((text.match(/```/g) ?? []).length % 2 === 1) return text;
        const cut = text.lastIndexOf("\n") + 1;
        let line = text.slice(cut);
        if (/^\s*`{1,2}$/.test(line)) return text.slice(0, cut);
        if ((line.match(/`/g) ?? []).length % 2 === 1) return text.slice(0, cut) + line + "`";
        if ((line.match(/\*\*/g) ?? []).length % 2 === 1)
            line = /\*\*\s*$/.test(line) ? line.replace(/\*\*\s*$/, "") : line.replace(/\s+$/, "") + "**";
        return text.slice(0, cut) + line;
    }

    anchors.left: parent?.left
    anchors.right: parent?.right
    implicitHeight: bubble.height + controls.implicitHeight + 2

    HoverHandler {
        id: messageHover
    }

    component EditButton: RippleButton {
        id: editButtonRoot
        property string label
        implicitHeight: 32
        implicitWidth: editButtonLabel.implicitWidth + 28
        buttonRadius: Appearance.rounding.full
        borderWidth: 0
        contentItem: StyledText {
            id: editButtonLabel
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
            text: editButtonRoot.label
            font.pixelSize: Appearance.font.pixelSize.small
            color: editButtonRoot.toggled ? Appearance.colors.colOnPrimary : Appearance.colors.colOnLayer2
        }
    }

    StyledText { // Measures short user messages so their bubble hugs the text
        id: naturalWidth
        visible: false
        text: root.isUser ? (root.messageData?.content ?? "") : ""
        font.family: Appearance.font.family.reading
        font.pixelSize: Appearance.font.pixelSize.small
    }

    Rectangle { // You: bubble on the right. The model: plain text, full width.
        id: bubble
        anchors.right: parent.right
        anchors.top: parent.top
        width: root.isUser && !root.editing && !(root.messageData?.localFilePath?.length > 0)
            ? Math.min(root.width * 0.85, naturalWidth.implicitWidth + root.messagePadding * 2 + 24) : root.width
        height: columnLayout.implicitHeight + root.messagePadding * 2
        radius: Appearance.rounding.normal
        color: root.editing ? Appearance.colors.colLayer2Base : root.isUser ? Appearance.colors.colLayer3Base : "transparent"
        border.width: root.editing ? 1 : 0
        border.color: Appearance.colors.colOutline
    }

    function startEdit() {
        editArea.text = root.fullText;
        root.editing = true;
        editArea.forceActiveFocus();
        editArea.cursorPosition = editArea.length;
    }
    function cancelEdit() {
        root.editing = false;
        root.messageInputField?.forceActiveFocus();
    }
    function commitEdit() {
        const text = editArea.text.trim();
        if (text.length === 0 || (root.isUser && Ai.isGenerating)) return;
        root.editing = false;
        root.messageInputField?.forceActiveFocus();
        if (root.isUser) Ai.resendEdited(root.messageData, text);
        else Ai.saveEdit(root.messageData, text);
    }

    Connections {
        target: Ai
        function onEditRequested(message) {
            if (message === root.messageData) root.startEdit();
        }
    }

    // While editing, keep stray keys from jumping back to the main input
    Keys.onPressed: event => {
        if (root.editing || [Qt.Key_Control, Qt.Key_Shift, Qt.Key_Alt, Qt.Key_Meta].includes(event.key))
            event.accepted = true;
    }

    ColumnLayout { // Main layout of the whole thing
        id: columnLayout

        anchors.left: bubble.left
        anchors.right: bubble.right
        anchors.top: bubble.top
        anchors.margins: messagePadding
        spacing: root.contentSpacing

        Loader {
            Layout.fillWidth: true
            active: root.messageData?.localFilePath && root.messageData?.localFilePath.length > 0
            sourceComponent: AttachedFileIndicator {
                filePath: root.messageData?.localFilePath
                canRemove: false
            }
        }

        ColumnLayout { // Edit in place
            visible: root.editing
            Layout.fillWidth: true
            spacing: 6

            ScrollView {
                Layout.fillWidth: true
                Layout.preferredHeight: Math.min(editArea.implicitHeight, 380)
                StyledTextArea {
                    id: editArea
                    wrapMode: TextArea.Wrap
                    padding: 6
                    background: null
                    color: Appearance.colors.colOnLayer2
                    font.family: Appearance.font.family.reading
                    Keys.onPressed: event => {
                        const enter = event.key === Qt.Key_Return || event.key === Qt.Key_Enter;
                        const ctrl = event.modifiers & Qt.ControlModifier;
                        if (event.key === Qt.Key_Escape) {
                            root.cancelEdit();
                            event.accepted = true;
                        } else if ((enter && (ctrl || (root.isUser && !(event.modifiers & Qt.ShiftModifier)))) || (ctrl && event.key === Qt.Key_S)) {
                            root.commitEdit();
                            event.accepted = true;
                        }
                    }
                }
            }
            RowLayout {
                Layout.fillWidth: true
                spacing: 6
                StyledText {
                    Layout.fillWidth: true
                    Layout.leftMargin: 6
                    elide: Text.ElideRight
                    text: root.isUser ? Translation.tr("Replaces the replies below") : Translation.tr("Ctrl+Enter to save")
                    font.pixelSize: Appearance.font.pixelSize.smaller
                    color: "#8a8a8a"
                }
                EditButton {
                    label: Translation.tr("Cancel")
                    onClicked: root.cancelEdit()
                }
                EditButton {
                    label: root.isUser ? Translation.tr("Send again") : Translation.tr("Save")
                    toggled: true
                    enabled: editArea.text.trim().length > 0 && !(root.isUser && Ai.isGenerating)
                    onClicked: root.commitEdit()
                }
            }
        }

        ColumnLayout { // Message content
            id: messageContentColumnLayout
            visible: !root.editing
            spacing: 0

            RowLayout { // Waiting for the first word
                id: waiting
                property int seconds: 0
                visible: root.writing && root.messageBlocks.length === 0
                onVisibleChanged: waiting.seconds = 0
                Layout.leftMargin: 6
                Layout.topMargin: 4
                Layout.bottomMargin: 4
                spacing: 5

                Repeater {
                    model: 3
                    Rectangle {
                        id: dot
                        required property int index
                        implicitWidth: 7
                        implicitHeight: 7
                        radius: 3.5
                        color: Appearance.colors.colOnLayer2
                        opacity: 0.25
                        SequentialAnimation on opacity {
                            running: waiting.visible
                            loops: Animation.Infinite
                            PauseAnimation { duration: dot.index * 160 }
                            NumberAnimation { to: 1; duration: 280; easing.type: Easing.OutSine }
                            NumberAnimation { to: 0.25; duration: 420; easing.type: Easing.InSine }
                            PauseAnimation { duration: (2 - dot.index) * 160 + 100 }
                        }
                    }
                }
                StyledText { // Only when it's slow enough to wonder
                    Layout.leftMargin: 6
                    visible: waiting.seconds >= 3
                    text: Translation.tr("%1s").arg(waiting.seconds)
                    font.pixelSize: Appearance.font.pixelSize.smaller
                    color: "#8a8a8a"
                }
                Timer {
                    interval: 1000
                    repeat: true
                    running: waiting.visible
                    onTriggered: waiting.seconds++
                }
            }
            Repeater {
                model: ScriptModel { // Positions, not contents, so a growing block is updated instead of rebuilt
                    values: root.messageBlocks.map((_, i) => i)
                }
                delegate: Loader {
                    id: blockLoader
                    required property int modelData
                    readonly property var block: root.messageBlocks[modelData] ?? ({ type: "text", content: "" })
                    readonly property string blockType: block.type
                    Layout.fillWidth: true
                    sourceComponent: blockType === "code" ? codeComponent : blockType === "think" ? thinkComponent : textComponent

                    Component {
                        id: codeComponent
                        MessageCodeBlock {
                            renderMarkdown: root.renderMarkdown
                            enableMouseSelection: root.enableMouseSelection
                            segmentContent: blockLoader.block.content
                            segmentLang: blockLoader.block.lang ?? ""
                            messageData: root.messageData
                        }
                    }
                    Component {
                        id: thinkComponent
                        MessageThinkBlock {
                            renderMarkdown: root.renderMarkdown
                            enableMouseSelection: root.enableMouseSelection
                            segmentContent: blockLoader.block.content
                            messageData: root.messageData
                            done: root.messageData?.done ?? false
                            completed: blockLoader.block.completed ?? false
                        }
                    }
                    Component {
                        id: textComponent
                        MessageTextBlock {
                            renderMarkdown: root.renderMarkdown
                            enableMouseSelection: root.enableMouseSelection
                            segmentContent: blockLoader.block.content
                            messageData: root.messageData
                            done: root.messageData?.done ?? false
                            forceDisableChunkSplitting: root.fullText.includes("```")
                            showCaret: root.writing && blockLoader.modelData === root.messageBlocks.length - 1
                        }
                    }
                }
            }
        }

        Repeater { // Things actually done on the laptop. Text alone never gets this mark.
            model: root.messageData?.actions ?? []
            delegate: Rectangle {
                id: actionRow
                required property var modelData
                visible: !root.editing
                Layout.fillWidth: true
                implicitHeight: actionLayout.implicitHeight + 16
                radius: Appearance.rounding.small
                color: Appearance.colors.colLayer2Base
                RowLayout {
                    id: actionLayout
                    anchors.fill: parent
                    anchors.leftMargin: 12
                    anchors.rightMargin: 12
                    spacing: 10
                    MaterialSymbol {
                        text: actionRow.modelData.ok ? "check_circle" : "error"
                        iconSize: Appearance.font.pixelSize.larger
                        fill: 1
                        color: actionRow.modelData.ok ? Appearance.colors.colOnLayer2 : "#ff5555"
                    }
                    StyledText {
                        Layout.fillWidth: true
                        wrapMode: Text.Wrap
                        text: actionRow.modelData.result
                        color: Appearance.colors.colOnLayer2
                    }
                }
            }
        }

        Flow { // Annotations
            visible: root.messageData?.annotationSources?.length > 0
            spacing: 5
            Layout.fillWidth: true
            Layout.alignment: Qt.AlignLeft

            Repeater {
                model: ScriptModel {
                    values: root.messageData?.annotationSources || []
                }
                delegate: AnnotationSourceButton {
                    required property var modelData
                    displayText: modelData.text
                    url: modelData.url
                }
            }
        }

        Flow { // Search queries
            visible: root.messageData?.searchQueries?.length > 0
            spacing: 5
            Layout.fillWidth: true
            Layout.alignment: Qt.AlignLeft

            Repeater {
                model: ScriptModel {
                    values: root.messageData?.searchQueries || []
                }
                delegate: SearchQueryButton {
                    required property var modelData
                    query: modelData
                }
            }
        }

    }

    ButtonGroup { // Quiet until you point at the message
        id: controls
        anchors.top: bubble.bottom
        anchors.topMargin: 2
        anchors.right: root.isUser ? parent.right : undefined
        anchors.left: root.isUser ? undefined : parent.left
        spacing: 2
        opacity: !root.editing && !root.writing && (messageHover.hovered || copyButton.activated) ? 1 : 0
        enabled: opacity > 0
        Behavior on opacity {
            animation: Appearance.animation.elementMoveFast.numberAnimation.createObject(this)
        }

            AiMessageControlButton {
                id: regenButton
                buttonIcon: "refresh"
                visible: messageData?.role === 'assistant'

                onClicked: {
                    Ai.regenerate(root.messageIndex)
                }
                
                StyledToolTip {
                    text: Translation.tr("Regenerate")
                }
            }

            AiMessageControlButton {
                id: copyButton
                buttonIcon: activated ? "check" : "content_copy"

                onClicked: {
                    Quickshell.clipboardText = root.copyText
                    copyButton.activated = true
                    copyIconTimer.restart()
                }

                Timer {
                    id: copyIconTimer
                    interval: 1500
                    repeat: false
                    onTriggered: {
                        copyButton.activated = false
                    }
                }
                
                StyledToolTip {
                    text: root.isCoachedPrompt ? Translation.tr("Copy prompt (without the questions)") : Translation.tr("Copy")
                }
            }
            AiMessageControlButton {
                id: editButton
                visible: root.isUser || root.isAssistant
                enabled: root.messageData?.done ?? false
                buttonIcon: "edit"
                onClicked: root.startEdit()
                StyledToolTip {
                    text: root.isUser ? Translation.tr("Edit and send again") : Translation.tr("Edit")
                }
            }
            AiMessageControlButton {
                id: toggleMarkdownButton
                activated: !root.renderMarkdown
                buttonIcon: "code"
                onClicked: {
                    root.renderMarkdown = !root.renderMarkdown
                }
                StyledToolTip {
                    text: Translation.tr("View Markdown source")
                }
            }
            AiMessageControlButton {
                id: deleteButton
                buttonIcon: "close"
                onClicked: {
                    Ai.removeMessage(root.messageIndex)
                }
                StyledToolTip {
                    text: Translation.tr("Delete")
                }
            }
    }
}
