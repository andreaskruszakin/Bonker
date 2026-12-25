"""Synchronous driver for one headless WPE WebKit view, using ctypes only.

Start Python with the environment of a WPE WebKit build: LD_LIBRARY_PATH,
WEBKIT_EXEC_PATH, WEBKIT_INJECTED_BUNDLE_PATH and WPE_PLATFORM=headless.
WebKit runs on GLib's default main context, so use a View from one thread. The
driver sees the page's events only while one of its methods is running.
"""

from __future__ import annotations

import ctypes as c
import time
from collections.abc import Callable
from functools import cache
from math import inf
from typing import TypeVar
from weakref import finalize

T = TypeVar("T")

LIBRARY = "libWPEWebKit-2.0.so.1"

POINTER_DOWN, POINTER_UP, POINTER_MOVE = 1, 2, 3
BUTTON1_HELD = 1 << 8
LOAD_STARTED, LOAD_COMMITTED, LOAD_FINISHED = 0, 2, 3
DIALOGS = {0: "alert", 1: "confirm", 2: "prompt"}
LEAVE_PAGE = 3
READABLE = 1 | 8 | 16  # data, error or hang-up
NETWORK_ERROR_CANCELLED, POLICY_ERROR_INTERRUPTED = 302, 102

_ptr, _int, _uint, _str, _double = c.c_void_p, c.c_int, c.c_uint, c.c_char_p, c.c_double


class WebKitError(RuntimeError):
    """WebKit reported a failure: a navigation, a script, a snapshot or a crash."""


class DocumentChanged(WebKitError):
    """A navigation invalidated a pending WebKit call."""


class PageError(WebKitError):
    """The server answered with an error status and its page is now open."""


class _GError(c.Structure):
    _fields_ = [("domain", c.c_uint32), ("code", _int), ("message", _str)]


_error = c.POINTER(_GError)

_LoadChanged = c.CFUNCTYPE(None, _ptr, _int, _ptr)
_LoadFailed = c.CFUNCTYPE(_int, _ptr, _int, _str, _error, _ptr)
_Terminated = c.CFUNCTYPE(None, _ptr, _int, _ptr)
_BufferRendered = c.CFUNCTYPE(None, _ptr, _ptr, _ptr)
_ScriptDialog = c.CFUNCTYPE(_int, _ptr, _ptr, _ptr)
_Create = c.CFUNCTYPE(_ptr, _ptr, _ptr, _ptr)
_AsyncReady = c.CFUNCTYPE(None, _ptr, _ptr, _ptr)
_Tick = c.CFUNCTYPE(_int, _ptr)
_Readable = c.CFUNCTYPE(_int, _int, _int, _ptr)

# Return type, then argument types. GLib resolves through WebKit's own handle,
# so both sides share one copy of it.
_SIGNATURES = {
    "memcmp": (_int, _ptr, _ptr, c.c_size_t),
    "g_object_new": (_ptr, c.c_size_t, _str, _ptr, _str, _ptr, _ptr),
    "g_object_unref": (None, _ptr),
    "g_signal_connect_data": (c.c_ulong, _ptr, _str, _ptr, _ptr, _ptr, _int),
    "g_signal_handler_disconnect": (None, _ptr, c.c_ulong),
    "g_main_context_iteration": (_int, _ptr, _int),
    "g_timeout_add": (_uint, _uint, _Tick, _ptr),
    "g_source_remove": (_int, _uint),
    "g_unix_fd_add": (_uint, _int, _int, _Readable, _ptr),
    "g_bytes_get_data": (_ptr, _ptr, c.POINTER(c.c_size_t)),
    "g_bytes_ref": (_ptr, _ptr),
    "g_bytes_unref": (None, _ptr),
    "g_error_free": (None, _error),
    "jsc_value_to_string_as_bytes": (_ptr, _ptr),
    "webkit_network_error_quark": (c.c_uint32,),
    "webkit_policy_error_quark": (c.c_uint32,),
    "webkit_network_session_new_ephemeral": (_ptr,),
    "webkit_web_view_get_type": (c.c_size_t,),
    "webkit_web_view_get_wpe_view": (_ptr, _ptr),
    "webkit_web_view_load_uri": (None, _ptr, _str),
    "webkit_web_view_is_loading": (_int, _ptr),
    "webkit_web_view_stop_loading": (None, _ptr),
    "webkit_web_view_terminate_web_process": (None, _ptr),
    "webkit_web_view_get_main_resource": (_ptr, _ptr),
    "webkit_web_resource_get_response": (_ptr, _ptr),
    "webkit_uri_response_get_status_code": (_uint, _ptr),
    "webkit_script_dialog_get_dialog_type": (_int, _ptr),
    "webkit_script_dialog_get_message": (_str, _ptr),
    "webkit_script_dialog_confirm_set_confirmed": (None, _ptr, _int),
    "webkit_navigation_action_get_request": (_ptr, _ptr),
    "webkit_uri_request_get_uri": (_str, _ptr),
    "webkit_web_view_call_async_javascript_function": (
        None,
        _ptr,
        _str,
        c.c_ssize_t,
        _ptr,
        _str,
        _str,
        _ptr,
        _AsyncReady,
        _ptr,
    ),
    "webkit_web_view_call_async_javascript_function_finish": (_ptr, _ptr, _ptr, c.POINTER(_error)),
    "webkit_web_view_get_snapshot": (None, _ptr, _int, _int, _ptr, _AsyncReady, _ptr),
    "webkit_web_view_get_snapshot_finish": (_ptr, _ptr, _ptr, c.POINTER(_error)),
    "webkit_image_as_bytes": (_ptr, _ptr),
    "webkit_image_get_width": (_int, _ptr),
    "webkit_image_get_height": (_int, _ptr),
    "webkit_image_get_stride": (_uint, _ptr),
    "wpe_display_get_default": (_ptr,),
    "wpe_display_get_settings": (_ptr, _ptr),
    "wpe_settings_set_boolean": (_int, _ptr, _str, _int, _int, c.POINTER(_error)),
    "wpe_view_get_toplevel": (_ptr, _ptr),
    "wpe_toplevel_resize": (_int, _ptr, _int, _int),
    "wpe_toplevel_scale_changed": (None, _ptr, _double),
    "wpe_view_map": (None, _ptr),
    "wpe_view_unmap": (None, _ptr),
    "wpe_view_event": (None, _ptr, _ptr),
    "wpe_event_unref": (None, _ptr),
    "wpe_event_pointer_move_new": (
        _ptr,
        _int,
        _ptr,
        _int,
        c.c_uint32,
        _int,
        _double,
        _double,
        _double,
        _double,
    ),
    "wpe_event_pointer_button_new": (
        _ptr,
        _int,
        _ptr,
        _int,
        c.c_uint32,
        _int,
        _uint,
        _double,
        _double,
        _uint,
    ),
}


_FEATURE_SIGNATURES = {
    "webkit_settings_get_all_features": (_ptr,),
    "webkit_feature_list_find": (_ptr, _ptr, _str),
    "webkit_feature_list_unref": (None, _ptr),
    "webkit_settings_set_feature_enabled": (None, _ptr, _ptr, _int),
    "webkit_settings_get_feature_enabled": (_int, _ptr, _ptr),
    "webkit_web_view_get_settings": (_ptr, _ptr),
}


@cache
def _library(low_memory=False) -> c.CDLL:
    """Load the optional feature API only for sessions that request it."""
    try:
        library = c.CDLL(LIBRARY)
        signatures = _SIGNATURES | _FEATURE_SIGNATURES if low_memory else _SIGNATURES
        for name, (result, *arguments) in signatures.items():
            function = getattr(library, name)
            function.restype, function.argtypes = result, arguments
    except (OSError, AttributeError) as error:
        if isinstance(error, AttributeError) and error.name in _FEATURE_SIGNATURES:
            raise WebKitError("This WebKit runtime lacks low-memory mode.") from error
        raise WebKitError(f"cannot use {LIBRARY}, check LD_LIBRARY_PATH: {error}") from error
    return library


# WebKit holds raw pointers to a View's callbacks, so Python must not collect the
# View before close() has disconnected them.
_open_views: set[View] = set()


class View:
    """One page in an ephemeral session, sized in CSS pixels.

    Every method waits at most `timeout` seconds and then raises TimeoutError.
    A failure reported by WebKit raises WebKitError.
    """

    def __init__(
        self,
        width: int,
        height: int,
        scale: int,
        timeout: float,
        *,
        reduced_motion=False,
        low_memory=False,
    ) -> None:
        self._timeout = timeout
        self._deadline = 0.0
        # The worker lowers this so one command cannot outlast its own budget.
        self.until = inf
        # Things the page tried that a headless view cannot show.
        self.notices: list[str] = []
        self._pixels = (width * scale, height * scale)
        self.presentations = 0
        self._crash: str | None = None
        self._load_error: str | None = None
        self._navigation = 0
        self._load_started = self._load_cancelled = self._loaded = False
        self._pending = self._interrupted = False
        self._requests: dict[int, Callable[[int], None]] = {}
        self._outstanding = 0
        self._next_request = 1
        self._closed = False
        self._lib = lib = _library(low_memory)

        display = lib.wpe_display_get_default()
        if not display:
            raise WebKitError("no WPE display, set WPE_PLATFORM=headless")
        if reduced_motion:
            # Each worker owns its WPE display. Set the preference before
            # WebKit creates the document so inline scripts and CSS agree.
            settings = lib.wpe_display_get_settings(display)
            error = _error()
            if not lib.wpe_settings_set_boolean(
                settings, b"/wpe-platform/reduced-motion", 1, 1, c.byref(error)
            ):
                message = _message(error)
                if error:
                    lib.g_error_free(error)
                raise WebKitError(f"Could not set reduced motion: {message}")
        session = lib.webkit_network_session_new_ephemeral()
        self._view = lib.g_object_new(
            lib.webkit_web_view_get_type(), b"display", display, b"network-session", session, None
        )
        lib.g_object_unref(session)
        if low_memory:
            # Leave acceleration and WebGL available. Only stop forcing a
            # compositor for pages where WebKit would not create one.
            features = lib.webkit_settings_get_all_features()
            try:
                forced = lib.webkit_feature_list_find(features, b"ForceCompositingMode")
                if not forced:
                    raise WebKitError("This WebKit runtime lacks low-memory mode.")
                settings = lib.webkit_web_view_get_settings(self._view)
                lib.webkit_settings_set_feature_enabled(settings, forced, 0)
                if lib.webkit_settings_get_feature_enabled(settings, forced):
                    raise WebKitError("WebKit did not accept low-memory mode.")
            except WebKitError:
                lib.g_object_unref(self._view)
                raise
            finally:
                lib.webkit_feature_list_unref(features)
        self._surface = lib.webkit_web_view_get_wpe_view(self._view)
        toplevel = lib.wpe_view_get_toplevel(self._surface)
        lib.wpe_toplevel_resize(toplevel, width, height)
        lib.wpe_toplevel_scale_changed(toplevel, scale)

        self._tick = _Tick(lambda _: 1)
        self._ready = _AsyncReady(self._on_ready)
        # The callback stays in the tuple to keep it alive while it is connected.
        self._handlers = [
            (target, lib.g_signal_connect_data(target, name, callback, None, None, 0), callback)
            for target, name, callback in (
                (self._view, b"load-changed", _LoadChanged(self._on_load_changed)),
                (self._view, b"load-failed", _LoadFailed(self._on_load_failed)),
                (self._view, b"web-process-terminated", _Terminated(self._on_terminated)),
                (self._view, b"script-dialog", _ScriptDialog(self._on_dialog)),
                (self._view, b"create", _Create(self._on_create)),
                (self._surface, b"buffer-rendered", _BufferRendered(self._on_buffer_rendered)),
            )
        ]
        _open_views.add(self)
        lib.wpe_view_map(self._surface)

    def open(self, url: str) -> None:
        """Load a file or HTTP URL and return once the page has finished loading.

        An HTTP status of 400 or above counts as a failed navigation.
        """
        self._begin()
        self._crash = self._load_error = None
        self._load_started = self._load_cancelled = self._loaded = self._interrupted = False
        self._lib.webkit_web_view_load_uri(self._view, url.encode())
        self._finish_load(url)
        if self._interrupted:
            raise WebKitError(f"could not load {url}: it is a file or an empty response")

    def _finish_load(self, url: str, *, require_document=False) -> None:
        def done() -> object:
            # Moving to a fragment of the current page ends without ever starting.
            moved = (
                not require_document
                and not self._load_started
                and not self._lib.webkit_web_view_is_loading(self._view)
            )
            return self._loaded or self._load_error or self._interrupted or moved

        try:
            self._wait(done, f"loading {url}")
        except TimeoutError:
            self._lib.webkit_web_view_stop_loading(self._view)
            raise
        if self._load_error:
            raise WebKitError(f"could not load {url}: {self._load_error}")
        if self._interrupted:
            return
        resource = self._lib.webkit_web_view_get_main_resource(self._view)
        response = resource and self._lib.webkit_web_resource_get_response(resource)
        status = self._lib.webkit_uri_response_get_status_code(response) if response else 0
        if status >= 400:
            raise PageError(f"could not load {url}: HTTP {status}")

    def wait_for_document(self) -> bool:
        """Finish loading a clicked page. False means the current page stayed."""
        # The link's click event can finish before the UI process receives
        # LOAD_STARTED. Absence of a pending load is not a completion signal.
        self._finish_load("clicked page", require_document=True)
        return not self._interrupted

    def _arrive(self) -> None:
        """Let a started navigation replace the document before using the page.

        Until WebKit commits the new document, scripts and snapshots still reach
        the one that is leaving. A script sent in that gap never gets an answer.
        """
        self._wait(lambda: not self._pending, "opening the next page")
        if self._load_error:
            message, self._load_error = self._load_error, None
            raise WebKitError(f"could not load the next page: {message}")

    def evaluate(self, body: str) -> str:
        """Run `body` as an async function in the page and return its result.

        Return a string, usually from JSON.stringify. Any other value is
        converted the way String() does it.
        """
        self._begin()
        self._arrive()
        return self._evaluate(body, None)

    def move(self, x: float, y: float) -> None:
        """Move first so the client can check the resulting hover state."""
        self._begin()
        lib, view = self._lib, self._surface
        now = time.monotonic_ns() // 1_000_000 & 0xFFFFFFFF
        event = lib.wpe_event_pointer_move_new(POINTER_MOVE, view, 0, now, 0, x, y, 0, 0)
        lib.wpe_view_event(view, event)
        lib.wpe_event_unref(event)

    def press(self, x: float, y: float) -> bool:
        """Press and release, reporting whether a document load has started."""
        self._begin()
        self._load_started = self._load_cancelled = self._loaded = self._interrupted = False
        self._load_error = None
        lib, view = self._lib, self._surface
        now = time.monotonic_ns() // 1_000_000 & 0xFFFFFFFF
        for event in (
            lib.wpe_event_pointer_button_new(POINTER_DOWN, view, 0, now, BUTTON1_HELD, 1, x, y, 1),
            lib.wpe_event_pointer_button_new(POINTER_UP, view, 0, now, 0, 1, x, y, 1),
        ):
            lib.wpe_view_event(view, event)
            lib.wpe_event_unref(event)
        # WebKit sends a mouse event only after the page acknowledges the one
        # before it, so one round trip per event puts us behind the release.
        for _ in range(2):
            if self._load_started:
                break
            try:
                self._evaluate("return ''", b"bonker")
            except WebKitError:
                # A click may navigate away and take the script context with it.
                if self._crash or not self._load_started:
                    raise
        return self._load_started

    def snapshot(
        self, write=None, *, previous: bytes | c.Array | None = None, encode=None, retain=False
    ) -> bytes | c.Array:
        """Paint now. Writers and encoders must finish before WebKit releases the image."""

        def consume(pixels):
            if encode is not None:
                return encode(pixels)
            with memoryview(pixels) as buffer:
                write(buffer)
            return b""

        def start(request: int) -> None:
            self._lib.webkit_web_view_get_snapshot(self._view, 0, 0, None, self._ready, request)

        def finish(result: int, error: c._Pointer) -> bytes | c.Array | None:
            image = self._lib.webkit_web_view_get_snapshot_finish(self._view, result, error)
            if not image:
                return None
            try:
                size = (
                    self._lib.webkit_image_get_width(image),
                    self._lib.webkit_image_get_height(image),
                )
                if size != self._pixels:
                    raise WebKitError(f"snapshot is {size}, expected {self._pixels}")
                data = self._lib.webkit_image_as_bytes(image)
                stride = self._lib.webkit_image_get_stride(image)
                if write is None and encode is None:
                    return self._copy(data, stride, previous, retain=retain)
                width, height = size
                if stride != width * 4:
                    return consume(self._copy(data, stride))
                length = c.c_size_t()
                address = self._lib.g_bytes_get_data(data, c.byref(length))
                if not address or length.value < stride * height:
                    raise WebKitError("The snapshot buffer was truncated.")
                return consume((c.c_ubyte * (stride * height)).from_address(address))
            finally:
                self._lib.g_object_unref(image)

        self._begin()
        self._arrive()
        return self._request(start, finish, "taking a snapshot")

    def park(self) -> None:
        """Hide the page, which stops its rendering and animation frames."""
        self._check_open()
        self._lib.wpe_view_unmap(self._surface)

    def wake(self) -> None:
        """Show a parked page again."""
        self._check_open()
        self._lib.wpe_view_map(self._surface)

    def close(self) -> None:
        """Destroy the page and its session. Calling it again does nothing."""
        if self._closed:
            return
        self._closed = True
        # A script that never settles would keep the page alive, so end its process.
        self._lib.webkit_web_view_terminate_web_process(self._view)
        for target, handler, _ in self._handlers:
            self._lib.g_signal_handler_disconnect(target, handler)
        self._lib.g_object_unref(self._view)
        self._drain()
        # A request that has not completed still points at our callback.
        if not self._outstanding:
            _open_views.discard(self)

    def _evaluate(self, body: str, world: bytes | None) -> str:
        script = body.encode()

        def start(request: int) -> None:
            self._lib.webkit_web_view_call_async_javascript_function(
                self._view, script, len(script), None, world, None, None, self._ready, request
            )

        def finish(result: int, error: c._Pointer) -> str | None:
            value = self._lib.webkit_web_view_call_async_javascript_function_finish(
                self._view, result, error
            )
            if not value:
                return None
            data = self._lib.jsc_value_to_string_as_bytes(value)
            try:
                size = c.c_size_t()
                text = self._lib.g_bytes_get_data(data, c.byref(size))
                return c.string_at(text, size.value).decode(errors="replace") if text else ""
            finally:
                self._lib.g_bytes_unref(data)
                self._lib.g_object_unref(value)

        return self._request(start, finish, "running a script")

    def _request(
        self, start: Callable[[int], None], finish: Callable[[int, c._Pointer], T | None], what: str
    ) -> T:
        """Run one asynchronous WebKit call to its end.

        Each native call owns a unique request ID. Discard handlers at the
        deadline so a late snapshot cannot call an already closed writer.
        """
        outcome: list[T | Exception] = []

        def complete(result: int) -> None:
            error = _error()
            try:
                value = finish(result, c.byref(error))
                if value is None:
                    raise WebKitError(f"{what} failed: {_message(error)}")
                outcome.append(value)
            except Exception as failure:  # noqa: BLE001 - ctypes otherwise swallows callback errors
                outcome.append(failure)
            finally:
                if error:
                    self._lib.g_error_free(error)

        navigation = self._navigation
        request = self._next_request
        self._next_request += 1
        self._requests[request] = complete
        self._outstanding += 1
        start(request)
        try:
            self._wait(lambda: outcome or self._navigation != navigation, what)
        finally:
            self._requests.pop(request, None)
        if self._navigation != navigation:
            # A discarded document may never resolve its asynchronous script.
            # Ignore a late result rather than waiting on a dead JS context.
            raise DocumentChanged(f"Document changed while {what}.")
        if isinstance(outcome[0], Exception):
            raise outcome[0]
        return outcome[0]

    def _begin(self) -> None:
        """Start a public call, whose waits all share one deadline."""
        self._check_open()
        self._deadline = min(time.monotonic() + self._timeout, self.until)

    def _check_open(self) -> None:
        if self._closed:
            raise WebKitError("this view is closed")

    def _wait(self, done: Callable[[], object], what: str) -> None:
        # The timer wakes a blocked iteration so that the deadline gets checked.
        timer = self._lib.g_timeout_add(20, self._tick, None)
        try:
            while not done():
                if self._crash:
                    raise WebKitError(f"{what} failed: {self._crash}")
                if time.monotonic() >= self._deadline:
                    raise TimeoutError(f"{what} took longer than {self._timeout:g} s")
                self._lib.g_main_context_iteration(None, 1)
        finally:
            self._lib.g_source_remove(timer)

    def run_until_readable(self, fd: int) -> None:
        """Keep the page running until `fd` has something to read.

        WebKit waits for this loop before it draws the next frame. Without it,
        animations stop between two commands and a later screenshot shows a
        moment that has long passed.
        """
        ready = []

        @_Readable
        def notice(_fd: int, _condition: int, _data: None) -> int:
            ready.append(True)
            return 0  # removes the source

        self._lib.g_unix_fd_add(fd, READABLE, notice, None)
        while not ready:
            self._lib.g_main_context_iteration(None, 1)

    def _drain(self) -> None:
        """Handle what has already arrived, bounded in case a page never goes quiet."""
        for _ in range(1000):
            if not self._lib.g_main_context_iteration(None, 0):
                return

    def _copy(
        self, data: int, stride: int, previous: bytes | c.Array | None = None, *, retain=False
    ) -> bytes | c.Array:
        """Read tightly packed rows. Padded images always need a copy."""
        width, height = self._pixels
        row, size = width * 4, c.c_size_t()
        start = self._lib.g_bytes_get_data(data, c.byref(size))
        if not start or stride < row or size.value < stride * (height - 1) + row:
            raise WebKitError(
                f"image has {size.value} bytes at stride {stride}, expected {width}x{height}"
            )
        if stride == row:
            # Compare the live buffer while WebKit owns it. A matching 4K
            # export needs no second 32 MiB Python allocation.
            length = row * height
            if (
                previous is not None
                and len(previous) == length
                and self._lib.memcmp(start, previous, length) == 0
            ):
                return previous
            if retain:
                # webkit_image_as_bytes is transfer-none. Keep a reference
                # through the comparison, then drop it with the last reader.
                pixels = (c.c_ubyte * length).from_address(start)
                finalize(pixels, self._lib.g_bytes_unref, self._lib.g_bytes_ref(data))
                return pixels
            return c.string_at(start, length)
        return b"".join(c.string_at(start + y * stride, row) for y in range(height))

    def _on_ready(self, _source: int, result: int, request: int) -> None:
        self._outstanding -= 1
        callback = self._requests.pop(request, None)
        if callback is not None:
            callback(result)
        if self._closed and not self._outstanding:
            _open_views.discard(self)

    def _on_load_changed(self, _view: int, event: int, _data: None) -> None:
        if event == LOAD_STARTED:
            self._navigation += 1
            self._load_started, self._load_cancelled, self._loaded = True, False, False
            self._pending, self._interrupted, self._load_error = True, False, None
        elif event == LOAD_COMMITTED:
            self._pending = False
        elif event == LOAD_FINISHED and self._load_started and not self._load_cancelled:
            self._loaded = True
            self._pending = False

    def _on_load_failed(
        self, _view: int, _event: int, uri: bytes, error: c._Pointer, _data: None
    ) -> int:
        self._pending = False
        # A newer navigation, such as the next open(), cancels the one before it.
        # WebKit then reports the old one as finished, which must not count.
        kind = error.contents.domain, error.contents.code
        if kind == (self._lib.webkit_network_error_quark(), NETWORK_ERROR_CANCELLED):
            self._load_cancelled = True
        elif kind != (self._lib.webkit_policy_error_quark(), POLICY_ERROR_INTERRUPTED):
            self._load_error = _message(error)
        elif self._load_started:
            # A download or an empty response leaves the current page in place.
            # An interruption before the start is only a move to a fragment.
            self._interrupted = True
            self._note(f"{_text(uri)} did not open a page. Bonker does not save downloads.")
        return 1  # keep WebKit from loading its own error page

    def _note(self, text: str) -> None:
        if len(self.notices) < 20:
            self.notices.append(text)

    def _on_dialog(self, _view: int, dialog: int, _data: None) -> int:
        kind = self._lib.webkit_script_dialog_get_dialog_type(dialog)
        if kind == LEAVE_PAGE:
            # Staying would leave the click waiting for a page that never comes.
            self._lib.webkit_script_dialog_confirm_set_confirmed(dialog, True)
            self._note("The page asked to confirm leaving. Bonker left.")
            return 1
        kind = DIALOGS.get(kind, "script")
        message = _text(self._lib.webkit_script_dialog_get_message(dialog))
        answer = "closed it" if kind == "alert" else "answered Cancel"
        self._note(f"The page opened a {kind} dialog, {message!r}. Bonker {answer}.")
        return 0  # WebKit closes it, which counts as Cancel

    def _on_create(self, _view: int, action: int, _data: None) -> None:
        request = self._lib.webkit_navigation_action_get_request(action)
        uri = _text(self._lib.webkit_uri_request_get_uri(request))
        self._note(f"The page tried to open {uri or 'a page'} in a new window. Bonker blocked it.")

    def _on_terminated(self, _view: int, reason: int, _data: None) -> None:
        reasons = ("crashed", "ran out of memory", "was terminated")
        self._crash = f"the web process {reasons[reason] if reason < len(reasons) else 'stopped'}"

    def _on_buffer_rendered(self, _surface: int, _buffer: int, _data: None) -> None:
        # Composited text and edges can differ from snapshot pixels. Use the
        # event only as a hint to sample sooner, never as the exported image.
        self.presentations += 1


def _text(value: bytes | None) -> str:
    return (value or b"").decode(errors="replace")[:240]


def _message(error: c._Pointer) -> str:
    return error.contents.message.decode(errors="replace") if error else "no reason given"
