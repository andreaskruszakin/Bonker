from setuptools import Extension, setup

setup(
    ext_modules=[
        Extension(
            "cruncher._pixels",
            ["cruncher/_pixels.c"],
            extra_compile_args=["-O3"],
            extra_link_args=["-Wl,-l:libdeflate.so.0"],
            optional=True,
        )
    ]
)
