import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Quickshell.Io
import qs.Common
import qs.DCommon.Widgets as DCommon

Item {
    id: root

    property bool active: false
    property color panelColor: "#191b1f"
    property color controlColor: "#24272d"
    property color lineColor: "#3b4048"
    property color textColor: "#f1f3f8"
    property color mutedColor: "#a6aebd"
    property var notes: []
    property int revision: -1
    property bool editing: false
    property bool preview: false
    property bool confirmDelete: false
    property string editingId: ""
    property int editingVersion: 0
    property string originalText: ""
    property string operation: ""
    property var commandArgs: []
    property var queuedCommand: null
    readonly property bool mutationPending: queuedCommand !== null || (worker.running && operation !== "notes-read")
    property string errorText: ""
    readonly property int paperWidth: 210
    readonly property int paperHeight: 145
    property var dragNote: null
    property bool dragging: false
    property point dragStart: Qt.point(0, 0)
    property point originalPosition: Qt.point(0, 0)
    property point dragPosition: Qt.point(0, 0)
    property point pointerInView: Qt.point(0, 0)
    property string pendingId: ""
    property point pendingPosition: Qt.point(0, 0)
    readonly property real canvasWidth: Math.max(noteBoard.width, ...notes.map(note => (note.position?.x || 0) + paperWidth + 12), dragging ? dragPosition.x + paperWidth + 12 : 0, pendingId ? pendingPosition.x + paperWidth + 12 : 0)
    readonly property real canvasHeight: Math.max(noteBoard.height, ...notes.map(note => (note.position?.y || 0) + paperHeight + 12), dragging ? dragPosition.y + paperHeight + 12 : 0, pendingId ? pendingPosition.y + paperHeight + 12 : 0)

    function colorIndex(id) {
        let sum = 0;
        for (let i = 0; i < id.length; i++)
            sum += id.charCodeAt(i);
        return sum % 3;
    }

    function notePosition(note) {
        if (dragNote?.id === note.id && dragging)
            return dragPosition;
        if (pendingId === note.id)
            return pendingPosition;
        return Qt.point(note.position?.x || 0, note.position?.y || 0);
    }

    function beginNoteDrag(note, point) {
        dragNote = note;
        dragging = false;
        dragStart = point;
        originalPosition = notePosition(note);
        dragPosition = originalPosition;
    }

    function trackNoteDrag(point) {
        if (!dragNote)
            return;
        pointerInView = Qt.point(point.x - noteBoard.contentX, point.y - noteBoard.contentY);
        const dx = point.x - dragStart.x;
        const dy = point.y - dragStart.y;
        if (!dragging && Math.hypot(dx, dy) < 6)
            return;
        dragging = true;
        dragPosition = Qt.point(Math.max(0, Math.min(100000, originalPosition.x + dx)), Math.max(0, Math.min(100000, originalPosition.y + dy)));
    }

    function endNoteDrag(point, commit) {
        const note = dragNote;
        if (!note)
            return;
        if (dragging && commit) {
            trackNoteDrag(point);
            pendingId = note.id;
            pendingPosition = Qt.point(Math.round(dragPosition.x), Math.round(dragPosition.y));
            if (!run("note-move", [note.id, String(pendingPosition.x), String(pendingPosition.y)]))
                pendingId = "";
        } else if (commit) {
            openNote(note);
        }
        dragNote = null;
        dragging = false;
    }

    function run(action, args) {
        if (root.queuedCommand || worker.running) {
            if (action !== "notes-read" && !root.queuedCommand && root.operation === "notes-read") {
                root.queuedCommand = { action: action, args: args };
                return true;
            }
            if (action !== "notes-read")
                root.errorText = "Дождись завершения сохранения.";
            return false;
        }
        root.operation = action;
        root.commandArgs = args;
        worker.running = true;
        return true;
    }

    function drainCommand() {
        if (!worker.running && root.queuedCommand) {
            const queued = root.queuedCommand;
            root.queuedCommand = null;
            root.run(queued.action, queued.args);
        }
    }

    function openNote(note) {
        editingId = note ? note.id : "note-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
        editingVersion = note ? note.version : 0;
        preview = false;
        confirmDelete = false;
        errorText = "";
        editing = true;
        originalText = note ? note.markdown : "";
        editor.text = originalText;
        editor.cursorPosition = editor.length;
        Qt.callLater(() => editor.forceActiveFocus());
    }

    function saveNote() {
        if (!editor.text.trim())
            return;
        run("note-save", [editingId, String(editingVersion), editor.text]);
    }

    function insertMarkdown(text) {
        editor.insert(editor.cursorPosition, text);
        editor.forceActiveFocus();
    }

    Process {
        id: worker
        command: [Paths.strip(Qt.resolvedUrl("kontur-widget")), root.operation].concat(root.commandArgs)
        onRunningChanged: if (!running) Qt.callLater(root.drainCommand)
        stdout: StdioCollector { id: output }
        stderr: StdioCollector { id: errors }
        onExited: code => {
            Qt.callLater(root.drainCommand);
            if (code !== 0) {
                root.pendingId = "";
                root.errorText = errors.text.trim() || "Не удалось сохранить заметку";
                console.warn("Kontur notes " + root.operation + ": " + root.errorText);
                return;
            }
            try {
                const snapshot = JSON.parse(output.text);
                if (snapshot.version !== root.revision) {
                    root.notes = snapshot.notes || [];
                    root.revision = snapshot.version;
                }
                if (root.operation === "note-move") {
                    root.pendingId = "";
                    root.errorText = "";
                } else if (root.operation !== "notes-read") {
                    root.editing = false;
                    root.confirmDelete = false;
                    root.errorText = "";
                }
            } catch (error) {
                root.pendingId = "";
                root.errorText = "Не удалось прочитать заметки";
                console.warn("Kontur notes: " + error);
            }
        }
    }

    Timer {
        interval: 1800
        running: root.active
        repeat: true
        triggeredOnStart: true
        onTriggered: { if (root.queuedCommand) root.drainCommand(); else if (!worker.running && !root.dragNote) root.run("notes-read", []); }
    }

    Timer {
        interval: 35
        running: root.dragging
        repeat: true
        onTriggered: {
            const point = root.pointerInView;
            if (point.x < 0 || point.x > noteBoard.width || point.y < 0 || point.y > noteBoard.height)
                return;
            const dx = point.x < 20 ? -8 : point.x > noteBoard.width - 20 ? 8 : 0;
            const dy = point.y < 20 ? -8 : point.y > noteBoard.height - 20 ? 8 : 0;
            if (!dx && !dy)
                return;
            const beforeX = noteBoard.contentX;
            const beforeY = noteBoard.contentY;
            noteBoard.contentX = Math.max(0, Math.min(noteBoard.contentWidth - noteBoard.width, beforeX + dx));
            noteBoard.contentY = Math.max(0, Math.min(noteBoard.contentHeight - noteBoard.height, beforeY + dy));
            if (beforeX !== noteBoard.contentX || beforeY !== noteBoard.contentY)
                root.trackNoteDrag(Qt.point(point.x + noteBoard.contentX, point.y + noteBoard.contentY));
        }
    }

    component NoteButton: Button {
        id: control
        font.pixelSize: 12
        padding: 7
        contentItem: Text {
            text: control.text
            font: control.font
            color: control.enabled ? root.textColor : root.mutedColor
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
        }
        background: Rectangle {
            radius: 6
            color: control.hovered ? root.lineColor : root.controlColor
            border.color: root.lineColor
        }
    }

    ColumnLayout {
        anchors.fill: parent
        spacing: 7

        RowLayout {
            Layout.fillWidth: true
            visible: !root.editing
            Text {
                text: "Заметки · " + root.notes.length
                color: root.mutedColor
                font.pixelSize: 12
                Layout.fillWidth: true
            }
            NoteButton {
                text: "+ Заметка"
                implicitHeight: 30
                onClicked: root.openNote(null)
            }
        }

        Flickable {
            id: noteBoard
            visible: !root.editing
            Layout.fillWidth: true
            Layout.fillHeight: true
            clip: true
            contentWidth: root.canvasWidth
            contentHeight: root.canvasHeight
            boundsBehavior: Flickable.StopAtBounds
            flickableDirection: Flickable.HorizontalAndVerticalFlick
            ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }
            ScrollBar.horizontal: ScrollBar { policy: ScrollBar.AsNeeded }

            Item {
                id: canvas
                width: noteBoard.contentWidth
                height: noteBoard.contentHeight
                Repeater {
                    model: root.notes
                    Item {
                        id: noteCard
                        required property var modelData
                        required property int index
                        readonly property point position: root.notePosition(modelData)
                        readonly property bool moving: (root.dragging && root.dragNote?.id === modelData.id) || root.pendingId === modelData.id
                        x: position.x
                        y: position.y
                        width: root.paperWidth
                        height: root.paperHeight
                        z: moving ? root.notes.length + 1 : root.notes.length - index
                        scale: moving ? 1.025 : 1
                        Behavior on scale { NumberAnimation { duration: 110 } }
                        Rectangle {
                            anchors.fill: paper
                            anchors.topMargin: 3
                            anchors.leftMargin: 2
                            anchors.rightMargin: -2
                            anchors.bottomMargin: -3
                            color: "#50000000"
                            radius: 7
                        }
                        Rectangle {
                            id: paper
                            anchors.fill: parent
                            radius: 6
                            gradient: Gradient {
                                GradientStop { position: 0; color: ["#fff3cb", "#fff2dc", "#edf4d7"][root.colorIndex(noteCard.modelData.id)] }
                                GradientStop { position: 1; color: ["#ead9a7", "#eadcc0", "#d8e5b8"][root.colorIndex(noteCard.modelData.id)] }
                            }
                            border.color: noteCard.moving || noteMouse.containsMouse ? "#fae9b6" : "#bda979"
                            clip: true
                            Rectangle {
                                width: parent.width - 22
                                height: 1
                                x: 11
                                y: 23
                                color: "#287b663f"
                            }
                            Text {
                                anchors.fill: parent
                                anchors.topMargin: 11
                                anchors.leftMargin: 12
                                anchors.rightMargin: 12
                                anchors.bottomMargin: 9
                                text: noteCard.modelData.markdown
                                textFormat: Text.MarkdownText
                                wrapMode: Text.Wrap
                                color: "#382c20"
                                font.pixelSize: 13
                                clip: true
                            }
                            DCommon.DIcon {
                                anchors.top: parent.top
                                anchors.right: parent.right
                                anchors.margins: 6
                                name: "edit"
                                size: 14
                                color: "#8a704a"
                                visible: noteMouse.containsMouse && !root.dragging
                            }
                            MouseArea {
                                id: noteMouse
                                anchors.fill: parent
                                hoverEnabled: true
                                enabled: !root.mutationPending || root.dragNote?.id === noteCard.modelData.id
                                cursorShape: root.dragging ? Qt.ClosedHandCursor : Qt.OpenHandCursor
                                preventStealing: true
                                onPressed: mouse => root.beginNoteDrag(noteCard.modelData, mapToItem(canvas, mouse.x, mouse.y))
                                onPositionChanged: mouse => { if (pressed) root.trackNoteDrag(mapToItem(canvas, mouse.x, mouse.y)); }
                                onReleased: mouse => root.endNoteDrag(mapToItem(canvas, mouse.x, mouse.y), true)
                                onCanceled: root.endNoteDrag(Qt.point(0, 0), false)
                            }
                        }
                    }
                }
                Rectangle {
                    visible: root.notes.length === 0
                    x: 8
                    y: 8
                    width: root.paperWidth
                    height: root.paperHeight
                    radius: 6
                    gradient: Gradient {
                        GradientStop { position: 0; color: "#fff3cb" }
                        GradientStop { position: 1; color: "#ead9a7" }
                    }
                    border.color: "#bda979"
                    Column {
                        anchors.centerIn: parent
                        spacing: 6
                        DCommon.DIcon {
                            anchors.horizontalCenter: parent.horizontalCenter
                            name: "note_add"
                            size: 26
                            color: "#8a704a"
                        }
                        Text { text: "Новая заметка"; font.pixelSize: 13; color: "#382c20" }
                    }
                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.openNote(null)
                    }
                }
            }
        }

        RowLayout {
            visible: root.editing
            Layout.fillWidth: true
            spacing: 5
            NoteButton {
                text: "←"
                implicitWidth: 32
                enabled: !root.mutationPending
                ToolTip.visible: hovered
                ToolTip.text: "Назад с сохранением изменений"
                onClicked: {
                    if (editor.text.trim() && editor.text !== root.originalText)
                        root.saveNote();
                    else {
                        root.editing = false;
                        root.confirmDelete = false;
                    }
                }
            }
            NoteButton { text: "#"; visible: !root.preview; enabled: !root.mutationPending; implicitWidth: 32; onClicked: root.insertMarkdown("# "); ToolTip.visible: hovered; ToolTip.text: "Заголовок" }
            NoteButton { text: "•"; visible: !root.preview; enabled: !root.mutationPending; implicitWidth: 32; onClicked: root.insertMarkdown("- "); ToolTip.visible: hovered; ToolTip.text: "Список" }
            NoteButton { text: "☐"; visible: !root.preview; enabled: !root.mutationPending; implicitWidth: 32; onClicked: root.insertMarkdown("- [ ] "); ToolTip.visible: hovered; ToolTip.text: "Список дел" }
            Item { Layout.fillWidth: true }
            NoteButton { text: root.preview ? "Редактор" : "Просмотр"; onClicked: root.preview = !root.preview; implicitHeight: 30 }
            NoteButton {
                visible: root.editingVersion > 0
                text: root.confirmDelete ? "Удалить?" : "×"
                enabled: !root.mutationPending
                onClicked: {
                    if (root.confirmDelete)
                        root.run("note-delete", [root.editingId, String(root.editingVersion)]);
                    else
                        root.confirmDelete = true;
                }
                ToolTip.visible: hovered
                ToolTip.text: "Удалить заметку"
            }
            NoteButton {
                text: "Сохранить"
                enabled: !root.mutationPending && editor.text.trim().length > 0
                onClicked: root.saveNote()
            }
        }

        Rectangle {
            visible: root.editing
            Layout.fillWidth: true
            Layout.fillHeight: true
            radius: 7
            color: "#f7ebc8"
            border.color: "#cdbb8b"
            clip: true
            ScrollView {
                anchors.fill: parent
                visible: !root.preview
                clip: true
                TextArea {
                    id: editor
                    readOnly: root.mutationPending
                    leftPadding: 14
                    rightPadding: 14
                    topPadding: 12
                    bottomPadding: 12
                    font.pixelSize: 14
                    color: "#392e22"
                    placeholderTextColor: "#917c5c"
                    placeholderText: "# Заголовок\n\n- Первый пункт\n- Второй пункт"
                    textFormat: TextEdit.PlainText
                    wrapMode: TextEdit.Wrap
                    selectByMouse: true
                    selectionColor: "#d9c082"
                    selectedTextColor: "#392e22"
                    background: null
                    Keys.onPressed: event => {
                        if ((event.modifiers & Qt.ControlModifier) && event.key === Qt.Key_S) {
                            root.saveNote();
                            event.accepted = true;
                        }
                    }
                }
            }
            ScrollView {
                id: previewScroll
                anchors.fill: parent
                visible: root.preview
                clip: true
                contentWidth: availableWidth
                contentHeight: previewText.implicitHeight + 24
                Text {
                    id: previewText
                    x: 14
                    y: 12
                    width: previewScroll.availableWidth - 28
                    text: editor.text
                    textFormat: Text.MarkdownText
                    wrapMode: Text.Wrap
                    color: "#392e22"
                    font.pixelSize: 14
                }
            }
        }

        RowLayout {
            visible: root.errorText !== ""
            Layout.fillWidth: true
            Text {
                text: root.errorText
                Layout.fillWidth: true
                color: "#ff9d9d"
                font.pixelSize: 11
                wrapMode: Text.Wrap
            }
            NoteButton { text: "×"; onClicked: root.errorText = "" }
        }
    }
}
