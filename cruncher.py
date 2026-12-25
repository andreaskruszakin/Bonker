"""Compatibility for existing checkout scripts. New code should import bonker."""

from bonker import BonkError as CrunchError
from bonker import Session, __version__

__all__ = ["CrunchError", "Session", "__version__"]

if __name__ == "__main__":
    from bonker.cli import main

    raise SystemExit(main())
