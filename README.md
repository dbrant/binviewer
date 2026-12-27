# BinViewer

Shows the bytes of any file as a bitmap image. It runs entirely in the browser.

- Open any number of files at once, each in its own tab. Drag and drop them, paste them, or use the File menu.
- The **Bitmap** view shows the file as pixels, with a choice of formats from 1 to 32 bits per pixel. Change the width, and the offset of the first pixel, until a picture appears.
- The **Hex** view shows the bytes at the same position in the file.
- The visible part of the bitmap can be copied, or exported as PNG or JPEG.
- Files can be of any size. Only the parts that are needed are loaded into memory.
- Everything is processed locally. Nothing is uploaded.

There is nothing to build or install. Open `index.html` in a browser, or put the files on any web server.

Source code at https://github.com/dbrant/binviewer

Live at https://rivendell.dmitrybrant.com/binviewer/

----

Copyright &copy; 2022+ Dmitry Brant

https://dmitrybrant.com

Licensed under the [MIT License](LICENSE).
