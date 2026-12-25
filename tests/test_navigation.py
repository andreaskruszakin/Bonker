import unittest
from unittest.mock import Mock

from bonker.wpe import LOAD_FINISHED, LOAD_STARTED, DocumentChanged, View


class NavigationTests(unittest.TestCase):
    def setUp(self):
        view = self.view = View.__new__(View)
        view._view = 1
        view._lib = Mock()
        view._lib.webkit_web_view_is_loading.return_value = False
        view._lib.webkit_web_view_get_main_resource.return_value = None
        view._load_started = view._loaded = view._closed = False
        view._pending = view._interrupted = False
        view._load_error = None
        view._navigation = view._outstanding = 0
        view._requests = {}
        view._next_request = 1

    def test_click_before_load_notification(self):
        def events(done, _what):
            self.assertFalse(done())
            self.view._on_load_changed(1, LOAD_STARTED, None)
            self.assertFalse(done())
            self.view._on_load_changed(1, LOAD_FINISHED, None)
            self.assertTrue(done())

        self.view._wait = events
        self.view.wait_for_document()

    def test_abandoned_reply_cannot_finish_a_later_request(self):
        def change_document(done, _what):
            self.view._on_load_changed(1, LOAD_STARTED, None)
            self.assertTrue(done())

        first = Mock()
        self.view._wait = change_document
        with self.assertRaises(DocumentChanged):
            self.view._request(lambda _: None, first, "press")

        def finish_second(done, _what):
            self.view._on_ready(1, 0, 1)
            self.assertFalse(done())
            self.view._on_ready(1, 0, 2)
            self.assertTrue(done())

        self.view._wait = finish_second
        result = self.view._request(lambda _: None, lambda *_: "new", "inspect")
        self.assertEqual(result, "new")
        first.assert_not_called()
        self.assertEqual(self.view._outstanding, 0)
