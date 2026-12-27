/*
 Copyright (c) 2022-2026 Dmitry Brant.
 https://dmitrybrant.com

 Licensed under the MIT License. See the LICENSE file for the full text.
 */

const BITMAP_MAX_WIDTH = 8192;
const BITMAP_MAX_ZOOM = 16;
const BITMAP_MAX_SCROLL_HEIGHT = 8000000; // browsers limit how tall an element can be
const BITMAP_MAX_MARGIN = 1 << 20; // bytes to load before and after the visible ones
const BITMAP_WHEEL_ZOOM_STEP = 40; // how far to turn the wheel for each zoom level

/*
 Displays the bytes of a file as the pixels of a bitmap. Only the visible rows are loaded and
 rendered. The scroll bar represents a position in the file proportionally, so that files of any
 size will work.
 */
class BitmapViewer {

    constructor(file) {
        this.file = file;
        this.onStatusChange = () => {};
        this.format = PIXEL_FORMATS[0];
        this.width = 320;
        this.zoom = 1;
        // Position in the file of the first pixel that is shown
        this.offset = 0;
        // The part of the file that was loaded last
        this.part = { start: 0, bytes: new Uint8Array(0) };
        this.pointer = null;
        this.wheelRows = 0;
        this.wheelZoom = 0;

        this.element = document.createElement("div");
        this.element.className = "bitmap-viewer";
        this.element.tabIndex = 0;

        this.message = document.createElement("p");
        this.message.className = "document-placeholder";
        this.message.hidden = true;
        this.spacer = document.createElement("div");
        this.spacer.className = "bitmap-spacer";
        this.window = document.createElement("div");
        this.window.className = "bitmap-window";
        this.canvas = document.createElement("canvas");
        this.window.append(this.canvas);
        this.spacer.append(this.window);
        this.element.append(this.message, this.spacer);

        this.element.addEventListener("scroll", () => {
            const range = this.element.scrollHeight - this.element.clientHeight;
            // Skip the events that come from update().
            if (range > 0 && Math.abs(this.element.scrollTop - this.expectedScrollTop) > 1) {
                const row = Math.round(this.element.scrollTop / range * this.maxTopRow());
                // Keeps the pixels aligned, except at the start, where all of the file has to be reachable.
                this.offset = row === 0 ? 0 : this.offset % this.bytesPerRow + row * this.bytesPerRow;
                this.expectedScrollTop = this.element.scrollTop;
                this.render();
            }
        });
        this.element.addEventListener("wheel", (event) => this.onWheel(event), { passive: false });
        this.element.addEventListener("keydown", (event) => {
            if (event.altKey || event.ctrlKey || event.metaKey) {
                return;
            }
            const actions = {
                ArrowUp: () => this.scrollByRows(-1),
                ArrowDown: () => this.scrollByRows(1),
                PageUp: () => this.scrollByRows(1 - this.visibleRows()),
                PageDown: () => this.scrollByRows(this.visibleRows() - 1),
                Home: () => this.goToStart(),
                End: () => this.goToEnd()
            };
            if (event.key in actions) {
                event.preventDefault();
                actions[event.key]();
            }
        });
        this.canvas.addEventListener("pointermove", (event) => {
            this.pointer = { x: Math.floor(event.offsetX / this.zoom), y: Math.floor(event.offsetY / this.zoom) };
            this.onStatusChange();
        });
        this.canvas.addEventListener("pointerleave", () => {
            this.pointer = null;
            this.onStatusChange();
        });

        this.resizeObserver = new ResizeObserver(() => this.update());
        this.resizeObserver.observe(this.element);
    }

    onWheel(event) {
        // Browsers also report the pinch gesture as a wheel event with ctrlKey set.
        if (event.ctrlKey || event.metaKey) {
            event.preventDefault();
            this.wheelZoom -= event.deltaY;
            if (Math.abs(this.wheelZoom) >= BITMAP_WHEEL_ZOOM_STEP) {
                this.setZoom(this.zoom + Math.sign(this.wheelZoom));
                this.wheelZoom = 0;
            }
            return;
        }
        if (event.deltaY === 0 || event.shiftKey) {
            return;
        }
        event.preventDefault();
        const rowsPerUnit = [ 1 / this.zoom, 16 / this.zoom, this.visibleRows() ][event.deltaMode];
        this.element.scrollLeft += event.deltaX;
        this.wheelRows += event.deltaY * rowsPerUnit;
        const wholeRows = Math.trunc(this.wheelRows);
        this.wheelRows -= wholeRows;
        this.scrollByRows(wholeRows);
    }

    get bytesPerRow() {
        return getBytesPerRow(this.format, this.width);
    }

    // Position in the file after the last pixel that is shown
    get endOffset() {
        return Math.min(this.file.size, this.offset + this.visibleRows() * this.bytesPerRow);
    }

    // Number of rows that are completely visible
    visibleRows() {
        return Math.max(1, Math.floor(this.element.clientHeight / this.zoom));
    }

    // The row at the top when scrolled to the end. Rows are counted from the start of the file,
    // at the current alignment.
    maxTopRow() {
        const alignment = this.offset % this.bytesPerRow;
        return Math.max(0, Math.ceil((this.file.size - alignment) / this.bytesPerRow) - this.visibleRows());
    }

    setFormat(format) {
        this.format = format;
        this.update();
    }

    setWidth(width) {
        this.width = Math.max(1, Math.min(BITMAP_MAX_WIDTH, Math.round(width)));
        this.update();
    }

    setZoom(zoom) {
        this.zoom = Math.max(1, Math.min(BITMAP_MAX_ZOOM, Math.round(zoom)));
        this.update();
    }

    goToOffset(offset) {
        this.offset = Math.max(0, Math.min(this.file.size - 1, offset));
        this.update();
    }

    goToStart() {
        this.goToOffset(0);
    }

    goToEnd() {
        this.goToOffset(this.offset % this.bytesPerRow + this.maxTopRow() * this.bytesPerRow);
    }

    scrollByRows(count) {
        const target = this.offset + count * this.bytesPerRow;
        const end = this.offset % this.bytesPerRow + this.maxTopRow() * this.bytesPerRow;
        // An offset that was entered can be further than the end of the scroll bar.
        this.goToOffset(count > 0 ? Math.min(target, Math.max(end, this.offset)) : target);
    }

    // Shows the current position, after anything has changed.
    update() {
        if (this.file.size === 0) {
            this.showMessage("This file is empty.");
            return;
        }
        // Makes the horizontal scroll bar appear first, since it reduces the height.
        this.window.style.width = this.width * this.zoom + "px";
        const viewHeight = this.element.clientHeight, maxTopRow = this.maxTopRow();
        this.spacer.style.height = maxTopRow === 0 ? "100%"
            : Math.min(BITMAP_MAX_SCROLL_HEIGHT, viewHeight + maxTopRow * this.zoom) + "px";
        this.window.style.height = viewHeight + "px";
        const range = this.element.scrollHeight - this.element.clientHeight;
        const topRow = Math.min(maxTopRow, Math.floor(this.offset / this.bytesPerRow));
        this.element.scrollTop = maxTopRow === 0 ? 0 : topRow / maxTopRow * range;
        this.expectedScrollTop = this.element.scrollTop;
        this.render();
    }

    render() {
        const rows = Math.ceil(this.element.clientHeight / this.zoom);
        const end = Math.min(this.file.size, this.offset + rows * this.bytesPerRow);
        if (this.offset < this.part.start || end > this.part.start + this.part.bytes.length) {
            this.loadPart(this.offset, end);
        } else {
            this.draw(this.offset);
        }
        this.onStatusChange();
    }

    // Loads the given range of the file and some data around it, and then shows it. If something
    // changes in the meantime, render() asks for the rest.
    async loadPart(offset, end) {
        if (this.isLoading) {
            return;
        }
        this.isLoading = true;
        const margin = Math.min(BITMAP_MAX_MARGIN, end - offset);
        const start = Math.max(0, offset - margin);
        const partEnd = Math.min(this.file.size, end + margin);
        try {
            const bytes = new Uint8Array(await this.file.slice(start, partEnd).arrayBuffer());
            if (bytes.length < partEnd - start) {
                throw new Error("The file has become shorter.");
            }
            this.part = { start, bytes };
        } catch (e) {
            this.showMessage("The file can't be read. It might have been changed, moved, or deleted.");
            return;
        } finally {
            this.isLoading = false;
        }
        if (this.isDestroyed) {
            return;
        }
        if (this.offset !== offset) {
            // Shows some progress while the user keeps scrolling.
            this.draw(offset);
        }
        this.render();
    }

    // Draws the pixels at an offset that is within the loaded part.
    draw(offset) {
        const remainingRows = Math.ceil((this.file.size - offset) / this.bytesPerRow);
        const height = Math.max(1, Math.min(Math.ceil(this.element.clientHeight / this.zoom), remainingRows));
        const imageData = new ImageData(this.width, height);
        decodeBitmap(this.format, this.part.bytes, offset - this.part.start, imageData);
        if (this.canvas.width !== this.width || this.canvas.height !== height) {
            this.canvas.width = this.width;
            this.canvas.height = height;
        }
        this.canvas.style.width = this.width * this.zoom + "px";
        this.canvas.style.height = height * this.zoom + "px";
        this.canvas.getContext("2d").putImageData(imageData, 0, 0);
        this.message.hidden = true;
        this.spacer.hidden = false;
    }

    showMessage(text) {
        this.message.textContent = text;
        this.message.hidden = false;
        this.spacer.hidden = true;
    }

    // Returns the part of the bitmap that is currently visible, at its original size.
    toBlob(mimeType) {
        let canvas = this.canvas;
        if (mimeType === "image/jpeg") {
            // There is no transparency in JPEG.
            canvas = document.createElement("canvas");
            canvas.width = this.canvas.width;
            canvas.height = this.canvas.height;
            const context = canvas.getContext("2d");
            context.fillStyle = "#fff";
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(this.canvas, 0, 0);
        }
        return new Promise((resolve, reject) => {
            canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("The image may be too large.")), mimeType, 0.95);
        });
    }

    getStatus() {
        if (!this.pointer) {
            return [];
        }
        const { x, y } = this.pointer;
        const position = this.offset + y * this.bytesPerRow + Math.floor(x * this.format.bits / 8);
        return x < 0 || y < 0 || x >= this.width || position >= this.file.size ? []
            : [ "Pointer: " + formatOffset(position) ];
    }

    destroy() {
        this.isDestroyed = true;
        this.resizeObserver.disconnect();
    }
}
