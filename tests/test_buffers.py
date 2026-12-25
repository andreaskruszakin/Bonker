import ctypes as c
import unittest

from cruncher.wpe import _SIGNATURES, View, WebKitError


class FrameBufferTests(unittest.TestCase):
    """Check native buffer lifetimes without starting WebKit for each row layout."""

    def setUp(self):
        lib = c.CDLL("libglib-2.0.so.0")
        for name in ("g_bytes_get_data", "g_bytes_unref", "memcmp"):
            restype, *args = _SIGNATURES[name]
            fn = getattr(lib, name)
            fn.restype, fn.argtypes = restype, args
        lib.g_bytes_new.argtypes = [c.c_char_p, c.c_size_t]
        lib.g_bytes_new.restype = c.c_void_p
        self.view = View.__new__(View)
        self.view._lib = lib
        self.view._pixels = (2, 2)

    def read(self, pixels, previous, stride=8):
        lib = self.view._lib
        data = lib.g_bytes_new(pixels, len(pixels))
        try:
            return self.view._copy(data, stride, previous)
        finally:
            lib.g_bytes_unref(data)

    def test_equal_frames_reuse_storage_but_check_past_embedded_zeroes(self):
        prior = bytes(16)
        self.assertIs(self.read(prior, prior), prior)
        changed = prior[:-1] + b"\x01"
        self.assertEqual(self.read(changed, prior), changed)
        self.assertEqual(self.read(changed, b"short"), changed)

    def test_padding_and_truncation(self):
        frame = bytes(range(16))
        padded = frame[:8] + b"pad!" + frame[8:]
        self.assertEqual(self.read(padded, bytes(16), 12), frame)
        with self.assertRaises(WebKitError):
            self.read(padded[:-1], frame, 12)
        with self.assertRaises(WebKitError):
            self.read(frame[:-1], frame)
