/*
 Copyright (c) 2022-2026 Dmitry Brant.
 https://dmitrybrant.com

 Licensed under the MIT License. See the LICENSE file for the full text.
 */

const EGA_COLORS = [ 0x000000, 0x0000AA, 0x00AA00, 0x00AAAA, 0xAA0000, 0xAA00AA, 0xAA5500, 0xAAAAAA,
    0x555555, 0x5555FF, 0x55FF55, 0x55FFFF, 0xFF5555, 0xFF55FF, 0xFFFF55, 0xFFFFFF ];

/*
 The ways in which the bytes of a file can be turned into pixels. Each one has:

 id, label
 bits        Number of bits per pixel.
 decodeRow(bytes, position, pixels, target, count)
             Converts the given number of pixels, starting at a position in the bytes, and writes
             them as RGBA to the target position.
 */
const PIXEL_FORMATS = [
    byteFormat("rgb_32", "32-bit RGB_", 4, 0, 1, 2),
    byteFormat("bgr_32", "32-bit BGR_", 4, 2, 1, 0),
    byteFormat("_rgb32", "32-bit _RGB", 4, 1, 2, 3),
    byteFormat("_bgr32", "32-bit _BGR", 4, 3, 2, 1),
    byteFormat("rgba32", "32-bit RGBA", 4, 0, 1, 2, 3),
    byteFormat("abgr32", "32-bit ABGR", 4, 3, 2, 1, 0),
    byteFormat("argb32", "32-bit ARGB", 4, 1, 2, 3, 0),
    byteFormat("bgra32", "32-bit BGRA", 4, 2, 1, 0, 3),
    byteFormat("rgb24", "24-bit RGB", 3, 0, 1, 2),
    byteFormat("bgr24", "24-bit BGR", 3, 2, 1, 0),
    wordFormat("565", "16-bit 5-6-5", (c) => (c >> 11 & 0x1F) << 19 | (c >> 5 & 0x3F) << 10 | (c & 0x1F) << 3),
    wordFormat("555", "16-bit 5-5-5", (c) => (c >> 10 & 0x1F) << 19 | (c >> 5 & 0x1F) << 11 | (c & 0x1F) << 3),
    byteFormat("grey8", "8-bit greyscale", 1, 0, 0, 0),
    packedFormat("ega4", "4-bit EGA colors", 4, EGA_COLORS),
    packedFormat("mono1", "1-bit monochrome", 1, [ 0x000000, 0xFFFFFF ]),
    packedFormat("mono1inv", "1-bit mono (invert)", 1, [ 0xFFFFFF, 0x000000 ])
];

// For pixels that have a byte for each channel. The last parameters are the positions of the
// channels within a pixel. Without one for alpha, the pixels are opaque.
function byteFormat(id, label, size, red, green, blue, alpha) {
    return {
        id, label, bits: size * 8,
        decodeRow(bytes, position, pixels, target, count) {
            for (let i = 0; i < count; i++, position += size, target += 4) {
                pixels[target] = bytes[position + red];
                pixels[target + 1] = bytes[position + green];
                pixels[target + 2] = bytes[position + blue];
                pixels[target + 3] = alpha === undefined ? 0xFF : bytes[position + alpha];
            }
        }
    };
}

// For pixels of two bytes in little-endian order. The function converts them to 0xRRGGBB.
function wordFormat(id, label, toRgb) {
    return {
        id, label, bits: 16,
        decodeRow(bytes, position, pixels, target, count) {
            for (let i = 0; i < count; i++, position += 2, target += 4) {
                writeRgb(pixels, target, toRgb(bytes[position] | bytes[position + 1] << 8));
            }
        }
    };
}

// For several pixels in each byte, starting with the highest bits.
function packedFormat(id, label, bits, palette) {
    const pixelsPerByte = 8 / bits, mask = (1 << bits) - 1;
    return {
        id, label, bits,
        decodeRow(bytes, position, pixels, target, count) {
            for (let i = 0; i < count; i++, target += 4) {
                const shift = 8 - bits - i % pixelsPerByte * bits;
                writeRgb(pixels, target, palette[bytes[position + Math.floor(i / pixelsPerByte)] >> shift & mask]);
            }
        }
    };
}

function writeRgb(pixels, target, color) {
    pixels[target] = color >> 16;
    pixels[target + 1] = color >> 8 & 0xFF;
    pixels[target + 2] = color & 0xFF;
    pixels[target + 3] = 0xFF;
}

// Every row starts at a whole byte.
function getBytesPerRow(format, width) {
    return Math.ceil(width * format.bits / 8);
}

// Fills the image with the data at the given position. If there isn't enough, the rest stays
// as it is.
function decodeBitmap(format, bytes, position, imageData) {
    const { width, height, data } = imageData;
    const bytesPerRow = getBytesPerRow(format, width);
    for (let y = 0; y < height && position < bytes.length; y++, position += bytesPerRow) {
        const available = Math.floor((bytes.length - position) * 8 / format.bits);
        format.decodeRow(bytes, position, data, y * width * 4, Math.min(width, available));
    }
}
