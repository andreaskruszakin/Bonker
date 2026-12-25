#define PY_SSIZE_T_CLEAN
#include <Python.h>
#include <stdint.h>

// Only the stable libdeflate.so.0 ABI is needed. The extension is optional.
struct libdeflate_compressor;
extern struct libdeflate_compressor *libdeflate_alloc_compressor(int);
extern void libdeflate_free_compressor(struct libdeflate_compressor *);
extern size_t libdeflate_zlib_compress_bound(struct libdeflate_compressor *, size_t);
extern size_t libdeflate_zlib_compress(struct libdeflate_compressor *, const void *, size_t, void *, size_t);

// WebKit supplies an opaque BGRA image. Fuse the crop, RGB conversion and
// PNG Up filter in one pass so there's no second full-size image to stage.
static PyObject *compress_rows(PyObject *self, PyObject *args) {
    const uint8_t *pixels;
    Py_ssize_t length;
    int w, h, x, y, right, bottom;
    if (!PyArg_ParseTuple(args, "y#iiiiii", &pixels, &length, &w, &h, &x, &y, &right, &bottom))
        return NULL;
    if (w < 1 || h < 1 || w > 8192 || h > 8192 || w*h*4 != length ||
        x < 0 || y < 0 || right > w || bottom > h || x >= right || y >= bottom) {
        PyErr_SetString(PyExc_ValueError, "Invalid BGRA frame or crop.");
        return NULL;
    }
    const size_t pitch = 3 * (right-x) + 1;
    const size_t size = (bottom-y) * pitch;
    struct libdeflate_compressor *codec = libdeflate_alloc_compressor(1);
    if (!codec) return PyErr_NoMemory();
    const size_t capacity = libdeflate_zlib_compress_bound(codec, size);
    uint8_t *rows = malloc(size), *out = malloc(capacity);
    if (!rows || !out) {
        free(rows);
        free(out);
        libdeflate_free_compressor(codec);
        return PyErr_NoMemory();
    }
    size_t written;
    Py_BEGIN_ALLOW_THREADS
    for (int j = y; j < bottom; ++j) {
        const uint8_t *src = pixels + (j*w+x)*4;
        uint8_t *dst = rows + (j-y)*pitch;
        *dst++ = j == y ? 0 : 2;
        if (j == y) {
            for (int i = 0; i < right-x; ++i) {
                dst[i*3] = src[i*4+2];
                dst[i*3+1] = src[i*4+1];
                dst[i*3+2] = src[i*4];
            }
        } else {
            const uint8_t *prev = src - w*4;
            for (int i = 0; i < right-x; ++i) {
                dst[i*3] = src[i*4+2] - prev[i*4+2];
                dst[i*3+1] = src[i*4+1] - prev[i*4+1];
                dst[i*3+2] = src[i*4] - prev[i*4];
            }
        }
    }
    written = libdeflate_zlib_compress(codec, rows, size, out, capacity);
    free(rows);
    libdeflate_free_compressor(codec);
    Py_END_ALLOW_THREADS
    PyObject *result = NULL;
    if (written) result = PyBytes_FromStringAndSize((const char *)out, written);
    else PyErr_SetString(PyExc_RuntimeError, "PNG compression failed.");
    free(out);
    return result;
}

// Skip unchanged scanlines with libc's vectorised memcmp, then check only
// the two edges of the changed interval. Bounds are half-open device pixels.
static PyObject *bounds(PyObject *self, PyObject *args) {
    const uint8_t *a, *b;
    Py_ssize_t n, m;
    int w, h;
    if (!PyArg_ParseTuple(args, "y#y#ii", &a, &n, &b, &m, &w, &h))
        return NULL;
    if (w < 1 || h < 1 || w > 8192 || h > 8192 || w*h*4 != n || n != m) {
        PyErr_SetString(PyExc_ValueError, "Expected two equal BGRA frames.");
        return NULL;
    }
    int left = w, top = h, right = 0, bottom = 0;
    Py_BEGIN_ALLOW_THREADS
    for (int y = 0; y < h; ++y, a += w*4, b += w*4) {
        if (memcmp(a, b, w*4) == 0) continue;
        if (y < top) top = y;
        bottom = y+1;
        for (int x = 0; x < left; ++x) {
            if (memcmp(a+x*4, b+x*4, 4)) left = x;
        }
        for (int x = w; x > right; --x) {
            if (memcmp(a+(x-1)*4, b+(x-1)*4, 4)) right = x;
        }
    }
    Py_END_ALLOW_THREADS
    if (!bottom) Py_RETURN_NONE;
    return Py_BuildValue("(iiii)", left, top, right, bottom);
}

static PyMethodDef methods[] = {
    {"bounds", bounds, METH_VARARGS, "Return the rectangle covering all differences."},
    {"compress_rows", compress_rows, METH_VARARGS, "Return the compressed RGB rows of a BGRA crop."},
    {NULL, NULL, 0, NULL}
};
static struct PyModuleDef module = {PyModuleDef_HEAD_INIT, "_pixels", NULL, -1, methods};
PyMODINIT_FUNC PyInit__pixels(void) { return PyModule_Create(&module); }
