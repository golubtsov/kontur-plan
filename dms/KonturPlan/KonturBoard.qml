import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Quickshell
import Quickshell.Io
import qs.Common
import qs.Services
import qs.Modules.Plugins
import qs.DCommon.Widgets as DCommon

DesktopPluginComponent {
    id: root

    minWidth: collapsed ? 116 : 480
    minHeight: collapsed ? 36 : 250
    widgetWidth: 660
    widgetHeight: 400
    property real defaultWidth: 660
    property real defaultHeight: 400
    property bool acceptsKeyboardFocus: !collapsed
    readonly property bool collapsed: pluginData.konturCollapsed === true
    property var screen: null
    property string section: "board"
    property bool resizing: false
    property point resizeOrigin: Qt.point(0, 0)
    property real resizePendingWidth: 0
    property real resizePendingHeight: 0
    property real resizeAppliedWidth: 0
    property real resizeAppliedHeight: 0
    readonly property string positionKey: instanceData?.config?.syncPositionAcrossScreens ? "_synced" : SettingsData.getScreenDisplayName(screen)
    readonly property var storedGeometry: SessionData.desktopWidgetInstancePositions[instanceId]?.[positionKey] || {}
    readonly property bool resizeFromLeft: storedGeometry.anchorX === "end"
    readonly property bool resizeFromTop: storedGeometry.anchorY === "end"
    property var snapshot: ({ projects: [], standalone_tasks: [] })
    property int revision: -1
    property string filter: "all"
    property string errorText: ""
    property string operation: ""
    property var commandArgs: []
    property var queuedCommand: null
    readonly property bool mutationPending: queuedCommand !== null || (worker.running && operation !== "read")
    property var dragCard: null
    property bool dragging: false
    property real dragStartX: 0
    property real dragStartY: 0
    property real dragX: 0
    property real dragY: 0
    property real dragWidth: 0
    property var dropLocation: null
    readonly property string dropStatus: dropLocation?.status || ""
    property string recentlyMovedId: ""
    readonly property var styleOptions: [
        { key: "material", label: "Material" },
        { key: "glass", label: "Стекло" },
        { key: "contrast", label: "Контраст" }
    ]
    readonly property string visualStyle: styleOptions.some(item => item.key === pluginData.konturStyle) ? pluginData.konturStyle : "glass"
    readonly property bool glass: visualStyle === "glass"
    readonly property bool contrast: visualStyle === "contrast"
    readonly property color panelColor: glass ? "#19202a" : contrast ? "#11171d" : "#191b1f"
    readonly property color panelBottomColor: glass ? "#10151c" : panelColor
    readonly property color columnColor: glass ? "#17202a" : contrast ? "#111c25" : "#1d2025"
    readonly property color cardColor: glass ? "#28313d" : contrast ? "#181e25" : "#292c32"
    readonly property color controlColor: glass ? "#242d38" : contrast ? "#1b242c" : "#24272d"
    readonly property color lineColor: glass ? "#515966" : contrast ? "#475561" : "#3b4048"
    readonly property color textColor: "#f1f3f8"
    readonly property color mutedColor: "#a6aebd"
    readonly property var columns: [
        { status: "todo", label: "Входящие", icon: "inbox" },
        { status: "in_progress", label: "В работе", icon: "construction" },
        { status: "done", label: "Готово", icon: "check_circle" }
    ]
    readonly property var projects: (snapshot.projects || []).filter(p => !p.paused)
    readonly property var projectOptions: [{ key: "all", label: "Все проекты" }, { key: "unassigned", label: "Без проекта" }].concat(projects.map(p => ({ key: "project:" + p.id, label: p.name })))
    readonly property var selectedProject: projects.find(p => filter === "project:" + p.id)
    readonly property string effectiveFilter: selectedProject ? filter : filter === "unassigned" ? filter : "all"
    readonly property var visibleCards: {
        const result = [];
        if (!selectedProject) {
            for (const task of snapshot.standalone_tasks || [])
                result.push({ task: task, project: null });
        }
        if (effectiveFilter !== "unassigned") {
            for (const project of projects) {
                if (selectedProject && selectedProject.id !== project.id)
                    continue;
                for (const task of project.tasks || [])
                    result.push({ task: task, project: project });
            }
        }
        const ordered = new Map((snapshot.board_order || []).map((id, index) => [id, index]));
        return result.map((card, index) => ({ card: card, index: index })).sort((a, b) =>
            (ordered.get(a.card.task.id) ?? ordered.size + a.index) - (ordered.get(b.card.task.id) ?? ordered.size + b.index)).map(item => item.card);
    }

    onInstanceIdChanged: Qt.callLater(() => {
        if (!root.instanceId || root.lockScreen || root.pluginData.konturPositionInitialized === true)
            return;
        if (root.instanceData?.config?.syncPositionAcrossScreens) {
            SessionData.updateDesktopWidgetInstancePosition(root.instanceId, "_synced", {
                width: 660, height: 400, x: 0.015, y: 0.06, anchorX: "end", anchorY: "start"
            });
        }
        root.setData("konturPositionInitialized", true);
    })

    onCollapsedChanged: Qt.callLater(applyCollapsed)
    onRequestResizeChanged: Qt.callLater(applyCollapsed)

    function applyCollapsed() {
        if (!root.instanceId || root.lockScreen || !root.requestResize || !root.clearResize)
            return;
        if (root.collapsed) {
            root.resizing = false;
            root.dragCard = null;
            root.dragging = false;
            root.dropLocation = null;
            root.requestResize(116, 36);
        } else {
            root.clearResize();
        }
        collapseGeometryCheck.restart();
    }

    Timer {
        id: collapseGeometryCheck
        interval: 180
        onTriggered: console.info("Kontur widget collapsed=" + root.collapsed + " size=" + root.width + "x" + root.height)
    }

    Loader {
        active: root.instanceId !== "" && root.screen !== null && !root.lockScreen
        sourceComponent: Component {
            IpcHandler {
                target: "konturWidget_" + root.instanceId + "_" + (root.screen?.name || "screen").replace(/[^a-zA-Z0-9_]/g, "_")
                function collapse(): string {
                    root.setData("konturCollapsed", true);
                    return "collapsed";
                }
                function expand(): string {
                    root.setData("konturCollapsed", false);
                    return "expanded";
                }
                function status(): string {
                    return JSON.stringify({ collapsed: root.collapsed, width: root.width, height: root.height });
                }
            }
        }
    }

    function statusOf(task) {
        if (task.status)
            return task.status;
        const spent = (task.logs || []).reduce((total, entry) => total + entry.min, 0);
        return spent >= task.minutes ? "done" : spent > 0 ? "in_progress" : "todo";
    }

    function statusColor(status) {
        switch (status) {
        case "todo": return Qt.rgba(0.28, 0.65, 1, 1);
        case "in_progress": return Qt.rgba(1, 0.70, 0.24, 1);
        case "done": return Qt.rgba(0.26, 0.87, 0.54, 1);
        default: return Qt.rgba(0.50, 0.55, 0.66, 1);
        }
    }

    function mix(base, accent, amount) {
        return Qt.rgba(base.r * (1 - amount) + accent.r * amount,
                       base.g * (1 - amount) + accent.g * amount,
                       base.b * (1 - amount) + accent.b * amount, 1);
    }

    function alpha(color, opacity) {
        return Qt.rgba(color.r, color.g, color.b, opacity);
    }

    function projectColor(project) {
        if (!project)
            return root.mutedColor;
        return ["#c4a9ff", "#86beff", "#78d9c4", "#ffb67e"][project.category] || root.mutedColor;
    }

    function beginResize(point) {
        if (!requestResize || !instanceId)
            return;
        resizing = true;
        resizeOrigin = point;
        resizePendingWidth = width;
        resizePendingHeight = height;
        resizeAppliedWidth = width;
        resizeAppliedHeight = height;
    }

    function trackResize(point) {
        if (!resizing)
            return;
        const dx = point.x - resizeOrigin.x;
        const dy = point.y - resizeOrigin.y;
        // The handle moves with the layer-shell surface. Measuring relative to it
        // also works when Wayland does not provide global window coordinates.
        const horizontalScale = storedGeometry.anchorX === "center" ? 2 : 1;
        const verticalScale = storedGeometry.anchorY === "center" ? 2 : 1;
        resizePendingWidth = Math.round(Math.max(minWidth, Math.min(screen?.width || 1920, width + (resizeFromLeft ? -dx : dx) * horizontalScale)));
        resizePendingHeight = Math.round(Math.max(minHeight, Math.min(screen?.height || 1080, height + (resizeFromTop ? -dy : dy) * verticalScale)));
    }

    function applyResize() {
        if (resizeAppliedWidth === resizePendingWidth && resizeAppliedHeight === resizePendingHeight)
            return;
        resizeAppliedWidth = resizePendingWidth;
        resizeAppliedHeight = resizePendingHeight;
        requestResize(resizeAppliedWidth, resizeAppliedHeight);
    }

    function endResize(commit) {
        if (!resizing)
            return;
        resizing = false;
        if (commit) {
            applyResize();
            SessionData.updateDesktopWidgetInstancePosition(instanceId, positionKey, { width: resizePendingWidth, height: resizePendingHeight });
        }
        if (clearResize)
            Qt.callLater(clearResize);
    }

    Timer {
        interval: 16
        running: root.resizing
        repeat: true
        onTriggered: root.applyResize()
    }

    function run(action, args) {
        if (root.queuedCommand || worker.running) {
            if (action !== "read" && !root.queuedCommand && root.operation === "read") {
                root.queuedCommand = { action: action, args: args };
                return true;
            }
            if (action !== "read")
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

    function capture() {
        const name = draft.text.trim();
        if (!name)
            return;
        const id = "widget-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
        run("add", [id, name, selectedProject ? selectedProject.id : ""]);
    }

    function columnAt(x, y) {
        const point = board.mapFromItem(root, x, y);
        if (point.y < 0 || point.y > board.height)
            return null;
        for (let index = 0; index < columnRepeater.count; index++) {
            const column = columnRepeater.itemAt(index);
            if (column && point.x >= column.x && point.x <= column.x + column.width)
                return column;
        }
        return null;
    }

    function placementAt(x, y, draggedId) {
        const column = columnAt(x, y);
        if (!column)
            return null;
        const list = column.cardList;
        const point = list.contentItem.mapFromItem(root, x, y);
        let last = null;
        for (let index = 0; index < column.cards.length; index++) {
            const card = column.cards[index];
            const item = list.itemAtIndex(index);
            if (card.task.id === draggedId || !item)
                continue;
            if (point.y < item.y + item.height / 2)
                return { status: column.status, position: "before", anchor: card.task.id };
            last = card;
        }
        return { status: column.status, position: last ? "after" : "end", anchor: last ? last.task.id : "" };
    }

    function beginDrag(card, point, width) {
        dragCard = card;
        dragStartX = point.x;
        dragStartY = point.y;
        dragWidth = width;
        dragging = false;
    }

    function trackDrag(point) {
        if (!dragCard)
            return;
        if (!dragging && Math.hypot(point.x - dragStartX, point.y - dragStartY) < 7)
            return;
        dragging = true;
        dragX = point.x;
        dragY = point.y;
        dropLocation = placementAt(point.x, point.y, dragCard.task.id);
    }

    function endDrag(point, commit) {
        const card = dragCard;
        const destination = commit && dragging && card ? placementAt(point.x, point.y, card.task.id) : null;
        dragCard = null;
        dragging = false;
        dropLocation = null;
        if (card && destination && (destination.anchor || destination.status !== statusOf(card.task)))
            run("move", [card.task.id, destination.status, destination.position, destination.anchor]);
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
                root.errorText = errors.text.trim() || "Не удалось открыть доску";
                console.warn("Kontur Plan " + root.operation + ": " + root.errorText);
                return;
            }
            try {
                const data = JSON.parse(output.text);
                if (data.version !== root.revision) {
                    root.snapshot = data.state || { projects: [], standalone_tasks: [] };
                    root.revision = data.version;
                }
                if (root.operation === "add")
                    draft.clear();
                if (root.operation === "move") {
                    root.recentlyMovedId = root.commandArgs[0] || "";
                    moveFeedback.restart();
                }
                if (root.operation !== "read")
                    root.errorText = "";
            } catch (error) {
                root.errorText = "Не удалось прочитать доску";
                console.warn("Kontur Plan " + root.operation + ": " + error);
            }
        }
    }

    Timer {
        id: moveFeedback
        interval: 600
        onTriggered: root.recentlyMovedId = ""
    }

    Timer {
        interval: 1800
        running: root.visible && !root.lockScreen && !root.collapsed && root.section === "board"
        repeat: true
        triggeredOnStart: true
        onTriggered: { if (root.queuedCommand) root.drainCommand(); else if (!root.dragCard && !worker.running) root.run("read", []); }
    }

    Timer {
        interval: 35
        running: root.dragging
        repeat: true
        onTriggered: {
            const column = root.columnAt(root.dragX, root.dragY);
            if (!column || !root.dragCard)
                return;
            const list = column.cardList;
            const point = list.mapFromItem(root, root.dragX, root.dragY);
            if (point.y < 0 || point.y > list.height)
                return;
            const step = point.y < 24 ? -8 : point.y > list.height - 24 ? 8 : 0;
            const maximum = Math.max(list.originY, list.originY + list.contentHeight - list.height);
            if (step) {
                list.contentY = Math.max(list.originY, Math.min(maximum, list.contentY + step));
                root.dropLocation = root.placementAt(root.dragX, root.dragY, root.dragCard.task.id);
            }
        }
    }

    component WidgetButton: Button {
        id: control
        property bool selected: false
        font.pixelSize: 15
        contentItem: Text {
            text: control.text
            font: control.font
            color: control.enabled ? root.textColor : root.mutedColor
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
        }
        background: Rectangle {
            radius: 7
            color: control.selected || control.down || control.hovered ? root.mix(root.controlColor, root.statusColor("todo"), 0.16) : root.controlColor
            border.color: control.selected || (control.hovered && control.enabled) ? root.statusColor("todo") : root.lineColor
            Behavior on color { ColorAnimation { duration: 130 } }
            Behavior on border.color { ColorAnimation { duration: 130 } }
        }
    }

    component HeaderAction: Rectangle {
        id: control
        property string hint: ""
        signal activated
        Layout.preferredWidth: 30
        Layout.minimumWidth: 30
        Layout.preferredHeight: 30
        Layout.minimumHeight: 30
        radius: 7
        color: actionMouse.containsMouse ? root.mix(root.controlColor, root.statusColor("todo"), 0.16) : root.controlColor
        border.color: actionMouse.containsMouse || activeFocus ? root.statusColor("todo") : root.lineColor
        activeFocusOnTab: true
        Accessible.name: hint
        Accessible.role: Accessible.Button
        Accessible.onPressAction: control.activated()
        ToolTip.visible: actionMouse.containsMouse
        ToolTip.text: hint
        Keys.onReturnPressed: control.activated()
        Keys.onSpacePressed: control.activated()
        MouseArea {
            id: actionMouse
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: control.activated()
        }
    }

    component WidgetSelector: ComboBox {
        id: selector
        font.pixelSize: 12
        textRole: "label"
        valueRole: "key"
        contentItem: Text {
            leftPadding: 9
            rightPadding: 22
            text: selector.displayText
            font: selector.font
            color: root.textColor
            verticalAlignment: Text.AlignVCenter
            elide: Text.ElideRight
        }
        indicator: DCommon.DIcon {
            x: selector.width - width - 7
            y: (selector.height - height) / 2
            name: "expand_more"
            size: 16
            color: root.mutedColor
        }
        background: Rectangle {
            radius: 7
            color: root.controlColor
            border.color: selector.hovered || selector.popup.visible ? root.statusColor("todo") : root.lineColor
            Behavior on color { ColorAnimation { duration: 150 } }
        }
        delegate: ItemDelegate {
            id: option
            required property var modelData
            required property int index
            width: selector.width
            text: modelData.label
            highlighted: selector.highlightedIndex === index
            contentItem: Text {
                text: option.text
                color: root.textColor
                font.pixelSize: 12
                verticalAlignment: Text.AlignVCenter
                elide: Text.ElideRight
            }
            background: Rectangle {
                color: option.highlighted ? root.mix(root.controlColor, root.statusColor("todo"), 0.22) : root.controlColor
            }
        }
        popup.background: Rectangle {
            color: root.controlColor
            radius: 7
            border.color: root.lineColor
        }
    }

    Rectangle {
        anchors.fill: parent
        radius: 12
        gradient: Gradient {
            GradientStop { position: 0; color: root.panelColor; Behavior on color { ColorAnimation { duration: 180 } } }
            GradientStop { position: 1; color: root.panelBottomColor; Behavior on color { ColorAnimation { duration: 180 } } }
        }
        border.color: root.lineColor
        border.width: 1
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 12
        spacing: 9
        visible: !root.collapsed
        enabled: !root.collapsed

        RowLayout {
            Layout.fillWidth: true
            spacing: 5
            Rectangle {
                id: appIcon
                Layout.preferredWidth: 30
                Layout.minimumWidth: 30
                Layout.preferredHeight: 30
                Layout.minimumHeight: 30
                radius: 7
                color: iconMouse.containsMouse ? root.controlColor : "transparent"
                Accessible.name: "Переместить или изменить размер виджета"
                ToolTip.visible: iconMouse.containsMouse
                ToolTip.text: "Размер и положение виджета"
                Image {
                    id: logo
                    anchors.centerIn: parent
                    width: 24
                    height: 24
                    source: Qt.resolvedUrl("icon.png")
                    fillMode: Image.PreserveAspectFit
                    smooth: true
                }
                Canvas {
                    anchors.centerIn: parent
                    width: 24
                    height: 24
                    visible: logo.status !== Image.Ready
                    onPaint: {
                        const ctx = getContext("2d");
                        ctx.clearRect(0, 0, width, height);
                        ctx.strokeStyle = "#b79aff";
                        ctx.lineWidth = 2;
                        ctx.lineJoin = "round";
                        ctx.lineCap = "round";
                        ctx.beginPath();
                        ctx.moveTo(12, 2); ctx.lineTo(22, 7); ctx.lineTo(12, 12); ctx.lineTo(2, 7); ctx.closePath();
                        ctx.moveTo(2, 12); ctx.lineTo(12, 17); ctx.lineTo(22, 12);
                        ctx.moveTo(2, 17); ctx.lineTo(12, 22); ctx.lineTo(22, 17);
                        ctx.stroke();
                    }
                }
                MouseArea {
                    id: iconMouse
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    onClicked: DesktopWidgetRegistry.startEditing(root.screen, false)
                }
            }
            WidgetButton {
                text: "Доска"
                implicitWidth: 58
                implicitHeight: 30
                font.pixelSize: 12
                selected: root.section === "board"
                onClicked: root.section = "board"
            }
            WidgetButton {
                text: "Заметки"
                implicitWidth: 72
                implicitHeight: 30
                font.pixelSize: 12
                selected: root.section === "notes"
                onClicked: root.section = "notes"
            }
            Item { Layout.fillWidth: true }
            WidgetSelector {
                id: projectFilter
                visible: root.section === "board"
                Layout.preferredWidth: Math.min(170, root.width * 0.25)
                Layout.preferredHeight: 32
                model: root.projectOptions
                currentIndex: Math.max(0, root.projectOptions.findIndex(item => item.key === root.effectiveFilter))
                onActivated: root.filter = currentValue
                Accessible.name: "Фильтр проектов"
            }
            WidgetSelector {
                id: stylePicker
                Layout.preferredWidth: Math.min(107, root.width * 0.19)
                Layout.preferredHeight: 32
                model: root.styleOptions
                currentIndex: Math.max(0, root.styleOptions.findIndex(item => item.key === root.visualStyle))
                onActivated: root.setData("konturStyle", currentValue)
                Accessible.name: "Стиль оформления"
                ToolTip.visible: hovered
                ToolTip.text: "Стиль оформления"
            }
            HeaderAction {
                hint: "Открыть приложение"
                onActivated: Quickshell.execDetached(["gtk-launch", "Kontur Plan.desktop"])
                Canvas {
                    anchors.centerIn: parent
                    width: 18
                    height: 18
                    onPaint: {
                        const ctx = getContext("2d");
                        ctx.clearRect(0, 0, width, height);
                        ctx.strokeStyle = "#f1f3f8";
                        ctx.lineWidth = 1.6;
                        ctx.lineJoin = "round";
                        ctx.lineCap = "round";
                        ctx.beginPath();
                        ctx.moveTo(9, 3); ctx.lineTo(3, 3); ctx.lineTo(3, 15); ctx.lineTo(15, 15); ctx.lineTo(15, 9);
                        ctx.moveTo(9, 9); ctx.lineTo(15, 3);
                        ctx.moveTo(11, 3); ctx.lineTo(15, 3); ctx.lineTo(15, 7);
                        ctx.stroke();
                    }
                }
            }
            HeaderAction {
                hint: "Свернуть виджет"
                onActivated: root.setData("konturCollapsed", true)
                Rectangle {
                    anchors.centerIn: parent
                    width: 14
                    height: 2
                    radius: 1
                    color: root.textColor
                }
            }
        }

        RowLayout {
            visible: root.section === "board"
            Layout.fillWidth: true
            spacing: 6
            TextField {
                id: draft
                Layout.fillWidth: true
                Layout.preferredHeight: 32
                placeholderText: root.selectedProject ? "Новый этап…" : "Записать мысль…"
                font.pixelSize: 12
                color: root.textColor
                placeholderTextColor: root.mutedColor
                selectionColor: root.statusColor("todo")
                selectedTextColor: root.panelColor
                background: Rectangle {
                    radius: 6
                    color: root.controlColor
                    border.color: draft.activeFocus ? root.statusColor("todo") : root.lineColor
                    Behavior on border.color { ColorAnimation { duration: 150 } }
                }
                maximumLength: 100
                readOnly: root.mutationPending
                onAccepted: root.capture()
            }
            WidgetButton {
                text: "+"
                implicitWidth: 36
                implicitHeight: 32
                enabled: !root.mutationPending && draft.text.trim().length > 0
                onClicked: root.capture()
            }
        }

        RowLayout {
            id: board
            visible: root.section === "board"
            Layout.fillWidth: true
            Layout.fillHeight: true
            spacing: 8

            Repeater {
                id: columnRepeater
                model: root.columns
                Rectangle {
                    id: column
                    required property var modelData
                    readonly property string status: modelData.status
                    property alias cardList: list
                    readonly property var cards: root.visibleCards.filter(card => root.statusOf(card.task) === status)
                    readonly property color accent: root.statusColor(status)
                    readonly property bool isTarget: root.dropStatus === status
                    readonly property real tint: isTarget ? (root.contrast ? 0.28 : root.glass ? 0.20 : 0.12) : (root.contrast ? 0.17 : root.glass ? 0.09 : 0)
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    Layout.preferredWidth: 1
                    radius: 10
                    gradient: Gradient {
                        GradientStop {
                            position: 0
                            color: root.mix(root.columnColor, column.accent, column.tint)
                            Behavior on color { ColorAnimation { duration: 160 } }
                        }
                        GradientStop {
                            position: 1
                            color: root.mix(root.columnColor, column.accent, column.tint * (root.glass ? 0.32 : 0.65))
                            Behavior on color { ColorAnimation { duration: 160 } }
                        }
                    }
                    border.color: isTarget ? accent : root.mix(root.lineColor, accent, root.contrast ? 0.55 : root.glass ? 0.25 : 0)
                    border.width: isTarget ? 2 : 1
                    Behavior on border.color { ColorAnimation { duration: 140 } }

                    // The two soft outlines make the target column light up without changing its geometry.
                    Rectangle {
                        anchors.fill: parent
                        anchors.margins: -4
                        radius: 14
                        color: "transparent"
                        border.width: 3
                        border.color: root.alpha(column.accent, 0.20)
                        z: -1
                        opacity: column.isTarget ? 1 : 0
                        Behavior on opacity { NumberAnimation { duration: 140 } }
                    }
                    Rectangle {
                        anchors.fill: parent
                        anchors.margins: -2
                        radius: 12
                        color: "transparent"
                        border.width: 2
                        border.color: root.alpha(column.accent, 0.45)
                        opacity: column.isTarget ? 1 : 0
                        Behavior on opacity { NumberAnimation { duration: 140 } }
                    }
                    Rectangle {
                        visible: root.glass || root.contrast
                        anchors.top: parent.top
                        anchors.topMargin: 1
                        anchors.left: parent.left
                        anchors.right: parent.right
                        anchors.leftMargin: 9
                        anchors.rightMargin: 9
                        height: root.contrast ? 2 : 3
                        radius: 2
                        color: column.accent
                        opacity: column.isTarget ? 1 : root.contrast ? 0.84 : 0.60
                        Behavior on opacity { NumberAnimation { duration: 140 } }
                    }

                    ColumnLayout {
                        anchors.fill: parent
                        anchors.margins: 8
                        spacing: 7
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: 5
                            Rectangle {
                                visible: !root.contrast
                                width: 7
                                height: 7
                                radius: 4
                                color: column.accent
                            }
                            DCommon.DIcon {
                                visible: root.contrast
                                name: column.modelData.icon
                                size: 16
                                color: column.accent
                            }
                            Text {
                                text: column.modelData.label
                                font.pixelSize: 13
                                font.weight: Font.DemiBold
                                color: root.textColor
                                Layout.fillWidth: true
                                elide: Text.ElideRight
                            }
                            Rectangle {
                                Layout.preferredWidth: Math.max(20, countText.implicitWidth + 10)
                                Layout.preferredHeight: 18
                                radius: 6
                                color: root.mix(root.columnColor, column.accent, root.contrast ? 0.23 : 0.13)
                                Text {
                                    id: countText
                                    anchors.centerIn: parent
                                    text: column.cards.length
                                    font.pixelSize: 11
                                    font.weight: Font.Medium
                                    color: column.accent
                                }
                            }
                        }
                        ListView {
                            id: list
                            Layout.fillWidth: true
                            Layout.fillHeight: true
                            clip: true
                            spacing: 5
                            cacheBuffer: 1800
                            model: column.cards
                            ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }
                            Rectangle {
                                visible: column.isTarget && root.dropLocation?.position === "end"
                                anchors.top: parent.top
                                anchors.left: parent.left
                                anchors.right: parent.right
                                anchors.margins: 2
                                height: 3
                                radius: 2
                                color: column.accent
                                z: 3
                            }
                            delegate: Rectangle {
                                id: card
                                required property var modelData
                                readonly property bool highlighted: cardMouse.containsMouse || root.recentlyMovedId === modelData.task.id
                                width: list.width
                                height: cardText.implicitHeight + 16
                                radius: 7
                                gradient: Gradient {
                                    GradientStop {
                                        position: 0
                                        color: root.mix(root.cardColor, column.accent, card.highlighted ? 0.19 : root.glass ? 0.08 : root.contrast ? 0.05 : 0)
                                        Behavior on color { ColorAnimation { duration: 130 } }
                                    }
                                    GradientStop {
                                        position: 1
                                        color: root.mix(root.cardColor, column.accent, card.highlighted ? 0.09 : 0)
                                        Behavior on color { ColorAnimation { duration: 130 } }
                                    }
                                }
                                border.color: card.highlighted ? column.accent : root.mix(root.lineColor, column.accent, root.contrast ? 0.28 : 0.04)
                                Behavior on border.color { ColorAnimation { duration: 160 } }
                                opacity: root.dragging && root.dragCard?.task.id === modelData.task.id ? 0.35 : 1
                                Behavior on opacity { NumberAnimation { duration: 110 } }
                                Row {
                                    id: cardText
                                    anchors.left: parent.left
                                    anchors.right: parent.right
                                    anchors.top: parent.top
                                    anchors.margins: 8
                                    spacing: 6
                                    DCommon.DIcon {
                                        id: cardIcon
                                        visible: root.contrast
                                        name: column.status === "done" ? "check_circle" : card.modelData.project ? (["print", "view_in_ar", "code", "memory"][card.modelData.project.category] || "task_alt") : "lightbulb"
                                        size: 16
                                        color: column.accent
                                    }
                                    Column {
                                        width: parent.width - (root.contrast ? cardIcon.width + parent.spacing : 0)
                                        spacing: 4
                                        Text {
                                            width: parent.width
                                            text: card.modelData.task.name
                                            font.pixelSize: 12
                                            font.weight: root.contrast ? Font.DemiBold : Font.Normal
                                            color: root.textColor
                                            wrapMode: Text.Wrap
                                            maximumLineCount: 4
                                            elide: Text.ElideRight
                                        }
                                        Row {
                                            visible: !!card.modelData.project
                                            width: parent.width
                                            spacing: 4
                                            Rectangle {
                                                id: projectDot
                                                visible: root.contrast || root.glass
                                                width: 5
                                                height: 5
                                                radius: 3
                                                anchors.verticalCenter: parent.verticalCenter
                                                color: root.projectColor(card.modelData.project)
                                            }
                                            Text {
                                                width: parent.width - (projectDot.visible ? projectDot.width + parent.spacing : 0)
                                                text: card.modelData.project?.name || ""
                                                color: root.projectColor(card.modelData.project)
                                                font.pixelSize: 10
                                                elide: Text.ElideRight
                                            }
                                        }
                                    }
                                }
                                Rectangle {
                                    visible: root.dropLocation?.anchor === card.modelData.task.id
                                    x: 2
                                    y: root.dropLocation?.position === "after" ? parent.height - height : 0
                                    width: parent.width - 4
                                    height: 3
                                    radius: 2
                                    color: column.accent
                                    z: 2
                                    Rectangle {
                                        anchors.fill: parent
                                        anchors.margins: -2
                                        radius: 4
                                        color: root.alpha(column.accent, 0.34)
                                        z: -1
                                    }
                                }
                                MouseArea {
                                    id: cardMouse
                                    anchors.fill: parent
                                    hoverEnabled: true
                                    enabled: !root.mutationPending
                                    cursorShape: root.dragging ? Qt.ClosedHandCursor : Qt.OpenHandCursor
                                    preventStealing: true
                                    onPressed: mouse => root.beginDrag(card.modelData, mapToItem(root, mouse.x, mouse.y), card.width)
                                    onPositionChanged: mouse => { if (pressed) root.trackDrag(mapToItem(root, mouse.x, mouse.y)); }
                                    onReleased: mouse => root.endDrag(mapToItem(root, mouse.x, mouse.y), true)
                                    onCanceled: root.endDrag(Qt.point(0, 0), false)
                                }
                            }
                        }
                    }
                }
            }
        }

        NotesBoard {
            visible: root.section === "notes"
            active: visible && root.visible && !root.lockScreen && !root.collapsed
            Layout.fillWidth: true
            Layout.fillHeight: true
            panelColor: root.panelColor
            controlColor: root.controlColor
            lineColor: root.lineColor
            textColor: root.textColor
            mutedColor: root.mutedColor
        }

        RowLayout {
            visible: root.section === "board" && root.errorText !== ""
            Layout.fillWidth: true
            spacing: 6
            Text {
                text: root.errorText
                color: Theme.error
                font.pixelSize: 11
                Layout.fillWidth: true
                wrapMode: Text.Wrap
            }
            WidgetButton {
                text: "×"
                implicitWidth: 24
                implicitHeight: 24
                ToolTip.visible: hovered
                ToolTip.text: "Закрыть ошибку"
                onClicked: root.errorText = ""
            }
        }
    }

    Rectangle {
        id: ghost
        readonly property color accent: root.statusColor(root.dropStatus || (root.dragCard ? root.statusOf(root.dragCard.task) : "todo"))
        visible: !root.collapsed && root.dragging && root.dragCard !== null
        z: 10
        width: root.dragWidth
        height: ghostContent.implicitHeight + 18
        x: Math.max(0, Math.min(root.width - width, root.dragX - width / 2))
        y: Math.max(0, Math.min(root.height - height, root.dragY - 18))
        rotation: root.glass ? -1.3 : 0
        scale: 1.015
        gradient: Gradient {
            GradientStop { position: 0; color: root.mix(root.cardColor, ghost.accent, 0.18); Behavior on color { ColorAnimation { duration: 100 } } }
            GradientStop { position: 1; color: root.mix(root.cardColor, ghost.accent, 0.08); Behavior on color { ColorAnimation { duration: 100 } } }
        }
        radius: 8
        border.color: accent
        border.width: 2
        Behavior on border.color { ColorAnimation { duration: 100 } }
        Rectangle {
            anchors.fill: parent
            anchors.margins: -4
            radius: 12
            color: "transparent"
            border.width: 4
            border.color: root.alpha(ghost.accent, 0.20)
            z: -1
        }
        Column {
            id: ghostContent
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.verticalCenter: parent.verticalCenter
            anchors.margins: 9
            spacing: 4
            Text {
                width: parent.width
                text: root.dragCard?.task.name || ""
                font.pixelSize: 12
                font.weight: Font.Medium
                color: root.textColor
                wrapMode: Text.Wrap
                maximumLineCount: 4
                elide: Text.ElideRight
            }
            Text {
                visible: !!root.dragCard?.project
                width: parent.width
                text: root.dragCard?.project?.name || ""
                font.pixelSize: 10
                color: root.projectColor(root.dragCard?.project)
                elide: Text.ElideRight
            }
        }
    }

    Rectangle {
        id: resizeHandle
        visible: !root.collapsed && !!root.requestResize && !!root.instanceId && !root.lockScreen
        z: 20
        width: 18
        height: 18
        x: root.resizeFromLeft ? 2 : root.width - width - 2
        y: root.resizeFromTop ? 2 : root.height - height - 2
        radius: 4
        color: resizeMouse.containsMouse || root.resizing ? root.controlColor : "transparent"
        DCommon.DIcon {
            anchors.centerIn: parent
            name: "open_in_full"
            size: 13
            color: root.resizing || resizeMouse.containsMouse ? root.statusColor("todo") : root.mutedColor
        }
        MouseArea {
            id: resizeMouse
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: root.resizeFromLeft !== root.resizeFromTop ? Qt.SizeBDiagCursor : Qt.SizeFDiagCursor
            preventStealing: true
            onPressed: mouse => root.beginResize(Qt.point(mouse.x, mouse.y))
            onPositionChanged: mouse => { if (pressed) root.trackResize(Qt.point(mouse.x, mouse.y)); }
            onReleased: root.endResize(true)
            onCanceled: root.endResize(false)
        }
        ToolTip.visible: resizeMouse.containsMouse && !root.resizing
        ToolTip.text: "Потяни угол, чтобы изменить размер"
    }

    Rectangle {
        visible: root.collapsed
        anchors.fill: parent
        radius: 10
        color: pillMouse.containsMouse ? root.controlColor : root.panelColor
        border.color: pillMouse.containsMouse ? root.mutedColor : root.lineColor
        Row {
            anchors.centerIn: parent
            spacing: 7
            Rectangle {
                width: 12
                height: 12
                anchors.verticalCenter: parent.verticalCenter
                radius: 3
                border.color: root.mutedColor
                border.width: 1.5
                color: "transparent"
                Rectangle { anchors.centerIn: parent; width: 6; height: 1; color: root.mutedColor }
                Rectangle { anchors.centerIn: parent; width: 1; height: 6; color: root.mutedColor }
            }
            Text {
                text: "Развернуть"
                color: root.textColor
                font.pixelSize: 12
            }
        }
        MouseArea {
            id: pillMouse
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: root.setData("konturCollapsed", false)
        }
    }

}
