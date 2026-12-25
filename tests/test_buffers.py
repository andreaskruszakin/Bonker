import ctypes as c
import gc
import unittest
from unittest.mock import Mock, patch

from cruncher.wpe import _SIGNATURES, View, WebKitError


class FrameBufferTests(unittest.TestCase):
    """Check native buffer lifetimes without starting WebKit for each row layout."""

    def setUp(self):
        lib = c.CDLL("libglib-2.0.so.0")
        for name in ("g_bytes_get_data", "g_bytes_ref", "g_bytes_unref", "memcmp"):
            restype, *args = _SIGNATURES[name]
            fn = getattr(lib, name)
            fn.restype, fn.argtypes = restype, args
        lib.g_bytes_new.argtypes = [c.c_char_p, c.c_size_t]
        lib.g_bytes_new.restype = c.c_void_p
        self.view = View.__new__(View)
        self.view._lib = lib
        self.view._pixels = (2, 2)

    def read(self, pixels, previous, stride=8, *, retain=False):
        lib = self.view._lib
        data = lib.g_bytes_new(pixels, len(pixels))
        try:
            return self.view._copy(data, stride, previous, retain=retain)
        finally:
            lib.g_bytes_unref(data)

    def test_missing_or_ignored_memory_setting_releases_the_view(self):
        for feature in (None, 1):
            lib = Mock()
            lib.webkit_feature_list_find.return_value = feature
            lib.webkit_settings_get_feature_enabled.return_value = True
            with (
                self.subTest(feature=feature),
                patch("cruncher.wpe._library", return_value=lib),
                self.assertRaisesRegex(WebKitError, "low-memory"),
            ):
                View(320, 180, 1, 3, low_memory=True)
            lib.webkit_feature_list_unref.assert_called_once_with(
                lib.webkit_settings_get_all_features.return_value
            )
            lib.g_object_unref.assert_any_call(lib.g_object_new.return_value)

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

    def test_reader_holds_one_reference_until_every_consumer_finishes(self):
        lib = self.view._lib
        unref = Mock(wraps=lib.g_bytes_unref)
        lib.g_bytes_unref = unref
        original = bytes(range(16))
        data = self.read(original, None, retain=True)
        self.assertEqual(unref.call_count, 1)
        self.assertEqual(bytes(data), original)
        self.assertIs(self.read(original, data, retain=True), data)
        self.assertEqual(unref.call_count, 2)
        consumer = memoryview(data)
        del data
        gc.collect()
        self.assertEqual(consumer.tobytes(), original)
        self.assertEqual(unref.call_count, 2)
        consumer.release()
        gc.collect()
        self.assertEqual(unref.call_count, 3)

    def test_padded_rows_still_copy_and_late_byte_changes_still_count(self):
        original = bytes(range(16))
        retained = self.read(original, None, retain=True)
        other = original[:-1] + b"\xff"
        self.assertEqual(bytes(self.read(other, retained, retain=True)), other)
        self.assertEqual(bytes(retained), original)
        padded = original[:8] + b"pad!" + original[8:]
        self.assertEqual(self.read(padded, retained, 12, retain=True), original)
        with self.assertRaises(WebKitError):
            self.read(padded[:-1], retained, 12, retain=True)
