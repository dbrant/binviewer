/*
 Copyright (c) 2026 Dmitry Brant.
 https://dmitrybrant.com

 Licensed under the MIT License. See the LICENSE file for the full text.
 */

// Sets up the menus, keyboard shortcuts, and everything else around the open files.
(function() {
    const byId = (id) => document.getElementById(id);
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
    const fileInput = byId("fileInput");
    const toast = byId("toast");
    let toastTimer;

    Settings.init();
    const workspace = new Workspace(byId("fileTabs"), byId("documents"), updateWindow, showToast);

    const activeDocument = () => workspace.active;
    const hasDocument = () => workspace.active !== null;
    const activeBitmap = () => workspace.active && workspace.active.activeBitmap;
    const hasBitmap = () => !!activeBitmap();
    const hasContent = () => hasDocument() && activeDocument().file.size > 0;

    // Most shortcuts avoid Ctrl, since browsers reserve or already use those combinations.
    // The key is compared to event.code if it's more than one character long.
    const commands = {
        open: { label: "Open…", keys: { mod: true, key: "o" }, run: () => fileInput.click() },
        exportPng: { label: "Export as PNG…", enabled: hasBitmap, run: () => exportImage("image/png", "png") },
        exportJpeg: { label: "Export as JPEG…", enabled: hasBitmap, run: () => exportImage("image/jpeg", "jpg") },
        close: { label: "Close", keys: { alt: true, key: "KeyW", name: "W" }, enabled: hasDocument, run: () => workspace.close(activeDocument()) },
        closeAll: { label: "Close all", enabled: hasDocument, run: () => workspace.closeAll() },

        copy: { label: "Copy", shortcut: isMac ? "⌘C" : "Ctrl+C", enabled: () => hasSelection() || hasBitmap(), run: copy },
        goToOffset: { label: "Go to offset…", keys: { key: "g" }, enabled: hasContent, run: () => activeDocument().focusOffset() },
        goToStart: { label: "Go to start", keys: { key: "Home" }, enabled: hasContent, run: () => activeDocument().goToOffset(0) },
        goToEnd: { label: "Go to end", keys: { key: "End" }, enabled: hasContent, run: goToEnd },
        previousByte: { label: "Back by one byte", keys: { key: "," }, enabled: hasBitmap, run: () => moveBy(-1) },
        nextByte: { label: "Forward by one byte", keys: { key: "." }, enabled: hasBitmap, run: () => moveBy(1) },

        viewBitmap: viewCommand("bitmap", "Bitmap", "1"),
        viewHex: viewCommand("hex", "Hex", "2"),

        zoomIn: { label: "Zoom in", keys: { key: "+" }, enabled: hasBitmap, run: () => activeBitmap().setZoom(activeBitmap().zoom + 1) },
        zoomOut: { label: "Zoom out", keys: { key: "-" }, enabled: hasBitmap, run: () => activeBitmap().setZoom(activeBitmap().zoom - 1) },
        zoomActual: { label: "Actual size", keys: { key: "1" }, enabled: hasBitmap, run: () => activeBitmap().setZoom(1) },

        narrower: { label: "Narrower by one pixel", keys: { key: "[" }, enabled: hasBitmap, run: () => activeBitmap().setWidth(activeBitmap().width - 1) },
        wider: { label: "Wider by one pixel", keys: { key: "]" }, enabled: hasBitmap, run: () => activeBitmap().setWidth(activeBitmap().width + 1) },
        halfWidth: { label: "Half the width", enabled: hasBitmap, run: () => activeBitmap().setWidth(activeBitmap().width / 2) },
        doubleWidth: { label: "Double the width", enabled: hasBitmap, run: () => activeBitmap().setWidth(activeBitmap().width * 2) },

        statusBar: settingCommand("statusbar", "Status bar"),
        themeAuto: themeCommand("auto", "System theme"),
        themeLight: themeCommand("light", "Light theme"),
        themeDark: themeCommand("dark", "Dark theme"),
        fullScreen: {
            label: "Full Screen",
            enabled: () => document.fullscreenEnabled,
            checked: () => !!document.fullscreenElement,
            run: () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
        },

        nextFile: { label: "Next file", keys: { alt: true, key: "PageDown", name: "Page Down" }, enabled: hasDocument, run: () => workspace.activateNext(1) },
        previousFile: { label: "Previous file", keys: { alt: true, key: "PageUp", name: "Page Up" }, enabled: hasDocument, run: () => workspace.activateNext(-1) },

        shortcuts: { label: "Keyboard shortcuts", run: () => byId("shortcutsDialog").showModal() },
        about: { label: "About…", run: () => byId("aboutDialog").showModal() }
    };

    for (const id in commands) {
        if (commands[id].keys) {
            commands[id].shortcut = describeKeys(commands[id].keys);
        }
    }

    const c = commands;
    const menuBar = new MenuBar(byId("menuBar"), [
        { label: "File", items: () => [ c.open, MENU_SEPARATOR, c.exportPng, c.exportJpeg, MENU_SEPARATOR, c.close, c.closeAll ] },
        { label: "Edit", items: () => [ c.copy, MENU_SEPARATOR, c.goToOffset, c.goToStart, c.goToEnd, c.previousByte, c.nextByte ] },
        { label: "View", items: () => [
            c.viewBitmap, c.viewHex, MENU_SEPARATOR,
            c.zoomIn, c.zoomOut, c.zoomActual, MENU_SEPARATOR,
            c.narrower, c.wider, c.halfWidth, c.doubleWidth, MENU_SEPARATOR,
            c.statusBar, MENU_SEPARATOR,
            c.themeAuto, c.themeLight, c.themeDark, MENU_SEPARATOR,
            c.fullScreen
        ] },
        { label: "Format", items: getFormatCommands },
        { label: "Window", items: () => [ c.nextFile, c.previousFile ].concat(
            hasDocument() ? [ MENU_SEPARATOR ] : [],
            workspace.documents.map((doc) => ({
                label: doc.file.name,
                radio: true,
                checked: () => doc === workspace.active,
                run: () => workspace.activate(doc)
            }))
        ) },
        { label: "Help", items: () => [ c.shortcuts, MENU_SEPARATOR, c.about ] }
    ]);

    // Separates the formats by their number of bits.
    function getFormatCommands() {
        return PIXEL_FORMATS.flatMap((format, i) => {
            const command = {
                label: format.label,
                radio: true,
                enabled: hasBitmap,
                checked: () => hasBitmap() && activeBitmap().format === format,
                run: () => activeBitmap().setFormat(format)
            };
            return i > 0 && PIXEL_FORMATS[i - 1].bits !== format.bits ? [ MENU_SEPARATOR, command ] : [ command ];
        });
    }

    function goToEnd() {
        const viewer = activeDocument().activeViewer;
        if (viewer === activeBitmap()) {
            viewer.goToEnd();
        } else {
            viewer.goToOffset(activeDocument().file.size - 1);
        }
    }

    function moveBy(bytes) {
        activeBitmap().goToOffset(activeBitmap().offset + bytes);
    }

    function viewCommand(view, label, digit) {
        return {
            label,
            keys: { alt: true, key: "Digit" + digit, name: digit },
            radio: true,
            enabled: hasDocument,
            checked: () => hasDocument() && activeDocument().activeView === view,
            run: () => activeDocument().showView(view)
        };
    }

    function settingCommand(name, label) {
        return {
            label,
            checked: () => Settings.get(name) === "on",
            run: () => Settings.toggle(name)
        };
    }

    function themeCommand(theme, label) {
        return {
            label,
            radio: true,
            checked: () => Settings.get("theme") === theme,
            run: () => Settings.set("theme", theme)
        };
    }

    function describeKeys(keys) {
        const name = keys.name || keys.key.toUpperCase();
        if (isMac) {
            return (keys.alt ? "⌥" : "") + (keys.mod ? "⌘" : "") + name;
        }
        return (keys.mod ? "Ctrl+" : "") + (keys.alt ? "Alt+" : "") + name;
    }

    function matchesKeys(event, keys) {
        const mod = isMac ? event.metaKey : event.ctrlKey;
        const otherMod = isMac ? event.ctrlKey : event.metaKey;
        // With Alt, some keyboard layouts produce a different character.
        let key = keys.key.length > 1 ? event.code : event.key.toLowerCase();
        if (key === "=") {
            key = "+"; // the same key, without Shift
        }
        return key === keys.key && mod === !!keys.mod && event.altKey === !!keys.alt && !otherMod;
    }

    function hasSelection() {
        const selection = window.getSelection();
        return !!selection && !selection.isCollapsed;
    }

    function updateWindow() {
        const doc = activeDocument();
        document.title = doc ? doc.file.name + " - BinViewer" : "BinViewer";
        byId("welcome").hidden = !!doc;
        byId("fileTabs").hidden = !doc;
        const status = doc ? doc.getStatus() : { description: "Ready", details: [] };
        byId("statusDescription").textContent = status.description;
        byId("statusDetails").replaceChildren(...status.details.map((detail) => {
            const item = document.createElement("span");
            item.textContent = detail;
            return item;
        }));
    }

    function showToast(message) {
        toast.textContent = message;
        toast.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { toast.hidden = true; }, 6000);
    }

    async function exportImage(mimeType, extension) {
        const name = activeDocument().file.name;
        try {
            const blob = await activeBitmap().toBlob(mimeType);
            const link = document.createElement("a");
            link.href = URL.createObjectURL(blob);
            link.download = name.replace(/\.[^.]*$/, "") + "." + extension;
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        } catch (e) {
            showToast("Could not export this image. " + e.message);
        }
    }

    async function copy() {
        try {
            if (hasSelection()) {
                await navigator.clipboard.writeText(window.getSelection().toString());
            } else {
                await navigator.clipboard.write([ new ClipboardItem({ "image/png": activeBitmap().toBlob("image/png") }) ]);
                showToast("Image copied to the clipboard.");
            }
        } catch (e) {
            showToast("Could not copy. " + e.message);
        }
    }

    document.addEventListener("keydown", (event) => {
        if (event.defaultPrevented || document.querySelector("dialog[open]")) {
            return;
        }
        if (event.key === "F10" && !event.shiftKey) {
            event.preventDefault();
            menuBar.focus();
            return;
        }
        const isTyping = !!event.target.closest("input, select");
        for (const id in commands) {
            const command = commands[id];
            if (command.keys && matchesKeys(event, command.keys)) {
                if (isTyping && !command.keys.mod && !command.keys.alt) {
                    return;
                }
                event.preventDefault();
                if (!command.enabled || command.enabled()) {
                    menuBar.close();
                    command.run();
                }
                return;
            }
        }
    });

    // The browser handles Ctrl+C for text. Without a selection, copy the image.
    document.addEventListener("copy", (event) => {
        if (!hasSelection() && hasBitmap() && !event.target.closest("input")) {
            event.preventDefault();
            copy();
        }
    });

    document.addEventListener("paste", (event) => {
        if (event.clipboardData.files.length > 0) {
            event.preventDefault();
            workspace.openFiles(event.clipboardData.files);
        }
    });

    fileInput.addEventListener("change", () => {
        workspace.openFiles(fileInput.files);
        // Allows the same file to be chosen again.
        fileInput.value = "";
    });

    const isFileDrag = (event) => event.dataTransfer && event.dataTransfer.types.includes("Files");
    document.addEventListener("dragover", (event) => {
        if (isFileDrag(event)) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
            document.body.classList.add("dragging");
        }
    });
    document.addEventListener("dragleave", (event) => {
        // There is no related target when leaving the window.
        if (!event.relatedTarget) {
            document.body.classList.remove("dragging");
        }
    });
    document.addEventListener("drop", (event) => {
        document.body.classList.remove("dragging");
        if (isFileDrag(event)) {
            event.preventDefault();
            workspace.openFiles(event.dataTransfer.files);
        }
    });

    byId("openButton").addEventListener("click", commands.open.run);
    toast.addEventListener("click", () => { toast.hidden = true; });

    byId("shortcutsList").append(...Object.values(commands).filter((command) => command.shortcut)
        .concat({ label: "Go to Menu Bar", shortcut: "F10" }, { label: "Open Pasted Files", shortcut: isMac ? "⌘V" : "Ctrl+V" })
        .map((command) => {
            const row = document.createElement("div");
            const keys = document.createElement("kbd");
            keys.textContent = command.shortcut;
            row.append(command.label.replace("…", ""), keys);
            return row;
        }));

    updateWindow();
})();
