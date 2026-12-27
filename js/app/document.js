/*
 Copyright (c) 2026 Dmitry Brant.
 https://dmitrybrant.com

 Licensed under the MIT License. See the LICENSE file for the full text.
 */

const DOCUMENT_VIEWS = [
    { name: "bitmap", label: "Bitmap" },
    { name: "hex", label: "Hex" }
];

/*
 An open file, shown as a bitmap and as raw bytes in separate views. A viewer has:

 element              Element to place in the document.
 offset, endOffset    The range of the file that is visible.
 goToOffset(offset)
 getStatus()          Returns a list of strings to show in the status bar.
 destroy()            Releases resources.
 onStatusChange       The document sets this, and the viewer calls it.
 */
class FileDocument {

    // The callback is invoked when anything changes that is shown outside of the document.
    constructor(file, onChange) {
        this.file = file;
        this.onChange = () => {};
        this.closed = false;
        this.bitmap = new BitmapViewer(file);
        this.viewers = { bitmap: this.bitmap, hex: new HexViewer(file) };
        this.activeView = null;

        this.element = document.createElement("div");
        this.element.className = "document";
        const bar = document.createElement("div");
        bar.className = "document-bar";
        bar.append(this.createViewTabs(), this.createControls());
        const body = document.createElement("div");
        body.className = "document-body";
        this.element.append(bar, body);

        DOCUMENT_VIEWS.forEach(({ name, label }) => {
            const viewer = this.viewers[name];
            viewer.element.classList.add("document-view");
            viewer.element.setAttribute("role", "tabpanel");
            viewer.element.setAttribute("aria-label", label);
            viewer.onStatusChange = () => {
                if (viewer === this.activeViewer) {
                    this.update();
                }
            };
            body.append(viewer.element);
        });
        this.showView("bitmap");
        this.onChange = onChange;
    }

    createViewTabs() {
        const tabs = document.createElement("div");
        tabs.className = "view-tabs";
        tabs.setAttribute("role", "tablist");
        tabs.setAttribute("aria-label", "Views of this file");
        this.viewButtons = {};
        DOCUMENT_VIEWS.forEach(({ name, label }) => {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = label;
            button.setAttribute("role", "tab");
            button.addEventListener("click", () => this.showView(name));
            this.viewButtons[name] = button;
            tabs.append(button);
        });
        tabs.addEventListener("keydown", (event) => {
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                // There are only two of them.
                const next = this.activeView === "bitmap" ? "hex" : "bitmap";
                this.showView(next);
                this.viewButtons[next].focus();
            }
        });
        return tabs;
    }

    createControls() {
        const controls = document.createElement("div");
        controls.className = "bitmap-controls";
        const add = (text, control) => {
            const label = document.createElement("label");
            label.append(text, control);
            controls.append(label);
            return label;
        };

        this.formatSelect = document.createElement("select");
        this.formatSelect.append(...PIXEL_FORMATS.map((format) => new Option(format.label, format.id)));
        this.formatSelect.addEventListener("change", () => {
            this.bitmap.setFormat(PIXEL_FORMATS[this.formatSelect.selectedIndex]);
        });

        const createNumberInput = (max, apply) => {
            const input = document.createElement("input");
            input.type = "number";
            input.min = 1;
            input.max = max;
            // Incomplete input is ignored until it's valid, or replaced when leaving the field.
            input.addEventListener("input", () => {
                if (input.value !== "" && input.checkValidity()) {
                    apply(input.valueAsNumber);
                }
            });
            input.addEventListener("change", () => {
                if (input.value !== "") {
                    apply(input.valueAsNumber);
                }
                this.update(true);
            });
            return input;
        };
        this.widthInput = createNumberInput(BITMAP_MAX_WIDTH, (width) => this.bitmap.setWidth(width));
        this.zoomInput = createNumberInput(BITMAP_MAX_ZOOM, (zoom) => this.bitmap.setZoom(zoom));

        this.offsetInput = document.createElement("input");
        this.offsetInput.type = "text";
        this.offsetInput.size = 14;
        this.offsetInput.spellcheck = false;
        this.offsetInput.autocomplete = "off";
        this.offsetInput.title = "Position in the file, in bytes. Hexadecimal numbers start with 0x.";
        this.offsetInput.addEventListener("input", () => {
            this.offsetInput.setAttribute("aria-invalid", String(parseOffset(this.offsetInput.value) === null));
        });
        this.offsetInput.addEventListener("change", () => this.applyOffset());
        this.offsetInput.addEventListener("keydown", (event) => {
            const step = { ArrowUp: 1, ArrowDown: -1 }[event.key];
            if (event.key === "Enter") {
                this.applyOffset();
                this.activeViewer.element.focus();
            } else if (event.key === "Escape") {
                this.update(true);
                this.activeViewer.element.focus();
            } else if (step) {
                event.preventDefault();
                this.applyOffset();
                // The hex view can only move by whole rows.
                this.goToOffset(this.activeViewer.offset + step * (this.activeView === "hex" ? HEX_BYTES_PER_ROW : 1));
                this.update(true);
            }
        });

        this.bitmapLabels = [
            add("Format", this.formatSelect),
            add("Width", this.widthInput),
            add("Zoom", this.zoomInput)
        ];
        add("Offset", this.offsetInput);
        return controls;
    }

    // Rejects if the file can't be read.
    async load() {
        await this.file.slice(0, 1).arrayBuffer();
    }

    applyOffset() {
        const offset = parseOffset(this.offsetInput.value);
        if (offset !== null) {
            this.goToOffset(offset);
        }
        this.update(true);
    }

    goToOffset(offset) {
        if (this.file.size > 0) {
            this.activeViewer.goToOffset(offset);
        }
    }

    focusOffset() {
        this.offsetInput.focus();
        this.offsetInput.select();
    }

    // Updates everything that shows the state of the viewers. Unless forced, this leaves the field
    // alone in which the user is typing.
    update(force = false) {
        const values = [
            [ this.formatSelect, this.bitmap.format.id ],
            [ this.widthInput, this.bitmap.width ],
            [ this.zoomInput, this.bitmap.zoom ],
            [ this.offsetInput, this.activeViewer.offset ]
        ];
        for (const [ control, value ] of values) {
            if ((force || control !== document.activeElement) && control.value !== String(value)) {
                control.value = value;
            }
        }
        if (force || this.offsetInput !== document.activeElement) {
            this.offsetInput.removeAttribute("aria-invalid");
        }
        this.onChange();
    }

    showView(name) {
        const previous = this.activeViewer, next = this.viewers[name];
        // Both views show the same part of the file. But switching back and forth shouldn't round
        // the offset of the bitmap to a row of the hex view.
        if (previous && previous !== next && previous.offset !== this.initialOffset) {
            next.goToOffset(previous.offset);
        }
        if (previous !== next) {
            this.initialOffset = next.offset;
        }
        this.activeView = name;
        DOCUMENT_VIEWS.forEach((view) => {
            const active = view.name === name;
            this.viewButtons[view.name].setAttribute("aria-selected", String(active));
            this.viewButtons[view.name].tabIndex = active ? 0 : -1;
            this.viewers[view.name].element.classList.toggle("inactive", !active);
        });
        this.bitmapLabels.forEach((label) => { label.hidden = name !== "bitmap"; });
        this.update(true);
    }

    get activeViewer() {
        return this.viewers[this.activeView] || null;
    }

    // The bitmap viewer, if that's what is currently showing something.
    get activeBitmap() {
        return this.activeView === "bitmap" && this.file.size > 0 ? this.bitmap : null;
    }

    getStatus() {
        const { offset, endOffset } = this.activeViewer;
        return {
            description: this.file.size === 0 ? "Empty file" : "Showing " + formatOffset(offset) + " to " + formatOffset(endOffset - 1),
            details: this.activeViewer.getStatus().concat(formatFileSize(this.file.size))
        };
    }

    destroy() {
        this.closed = true;
        this.onChange = () => {};
        Object.values(this.viewers).forEach((viewer) => viewer.destroy());
        this.element.remove();
    }
}

// Accepts decimal numbers, and hexadecimal ones that start with 0x. Returns null for anything else.
function parseOffset(text) {
    text = text.trim();
    return /^(\d+|0x[\da-f]+)$/i.test(text) ? Number(text) : null;
}

function formatOffset(offset) {
    return "0x" + offset.toString(16).toUpperCase();
}

function formatFileSize(size) {
    const units = [ "bytes", "KB", "MB", "GB" ];
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) {
        size /= 1024;
        unit++;
    }
    return (unit === 0 ? size : size.toFixed(1)) + " " + units[unit];
}
